import { useEffect, useState } from 'react';
import { BellRing, Loader2, Lock, Play, Save } from 'lucide-react';
import { toast } from 'sonner';
import { FormField } from '@/components/form/FormField';
import { PageHeader } from '@/components/PageHeader';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { api, getErrorMessage } from '@/lib/api';
import { timeAgo, type AlertRule } from '@/types/alerts';

type General = Record<string, string | number | boolean>;

const CRON_PRESETS = [
  { value: '*/15 * * * *', label: 'Toutes les 15 minutes' },
  { value: '*/30 * * * *', label: 'Toutes les 30 minutes' },
  { value: '0 * * * *', label: 'Toutes les heures' },
  { value: '0 7 * * *', label: 'Chaque jour à 7 h' },
  { value: '0 7 * * 1', label: 'Chaque lundi à 7 h' },
  { value: '0 7 1,16 * *', label: 'Le 1er et le 16 du mois à 7 h (tous les 15 jours)' },
];
const TIMEZONES = ['Africa/Kinshasa', 'Africa/Lubumbashi', 'Africa/Brazzaville', 'Africa/Kigali', 'Africa/Douala', 'Africa/Abidjan', 'Europe/Paris', 'UTC'];

/** Petit interrupteur accessible. */
function Switch({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <label className="flex cursor-pointer items-center gap-2 text-sm">
      <button type="button" role="switch" aria-checked={checked} onClick={() => onChange(!checked)}
        className={`relative inline-flex h-5 w-9 shrink-0 rounded-full transition-colors ${checked ? 'bg-primary' : 'bg-input'}`}>
        <span className={`absolute top-0.5 size-4 rounded-full bg-white shadow transition-transform ${checked ? 'translate-x-4.5' : 'translate-x-0.5'}`} />
      </button>
      {label}
    </label>
  );
}

function RuleCard({ rule, onSaved }: { rule: AlertRule; onSaved: (r: AlertRule) => void }) {
  const [draft, setDraft] = useState(rule);
  const [recipients, setRecipients] = useState(rule.emailRecipients.join(', '));
  const [saving, setSaving] = useState(false);
  const [running, setRunning] = useState(false);
  const preset = CRON_PRESETS.some((p) => p.value === draft.cronSchedule) ? draft.cronSchedule : 'custom';
  const hasParams = draft.type === 'FORTE_CONSOMMATION' || draft.type === 'RAPPORT_PERIODIQUE' || draft.type === 'LICENCE_EXPIRATION';

  async function save() {
    setSaving(true);
    try {
      const { data } = await api.patch<{ data: AlertRule }>(`/settings/alert-rules/${rule.type}`, {
        enabled: draft.enabled, notifyInApp: draft.notifyInApp, notifyEmail: draft.notifyEmail, cronSchedule: draft.cronSchedule,
        parameters: hasParams ? draft.parameters : undefined,
        emailRecipients: recipients.split(/[,;\s]+/).map((e) => e.trim()).filter(Boolean),
      });
      onSaved(data.data);
      toast.success(`Règle « ${rule.name} » enregistrée`);
    } catch (e) {
      toast.error(getErrorMessage(e));
    } finally {
      setSaving(false);
    }
  }

  async function run() {
    setRunning(true);
    try {
      await api.post(`/settings/alert-rules/${rule.type}/run`);
      toast.success('Exécution terminée');
    } catch (e) {
      toast.error(getErrorMessage(e));
    } finally {
      setRunning(false);
    }
  }

  const param = (key: string, label: string, hint?: string) => (
    <FormField id={`${rule.type}-${key}`} label={label} hint={hint}>
      <Input id={`${rule.type}-${key}`} type="number" min={1} value={draft.parameters[key] ?? ''}
        onChange={(e) => setDraft({ ...draft, parameters: { ...draft.parameters, [key]: Number(e.target.value) } })} />
    </FormField>
  );

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex flex-wrap items-center gap-2">
          {rule.name}
          {draft.enabled ? <Badge className="bg-success/15 text-success">Active</Badge> : <Badge variant="secondary">Désactivée</Badge>}
        </CardTitle>
        <CardDescription>{rule.description}{rule.lastRunAt ? ` Dernière exécution : ${timeAgo(rule.lastRunAt)}.` : ''}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="flex flex-wrap gap-x-6 gap-y-2">
          <Switch checked={draft.enabled} onChange={(v) => setDraft({ ...draft, enabled: v })} label="Règle active" />
          <Switch checked={draft.notifyInApp} onChange={(v) => setDraft({ ...draft, notifyInApp: v })} label="Notification dans l'application" />
          <Switch checked={draft.notifyEmail} onChange={(v) => setDraft({ ...draft, notifyEmail: v })} label="Envoi par email" />
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <FormField id={`${rule.type}-cron`} label="Fréquence de vérification">
            <Select value={preset} onValueChange={(v) => v !== 'custom' && setDraft({ ...draft, cronSchedule: v })}>
              <SelectTrigger id={`${rule.type}-cron`} className="w-full"><SelectValue /></SelectTrigger>
              <SelectContent>
                {CRON_PRESETS.map((p) => <SelectItem key={p.value} value={p.value}>{p.label}</SelectItem>)}
                <SelectItem value="custom">Personnalisée (expression cron)</SelectItem>
              </SelectContent>
            </Select>
          </FormField>
          <FormField id={`${rule.type}-cron-raw`} label="Expression cron" hint="minute heure jour mois jour-semaine">
            <Input id={`${rule.type}-cron-raw`} className="font-mono" value={draft.cronSchedule} onChange={(e) => setDraft({ ...draft, cronSchedule: e.target.value })} />
          </FormField>
          {draft.type === 'FORTE_CONSOMMATION' && (
            <>
              {param('periodDays', "Période d'analyse (jours)", 'Comparée à la période précédente de même durée')}
              {param('increasePercent', 'Hausse minimale (%)')}
              {param('minQuantity', 'Quantité minimale sortie', 'En dessous, aucune alerte')}
            </>
          )}
          {draft.type === 'RAPPORT_PERIODIQUE' && param('periodDays', 'Période couverte (jours)')}
          {draft.type === 'LICENCE_EXPIRATION' && param('daysBefore', 'Alerter à partir de (jours avant l’échéance)', 'Les licences déjà expirées restent signalées')}
          <div className="sm:col-span-2">
            <FormField id={`${rule.type}-recipients`} label="Destinataires supplémentaires" hint="En plus des destinataires de la configuration email ; séparés par des virgules">
              <Input id={`${rule.type}-recipients`} value={recipients} onChange={(e) => setRecipients(e.target.value)} placeholder="responsable@organisation.cd" />
            </FormField>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button onClick={() => void save()} disabled={saving}>{saving ? <Loader2 className="animate-spin" /> : <Save />} Enregistrer</Button>
          <Button variant="outline" onClick={() => void run()} disabled={running || !rule.enabled}>{running ? <Loader2 className="animate-spin" /> : <Play />} Exécuter maintenant</Button>
        </div>
      </CardContent>
    </Card>
  );
}

