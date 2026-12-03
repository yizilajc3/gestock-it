import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { MoreHorizontal, Pencil, Plus, Power, PowerOff, RefreshCw, Star, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { Can } from '@/components/auth/RouteGuards';
import { ConfirmDialog } from '@/components/data/ConfirmDialog';
import { DataPagination } from '@/components/data/DataPagination';
import { SearchInput } from '@/components/data/SearchInput';
import { StatusBadge } from '@/components/data/StatusBadge';
import { PageHeader } from '@/components/PageHeader';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { useAuth } from '@/contexts/AuthContext';
import { useDebounce } from '@/hooks/useDebounce';
import { api, getErrorMessage } from '@/lib/api';
import { cn } from '@/lib/utils';
import type { Paginated, RecordStatus } from '@/types/auth';
import { NATURE_LABELS, type ArticleNature } from '@/types/stock';
import { REFERENTIAL_PAGES } from './referentialConfigs';
import { ReferentialFormDialog } from './ReferentialFormDialog';

type Row = Record<string, unknown> & { id: string; status: RecordStatus; _count: Record<string, number> };
type Confirm = { kind: 'status' | 'delete'; item: Row } | null;
const ALL = 'TOUS';

function cellValue(field: string, value: unknown) {
  if (field === 'defaultNature') {
    const n = value as ArticleNature;
    return <Badge variant={n === 'DURABLE' ? 'secondary' : 'outline'}>{NATURE_LABELS[n]}</Badge>;
  }
  return value ? String(value) : <span className="text-muted-foreground">—</span>;
}

/** Écran générique d'un référentiel (catégories, marques, unités de mesure, fournisseurs, emplacements). */
export function ReferentialPage({ kind }: { kind: keyof typeof REFERENTIAL_PAGES }) {
  const config = REFERENTIAL_PAGES[kind];
  const { can } = useAuth();
  const navigate = useNavigate();
  // Fournisseurs : un clic ouvre la fiche (articles et mouvements)
  const detailHref = (row: Row) => (kind === 'suppliers' && can('articles.view') ? `/fournisseurs/${row.id}` : null);
  const [result, setResult] = useState<Paginated<Row> | null>(null);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState(ALL);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const debounced = useDebounce(search);
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Row | null>(null);
  const [confirm, setConfirm] = useState<Confirm>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const { data } = await api.get<Paginated<Row>>(config.endpoint, {
        params: { page, pageSize, search: debounced || undefined, status: status === ALL ? undefined : status },
      });
      setResult(data);
    } catch (e) {
      toast.error(getErrorMessage(e));
    } finally {
      setLoading(false);
    }
  }, [config.endpoint, page, pageSize, debounced, status]);

  useEffect(() => {
    void load();
  }, [load]);
  useEffect(() => setPage(1), [debounced, status, pageSize]);

  /** Emplacement par défaut : reçoit le stock des articles sans emplacement attitré */
  async function makeDefault(row: Row) {
    try {
      await api.post(`/storage-locations/${row.id}/default`);
      toast.success(`« ${config.describe(row)} » est désormais l'emplacement par défaut`);
      void load();
    } catch (e) {
      toast.error(getErrorMessage(e));
    }
  }

  async function runConfirm() {
    if (!confirm) return;
    try {
      if (confirm.kind === 'delete') {
        await api.delete(`${config.endpoint}/${confirm.item.id}`);
        toast.success('Suppression effectuée');
      } else {
        const next = confirm.item.status === 'ACTIF' ? 'INACTIF' : 'ACTIF';
        await api.patch(`${config.endpoint}/${confirm.item.id}/status`, { status: next });
        toast.success(next === 'ACTIF' ? 'Réactivation effectuée' : 'Désactivation effectuée');
      }
      void load();
    } catch (e) {
      toast.error(getErrorMessage(e));
      throw e;
    }
  }

  const colCount = config.columns.length + config.usage.length + 2;
  const label = confirm ? config.describe(confirm.item) : '';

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
            <Can permission={config.managePermission}>
              <Button onClick={() => { setEditing(null); setFormOpen(true); }}>
                <Plus /> {`Nouve${config.feminine ? 'lle' : 'au'} ${config.singular}`}
              </Button>
            </Can>
          </>
        }
      />

      <Card className="gap-0 overflow-hidden py-0">
        <div className="flex flex-wrap gap-2 border-b p-3">
          <SearchInput value={search} onChange={setSearch} placeholder={config.searchPlaceholder} />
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
                {config.columns.map((c, i) => <TableHead key={c.field} className={cn(i === 0 && 'pl-4', c.className)}>{c.header}</TableHead>)}
                {config.usage.map((u) => <TableHead key={u.relation} className="text-right">{u.label}</TableHead>)}
                <TableHead>Statut</TableHead>
                <TableHead className="w-12 pr-4"><span className="sr-only">Actions</span></TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {loading && !result
                ? Array.from({ length: 5 }, (_, i) => (
                    <TableRow key={i}><TableCell colSpan={colCount} className="pl-4"><Skeleton className="h-7 w-full" /></TableCell></TableRow>
                  ))
                : result?.data.map((row) => (
                    <TableRow
                      key={row.id}
                      className={cn(row.status === 'INACTIF' && 'opacity-60', detailHref(row) && 'cursor-pointer')}
                      onClick={() => { const href = detailHref(row); if (href) navigate(href); }}
                    >
                      {config.columns.map((c, i) => (
                        <TableCell key={c.field} className={cn(i === 0 && 'pl-4', c.mono && 'font-mono text-xs font-medium')}>
                          <div className={cn(i === 0 && !c.mono && 'font-medium', i === 1 && 'font-medium')}>
                            {i === 1 && detailHref(row)
                              ? <Link to={detailHref(row)!} className="hover:underline" onClick={(e) => e.stopPropagation()}>{cellValue(c.field, row[c.field])}</Link>
                              : cellValue(c.field, row[c.field])}
                          </div>
                          {i === 0 && kind === 'storage-locations' && !!row.isDefault && <Badge variant="secondary" className="mt-0.5">Par défaut</Badge>}
                          {c.sub && !!row[c.sub] && <div className="line-clamp-1 max-w-sm text-xs font-normal text-muted-foreground">{String(row[c.sub])}</div>}
                        </TableCell>
                      ))}
                      {config.usage.map((u) => {
                        const count = row._count?.[u.relation] ?? 0;
                        const articlesHref = kind === 'suppliers' && u.relation === 'articles' && can('articles.view')
                          ? `/articles?fournisseur=${row.id}`
                          : null;
                        return (
                          <TableCell key={u.relation} className="text-right tabular-nums">
                            {articlesHref
                              ? <Link to={articlesHref} className="font-medium text-primary hover:underline" aria-label={`Voir les articles de ${config.describe(row)}`} onClick={(e) => e.stopPropagation()}>{count}</Link>
                              : count}
                          </TableCell>
                        );
                      })}
                      <TableCell><StatusBadge status={row.status} feminine={config.feminine} /></TableCell>
                      <TableCell className="pr-4" onClick={(e) => e.stopPropagation()}>
                        <Can permission={config.managePermission}>
                          <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                              <Button variant="ghost" size="icon" aria-label={`Actions pour ${config.describe(row)}`}><MoreHorizontal /></Button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end">
                              <DropdownMenuItem onSelect={() => { setEditing(row); setFormOpen(true); }}><Pencil /> Modifier</DropdownMenuItem>
                              {kind === 'storage-locations' && !row.isDefault && row.status === 'ACTIF' && (
                                <DropdownMenuItem onSelect={() => void makeDefault(row)}><Star /> Définir par défaut</DropdownMenuItem>
                              )}
                              <DropdownMenuItem onSelect={() => setConfirm({ kind: 'status', item: row })}>
                                {row.status === 'ACTIF' ? <><PowerOff /> Désactiver</> : <><Power /> Réactiver</>}
                              </DropdownMenuItem>
                              <DropdownMenuSeparator />
                              <DropdownMenuItem variant="destructive" onSelect={() => setConfirm({ kind: 'delete', item: row })}>
                                <Trash2 /> Supprimer
                              </DropdownMenuItem>
                            </DropdownMenuContent>
                          </DropdownMenu>
                        </Can>
                      </TableCell>
                    </TableRow>
                  ))}
              {result && result.data.length === 0 && (
                <TableRow><TableCell colSpan={colCount} className="py-10 text-center text-muted-foreground">Aucun élément ne correspond aux critères</TableCell></TableRow>
              )}
            </TableBody>
          </Table>
        </div>
        {result && <DataPagination meta={result.meta} onPageChange={setPage} onPageSizeChange={setPageSize} />}
      </Card>

      <ReferentialFormDialog config={config} open={formOpen} onOpenChange={setFormOpen} item={editing} onSaved={() => void load()} />

      <ConfirmDialog
        open={!!confirm}
        onOpenChange={(o) => !o && setConfirm(null)}
        title={
          confirm?.kind === 'delete'
            ? `Supprimer ${config.the} « ${label} » ?`
            : confirm?.item.status === 'ACTIF' ? `Désactiver ${config.the} « ${label} » ?` : `Réactiver ${config.the} « ${label} » ?`
        }
        description={
          confirm?.kind === 'delete'
            ? "La suppression n'est possible que si aucun article ou mouvement n'y fait référence. Sinon, désactivez l'élément."
            : confirm?.item.status === 'ACTIF'
              ? "Il ne sera plus proposé dans les formulaires. Les articles existants le conservent."
              : 'Il sera de nouveau proposé dans les formulaires.'
        }
        confirmLabel={confirm?.kind === 'delete' ? 'Supprimer' : 'Confirmer'}
        destructive={confirm?.kind === 'delete' || confirm?.item.status === 'ACTIF'}
        onConfirm={runConfirm}
      />
    </>
  );
}
