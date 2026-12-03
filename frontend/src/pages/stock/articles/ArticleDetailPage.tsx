import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowDownToLine, ArrowLeft, ArrowRightLeft, ArrowUpFromLine, Pencil, SlidersHorizontal, Warehouse } from 'lucide-react';
import { toast } from 'sonner';
import { Can } from '@/components/auth/RouteGuards';
import { PageHeader } from '@/components/PageHeader';
import { BUDGET_INFO, BUDGET_TONE } from '@/lib/budget';
import { StockStateBadge } from '@/components/stock/StockStateBadge';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { api, getErrorCode, getErrorMessage } from '@/lib/api';
import { cn } from '@/lib/utils';
import { NotFoundPage } from '@/pages/NotFoundPage';
import { NATURE_LABELS, type ArticleDetail, type ArticleMovementLine } from '@/types/stock';
import { ArticleFormDialog } from './ArticleFormDialog';
import { destinationLabel } from '@/types/equipment';

const fmtDate = (d: string | null) => (d ? new Date(d).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' }) : '—');

function Info({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="mt-0.5 text-sm">{children || <span className="text-muted-foreground">—</span>}</dd>
    </div>
  );
}

const TYPE_STYLE = {
  ENTREE: { label: 'Entrée', Icon: ArrowDownToLine, className: 'text-success' },
  SORTIE: { label: 'Sortie', Icon: ArrowUpFromLine, className: 'text-destructive' },
  REGULARISATION: { label: 'Régularisation', Icon: SlidersHorizontal, className: 'text-primary' },
} as const;

function counterpart(m: ArticleMovementLine['movement']) {
  if (m.type === 'ENTREE') return m.supplier?.name ?? "Retour d'équipement affecté";
  if (m.type === 'SORTIE') return m.beneficiary ? `${m.beneficiary.lastName} ${m.beneficiary.firstName} · ${m.service?.name ?? ''}` : destinationLabel(m);
  return m.reason ?? '—';
}

/** Fiche article : identification, stock calculé, seuils et derniers mouvements. */
export function ArticleDetailPage() {
  const { id } = useParams();
  const [article, setArticle] = useState<ArticleDetail | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [places, setPlaces] = useState<{ id: string; name: string; isDefault: boolean; quantity: number }[] | null>(null);

  const load = useCallback(async () => {
    try {
      const { data } = await api.get<{ data: ArticleDetail }>(`/articles/${id}`);
      setArticle(data.data);
      api.get<{ data: { id: string; name: string; isDefault: boolean; quantity: number }[] }>(`/stock/articles/${id}/locations`)
        .then((r) => setPlaces(r.data.data)).catch(() => setPlaces(null));
    } catch (e) {
      if (getErrorCode(e) === 'INTROUVABLE' || getErrorCode(e) === 'VALIDATION') setNotFound(true);
      else toast.error(getErrorMessage(e));
    }
  }, [id]);

  useEffect(() => {
    void load();
  }, [load]);

  if (notFound) return <NotFoundPage />;
  if (!article) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-10 w-80" />
        <div className="grid gap-4 lg:grid-cols-3"><Skeleton className="h-64 lg:col-span-2" /><Skeleton className="h-64" /></div>
      </div>
    );
  }

  const a = article;
  const b = a.balance;

  return (
    <>
      <Button asChild variant="ghost" size="sm" className="mb-2 -ml-2 text-muted-foreground">
        <Link to="/articles"><ArrowLeft /> Articles</Link>
      </Button>
      <PageHeader
        title={a.designation}
        description={a.reference ? `Réf. ${a.reference}` : undefined}
        actions={
          <Can permission="articles.update">
            <Button variant="outline" onClick={() => setEditOpen(true)}><Pencil /> Modifier</Button>
          </Can>
        }
      />

      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader><CardTitle>Identification</CardTitle></CardHeader>
          <CardContent>
            <dl className="grid gap-4 sm:grid-cols-3">
              <Info label="Catégorie">{a.category.name}</Info>
              <Info label="Nature"><Badge variant={a.nature === 'DURABLE' ? 'secondary' : 'outline'}>{NATURE_LABELS[a.nature]}</Badge></Info>
              <Info label="Budget"><span className={cn('rounded px-1.5 py-0.5 text-xs font-semibold', BUDGET_TONE[a.budget].soft)}>{BUDGET_INFO[a.budget].code} · {BUDGET_INFO[a.budget].label}</span></Info>
              <Info label="Unité de mesure">{`${a.unitOfMeasure.name} (${a.unitOfMeasure.abbreviation})`}</Info>
              <Info label="Marque">{a.brand?.name}</Info>
              <Info label="Modèle">{a.model}</Info>
              <Info label="Statut">{a.status === 'ACTIF' ? <Badge className="bg-success/15 text-success">Actif</Badge> : <Badge variant="secondary">Désactivé</Badge>}</Info>
              <Info label="Fournisseur habituel">{a.defaultSupplier?.name}</Info>
              <Info label="Emplacement">{a.storageLocation ? a.storageLocation.name : null}</Info>
              <Info label="Créé le">{`${fmtDate(a.createdAt)}${a.createdBy ? ` par ${a.createdBy.firstName} ${a.createdBy.lastName}` : ''}`}</Info>
              {a.description && <div className="sm:col-span-3"><Info label="Description">{a.description}</Info></div>}
            </dl>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center justify-between">Stock <StockStateBadge state={a.stockState} /></CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div>
              <div className="text-4xl font-semibold tabular-nums">{a.quantity}</div>
              <div className="text-sm text-muted-foreground">{a.unitOfMeasure.name.toLowerCase()}(s) disponible(s)</div>
            </div>
            <dl className="space-y-1.5 text-sm">
              <div className="flex justify-between"><dt className="text-muted-foreground">Stock initial</dt><dd className="tabular-nums">{a.initialStock}</dd></div>
              <div className="flex justify-between"><dt className="text-muted-foreground">+ Entrées</dt><dd className="text-success tabular-nums">{b?.totalEntries ?? 0}</dd></div>
              <div className="flex justify-between"><dt className="text-muted-foreground">− Sorties</dt><dd className="text-destructive tabular-nums">{b?.totalExits ?? 0}</dd></div>
              <div className="flex justify-between"><dt className="text-muted-foreground">± Régularisations</dt><dd className="tabular-nums">{b?.totalAdjustments ?? 0}</dd></div>
              <div className="flex justify-between border-t pt-1.5 font-medium"><dt>= Disponible</dt><dd className="tabular-nums">{a.quantity}</dd></div>
            </dl>
            <dl className="grid grid-cols-2 gap-2 rounded-md bg-muted/50 p-3 text-sm">
              <div><dt className="text-xs text-muted-foreground">Seuil minimum</dt><dd className="font-medium tabular-nums">{a.minThreshold}</dd></div>
              <div><dt className="text-xs text-muted-foreground">Seuil critique</dt><dd className="font-medium tabular-nums">{a.criticalThreshold}</dd></div>
              <div className="col-span-2"><dt className="text-xs text-muted-foreground">Dernier mouvement</dt><dd>{fmtDate(b?.lastMovementAt ?? null)}</dd></div>
            </dl>
            {places && (
              <div className="border-t pt-3">
                <div className="mb-2 flex items-center justify-between text-xs text-muted-foreground">
                  <span className="flex items-center gap-1.5"><Warehouse className="size-3.5" /> Répartition par emplacement</span>
                  {a.quantity > 0 && (
                    <Can permission="transfers.create">
                      <Link to="/transferts/nouveau" className="flex items-center gap-1 text-primary hover:underline"><ArrowRightLeft className="size-3" /> Transférer</Link>
                    </Can>
                  )}
                </div>
                {places.length ? (
                  <ul className="space-y-1 text-sm">
                    {places.map((p) => (
                      <li key={p.id} className="flex justify-between gap-2">
                        <span className="truncate">{p.name}{p.id === a.storageLocationId && <span className="ml-1 text-xs text-muted-foreground">(habituel)</span>}</span>
                        <span className="font-medium tabular-nums">{p.quantity}</span>
                      </li>
                    ))}
                  </ul>
                ) : <p className="text-sm text-muted-foreground">Aucun stock.</p>}
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      <Card className="mt-4 gap-0 overflow-hidden pb-0">
        <CardHeader className="pb-4"><CardTitle>Derniers mouvements</CardTitle></CardHeader>
        <div className="overflow-x-auto border-t">
          <Table>
            <TableHeader>
              <TableRow className="bg-muted/40 hover:bg-muted/40">
                <TableHead className="pl-4">Date</TableHead>
                <TableHead>Bon</TableHead>
                <TableHead>Type</TableHead>
                <TableHead>Fournisseur / Bénéficiaire / Motif</TableHead>
                <TableHead className="text-right">Quantité</TableHead>
                <TableHead className="pr-4 text-right">Stock avant → après</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {a.recentMovements.map((l) => {
                const t = TYPE_STYLE[l.movement.type];
                const cancelled = l.movement.status === 'ANNULE';
                return (
                  <TableRow key={l.id} className={cn(cancelled && 'opacity-60')}>
                    <TableCell className="pl-4 text-sm whitespace-nowrap">{fmtDate(l.movement.movementDate)}</TableCell>
                    <TableCell className="font-mono text-xs">
                      {l.movement.number}
                      {cancelled && <Badge variant="secondary" className="ml-1.5">Annulé</Badge>}
                    </TableCell>
                    <TableCell><span className={cn('flex items-center gap-1.5 text-sm', t.className)}><t.Icon className="size-4" /> {t.label}</span></TableCell>
                    <TableCell className="max-w-xs truncate text-sm text-muted-foreground">{counterpart(l.movement)}</TableCell>
                    <TableCell className={cn('text-right font-medium tabular-nums', l.direction === 'ENTRANT' ? 'text-success' : 'text-destructive', cancelled && 'line-through')}>
                      {l.direction === 'ENTRANT' ? '+' : '−'}{l.quantity}
                    </TableCell>
                    <TableCell className="pr-4 text-right text-sm text-muted-foreground tabular-nums">{l.stockBefore} → {l.stockAfter}</TableCell>
                  </TableRow>
                );
              })}
              {a.recentMovements.length === 0 && (
                <TableRow><TableCell colSpan={6} className="py-8 text-center text-muted-foreground">Aucun mouvement pour cet article</TableCell></TableRow>
              )}
            </TableBody>
          </Table>
        </div>
      </Card>

      <ArticleFormDialog open={editOpen} onOpenChange={setEditOpen} article={a} onSaved={() => void load()} />
    </>
  );
}
