import { useEffect, useMemo, useState } from 'react';
import axios from 'axios';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowLeft, CheckCircle2, Laptop, Loader2, Target } from 'lucide-react';
import { toast } from 'sonner';
import { FormField } from '@/components/form/FormField';
import { emptyTarget, targetPayload, targetProblem, TargetPicker, type TargetValue } from '@/components/org/TargetPicker';
import { PageHeader } from '@/components/PageHeader';
import { HistoricalToggle } from '@/components/stock/HistoricalToggle';
import { lineProblem, MovementLinesEditor, toApiLines, type EditableLine } from '@/components/stock/MovementLinesEditor';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { useAuth } from '@/contexts/AuthContext';
import { api, getErrorMessage } from '@/lib/api';
import { useCurrentBudget } from '@/contexts/BudgetContext';
import { BudgetPill } from '@/pages/situations/common';
import { openProtectedFile } from '@/lib/files';
import { atLocation, parseQty } from '@/lib/lines';
import { LocationSelect, useLocationStock } from '@/components/stock/LocationSelect';
import { useReferentialOptions } from '@/hooks/useReferentialOptions';
import type { Movement } from '@/types/movements';
import type { Article } from '@/types/stock';
import { localDateTimeValue, toApiDate } from './dates';
import { AttachmentUploader, type UploadedFile } from '@/components/stock/AttachmentUploader';

const REASONS = [
  'Consommation courante du service',
  'Dotation nouvelle recrue',
  'Remplacement de matériel défectueux',
  "Renouvellement d'équipement",
  'Besoin ponctuel (réunion, événement)',
  'Projet / installation',
];
/** Au-delà, les unités restent à identifier depuis le registre des équipements */
const MAX_IDENTIFIED = 50;

const textareaClass =
  'w-full rounded-lg border border-input bg-transparent px-2.5 py-2 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 dark:bg-input/30';

type UnitIds = { serialNumber: string; inventoryNumber: string };

/**
 * Saisie d'un bon de sortie, validé directement par le GESMAT, vers un agent, une
 * département, un service ou un lieu. Chaque unité d'équipement durable devient une
 * affectation suivie (n° de série et d'inventaire facultatifs, complétables plus tard).
 * Depuis le plan d'affectation : ?article=…&departement=…&quantite=…&exercice=…
 */
