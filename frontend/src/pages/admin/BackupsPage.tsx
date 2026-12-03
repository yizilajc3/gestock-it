import { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, DatabaseBackup, Loader2, RefreshCw, Save, XCircle } from 'lucide-react';
import { toast } from 'sonner';
import { FormField } from '@/components/form/FormField';
import { PageHeader } from '@/components/PageHeader';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { api, getErrorMessage } from '@/lib/api';
import { formatBytes } from '@/lib/files';
import { cn } from '@/lib/utils';

interface BackupRun {
  id: string; trigger: 'AUTOMATIQUE' | 'MANUELLE'; status: 'EN_COURS' | 'REUSSIE' | 'ECHEC';
  startedAt: string; finishedAt: string | null; fileName: string | null; sizeBytes: number | null;
  uploadsFile: string | null; sha256: string | null; message: string | null; triggeredBy: string | null;
}
interface BackupStatus {
  config: { enabled: boolean; time: string; retentionDays: number };
  directory: string; running: boolean; lastSuccessAt: string | null; stale: boolean; nextDue: string | null; runs: BackupRun[];
}

const STATUS = {
  REUSSIE: { label: 'Réussie', icon: CheckCircle2, cls: 'text-success' },
  ECHEC: { label: 'Échec', icon: XCircle, cls: 'text-destructive' },
  EN_COURS: { label: 'En cours', icon: Loader2, cls: 'text-muted-foreground' },
};
const when = (d: string) => new Date(d).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' });

/**
 * Sauvegardes : planification quotidienne, sauvegarde immédiate et historique.
 * Les fichiers restent sur le serveur (restauration par scripts/restore).
 */
