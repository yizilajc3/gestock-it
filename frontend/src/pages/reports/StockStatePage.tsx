import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { CheckCircle2, Printer, RefreshCw, ShieldAlert } from 'lucide-react';
import { toast } from 'sonner';
import { DataPagination } from '@/components/data/DataPagination';
import { ExportMenu } from '@/components/data/ExportMenu';
import { SearchInput } from '@/components/data/SearchInput';
import { PageHeader } from '@/components/PageHeader';
import { StockStateBadge } from '@/components/stock/StockStateBadge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { useDebounce } from '@/hooks/useDebounce';
import { useReferentialOptions } from '@/hooks/useReferentialOptions';
import { api, getErrorMessage } from '@/lib/api';
import { BudgetPill, useExerciseYears } from '@/pages/situations/common';
import { useCurrentBudget } from '@/contexts/BudgetContext';
import { cn } from '@/lib/utils';
import type { PageMeta } from '@/types/auth';
import { STOCK_STATE_LABELS, type StockState } from '@/types/stock';

const money = (n: number | null | undefined) => (n === null || n === undefined ? '—' : n.toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }));

export interface StockStateRow {
  articleId: string; code: string; designation: string; nature: string; status: string; categoryName: string; unit: string;
  initialStock: number; openingStock: number; totalEntries: number; totalExits: number; totalAdjustments: number;
  availableStock: number; carryOverLeft: number; periodRemainder: number; minThreshold: number; criticalThreshold: number; stockState: StockState;
  unitCost: number | null; stockValue: number | null;
}
interface StockStateResult {
  data: StockStateRow[];
  meta: PageMeta;
  totals: {
    stockValue: number; initialStock: number; openingStock: number; totalEntries: number; totalExits: number; totalAdjustments: number; availableStock: number;
    carryOverLeft: number; periodRemainder: number;
    byState: Record<StockState, number>;
  };
  period: { from: string | null; to: string | null } | null;
}

const ALL = 'TOUS';
const FREE = 'LIBRE';
const signed = (n: number) => (n > 0 ? `+${n}` : n < 0 ? `−${-n}` : '0');

/**
 * État détaillé du stock : Stock disponible = Stock initial + Entrées − Sorties ± Ajustements.
 * Recalculé côté serveur depuis les mouvements validés (les annulés sont exclus).
 */
/** Date locale AAAA-MM-JJ renvoyée par l'API → JJ/MM/AAAA, sans conversion de fuseau. */
const frDate = (ymd: string) => ymd.slice(0, 10).split('-').reverse().join('/');

