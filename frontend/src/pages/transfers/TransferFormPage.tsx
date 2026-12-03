import { useState } from 'react';
import axios from 'axios';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowLeft, ArrowRightLeft, CheckCircle2, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { FormField } from '@/components/form/FormField';
import { PageHeader } from '@/components/PageHeader';
import { LocationSelect, useLocationStock } from '@/components/stock/LocationSelect';
import { lineProblem, MovementLinesEditor, toApiLines, type EditableLine } from '@/components/stock/MovementLinesEditor';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { useAuth } from '@/contexts/AuthContext';
import { useCurrentBudget } from '@/contexts/BudgetContext';
import { useReferentialOptions } from '@/hooks/useReferentialOptions';
import { api, getErrorMessage } from '@/lib/api';
import { atLocation } from '@/lib/lines';
import { BudgetPill } from '@/pages/situations/common';
import { localDateTimeValue, toApiDate } from '@/pages/movements/dates';
import type { Transfer } from '@/types/transfers';

const textareaClass =
  'w-full rounded-lg border border-input bg-transparent px-2.5 py-2 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 dark:bg-input/30';

/** Saisie d'un transfert : le stock quitte l'emplacement d'origine pour la destination. */
export function TransferFormPage() {
  const budget = useCurrentBudget();
  const navigate = useNavigate();
  const { user } = useAuth();
  const options = useReferentialOptions();
  const [date, setDate] = useState(localDateTimeValue(new Date()));
  const [fromId, setFromId] = useState('');
  const [toId, setToId] = useState('');
  const [reason, setReason] = useState('');
  const [observation, setObservation] = useState('');
  const [lines, setLines] = useState<EditableLine[]>([]);
  const [errors, setErrors] = useState<{ from?: string; to?: string; lines?: string }>({});
  const [lineErrors, setLineErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const fromStock = useLocationStock(fromId, lines.map((l) => l.article.id));
  const fromName = options?.storageLocations.find((l) => l.id === fromId)?.name;

  async function submit() {
    const next: typeof errors = {};
    if (!fromId) next.from = "Choisissez l'emplacement d'origine";
    if (!toId) next.to = "Choisissez l'emplacement de destination";
    else if (toId === fromId) next.to = "La destination doit être différente de l'origine";
    if (!lines.length) next.lines = 'Ajoutez au moins un article';
    else if (fromId && atLocation(lines, fromStock).some((l) => lineProblem(l, 'exit'))) next.lines = 'Corrigez les lignes signalées (quantité ou stock insuffisant à l’origine)';
    setErrors(next);
    setLineErrors({});
    if (Object.keys(next).length) return;

    setSaving(true);
    try {
      const { data } = await api.post<{ data: Transfer }>('/transfers', {
        budget,
        transferDate: toApiDate(date),
        fromLocationId: fromId,
        toLocationId: toId,
        reason: reason.trim() || undefined,
        observation,
        lines: toApiLines(lines, 'exit'),
      });
      toast.success(`Transfert ${data.data.number} validé : stock déplacé vers ${data.data.toLocation.name}`);
      navigate(`/transferts/${data.data.id}`, { replace: true });
    } catch (e) {
      if (axios.isAxiosError(e) && e.response?.data?.code === 'STOCK_INSUFFISANT') {
        const rows = (e.response.data.details?.lignes ?? []) as { articleId: string; disponible: number; demande: number }[];
        setLineErrors(Object.fromEntries(rows.map((r) => [r.articleId, `Stock insuffisant à l'origine : disponible ${r.disponible}, demandé ${r.demande}`])));
      }
      toast.error(getErrorMessage(e));
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      <Button asChild variant="ghost" size="sm" className="mb-2 -ml-2 text-muted-foreground">
        <Link to="/transferts"><ArrowLeft /> Transferts</Link>
      </Button>
      <PageHeader title="Nouveau transfert" description="Déplacez du stock d'un emplacement à un autre. Le stock total des articles ne change pas." />
      <div className="-mt-3 mb-4"><BudgetPill /></div>

      <div className="grid gap-4 xl:grid-cols-[1fr_340px]">
        <Card>
          <CardHeader>
            <CardTitle>Articles à transférer</CardTitle>
            {!fromId && <p className="text-sm text-muted-foreground">Choisissez d'abord l'emplacement d'origine : le disponible affiché sera celui de ce magasin.</p>}
          </CardHeader>
          <CardContent>
            <MovementLinesEditor
              mode="exit"
              lines={lines}
              onChange={(l) => { setLines(l); setErrors((e) => ({ ...e, lines: undefined })); setLineErrors({}); }}
              error={errors.lines}
              lineErrors={lineErrors}
              locationStock={fromStock}
              locationName={fromName}
            />
          </CardContent>
        </Card>

        <div className="space-y-4">
          <Card>
            <CardHeader><CardTitle className="flex items-center gap-2"><ArrowRightLeft className="size-4" /> Transfert</CardTitle></CardHeader>
            <CardContent className="space-y-4">
              <FormField id="number" label="Numéro">
                <Input id="number" value="Attribué à la validation (TR-AAAA-00001)" disabled />
              </FormField>
              <FormField id="date" label="Date" required>
                <Input id="date" type="datetime-local" value={date} max={localDateTimeValue(new Date())} onChange={(e) => setDate(e.target.value)} />
              </FormField>
              <FormField id="from" label="De (origine)" required error={errors.from}>
                <LocationSelect id="from" value={fromId} invalid={!!errors.from} locations={options?.storageLocations}
                  onChange={(v) => { setFromId(v); if (v === toId) setToId(''); setErrors((e) => ({ ...e, from: undefined })); setLineErrors({}); }} />
              </FormField>
              <FormField id="to" label="Vers (destination)" required error={errors.to}>
                <LocationSelect id="to" value={toId} invalid={!!errors.to} locations={options?.storageLocations} excludeIds={fromId ? [fromId] : []}
                  onChange={(v) => { setToId(v); setErrors((e) => ({ ...e, to: undefined })); }} />
              </FormField>
              <FormField id="reason" label="Motif" hint="Ex. réapprovisionnement du magasin de site, réorganisation...">
                <Input id="reason" value={reason} maxLength={1000} onChange={(e) => setReason(e.target.value)} />
              </FormField>
              <FormField id="observation" label="Observation">
                <textarea id="observation" rows={2} maxLength={2000} value={observation} onChange={(e) => setObservation(e.target.value)} className={textareaClass} />
              </FormField>
              <p className="text-xs text-muted-foreground">Gestionnaire : <strong className="text-foreground">{user?.firstName} {user?.lastName}</strong></p>
            </CardContent>
          </Card>
          <Button className="h-10 w-full" onClick={() => void submit()} disabled={saving}>
            {saving ? <Loader2 className="animate-spin" /> : <CheckCircle2 />} Valider le transfert
          </Button>
        </div>
      </div>
    </>
  );
}