/** Paramètres généraux et règles d'alerte (Super Administrateur). */
/**
 * Clôture des exercices : un exercice clos est figé (aucun bon daté de cette année,
 * aucune annulation de ses bons, plan d'affectation verrouillé). Réouverture possible.
 */
function ExerciseCard() {
  const [data, setData] = useState<{ closedThroughYear: number; currentYear: number } | null>(null);
  const [target, setTarget] = useState('');
  const [reason, setReason] = useState('');
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    api.get<{ data: { closedThroughYear: number; currentYear: number } }>('/settings/exercise')
      .then((r) => { setData(r.data.data); setTarget(String(r.data.data.closedThroughYear || r.data.data.currentYear - 1)); })
      .catch((e) => toast.error(getErrorMessage(e)));
  }, []);
  async function save() {
    setSaving(true);
    try {
      const { data: r } = await api.put<{ data: { closedThroughYear: number; currentYear: number } }>('/settings/exercise', { closedThroughYear: Number(target), reason });
      setData(r.data);
      setReason('');
      toast.success(r.data.closedThroughYear ? `Exercices clos jusqu'à ${r.data.closedThroughYear}` : 'Tous les exercices sont ouverts');
    } catch (e) {
      toast.error(getErrorMessage(e));
    } finally {
      setSaving(false);
    }
  }
  if (!data) return <Skeleton className="mb-6 h-40" />;
  const years = Array.from({ length: 8 }, (_, i) => data.currentYear - 1 - i);
  return (
    <Card className="mb-6">
      <CardHeader>
        <CardTitle className="flex flex-wrap items-center gap-2"><Lock className="size-4" /> Clôture des exercices</CardTitle>
        <CardDescription>
          {data.closedThroughYear
            ? <>Exercices clos jusqu'à <strong className="text-foreground">{data.closedThroughYear}</strong> inclus : aucun bon daté de ces années, aucune annulation de leurs bons, plan d'affectation verrouillé.</>
            : <>Aucun exercice n'est clos : un bon peut encore être daté d'une année passée.</>}
          {' '}L'exercice en cours ({data.currentYear}) se clôt après le 31 décembre.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-wrap items-end gap-3">
        <FormField id="closed-year" label="Clore jusqu'à l'exercice">
          <Select value={target} onValueChange={setTarget}>
            <SelectTrigger id="closed-year" className="w-48"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="0">Aucun (tout rouvrir)</SelectItem>
              {years.map((y) => <SelectItem key={y} value={String(y)}>{y} inclus</SelectItem>)}
            </SelectContent>
          </Select>
        </FormField>
        <div className="min-w-64 flex-1">
          <FormField id="closed-reason" label="Motif">
            <Input id="closed-reason" value={reason} maxLength={500} onChange={(e) => setReason(e.target.value)} placeholder="Ex. clôture annuelle validée par la direction" />
          </FormField>
        </div>
        <Button onClick={() => void save()} disabled={saving || reason.trim().length < 5 || Number(target) === data.closedThroughYear}>
          {saving ? <Loader2 className="animate-spin" /> : <Lock />} Enregistrer
        </Button>
      </CardContent>
    </Card>
  );
}

