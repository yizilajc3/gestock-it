import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { BookOpenText, Printer, RefreshCw } from 'lucide-react';
import { toast } from 'sonner';
import { ExportMenu } from '@/components/data/ExportMenu';
import { PageHeader } from '@/components/PageHeader';
import { ArticlePicker } from '@/components/stock/ArticlePicker';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { useCurrentBudget } from '@/contexts/BudgetContext';
import { api, getErrorMessage } from '@/lib/api';
import { BUDGET_INFO, BUDGET_TONE, type Budget } from '@/lib/budget';
import { cn } from '@/lib/utils';
import { BudgetPill, Figure, PeriodFields, fmtInt, fmtMoney, frDateTime, periodText } from './common';

interface StockCard {
  article: {
    id: string; code: string; designation: string; reference: string | null; category: string; unit: string; budget: Budget;
    nature: string; status: string; initialStock: number; minThreshold: number; criticalThreshold: number; currentStock: number;
  };
  period: { from: string | null; to: string | null } | null;
  opening: number;
  totals: { entries: number; exits: number; adjustments: number; movements: number };
  closing: number;
  rows: { movementId: string; number: string; date: string; type: string; typeLabel: string; party: string; entry: number | null; exit: number | null; unitPrice: number | null; balance: number }[];
}