export function BackupsPage() {
  const [s, setS] = useState<BackupStatus | null>(null);
  const [draft, setDraft] = useState({ enabled: true, time: '02:30', retentionDays: '30' });
  const [saving, setSaving] = useState(false);
  const [running, setRunning] = useState(false);

  const load = useCallback(async () => {
    try {
      const { data } = await api.get<{ data: BackupStatus }>('/backups');
      setS(data.data);
      setDraft({ enabled: data.data.config.enabled, time: data.data.config.time, retentionDays: String(data.data.config.retentionDays) });
    } catch (e) {
      toast.error(getErrorMessage(e));
    }
  }, []);
  useEffect(() => { void load(); }, [load]);

  async function save() {
    setSaving(true);
    try {
      const { data } = await api.put<{ data: BackupStatus }>('/backups/settings', { ...draft, retentionDays: Number(draft.retentionDays) });
      setS(data.data);
      toast.success('Planification des sauvegardes enregistrée');
    } catch (e) {
      toast.error(getErrorMessage(e));
    } finally {
      setSaving(false);
    }
  }

  async function runNow() {
    setRunning(true);
    try {
      const { data } = await api.post<{ data: BackupRun }>('/backups/run', {}, { timeout: 15 * 60_000 });
      toast.success(`Sauvegarde réussie : ${data.data.fileName}`);
    } catch (e) {
      toast.error(getErrorMessage(e));
    } finally {
      setRunning(false);
      void load();
    }
  }

  if (!s) return <Skeleton className="h-96" />;
  const dirty = draft.enabled !== s.config.enabled || draft.time !== s.config.time || draft.retentionDays !== String(s.config.retentionDays);

  return (
    <>
      <PageHeader
        title="Sauvegardes"
        description="Copie quotidienne automatique de la base de données et des pièces justificatives, sur le serveur."
        actions={
          <>
            <Button variant="outline" onClick={() => void load()}><RefreshCw /> Actualiser</Button>
            <Button onClick={() => void runNow()} disabled={running || s.running}>
              {running || s.running ? <Loader2 className="animate-spin" /> : <DatabaseBackup />} Sauvegarder maintenant
            </Button>
          </>
        }
      />

      {s.stale && (
        <Alert variant="destructive" className="mb-4">
          <AlertTriangle />
          <AlertDescription>
            {s.lastSuccessAt
              ? `Aucune sauvegarde réussie depuis le ${when(s.lastSuccessAt)}.`
              : "Aucune sauvegarde réussie n'a encore été faite."}{' '}
            Lancez une sauvegarde et vérifiez l'historique ci-dessous.
          </AlertDescription>
        </Alert>
      )}

      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-1">
          <CardHeader>
            <CardTitle>Planification</CardTitle>
            <CardDescription>
              Si le serveur est éteint à l'heure prévue, la sauvegarde est faite dès son redémarrage.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <label className="flex cursor-pointer items-center gap-2 text-sm">
              <button type="button" role="switch" aria-checked={draft.enabled} aria-label="Sauvegarde automatique" onClick={() => setDraft((d) => ({ ...d, enabled: !d.enabled }))}
                className={cn('relative inline-flex h-5 w-9 shrink-0 rounded-full transition-colors', draft.enabled ? 'bg-primary' : 'bg-input')}>
                <span className={cn('absolute top-0.5 size-4 rounded-full bg-white shadow transition-transform', draft.enabled ? 'translate-x-4.5' : 'translate-x-0.5')} />
              </button>
              Sauvegarde automatique quotidienne
            </label>
            <div className="grid grid-cols-2 gap-3">
              <FormField id="bk-time" label="Heure">
                <Input id="bk-time" type="time" value={draft.time} disabled={!draft.enabled} onChange={(e) => setDraft((d) => ({ ...d, time: e.target.value }))} />
              </FormField>
              <FormField id="bk-ret" label="Conservation (jours)">
                <Input id="bk-ret" inputMode="numeric" value={draft.retentionDays} onChange={(e) => setDraft((d) => ({ ...d, retentionDays: e.target.value }))} />
              </FormField>
            </div>
            <Button onClick={() => void save()} disabled={!dirty || saving} className="w-full">
              {saving ? <Loader2 className="animate-spin" /> : <Save />} Enregistrer
            </Button>
            <dl className="space-y-1 border-t pt-3 text-xs text-muted-foreground">
              <div><dt className="inline">Prochaine sauvegarde : </dt><dd className="inline font-medium text-foreground">{s.nextDue ? when(s.nextDue) : 'désactivée'}</dd></div>
              <div><dt className="inline">Dernière réussie : </dt><dd className="inline font-medium text-foreground">{s.lastSuccessAt ? when(s.lastSuccessAt) : 'aucune'}</dd></div>
              <div><dt>Dossier sur le serveur :</dt><dd className="break-all font-mono text-foreground">{s.directory}</dd></div>
            </dl>
            <p className="text-xs text-muted-foreground">
              Copiez régulièrement ce dossier hors du serveur (disque externe, autre site) et testez une restauration chaque mois avec <span className="font-mono">scripts/restore</span>.
            </p>
          </CardContent>
        </Card>

        <Card className="gap-0 overflow-hidden py-0 lg:col-span-2">
          <CardHeader className="py-4"><CardTitle>Historique ({s.runs.length})</CardTitle></CardHeader>
          <div className="overflow-x-auto border-t">
            <Table>
              <TableHeader>
                <TableRow className="bg-muted/40 hover:bg-muted/40">
                  <TableHead className="pl-4">Date</TableHead><TableHead>Type</TableHead><TableHead>État</TableHead>
                  <TableHead>Fichier</TableHead><TableHead className="pr-4 text-right">Taille</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {s.runs.map((r) => {
                  const st = STATUS[r.status];
                  return (
                    <TableRow key={r.id}>
                      <TableCell className="pl-4 whitespace-nowrap">{when(r.startedAt)}</TableCell>
                      <TableCell className="text-sm">{r.trigger === 'AUTOMATIQUE' ? 'Automatique' : `Manuelle${r.triggeredBy ? ` · ${r.triggeredBy}` : ''}`}</TableCell>
                      <TableCell>
                        <span className={cn('flex items-center gap-1 text-sm', st.cls)}><st.icon className={cn('size-4', r.status === 'EN_COURS' && 'animate-spin')} /> {st.label}</span>
                        {r.message && <div className={cn('max-w-80 text-xs', r.status === 'ECHEC' ? 'text-destructive' : 'text-muted-foreground')}>{r.message}</div>}
                      </TableCell>
                      <TableCell className="font-mono text-xs">
                        {r.fileName ?? '—'}
                        {r.uploadsFile && <div className="text-muted-foreground">+ pièces justificatives</div>}
                      </TableCell>
                      <TableCell className="pr-4 text-right tabular-nums">{r.sizeBytes === null ? '—' : formatBytes(r.sizeBytes)}</TableCell>
                    </TableRow>
                  );
                })}
                {!s.runs.length && <TableRow><TableCell colSpan={5} className="py-12 text-center text-muted-foreground">Aucune sauvegarde pour l'instant.</TableCell></TableRow>}
              </TableBody>
            </Table>
          </div>
        </Card>
      </div>
    </>
  );
}