export function SettingsPage() {
  const [general, setGeneral] = useState<General | null>(null);
  const [rules, setRules] = useState<AlertRule[] | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    api.get<{ data: General }>('/settings/general').then((r) => setGeneral(r.data.data)).catch((e) => toast.error(getErrorMessage(e)));
    api.get<{ data: AlertRule[] }>('/settings/alert-rules').then((r) => setRules(r.data.data)).catch((e) => toast.error(getErrorMessage(e)));
  }, []);

  async function saveGeneral() {
    if (!general) return;
    setSaving(true);
    try {
      const { data } = await api.put<{ data: General; changed: string[] }>('/settings/general', general);
      setGeneral(data.data);
      toast.success(data.changed.length ? `${data.changed.length} paramètre(s) enregistré(s)` : 'Aucune modification');
    } catch (e) {
      toast.error(getErrorMessage(e));
    } finally {
      setSaving(false);
    }
  }

  const field = (key: string, label: string, opts: { type?: string; hint?: string; className?: string } = {}) => (
    <FormField id={key} label={label} hint={opts.hint}>
      <Input id={key} type={opts.type ?? 'text'} className={opts.className} value={String(general?.[key] ?? '')}
        onChange={(e) => setGeneral((g) => ({ ...g!, [key]: opts.type === 'number' ? Number(e.target.value) : e.target.value }))} />
    </FormField>
  );

  return (
    <>
      <PageHeader title="Paramètres généraux" description="Identité de l'organisation, numérotation des bons, seuils par défaut, sécurité et règles d'alerte." />
      {!general ? <Skeleton className="h-96" /> : (
        <Card className="mb-6">
          <CardHeader><CardTitle>Application</CardTitle><CardDescription>L'en-tête des bons et rapports PDF reprend ces informations.</CardDescription></CardHeader>
          <CardContent className="space-y-6">
            <div className="grid gap-4 md:grid-cols-3">
              {field('organization.name', "Nom de l'organisation")}
              {field('organization.address', 'Adresse')}
              {field('organization.phone', 'Téléphone')}
            </div>
            <div className="grid gap-4 md:grid-cols-4">
              {field('documents.entryPrefix', "Préfixe des bons d'entrée", { className: 'uppercase', hint: 'Ex. BE → BE-BI-2026-00001' })}
              {field('documents.exitPrefix', 'Préfixe des bons de sortie', { className: 'uppercase' })}
              {field('documents.adjustmentPrefix', 'Préfixe des régularisations', { className: 'uppercase' })}
              {field('documents.transferPrefix', 'Préfixe des transferts', { className: 'uppercase' })}
            </div>
            <div className="grid gap-4 md:grid-cols-3">
              {field('documents.investmentCode', "Code du budget d'investissement", { className: 'uppercase', hint: 'Ex. BI → BS-BI-2026-00001' })}
              {field('documents.operatingCode', "Code du budget d'exploitation", { className: 'uppercase', hint: 'Ex. BE → BS-BE-2026-00001' })}
            </div>
            <div className="grid gap-4 md:grid-cols-4">
              {field('stock.defaultMinThreshold', 'Seuil minimum proposé', { type: 'number' })}
              {field('stock.defaultCriticalThreshold', 'Seuil critique proposé', { type: 'number' })}
              {field('security.sessionTimeoutMinutes', 'Déconnexion après inactivité (min)', { type: 'number' })}
              <FormField id="app.timezone" label="Fuseau horaire">
                <Select value={String(general['app.timezone'])} onValueChange={(v) => setGeneral((g) => ({ ...g!, 'app.timezone': v }))}>
                  <SelectTrigger id="app.timezone" className="w-full"><SelectValue /></SelectTrigger>
                  <SelectContent>{TIMEZONES.map((t) => <SelectItem key={t} value={t}>{t}</SelectItem>)}</SelectContent>
                </Select>
              </FormField>
            </div>
            <Switch
              checked={general['stock.requireEntryPrice'] !== false}
              onChange={(v) => setGeneral((g) => ({ ...g!, 'stock.requireEntryPrice': v }))}
              label="Prix d'achat obligatoire sur les bons d'entrée (valorisation du stock et suivi des dépenses)"
            />
            <Button onClick={() => void saveGeneral()} disabled={saving}>{saving ? <Loader2 className="animate-spin" /> : <Save />} Enregistrer les paramètres</Button>
          </CardContent>
        </Card>
      )}

      <ExerciseCard />

      <h2 className="mb-3 flex items-center gap-2 text-lg font-semibold"><BellRing className="size-5" /> Règles d'alerte</h2>
      <div className="grid gap-4 xl:grid-cols-2">
        {!rules ? <Skeleton className="h-64" /> : rules.map((r) => <RuleCard key={r.id} rule={r} onSaved={(n) => setRules((rs) => rs!.map((x) => (x.id === n.id ? n : x)))} />)}
      </div>
    </>
  );
}
