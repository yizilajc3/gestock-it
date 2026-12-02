import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { LockKeyhole, LogIn, RefreshCw, ShieldAlert, ShieldCheck } from 'lucide-react';
import { toast } from 'sonner';
import { DataPagination } from '@/components/data/DataPagination';
import { ExportMenu } from '@/components/data/ExportMenu';
import { SearchInput } from '@/components/data/SearchInput';
import { PageHeader } from '@/components/PageHeader';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { useDebounce } from '@/hooks/useDebounce';
import { api, getErrorMessage } from '@/lib/api';
import { cn } from '@/lib/utils';
import { ROLE_LABELS, type Paginated, type RoleCode } from '@/types/auth';

export type AuditView = 'operations' | 'connexions' | 'modifications';

interface AuditLog {
  id: string; createdAt: string; userId: string | null; userName: string | null; userEmail: string | null; userRole: RoleCode | null;
  action: string; category: string; description: string; entityType: string | null; entityId: string | null;
  articleId: string | null; quantityBefore: number | null; quantityAfter: number | null; movementRef: string | null; reason: string | null;
  oldData: Record<string, unknown> | null; newData: Record<string, unknown> | null; ipAddress: string | null; userAgent: string | null;
  article: { id: string; code: string; designation: string } | null;
}
interface Actor { id: string; name: string; email: string | null; role: string | null }

export const ACTION_LABELS: Record<string, string> = {
  CONNEXION: 'Connexion', DECONNEXION: 'Déconnexion', ECHEC_CONNEXION: 'Échec de connexion', CHANGEMENT_MOT_DE_PASSE: 'Mot de passe',
  CREATION: 'Création', MODIFICATION: 'Modification', ACTIVATION: 'Activation', DESACTIVATION: 'Désactivation', SUPPRESSION: 'Suppression',
  ENTREE_STOCK: 'Entrée de stock', SORTIE_STOCK: 'Sortie de stock', REGULARISATION: 'Régularisation', ANNULATION: 'Annulation',
  MODIFICATION_PARAMETRES: 'Paramètres', EXPORT: 'Export', ENVOI_EMAIL: 'Envoi email', CONSULTATION: 'Consultation',
};
const CATEGORY_LABELS: Record<string, string> = {
  AUTHENTIFICATION: 'Authentification', UTILISATEUR: 'Utilisateurs', ORGANISATION: 'Organisation', REFERENTIEL: 'Référentiels',
  ARTICLE: 'Articles', MOUVEMENT: 'Mouvements', ALERTE: 'Alertes', PARAMETRE: 'Paramètres', RAPPORT: 'Rapports', SYSTEME: 'Système', AFFECTATION: 'Affectations', LICENCE: 'Licences',
};
const VIEW_ACTIONS: Record<AuditView, string[]> = {
  operations: Object.keys(ACTION_LABELS),
  connexions: ['CONNEXION', 'DECONNEXION', 'ECHEC_CONNEXION', 'CHANGEMENT_MOT_DE_PASSE'],
  modifications: ['CREATION', 'MODIFICATION', 'ACTIVATION', 'DESACTIVATION', 'SUPPRESSION', 'MODIFICATION_PARAMETRES', 'ANNULATION'],
};
const VIEW_META: Record<AuditView, { title: string; description: string }> = {
  operations: { title: 'Journal des opérations', description: 'Toutes les opérations tracées : connexions, mouvements, modifications, paramètres.' },
  connexions: { title: 'Historique des connexions', description: 'Connexions, déconnexions (y compris automatiques), échecs et changements de mot de passe.' },
  modifications: { title: 'Historique des modifications', description: 'Créations, modifications, activations, suppressions et annulations, avec les données avant / après.' },
};

const ACTION_TONE = (a: string) =>
  ['ECHEC_CONNEXION', 'SUPPRESSION', 'DESACTIVATION', 'ANNULATION', 'SORTIE_STOCK'].includes(a) ? 'bg-destructive/10 text-destructive'
    : ['ENTREE_STOCK', 'CONNEXION', 'CREATION', 'ACTIVATION'].includes(a) ? 'bg-success/15 text-success'
    : ['MODIFICATION', 'MODIFICATION_PARAMETRES', 'REGULARISATION', 'CHANGEMENT_MOT_DE_PASSE'].includes(a) ? 'bg-warning/20 text-warning-foreground dark:text-warning'
    : 'bg-secondary text-secondary-foreground';

