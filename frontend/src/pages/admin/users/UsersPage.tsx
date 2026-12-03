import { useCallback, useEffect, useState } from 'react';
import { KeyRound, MoreHorizontal, Pencil, Plus, Power, PowerOff, RefreshCw, Search, ShieldCheck } from 'lucide-react';
import { toast } from 'sonner';
import { Can } from '@/components/auth/RouteGuards';
import { DataPagination } from '@/components/data/DataPagination';
import { PageHeader } from '@/components/PageHeader';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { useAuth } from '@/contexts/AuthContext';
import { useDebounce } from '@/hooks/useDebounce';
import { api, getErrorMessage } from '@/lib/api';
import { cn } from '@/lib/utils';
import { ROLE_LABELS, type ManagedUser, type Paginated, type RoleCode } from '@/types/auth';
import { TemporaryPasswordDialog } from './TemporaryPasswordDialog';
import { UserAccessDialog } from './UserAccessDialog';
import { UserFormDialog } from './UserFormDialog';

const ROLE_STYLES: Record<RoleCode, string> = {
  SUPER_ADMIN: 'bg-primary/10 text-primary',
  ADMIN: 'bg-secondary text-secondary-foreground',
  GESMAT: 'bg-success/15 text-success',
};

const ALL = 'TOUS';

function formatDate(value: string | null) {
  return value ? new Date(value).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' }) : 'Jamais';
}

type Confirm =
  | { kind: 'status'; user: ManagedUser }
  | { kind: 'reset'; user: ManagedUser }
  | null;

