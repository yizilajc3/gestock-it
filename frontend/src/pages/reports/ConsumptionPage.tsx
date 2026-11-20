import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Flame, Hash, Package, RefreshCw, TrendingUp, Users } from 'lucide-react';
import { toast } from 'sonner';
import { ChartCard } from '@/components/analytics/ChartCard';
import { DailyBarChart, RankBarChart } from '@/components/analytics/charts';
import { PeriodFilter, periodParams, periodReady, type PeriodValue } from '@/components/analytics/PeriodFilter';
import { ExportMenu } from '@/components/data/ExportMenu';
import { PageHeader } from '@/components/PageHeader';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { api, getErrorMessage } from '@/lib/api';
import { cn } from '@/lib/utils';

type OrgLevel = 'department' | 'direction' | 'unit' | 'service';
interface TopArticle { articleId: string; code: string; designation: string; unit: string; nature: string; quantity: number; movements: number; beneficiaries: number }
interface OrgRow { id: string; code: string; name: string; quantity: number; movements: number; articles: number; beneficiaries: number }
interface ConsumptionData {
  period: { label: string; from: string; to: string; days: number };
  totals: { quantity: number; movements: number; articles: number; beneficiaries: number };
  topArticles: { byQuantity: TopArticle[]; byMovements: TopArticle[] };
  topConsumables: TopArticle[];
  byOrg: Record<OrgLevel, OrgRow[]>;
  topBeneficiaries: { id: string; matricule: string; name: string; service: string; quantity: number; movements: number; articles: number }[];
  evolution15d: { date: string; quantity: number; movements: number }[];
  rising: {
    params: { periodDays: number; increasePercent: number; minQuantity: number };
    items: { articleId: string; code: string; designation: string; unit: string; currentQuantity: number; previousQuantity: number; movements: number; increasePercent: number | null; available: number; coverageDays: number | null }[];
  };
}

export type ConsumptionFocus = 'articles' | 'departments' | 'services';

const nf = new Intl.NumberFormat('fr-FR');
const LEVELS: { key: OrgLevel; label: string }[] = [
  { key: 'department', label: 'Départements' },
  { key: 'direction', label: 'Directions' },
  { key: 'unit', label: 'Unités' },
  { key: 'service', label: 'Services' },
];
const TITLES: Record<ConsumptionFocus, { title: string; description: string }> = {
  articles: { title: 'Articles les plus consommés', description: 'Classements des sorties : quantité totale sortie et nombre de sorties, présentés séparément.' },
  departments: { title: 'Consommation par département', description: 'Répartition des sorties par département, direction et unité.' },
  services: { title: 'Consommation par service', description: 'Répartition des sorties par service et par bénéficiaire.' },
};

function Stat({ label, value, icon: Icon }: { label: string; value: number; icon: typeof Package }) {
  return (
    <Card className="flex-row items-center gap-3 p-4">
      <div className="flex size-10 items-center justify-center rounded-lg bg-primary/10 text-primary"><Icon className="size-5" /></div>
      <div>
        <div className="text-xs text-muted-foreground">{label}</div>
        <div className="text-2xl font-semibold tabular-nums">{nf.format(value)}</div>
      </div>
    </Card>
  );
}

