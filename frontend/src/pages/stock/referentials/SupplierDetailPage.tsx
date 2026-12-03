import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowDownToLine, ArrowLeft, ArrowUpFromLine, RefreshCw, SlidersHorizontal, Star, X } from 'lucide-react';
import { toast } from 'sonner';
import { DataPagination } from '@/components/data/DataPagination';
import { PageHeader } from '@/components/PageHeader';
import { StockStateBadge } from '@/components/stock/StockStateBadge';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { useAuth } from '@/contexts/AuthContext';
import { useCurrentBudget } from '@/contexts/BudgetContext';
import { api, getErrorCode, getErrorMessage } from '@/lib/api';
import { BUDGET_INFO, type Budget } from '@/lib/budget';
import { cn } from '@/lib/utils';
import { NotFoundPage } from '@/pages/NotFoundPage';
import { BudgetPill, Figure, ViewTabs } from '@/pages/situations/common';
import type { PageMeta } from '@/types/auth';
import type { StockState } from '@/types/stock';

interface SupplierArticle {
  id: string; code: string; designation: string; reference: string | null; budget: Budget; status: 'ACTIF' | 'INACTIF';
  category: string; unit: string; isDefaultSupplier: boolean; quantity: number; stockState: StockState;
  receivedQty: number; receivedValue: number; deliveries: number; lastDelivery: string | null; lastMovementAt: string | null;
}
interface Overview {
  supplier: {
    id: string; code: string; name: string; contactPerson: string | null; phone: string | null; email: string | null;
    address: string | null; taxId: string | null; notes: string | null; status: 'ACTIF' | 'INACTIF';
  };
  articles: SupplierArticle[];
  summary: {
    articles: number; defaultFor: number; vouchers: number; receivedQty: number; receivedValue: number;
    firstDelivery: string | null; lastDelivery: string | null; otherSpaceArticles: number;
  };
}
interface MovementLine {
  id: string; direction: 'ENTRANT' | 'SORTANT'; quantity: number; unitPrice: number | null; stockBefore: number; stockAfter: number;
  article: { id: string; code: string; designation: string; unitOfMeasure: { abbreviation: string } };
  movement: {
    id: string; number: string; type: 'ENTREE' | 'SORTIE' | 'REGULARISATION'; status: 'VALIDE' | 'ANNULE'; movementDate: string;
    reason: string | null; invoiceNumber: string | null; supplier: { id: string; name: string } | null;
    beneficiary: { lastName: string; firstName: string; matricule: string } | null; service: { name: string } | null; department: { name: string } | null;
  };
}
type MoveTab = 'TOUS' | 'LIVRAISONS' | 'ENTREE' | 'SORTIE' | 'REGULARISATION';
const ALL = 'TOUS';

const fmtDate = (d: string | null) => (d ? new Date(d).toLocaleDateString('fr-FR') : '—');
const fmtDateTime = (d: string) => new Date(d).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' });
const num = (n: number) => n.toLocaleString('fr-FR');
const money = (n: number) => n.toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const TYPE_STYLE = {
  ENTREE: { label: 'Entrée', Icon: ArrowDownToLine, className: 'text-success' },
  SORTIE: { label: 'Sortie', Icon: ArrowUpFromLine, className: 'text-destructive' },
  REGULARISATION: { label: 'Régularisation', Icon: SlidersHorizontal, className: 'text-primary' },
} as const;

function Info({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="mt-0.5 text-sm break-words">{children || <span className="text-muted-foreground">—</span>}</dd>
    </div>
  );
}

/** Fournisseur, bénéficiaire ou motif d'une ligne de mouvement. */
function counterpart(m: MovementLine['movement'], supplierId: string) {
  if (m.type === 'ENTREE') {
    if (!m.supplier) return '—';
    return m.supplier.id === supplierId
      ? <span>Ce fournisseur{m.invoiceNumber ? <span className="text-muted-foreground"> · Fact. {m.invoiceNumber}</span> : null}</span>
      : <span className="text-muted-foreground">Autre fournisseur : {m.supplier.name}</span>;
  }
  if (m.type === 'SORTIE') {
    if (!m.beneficiary) return m.department?.name ?? '—';
    return `${m.beneficiary.lastName} ${m.beneficiary.firstName}${m.service ? ` · ${m.service.name}` : ''}`;
  }
  return m.reason ?? '—';
}

