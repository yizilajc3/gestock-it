import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { useSearchParams } from 'react-router-dom';
import { CalendarRange, FileText, Loader2, Mail, MailX, Play } from 'lucide-react';
import { toast } from 'sonner';
import { Can } from '@/components/auth/RouteGuards';
import { PageHeader } from '@/components/PageHeader';
import { ExportMenu } from '@/components/data/ExportMenu';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { api, getErrorMessage } from '@/lib/api';
import { cn } from '@/lib/utils';

interface ReportSummary { id: string; title: string; message: string; triggeredAt: string; emailSentAt: string | null; emailError: string | null }
interface StockLine { articleId: string; code: string; designation: string; unit: string; available: number; minThreshold: number }
interface Report {
  period: { from: string; to: string; days: number };
  totals: { quantity: number; movements: number };
  topArticles: { code: string; designation: string; unit: string; quantity: number; movements: number }[];
  departments: { name: string; quantity: number; movements: number }[];
  lowStock: StockLine[];
  outOfStock: StockLine[];
  recommendations: (StockLine & { consumedInPeriod: number; suggestedQuantity: number })[];
}

function SimpleTable({ headers, rows, empty }: { headers: { label: string; right?: boolean }[]; rows: ReactNode[][]; empty: string }) {
  if (!rows.length) return <p className="py-2 text-sm text-muted-foreground">{empty}</p>;
  return (
    <div className="overflow-x-auto rounded-md border">
      <Table>
        <TableHeader><TableRow className="bg-muted/40 hover:bg-muted/40">{headers.map((h) => <TableHead key={h.label} className={cn(h.right && 'text-right')}>{h.label}</TableHead>)}</TableRow></TableHeader>
        <TableBody>{rows.map((r, i) => <TableRow key={i}>{r.map((c, j) => <TableCell key={j} className={cn(headers[j].right && 'text-right tabular-nums')}>{c}</TableCell>)}</TableRow>)}</TableBody>
      </Table>
    </div>
  );
}

