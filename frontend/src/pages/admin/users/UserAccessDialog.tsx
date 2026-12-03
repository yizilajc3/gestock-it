import { useEffect, useMemo, useState } from 'react';
import { Eye, Info, Loader2, RotateCcw, ShieldCheck } from 'lucide-react';
import { toast } from 'sonner';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Skeleton } from '@/components/ui/skeleton';
import { api, getErrorMessage } from '@/lib/api';
import { BUDGET_INFO, BUDGET_TONE, BUDGETS, type Budget } from '@/lib/budget';
import { cn } from '@/lib/utils';
import type { ManagedUser } from '@/types/auth';

interface Access {
  user: { id: string; email: string; firstName: string; lastName: string; role: { code: string; name: string } };
  superAdmin: boolean;
  rolePermissions: string[];
  effective: string[];
  added: string[];
  removed: string[];
  budgets: Budget[];
  catalog: { code: string; module: string; description: string; reserved: boolean }[];
}

/** Pilotage en lecture seule, sans la gestion courante : une dizaine d'entrées de menu. */
const DIRECTOR_PROFILE = ['dashboard.view', 'alerts.view', 'notifications.view', 'stock.view', 'statistics.view', 'reports.view', 'reports.export', 'licenses.view'];

interface Props {
  user: ManagedUser | null;
  onClose: () => void;
  onSaved: () => void;
}

/**
 * Accès d'un utilisateur, attribués par le Super Administrateur : budgets accessibles et
 * droits cochés un par un à partir de ceux de son rôle. Les droits d'administration
 * restent ceux du rôle.
 */
