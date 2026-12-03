import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, Ban, CheckCheck, Loader2, PackagePlus } from 'lucide-react';
import { toast } from 'sonner';
import { Can } from '@/components/auth/RouteGuards';
import { FormField } from '@/components/form/FormField';
import { PageHeader } from '@/components/PageHeader';
import { Button } from '@/components/ui/button';
import { Card, CardHeader, CardTitle } from '@/components/ui/card';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { api, getErrorCode, getErrorMessage } from '@/lib/api';
import { cn } from '@/lib/utils';
import { NotFoundPage } from '@/pages/NotFoundPage';
import { ORDER_STATE, money, type PurchaseOrder } from './purchases';

/** Fiche d'une commande : lignes commandées, reçues, restantes, et bons de réception. */
export function PurchaseOrderDetailPage() {
  const { id } = useParams();
  const [o, setO] = useState<PurchaseOrder | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [closing, setClosing] = useState<'close' | 'cancel' | null>(null);

  const load = useCallback(async () => {
    try {
      const { data } = await api.get<{ data: PurchaseOrder }>(`/purchase-orders/${id}`);
      setO(data.data);
    } catch (e) {
      if (getErrorCode(e) === 'INTROUVABLE' || getErrorCode(e) === 'VALIDATION') setNotFound(true);
      else toast.error(getErrorMessage(e));
    }
  }, [id]);
  useEffect(() => { void load(); }, [load]);

  if (notFound) return <NotFoundPage />;
  if (!o) return <Skeleton className="h-96" />;
  const open = o.status === 'OUVERTE';

  return (
    <>
      <Button asChild variant="ghost" size="sm" className="mb-2 -ml-2 text-muted-foreground"><Link to="/commandes"><ArrowLeft /> Commandes fournisseurs</Link></Button>
      <PageHeader
        title={`Commande ${o.number}`}
        description={`${o.supplier.name} · ${new Date(o.orderDate).toLocaleDateString('fr-FR')}${o.reference ? ` · ${o.reference}` : ''}${o.expectedDate ? ` · livraison prévue le ${new Date(o.expectedDate).toLocaleDateString('fr-FR')}` : ''}`}
        actions={open && (
          <Can permission="entries.create">
            {o.state !== 'RECUE' && <Button asChild><Link to={`/entrees/nouvelle?commande=${o.id}`}><PackagePlus /> Réceptionner</Link></Button>}
            {o.totals.received > 0
              ? <Button variant="outline" onClick={() => setClosing('close')}><CheckCheck /> Solder</Button>
              : <Button variant="outline" onClick={() => setClosing('cancel')}><Ban /> Annuler</Button>}
          </Can>
        )}
      />
      <div className="mb-4 flex flex-wrap items-center gap-2 text-sm">
        <span className={cn('rounded-md px-2 py-0.5 text-xs font-medium', ORDER_STATE[o.state].className)}>{ORDER_STATE[o.state].label}</span>
        <span className="text-muted-foreground">{o.totals.received} reçu(s) sur {o.totals.ordered} · {o.totals.rate.toLocaleString('fr-FR')} %</span>
        {o.closedReason && <span className="text-muted-foreground">· {o.state === 'SOLDEE' ? 'Soldée' : 'Annulée'} le {new Date(o.closedAt!).toLocaleDateString('fr-FR')} : {o.closedReason}</span>}
      </div>

      <Card className="gap-0 overflow-hidden py-0">
        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow className="bg-muted/40 hover:bg-muted/40">
                <TableHead className="pl-4">Article</TableHead><TableHead className="text-right">Commandé</TableHead><TableHead className="text-right">Reçu</TableHead>
                <TableHead className="text-right">Reste</TableHead><TableHead className="text-right">Prix unitaire</TableHead><TableHead className="pr-4 text-right">Montant</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {o.lines.map((l) => (
                <TableRow key={l.id}>
                  <TableCell className="pl-4"><Link to={`/articles/${l.articleId}`} className="font-medium hover:underline">{l.article.designation}</Link> <span className="font-mono text-xs text-muted-foreground">{l.article.code}</span></TableCell>
                  <TableCell className="text-right tabular-nums">{l.quantity} <span className="text-xs text-muted-foreground">{l.article.unitOfMeasure.abbreviation}</span></TableCell>
                  <TableCell className="text-right text-success tabular-nums">{l.received}</TableCell>
                  <TableCell className={cn('text-right tabular-nums', l.remaining && open && 'font-medium')}>{l.remaining}</TableCell>
                  <TableCell className="text-right tabular-nums">{money(l.unitPrice)}</TableCell>
                  <TableCell className="pr-4 text-right tabular-nums">{money(l.amount)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
            <TableFooter>
              <TableRow className="font-semibold">
                <TableCell className="pl-4">Total</TableCell><TableCell className="text-right">{o.totals.ordered}</TableCell><TableCell className="text-right">{o.totals.received}</TableCell>
                <TableCell className="text-right">{o.totals.remaining}</TableCell><TableCell /><TableCell className="pr-4 text-right">{money(o.totals.amount)}</TableCell>
              </TableRow>
            </TableFooter>
          </Table>
        </div>
      </Card>

      <Card className="mt-4 gap-0 overflow-hidden py-0">
        <CardHeader className="py-4"><CardTitle>Réceptions ({o.receipts?.length ?? 0})</CardTitle></CardHeader>
        {o.receipts?.length ? (
          <ul className="divide-y border-t">
            {o.receipts.map((r) => (
              <li key={r.id} className={cn('flex flex-wrap items-center gap-3 px-4 py-2 text-sm', r.status === 'ANNULE' && 'opacity-60')}>
                <Link to={`/mouvements/${r.id}`} className="font-mono text-xs hover:underline">{r.number}</Link>
                <span>{new Date(r.movementDate).toLocaleDateString('fr-FR')}</span>
                {r.invoiceNumber && <span className="text-muted-foreground">Facture {r.invoiceNumber}</span>}
                {r.status === 'ANNULE' && <span className="text-xs text-muted-foreground">annulé</span>}
              </li>
            ))}
          </ul>
        ) : <p className="border-t px-4 py-6 text-sm text-muted-foreground">Aucune livraison reçue pour l'instant.</p>}
      </Card>

      <CloseDialog kind={closing} order={o} onClose={() => setClosing(null)} onDone={(n) => { setO(n); setClosing(null); }} />
    </>
  );
}

function CloseDialog({ kind, order, onClose, onDone }: { kind: 'close' | 'cancel' | null; order: PurchaseOrder; onClose: () => void; onDone: (o: PurchaseOrder) => void }) {
  const [reason, setReason] = useState('');
  const [saving, setSaving] = useState(false);
  useEffect(() => { if (kind) setReason(''); }, [kind]);
  async function submit() {
    setSaving(true);
    try {
      const { data } = await api.post<{ data: PurchaseOrder }>(`/purchase-orders/${order.id}/${kind}`, { reason: reason.trim() });
      toast.success(kind === 'close' ? `Commande ${order.number} soldée` : `Commande ${order.number} annulée`);
      onDone(data.data);
    } catch (e) {
      toast.error(getErrorMessage(e));
    } finally {
      setSaving(false);
    }
  }
  return (
    <Dialog open={!!kind} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{kind === 'close' ? 'Solder la commande' : 'Annuler la commande'}</DialogTitle>
          <DialogDescription>
            {kind === 'close'
              ? `Le reste non livré (${order.totals.remaining}) est abandonné ; les réceptions déjà faites sont conservées.`
              : "Rien n'a été reçu : la commande est annulée et ne pourra plus être réceptionnée."}
          </DialogDescription>
        </DialogHeader>
        <FormField id="po-reason" label="Motif" required>
          <Input id="po-reason" value={reason} maxLength={1000} onChange={(e) => setReason(e.target.value)} placeholder={kind === 'close' ? 'Ex. reste indisponible chez le fournisseur' : 'Ex. commande saisie en double'} />
        </FormField>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Retour</Button>
          <Button variant={kind === 'cancel' ? 'destructive' : 'default'} onClick={() => void submit()} disabled={saving || reason.trim().length < 5}>{saving && <Loader2 className="animate-spin" />} Confirmer</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
