import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowLeft, CheckCircle2, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { FormField } from '@/components/form/FormField';
import { PageHeader } from '@/components/PageHeader';
import { AttachmentUploader, type UploadedFile } from '@/components/stock/AttachmentUploader';
import { HistoricalToggle } from '@/components/stock/HistoricalToggle';
import { LocationSelect } from '@/components/stock/LocationSelect';
import { lineProblem, MovementLinesEditor, toApiLines, type EditableLine } from '@/components/stock/MovementLinesEditor';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useAuth } from '@/contexts/AuthContext';
import { useReferentialOptions } from '@/hooks/useReferentialOptions';
import { api, getErrorMessage } from '@/lib/api';
import { useCurrentBudget } from '@/contexts/BudgetContext';
import { BudgetPill } from '@/pages/situations/common';
import { openProtectedFile } from '@/lib/files';
import type { Movement } from '@/types/movements';
import { localDateTimeValue, toApiDate } from './dates';
import type { PurchaseOrder } from '@/pages/purchases/purchases';
import type { Article } from '@/types/stock';

/** Saisie d'un bon d'entrée (réception fournisseur), validé directement par le GESMAT. */
export function EntryFormPage() {
  // Prix d'achat obligatoire (paramètre de l'application)
  const [requirePrice, setRequirePrice] = useState(true);
  useEffect(() => { api.get<{ data: Record<string, unknown> }>('/settings/general').then((r) => setRequirePrice(r.data.data['stock.requireEntryPrice'] !== false)).catch(() => undefined); }, []);
  const budget = useCurrentBudget();
  const navigate = useNavigate();
  const { user } = useAuth();
  const options = useReferentialOptions();
  const [date, setDate] = useState(localDateTimeValue(new Date()));
  const [historical, setHistorical] = useState(false);
  const [supplierId, setSupplierId] = useState('');
  const [invoiceNumber, setInvoiceNumber] = useState('');
  const [locationId, setLocationId] = useState('');
  const [observation, setObservation] = useState('');
  const [lines, setLines] = useState<EditableLine[]>([]);
  const [files, setFiles] = useState<UploadedFile[]>([]);
  // Réception d'une commande fournisseur (?commande=…) : fournisseur et lignes restantes repris
  const [params] = useSearchParams();
  const orderId = params.get('commande');
  const [order, setOrder] = useState<PurchaseOrder | null>(null);
  useEffect(() => {
    if (!orderId) return;
    (async () => {
      try {
        const { data } = await api.get<{ data: PurchaseOrder }>(`/purchase-orders/${orderId}`);
        const o = data.data;
        setOrder(o);
        setSupplierId(o.supplier.id);
        const rest = o.lines.filter((l) => l.remaining > 0);
        const articles = await Promise.all(rest.map((l) => api.get<{ data: Article }>(`/articles/${l.articleId}`).then((r) => r.data.data)));
        setLines(rest.map((l, k) => ({ article: articles[k], quantity: String(l.remaining), unitPrice: l.unitPrice === null ? '' : String(l.unitPrice).replace('.', ','), direction: 'ENTRANT' })));
      } catch (e) {
        toast.error(getErrorMessage(e));
      }
    })();
  }, [orderId]);
  const [errors, setErrors] = useState<{ supplier?: string; lines?: string; date?: string }>({});
  const [saving, setSaving] = useState(false);

  async function submit() {
    const next: typeof errors = {};
    if (!supplierId) next.supplier = 'Choisissez le fournisseur';
    if (!lines.length) next.lines = 'Ajoutez au moins un article';
    else if (lines.some((l) => lineProblem(l, 'entry'))) next.lines = 'Corrigez les lignes signalées';
    else if (requirePrice && lines.some((l) => !l.unitPrice.trim())) next.lines = "Indiquez le prix unitaire de chaque ligne : il valorise le stock et les dépenses du budget";
    if (new Date(date).getTime() > Date.now() + 60_000) next.date = 'La date ne peut pas être dans le futur';
    else if (historical && new Date(date).getTime() > Date.now() - 60_000) next.date = 'Indiquez la vraie date du mouvement, antérieure à la mise en service';
    setErrors(next);
    if (Object.keys(next).length) return;

    setSaving(true);
    try {
      const { data } = await api.post<{ data: Movement }>('/entries', {
        budget,
        movementDate: toApiDate(date),
        historical,
        supplierId,
        purchaseOrderId: order?.id,
        locationId: locationId || undefined,
        invoiceNumber,
        observation,
        attachmentIds: files.map((f) => f.id),
        lines: toApiLines(lines, 'entry'),
      });
      toast.success(historical ? `Reprise ${data.data.number} enregistrée : stock actuel inchangé, stock de départ recalculé` : `Bon d'entrée ${data.data.number} validé : stock mis à jour`, {
        action: { label: 'Ouvrir le PDF', onClick: () => void openProtectedFile(`/entries/${data.data.id}/pdf`) },
      });
      navigate(`/mouvements/${data.data.id}`, { replace: true });
    } catch (e) {
      toast.error(getErrorMessage(e));
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      <Button asChild variant="ghost" size="sm" className="mb-2 -ml-2 text-muted-foreground">
        <Link to="/entrees"><ArrowLeft /> Entrées de stock</Link>
      </Button>
      <PageHeader title="Nouvelle entrée de stock" description="Réception de marchandises : le stock est mis à jour dès la validation." />
      <div className="-mt-3 mb-4 flex flex-wrap items-center gap-2">
        <BudgetPill />
        {order && <span className="rounded-md bg-primary/10 px-2 py-0.5 text-xs font-medium text-primary">Réception de la commande {order.number} : {order.totals.remaining} unité(s) restante(s)</span>}
      </div>

      <div className="grid gap-4 xl:grid-cols-[1fr_340px]">
        <Card>
          <CardHeader><CardTitle>Articles reçus</CardTitle></CardHeader>
          <CardContent>
            <MovementLinesEditor mode="entry" lines={lines} onChange={(l) => { setLines(l); setErrors((e) => ({ ...e, lines: undefined })); }} error={errors.lines} />
          </CardContent>
        </Card>

        <div className="space-y-4">
          <Card>
            <CardHeader><CardTitle>Informations du bon</CardTitle></CardHeader>
            <CardContent className="space-y-4">
              <FormField id="number" label="Numéro du bon">
                <Input id="number" value="Attribué à la validation (BE-AAAA-00001)" disabled />
              </FormField>
              <HistoricalToggle kind="entry" checked={historical} disabled={!!order} onChange={(v) => { setHistorical(v); setErrors((e) => ({ ...e, date: undefined })); }} />
              <FormField id="date" label={historical ? "Date réelle de l'entrée" : "Date d'entrée"} required error={errors.date}>
                <Input id="date" type="datetime-local" value={date} max={localDateTimeValue(new Date())} onChange={(e) => setDate(e.target.value)} />
              </FormField>
              <FormField id="supplier" label="Fournisseur" required error={errors.supplier}>
                <Select value={supplierId} disabled={!!order} onValueChange={(v) => { setSupplierId(v); setErrors((e) => ({ ...e, supplier: undefined })); }}>
                  <SelectTrigger id="supplier" className="w-full" aria-invalid={!!errors.supplier}><SelectValue placeholder="Choisir le fournisseur" /></SelectTrigger>
                  <SelectContent>
                    {options?.suppliers.map((s) => <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>)}
                  </SelectContent>
                </Select>
              </FormField>
              <FormField id="location" label="Emplacement de réception" hint="À défaut, chaque article rejoint son emplacement habituel.">
                <LocationSelect id="location" value={locationId} onChange={setLocationId} locations={options?.storageLocations} emptyLabel="Emplacement de chaque article" />
              </FormField>
              <FormField id="invoice" label="N° de facture ou bon de livraison">
                <Input id="invoice" value={invoiceNumber} maxLength={100} onChange={(e) => setInvoiceNumber(e.target.value)} />
              </FormField>
              <FormField id="observation" label="Observation">
                <textarea
                  id="observation" rows={3} maxLength={2000} value={observation} onChange={(e) => setObservation(e.target.value)}
                  className="w-full rounded-lg border border-input bg-transparent px-2.5 py-2 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 dark:bg-input/30"
                />
              </FormField>
              <div className="space-y-1.5">
                <div className="text-sm font-medium">Pièces justificatives</div>
                <AttachmentUploader files={files} onChange={setFiles} />
              </div>
              <p className="text-xs text-muted-foreground">Gestionnaire : <strong className="text-foreground">{user?.firstName} {user?.lastName}</strong></p>
            </CardContent>
          </Card>
          <Button className="h-10 w-full bg-success text-success-foreground hover:bg-success/90" onClick={() => void submit()} disabled={saving}>
            {saving ? <Loader2 className="animate-spin" /> : <CheckCircle2 />} Valider l'entrée
          </Button>
        </div>
      </div>
    </>
  );
}