export function ExitFormPage() {
  const budget = useCurrentBudget();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const { user } = useAuth();
  const planDepartment = params.get('departement') ?? undefined;
  const planYear = params.get('exercice');
  const [date, setDate] = useState(localDateTimeValue(new Date()));
  const [historical, setHistorical] = useState(false);
  const [target, setTarget] = useState<TargetValue>(emptyTarget(planDepartment ? 'DEPARTEMENT' : 'AGENT', planDepartment ?? ''));
  const [reason, setReason] = useState(planYear ? `Plan d'affectation ${planYear}` : '');
  const [observation, setObservation] = useState('');
  const [lines, setLines] = useState<EditableLine[]>([]);
  const options = useReferentialOptions();
  const [locationId, setLocationId] = useState('');
  const locationStock = useLocationStock(locationId, lines.map((l) => l.article.id));
  const locationName = options?.storageLocations.find((l) => l.id === locationId)?.name;
  const [ids, setIds] = useState<Record<string, UnitIds[]>>({});
  const [files, setFiles] = useState<UploadedFile[]>([]);
  const [errors, setErrors] = useState<{ target?: string; reason?: string; lines?: string; date?: string }>({});
  const [lineErrors, setLineErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);

  // Pré-remplissage depuis une ligne du plan d'affectation
  useEffect(() => {
    const articleId = params.get('article');
    if (!articleId) return;
    api.get<{ data: Article }>(`/articles/${articleId}`)
      .then(({ data }) => {
        const a = data.data;
        const wanted = Number(params.get('quantite')) || 1;
        setLines([{ article: a, quantity: String(Math.max(1, Math.min(wanted, a.quantity || wanted))), unitPrice: '', direction: 'SORTANT' }]);
      })
      .catch((e) => toast.error(getErrorMessage(e)));
  }, [params]);

  const durables = useMemo(() => lines.filter((l) => l.article.nature === 'DURABLE'), [lines]);

  function unitIds(articleId: string, count: number) {
    const current = ids[articleId] ?? [];
    return Array.from({ length: count }, (_, k) => current[k] ?? { serialNumber: '', inventoryNumber: '' });
  }
  function setUnit(articleId: string, k: number, count: number, patch: Partial<UnitIds>) {
    setIds((x) => {
      const list = unitIds(articleId, count);
      list[k] = { ...list[k], ...patch };
      return { ...x, [articleId]: list };
    });
  }

  async function refreshStock(articleIds: string[]) {
    // Après un refus, on relit le stock réel des articles concernés
    const fresh = await Promise.all(articleIds.map((id) => api.get<{ data: Article }>(`/articles/${id}`).then((r) => r.data.data).catch(() => null)));
    setLines((ls) => ls.map((l) => {
      const f = fresh.find((a) => a?.id === l.article.id);
      return f ? { ...l, article: { ...l.article, quantity: f.quantity, stockState: f.stockState } } : l;
    }));
  }

  async function submit() {
    const next: typeof errors = {};
    const tp = targetProblem(target);
    if (tp) next.target = tp;
    if (reason.trim().length < 3) next.reason = 'Indiquez le motif de la sortie';
    if (!lines.length) next.lines = 'Ajoutez au moins un article';
    else if (atLocation(lines, locationStock).some((l) => lineProblem(l, 'exit', false, historical))) next.lines = 'Corrigez les lignes signalées (quantité ou stock insuffisant)';
    if (new Date(date).getTime() > Date.now() + 60_000) next.date = 'La date ne peut pas être dans le futur';
    else if (historical && new Date(date).getTime() > Date.now() - 60_000) next.date = 'Indiquez la vraie date du mouvement, antérieure à la mise en service';
    setErrors(next);
    setLineErrors({});
    if (Object.keys(next).length) return;

    const apiLines = toApiLines(lines, 'exit').map((l) => {
      const count = Math.min(l.quantity, MAX_IDENTIFIED);
      const equipment = unitIds(l.articleId, count)
        .map((u) => ({ serialNumber: u.serialNumber.trim() || null, inventoryNumber: u.inventoryNumber.trim() || null }));
      // On n'envoie que jusqu'à la dernière unité renseignée
      const last = equipment.map((e) => !!(e.serialNumber || e.inventoryNumber)).lastIndexOf(true);
      return { ...l, equipment: equipment.slice(0, last + 1) };
    });

    setSaving(true);
    try {
      const { data } = await api.post<{ data: Movement }>('/exits', {
        budget,
        movementDate: toApiDate(date),
        historical,
        ...targetPayload(target),
        reason: reason.trim(),
        observation,
        locationId: locationId || undefined,
        attachmentIds: files.map((f) => f.id),
        lines: apiLines,
      });
      toast.success(historical ? `Reprise ${data.data.number} enregistrée : stock actuel inchangé, stock de départ recalculé` : `Bon de sortie ${data.data.number} validé : stock mis à jour`, {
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
        <Link to={planYear ? '/situations/affectations' : '/sorties'}><ArrowLeft /> {planYear ? 'Affectations : prévu / fait' : 'Sorties de stock'}</Link>
      </Button>
      <PageHeader
        title={planYear ? 'Affecter selon le plan' : 'Nouvelle sortie de stock'}
        description="Le stock disponible est vérifié article par article au moment de la validation. Les équipements durables sont suivis unité par unité."
      />
      <div className="-mt-3 mb-4 flex flex-wrap items-center gap-2">
        <BudgetPill />
        {planYear && <span className="inline-flex items-center gap-1 rounded-md bg-primary/10 px-2 py-0.5 text-xs font-medium text-primary"><Target className="size-3.5" /> Plan d'affectation {planYear}</span>}
      </div>

      <div className="grid gap-4 xl:grid-cols-[1fr_380px]">
        <div className="space-y-4">
          <Card>
            <CardHeader><CardTitle>Articles à sortir</CardTitle></CardHeader>
            <CardContent>
              <MovementLinesEditor
                mode="exit"
                lines={lines}
                onChange={(l) => { setLines(l); setErrors((e) => ({ ...e, lines: undefined })); setLineErrors({}); }}
                error={errors.lines}
                lineErrors={lineErrors}
                locationStock={locationStock}
                locationName={locationName}
                historical={historical}
              />
            </CardContent>
          </Card>

          {durables.length > 0 && (
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2"><Laptop className="size-4" /> Identification des équipements</CardTitle>
                <p className="text-sm text-muted-foreground">
                  Chaque unité durable devient une affectation suivie. Numéros facultatifs : ils peuvent être complétés plus tard dans le registre des équipements affectés.
                </p>
              </CardHeader>
              <CardContent className="space-y-5">
                {durables.map((l) => {
                  const qty = parseQty(l.quantity);
                  const count = Number.isInteger(qty) && qty > 0 ? Math.min(qty, MAX_IDENTIFIED) : 0;
                  return (
                    <div key={l.article.id}>
                      <div className="mb-2 text-sm font-medium">{l.article.designation}</div>
                      {count === 0 && <p className="text-xs text-muted-foreground">Indiquez la quantité.</p>}
                      <div className="space-y-1.5">
                        {unitIds(l.article.id, count).map((u, k) => (
                          <div key={k} className="grid grid-cols-[2rem_1fr_1fr] items-center gap-2">
                            <span className="text-right text-xs text-muted-foreground tabular-nums">{k + 1}.</span>
                            <Input aria-label={`N° d'inventaire, unité ${k + 1}`} placeholder="N° d'inventaire" value={u.inventoryNumber} maxLength={50} onChange={(e) => setUnit(l.article.id, k, count, { inventoryNumber: e.target.value })} />
                            <Input aria-label={`N° de série, unité ${k + 1}`} placeholder="N° de série" className="font-mono" value={u.serialNumber} maxLength={100} onChange={(e) => setUnit(l.article.id, k, count, { serialNumber: e.target.value })} />
                          </div>
                        ))}
                      </div>
                      {qty > MAX_IDENTIFIED && <p className="mt-1.5 text-xs text-muted-foreground">Les {qty - MAX_IDENTIFIED} autres unités seront à identifier depuis le registre.</p>}
                    </div>
                  );
                })}
              </CardContent>
            </Card>
          )}
        </div>

        <div className="space-y-4">
          <Card>
            <CardHeader><CardTitle>Destinataire</CardTitle></CardHeader>
            <CardContent>
              <TargetPicker value={target} onChange={(v) => { setTarget(v); setErrors((e) => ({ ...e, target: undefined })); }} error={errors.target} lockedDepartmentId={planDepartment} />
            </CardContent>
          </Card>

          <Card>
            <CardHeader><CardTitle>Informations du bon</CardTitle></CardHeader>
            <CardContent className="space-y-4">
              <HistoricalToggle kind="exit" checked={historical} onChange={(v) => { setHistorical(v); setErrors((e) => ({ ...e, date: undefined, lines: undefined })); }} />
              <FormField id="date" label={historical ? 'Date réelle de la sortie' : 'Date de sortie'} required error={errors.date}>
                <Input id="date" type="datetime-local" value={date} max={localDateTimeValue(new Date())} onChange={(e) => setDate(e.target.value)} />
              </FormField>
              <FormField id="location" label="Sortir du magasin" hint="À défaut, chaque article sort de son emplacement habituel.">
                <LocationSelect id="location" value={locationId} onChange={(v) => { setLocationId(v); setLineErrors({}); }} locations={options?.storageLocations} emptyLabel="Emplacement de chaque article" />
              </FormField>
              <FormField id="reason" label="Motif de sortie" required error={errors.reason}>
                <Input id="reason" list="exit-reasons" value={reason} maxLength={500} onChange={(e) => { setReason(e.target.value); setErrors((x) => ({ ...x, reason: undefined })); }} aria-invalid={!!errors.reason} placeholder="Choisir ou saisir un motif" />
                <datalist id="exit-reasons">{REASONS.map((r) => <option key={r} value={r} />)}</datalist>
              </FormField>
              <FormField id="observation" label="Observation">
                <textarea id="observation" rows={3} maxLength={2000} value={observation} onChange={(e) => setObservation(e.target.value)} className={textareaClass} />
              </FormField>
              <div className="space-y-1.5">
                <div className="text-sm font-medium">Pièces justificatives</div>
                <AttachmentUploader files={files} onChange={setFiles} />
                <p className="text-xs text-muted-foreground">Décharge signée par le bénéficiaire, demande… La décharge peut aussi être jointe après la remise, depuis la fiche du bon.</p>
              </div>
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
