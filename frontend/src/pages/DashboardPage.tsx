import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowDownToLine, ArrowUpFromLine, Boxes, Layers, OctagonX, Package, RefreshCw, ShoppingCart, TriangleAlert, Target,
} from 'lucide-react';
import { toast } from 'sonner';
import { ChartCard } from '@/components/analytics/ChartCard';
import { FlowChart, RankBarChart, type FlowPoint } from '@/components/analytics/charts';
import { PeriodFilter, periodParams, periodReady, type PeriodValue } from '@/components/analytics/PeriodFilter';
import { PageHeader } from '@/components/PageHeader';
import { useCurrentBudget } from '@/contexts/BudgetContext';
import { BUDGET_INFO } from '@/lib/budget';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { useAuth } from '@/contexts/AuthContext';
import { api, getErrorMessage } from '@/lib/api';
import { cn } from '@/lib/utils';

type OrgLevel = 'department' | 'direction' | 'unit' | 'service';
interface OrgRow { id: string; code: string; name: string; quantity: number; movements: number; articles: number; beneficiaries: number }
interface DashboardData {
  period: { preset: string; from: string; to: string; label: string; days: number };
  kpis: {
    stockValue: number; unvaluedArticles: number; totalArticles: number; totalQuantity: number; categories: number; outOfStock: number; lowStock: number; toReorder: number;
    entries: { vouchers: number; quantity: number }; exits: { vouchers: number; quantity: number };
  };
  series: { bucket: 'day' | 'week'; points: FlowPoint[] };
  topArticles: { articleId: string; code: string; designation: string; unit: string; quantity: number; movements: number; beneficiaries: number }[];
  consumption: Record<OrgLevel, OrgRow[]>;
  stockByCategory: { categoryId: string; name: string; articles: number; quantity: number; toReorder: number }[];
}

const nf = new Intl.NumberFormat('fr-FR');
const LEVELS: { key: OrgLevel; label: string; plural: string }[] = [
  { key: 'department', label: 'Département', plural: 'départements' },
  { key: 'direction', label: 'Direction', plural: 'directions' },
  { key: 'unit', label: 'Unité', plural: 'unités' },
  { key: 'service', label: 'Service', plural: 'services' },
];
const PERIOD_KEY = 'gestock.dashboard.period';

function readPeriod(): PeriodValue {
  try {
    const v = JSON.parse(localStorage.getItem(PERIOD_KEY) ?? 'null') as PeriodValue | null;
    if (v?.period) return v;
  } catch {
    /* préférence illisible : valeur par défaut */
  }
  return { period: '30d' };
}

function Kpi({ label, value, sub, icon: Icon, tone = 'default', to }: {
  label: string; value: ReactNode; sub?: ReactNode; icon: typeof Package; tone?: 'default' | 'in' | 'out' | 'danger' | 'warning'; to?: string;
}) {
  const tones = {
    default: 'bg-primary/10 text-primary',
    in: 'bg-success/15 text-success',
    out: 'bg-destructive/10 text-destructive',
    danger: 'bg-destructive/10 text-destructive',
    warning: 'bg-warning/20 text-warning-foreground dark:text-warning',
  };
  const body = (
    <Card className={cn('flex-row items-center gap-3 p-4', to && 'transition-colors hover:bg-accent/40')}>
      <div className={cn('flex size-10 shrink-0 items-center justify-center rounded-lg', tones[tone])}><Icon className="size-5" /></div>
      <div className="min-w-0">
        <div className="truncate text-xs text-muted-foreground">{label}</div>
        <div className="text-2xl leading-tight font-semibold tabular-nums">{value}</div>
        {sub && <div className="truncate text-xs text-muted-foreground">{sub}</div>}
      </div>
    </Card>
  );
  return to ? <Link to={to} className="rounded-xl focus-visible:outline-2 focus-visible:outline-ring">{body}</Link> : body;
}