/** Rapports de consommation générés automatiquement tous les 15 jours. */
export function PeriodicReportsPage() {
  const [params, setParams] = useSearchParams();
  const [list, setList] = useState<ReportSummary[] | null>(null);
  const [report, setReport] = useState<(ReportSummary & { payload: Report }) | null>(null);
  const [generating, setGenerating] = useState(false);
  const selected = params.get('id');

  const loadList = useCallback(async () => {
    try {
      const { data } = await api.get<{ data: ReportSummary[] }>('/alerts/reports', { params: { pageSize: 50 } });
      setList(data.data);
      if (!selected && data.data[0]) setParams({ id: data.data[0].id }, { replace: true });
    } catch (e) {
      toast.error(getErrorMessage(e));
    }
  }, [selected, setParams]);

  useEffect(() => {
    void loadList();
  }, [loadList]);

  useEffect(() => {
    if (!selected) return;
    api.get<{ data: ReportSummary & { payload: Report } }>(`/alerts/reports/${selected}`).then((r) => setReport(r.data.data)).catch((e) => toast.error(getErrorMessage(e)));
  }, [selected]);

  async function generate() {
    setGenerating(true);
    try {
      const { data } = await api.post<{ data: { result?: { created: boolean; reason: string | null; log: { id: string } | null } } }>('/settings/alert-rules/RAPPORT_PERIODIQUE/run');
      const r = data.data.result;
      if (r?.created) toast.success('Rapport généré et diffusé');
      else toast.info(r?.reason ?? 'Aucun rapport généré');
      await loadList();
      if (r?.log) setParams({ id: r.log.id });
    } catch (e) {
      toast.error(getErrorMessage(e));
    } finally {
      setGenerating(false);
    }
  }

  const fmt = (ymd: string) => new Date(`${ymd}T12:00:00Z`).toLocaleDateString('fr-FR');
  const p = report?.payload;

  return (
    <>
      <PageHeader
        title="Rapports périodiques"
        description="Rapport de consommation généré automatiquement tous les 15 jours, notifié dans l'application et envoyé par email aux destinataires configurés."
        actions={
          <>
            {selected && <ExportMenu path={`/reports/periodic/${selected}`} fileName="rapport-periodique" />}
            <Can permission="alerts.configure">
              <Button variant="outline" onClick={() => void generate()} disabled={generating}>{generating ? <Loader2 className="animate-spin" /> : <Play />} Générer maintenant</Button>
            </Can>
          </>
        }
      />
      <div className="grid gap-4 lg:grid-cols-[280px_1fr]">
        <Card className="gap-0 py-2">
          {!list ? <div className="space-y-2 p-3">{Array.from({ length: 4 }, (_, i) => <Skeleton key={i} className="h-12" />)}</div>
            : list.length === 0 ? <p className="p-4 text-sm text-muted-foreground">Aucun rapport généré pour le moment.</p>
            : (
              <ul>
                {list.map((r) => (
                  <li key={r.id}>
                    <button type="button" onClick={() => setParams({ id: r.id })}
                      className={cn('flex w-full items-start gap-2 px-3 py-2 text-left hover:bg-accent/50', selected === r.id && 'bg-primary/10')}>
                      <FileText className="mt-0.5 size-4 shrink-0 text-primary" />
                      <span className="min-w-0">
                        <span className="block text-sm font-medium">{r.title.replace('Rapport de consommation ', '')}</span>
                        <span className="block text-xs text-muted-foreground">Généré le {new Date(r.triggeredAt).toLocaleDateString('fr-FR')}</span>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
        </Card>

        {!p || !report ? (
          list?.length ? <Skeleton className="h-96" /> : null
        ) : (
          <div className="min-w-0 space-y-4">
            <Card>
              <CardHeader>
                <CardTitle className="flex flex-wrap items-center gap-2"><CalendarRange className="size-4" /> Du {fmt(p.period.from)} au {fmt(p.period.to)}</CardTitle>
                <p className="text-sm text-muted-foreground">
                  {p.totals.quantity} unité(s) sortie(s) · {p.totals.movements} bon(s) de sortie · {p.outOfStock.length} rupture(s) · {p.lowStock.length} stock(s) faible(s)
                </p>
                <p className="flex items-center gap-1.5 text-xs">
                  {report.emailSentAt ? <><Mail className="size-3.5 text-success" /> Envoyé par email le {new Date(report.emailSentAt).toLocaleString('fr-FR')}</>
                    : <><MailX className="size-3.5 text-muted-foreground" /> Email non envoyé{report.emailError ? ` : ${report.emailError}` : ''}</>}
                </p>
              </CardHeader>
            </Card>
            <div className="grid gap-4 xl:grid-cols-2">
              <Card><CardHeader><CardTitle>Articles les plus sortis</CardTitle></CardHeader><CardContent>
                <SimpleTable headers={[{ label: 'Article' }, { label: 'Quantité', right: true }, { label: 'Bons', right: true }]} empty="Aucune sortie sur la période"
                  rows={p.topArticles.map((a) => [<span key="a"><span className="font-mono text-xs text-muted-foreground">{a.code}</span> {a.designation}</span>, `${a.quantity} ${a.unit}`, a.movements])} />
              </CardContent></Card>
              <Card><CardHeader><CardTitle>Départements concernés</CardTitle></CardHeader><CardContent>
                <SimpleTable headers={[{ label: 'Département' }, { label: 'Quantité', right: true }, { label: 'Bons', right: true }]} empty="Aucun"
                  rows={p.departments.map((d) => [d.name, d.quantity, d.movements])} />
              </CardContent></Card>
              <Card><CardHeader><CardTitle className="text-destructive">Articles en rupture ({p.outOfStock.length})</CardTitle></CardHeader><CardContent>
                <SimpleTable headers={[{ label: 'Article' }, { label: 'Seuil min.', right: true }]} empty="Aucune rupture"
                  rows={p.outOfStock.map((s) => [`${s.code} - ${s.designation}`, s.minThreshold])} />
              </CardContent></Card>
              <Card><CardHeader><CardTitle>Articles en stock faible ({p.lowStock.length})</CardTitle></CardHeader><CardContent>
                <SimpleTable headers={[{ label: 'Article' }, { label: 'Disponible', right: true }, { label: 'Seuil min.', right: true }]} empty="Aucun"
                  rows={p.lowStock.map((s) => [`${s.code} - ${s.designation}`, `${s.available} ${s.unit}`, s.minThreshold])} />
              </CardContent></Card>
            </div>
            <Card><CardHeader>
              <CardTitle>Recommandations de réapprovisionnement</CardTitle>
              <p className="text-sm text-muted-foreground">Quantité conseillée : de quoi revenir au double du seuil minimum, ou couvrir 30 jours au rythme observé si c'est davantage.</p>
            </CardHeader><CardContent>
              <SimpleTable headers={[{ label: 'Article' }, { label: 'Disponible', right: true }, { label: 'Consommé (période)', right: true }, { label: 'Quantité conseillée', right: true }]} empty="Aucun réapprovisionnement nécessaire"
                rows={p.recommendations.map((s) => [`${s.code} - ${s.designation}`, s.available, s.consumedInPeriod, <strong key="q">{s.suggestedQuantity} {s.unit}</strong>])} />
            </CardContent></Card>
          </div>
        )}
      </div>
    </>
  );
}
