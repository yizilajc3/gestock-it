import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, Ban, FileDown, FileText, History, Loader2, Paperclip } from 'lucide-react';
import { toast } from 'sonner';
import { Can } from '@/components/auth/RouteGuards';
import { PageHeader } from '@/components/PageHeader';
import { BUDGET_INFO } from '@/lib/budget';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { api, getErrorCode, getErrorMessage } from '@/lib/api';
import { formatBytes, openProtectedFile } from '@/lib/files';
import { cn } from '@/lib/utils';
import { NotFoundPage } from '@/pages/NotFoundPage';
import { fmtDateTime, fmtMoney, MOVEMENT_META, type Movement } from '@/types/movements';
import { fullName } from '@/types/organization';
import { destinationLabel, STATUS_META } from '@/types/equipment';
import { MovementTypeBadge } from './MovementsListPage';
import { AttachmentUploader, type UploadedFile } from '@/components/stock/AttachmentUploader';
import { useAuth } from '@/contexts/AuthContext';

function Info({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="mt-0.5 text-sm">{children || <span className="text-muted-foreground">—</span>}</dd>
    </div>
  );
}

/** Détail d'un mouvement : en-tête, lignes avec stock avant/après, pièces, annulation tracée. */
export function MovementDetailPage() {
  const { can } = useAuth();
  const { id } = useParams();
  const [m, setM] = useState<Movement | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [reason, setReason] = useState('');
  const [cancelling, setCancelling] = useState(false);

  const load = useCallback(async () => {
    try {
      const { data } = await api.get<{ data: Movement }>(`/movements/${id}`);
      setM(data.data);
    } catch (e) {
      if (['INTROUVABLE', 'VALIDATION'].includes(getErrorCode(e) ?? '')) setNotFound(true);
      else toast.error(getErrorMessage(e));
    }
  }, [id]);

  useEffect(() => {
    void load();
  }, [load]);

  async function cancel() {
    if (!m || reason.trim().length < 10) return;
    setCancelling(true);
    try {
      const { data } = await api.post<{ data: Movement }>(`${MOVEMENT_META[m.type].endpoint}/${m.id}/cancel`, { reason: reason.trim() });
      setM(data.data);
      setCancelOpen(false);
      toast.success(`${m.number} annulé : le stock a été rétabli`);
    } catch (e) {
      toast.error(getErrorMessage(e));
    } finally {
      setCancelling(false);
    }
  }

  if (notFound) return <NotFoundPage />;
  if (!m) return <div className="space-y-4"><Skeleton className="h-10 w-72" /><Skeleton className="h-40" /><Skeleton className="h-64" /></div>;

  const meta = MOVEMENT_META[m.type];
  const priced = m.type === 'ENTREE';

  return (
    <>
      <Button asChild variant="ghost" size="sm" className="mb-2 -ml-2 text-muted-foreground">
        <Link to={meta.listPath}><ArrowLeft /> {meta.plural}</Link>
      </Button>
      <PageHeader
        title={`${meta.voucher} ${m.number}`}
        description={`${m.budget ? BUDGET_INFO[m.budget].label : 'Ancien bon (budgets mélangés)'} · ${fmtDateTime(m.movementDate)} · enregistré par ${m.createdBy.firstName} ${m.createdBy.lastName}`}
        actions={
          <>
            <Can permission="vouchers.view">
              <Button variant="outline" onClick={() => void openProtectedFile(`${meta.endpoint}/${m.id}/pdf`)}><FileDown /> Bon PDF</Button>
            </Can>
            {m.status === 'VALIDE' && (
              <Can permission="movements.cancel">
                <Button variant="outline" className="text-destructive" onClick={() => setCancelOpen(true)}><Ban /> Annuler le bon</Button>
              </Can>
            )}
          </>
        }
      />

      {m.isHistorical && (
        <Alert className="mb-4">
          <History />
          <AlertTitle>Reprise d'historique</AlertTitle>
          <AlertDescription>
            Mouvement antérieur à la mise en service, saisi avec sa vraie date. Il n'a pas modifié le stock actuel : le stock de départ
            des articles a été recalculé pour reconstituer leur fiche de stock.
          </AlertDescription>
        </Alert>
      )}

      {m.status === 'ANNULE' && (
        <Alert variant="destructive" className="mb-4">
          <Ban />
          <AlertTitle>Bon annulé le {fmtDateTime(m.cancelledAt)} par {m.cancelledBy?.firstName} {m.cancelledBy?.lastName}</AlertTitle>
          <AlertDescription>Motif : {m.cancelReason}. {m.isHistorical ? 'Le stock de départ a été rétabli' : 'Le stock a été rétabli'} ; ce bon n'est plus comptabilisé.</AlertDescription>
        </Alert>
      )}

      <Card className="mb-4">
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <MovementTypeBadge type={m.type} />
            {m.status === 'VALIDE' ? <Badge className="bg-success/15 text-success">Validé</Badge> : <Badge variant="secondary">Annulé</Badge>}
          </CardTitle>
        </CardHeader>
        <CardContent>
          <dl className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {m.type === 'ENTREE' && (
              <>
                {m.supplier ? (
                  <>
                    <Info label="Fournisseur">{m.supplier.name}</Info>
                    <Info label="Facture / bon de livraison">{m.invoiceNumber}</Info>
                  </>
                ) : (
                  <>
                    <Info label="Origine">{`Retour d'équipement affecté${m.department ? ` · ${m.department.name}` : ''}`}</Info>
                    <Info label="Motif">{m.reason}</Info>
                  </>
                )}
              </>
            )}
            {m.type === 'SORTIE' && m.beneficiary && (
              <>
                <Info label="Bénéficiaire">{fullName(m.beneficiary)}</Info>
                <Info label="Fonction">{m.beneficiary.jobTitle}</Info>
                <Info label="Département">{m.department?.name ?? '—'}</Info>
                <Info label="Unité / Service">{`${m.unit?.name ?? ''} / ${m.service?.name ?? ''}`}</Info>
                <Info label="Motif de sortie">{m.reason}</Info>
              </>
            )}
            {m.type === 'SORTIE' && !m.beneficiary && (
              <>
                <Info label="Destinataire">{destinationLabel(m)}</Info>
                <Info label="Département">{m.department?.name ?? '—'}</Info>
                {m.service && <Info label="Unité / Service">{`${m.unit?.name ?? ''} / ${m.service.name}`}</Info>}
                <Info label="Motif de sortie">{m.reason}</Info>
              </>
            )}
            {m.type === 'REGULARISATION' && <div className="sm:col-span-2"><Info label="Justification">{m.reason}</Info></div>}
            <Info label="Gestionnaire">{`${m.createdBy.firstName} ${m.createdBy.lastName}`}</Info>
            <Info label="Enregistré le">{fmtDateTime(m.createdAt)}</Info>
            {m.observation && <div className="sm:col-span-2 lg:col-span-4"><Info label="Observation">{m.observation}</Info></div>}
          </dl>
          {m.status === 'VALIDE' && can(MOVEMENT_META[m.type].createPermission) && (
            <LateAttachments endpoint={`${MOVEMENT_META[m.type].endpoint}/${m.id}/attachments`} exit={m.type === 'SORTIE'} onDone={(next) => setM(next)} />
          )}
          {m.attachments.length > 0 && (
            <div className="mt-4 border-t pt-3">
              <div className="mb-2 flex items-center gap-1.5 text-xs text-muted-foreground"><Paperclip className="size-3.5" /> Pièces justificatives</div>
              <div className="flex flex-wrap gap-2">
                {m.attachments.map((a) => (
                  <Button key={a.id} variant="outline" size="sm" onClick={() => void openProtectedFile(`/attachments/${a.id}`)}>
                    <FileText /> {a.originalName} <span className="text-xs text-muted-foreground">({formatBytes(a.sizeBytes)})</span>
                  </Button>
                ))}
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      <Card className="gap-0 overflow-hidden pb-0">
        <CardHeader className="pb-4"><CardTitle>Articles</CardTitle></CardHeader>
        <div className="overflow-x-auto border-t">
          <Table>
            <TableHeader>
              <TableRow className="bg-muted/40 hover:bg-muted/40">
                <TableHead className="pl-4">Désignation</TableHead>
                <TableHead>Emplacement</TableHead>
                <TableHead className="text-right">Quantité</TableHead>
                {priced && <TableHead className="text-right">Prix unitaire</TableHead>}
                {priced && <TableHead className="text-right">Montant</TableHead>}
                <TableHead className="pr-4 text-right">Stock avant → après</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {m.items.map((i) => (
                <TableRow key={i.id}>
                  <TableCell className="pl-4">
                    <Link to={`/articles/${i.article.id}`} className="hover:underline">{i.article.designation}</Link>
                  </TableCell>
                  <TableCell className="text-sm text-muted-foreground">{i.location?.name ?? '—'}</TableCell>
                  <TableCell className={cn('text-right font-medium tabular-nums', i.direction === 'ENTRANT' ? 'text-success' : 'text-destructive')}>
                    {i.direction === 'ENTRANT' ? '+' : '−'}{i.quantity} <span className="text-xs font-normal text-muted-foreground">{i.article.unitOfMeasure.abbreviation}</span>
                  </TableCell>
                  {priced && <TableCell className="text-right tabular-nums">{i.unitPrice !== null ? fmtMoney(Number(i.unitPrice)) : '—'}</TableCell>}
                  {priced && <TableCell className="text-right tabular-nums">{i.unitPrice !== null ? fmtMoney(Number(i.unitPrice) * i.quantity) : '—'}</TableCell>}
                  <TableCell className="pr-4 text-right text-sm text-muted-foreground tabular-nums">{m.isHistorical ? 'inchangé (reprise)' : `${i.stockBefore} → ${i.stockAfter}`}</TableCell>
                </TableRow>
              ))}
            </TableBody>
            <TableFooter>
              <TableRow>
                <TableCell className="pl-4">{m.totals.lines} article(s)</TableCell>
                <TableCell />
                <TableCell className="text-right font-semibold tabular-nums">{m.totals.quantity}</TableCell>
                {priced && <TableCell />}
                {priced && <TableCell className="text-right font-semibold tabular-nums">{fmtMoney(m.totals.value)}</TableCell>}
                <TableCell />
              </TableRow>
            </TableFooter>
          </Table>
        </div>
      </Card>

      {!!m.equipment?.length && (
        <Card className="mt-4 gap-0 overflow-hidden pb-0">
          <CardHeader className="pb-4">
            <CardTitle>{m.type === 'SORTIE' ? 'Équipements affectés par ce bon' : 'Équipements restitués par ce bon'}</CardTitle>
            <p className="text-sm text-muted-foreground">Situation actuelle de chaque unité durable. Le registre des équipements permet de les restituer, de les réaffecter ou de les identifier.</p>
          </CardHeader>
          <div className="overflow-x-auto border-t">
            <Table>
              <TableHeader>
                <TableRow className="bg-muted/40 hover:bg-muted/40">
                  <TableHead className="pl-4">Équipement</TableHead>
                  <TableHead>N° d'inventaire</TableHead>
                  <TableHead>N° de série</TableHead>
                  <TableHead>Affecté à</TableHead>
                  <TableHead className="pr-4">Situation</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {m.equipment.map((e) => (
                  <TableRow key={e.id}>
                    <TableCell className="pl-4"><Link to={`/equipements?id=${e.id}`} className="font-medium hover:underline">{e.article.designation}</Link></TableCell>
                    <TableCell className="text-sm">{e.inventoryNumber ?? <span className="text-muted-foreground">à identifier</span>}</TableCell>
                    <TableCell className="font-mono text-xs">{e.serialNumber ?? '—'}</TableCell>
                    <TableCell className="text-sm">{destinationLabel(e)}</TableCell>
                    <TableCell className="pr-4"><span className={cn('rounded-md px-2 py-0.5 text-xs font-medium whitespace-nowrap', STATUS_META[e.status].className)}>{STATUS_META[e.status].label}</span></TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </Card>
      )}

      <Dialog open={cancelOpen} onOpenChange={(o) => !cancelling && setCancelOpen(o)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Annuler le bon {m.number} ?</DialogTitle>
            <DialogDescription>
              Le bon reste dans l'historique, marqué « annulé », et le stock de chaque article est rétabli.
              L'annulation est refusée si elle rendait un stock négatif. Elle est inscrite au journal d'audit.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-1.5">
            <label htmlFor="cancel-reason" className="text-sm font-medium">Motif de l'annulation <span className="text-destructive">*</span></label>
            <textarea
              id="cancel-reason" rows={3} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={1000}
              className="w-full rounded-lg border border-input bg-transparent px-2.5 py-2 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 dark:bg-input/30"
              placeholder="Ex. erreur de saisie de la quantité livrée"
            />
            <p className={cn('text-xs', reason.trim().length >= 10 ? 'text-muted-foreground' : 'text-destructive')}>10 caractères minimum ({reason.trim().length}/10)</p>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setCancelOpen(false)} disabled={cancelling}>Fermer</Button>
            <Button className="bg-destructive text-white hover:bg-destructive/90" onClick={() => void cancel()} disabled={cancelling || reason.trim().length < 10}>
              {cancelling ? <Loader2 className="animate-spin" /> : <Ban />} Confirmer l'annulation
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

/** Pièces ajoutées à un bon validé : décharge signée au moment de la remise, facture reçue plus tard… */
function LateAttachments({ endpoint, exit, onDone }: { endpoint: string; exit: boolean; onDone: (m: Movement) => void }) {
  const [files, setFiles] = useState<UploadedFile[]>([]);
  const [saving, setSaving] = useState(false);
  async function save() {
    setSaving(true);
    try {
      const { data } = await api.post<{ data: Movement }>(endpoint, { attachmentIds: files.map((f) => f.id) });
      toast.success(`${files.length} pièce(s) jointe(s) au bon`);
      setFiles([]);
      onDone(data.data);
    } catch (e) {
      toast.error(getErrorMessage(e));
    } finally {
      setSaving(false);
    }
  }
  return (
    <div className="mt-4 space-y-2 border-t pt-3">
      <div className="text-xs text-muted-foreground">{exit ? 'Joindre la décharge signée par le bénéficiaire (PDF ou photo), ou une autre pièce' : 'Joindre une pièce justificative'}</div>
      <AttachmentUploader files={files} onChange={setFiles} />
      {files.length > 0 && <Button size="sm" onClick={() => void save()} disabled={saving}>{saving && <Loader2 className="animate-spin" />} Enregistrer {files.length} pièce(s)</Button>}
    </div>
  );
}