/** Tableau de bord : indicateurs clés et graphiques, filtrés par période. */
export function DashboardPage() {
  const budget = useCurrentBudget();
  const { user, can } = useAuth();
  // Indicateur des affectations de l'exercice en cours (prévu / fait)
  const [alloc, setAlloc] = useState<{ planned: number; done: number; rate: number | null; lines: number } | null>(null);
  useEffect(() => {
    if (!can('stock.view')) return;
    api.get<{ data: { totals: { planned: number; done: number; rate: number | null; lines: number } } }>('/allocations', { params: { year: new Date().getFullYear() } })
      .then((r) => setAlloc(r.data.data.totals)).catch(() => undefined);
  }, [can]);
  const [period, setPeriod] = useState<PeriodValue>(readPeriod);
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [level, setLevel] = useState<OrgLevel>('department');

  const load = useCallback(async () => {
    if (!periodReady(period)) return;
    setLoading(true);
    try {
      const { data: res } = await api.get<{ data: DashboardData }>('/analytics/dashboard', { params: periodParams(period) });
      setData(res.data);
    } catch (e) {
      toast.error(getErrorMessage(e));
    } finally {
      setLoading(false);
    }
  }, [period]);

  useEffect(() => {
    void load();
    try {
      localStorage.setItem(PERIOD_KEY, JSON.stringify(period));
    } catch {
      /* stockage indisponible */
    }
  }, [load, period]);

  const k = data?.kpis;
  const org = data?.consumption[level] ?? [];
  const levelMeta = LEVELS.find((l) => l.key === level)!;
  const fmtDay = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString('fr-FR');

  return (
    <>
      <PageHeader
        title={`Tableau de bord · ${BUDGET_INFO[budget].code}`}
        description={`Bonjour ${user?.firstName ?? ''} · ${data?.period.label ?? 'Chargement...'}${data && data.period.preset !== 'today' ? ` (${fmtDay(data.period.from)} – ${fmtDay(data.period.to)})` : ''}`}
        actions={<Button variant="outline" onClick={() => void load()} disabled={loading}><RefreshCw className={cn(loading && 'animate-spin')} /> Actualiser</Button>}
      />

      <div className="mb-4"><PeriodFilter value={period} onChange={setPeriod} /></div>

      {!k ? (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">{Array.from({ length: 8 }, (_, i) => <Skeleton key={i} className="h-[82px]" />)}</div>
      ) : (
        <div className={cn('grid gap-3 transition-opacity sm:grid-cols-2 xl:grid-cols-4', loading && 'opacity-60')}>
          <Kpi label="Articles en stock (actifs)" value={nf.format(k.totalArticles)} icon={Package} to={can('articles.view') ? '/articles' : undefined} />
          <Kpi
            label="Valeur du stock" value={k.stockValue.toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            sub={k.unvaluedArticles ? `${k.unvaluedArticles} article(s) sans prix, non valorisé(s)` : `${nf.format(k.totalQuantity)} unités au coût moyen`}
            icon={Boxes} to={can('stock.view') ? '/situations/stock' : undefined}
          />
          {alloc && alloc.lines > 0
            ? <Kpi label={`Affectations ${new Date().getFullYear()}`} value={`${(alloc.rate ?? 0).toLocaleString('fr-FR')} %`} sub={`${nf.format(alloc.done)} fait(s) sur ${nf.format(alloc.planned)} prévu(s)`} icon={Target} tone={(alloc.rate ?? 0) >= 100 ? 'in' : 'default'} to="/situations/affectations" />
            : <Kpi label="Catégories" value={k.categories} icon={Layers} />}
          <Kpi label={`Entrées · ${data!.period.label.toLowerCase()}`} value={nf.format(k.entries.quantity)} sub={`${k.entries.vouchers} bon(s) d'entrée`} icon={ArrowDownToLine} tone="in" to="/entrees" />
          <Kpi label={`Sorties · ${data!.period.label.toLowerCase()}`} value={nf.format(k.exits.quantity)} sub={`${k.exits.vouchers} bon(s) de sortie`} icon={ArrowUpFromLine} tone="out" to="/sorties" />
          <Kpi label="Articles en rupture" value={k.outOfStock} sub="stock à zéro" icon={OctagonX} tone={k.outOfStock ? 'danger' : 'default'} to="/articles?etat=RUPTURE" />
          <Kpi label="Articles en stock faible" value={k.lowStock} sub="sous le seuil minimum" icon={TriangleAlert} tone={k.lowStock ? 'warning' : 'default'} to="/articles?etat=FAIBLE" />
          <Kpi label="À réapprovisionner" value={k.toReorder} sub="disponible ≤ seuil minimum" icon={ShoppingCart} tone={k.toReorder ? 'warning' : 'default'} to="/situations/stock" />
        </div>
      )}

      {data && (
        <div className={cn('mt-4 grid gap-4 transition-opacity xl:grid-cols-2', loading && 'opacity-60')}>
          <ChartCard
            className="xl:col-span-2"
            title="Évolution des entrées et sorties"
            description={`Quantités ${data.series.bucket === 'week' ? 'par semaine' : 'par jour'} · ${data.period.label.toLowerCase()}`}
            empty={!data.series.points.some((p) => p.entries || p.exits)}
            table={{
              columns: [{ header: data.series.bucket === 'week' ? 'Semaine du' : 'Date' }, { header: 'Entrées', align: 'right' }, { header: "Bons d'entrée", align: 'right' }, { header: 'Sorties', align: 'right' }, { header: 'Bons de sortie', align: 'right' }],
              rows: data.series.points.map((p) => [fmtDay(p.date), p.entries, p.entryVouchers, p.exits, p.exitVouchers]),
            }}
          >
            <FlowChart points={data.series.points} bucket={data.series.bucket} />
          </ChartCard>

          <ChartCard
            title="Articles les plus consommés"
            description="Top 10 par quantité sortie"
            empty={!data.topArticles.length}
            table={{
              columns: [{ header: 'Article' }, { header: 'Quantité sortie', align: 'right' }, { header: 'Bons de sortie', align: 'right' }, { header: 'Bénéficiaires', align: 'right' }],
              rows: data.topArticles.map((a) => [`${a.code} - ${a.designation}`, `${a.quantity} ${a.unit}`, a.movements, a.beneficiaries]),
            }}
          >
            <RankBarChart
              ariaLabel="Articles les plus consommés par quantité"
              unitLabel="Quantité sortie"
              data={data.topArticles.map((a) => ({ key: a.articleId, label: a.designation, value: a.quantity, detail: `${a.movements} bon(s) · ${a.unit}` }))}
            />
          </ChartCard>

          <ChartCard
            title={`Consommation par ${levelMeta.label.toLowerCase()}`}
            description={`Quantités sorties · 10 premiers ${levelMeta.plural}`}
            empty={!org.length}
            action={
              <div className="flex rounded-md border p-0.5" role="tablist" aria-label="Niveau de l'organisation">
                {LEVELS.map((l) => (
                  <button
                    key={l.key}
                    role="tab"
                    aria-selected={level === l.key}
                    onClick={() => setLevel(l.key)}
                    className={cn('rounded px-2 py-0.5 text-xs', level === l.key ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground')}
                  >
                    {l.label}
                  </button>
                ))}
              </div>
            }
            table={{
              columns: [{ header: levelMeta.label }, { header: 'Quantité sortie', align: 'right' }, { header: 'Bons', align: 'right' }, { header: 'Articles', align: 'right' }, { header: 'Bénéficiaires', align: 'right' }],
              rows: org.map((o) => [o.name, o.quantity, o.movements, o.articles, o.beneficiaries]),
            }}
          >
            <RankBarChart
              ariaLabel={`Consommation par ${levelMeta.label.toLowerCase()}`}
              unitLabel="Quantité sortie"
              data={org.map((o) => ({ key: o.id, label: o.name, value: o.quantity, detail: `${o.movements} bon(s) · ${o.beneficiaries} bénéficiaire(s)` }))}
            />
          </ChartCard>

          <ChartCard
            title="Répartition du stock par catégorie"
            description="Quantité disponible actuelle (articles actifs)"
            empty={!data.stockByCategory.length}
            table={{
              columns: [{ header: 'Catégorie' }, { header: 'Quantité disponible', align: 'right' }, { header: 'Articles', align: 'right' }, { header: 'À réapprovisionner', align: 'right' }],
              rows: data.stockByCategory.map((c) => [c.name, c.quantity, c.articles, c.toReorder]),
            }}
          >
            <RankBarChart
              ariaLabel="Stock disponible par catégorie"
              unitLabel="Quantité disponible"
              data={data.stockByCategory.map((c) => ({ key: c.categoryId, label: c.name, value: c.quantity, detail: `${c.articles} article(s)${c.toReorder ? ` · ${c.toReorder} à réapprovisionner` : ''}` }))}
            />
          </ChartCard>

          {can('stock.view') && (
            <ChartCard title="Articles à réapprovisionner" description="Disponible inférieur ou égal au seuil minimum" empty={!k?.toReorder} emptyLabel="Aucun article sous son seuil minimum">
              <ReorderList />
            </ChartCard>
          )}
        </div>
      )}
    </>
  );
}

interface StockRow { articleId: string; code: string; designation: string; unit: string; availableStock: number; minThreshold: number; stockState: string }

/** Articles sous le seuil minimum, du plus urgent au moins urgent. */
function ReorderList() {
  const [rows, setRows] = useState<StockRow[] | null>(null);
  useEffect(() => {
    Promise.all(['RUPTURE', 'CRITIQUE', 'FAIBLE'].map((s) => api.get<{ data: StockRow[] }>('/stock/state', { params: { stockState: s, pageSize: 20, sort: 'available' } })))
      .then((res) => setRows(res.flatMap((r) => r.data.data)))
      .catch(() => setRows([]));
  }, []);
  if (!rows) return <Skeleton className="h-32" />;
  return (
    <ul className="divide-y">
      {rows.slice(0, 8).map((r) => (
        <li key={r.articleId} className="flex items-center gap-3 py-2">
          <span className={cn('flex size-7 shrink-0 items-center justify-center rounded-md', r.stockState === 'FAIBLE' ? 'bg-warning/20 text-warning-foreground dark:text-warning' : 'bg-destructive/10 text-destructive')}>
            {r.stockState === 'FAIBLE' ? <TriangleAlert className="size-4" /> : <OctagonX className="size-4" />}
          </span>
          <Link to={`/articles/${r.articleId}`} className="min-w-0 flex-1 truncate text-sm font-medium hover:underline">{r.designation}</Link>
          <span className="text-sm tabular-nums"><strong>{r.availableStock}</strong> <span className="text-muted-foreground">/ min {r.minThreshold} {r.unit}</span></span>
        </li>
      ))}
    </ul>
  );
}
