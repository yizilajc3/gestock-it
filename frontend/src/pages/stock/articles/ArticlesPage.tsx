import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Eye, FileUp, MoreHorizontal, Pencil, Plus, Power, PowerOff, RefreshCw } from 'lucide-react';
import { toast } from 'sonner';
import { Can } from '@/components/auth/RouteGuards';
import { ConfirmDialog } from '@/components/data/ConfirmDialog';
import { DataPagination } from '@/components/data/DataPagination';
import { SearchInput } from '@/components/data/SearchInput';
import { PageHeader } from '@/components/PageHeader';
import { StockStateBadge } from '@/components/stock/StockStateBadge';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { useDebounce } from '@/hooks/useDebounce';
import { useReferentialOptions } from '@/hooks/useReferentialOptions';
import { api, getErrorMessage } from '@/lib/api';
import { cn } from '@/lib/utils';
import type { Paginated } from '@/types/auth';
import { NATURE_LABELS, STOCK_STATE_LABELS, type Article, type StockState } from '@/types/stock';
import { ArticleFormDialog } from './ArticleFormDialog';
import { ImportDialog } from '@/components/ImportDialog';
import { useCurrentBudget } from '@/contexts/BudgetContext';

const ALL = 'TOUS';
const STATES: StockState[] = ['RUPTURE', 'CRITIQUE', 'FAIBLE', 'NORMAL'];
const STATE_TILE: Record<StockState, string> = {
  RUPTURE: 'border-destructive/40 text-destructive',
  CRITIQUE: 'border-destructive/30 text-destructive',
  FAIBLE: 'border-warning/50 text-warning-foreground dark:text-warning',
  NORMAL: 'border-success/40 text-success',
};