function Toggle<T extends string>({ value, onChange, options, label }: { value: T; onChange: (v: T) => void; options: { value: T; label: string }[]; label: string }) {
  return (
    <div className="flex rounded-md border p-0.5" role="tablist" aria-label={label}>
      {options.map((o) => (
        <button key={o.value} role="tab" aria-selected={value === o.value} onClick={() => onChange(o.value)}
          className={cn('rounded px-2 py-0.5 text-xs', value === o.value ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground')}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

/** Analyse des consommations (sorties validées), filtrée par période. */
export function ConsumptionPage({ focus = 'articles' }: { focus?: ConsumptionFocus }) {
  const [period, setPeriod] = useState<PeriodValue>({ period: '30d' });
  const [data, setData] = useState<ConsumptionData | null>(null);
  const [loading, setLoading] = useState(true);
  const [rankBy, setRankBy] = useState<'quantity' | 'movements'>('quantity');
  const [level, setLevel] = useState<OrgLevel>(focus === 'services' ? 'service' : 'department');

  const load = useCallback(async () => {
    if (!periodReady(period)) return;
    setLoading(true);
    try {
      const { data: res } = await api.get<{ data: ConsumptionData }>('/analytics/consumption', { params: periodParams(period) });
      setData(res.data);
    } catch (e) {
      toast.error(getErrorMessage(e));
    } finally {
      setLoading(false);
    }
  }, [period]);

  useEffect(() => {
    void load();
  }, [load]);

  const top = data ? (rankBy === 'quantity' ? data.topArticles.byQuantity : data.topArticles.byMovements) : [];
  const org = data?.byOrg[level] ?? [];
  const levelLabel = LEVELS.find((l) => l.key === level)!.label;

  const topCard = data && (
    <ChartCard
      title="Classement des articles les plus sortis"
      description={rankBy === 'quantity' ? 'Par quantité totale sortie' : 'Par nombre de sorties (bons)'}
      action={<Toggle label="Critère de classement" value={rankBy} onChange={setRankBy} options={[{ value: 'quantity', label: 'Quantité' }, { value: 'movements', label: 'Nombre de sorties' }]} />}
      empty={!top.length}
      table={{
        columns: [{ header: 'Rang' }, { header: 'Article' }, { header: 'Quantité sortie', align: 'right' }, { header: 'Nombre de sorties', align: 'right' }, { header: 'Bénéficiaires', align: 'right' }],
        rows: top.map((a, i) => [i + 1, `${a.code} - ${a.designation}`, `${a.quantity} ${a.unit}`, a.movements, a.beneficiaries]),
      }}
    >
      <RankBarChart
        ariaLabel={`Articles les plus sortis par ${rankBy === 'quantity' ? 'quantité' : 'nombre de sorties'}`}
        unitLabel={rankBy === 'quantity' ? 'Quantité sortie' : 'Nombre de sorties'}
        data={top.map((a) => ({
          key: a.articleId, label: a.designation, value: rankBy === 'quantity' ? a.quantity : a.movements,
          detail: rankBy === 'quantity' ? `${a.movements} sortie(s)` : `${a.quantity} ${a.unit} au total`,
        }))}
      />
    </ChartCard>
  );

  const orgCard = data && (
    <ChartCard
      title={`Consommation par ${levelLabel.toLowerCase().replace(/s$/, '')}`}
      description="Quantités sorties ; le nombre de sorties est dans l'infobulle et le tableau"
      action={<Toggle label="Niveau" value={level} onChange={setLevel} options={LEVELS.map((l) => ({ value: l.key, label: l.label }))} />}
      empty={!org.length}
      table={{
        columns: [{ header: levelLabel.replace(/s$/, '') }, { header: 'Quantité', align: 'right' }, { header: 'Sorties', align: 'right' }, { header: 'Articles', align: 'right' }, { header: 'Bénéficiaires', align: 'right' }],
        rows: org.map((o) => [o.name, o.quantity, o.movements, o.articles, o.beneficiaries]),
      }}
    >
      <RankBarChart ariaLabel={`Consommation par ${levelLabel}`} unitLabel="Quantité sortie"
        data={org.slice(0, 10).map((o) => ({ key: o.id, label: o.name, value: o.quantity, detail: `${o.movements} sortie(s) · ${o.beneficiaries} bénéficiaire(s)` }))} />
    </ChartCard>
  );

  return (
    <>
      <PageHeader
        title={TITLES[focus].title}
        description={TITLES[focus].description}
        actions={
          <>
            <Button variant="outline" onClick={() => void load()} disabled={loading}><RefreshCw className={cn(loading && 'animate-spin')} /> Actualiser</Button>
            {periodReady(period) && <ExportMenu path="/reports/consumption" fileName="analyse-consommation" params={periodParams(period)} />}
          </>
        }
      />
      <div className="mb-4"><PeriodFilter value={period} onChange={setPeriod} /></div>

      {!data ? (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">{Array.from({ length: 4 }, (_, i) => <Skeleton key={i} className="h-[76px]" />)}</div>
      ) : (
        <div className={cn('space-y-4 transition-opacity', loading && 'opacity-60')}>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <Stat label="Quantité totale sortie" value={data.totals.quantity} icon={Package} />
            <Stat label="Nombre de sorties (bons)" value={data.totals.movements} icon={Hash} />
            <Stat label="Articles différents" value={data.totals.articles} icon={TrendingUp} />
            <Stat label="Bénéficiaires servis" value={data.totals.beneficiaries} icon={Users} />
          </div>

          <div className="grid gap-4 xl:grid-cols-2">
            {focus === 'articles' ? <>{topCard}{orgCard}</> : <>{orgCard}{topCard}</>}

            <ChartCard
              title="Évolution de la consommation sur 15 jours"
              description={`Quantités sorties par jour jusqu'au ${new Date(`${data.period.to}T12:00:00Z`).toLocaleDateString('fr-FR')}`}
              empty={!data.evolution15d.some((p) => p.quantity)}
              table={{
                columns: [{ header: 'Date' }, { header: 'Quantité sortie', align: 'right' }, { header: 'Sorties', align: 'right' }],
                rows: data.evolution15d.map((p) => [new Date(`${p.date}T12:00:00Z`).toLocaleDateString('fr-FR'), p.quantity, p.movements]),
              }}
            >
              <DailyBarChart points={data.evolution15d} unitLabel="Quantité sortie" ariaLabel="Quantités sorties par jour sur 15 jours" />
            </ChartCard>

            <ChartCard
              title="Consommables les plus sortis"
              description="Classés par nombre de sorties (fréquence des demandes)"
              empty={!data.topConsumables.length}
              table={{
                columns: [{ header: 'Consommable' }, { header: 'Sorties', align: 'right' }, { header: 'Quantité', align: 'right' }],
                rows: data.topConsumables.map((a) => [`${a.code} - ${a.designation}`, a.movements, `${a.quantity} ${a.unit}`]),
              }}
            >
              <RankBarChart ariaLabel="Consommables par nombre de sorties" unitLabel="Nombre de sorties"
                data={data.topConsumables.map((a) => ({ key: a.articleId, label: a.designation, value: a.movements, detail: `${a.quantity} ${a.unit} au total` }))} />
            </ChartCard>
          </div>

          <Card className="gap-0 overflow-hidden pb-0">
            <div className="flex flex-wrap items-start justify-between gap-2 px-6 pb-4">
              <div>
                <h2 className="flex items-center gap-2 font-semibold"><Flame className="size-4 text-warning" /> Consommation en forte hausse</h2>
                <p className="mt-1 text-sm text-muted-foreground">
                  Consommables dont les sorties de la période dépassent d'au moins {data.rising.params.increasePercent} % celles de la période précédente
                  de même durée (minimum {data.rising.params.minQuantity} unités).
                </p>
              </div>
            </div>
            <div className="overflow-x-auto border-t">
              <Table>
                <TableHeader>
                  <TableRow className="bg-muted/40 hover:bg-muted/40">
                    <TableHead className="pl-4">Article</TableHead>
                    <TableHead className="text-right">Période précédente</TableHead>
                    <TableHead className="text-right">Période</TableHead>
                    <TableHead className="text-right">Évolution</TableHead>
                    <TableHead className="text-right">Sorties</TableHead>
                    <TableHead className="text-right">Disponible</TableHead>
                    <TableHead className="pr-4 text-right">Couverture estimée</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {data.rising.items.map((r) => (
                    <TableRow key={r.articleId}>
                      <TableCell className="pl-4">
                        <Link to={`/articles/${r.articleId}`} className="font-medium hover:underline">{r.designation}</Link>
                        <div className="font-mono text-xs text-muted-foreground">{r.code}</div>
                      </TableCell>
                      <TableCell className="text-right tabular-nums">{r.previousQuantity}</TableCell>
                      <TableCell className="text-right font-semibold tabular-nums">{r.currentQuantity} <span className="text-xs font-normal text-muted-foreground">{r.unit}</span></TableCell>
                      <TableCell className="text-right">
                        <Badge className="bg-warning/20 text-warning-foreground dark:text-warning">
                          <TrendingUp /> {r.increasePercent === null ? 'Nouvelle demande' : `+${r.increasePercent} %`}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-right tabular-nums">{r.movements}</TableCell>
                      <TableCell className="text-right tabular-nums">{r.available}</TableCell>
                      <TableCell className={cn('pr-4 text-right tabular-nums', r.coverageDays !== null && r.coverageDays < 15 && 'font-medium text-destructive')}>
                        {r.coverageDays === null ? '—' : `${r.coverageDays} jour(s)`}
                      </TableCell>
                    </TableRow>
                  ))}
                  {data.rising.items.length === 0 && (
                    <TableRow><TableCell colSpan={7} className="py-8 text-center text-muted-foreground">Aucune hausse anormale sur la période</TableCell></TableRow>
                  )}
                </TableBody>
              </Table>
            </div>
          </Card>

          <Card className="gap-0 overflow-hidden pb-0">
            <h2 className="px-6 pb-4 font-semibold">Bénéficiaires ayant reçu le plus d'articles</h2>
            <div className="overflow-x-auto border-t">
              <Table>
                <TableHeader>
                  <TableRow className="bg-muted/40 hover:bg-muted/40">
                    <TableHead className="w-12 pl-4">Rang</TableHead>
                    <TableHead>Bénéficiaire</TableHead>
                    <TableHead>Service</TableHead>
                    <TableHead className="text-right">Quantité reçue</TableHead>
                    <TableHead className="text-right">Sorties</TableHead>
                    <TableHead className="pr-4 text-right">Articles différents</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {data.topBeneficiaries.map((b, i) => (
                    <TableRow key={b.id}>
                      <TableCell className="pl-4 text-muted-foreground tabular-nums">{i + 1}</TableCell>
                      <TableCell><div className="font-medium">{b.name}</div><div className="font-mono text-xs text-muted-foreground">{b.matricule}</div></TableCell>
                      <TableCell className="text-sm text-muted-foreground">{b.service}</TableCell>
                      <TableCell className="text-right font-semibold tabular-nums">{b.quantity}</TableCell>
                      <TableCell className="text-right tabular-nums">{b.movements}</TableCell>
                      <TableCell className="pr-4 text-right tabular-nums">{b.articles}</TableCell>
                    </TableRow>
                  ))}
                  {data.topBeneficiaries.length === 0 && (
                    <TableRow><TableCell colSpan={6} className="py-8 text-center text-muted-foreground">Aucune sortie sur la période</TableCell></TableRow>
                  )}
                </TableBody>
              </Table>
            </div>
          </Card>
        </div>
      )}
    </>
  );
}
