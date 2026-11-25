import { useState } from 'react';
import axios from 'axios';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowLeft, CheckCircle2, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { FormField } from '@/components/form/FormField';
import { BeneficiaryPicker, type BeneficiaryLookup } from '@/components/org/BeneficiaryPicker';
import { PageHeader } from '@/components/PageHeader';
import { lineProblem, MovementLinesEditor, toApiLines, type EditableLine } from '@/components/stock/MovementLinesEditor';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { useAuth } from '@/contexts/AuthContext';
import { api, getErrorMessage } from '@/lib/api';
import { useCurrentBudget } from '@/contexts/BudgetContext';
import { BudgetPill } from '@/pages/situations/common';
import { openProtectedFile } from '@/lib/files';
import type { Movement } from '@/types/movements';
import type { Article } from '@/types/stock';
import { localDateTimeValue, toApiDate } from './dates';

const REASONS = [
  'Consommation courante du service',
  'Dotation nouvelle recrue',
  'Remplacement de matériel défectueux',
  "Renouvellement d'équipement",
  'Besoin ponctuel (réunion, événement)',
  'Projet / installation',
];

const textareaClass =
  'w-full rounded-lg border border-input bg-transparent px-2.5 py-2 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 dark:bg-input/30';

/**
 * Saisie d'un bon de sortie, validé directement par le GESMAT.
 * Le rattachement est repris automatiquement de la fiche du bénéficiaire ;
 * l'API revérifie la disponibilité de chaque article sous verrou.
 */