export function ArticlesPage() {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const options = useReferentialOptions();
  const [result, setResult] = useState<Paginated<Article> | null>(null);
  const [summary, setSummary] = useState<Record<StockState, number> | null>(null);
  const [loading, setLoading] = useState(true);
  const [importing, setImporting] = useState(false);
  const currentBudget = useCurrentBudget();
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState(ALL);
  const [nature, setNature] = useState(ALL);
  const [status, setStatus] = useState('ACTIF');
  // L'état de stock est dans l'URL (lien direct depuis le tableau de bord ou les alertes)
  const stockState = (params.get('etat') as StockState | null) ?? ALL;
  const setStockState = (v: string) => setParams((p) => { if (v === ALL) p.delete('etat'); else p.set('etat', v); return p; }, { replace: true });
  const supplier = params.get('fournisseur') ?? ALL;
  const setSupplier = (v: string) => setParams((p) => { if (v === ALL) p.delete('fournisseur'); else p.set('fournisseur', v); return p; }, { replace: true });
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [sort, setSort] = useState<'designation' | 'code' | 'quantity'>('designation');
  const debounced = useDebounce(search);
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Article | null>(null);
  const [confirm, setConfirm] = useState<Article | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [list, sum] = await Promise.all([
        api.get<Paginated<Article>>('/articles', {
          params: {
            page, pageSize, sort, order: sort === 'quantity' ? 'asc' : 'asc',
            search: debounced || undefined,
            categoryId: category === ALL ? undefined : category,
            supplierId: supplier === ALL ? undefined : supplier,
            nature: nature === ALL ? undefined : nature,
            status: status === ALL ? undefined : status,
            stockState: stockState === ALL ? undefined : stockState,
          },
        }),
        api.get<{ data: Record<StockState, number> }>('/articles/summary'),
      ]);
      setResult(list.data);
      setSummary(sum.data.data);
    } catch (e) {
      toast.error(getErrorMessage(e));
    } finally {
      setLoading(false);
    }
  }, [page, pageSize, sort, debounced, category, supplier, nature, status, stockState]);

  useEffect(() => {
    void load();
  }, [load]);
  useEffect(() => setPage(1), [debounced, category, supplier, nature, status, stockState, pageSize, sort]);

  async function toggleStatus() {
    if (!confirm) return;
    try {
      const next = confirm.status === 'ACTIF' ? 'INACTIF' : 'ACTIF';
      await api.patch(`/articles/${confirm.id}/status`, { status: next });
      toast.success(next === 'ACTIF' ? 'Article réactivé' : 'Article désactivé');
      void load();
    } catch (e) {
      toast.error(getErrorMessage(e));
      throw e;
    }
  }

  return (
    <>
      <ImportDialog kind="articles" open={importing} onOpenChange={setImporting} budget={currentBudget} onImported={() => void load()} />
      <PageHeader
        title="Articles"
        description="Consommables et équipements durables, avec leur stock disponible calculé."
        actions={
          <>
            <Button variant="outline" onClick={() => void load()} disabled={loading}>
              <RefreshCw className={cn(loading && 'animate-spin')} /> Actualiser
            </Button>
            <Can permission="articles.create">
              <Button variant="outline" onClick={() => setImporting(true)}><FileUp /> Importer</Button>
              <Button onClick={() => { setEditing(null); setFormOpen(true); }}><Plus /> Nouvel article</Button>
            </Can>
          </>
        }
      />

      {/* Synthèse cliquable par état de stock (articles actifs) */}
      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        {STATES.map((s) => (
          <button
            key={s}
            type="button"
            onClick={() => setStockState(stockState === s ? ALL : s)}
            className={cn(
              'rounded-lg border bg-card p-3 text-left transition-colors hover:bg-accent/50',
              STATE_TILE[s],
              stockState === s && 'ring-2 ring-ring/60',
            )}
            aria-pressed={stockState === s}
            aria-label={`${STOCK_STATE_LABELS[s]} : ${summary ? summary[s] : 0} article(s) - filtrer`}
          >
            <div className="text-xs font-medium text-muted-foreground">{STOCK_STATE_LABELS[s]}</div>
            <div className="text-2xl font-semibold tabular-nums">{summary ? summary[s] : '–'}</div>
          </button>
        ))}
      </div>

      <Card className="gap-0 overflow-hidden py-0">
        <div className="flex flex-wrap gap-2 border-b p-3">
          <SearchInput value={search} onChange={setSearch} placeholder="Code, désignation, référence, modèle, marque..." />
          <Select value={category} onValueChange={setCategory}>
            <SelectTrigger className="w-56" aria-label="Filtrer par catégorie"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>Toutes les catégories</SelectItem>
              {options?.categories.map((c) => <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>)}
            </SelectContent>
          </Select>
          <Select value={supplier} onValueChange={setSupplier}>
            <SelectTrigger className="w-56" aria-label="Filtrer par fournisseur"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>Tous les fournisseurs</SelectItem>
              {options?.suppliers.map((s) => <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>)}
              {supplier !== ALL && !options?.suppliers.some((s) => s.id === supplier) && (
                <SelectItem value={supplier}>Fournisseur sélectionné</SelectItem>
              )}
            </SelectContent>
          </Select>
          <Select value={nature} onValueChange={setNature}>
            <SelectTrigger className="w-48" aria-label="Filtrer par nature"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>Toutes natures</SelectItem>
              <SelectItem value="CONSOMMABLE">Consommables</SelectItem>
              <SelectItem value="DURABLE">Équipements durables</SelectItem>
            </SelectContent>
          </Select>
          <Select value={stockState} onValueChange={setStockState}>
            <SelectTrigger className="w-40" aria-label="Filtrer par état du stock"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>Tous les états</SelectItem>
              {STATES.map((s) => <SelectItem key={s} value={s}>{STOCK_STATE_LABELS[s]}</SelectItem>)}
            </SelectContent>
          </Select>
          <Select value={status} onValueChange={setStatus}>
            <SelectTrigger className="w-36" aria-label="Filtrer par statut"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>Tous statuts</SelectItem>
              <SelectItem value="ACTIF">Actifs</SelectItem>
              <SelectItem value="INACTIF">Désactivés</SelectItem>
            </SelectContent>
          </Select>
          <Select value={sort} onValueChange={(v) => setSort(v as typeof sort)}>
            <SelectTrigger className="w-44" aria-label="Trier"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="designation">Tri : désignation</SelectItem>
              <SelectItem value="code">Tri : code</SelectItem>
              <SelectItem value="quantity">Tri : stock croissant</SelectItem>
            </SelectContent>
          </Select>
        </div>

        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow className="bg-muted/40 hover:bg-muted/40">
                <TableHead className="pl-4">Code</TableHead>
                <TableHead>Article</TableHead>
                <TableHead>Catégorie</TableHead>
                <TableHead>Fournisseur</TableHead>
                <TableHead className="text-right">Disponible</TableHead>
                <TableHead className="text-right">Seuils</TableHead>
                <TableHead>État</TableHead>
                <TableHead>Emplacement</TableHead>
                <TableHead className="w-12 pr-4"><span className="sr-only">Actions</span></TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {loading && !result
                ? Array.from({ length: 8 }, (_, i) => (
                    <TableRow key={i}><TableCell colSpan={9} className="pl-4"><Skeleton className="h-8 w-full" /></TableCell></TableRow>
                  ))
                : result?.data.map((a) => (
                    <TableRow
                      key={a.id}
                      className={cn('cursor-pointer', a.status === 'INACTIF' && 'opacity-60')}
                      onClick={() => navigate(`/articles/${a.id}`)}
                    >
                      <TableCell className="pl-4 font-mono text-xs font-medium">{a.code}</TableCell>
                      <TableCell>
                        <Link to={`/articles/${a.id}`} className="font-medium hover:underline" onClick={(e) => e.stopPropagation()}>{a.designation}</Link>
                        <div className="text-xs text-muted-foreground">
                          {[a.brand?.name, a.model, a.reference].filter(Boolean).join(' · ') || '—'}
                        </div>
                      </TableCell>
                      <TableCell>
                        <div className="text-sm">{a.category.name}</div>
                        <Badge variant={a.nature === 'DURABLE' ? 'secondary' : 'outline'} className="mt-0.5 text-[10px]">{NATURE_LABELS[a.nature]}</Badge>
                      </TableCell>
                      <TableCell className="text-sm text-muted-foreground">{a.defaultSupplier?.name ?? '—'}</TableCell>
                      <TableCell className="text-right">
                        <span className="text-base font-semibold tabular-nums">{a.quantity}</span>{' '}
                        <span className="text-xs text-muted-foreground">{a.unitOfMeasure.abbreviation}</span>
                      </TableCell>
                      <TableCell className="text-right text-xs text-muted-foreground tabular-nums">
                        min {a.minThreshold} · crit. {a.criticalThreshold}
                      </TableCell>
                      <TableCell>
                        <div className="flex flex-wrap gap-1">
                          <StockStateBadge state={a.stockState} />
                          {a.status === 'INACTIF' && <Badge variant="secondary">Désactivé</Badge>}
                        </div>
                      </TableCell>
                      <TableCell className="text-sm text-muted-foreground">{a.storageLocation?.name ?? '—'}</TableCell>
                      <TableCell className="pr-4" onClick={(e) => e.stopPropagation()}>
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <Button variant="ghost" size="icon" aria-label={`Actions pour ${a.designation}`}><MoreHorizontal /></Button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end">
                            <DropdownMenuItem onSelect={() => navigate(`/articles/${a.id}`)}><Eye /> Voir la fiche</DropdownMenuItem>
                            <Can permission="articles.update">
                              <DropdownMenuItem onSelect={() => { setEditing(a); setFormOpen(true); }}><Pencil /> Modifier</DropdownMenuItem>
                            </Can>
                            <Can permission="articles.deactivate">
                              <DropdownMenuSeparator />
                              <DropdownMenuItem variant={a.status === 'ACTIF' ? 'destructive' : 'default'} onSelect={() => setConfirm(a)}>
                                {a.status === 'ACTIF' ? <><PowerOff /> Désactiver</> : <><Power /> Réactiver</>}
                              </DropdownMenuItem>
                            </Can>
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </TableCell>
                    </TableRow>
                  ))}
              {result && result.data.length === 0 && (
                <TableRow><TableCell colSpan={9} className="py-10 text-center text-muted-foreground">Aucun article ne correspond aux critères</TableCell></TableRow>
              )}
            </TableBody>
          </Table>
        </div>
        {result && <DataPagination meta={result.meta} onPageChange={setPage} onPageSizeChange={setPageSize} />}
      </Card>

      <ArticleFormDialog
        open={formOpen}
        onOpenChange={setFormOpen}
        article={editing}
        onSaved={(a) => (editing ? void load() : navigate(`/articles/${a.id}`))}
      />

      <ConfirmDialog
        open={!!confirm}
        onOpenChange={(o) => !o && setConfirm(null)}
        title={confirm?.status === 'ACTIF' ? `Désactiver l'article ${confirm?.code} ?` : `Réactiver l'article ${confirm?.code} ?`}
        description={
          confirm?.status === 'ACTIF'
            ? "Il ne sera plus proposé pour les entrées et les sorties. Son historique et son stock sont conservés."
            : 'Il sera de nouveau proposé pour les entrées et les sorties.'
        }
        destructive={confirm?.status === 'ACTIF'}
        onConfirm={toggleStatus}
      />
    </>
  );
}
