import { useCallback, useEffect, useState } from 'react';
import { Mail, MoreHorizontal, Pencil, Phone, Plus, Power, PowerOff, RefreshCw, Trash2, FileUp } from 'lucide-react';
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
import { api, getErrorMessage } from '@/lib/api';
import { cn } from '@/lib/utils';
import type { Paginated } from '@/types/auth';
import { EMPTY_SELECTION, fullName, type Beneficiary, type OrgSelection } from '@/types/organization';
import { BeneficiaryFormDialog } from './BeneficiaryFormDialog';
import { ImportDialog } from '@/components/ImportDialog';

const ALL = 'TOUS';
type Confirm = { kind: 'status' | 'delete'; item: Beneficiary } | null;

export function BeneficiariesPage() {
  const [result, setResult] = useState<Paginated<Beneficiary> | null>(null);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState(ALL);
  const [filter, setFilter] = useState<OrgSelection>(EMPTY_SELECTION);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const debounced = useDebounce(search);
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Beneficiary | null>(null);
  const [confirm, setConfirm] = useState<Confirm>(null);

  const [importing, setImporting] = useState(false);
  const load = useCallback(async () => {
    setLoading(true);
    try {
      const { data } = await api.get<Paginated<Beneficiary>>('/beneficiaries', {
        params: {
          page, pageSize,
          search: debounced || undefined,
          status: status === ALL ? undefined : status,
          departmentId: filter.departmentId || undefined,
          directionId: filter.directionId || undefined,
          unitId: filter.unitId || undefined,
          serviceId: filter.serviceId || undefined,
        },
      });
      setResult(data);
    } catch (e) {
      toast.error(getErrorMessage(e));
    } finally {
      setLoading(false);
    }
  }, [page, pageSize, debounced, status, filter]);

  useEffect(() => {
    void load();
  }, [load]);
  useEffect(() => setPage(1), [debounced, status, filter, pageSize]);

  async function runConfirm() {
    if (!confirm) return;
    try {
      if (confirm.kind === 'delete') {
        await api.delete(`/beneficiaries/${confirm.item.id}`);
        toast.success('Bénéficiaire supprimé');
      } else {
        const next = confirm.item.status === 'ACTIF' ? 'INACTIF' : 'ACTIF';
        await api.patch(`/beneficiaries/${confirm.item.id}/status`, { status: next });
        toast.success(next === 'ACTIF' ? 'Bénéficiaire réactivé' : 'Bénéficiaire désactivé');
      }
      void load();
    } catch (e) {
      toast.error(getErrorMessage(e));
      throw e;
    }
  }

  return (
    <>
      <ImportDialog kind="beneficiaries" open={importing} onOpenChange={setImporting} onImported={() => void load()} />
      <PageHeader
        title="Bénéficiaires"
        description="Agents destinataires des sorties de stock, rattachés à un service."
        actions={
          <>
            <Button variant="outline" onClick={() => void load()} disabled={loading}>
              <RefreshCw className={cn(loading && 'animate-spin')} /> Actualiser
            </Button>
            <Can permission="beneficiaries.manage">
              <Button variant="outline" onClick={() => setImporting(true)}><FileUp /> Importer</Button>
              <Button onClick={() => { setEditing(null); setFormOpen(true); }}><Plus /> Nouveau bénéficiaire</Button>
            </Can>
          </>
        }
      />

      <Card className="gap-0 overflow-hidden py-0">
        <div className="space-y-2 border-b p-3">
          <div className="flex flex-wrap gap-2">
            <SearchInput value={search} onChange={setSearch} placeholder="Matricule, nom, postnom, prénom, fonction, email..." />
            <Select value={status} onValueChange={setStatus}>
              <SelectTrigger className="w-40" aria-label="Filtrer par statut"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL}>Tous les statuts</SelectItem>
                <SelectItem value="ACTIF">Actifs</SelectItem>
                <SelectItem value="INACTIF">Désactivés</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <OrgCascadeSelect value={filter} onChange={setFilter} mode="filter" idPrefix="benef-filter" />
        </div>

        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow className="bg-muted/40 hover:bg-muted/40">
                <TableHead className="pl-4">Matricule</TableHead>
                <TableHead>Bénéficiaire</TableHead>
                <TableHead>Rattachement</TableHead>
                <TableHead>Contact</TableHead>
                <TableHead className="text-right">Sorties</TableHead>
                <TableHead>Statut</TableHead>
                <TableHead className="w-12 pr-4"><span className="sr-only">Actions</span></TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {loading && !result
                ? Array.from({ length: 6 }, (_, i) => (
                    <TableRow key={i}><TableCell colSpan={7} className="pl-4"><Skeleton className="h-9 w-full" /></TableCell></TableRow>
                  ))
                : result?.data.map((b) => (
                    <TableRow key={b.id} className={cn(b.status === 'INACTIF' && 'opacity-60')}>
                      <TableCell className="pl-4 font-mono text-xs font-medium">{b.matricule}</TableCell>
                      <TableCell>
                        <div className="font-medium">{fullName(b)}</div>
                        <div className="text-xs text-muted-foreground">{b.jobTitle ?? '—'}</div>
                      </TableCell>
                      <TableCell className="text-xs leading-relaxed">
                        <div className="font-medium text-foreground">{b.service.name}</div>
                        <div className="text-muted-foreground">{b.unit.name} · {b.direction.name}</div>
                        <div className="text-muted-foreground">{b.department.name}</div>
                      </TableCell>
                      <TableCell className="text-xs text-muted-foreground">
                        {b.email && <div className="flex items-center gap-1"><Mail className="size-3" /> {b.email}</div>}
                        {b.phone && <div className="flex items-center gap-1"><Phone className="size-3" /> {b.phone}</div>}
                        {!b.email && !b.phone && '—'}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">{b._count.movements}</TableCell>
                      <TableCell><StatusBadge status={b.status} /></TableCell>
                      <TableCell className="pr-4">
                        <Can permission="beneficiaries.manage">
                          <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                              <Button variant="ghost" size="icon" aria-label={`Actions pour ${fullName(b)}`}><MoreHorizontal /></Button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end">
                              <DropdownMenuItem onSelect={() => { setEditing(b); setFormOpen(true); }}><Pencil /> Modifier</DropdownMenuItem>
                              <DropdownMenuItem onSelect={() => setConfirm({ kind: 'status', item: b })}>
                                {b.status === 'ACTIF' ? <><PowerOff /> Désactiver</> : <><Power /> Réactiver</>}
                              </DropdownMenuItem>
                              {b._count.movements === 0 && (
                                <>
                                  <DropdownMenuSeparator />
                                  <DropdownMenuItem variant="destructive" onSelect={() => setConfirm({ kind: 'delete', item: b })}>
                                    <Trash2 /> Supprimer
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
                <TableRow><TableCell colSpan={7} className="py-10 text-center text-muted-foreground">Aucun bénéficiaire ne correspond aux critères</TableCell></TableRow>
              )}
            </TableBody>
          </Table>
        </div>
        {result && <DataPagination meta={result.meta} onPageChange={setPage} onPageSizeChange={setPageSize} />}
      </Card>

      <BeneficiaryFormDialog open={formOpen} onOpenChange={setFormOpen} beneficiary={editing} onSaved={() => void load()} />

      <ConfirmDialog
        open={!!confirm}
        onOpenChange={(o) => !o && setConfirm(null)}
        title={
          confirm?.kind === 'delete'
            ? `Supprimer ${confirm && fullName(confirm.item)} ?`
            : confirm?.item.status === 'ACTIF' ? 'Désactiver ce bénéficiaire ?' : 'Réactiver ce bénéficiaire ?'
        }
        description={
          confirm?.kind === 'delete'
            ? 'Ce bénéficiaire n’a reçu aucune sortie : il sera définitivement supprimé (opération tracée dans l’audit).'
            : confirm?.item.status === 'ACTIF'
              ? 'Il ne pourra plus recevoir de sorties. Son historique est conservé.'
              : 'Il pourra de nouveau recevoir des sorties.'
        }
        confirmLabel={confirm?.kind === 'delete' ? 'Supprimer' : 'Confirmer'}
        destructive={confirm?.kind === 'delete' || confirm?.item.status === 'ACTIF'}
        onConfirm={runConfirm}
      />
    </>
  );
}