export function ExitFormPage() {
  const budget = useCurrentBudget();
  const navigate = useNavigate();
  const { user } = useAuth();
  const [date, setDate] = useState(localDateTimeValue(new Date()));
  const [beneficiary, setBeneficiary] = useState<BeneficiaryLookup | null>(null);
  const [reason, setReason] = useState('');
  const [observation, setObservation] = useState('');
  const [lines, setLines] = useState<EditableLine[]>([]);
  const [errors, setErrors] = useState<{ beneficiary?: string; reason?: string; lines?: string; date?: string }>({});
  const [lineErrors, setLineErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);

  async function refreshStock(ids: string[]) {
    // Après un refus, on relit le stock réel des articles concernés
    const fresh = await Promise.all(ids.map((id) => api.get<{ data: Article }>(`/articles/${id}`).then((r) => r.data.data).catch(() => null)));
    setLines((ls) => ls.map((l) => {
      const f = fresh.find((a) => a?.id === l.article.id);
      return f ? { ...l, article: { ...l.article, quantity: f.quantity, stockState: f.stockState } } : l;
    }));
  }

  async function submit() {
    const next: typeof errors = {};
    if (!beneficiary) next.beneficiary = 'Choisissez le bénéficiaire';
    if (reason.trim().length < 3) next.reason = 'Indiquez le motif de la sortie';
    if (!lines.length) next.lines = 'Ajoutez au moins un article';
    else if (lines.some((l) => lineProblem(l, 'exit'))) next.lines = 'Corrigez les lignes signalées (quantité ou stock insuffisant)';
    if (new Date(date).getTime() > Date.now() + 60_000) next.date = 'La date ne peut pas être dans le futur';
    setErrors(next);
    setLineErrors({});
    if (Object.keys(next).length) return;

    setSaving(true);
    try {
      const { data } = await api.post<{ data: Movement }>('/exits', {
        budget,
        movementDate: toApiDate(date),
        beneficiaryId: beneficiary!.id,
        reason: reason.trim(),
        observation,
        lines: toApiLines(lines, 'exit'),
      });
      toast.success(`Bon de sortie ${data.data.number} validé : stock mis à jour`, {
        action: { label: 'Ouvrir le PDF', onClick: () => void openProtectedFile(`/exits/${data.data.id}/pdf`) },
      });
      navigate(`/mouvements/${data.data.id}`, { replace: true });
    } catch (e) {
      // Stock modifié entre-temps (autre gestionnaire) : on signale chaque ligne en défaut
      if (axios.isAxiosError(e) && e.response?.data?.code === 'STOCK_INSUFFISANT') {
        const rows = (e.response.data.details?.lignes ?? []) as { articleId: string; disponible: number; demande: number }[];
        setLineErrors(Object.fromEntries(rows.map((r) => [r.articleId, `Stock insuffisant : disponible ${r.disponible}, demandé ${r.demande}`])));
        setErrors((x) => ({ ...x, lines: 'Le stock a changé : ajustez les quantités signalées' }));
        void refreshStock(rows.map((r) => r.articleId));
      }
      toast.error(getErrorMessage(e));
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      <Button asChild variant="ghost" size="sm" className="mb-2 -ml-2 text-muted-foreground">
        <Link to="/sorties"><ArrowLeft /> Sorties de stock</Link>
      </Button>
      <PageHeader title="Nouvelle sortie de stock" description="Le stock disponible est vérifié article par article au moment de la validation." />
      <div className="-mt-3 mb-4"><BudgetPill /></div>

      <div className="grid gap-4 xl:grid-cols-[1fr_360px]">
        <Card>
          <CardHeader><CardTitle>Articles à sortir</CardTitle></CardHeader>
          <CardContent>
            <MovementLinesEditor
              mode="exit"
              lines={lines}
              onChange={(l) => { setLines(l); setErrors((e) => ({ ...e, lines: undefined })); setLineErrors({}); }}
              error={errors.lines}
              lineErrors={lineErrors}
            />
          </CardContent>
        </Card>

        <div className="space-y-4">
          <Card>
            <CardHeader><CardTitle>Bénéficiaire</CardTitle></CardHeader>
            <CardContent className="space-y-3">
              <BeneficiaryPicker value={beneficiary} onChange={(b) => { setBeneficiary(b); setErrors((e) => ({ ...e, beneficiary: undefined })); }} invalid={!!errors.beneficiary} />
              {errors.beneficiary && <p role="alert" className="text-xs text-destructive">{errors.beneficiary}</p>}
              <dl className="grid grid-cols-2 gap-2 text-sm">
                {(['department', 'direction', 'unit', 'service'] as const).map((k) => (
                  <div key={k} className="rounded-md bg-muted/50 p-2">
                    <dt className="text-xs text-muted-foreground">{{ department: 'Département', direction: 'Direction', unit: 'Unité', service: 'Service' }[k]}</dt>
                    <dd className="truncate font-medium" title={beneficiary?.[k].name}>{beneficiary?.[k].name ?? '—'}</dd>
                  </div>
                ))}
              </dl>
              <p className="text-xs text-muted-foreground">Rattachement repris automatiquement de la fiche du bénéficiaire.</p>
            </CardContent>
          </Card>

          <Card>
            <CardHeader><CardTitle>Informations du bon</CardTitle></CardHeader>
            <CardContent className="space-y-4">
              <FormField id="date" label="Date de sortie" required error={errors.date}>
                <Input id="date" type="datetime-local" value={date} max={localDateTimeValue(new Date())} onChange={(e) => setDate(e.target.value)} />
              </FormField>
              <FormField id="reason" label="Motif de sortie" required error={errors.reason}>
                <Input id="reason" list="exit-reasons" value={reason} maxLength={500} onChange={(e) => { setReason(e.target.value); setErrors((x) => ({ ...x, reason: undefined })); }} aria-invalid={!!errors.reason} placeholder="Choisir ou saisir un motif" />
                <datalist id="exit-reasons">{REASONS.map((r) => <option key={r} value={r} />)}</datalist>
              </FormField>
              <FormField id="observation" label="Observation">
                <textarea id="observation" rows={3} maxLength={2000} value={observation} onChange={(e) => setObservation(e.target.value)} className={textareaClass} />
              </FormField>
              <p className="text-xs text-muted-foreground">Gestionnaire responsable : <strong className="text-foreground">{user?.firstName} {user?.lastName}</strong></p>
            </CardContent>
          </Card>

          <Button className="h-10 w-full bg-destructive text-white hover:bg-destructive/90" onClick={() => void submit()} disabled={saving}>
            {saving ? <Loader2 className="animate-spin" /> : <CheckCircle2 />} Valider la sortie
          </Button>
        </div>
      </div>
    </>
  );
}
