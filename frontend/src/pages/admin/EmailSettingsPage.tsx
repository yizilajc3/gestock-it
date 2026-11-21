import { useEffect, useState } from 'react';
import { Info, KeyRound, Loader2, Save, Send } from 'lucide-react';
import { toast } from 'sonner';
import { FormField } from '@/components/form/FormField';
import { PasswordInput } from '@/components/form/PasswordInput';
import { PageHeader } from '@/components/PageHeader';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { useAuth } from '@/contexts/AuthContext';
import { api, getErrorMessage } from '@/lib/api';

interface EmailSettings {
  enabled: boolean; host: string | null; port: number; secure: boolean; username: string | null; hasPassword: boolean;
  fromName: string; fromEmail: string | null; recipients: string[]; transport: 'smtp' | 'json'; updatedAt: string;
}

/** Configuration SMTP et destinataires des alertes et rapports (Super Administrateur). */
/** Ports de réception (IMAP/POP), souvent saisis par erreur à la place d'un port SMTP. */
const RECEIVE_PORTS = [993, 143, 995, 110];

export function EmailSettingsPage() {
  const { user } = useAuth();
  const [s, setS] = useState<EmailSettings | null>(null);
  const [password, setPassword] = useState('');
  const [recipients, setRecipients] = useState('');
  const [testTo, setTestTo] = useState(user?.email ?? '');
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);

  useEffect(() => {
    api.get<{ data: EmailSettings }>('/settings/email').then((r) => {
      setS(r.data.data);
      setRecipients(r.data.data.recipients.join(', '));
    }).catch((e) => toast.error(getErrorMessage(e)));
  }, []);

  async function save(clearPassword = false) {
    if (!s) return;
    setSaving(true);
    try {
      const { data } = await api.put<{ data: EmailSettings }>('/settings/email', {
        enabled: s.enabled, host: s.host, port: s.port, secure: s.secure, username: s.username,
        password: password || undefined, clearPassword: clearPassword || undefined,
        fromName: s.fromName, fromEmail: s.fromEmail ?? '',
        recipients: recipients.split(/[,;\s]+/).map((e) => e.trim()).filter(Boolean),
      });
      setS(data.data);
      setPassword('');
      toast.success('Configuration email enregistrée');
    } catch (e) {
      toast.error(getErrorMessage(e));
    } finally {
      setSaving(false);
    }
  }

  async function test() {
    setTesting(true);
    try {
      const { data } = await api.post<{ message: string }>('/settings/email/test', { to: testTo });
      toast.success(data.message);
    } catch (e) {
      toast.error(getErrorMessage(e));
    } finally {
      setTesting(false);
    }
  }

  if (!s) return <Skeleton className="h-96" />;
  const set = (patch: Partial<EmailSettings>) => setS({ ...s, ...patch });

  return (
    <>
      <PageHeader title="Configuration email" description="Serveur d'envoi (SMTP) et destinataires des alertes et des rapports périodiques." />
      {s.transport === 'json' && (
        <Alert className="mb-4"><Info /><AlertDescription>Mode démonstration (MAIL_TRANSPORT=json) : les emails sont préparés mais aucun n'est réellement envoyé.</AlertDescription></Alert>
      )}
      <div className="grid gap-4 xl:grid-cols-[1fr_380px]">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">Serveur SMTP {s.enabled ? <Badge className="bg-success/15 text-success">Envoi activé</Badge> : <Badge variant="secondary">Envoi désactivé</Badge>}</CardTitle>
            <CardDescription>Le mot de passe est chiffré en base et n'est jamais réaffiché.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={s.enabled} onChange={(e) => set({ enabled: e.target.checked })} className="size-4 accent-[var(--primary)]" />
              Activer l'envoi des emails (alertes, rapports)
            </label>
            <div className="grid gap-4 sm:grid-cols-[1fr_120px]">
              <FormField id="host" label="Serveur SMTP"><Input id="host" value={s.host ?? ''} onChange={(e) => set({ host: e.target.value })} placeholder="smtp.organisation.cd" /></FormField>
              <FormField id="port" label="Port"><Input id="port" type="number" value={s.port} onChange={(e) => set({ port: Number(e.target.value) })} aria-describedby="port-hint" /></FormField>
            </div>
            <p id="port-hint" className={RECEIVE_PORTS.includes(s.port) ? 'text-sm text-destructive' : 'text-xs text-muted-foreground'}>
              {RECEIVE_PORTS.includes(s.port)
                ? `Le port ${s.port} sert à la réception des emails (IMAP/POP), pas à l'envoi : utilisez 465 (SSL/TLS) ou 587 (STARTTLS).`
                : "Ports d'envoi SMTP : 465 (SSL/TLS coché) ou 587 (décoché, STARTTLS). Les ports 993, 143, 995 et 110 servent à la réception."}
            </p>
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={s.secure} onChange={(e) => set({ secure: e.target.checked, port: e.target.checked && s.port === 587 ? 465 : !e.target.checked && s.port === 465 ? 587 : s.port })} className="size-4 accent-[var(--primary)]" />
              Connexion chiffrée SSL/TLS directe (port 465) - sinon STARTTLS
            </label>
            <div className="grid gap-4 sm:grid-cols-2">
              <FormField id="username" label="Identifiant" hint="Généralement l'adresse email complète du compte d'envoi"><Input id="username" autoComplete="off" value={s.username ?? ''} onChange={(e) => set({ username: e.target.value })} /></FormField>
              <FormField id="password" label="Mot de passe" hint={s.hasPassword ? 'Un mot de passe est enregistré ; laissez vide pour le conserver' : 'Aucun mot de passe enregistré'}>
                <PasswordInput id="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder={s.hasPassword ? '••••••••' : ''} />
              </FormField>
              <FormField id="fromName" label="Nom de l'expéditeur"><Input id="fromName" value={s.fromName} onChange={(e) => set({ fromName: e.target.value })} /></FormField>
              <FormField id="fromEmail" label="Adresse de l'expéditeur"><Input id="fromEmail" type="email" value={s.fromEmail ?? ''} onChange={(e) => set({ fromEmail: e.target.value })} placeholder="stock@organisation.cd" /></FormField>
            </div>
            <FormField id="recipients" label="Destinataires des alertes et rapports" hint="Adresses séparées par des virgules">
              <textarea id="recipients" rows={2} value={recipients} onChange={(e) => setRecipients(e.target.value)}
                className="w-full rounded-lg border border-input bg-transparent px-2.5 py-2 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 dark:bg-input/30" />
            </FormField>
            <div className="flex flex-wrap gap-2">
              <Button onClick={() => void save()} disabled={saving}>{saving ? <Loader2 className="animate-spin" /> : <Save />} Enregistrer</Button>
              {s.hasPassword && <Button variant="outline" onClick={() => void save(true)} disabled={saving}><KeyRound /> Supprimer le mot de passe</Button>}
            </div>
          </CardContent>
        </Card>
        <Card className="h-fit">
          <CardHeader><CardTitle>Tester l'envoi</CardTitle><CardDescription>Enregistrez d'abord la configuration.</CardDescription></CardHeader>
          <CardContent className="space-y-3">
            <FormField id="testTo" label="Destinataire du test"><Input id="testTo" type="email" value={testTo} onChange={(e) => setTestTo(e.target.value)} /></FormField>
            <Button variant="outline" className="w-full" onClick={() => void test()} disabled={testing || !testTo}>{testing ? <Loader2 className="animate-spin" /> : <Send />} Envoyer un email de test</Button>
          </CardContent>
        </Card>
      </div>
    </>
  );
}
