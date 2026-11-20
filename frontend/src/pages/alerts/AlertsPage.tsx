import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowDownToLine, CheckCircle2, Loader2, Mail, MailX, Play, RefreshCw } from 'lucide-react';
import { toast } from 'sonner';
import { Can } from '@/components/auth/RouteGuards';
import { DataPagination } from '@/components/data/DataPagination';
import { SearchInput } from '@/components/data/SearchInput';
import { PageHeader } from '@/components/PageHeader';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { useDebounce } from '@/hooks/useDebounce';
import { api, getErrorMessage } from '@/lib/api';
import { cn } from '@/lib/utils';
import type { Paginated } from '@/types/auth';
import { ALERT_META, timeAgo, type AlertLog } from '@/types/alerts';

type AlertKind = keyof typeof ALERT_META;

/** Alertes d'un type (stock faible, ruptures, forte consommation) : en cours ou historique. */
export function AlertsPage({ type }: { type: AlertKind }) {
  const meta = ALERT_META[type];
  const [status, setStatus] = useState<'ACTIVE' | 'RESOLUE'>('ACTIVE');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [result, setResult] = useState<Paginated<AlertLog> | null>(null);
  const [loading, setLoading] = useState(true);
  const [running, setRunning] = useState(false);
  const debounced = useDebounce(search);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const { data } = await api.get<Paginated<AlertLog>>('/alerts', { params: { type, status, page, pageSize: 20, search: debounced || undefined } });
      setResult(data);
    } catch (e) {
      toast.error(getErrorMessage(e));
    } finally {
      setLoading(false);
    }
  }, [type, status, page, debounced]);

  useEffect(() => {
    void load();
  }, [load]);
  useEffect(() => setPage(1), [status, debounced]);

  async function runNow() {
    setRunning(true);
    try {
      const { data } = await api.post<{ data: { skipped: boolean; result?: { opened: number; resolved: number } } }>(`/settings/alert-rules/${type}/run`);
      const r = data.data.result;
      toast.success(r ? `Contrôle terminé : ${r.opened} nouvelle(s) alerte(s), ${r.resolved} résolue(s)` : 'Contrôle déjà en cours');
      void load();
    } catch (e) {
      toast.error(getErrorMessage(e));
    } finally {
      setRunning(false);
    }
  }

  const consumption = type === 'FORTE_CONSOMMATION';

  return (
    <>
      <PageHeader
        title={meta.title}
        description={meta.description}
        actions={
          <>
            <Button variant="outline" onClick={() => void load()} disabled={loading}><RefreshCw className={cn(loading && 'animate-spin')} /> Actualiser</Button>
            <Can permission="alerts.configure">
              <Button variant="outline" onClick={() => void runNow()} disabled={running}>{running ? <Loader2 className="animate-spin" /> : <Play />} Contrôler maintenant</Button>
            </Can>
          </>
        }
      />
      <Card className="gap-0 overflow-hidden py-0">
        <div className="flex flex-wrap items-center gap-2 border-b p-3">
          <div className="inline-flex rounded-lg border p-0.5" role="radiogroup" aria-label="Statut des alertes">
            {([['ACTIVE', 'En cours'], ['RESOLUE', 'Historique (résolues)']] as const).map(([v, l]) => (
              <button key={v} role="radio" aria-checked={status === v} onClick={() => setStatus(v)}
                className={cn('rounded-md px-3 py-1 text-sm', status === v ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground')}>{l}</button>
            ))}
          </div>
          <SearchInput value={search} onChange={setSearch} placeholder="Rechercher un article (code, désignation)..." />
        </div>
        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow className="bg-muted/40 hover:bg-muted/40">
                <TableHead className="pl-4">Article</TableHead>
                <TableHead>{consumption ? 'Constat' : 'Au déclenchement'}</TableHead>
                <TableHead className="text-right">Stock actuel</TableHead>
                <TableHead className="text-right">Seuil min.</TableHead>
                <TableHead>Déclenchée</TableHead>
                {status === 'RESOLUE' && <TableHead>Résolue</TableHead>}
                <TableHead>Email</TableHead>
                <TableHead className="pr-4"><span className="sr-only">Action</span></TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {loading && !result
                ? Array.from({ length: 5 }, (_, i) => <TableRow key={i}><TableCell colSpan={8} className="pl-4"><Skeleton className="h-8" /></TableCell></TableRow>)
                : result?.data.map((a) => {
                    const p = a.payload as { increasePercent?: number | null; currentQuantity?: number; previousQuantity?: number; periodDays?: number } | null;
                    const stock = a.article?.balance?.quantity ?? 0;
                    return (
                      <TableRow key={a.id}>
                        <TableCell className="pl-4">
                          {a.article ? <Link to={`/articles/${a.article.id}`} className="font-medium hover:underline">{a.article.designation}</Link> : a.title}
                          <div className="font-mono text-xs text-muted-foreground">{a.article?.code}{a.article?.defaultSupplier ? ` · ${a.article.defaultSupplier.name}` : ''}</div>
                        </TableCell>
                        <TableCell className="text-sm">
                          {consumption && p ? (
                            <span>
                              {p.previousQuantity} → <strong>{p.currentQuantity}</strong> en {p.periodDays} j{' '}
                              <Badge className="bg-warning/20 text-warning-foreground dark:text-warning">{p.increasePercent == null ? 'nouvelle' : `+${p.increasePercent} %`}</Badge>
                            </span>
                          ) : (
                            <span className="tabular-nums">{a.quantityAtTrigger ?? '—'} {a.article?.unitOfMeasure.abbreviation}</span>
                          )}
                        </TableCell>
                        <TableCell className={cn('text-right font-semibold tabular-nums', stock <= 0 ? 'text-destructive' : a.article && stock <= a.article.minThreshold ? 'text-warning-foreground dark:text-warning' : 'text-success')}>{stock}</TableCell>
                        <TableCell className="text-right text-muted-foreground tabular-nums">{a.article?.minThreshold ?? '—'}</TableCell>
                        <TableCell className="text-sm whitespace-nowrap" title={new Date(a.triggeredAt).toLocaleString('fr-FR')}>{timeAgo(a.triggeredAt)}</TableCell>
                        {status === 'RESOLUE' && <TableCell className="text-sm whitespace-nowrap">{a.resolvedAt ? <span className="flex items-center gap-1 text-success"><CheckCircle2 className="size-3.5" /> {timeAgo(a.resolvedAt)}</span> : '—'}</TableCell>}
                        <TableCell>
                          {a.emailSentAt ? <span title={`Envoyé le ${new Date(a.emailSentAt).toLocaleString('fr-FR')}`} className="flex items-center gap-1 text-xs text-success"><Mail className="size-3.5" /> Envoyé</span>
                            : a.emailError ? <span title={a.emailError} className="flex items-center gap-1 text-xs text-muted-foreground"><MailX className="size-3.5" /> Non envoyé</span>
                            : <span className="text-xs text-muted-foreground">—</span>}
                        </TableCell>
                        <TableCell className="pr-4 text-right">
                          {status === 'ACTIVE' && type !== 'FORTE_CONSOMMATION' && (
                            <Can permission="entries.create">
                              <Button asChild variant="outline" size="sm"><Link to="/entrees/nouvelle"><ArrowDownToLine /> Réapprovisionner</Link></Button>
                            </Can>
                          )}
                        </TableCell>
                      </TableRow>
                    );
                  })}
              {result && result.data.length === 0 && (
                <TableRow><TableCell colSpan={8} className="py-12 text-center text-muted-foreground">
                  {status === 'ACTIVE' ? <span className="flex flex-col items-center gap-1"><CheckCircle2 className="size-6 text-success" /> Aucune alerte en cours</span> : 'Aucune alerte résolue'}
                </TableCell></TableRow>
              )}
            </TableBody>
          </Table>
        </div>
        {result && result.data.length > 0 && <DataPagination meta={result.meta} onPageChange={setPage} />}
      </Card>
    </>
  );
}