export function UsersPage() {
  const { user: me, can } = useAuth();
  const [accessOf, setAccessOf] = useState<ManagedUser | null>(null);
  const [result, setResult] = useState<Paginated<ManagedUser> | null>(null);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [role, setRole] = useState<string>(ALL);
  const [status, setStatus] = useState<string>(ALL);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const debouncedSearch = useDebounce(search);

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<ManagedUser | null>(null);
  const [tempPassword, setTempPassword] = useState<{ email: string; password: string } | null>(null);
  const [confirm, setConfirm] = useState<Confirm>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const { data } = await api.get<Paginated<ManagedUser>>('/users', {
        params: {
          page, pageSize,
          search: debouncedSearch || undefined,
          role: role === ALL ? undefined : role,
          status: status === ALL ? undefined : status,
        },
      });
      setResult(data);
    } catch (e) {
      toast.error(getErrorMessage(e));
    } finally {
      setLoading(false);
    }
  }, [page, pageSize, debouncedSearch, role, status]);

  useEffect(() => {
    void load();
  }, [load]);

  // Retour à la page 1 quand les filtres changent
  useEffect(() => setPage(1), [debouncedSearch, role, status, pageSize]);

  async function runConfirm() {
    if (!confirm) return;
    setBusy(true);
    try {
      if (confirm.kind === 'status') {
        const next = confirm.user.status === 'ACTIF' ? 'INACTIF' : 'ACTIF';
        await api.patch(`/users/${confirm.user.id}/status`, { status: next });
        toast.success(next === 'ACTIF' ? 'Utilisateur réactivé' : 'Utilisateur désactivé et déconnecté');
      } else {
        const { data } = await api.post<{ temporaryPassword: string }>(`/users/${confirm.user.id}/reset-password`);
        setTempPassword({ email: confirm.user.email, password: data.temporaryPassword });
      }
      setConfirm(null);
      void load();
    } catch (e) {
      toast.error(getErrorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  const locked = (u: ManagedUser) => !!u.lockedUntil && new Date(u.lockedUntil) > new Date();

  return (
    <>
      <PageHeader
        title="Utilisateurs"
        description="Comptes d'accès à GESTOCK IT : rôle de chacun, droits ajoutés ou retirés pour lui seul, et budgets accessibles."
        actions={
          <>
            <Button variant="outline" onClick={() => void load()} disabled={loading}>
              <RefreshCw className={cn(loading && 'animate-spin')} /> Actualiser
            </Button>
            <Can permission="users.manage">
              <Button onClick={() => { setEditing(null); setFormOpen(true); }}>
                <Plus /> Nouvel utilisateur
              </Button>
            </Can>
          </>
        }
      />

      <Card className="gap-0 overflow-hidden py-0">
        <div className="flex flex-wrap gap-2 border-b p-3">
          <div className="relative min-w-56 flex-1">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Rechercher par nom ou email..." className="pl-8" aria-label="Rechercher" />
          </div>
          <Select value={role} onValueChange={setRole}>
            <SelectTrigger className="w-52" aria-label="Filtrer par rôle"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>Tous les rôles</SelectItem>
              {(Object.keys(ROLE_LABELS) as RoleCode[]).map((c) => <SelectItem key={c} value={c}>{ROLE_LABELS[c]}</SelectItem>)}
            </SelectContent>
          </Select>
          <Select value={status} onValueChange={setStatus}>
            <SelectTrigger className="w-40" aria-label="Filtrer par statut"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>Tous les statuts</SelectItem>
              <SelectItem value="ACTIF">Actifs</SelectItem>
              <SelectItem value="INACTIF">Désactivés</SelectItem>
            </SelectContent>
          </Select>
        </div>

        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow className="bg-muted/40 hover:bg-muted/40">
                <TableHead className="pl-4">Utilisateur</TableHead>
                <TableHead>Rôle</TableHead>
                <TableHead>Accès</TableHead>
                <TableHead>Statut</TableHead>
                <TableHead>Dernière connexion</TableHead>
                <TableHead className="w-12 pr-4"><span className="sr-only">Actions</span></TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {loading && !result
                ? Array.from({ length: 5 }, (_, i) => (
                    <TableRow key={i}>
                      <TableCell className="pl-4" colSpan={6}><Skeleton className="h-8 w-full" /></TableCell>
                    </TableRow>
                  ))
                : result?.data.map((u) => (
                    <TableRow key={u.id} className={cn(u.status === 'INACTIF' && 'opacity-60')}>
                      <TableCell className="pl-4">
                        <div className="font-medium">
                          {u.lastName} {u.firstName}
                          {u.id === me?.id && <span className="ml-1.5 text-xs font-normal text-muted-foreground">(vous)</span>}
                        </div>
                        <div className="text-xs text-muted-foreground">{u.email}</div>
                      </TableCell>
                      <TableCell>
                        <Badge className={ROLE_STYLES[u.role.code]}>{ROLE_LABELS[u.role.code]}</Badge>
                      </TableCell>
                      <TableCell>
                        <div className="flex flex-wrap gap-1">
                          {u.role.code === 'SUPER_ADMIN' || (u.accessInvestment && u.accessOperating)
                            ? <span className="text-xs text-muted-foreground">BI et BE</span>
                            : <Badge variant="outline">{u.accessInvestment ? 'BI seul' : 'BE seul'}</Badge>}
                          {u.role.code !== 'SUPER_ADMIN' && u._count.permissionOverrides > 0 && (
                            <Badge className="bg-primary/10 text-primary">{u._count.permissionOverrides} droit(s) personnalisé(s)</Badge>
                          )}
                        </div>
                      </TableCell>
                      <TableCell>
                        <div className="flex flex-wrap gap-1">
                          {u.status === 'ACTIF'
                            ? <Badge className="bg-success/15 text-success">Actif</Badge>
                            : <Badge variant="secondary">Désactivé</Badge>}
                          {locked(u) && <Badge className="bg-warning/20 text-warning-foreground dark:text-warning">Verrouillé</Badge>}
                          {u.mustChangePassword && u.status === 'ACTIF' && <Badge variant="outline">Mot de passe provisoire</Badge>}
                        </div>
                      </TableCell>
                      <TableCell className="text-sm text-muted-foreground">{formatDate(u.lastLoginAt)}</TableCell>
                      <TableCell className="pr-4">
                        <Can permission="users.manage">
                          <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                              <Button variant="ghost" size="icon" aria-label={`Actions pour ${u.email}`}><MoreHorizontal /></Button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end">
                              <DropdownMenuItem onSelect={() => { setEditing(u); setFormOpen(true); }}>
                                <Pencil /> Modifier
                              </DropdownMenuItem>
                              {can('roles.manage') && u.role.code !== 'SUPER_ADMIN' && (
                                <DropdownMenuItem onSelect={() => setAccessOf(u)}>
                                  <ShieldCheck /> Accès et droits
                                </DropdownMenuItem>
                              )}
                              {u.id !== me?.id && (
                                <>
                                  <DropdownMenuItem onSelect={() => setConfirm({ kind: 'reset', user: u })}>
                                    <KeyRound /> Réinitialiser le mot de passe
                                  </DropdownMenuItem>
                                  <DropdownMenuSeparator />
                                  <DropdownMenuItem
                                    variant={u.status === 'ACTIF' ? 'destructive' : 'default'}
                                    onSelect={() => setConfirm({ kind: 'status', user: u })}
                                  >
                                    {u.status === 'ACTIF' ? <><PowerOff /> Désactiver</> : <><Power /> Réactiver</>}
                                  </DropdownMenuItem>
                                </>
                              )}
                            </DropdownMenuContent>
                          </DropdownMenu>
                        </Can>
                      </TableCell>
                    </TableRow>
                  ))}
              {result && result.data.length === 0 && (
                <TableRow>
                  <TableCell colSpan={6} className="py-10 text-center text-muted-foreground">Aucun utilisateur ne correspond aux critères</TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </div>
        {result && <DataPagination meta={result.meta} onPageChange={setPage} onPageSizeChange={setPageSize} />}
      </Card>

      <UserFormDialog
        open={formOpen}
        onOpenChange={setFormOpen}
        user={editing}
        isSelf={editing?.id === me?.id}
        onSaved={({ user, temporaryPassword }) => {
          if (temporaryPassword) setTempPassword({ email: user.email, password: temporaryPassword });
          void load();
        }}
      />
      <TemporaryPasswordDialog data={tempPassword} onClose={() => setTempPassword(null)} />
      <UserAccessDialog user={accessOf} onClose={() => setAccessOf(null)} onSaved={() => void load()} />

      <AlertDialog open={!!confirm} onOpenChange={(o) => !o && !busy && setConfirm(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {confirm?.kind === 'reset'
                ? 'Réinitialiser le mot de passe ?'
                : confirm?.user.status === 'ACTIF' ? 'Désactiver ce compte ?' : 'Réactiver ce compte ?'}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {confirm?.kind === 'reset'
                ? `Un nouveau mot de passe provisoire sera généré pour ${confirm.user.email}. Toutes ses sessions seront fermées.`
                : confirm?.user.status === 'ACTIF'
                  ? `${confirm.user.email} ne pourra plus se connecter et sera déconnecté immédiatement. Son historique est conservé.`
                  : `${confirm?.user.email} pourra de nouveau se connecter.`}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={busy}>Annuler</AlertDialogCancel>
            <AlertDialogAction
              disabled={busy}
              onClick={(e) => { e.preventDefault(); void runConfirm(); }}
              className={cn(confirm?.kind === 'status' && confirm.user.status === 'ACTIF' && 'bg-destructive text-white hover:bg-destructive/90')}
            >
              Confirmer
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
