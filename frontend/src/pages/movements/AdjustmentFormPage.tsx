import { useState } from 'react';
import axios from 'axios';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowLeft, CheckCircle2, ClipboardCheck, Loader2, SlidersHorizontal } from 'lucide-react';
import { toast } from 'sonner';
import { FormField } from '@/components/form/FormField';
import { PageHeader } from '@/components/PageHeader';
import { AttachmentUploader, type UploadedFile } from '@/components/stock/AttachmentUploader';
import { LocationSelect, useLocationStock } from '@/components/stock/LocationSelect';
import { useReferentialOptions } from '@/hooks/useReferentialOptions';
import { atLocation } from '@/lib/lines';
import { lineProblem, MovementLinesEditor, toApiLines, type EditableLine } from '@/components/stock/MovementLinesEditor';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { useAuth } from '@/contexts/AuthContext';
import { api, getErrorMessage } from '@/lib/api';
import { useCurrentBudget } from '@/contexts/BudgetContext';
import { BudgetPill } from '@/pages/situations/common';
import { cn } from '@/lib/utils';
import type { Movement } from '@/types/movements';
import { localDateTimeValue, toApiDate } from './dates';

const textareaClass =
  'w-full rounded-lg border border-input bg-transparent px-2.5 py-2 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 aria-invalid:border-destructive dark:bg-input/30';

/**
 * Régularisation de stock : seule manière de corriger un stock (le stock initial et
 * les bons validés sont immuables). Deux modes :
 *  - inventaire : on saisit la quantité comptée, l'écart est calculé automatiquement ;
 *  - correction manuelle : ajout ou retrait d'une quantité.
 * Justification obligatoire (10 caractères minimum), pièce justificative possible (PV d'inventaire).
 */