/** Fiche de stock d'un article : chronologie des bons validés avec le solde après chaque mouvement. */
export function StockCardPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const budget = useCurrentBudget();
  const [{ from, to }, setPeriod] = useState({ from: '', to: '' });
  const [card, setCard] = useState<StockCard | null>(null);
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    if (!id) return;
    setLoading(true);
    try {
      const { data } = await api.get<{ data: StockCard }>(`/situations/article/${id}`, { params: { from: from || undefined, to: to || undefined } });
      setCard(data.data);
    } catch (e) {
      toast.error(getErrorMessage(e));
      setCard(null);
    } finally {
      setLoading(false);
    }
  }, [id, from, to]);

  useEffect(() => { void load(); }, [load]);

  const a = card?.article;
  const otherBudget = a && a.budget !== budget;

  return (
    <>
      <PageHeader
        title="Fiche de stock"
        description="Chronologie d'un article : chaque bon validé avec le stock après le mouvement. Bons annulés exclus."
        actions={
          id && (
            <div className="flex gap-2 print:hidden">
              <Button variant="outline" onClick={() => void load()} disabled={loading}><RefreshCw className={cn(loading && 'animate-spin')} /> Actualiser</Button>
              <ExportMenu path={`/reports/situations/article/${id}`} fileName="fiche-de-stock" params={{ from, to }} />
              <Button variant="outline" onClick={() => window.print()}><Printer /> Imprimer</Button>
            </div>
          )
        }
      />

      <div className="mb-4 flex flex-wrap items-center gap-2 print:hidden">
        <BudgetPill />
      </div>

      <Card className="mb-4 gap-2 p-3 print:hidden">
        <ArticlePicker
          placeholder={`Choisir un article ${budget === 'INVESTISSEMENT' ? "du budget d'investissement" : "du budget d'exploitation"} (code, désignation, marque)...`}
          onSelect={(art) => navigate(`/situations/fiche-stock/${art.id}`)}
        />
        {id && <PeriodFields from={from} to={to} onChange={(f, t) => setPeriod({ from: f, to: t })} />}
      </Card>

      {!id ? (
        <Card className="items-center gap-2 py-16 text-center text-muted-foreground">
          <BookOpenText className="size-8" />
          <p>Recherchez un article ci-dessus pour afficher sa fiche de stock.</p>
        </Card>
      ) : loading && !card ? (
        <Card className="space-y-2 p-4">{Array.from({ length: 6 }, (_, i) => <Skeleton key={i} className="h-6 w-full" />)}</Card>
      ) : card && a ? (
        <>
          <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-mono text-sm text-muted-foreground">{a.code}</span>
                <span className={cn('rounded px-1.5 py-0.5 text-[11px] font-semibold', BUDGET_TONE[a.budget].soft)}>{BUDGET_INFO[a.budget].code}</span>
                {a.status === 'INACTIF' && <span className="rounded bg-muted px-1.5 py-0.5 text-[11px]">Désactivé</span>}
              </div>
              <h2 className="text-lg font-semibold"><Link to={`/articles/${a.id}`} className="hover:underline">{a.designation}</Link></h2>
              <p className="text-sm text-muted-foreground">
                {a.category} · unité : {a.unit}{a.reference ? ` · réf. ${a.reference}` : ''} · seuil minimum {a.minThreshold} · {periodText(from, to)}
              </p>
            </div>
          </div>
          {otherBudget && (
            <p className="mb-4 rounded-md border border-warning/40 bg-warning/10 px-3 py-2 text-sm">
              Cet article relève du {BUDGET_INFO[a.budget].label.toLowerCase()}, pas de l'espace courant.
            </p>
          )}

          <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-5">
            <Figure label={card.period?.from ? 'Stock au début' : 'Stock initial'} value={fmtInt(card.opening)} />
            <Figure label="Entrées" value={`+${fmtInt(card.totals.entries)}`} tone="success" />
            <Figure label="Sorties" value={`−${fmtInt(card.totals.exits)}`} tone="destructive" />
            <Figure label="Régularisations" value={card.totals.adjustments > 0 ? `+${card.totals.adjustments}` : card.totals.adjustments < 0 ? `−${-card.totals.adjustments}` : '0'} />
            <Figure label={card.period?.to ? 'Stock en fin de période' : 'Stock actuel'} value={fmtInt(card.closing)} />
          </div>

          <Card className="gap-0 overflow-hidden py-0 print:border-0 print:shadow-none">
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow className="bg-muted/40 hover:bg-muted/40">
                    <TableHead className="pl-4">Date</TableHead><TableHead>N° de bon</TableHead><TableHead>Type</TableHead>
                    <TableHead>Fournisseur / bénéficiaire / motif</TableHead><TableHead className="text-right">P.U.</TableHead>
                    <TableHead className="text-right">Entrée</TableHead><TableHead className="text-right">Sortie</TableHead>
                    <TableHead className="pr-4 text-right">Stock</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  <TableRow className="bg-muted/20">
                    <TableCell className="pl-4" colSpan={7}><em>{card.period?.from ? 'Stock au début de la période' : 'Stock initial à la création'}</em></TableCell>
                    <TableCell className="pr-4 text-right font-semibold tabular-nums">{fmtInt(card.opening)}</TableCell>
                  </TableRow>
                  {card.rows.map((r, i) => (
                    <TableRow key={`${r.movementId}-${i}`}>
                      <TableCell className="pl-4 text-sm whitespace-nowrap">{frDateTime(r.date)}</TableCell>
                      <TableCell className="font-mono text-xs"><Link to={`/mouvements/${r.movementId}`} className="hover:underline">{r.number}</Link></TableCell>
                      <TableCell className="text-sm">{r.typeLabel}</TableCell>
                      <TableCell className="max-w-80 truncate text-sm text-muted-foreground" title={r.party}>{r.party || '—'}</TableCell>
                      <TableCell className="text-right text-sm tabular-nums">{r.unitPrice === null ? '' : fmtMoney(r.unitPrice)}</TableCell>
                      <TableCell className="text-right text-success tabular-nums">{r.entry ? `+${fmtInt(r.entry)}` : ''}</TableCell>
                      <TableCell className="text-right text-destructive tabular-nums">{r.exit ? `−${fmtInt(r.exit)}` : ''}</TableCell>
                      <TableCell className="pr-4 text-right font-medium tabular-nums">{fmtInt(r.balance)}</TableCell>
                    </TableRow>
                  ))}
                  {!card.rows.length && (
                    <TableRow><TableCell colSpan={8} className="py-8 text-center text-muted-foreground">Aucun mouvement validé sur cette période</TableCell></TableRow>
                  )}
                </TableBody>
                <TableFooter>
                  <TableRow className="font-semibold">
                    <TableCell className="pl-4" colSpan={5}>{card.period?.to ? 'Stock en fin de période' : 'Stock actuel'} ({card.totals.movements} mouvement(s))</TableCell>
                    <TableCell className="text-right text-success tabular-nums">+{fmtInt(card.totals.entries)}</TableCell>
                    <TableCell className="text-right text-destructive tabular-nums">−{fmtInt(card.totals.exits)}</TableCell>
                    <TableCell className="pr-4 text-right tabular-nums">{fmtInt(card.closing)}</TableCell>
                  </TableRow>
                </TableFooter>
              </Table>
            </div>
          </Card>
        </>
      ) : null}
    </>
  );
}
