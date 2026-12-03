import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, ArrowRight, Ban, FileDown, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { Can } from '@/components/auth/RouteGuards';
import { PageHeader } from '@/components/PageHeader';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { BUDGET_INFO } from '@/lib/budget';
import { api, getErrorCode, getErrorMessage } from '@/lib/api';
import { openProtectedFile } from '@/lib/files';
import { NotFoundPage } from '@/pages/NotFoundPage';
import { fmtDateTime } from '@/types/movements';
import type { Transfer } from '@/types/transfers';

function Info({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="mt-0.5 text-sm">{children || <span className="text-muted-foreground">—</span>}</dd>
    </div>
  );
}

/** Détail d'un transfert : lignes avec stock avant à l'origine et à la destination, annulation tracée. */
export function TransferDetailPage() {
  const { id } = useParams();
  const [t, setT] = useState<Transfer | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [reason, setReason] = useState('');
  const [cancelling, setCancelling] = useState(false);

  const load = useCallback(async () => {
    try {
      const { data } = await api.get<{ data: Transfer }>(`/transfers/${id}`);
      setT(data.data);
    } catch (e) {
      if (['INTROUVABLE', 'VALIDATION'].includes(getErrorCode(e) ?? '')) setNotFound(true);
      else toast.error(getErrorMessage(e));
    }
  }, [id]);
  useEffect(() => { void load(); }, [load]);

  async function cancel() {
    if (!t || reason.trim().length < 10) return;
    setCancelling(true);
    try {
      const { data } = await api.post<{ data: Transfer }>(`/transfers/${t.id}/cancel`, { reason: reason.trim() });
      setT(data.data);
      setCancelOpen(false);
      toast.success(`${t.number} annulé : le stock est revenu à ${t.fromLocation.name}`);
    } catch (e) {
      toast.error(getErrorMessage(e));
    } finally {
      setCancelling(false);
    }
  }

  if (notFound) return <NotFoundPage />;
  if (!t) return <div className="space-y-4"><Skeleton className="h-10 w-72" /><Skeleton className="h-40" /><Skeleton className="h-64" /></div>;

  return (
    <>
      <Button asChild variant="ghost" size="sm" className="mb-2 -ml-2 text-muted-foreground">
        <Link to="/transferts"><ArrowLeft /> Transferts</Link>
      </Button>
      <PageHeader
        title={`Transfert ${t.number}`}
        description={`${BUDGET_INFO[t.budget].label} · ${fmtDateTime(t.transferDate)} · enregistré par ${t.createdBy.firstName} ${t.createdBy.lastName}`}
        actions={
          <>
            <Can permission="vouchers.view">
              <Button variant="outline" onClick={() => void openProtectedFile(`/transfers/${t.id}/pdf`)}><FileDown /> Bon PDF</Button>
            </Can>
            {t.status === 'VALIDE' && (
              <Can permission="movements.cancel">
                <Button variant="outline" className="text-destructive" onClick={() => setCancelOpen(true)}><Ban /> Annuler le transfert</Button>
              </Can>
            )}
          </>
        }
      />

      {t.status === 'ANNULE' && (
        <Alert variant="destructive" className="mb-4">
          <Ban />
          <AlertTitle>Transfert annulé le {fmtDateTime(t.cancelledAt)} par {t.cancelledBy?.firstName} {t.cancelledBy?.lastName}</AlertTitle>
          <AlertDescription>Motif : {t.cancelReason}. Le stock est revenu à {t.fromLocation.name}.</AlertDescription>
        </Alert>
      )}

      <Card className="mb-4">
        <CardHeader>
          <CardTitle className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-2">{t.fromLocation.name} <ArrowRight className="size-4 text-muted-foreground" /> {t.toLocation.name}</span>
            {t.status === 'VALIDE' ? <Badge className="bg-success/15 text-success">Validé</Badge> : <Badge variant="secondary">Annulé</Badge>}
          </CardTitle>
        </CardHeader>
        <CardContent>
          <dl className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Info label="Origine">{t.fromLocation.name}</Info>
            <Info label="Destination">{t.toLocation.name}</Info>
            <Info label="Gestionnaire">{`${t.createdBy.firstName} ${t.createdBy.lastName}`}</Info>
            <Info label="Enregistré le">{fmtDateTime(t.createdAt)}</Info>
            <div className="sm:col-span-2"><Info label="Motif">{t.reason}</Info></div>
            {t.observation && <div className="sm:col-span-2"><Info label="Observation">{t.observation}</Info></div>}
          </dl>
        </CardContent>
      </Card>

      <Card className="gap-0 overflow-hidden pb-0">
        <CardHeader className="pb-4"><CardTitle>Articles</CardTitle></CardHeader>
        <div className="overflow-x-auto border-t">
          <Table>
            <TableHeader>
              <TableRow className="bg-muted/40 hover:bg-muted/40">
                <TableHead className="pl-4">Désignation</TableHead>
                <TableHead className="text-right">Quantité</TableHead>
                <TableHead className="text-right">{t.fromLocation.name} : avant → après</TableHead>
                <TableHead className="pr-4 text-right">{t.toLocation.name} : avant → après</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {t.items.map((i) => (
                <TableRow key={i.id}>
                  <TableCell className="pl-4"><Link to={`/articles/${i.article.id}`} className="hover:underline">{i.article.designation}</Link></TableCell>
                  <TableCell className="text-right font-medium tabular-nums">{i.quantity} <span className="text-xs font-normal text-muted-foreground">{i.article.unitOfMeasure.abbreviation}</span></TableCell>
                  <TableCell className="text-right text-sm text-muted-foreground tabular-nums">{i.fromBefore} → {i.fromBefore - i.quantity}</TableCell>
                  <TableCell className="pr-4 text-right text-sm text-muted-foreground tabular-nums">{i.toBefore} → {i.toBefore + i.quantity}</TableCell>
                </TableRow>
              ))}
            </TableBody>
            <TableFooter>
              <TableRow>
                <TableCell className="pl-4">{t.totals.lines} article(s)</TableCell>
                <TableCell className="text-right font-semibold tabular-nums">{t.totals.quantity}</TableCell>
                <TableCell colSpan={2} />
              </TableRow>
            </TableFooter>
          </Table>
        </div>
      </Card>

      <Dialog open={cancelOpen} onOpenChange={setCancelOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Annuler le transfert {t.number}</DialogTitle>
            <DialogDescription>
              Le stock revient à {t.fromLocation.name}. Refusé si {t.toLocation.name} a déjà utilisé une partie de ce stock. Opération tracée et irréversible.
            </DialogDescription>
          </DialogHeader>
          <label className="text-sm font-medium" htmlFor="cancel-reason">Motif d'annulation (10 caractères minimum)</label>
          <textarea
            id="cancel-reason" rows={3} maxLength={1000} value={reason} onChange={(e) => setReason(e.target.value)}
            className="w-full rounded-lg border border-input bg-transparent px-2.5 py-2 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 dark:bg-input/30"
          />
          <DialogFooter>
            <Button variant="outline" onClick={() => setCancelOpen(false)}>Fermer</Button>
            <Button variant="destructive" onClick={() => void cancel()} disabled={cancelling || reason.trim().length < 10}>
              {cancelling ? <Loader2 className="animate-spin" /> : <Ban />} Annuler le transfert
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