/**
 * Fiche fournisseur : coordonnées, articles qui le concernent dans l'espace courant
 * (fournisseur habituel ou déjà livrés) et tous les mouvements de ces articles.
 */
export function SupplierDetailPage() {
  const { id } = useParams();
  const { can } = useAuth();
  const budget = useCurrentBudget();
  const canMovements = can('movements.view');
  const [overview, setOverview] = useState<Overview | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [tab, setTab] = useState<MoveTab>('TOUS');
  const [articleId, setArticleId] = useState(ALL);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(50);
  const [moves, setMoves] = useState<{ data: MovementLine[]; meta: PageMeta } | null>(null);
  const [movesLoading, setMovesLoading] = useState(false);
  const movesRef = useRef<HTMLDivElement>(null);

  const loadOverview = useCallback(async () => {
    try {
      const { data } = await api.get<{ data: Overview }>(`/suppliers/${id}/overview`);
      setOverview(data.data);
    } catch (e) {
      if (getErrorCode(e) === 'INTROUVABLE' || getErrorCode(e) === 'VALIDATION') setNotFound(true);
      else toast.error(getErrorMessage(e));
    }
  }, [id]);

  const loadMoves = useCallback(async () => {
    if (!canMovements) return;
    setMovesLoading(true);
    try {
      const { data } = await api.get<{ data: MovementLine[]; meta: PageMeta }>(`/suppliers/${id}/movements`, {
        params: { type: tab === 'TOUS' ? undefined : tab, articleId: articleId === ALL ? undefined : articleId, page, pageSize },
      });
      setMoves(data);
    } catch (e) {
      toast.error(getErrorMessage(e));
    } finally {
      setMovesLoading(false);
    }
  }, [id, canMovements, tab, articleId, page, pageSize]);

  useEffect(() => { void loadOverview(); }, [loadOverview]);
  useEffect(() => { void loadMoves(); }, [loadMoves]);
  useEffect(() => setPage(1), [tab, articleId, pageSize]);

  /** Clic sur un article : ses mouvements, sous le tableau. */
  function showArticle(aid: string) {
    setArticleId(aid);
    movesRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  if (notFound) return <NotFoundPage />;
  if (!overview) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-10 w-80" />
        <div className="grid gap-4 lg:grid-cols-3"><Skeleton className="h-48 lg:col-span-2" /><Skeleton className="h-48" /></div>
        <Skeleton className="h-64" />
      </div>
    );
  }

  const { supplier: s, articles, summary } = overview;
  const other = budget === 'INVESTISSEMENT' ? 'EXPLOITATION' : 'INVESTISSEMENT';
  const selected = articles.find((a) => a.id === articleId);

  return (
    <>
      <Button asChild variant="ghost" size="sm" className="mb-2 -ml-2 text-muted-foreground">
        <Link to="/fournisseurs"><ArrowLeft /> Fournisseurs</Link>
      </Button>
      <PageHeader
        title={s.name}
        description={`${s.code}${s.status === 'INACTIF' ? ' · désactivé' : ''}`}
        actions={<Button variant="outline" onClick={() => { void loadOverview(); void loadMoves(); }}><RefreshCw className={cn(movesLoading && 'animate-spin')} /> Actualiser</Button>}
      />
      <div className="mb-4"><BudgetPill /></div>

      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader><CardTitle>Coordonnées</CardTitle></CardHeader>
          <CardContent>
            <dl className="grid gap-4 sm:grid-cols-3">
              <Info label="Personne de contact">{s.contactPerson}</Info>
              <Info label="Téléphone">{s.phone}</Info>
              <Info label="Email">{s.email && <a href={`mailto:${s.email}`} className="text-primary hover:underline">{s.email}</a>}</Info>
              <Info label="N° fiscal / RCCM">{s.taxId}</Info>
              <div className="sm:col-span-2"><Info label="Adresse">{s.address}</Info></div>
              {s.notes && <div className="sm:col-span-3"><Info label="Notes"><span className="whitespace-pre-line">{s.notes}</span></Info></div>}
            </dl>
          </CardContent>
        </Card>
        <div className="grid grid-cols-2 gap-3 self-start">
          <Figure label="Articles" value={num(summary.articles)} hint={`dont ${summary.defaultFor} en fournisseur habituel`} />
          <Figure label="Bons d'entrée" value={num(summary.vouchers)} hint="livraisons validées" />
          <Figure label="Quantité livrée" value={num(summary.receivedQty)} tone="success" />
          <Figure label="Valeur livrée" value={money(summary.receivedValue)} hint="selon les prix unitaires saisis" />
          <div className="col-span-2 text-xs text-muted-foreground">
            {summary.lastDelivery
              ? <>Livraisons du {fmtDate(summary.firstDelivery)} au {fmtDate(summary.lastDelivery)}.</>
              : <>Aucune livraison dans cet espace.</>}
            {summary.otherSpaceArticles > 0 && <> {summary.otherSpaceArticles} autre(s) article(s) dans l'espace {BUDGET_INFO[other].code}.</>}
          </div>
        </div>
      </div>

      <Card className="mt-4 gap-0 overflow-hidden py-0">
        <CardHeader className="py-4">
          <CardTitle>Articles du fournisseur</CardTitle>
          <p className="text-sm text-muted-foreground">Articles dont il est le fournisseur habituel ou qu'il a déjà livrés. Cliquez sur un article pour voir ses mouvements.</p>
        </CardHeader>
        <div className="overflow-x-auto border-t">
          <Table>
            <TableHeader>
              <TableRow className="bg-muted/40 hover:bg-muted/40">
                <TableHead className="pl-4">Article</TableHead>
                <TableHead>Catégorie</TableHead>
                <TableHead>Stock</TableHead>
                <TableHead className="text-right">Livré</TableHead>
                <TableHead className="text-right">Valeur livrée</TableHead>
                <TableHead className="text-right">Livraisons</TableHead>
                <TableHead className="pr-4">Dernière livraison</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {articles.map((a) => (
                <TableRow
                  key={a.id}
                  className={cn('cursor-pointer', a.status === 'INACTIF' && 'opacity-60', articleId === a.id && 'bg-primary/5')}
                  onClick={() => canMovements && showArticle(a.id)}
                >
                  <TableCell className="pl-4">
                    <Link to={`/articles/${a.id}`} className="font-medium hover:underline" onClick={(e) => e.stopPropagation()}>{a.designation}</Link>
                    <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                      <span className="font-mono">{a.code}</span>
                      {a.isDefaultSupplier && <span className="inline-flex items-center gap-0.5 text-primary"><Star className="size-3 fill-current" /> habituel</span>}
                      {a.status === 'INACTIF' && <span>· désactivé</span>}
                    </div>
                  </TableCell>
                  <TableCell className="text-sm text-muted-foreground">{a.category}</TableCell>
                  <TableCell><div className="flex items-center gap-2 whitespace-nowrap"><span className="font-medium tabular-nums">{num(a.quantity)} {a.unit}</span><StockStateBadge state={a.stockState} /></div></TableCell>
                  <TableCell className="text-right tabular-nums">{a.receivedQty ? num(a.receivedQty) : '—'}</TableCell>
                  <TableCell className="text-right tabular-nums">{a.receivedValue ? money(a.receivedValue) : '—'}</TableCell>
                  <TableCell className="text-right tabular-nums">{a.deliveries || '—'}</TableCell>
                  <TableCell className="pr-4 text-sm whitespace-nowrap">{fmtDate(a.lastDelivery)}</TableCell>
                </TableRow>
              ))}
              {articles.length === 0 && (
                <TableRow><TableCell colSpan={7} className="py-10 text-center text-muted-foreground">Aucun article de ce fournisseur dans cet espace</TableCell></TableRow>
              )}
            </TableBody>
          </Table>
        </div>
      </Card>

      {canMovements && (
        <Card ref={movesRef} className="mt-4 scroll-mt-20 gap-0 overflow-hidden py-0">
          <CardHeader className="py-4">
            <CardTitle>Mouvements</CardTitle>
            <p className="text-sm text-muted-foreground">Entrées, sorties et régularisations des articles de ce fournisseur, du plus récent au plus ancien.</p>
          </CardHeader>
          <ViewTabs<MoveTab>
            value={tab}
            onChange={setTab}
            tabs={[
              { value: 'TOUS', label: 'Tous' },
              { value: 'LIVRAISONS', label: 'Livraisons de ce fournisseur' },
              { value: 'ENTREE', label: 'Toutes les entrées' },
              { value: 'SORTIE', label: 'Sorties' },
              { value: 'REGULARISATION', label: 'Régularisations' },
            ]}
          />
          <div className="flex flex-wrap items-center gap-2 border-b p-3">
            <Select value={articleId} onValueChange={setArticleId}>
              <SelectTrigger className="w-80 max-w-full" aria-label="Article"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL}>Tous les articles du fournisseur</SelectItem>
                {articles.map((a) => <SelectItem key={a.id} value={a.id}>{a.code} · {a.designation}</SelectItem>)}
              </SelectContent>
            </Select>
            {selected && <Button variant="ghost" size="sm" onClick={() => setArticleId(ALL)}><X /> Tous les articles</Button>}
          </div>
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow className="bg-muted/40 hover:bg-muted/40">
                  <TableHead className="pl-4">Date</TableHead>
                  <TableHead>Bon</TableHead>
                  <TableHead>Type</TableHead>
                  {!selected && <TableHead>Article</TableHead>}
                  <TableHead>Fournisseur / Bénéficiaire / Motif</TableHead>
                  <TableHead className="text-right">Quantité</TableHead>
                  <TableHead className="pr-4 text-right">Stock avant → après</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {movesLoading && !moves
                  ? Array.from({ length: 5 }, (_, i) => <TableRow key={i}><TableCell colSpan={7} className="pl-4"><Skeleton className="h-7 w-full" /></TableCell></TableRow>)
                  : moves?.data.map((l) => {
                      const t = TYPE_STYLE[l.movement.type];
                      const cancelled = l.movement.status === 'ANNULE';
                      return (
                        <TableRow key={l.id} className={cn(cancelled && 'opacity-60')}>
                          <TableCell className="pl-4 text-sm whitespace-nowrap">{fmtDateTime(l.movement.movementDate)}</TableCell>
                          <TableCell className="font-mono text-xs whitespace-nowrap">
                            <Link to={`/mouvements/${l.movement.id}`} className="hover:underline">{l.movement.number}</Link>
                            {cancelled && <Badge variant="secondary" className="ml-1.5">Annulé</Badge>}
                          </TableCell>
                          <TableCell><span className={cn('flex items-center gap-1.5 text-sm whitespace-nowrap', t.className)}><t.Icon className="size-4" /> {t.label}</span></TableCell>
                          {!selected && (
                            <TableCell className="max-w-56">
                              <div className="truncate text-sm">{l.article.designation}</div>
                              <div className="font-mono text-xs text-muted-foreground">{l.article.code}</div>
                            </TableCell>
                          )}
                          <TableCell className="max-w-xs truncate text-sm">{counterpart(l.movement, s.id)}</TableCell>
                          <TableCell className={cn('text-right font-medium whitespace-nowrap tabular-nums', l.direction === 'ENTRANT' ? 'text-success' : 'text-destructive', cancelled && 'line-through')}>
                            {l.direction === 'ENTRANT' ? '+' : '−'}{num(l.quantity)} <span className="text-xs font-normal text-muted-foreground">{l.article.unitOfMeasure.abbreviation}</span>
                          </TableCell>
                          <TableCell className="pr-4 text-right text-sm whitespace-nowrap text-muted-foreground tabular-nums">{l.stockBefore} → {l.stockAfter}</TableCell>
                        </TableRow>
                      );
                    })}
                {moves && moves.data.length === 0 && (
                  <TableRow><TableCell colSpan={7} className="py-10 text-center text-muted-foreground">Aucun mouvement pour ces critères</TableCell></TableRow>
                )}
              </TableBody>
            </Table>
          </div>
          {moves && moves.meta.total > 0 && <DataPagination meta={moves.meta} onPageChange={setPage} onPageSizeChange={setPageSize} />}
        </Card>
      )}
    </>
  );
}