const ALL = 'TOUS';
const fmt = (d: string) => new Date(d).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'medium' });
const show = (v: unknown) => (v === null || v === undefined || v === '' ? '—' : typeof v === 'object' ? JSON.stringify(v) : String(v));

/** Comparaison champ par champ des données avant / après. */
function DiffTable({ oldData, newData }: { oldData: Record<string, unknown> | null; newData: Record<string, unknown> | null }) {
  const keys = [...new Set([...Object.keys(oldData ?? {}), ...Object.keys(newData ?? {})])];
  if (!keys.length) return null;
  return (
    <div className="overflow-x-auto rounded-md border">
      <Table>
        <TableHeader><TableRow className="bg-muted/40 hover:bg-muted/40"><TableHead>Champ</TableHead>{oldData && <TableHead>Avant</TableHead>}{newData && <TableHead>Après</TableHead>}</TableRow></TableHeader>
        <TableBody>
          {keys.map((k) => {
            const changed = oldData && newData && JSON.stringify(oldData[k]) !== JSON.stringify(newData[k]);
            return (
              <TableRow key={k} className={cn(changed && 'bg-warning/10')}>
                <TableCell className="font-mono text-xs">{k}</TableCell>
                {oldData && <TableCell className={cn('text-sm break-all', changed && 'text-destructive line-through decoration-1')}>{show(oldData[k])}</TableCell>}
                {newData && <TableCell className={cn('text-sm break-all', changed && 'font-medium text-success')}>{show(newData[k])}</TableCell>}
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
    </div>
  );
}

/** Écran de consultation du journal d'audit (immuable). */
export function AuditPage({ view }: { view: AuditView }) {
  const meta = VIEW_META[view];
  const [result, setResult] = useState<Paginated<AuditLog> | null>(null);
  const [actors, setActors] = useState<Actor[]>([]);
  const [stats, setStats] = useState<{ logins24: number; failures24: number; logins7: number; failures7: number; total: number } | null>(null);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [action, setAction] = useState(ALL);
  const [category, setCategory] = useState(ALL);
  const [userId, setUserId] = useState(ALL);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(50);
  const [detail, setDetail] = useState<AuditLog | null>(null);
  const debounced = useDebounce(search);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const { data } = await api.get<Paginated<AuditLog>>('/audit', {
        params: {
          view, page, pageSize, search: debounced || undefined,
          action: action === ALL ? undefined : action, category: category === ALL ? undefined : category,
          userId: userId === ALL ? undefined : userId, from: from || undefined, to: to || undefined,
        },
      });
      setResult(data);
    } catch (e) {
      toast.error(getErrorMessage(e));
    } finally {
      setLoading(false);
    }
  }, [view, page, pageSize, debounced, action, category, userId, from, to]);

  useEffect(() => {
    void load();
  }, [load]);
  useEffect(() => setPage(1), [debounced, action, category, userId, from, to, pageSize]);
  useEffect(() => {
    api.get<{ data: Actor[] }>('/audit/actors').then((r) => setActors(r.data.data)).catch(() => undefined);
    if (view === 'connexions') api.get<{ data: NonNullable<typeof stats> }>('/audit/stats').then((r) => setStats(r.data.data)).catch(() => undefined);
  }, [view]);

  return (
    <>
      <PageHeader
        title={meta.title}
        description={meta.description}
        actions={
          <>
            <Button variant="outline" onClick={() => void load()} disabled={loading}><RefreshCw className={cn(loading && 'animate-spin')} /> Actualiser</Button>
            <ExportMenu
              path="/reports/audit"
              fileName={`audit-${view}`}
              params={{ view, search: debounced, action: action === ALL ? undefined : action, category: category === ALL ? undefined : category, userId: userId === ALL ? undefined : userId, from, to }}
            />
          </>
        }
      />

      <div className="mb-4 flex items-center gap-2 rounded-md border border-primary/30 bg-primary/5 px-3 py-2 text-sm text-primary">
        <LockKeyhole className="size-4 shrink-0" />
        Journal en lecture seule : aucune entrée ne peut être modifiée ni supprimée, y compris par un administrateur (protection en base de données).
      </div>

      {view === 'connexions' && stats && (
        <div className="mb-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {[
            { label: 'Connexions (24 h)', value: stats.logins24, Icon: LogIn, tone: 'bg-success/15 text-success' },
            { label: 'Échecs de connexion (24 h)', value: stats.failures24, Icon: ShieldAlert, tone: stats.failures24 ? 'bg-destructive/10 text-destructive' : 'bg-muted text-muted-foreground' },
            { label: 'Connexions (7 jours)', value: stats.logins7, Icon: LogIn, tone: 'bg-primary/10 text-primary' },
            { label: 'Échecs (7 jours)', value: stats.failures7, Icon: ShieldCheck, tone: stats.failures7 ? 'bg-warning/20 text-warning-foreground dark:text-warning' : 'bg-muted text-muted-foreground' },
          ].map((s) => (
            <Card key={s.label} className="flex-row items-center gap-3 p-4">
              <div className={cn('flex size-10 items-center justify-center rounded-lg', s.tone)}><s.Icon className="size-5" /></div>
              <div><div className="text-xs text-muted-foreground">{s.label}</div><div className="text-2xl font-semibold tabular-nums">{s.value}</div></div>
            </Card>
          ))}
        </div>
      )}

      <Card className="gap-0 overflow-hidden py-0">
        <div className="space-y-2 border-b p-3">
          <div className="flex flex-wrap gap-2">
            <SearchInput value={search} onChange={setSearch} placeholder="Description, utilisateur, email, motif, n° de bon..." />
            <Select value={action} onValueChange={setAction}>
              <SelectTrigger className="w-48" aria-label="Action"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL}>Toutes les actions</SelectItem>
                {VIEW_ACTIONS[view].map((a) => <SelectItem key={a} value={a}>{ACTION_LABELS[a]}</SelectItem>)}
              </SelectContent>
            </Select>
            {view === 'operations' && (
              <Select value={category} onValueChange={setCategory}>
                <SelectTrigger className="w-44" aria-label="Type d'opération"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value={ALL}>Tous les types</SelectItem>
                  {Object.entries(CATEGORY_LABELS).map(([k, l]) => <SelectItem key={k} value={k}>{l}</SelectItem>)}
                </SelectContent>
              </Select>
            )}
            <Select value={userId} onValueChange={setUserId}>
              <SelectTrigger className="w-52" aria-label="Utilisateur"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL}>Tous les utilisateurs</SelectItem>
                {actors.map((a) => <SelectItem key={a.id} value={a.id}>{a.name}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <div className="flex flex-wrap items-center gap-1.5 text-sm">
            <span className="text-muted-foreground">Du</span>
            <Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="w-40" aria-label="Date de début" />
            <span className="text-muted-foreground">au</span>
            <Input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="w-40" aria-label="Date de fin" />
          </div>
        </div>

        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow className="bg-muted/40 hover:bg-muted/40">
                <TableHead className="pl-4">Date et heure</TableHead>
                <TableHead>Utilisateur</TableHead>
                <TableHead>Action</TableHead>
                <TableHead>Description</TableHead>
                {view !== 'connexions' && <TableHead className="text-right">Quantité avant → après</TableHead>}
                <TableHead className="pr-4">Adresse IP</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {loading && !result
                ? Array.from({ length: 10 }, (_, i) => <TableRow key={i}><TableCell colSpan={6} className="pl-4"><Skeleton className="h-6" /></TableCell></TableRow>)
                : result?.data.map((l) => (
                    <TableRow key={l.id} className="cursor-pointer" onClick={() => setDetail(l)}>
                      <TableCell className="pl-4 text-sm whitespace-nowrap tabular-nums">{fmt(l.createdAt)}</TableCell>
                      <TableCell>
                        <div className="text-sm font-medium">{l.userName ?? <span className="text-muted-foreground">{l.userEmail ?? 'Système'}</span>}</div>
                        <div className="text-xs text-muted-foreground">{l.userRole ? ROLE_LABELS[l.userRole] : l.userName ? '' : 'Tâche automatique / inconnu'}</div>
                      </TableCell>
                      <TableCell>
                        <Badge className={ACTION_TONE(l.action)}>{ACTION_LABELS[l.action] ?? l.action}</Badge>
                        <div className="mt-0.5 text-[11px] text-muted-foreground">{CATEGORY_LABELS[l.category]}</div>
                      </TableCell>
                      <TableCell className="max-w-md">
                        <div className="truncate text-sm" title={l.description}>{l.description}</div>
                        {(l.movementRef || l.reason) && <div className="truncate text-xs text-muted-foreground">{[l.movementRef, l.reason].filter(Boolean).join(' · ')}</div>}
                      </TableCell>
                      {view !== 'connexions' && (
                        <TableCell className="text-right text-sm whitespace-nowrap tabular-nums">
                          {l.quantityBefore !== null || l.quantityAfter !== null ? `${l.quantityBefore ?? '—'} → ${l.quantityAfter ?? '—'}` : '—'}
                        </TableCell>
                      )}
                      <TableCell className="pr-4 font-mono text-xs text-muted-foreground">{l.ipAddress ?? '—'}</TableCell>
                    </TableRow>
                  ))}
              {result && result.data.length === 0 && (
                <TableRow><TableCell colSpan={6} className="py-10 text-center text-muted-foreground">Aucune entrée ne correspond aux critères</TableCell></TableRow>
              )}
            </TableBody>
          </Table>
        </div>
        {result && <DataPagination meta={result.meta} onPageChange={setPage} onPageSizeChange={setPageSize} />}
      </Card>

      <Dialog open={!!detail} onOpenChange={(o) => !o && setDetail(null)}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-2xl">
          {detail && (
            <>
              <DialogHeader>
                <DialogTitle className="flex items-center gap-2"><Badge className={ACTION_TONE(detail.action)}>{ACTION_LABELS[detail.action] ?? detail.action}</Badge> {CATEGORY_LABELS[detail.category]}</DialogTitle>
                <DialogDescription>{detail.description}</DialogDescription>
              </DialogHeader>
              <dl className="grid gap-3 text-sm sm:grid-cols-2">
                {[
                  ['Date et heure', fmt(detail.createdAt)],
                  ['Utilisateur', [detail.userName, detail.userEmail].filter(Boolean).join(' · ') || 'Système'],
                  ['Rôle', detail.userRole ? ROLE_LABELS[detail.userRole] : '—'],
                  ['Identifiant utilisateur', detail.userId ?? '—'],
                  ['Adresse IP', detail.ipAddress ?? '—'],
                  ['Référence du mouvement', detail.movementRef ?? '—'],
                  ['Quantité avant → après', detail.quantityBefore !== null || detail.quantityAfter !== null ? `${detail.quantityBefore ?? '—'} → ${detail.quantityAfter ?? '—'}` : '—'],
                  ['Motif', detail.reason ?? '—'],
                  ['Objet', detail.entityType ? `${detail.entityType} ${detail.entityId ?? ''}` : '—'],
                ].map(([k, v]) => (
                  <div key={k}><dt className="text-xs text-muted-foreground">{k}</dt><dd className="break-all">{v}</dd></div>
                ))}
                <div>
                  <dt className="text-xs text-muted-foreground">Article</dt>
                  <dd>{detail.article ? <Link to={`/articles/${detail.article.id}`} className="text-primary hover:underline">{detail.article.code} - {detail.article.designation}</Link> : '—'}</dd>
                </div>
                <div className="sm:col-span-2"><dt className="text-xs text-muted-foreground">Navigateur</dt><dd className="text-xs break-all text-muted-foreground">{detail.userAgent ?? '—'}</dd></div>
              </dl>
              {(detail.oldData || detail.newData) && (
                <div className="space-y-2">
                  <h3 className="text-sm font-semibold">Données {detail.oldData && detail.newData ? 'avant / après' : detail.oldData ? 'supprimées' : 'enregistrées'}</h3>
                  <DiffTable oldData={detail.oldData} newData={detail.newData} />
                </div>
              )}
            </>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