export function UserAccessDialog({ user, onClose, onSaved }: Props) {
  const [data, setData] = useState<Access | null>(null);
  const [checked, setChecked] = useState<Set<string>>(new Set());
  const [budgets, setBudgets] = useState<Set<Budget>>(new Set());
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!user) return;
    setData(null);
    api.get<{ data: Access }>(`/users/${user.id}/access`)
      .then(({ data: r }) => {
        setData(r.data);
        setChecked(new Set(r.data.effective));
        setBudgets(new Set(r.data.budgets));
      })
      .catch((e) => { toast.error(getErrorMessage(e)); onClose(); });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user]);

  const role = useMemo(() => new Set(data?.rolePermissions ?? []), [data]);
  const modules = useMemo(() => {
    const groups = new Map<string, Access['catalog']>();
    data?.catalog.forEach((p) => groups.set(p.module, [...(groups.get(p.module) ?? []), p]));
    // Les droits d'administration, non modifiables, en dernier
    return [...groups.entries()].sort(([, a], [, b]) => Number(a.every((p) => p.reserved)) - Number(b.every((p) => p.reserved)));
  }, [data]);
  const added = data ? data.catalog.filter((p) => !p.reserved && checked.has(p.code) && !role.has(p.code)).length : 0;
  const removed = data ? data.catalog.filter((p) => !p.reserved && !checked.has(p.code) && role.has(p.code)).length : 0;
  const readOnly = !!data?.superAdmin;

  /**
   * Cohérence dans un module : sans le droit de consulter, les droits de gestion sont retirés ;
   * un droit de gestion coché ajoute la consultation du module.
   */
  function toggle(code: string) {
    const perm = data?.catalog.find((p) => p.code === code);
    const siblings = (data?.catalog ?? []).filter((p) => p.module === perm?.module && !p.reserved);
    const views = siblings.filter((p) => p.code.endsWith('.view'));
    setChecked((s) => {
      const n = new Set(s);
      if (n.has(code)) {
        n.delete(code);
        if (code.endsWith('.view') && views.length === 1) siblings.forEach((p) => n.delete(p.code));
      } else {
        n.add(code);
        if (!code.endsWith('.view') && views.length === 1) n.add(views[0].code);
      }
      return n;
    });
  }
  const toggleBudget = (b: Budget) => setBudgets((s) => { const n = new Set(s); if (n.has(b)) n.delete(b); else n.add(b); return n; });

  async function save() {
    if (!data || !budgets.size) return;
    setSaving(true);
    try {
      await api.put(`/users/${data.user.id}/access`, { permissions: [...checked], budgets: [...budgets] });
      toast.success(`Accès de ${data.user.firstName} ${data.user.lastName} enregistrés`);
      onSaved();
      onClose();
    } catch (e) {
      toast.error(getErrorMessage(e));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={!!user} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>Accès de {user ? `${user.lastName} ${user.firstName}` : ''}</DialogTitle>
          <DialogDescription>
            {data ? <>Rôle de base : <strong>{data.user.role.name}</strong>. Cochez ou décochez des droits pour cet utilisateur seul ; les autres utilisateurs du rôle ne changent pas.</> : 'Chargement…'}
          </DialogDescription>
        </DialogHeader>

        {!data ? <Skeleton className="h-80" /> : (
          <div className="space-y-5">
            {readOnly && (
              <Alert>
                <ShieldCheck />
                <AlertDescription>Un Super Administrateur a toujours tous les droits et accès aux deux budgets. Pour le limiter, changez d'abord son rôle.</AlertDescription>
              </Alert>
            )}

            <section>
              <h3 className="mb-2 text-sm font-semibold">Budgets accessibles</h3>
              <div className="grid gap-2 sm:grid-cols-2">
                {BUDGETS.map((b) => {
                  const on = budgets.has(b);
                  return (
                    <button
                      key={b} type="button" role="checkbox" aria-checked={on} disabled={readOnly} onClick={() => toggleBudget(b)}
                      className={cn('flex items-center gap-3 rounded-lg border p-3 text-left transition disabled:opacity-70', on ? 'border-primary bg-primary/5' : 'hover:bg-muted')}
                    >
                      <span className={cn('flex size-5 shrink-0 items-center justify-center rounded border text-[11px] font-bold', on ? 'border-primary bg-primary text-primary-foreground' : 'border-input')}>{on ? '✓' : ''}</span>
                      <span className={cn('rounded px-1.5 py-0.5 text-xs font-semibold', BUDGET_TONE[b].soft)}>{BUDGET_INFO[b].code}</span>
                      <span className="text-sm">{BUDGET_INFO[b].label}</span>
                    </button>
                  );
                })}
              </div>
              {!budgets.size && <p role="alert" className="mt-1.5 text-xs text-destructive">Choisissez au moins un budget</p>}
              {budgets.size === 1 && <p className="mt-1.5 text-xs text-muted-foreground">L'utilisateur entrera directement dans cet espace et ne pourra pas consulter l'autre, ni à l'écran ni par l'API.</p>}
            </section>

            <section>
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-semibold">Droits</h3>
                <span className="text-xs text-muted-foreground">
                  {added || removed ? `${added} droit(s) ajouté(s) au rôle, ${removed} retiré(s)` : 'Exactement les droits du rôle'}
                </span>
              </div>
              <div className="divide-y rounded-lg border">
                {modules.map(([module, perms]) => (
                  <div key={module} className="p-3">
                    <div className="mb-1.5 text-xs font-semibold tracking-wide text-muted-foreground uppercase">{module}</div>
                    <ul className="space-y-1">
                      {perms.map((p) => {
                        const on = checked.has(p.code);
                        const fromRole = role.has(p.code);
                        const disabled = readOnly || p.reserved;
                        return (
                          <li key={p.code}>
                            <label className={cn('flex items-start gap-2.5 rounded-md px-1.5 py-1 text-sm', !disabled && 'cursor-pointer hover:bg-muted/60', disabled && 'opacity-70')}>
                              <input type="checkbox" className="mt-0.5 size-4 accent-[var(--primary)]" checked={on} disabled={disabled} onChange={() => toggle(p.code)} />
                              <span className="min-w-0 flex-1">
                                {p.description}
                                <span className="ml-1.5 font-mono text-[11px] text-muted-foreground">{p.code}</span>
                                {p.reserved && <span className="ml-1.5 text-[11px] text-muted-foreground">· réservé au Super Administrateur</span>}
                              </span>
                              {!p.reserved && on && !fromRole && <span className="shrink-0 rounded bg-success/12 px-1.5 text-[11px] font-medium text-success">ajouté</span>}
                              {!p.reserved && !on && fromRole && <span className="shrink-0 rounded bg-destructive/12 px-1.5 text-[11px] font-medium text-destructive">retiré</span>}
                            </label>
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                ))}
              </div>
              <p className="mt-2 flex items-start gap-1.5 text-xs text-muted-foreground">
                <Info className="mt-0.5 size-3.5 shrink-0" />
                Les droits s'appliquent dès la prochaine action de l'utilisateur, sans reconnexion. Chaque changement est inscrit au journal d'audit.
              </p>
            </section>
          </div>
        )}

        <DialogFooter className="sm:justify-between">
          <div className="flex flex-wrap gap-1">
            <Button
              variant="ghost" disabled={!data || readOnly}
              onClick={() => { if (data) { setChecked(new Set(data.rolePermissions)); setBudgets(new Set(BUDGETS)); } }}
            >
              <RotateCcw /> Rétablir les droits du rôle
            </Button>
            <Button
              variant="ghost" disabled={!data || readOnly}
              title="Tableau de bord, alertes, situations, affectations, consommations, rapports, licences et équipements, en lecture seule"
              onClick={() => data && setChecked(new Set(DIRECTOR_PROFILE.filter((c) => data.catalog.some((p) => p.code === c))))}
            >
              <Eye /> Profil Direction (consultation)
            </Button>
          </div>
          <div className="flex gap-2">
            <Button variant="outline" onClick={onClose}>Annuler</Button>
            <Button onClick={() => void save()} disabled={!data || readOnly || saving || !budgets.size}>{saving && <Loader2 className="animate-spin" />} Enregistrer</Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
