import { useCallback, useEffect, useState } from 'react';
import { ChevronRight, MoreHorizontal, Pencil, Plus, Power, PowerOff, RefreshCw, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { Can } from '@/components/auth/RouteGuards';
import { ConfirmDialog } from '@/components/data/ConfirmDialog';
import { DataPagination } from '@/components/data/DataPagination';
import { SearchInput } from '@/components/data/SearchInput';
import { StatusBadge } from '@/components/data/StatusBadge';
import { OrgCascadeSelect } from '@/components/org/OrgCascadeSelect';
import { PageHeader } from '@/components/PageHeader';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { useDebounce } from '@/hooks/useDebounce';
import { invalidateOrgTree } from '@/hooks/useOrgTree';
import { api, getErrorMessage } from '@/lib/api';
import { cn } from '@/lib/utils';
import type { Paginated } from '@/types/auth';
import { EMPTY_SELECTION, type OrgItem, type OrgLevelKey, type OrgSelection } from '@/types/organization';
import { OrgItemFormDialog } from './OrgItemFormDialog';
import { ORG_LEVEL_CONFIG } from './orgLevels';

const ALL = 'TOUS';

type Confirm = { kind: 'status' | 'delete'; item: OrgItem } | null;

/** Écran de gestion d'un niveau de la hiérarchie (Départements, Directions, Unités ou Services). */
export function OrgLevelPage({ level }: { level: OrgLevelKey }) {
  const config = ORG_LEVEL_CONFIG[level];
  const [result, setResult] = useState<Paginated<OrgItem> | null>(null);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState(ALL);
  const [filter, setFilter] = useState<OrgSelection>(EMPTY_SELECTION);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const debounced = useDebounce(search);
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<OrgItem | null>(null);
  const [confirm, setConfirm] = useState<Confirm>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const { data } = await api.get<Paginated<OrgItem>>(config.endpoint, {
        params: {
          page, pageSize,
          search: debounced || undefined,
          status: status === ALL ? undefined : status,
          departmentId: filter.departmentId || undefined,
          directionId: filter.directionId || undefined,
          unitId: filter.unitId || undefined,
        },
      });
      setResult(data);
    } catch (e) {
      toast.error(getErrorMessage(e));
    } finally {
      setLoading(false);
    }
  }, [config.endpoint, page, pageSize, debounced, status, filter]);

  useEffect(() => {
    void load();
  }, [load]);
  useEffect(() => setPage(1), [debounced, status, filter, pageSize]);
  // Changement de niveau (navigation entre pages) : on repart de zéro
  useEffect(() => {
    setSearch('');
    setStatus(ALL);
    setFilter(EMPTY_SELECTION);
  }, [level]);

  async function runConfirm() {
    if (!confirm) return;
    try {
      if (confirm.kind === 'delete') {
        await api.delete(`${config.endpoint}/${confirm.item.id}`);
        toast.success(`${capital(config.singular)} supprimé${config.feminine ? 'e' : ''}`);
      } else {
        const next = confirm.item.status === 'ACTIF' ? 'INACTIF' : 'ACTIF';
        await api.patch(`${config.endpoint}/${confirm.item.id}/status`, { status: next });
        toast.success(next === 'ACTIF' ? 'Réactivation effectuée' : 'Désactivation effectuée');
      }
      invalidateOrgTree();
      void load();
    } catch (e) {
      toast.error(getErrorMessage(e));
      throw e;
    }
  }

  const colCount = 5 + (config.parentDepth ? 1 : 0) + (config.childCount ? 1 : 0);

  return (
    <>
      <PageHeader
        title={config.title}
        description={config.description}
        actions={
          <>
            <Button variant="outline" onClick={() => void load()} disabled={loading}>
              <RefreshCw className={cn(loading && 'animate-spin')} /> Actualiser
            </Button>
            <Can permission="organization.manage">
              <Button onClick={() => { setEditing(null); setFormOpen(true); }}>
                <Plus /> {`Nouve${config.feminine ? 'lle' : 'au'} ${config.singular}`}
              </Button>
            </Can>
          </>
        }
      />

      <Card className="gap-0 overflow-hidden py-0">
        <div className="space-y-2 border-b p-3">
          <div className="flex flex-wrap gap-2">
            <SearchInput value={search} onChange={setSearch} placeholder="Rechercher par code ou nom..." />
            <Select value={status} onValueChange={setStatus}>
              <SelectTrigger className="w-40" aria-label="Filtrer par statut"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL}>Tous les statuts</SelectItem>
                <SelectItem value="ACTIF">Actifs</SelectItem>
                <SelectItem value="INACTIF">Désactivés</SelectItem>
              </SelectContent>
            </Select>
          </div>
          {config.parentDepth > 0 && (
            <OrgCascadeSelect value={filter} onChange={setFilter} depth={config.parentDepth as 1 | 2 | 3} mode="filter" className="lg:grid-cols-3" />
          )}
        </div>

        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow className="bg-muted/40 hover:bg-muted/40">
                <TableHead className="w-28 pl-4">Code</TableHead>
                <TableHead>Nom</TableHead>
                {config.parentDepth > 0 && <TableHead>Rattachement</TableHead>}
                {config.childCount && <TableHead className="text-right">{config.childCount.label}</TableHead>}
                <TableHead className="text-right">Bénéficiaires</TableHead>
                <TableHead>Statut</TableHead>
                <TableHead className="w-12 pr-4"><span className="sr-only">Actions</span></TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {loading && !result
                ? Array.from({ length: 5 }, (_, i) => (
                    <TableRow key={i}><TableCell colSpan={colCount} className="pl-4"><Skeleton className="h-7 w-full" /></TableCell></TableRow>
                  ))
                : result?.data.map((item) => (
                    <TableRow key={item.id} className={cn(item.status === 'INACTIF' && 'opacity-60')}>
                      <TableCell className="pl-4 font-mono text-xs font-medium">{item.code}</TableCell>
                      <TableCell>
                        <div className="font-medium">{item.name}</div>
                        {item.description && <div className="line-clamp-1 max-w-md text-xs text-muted-foreground">{item.description}</div>}
                      </TableCell>
                      {config.parentDepth > 0 && (
                        <TableCell className="text-sm">
                          <div className="flex flex-wrap items-center gap-1 text-muted-foreground">
                            {config.ancestors(item).map((a, i, arr) => (
                              <span key={a.id} className="flex items-center gap-1">
                                <span className={cn(i === arr.length - 1 && 'text-foreground')} title={a.code}>{a.name}</span>
                                {i < arr.length - 1 && <ChevronRight className="size-3" />}
                              </span>
                            ))}
                          </div>
                        </TableCell>
                      )}
                      {config.childCount && <TableCell className="text-right tabular-nums">{item._count[config.childCount.relation] ?? 0}</TableCell>}
                      <TableCell className="text-right tabular-nums">{item._count.beneficiaries ?? 0}</TableCell>
                      <TableCell><StatusBadge status={item.status} feminine={config.feminine} /></TableCell>
                      <TableCell className="pr-4">
                        <Can permission="organization.manage">
                          <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                              <Button variant="ghost" size="icon" aria-label={`Actions pour ${item.name}`}><MoreHorizontal /></Button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end">
                              <DropdownMenuItem onSelect={() => { setEditing(item); setFormOpen(true); }}><Pencil /> Modifier</DropdownMenuItem>
                              <DropdownMenuItem onSelect={() => setConfirm({ kind: 'status', item })}>
                                {item.status === 'ACTIF' ? <><PowerOff /> Désactiver</> : <><Power /> Réactiver</>}
                              </DropdownMenuItem>
                              <DropdownMenuSeparator />
                              <DropdownMenuItem variant="destructive" onSelect={() => setConfirm({ kind: 'delete', item })}>
                                <Trash2 /> Supprimer
                              </DropdownMenuItem>
                            </DropdownMenuContent>
                          </DropdownMenu>
                        </Can>
                      </TableCell>
                    </TableRow>
                  ))}
              {result && result.data.length === 0 && (
                <TableRow>
                  <TableCell colSpan={colCount} className="py-10 text-center text-muted-foreground">Aucun élément ne correspond aux critères</TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </div>
        {result && <DataPagination meta={result.meta} onPageChange={setPage} onPageSizeChange={setPageSize} />}
      </Card>

      <OrgItemFormDialog config={config} open={formOpen} onOpenChange={setFormOpen} item={editing} onSaved={() => void load()} />

      <ConfirmDialog
        open={!!confirm}
        onOpenChange={(o) => !o && setConfirm(null)}
        title={
          confirm?.kind === 'delete'
            ? `Supprimer ${config.the} « ${confirm.item.name} » ?`
            : confirm?.item.status === 'ACTIF'
              ? `Désactiver ${config.the} « ${confirm.item.name} » ?`
              : `Réactiver ${config.the} « ${confirm?.item.name} » ?`
        }
        description={
          confirm?.kind === 'delete'
            ? "La suppression n'est possible que si aucun élément, bénéficiaire ou mouvement n'y est rattaché. Sinon, désactivez-le."
            : confirm?.item.status === 'ACTIF'
              ? "Il ne sera plus proposé dans les formulaires. L'historique est conservé."
              : 'Il sera de nouveau proposé dans les formulaires.'
        }
        confirmLabel={confirm?.kind === 'delete' ? 'Supprimer' : 'Confirmer'}
        destructive={confirm?.kind === 'delete' || confirm?.item.status === 'ACTIF'}
        onConfirm={runConfirm}
      />
    </>
  );
}

const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