export function AdjustmentFormPage() {
  const budget = useCurrentBudget();
  const navigate = useNavigate();
  const { user } = useAuth();
  const [inventory, setInventory] = useState(true);
  const [date, setDate] = useState(localDateTimeValue(new Date()));
  const [reason, setReason] = useState('');
  const [observation, setObservation] = useState('');
  const [lines, setLines] = useState<EditableLine[]>([]);
  const options = useReferentialOptions();
  const [locationId, setLocationId] = useState('');
  const locationStock = useLocationStock(locationId, lines.map((l) => l.article.id));
  const locationName = options?.storageLocations.find((l) => l.id === locationId)?.name;
  // Inventaire d'un magasin : l'écart se calcule sur le stock de cet emplacement
  const seen = atLocation(lines, locationStock);
  const [files, setFiles] = useState<UploadedFile[]>([]);
  const [errors, setErrors] = useState<{ reason?: string; lines?: string }>({});
  const [lineErrors, setLineErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);

  async function submit() {
    const next: typeof errors = {};
    if (reason.trim().length < 10) next.reason = 'La justification doit comporter au moins 10 caractères';
    if (!lines.length) next.lines = 'Ajoutez au moins un article';
    else if (seen.some((l) => lineProblem(l, 'adjustment', inventory))) next.lines = 'Corrigez les lignes signalées';
    setErrors(next);
    setLineErrors({});
    if (Object.keys(next).length) return;

    setSaving(true);
    try {
      const { data } = await api.post<{ data: Movement }>('/adjustments', {
        budget,
        movementDate: toApiDate(date),
        reason: reason.trim(),
        observation,
        locationId: locationId || undefined,
        attachmentIds: files.map((f) => f.id),
        lines: toApiLines(seen, 'adjustment', inventory),
      });
      toast.success(`Régularisation ${data.data.number} validée : stock corrigé`);
      navigate(`/mouvements/${data.data.id}`, { replace: true });
    } catch (e) {
      if (axios.isAxiosError(e) && e.response?.data?.code === 'STOCK_INSUFFISANT') {
        const rows = (e.response.data.details?.lignes ?? []) as { articleId: string; disponible: number }[];
        setLineErrors(Object.fromEntries(rows.map((r) => [r.articleId, `Le stock a changé (disponible : ${r.disponible}) : rechargez l'article`])));
      }
      toast.error(getErrorMessage(e));
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      <Button asChild variant="ghost" size="sm" className="mb-2 -ml-2 text-muted-foreground">
        <Link to="/regularisations"><ArrowLeft /> Régularisations</Link>
      </Button>
      <PageHeader title="Nouvelle régularisation" description="Correction justifiée du stock après inventaire, casse, perte ou erreur constatée." />
      <div className="-mt-3 mb-4"><BudgetPill /></div>

      <div className="mb-4 inline-flex rounded-lg border bg-muted/40 p-1" role="radiogroup" aria-label="Mode de saisie">
        {[
          { value: true, label: 'Inventaire (quantité comptée)', Icon: ClipboardCheck },
          { value: false, label: 'Correction manuelle (+ / −)', Icon: SlidersHorizontal },
        ].map((o) => (
          <button
            key={String(o.value)}
            type="button"
            role="radio"
            aria-checked={inventory === o.value}
            onClick={() => { setInventory(o.value); setLines([]); }}
            className={cn('flex items-center gap-2 rounded-md px-3 py-1.5 text-sm', inventory === o.value ? 'bg-card font-medium shadow-sm' : 'text-muted-foreground')}
          >
            <o.Icon className="size-4" /> {o.label}
          </button>
        ))}
      </div>

      <div className="grid gap-4 xl:grid-cols-[1fr_340px]">
        <Card>
          <CardHeader>
            <CardTitle>{inventory ? 'Articles inventoriés' : 'Articles à corriger'}</CardTitle>
            {inventory && <p className="text-sm text-muted-foreground">Saisissez la quantité réellement comptée : l'écart avec le stock théorique est régularisé.</p>}
          </CardHeader>
          <CardContent>
            <MovementLinesEditor
              mode="adjustment"
              inventory={inventory}
              lines={lines}
              onChange={(l) => { setLines(l); setErrors((e) => ({ ...e, lines: undefined })); setLineErrors({}); }}
              error={errors.lines}
              lineErrors={lineErrors}
              locationStock={locationStock}
              locationName={locationName}
            />
          </CardContent>
        </Card>

        <div className="space-y-4">
          <Card>
            <CardHeader><CardTitle>Justification</CardTitle></CardHeader>
            <CardContent className="space-y-4">
              <FormField id="date" label="Date" required>
                <Input id="date" type="datetime-local" value={date} max={localDateTimeValue(new Date())} onChange={(e) => setDate(e.target.value)} />
              </FormField>
              <FormField id="location" label="Emplacement inventorié" hint={inventory ? 'Choisissez le magasin compté : le stock théorique devient celui de ce magasin.' : "À défaut, l'emplacement habituel de chaque article."}>
                <LocationSelect id="location" value={locationId} onChange={(v) => { setLocationId(v); setLineErrors({}); }} locations={options?.storageLocations} emptyLabel="Emplacement de chaque article" />
              </FormField>
              <FormField id="reason" label="Justification" required error={errors.reason} hint="Ex. inventaire mensuel du magasin central, casse constatée...">
                <textarea id="reason" rows={3} maxLength={1000} value={reason} aria-invalid={!!errors.reason}
                  onChange={(e) => { setReason(e.target.value); setErrors((x) => ({ ...x, reason: undefined })); }} className={textareaClass} />
              </FormField>
              <FormField id="observation" label="Observation">
                <textarea id="observation" rows={2} maxLength={2000} value={observation} onChange={(e) => setObservation(e.target.value)} className={textareaClass} />
              </FormField>
              <div className="space-y-1.5">
                <div className="text-sm font-medium">Pièce justificative (PV d'inventaire...)</div>
                <AttachmentUploader files={files} onChange={setFiles} />
              </div>
              <p className="text-xs text-muted-foreground">Gestionnaire : <strong className="text-foreground">{user?.firstName} {user?.lastName}</strong></p>
            </CardContent>
          </Card>
          <Button className="h-10 w-full" onClick={() => void submit()} disabled={saving}>
            {saving ? <Loader2 className="animate-spin" /> : <CheckCircle2 />} Valider la régularisation
          </Button>
        </div>
      </div>
    </>
  );
}
