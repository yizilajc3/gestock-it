import { Fragment, useEffect, useMemo, useState } from 'react';
import { Check, Info, Minus, ShieldCheck, Users } from 'lucide-react';
import { toast } from 'sonner';
import { PageHeader } from '@/components/PageHeader';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { api, getErrorMessage } from '@/lib/api';
import type { RoleCode } from '@/types/auth';

interface RoleInfo {
  id: string;
  code: RoleCode;
  name: string;
  description: string | null;
  permissions: string[];
  activeUsers: number;
  inactiveUsers: number;
}
interface PermissionInfo { code: string; module: string; description: string }

const ROLE_ORDER: RoleCode[] = ['SUPER_ADMIN', 'ADMIN', 'GESMAT'];

/** Rôles et matrice des permissions appliquée par l'API (consultation). */
export function RolesPage() {
  const [data, setData] = useState<{ roles: RoleInfo[]; permissions: PermissionInfo[] } | null>(null);

  useEffect(() => {
    api.get<{ data: { roles: RoleInfo[]; permissions: PermissionInfo[] } }>('/roles')
      .then((r) => setData(r.data.data))
      .catch((e) => toast.error(getErrorMessage(e)));
  }, []);

  const roles = useMemo(() => ROLE_ORDER.map((c) => data?.roles.find((r) => r.code === c)).filter(Boolean) as RoleInfo[], [data]);
  const byModule = useMemo(() => {
    const groups = new Map<string, PermissionInfo[]>();
    data?.permissions.forEach((p) => groups.set(p.module, [...(groups.get(p.module) ?? []), p]));
    return [...groups.entries()];
  }, [data]);

  return (
    <>
      <PageHeader title="Rôles et permissions" description="Droits accordés par défaut à chaque rôle, contrôlés par l'API à chaque requête." />

      <div className="mb-4 grid gap-4 md:grid-cols-3">
        {!data
          ? Array.from({ length: 3 }, (_, i) => <Skeleton key={i} className="h-36" />)
          : roles.map((r) => (
              <Card key={r.id}>
                <CardHeader>
                  <CardTitle className="flex items-center gap-2"><ShieldCheck className="size-4 text-primary" /> {r.name}</CardTitle>
                  <CardDescription>{r.description}</CardDescription>
                </CardHeader>
                <CardContent className="flex gap-4 text-sm">
                  <span className="flex items-center gap-1.5"><Users className="size-4 text-muted-foreground" /> {r.activeUsers} actif(s)</span>
                  <span className="text-muted-foreground">{r.permissions.length} permission(s)</span>
                </CardContent>
              </Card>
            ))}
      </div>

      <Alert className="mb-4">
        <Info />
        <AlertDescription>
          Ces droits sont ceux de chaque rôle, par défaut. Pour un utilisateur précis, le Super Administrateur peut en ajouter
          ou en retirer et limiter ses budgets (BI, BE) : « Utilisateurs », menu d'un compte, « Accès et droits ». Les droits
          d'administration restent réservés au Super Administrateur.
        </AlertDescription>
      </Alert>

      <Card className="gap-0 overflow-hidden py-0">
        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow className="bg-muted/40 hover:bg-muted/40">
                <TableHead className="pl-4">Permission</TableHead>
                {roles.map((r) => <TableHead key={r.code} className="w-36 text-center">{r.name}</TableHead>)}
              </TableRow>
            </TableHeader>
            <TableBody>
              {byModule.map(([module, perms]) => (
                <Fragment key={module}>
                  <TableRow className="bg-muted/20 hover:bg-muted/20">
                    <TableCell colSpan={roles.length + 1} className="pl-4 text-xs font-semibold tracking-wide text-muted-foreground uppercase">{module}</TableCell>
                  </TableRow>
                  {perms.map((p) => (
                    <TableRow key={p.code}>
                      <TableCell className="pl-4">
                        <div className="text-sm">{p.description}</div>
                        <code className="text-[11px] text-muted-foreground">{p.code}</code>
                      </TableCell>
                      {roles.map((r) => (
                        <TableCell key={r.code} className="text-center">
                          {r.permissions.includes(p.code)
                            ? <Check className="mx-auto size-4 text-success" aria-label="Autorisé" />
                            : <Minus className="mx-auto size-4 text-muted-foreground/50" aria-label="Refusé" />}
                        </TableCell>
                      ))}
                    </TableRow>
                  ))}
                </Fragment>
              ))}
            </TableBody>
          </Table>
        </div>
      </Card>
    </>
  );
}