export function StockStatePage() {
  const options = useReferentialOptions();
  const [result, setResult] = useState<StockStateResult | null>(null);
  const [integrity, setIntegrity] = useState<{ ok: boolean; checkedArticles: number; anomalies: unknown[] } | null>(null);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState(ALL);
  const [nature, setNature] = useState(ALL);
  const [state, setState] = useState(ALL);
  const [status, setStatus] = useState('ACTIF');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  // Exercice (année civile) par défaut ; « Période libre » pour des dates quelconques
  const budget = useCurrentBudget();
  const years = useExerciseYears();
  const [year, setYear] = useState(String(new Date().getFullYear()));
  const free = year === FREE;
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(50);
  const debounced = useDebounce(search);
  const withPeriod = !free || !!(from || to);
  /** Lecture « exercice » du budget d'investissement : acquisitions de l'année et reliquat antérieur séparés */
  const biYear = !free && budget === 'INVESTISSEMENT';
  const openingLabel = !withPeriod ? 'Stock initial' : biYear ? 'Reliquat antérieur' : !free ? `Report au 01/01/${year}` : 'Stock début';
  const closingLabel = free ? 'Disponible' : `Stock au 31/12/${year}`;
  const cols = biYear ? 15 : 13;

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const { data } = await api.get<StockStateResult>('/stock/state', {
        params: {
          page, pageSize,
          search: debounced || undefined,
          categoryId: category === ALL ? undefined : category,
          nature: nature === ALL ? undefined : nature,
          stockState: state === ALL ? undefined : state,
          status,
          year: free ? undefined : year,
          from: free ? from || undefined : undefined,
          to: free ? to || undefined : undefined,
        },
      });
      setResult(data);
    } catch (e) {
      toast.error(getErrorMessage(e));
    } finally {
      setLoading(false);
    }
  }, [page, pageSize, debounced, category, nature, state, status, from, to, year, free]);

  useEffect(() => {
    void load();
  }, [load]);
  useEffect(() => setPage(1), [debounced, category, nature, state, status, from, to, year, pageSize]);
  useEffect(() => {
    api.get<{ data: { ok: boolean; checkedArticles: number; anomalies: unknown[] } }>('/stock/integrity').then((r) => setIntegrity(r.data.data)).catch(() => undefined);
  }, []);

  const t = result?.totals;
  const periodLabel = !free
    ? `exercice ${year}`
    : result?.period
    ? `du ${result.period.from ? frDate(result.period.from) : 'début'} au ${result.period.to ? frDate(result.period.to) : "aujourd'hui"}`
    : `au ${new Date().toLocaleDateString('fr-FR')}`;

  return (
    <>
      <PageHeader
        title="Situation du stock"
        description={
          free
            ? `Stock disponible = stock initial + entrées − sorties ± ajustements, ${periodLabel}. Mouvements annulés exclus.`
            : biYear
              ? `Exercice ${year} : l'exercice d'investissement se clôture au 31/12. Les acquisitions de l'année sont suivies à part du reliquat des exercices antérieurs, que les sorties consomment en premier.`
              : `Exercice ${year} : le stock au 31/12/${Number(year) - 1} est reporté en ouverture, et le stock au 31/12/${year} sera reporté sur ${Number(year) + 1}.`
        }
        actions={
          <div className="flex gap-2 print:hidden">
            <Button variant="outline" onClick={() => void load()} disabled={loading}><RefreshCw className={cn(loading && 'animate-spin')} /> Actualiser</Button>
            <ExportMenu
              path="/reports/stock-state"
              fileName="situation-du-stock"
              params={{ search: debounced, categoryId: category === ALL ? undefined : category, nature: nature === ALL ? undefined : nature, stockState: state === ALL ? undefined : state, status, year: free ? undefined : year, from: free ? from : undefined, to: free ? to : undefined }}
            />
            <Button variant="outline" onClick={() => window.print()}><Printer /> Imprimer</Button>
          </div>
        }
      />

      <div className="mb-4"><BudgetPill /></div>

      {integrity && (
        <div className={cn('mb-4 flex items-center gap-2 rounded-md border px-3 py-2 text-sm print:hidden', integrity.ok ? 'border-success/40 bg-success/10 text-success' : 'border-destructive/40 bg-destructive/10 text-destructive')}>
          {integrity.ok ? <CheckCircle2 className="size-4" /> : <ShieldAlert className="size-4" />}
          {integrity.ok
            ? `Cohérence vérifiée : le stock de ${integrity.checkedArticles} articles correspond exactement à l'historique des mouvements.`
            : `${integrity.anomalies.length} écart(s) détecté(s) entre soldes et mouvements : contactez l'administrateur.`}
        </div>
      )}

      <Card className="gap-0 overflow-hidden py-0 print:border-0 print:shadow-none">
        <div className="space-y-2 border-b p-3 print:hidden">
          <div className="flex flex-wrap gap-2">
            <SearchInput value={search} onChange={setSearch} placeholder="Rechercher un article (code, désignation, référence)..." />
            <Select value={category} onValueChange={setCategory}>
              <SelectTrigger className="w-56" aria-label="Catégorie"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL}>Toutes les catégories</SelectItem>
                {options?.categories.map((c) => <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>)}
              </SelectContent>
            </Select>
            <Select value={nature} onValueChange={setNature}>
              <SelectTrigger className="w-44" aria-label="Nature"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL}>Toutes natures</SelectItem>
                <SelectItem value="CONSOMMABLE">Consommables</SelectItem>
                <SelectItem value="DURABLE">Équipements durables</SelectItem>
              </SelectContent>
            </Select>
            <Select value={state} onValueChange={setState}>
              <SelectTrigger className="w-40" aria-label="État du stock"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL}>Tous les états</SelectItem>
                {(Object.keys(STOCK_STATE_LABELS) as StockState[]).map((s) => <SelectItem key={s} value={s}>{STOCK_STATE_LABELS[s]}</SelectItem>)}
              </SelectContent>
            </Select>
            <Select value={status} onValueChange={setStatus}>
              <SelectTrigger className="w-40" aria-label="Statut des articles"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="ACTIF">Articles actifs</SelectItem>
                <SelectItem value="INACTIF">Désactivés</SelectItem>
                <SelectItem value="TOUS">Tous les articles</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="flex flex-wrap items-center gap-1.5 text-sm">
            <span className="text-muted-foreground">Exercice</span>
            <Select value={year} onValueChange={setYear}>
              <SelectTrigger className="w-40" aria-label="Exercice"><SelectValue /></SelectTrigger>
              <SelectContent>
                {years.map((y) => <SelectItem key={y} value={String(y)}>{y}</SelectItem>)}
                <SelectItem value={FREE}>Période libre</SelectItem>
              </SelectContent>
            </Select>
            {free && (
              <>
                <span className="ml-2 text-muted-foreground">du</span>
                <Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="w-40" aria-label="Date de début" />
                <span className="text-muted-foreground">au</span>
                <Input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="w-40" aria-label="Date de fin" />
                {(from || to) && <Button variant="ghost" size="sm" onClick={() => { setFrom(''); setTo(''); }}>Effacer la période</Button>}
              </>
            )}
          </div>
        </div>

        <div className="hidden p-2 text-sm print:block">
          <strong>Situation du stock</strong> - <BudgetPill /> - {periodLabel} - imprimé le {new Date().toLocaleString('fr-FR')}
        </div>

        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow className="bg-muted/40 hover:bg-muted/40">
                <TableHead className="pl-4">Code</TableHead>
                <TableHead>Désignation</TableHead>
                <TableHead>Catégorie</TableHead>
                <TableHead>Unité</TableHead>
                <TableHead className="text-right">{openingLabel}</TableHead>
                <TableHead className="text-right">{biYear ? `Acquisitions ${year}` : 'Entrées'}</TableHead>
                <TableHead className="text-right">Sorties</TableHead>
                <TableHead className="text-right">Ajustements</TableHead>
                <TableHead className="text-right">{closingLabel}</TableHead>
                {biYear && <TableHead className="text-right">Reste de l'exercice {year}</TableHead>}
                {biYear && <TableHead className="text-right">Reliquat restant</TableHead>}
                <TableHead className="text-right">Coût moyen</TableHead>
                <TableHead className="text-right">Valeur</TableHead>
                <TableHead className="text-right">Seuil min.</TableHead>
                <TableHead className="pr-4">État</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {loading && !result
                ? Array.from({ length: 10 }, (_, i) => <TableRow key={i}><TableCell colSpan={cols} className="pl-4"><Skeleton className="h-6 w-full" /></TableCell></TableRow>)
                : result?.data.map((r) => (
                    <TableRow key={r.articleId} className={cn(r.status === 'INACTIF' && 'opacity-60')}>
                      <TableCell className="pl-4 font-mono text-xs">
                        <Link to={`/situations/fiche-stock/${r.articleId}`} className="hover:underline" title="Fiche de stock">{r.code}</Link>
                      </TableCell>
                      <TableCell className="font-medium">{r.designation}</TableCell>
                      <TableCell className="text-sm text-muted-foreground">{r.categoryName}</TableCell>
                      <TableCell className="text-sm">{r.unit}</TableCell>
                      <TableCell className="text-right tabular-nums">{withPeriod ? r.openingStock : r.initialStock}</TableCell>
                      <TableCell className="text-right text-success tabular-nums">{r.totalEntries ? `+${r.totalEntries}` : '0'}</TableCell>
                      <TableCell className="text-right text-destructive tabular-nums">{r.totalExits ? `−${r.totalExits}` : '0'}</TableCell>
                      <TableCell className="text-right tabular-nums">{signed(r.totalAdjustments)}</TableCell>
                      <TableCell className="text-right font-semibold tabular-nums">{r.availableStock}</TableCell>
                      {biYear && <TableCell className="text-right tabular-nums">{r.periodRemainder}</TableCell>}
                      {biYear && <TableCell className="text-right text-muted-foreground tabular-nums">{r.carryOverLeft}</TableCell>}
                      <TableCell className="text-right text-muted-foreground tabular-nums">{money(r.unitCost)}</TableCell>
                      <TableCell className="text-right tabular-nums">{money(r.stockValue)}</TableCell>
                      <TableCell className="text-right text-muted-foreground tabular-nums">{r.minThreshold}</TableCell>
                      <TableCell className="pr-4"><StockStateBadge state={r.stockState} /></TableCell>
                    </TableRow>
                  ))}
              {result && result.data.length === 0 && (
                <TableRow><TableCell colSpan={cols} className="py-10 text-center text-muted-foreground">Aucun article ne correspond aux critères</TableCell></TableRow>
              )}
            </TableBody>
            {t && result!.data.length > 0 && (
              <TableFooter>
                <TableRow className="font-semibold">
                  <TableCell className="pl-4" colSpan={4}>Total ({result!.meta.total} articles)</TableCell>
                  <TableCell className="text-right tabular-nums">{withPeriod ? t.openingStock : t.initialStock}</TableCell>
                  <TableCell className="text-right text-success tabular-nums">+{t.totalEntries}</TableCell>
                  <TableCell className="text-right text-destructive tabular-nums">−{t.totalExits}</TableCell>
                  <TableCell className="text-right tabular-nums">{signed(t.totalAdjustments)}</TableCell>
                  <TableCell className="text-right tabular-nums">{t.availableStock}</TableCell>
                  {biYear && <TableCell className="text-right tabular-nums">{t.periodRemainder}</TableCell>}
                  {biYear && <TableCell className="text-right tabular-nums">{t.carryOverLeft}</TableCell>}
                  <TableCell />
                  <TableCell className="text-right tabular-nums">{money(t.stockValue)}</TableCell>
                  <TableCell colSpan={2} className="pr-4 text-xs font-normal text-muted-foreground">
                    {(Object.keys(t.byState) as StockState[]).filter((s) => t.byState[s]).map((s) => `${t.byState[s]} ${STOCK_STATE_LABELS[s].toLowerCase()}`).join(' · ')}
                  </TableCell>
                </TableRow>
              </TableFooter>
            )}
          </Table>
        </div>
        {result && <div className="print:hidden"><DataPagination meta={result.meta} onPageChange={setPage} onPageSizeChange={setPageSize} /></div>}
      </Card>
    </>
  );
}
