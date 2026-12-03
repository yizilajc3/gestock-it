import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRightLeft, RefreshCw, Warehouse } from 'lucide-react';
import { toast } from 'sonner';
import { Can } from '@/components/auth/RouteGuards';
import { DataPagination } from '@/components/data/DataPagination';
import { SearchInput } from '@/components/data/SearchInput';
import { PageHeader } from '@/components/PageHeader';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { useDebounce } from '@/hooks/useDebounce';
import { api, getErrorMessage } from '@/lib/api';
import { cn } from '@/lib/utils';
import type { PageMeta } from '@/types/auth';
import type { LocationStockRow, LocationSummary } from '@/types/transfers';

/** Stock par emplacement : résumé par magasin, puis détail article par article. */
export function LocationStockPage() {
  const [rows, setRows] = useState<LocationStockRow[] | null>(null);
  const [meta, setMeta] = useState<PageMeta | null>(null);
  const [locations, setLocations] = useState<LocationSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [locationId, setLocationId] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(50);
  const debounced = useDebounce(search);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const { data } = await api.get<{ data: LocationStockRow[]; meta: PageMeta; locations: LocationSummary[] }>('/stock/locations', {
        params: { page, pageSize, search: debounced || undefined, locationId: locationId || undefined },
      });
      setRows(data.data);
      setMeta(data.meta);
      setLocations(data.locations);
    } catch (e) {
      toast.error(getErrorMessage(e));
    } finally {
      setLoading(false);
    }
  }, [page, pageSize, debounced, locationId]);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => setPage(1), [debounced, locationId, pageSize]);

  return (
    <>
      <PageHeader
        title="Stock par emplacement"
        description="Où se trouve le stock : quantités de chaque article par magasin ou emplacement."
        actions={
          <>
            <Button variant="outline" onClick={() => void load()} disabled={loading}><RefreshCw className={cn(loading && 'animate-spin')} /> Actualiser</Button>
            <Can permission="transfers.create">
              <Button asChild><Link to="/transferts/nouveau"><ArrowRightLeft /> Transférer</Link></Button>
            </Can>
          </>
        }
      />

      <div className="mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <button type="button" onClick={() => setLocationId('')}
          className={cn('rounded-xl border bg-card p-4 text-left transition-colors hover:bg-muted/50', !locationId && 'border-primary ring-2 ring-primary/20')}>
          <div className="text-sm text-muted-foreground">Tous les emplacements</div>
          <div className="mt-1 text-2xl font-semibold tabular-nums">{locations.reduce((s, l) => s + l.quantity, 0)}</div>
          <div className="text-xs text-muted-foreground">unités en stock</div>
        </button>
        {locations.map((l) => (
          <button key={l.id} type="button" onClick={() => setLocationId(l.id === locationId ? '' : l.id)}
            className={cn('rounded-xl border bg-card p-4 text-left transition-colors hover:bg-muted/50', l.id === locationId && 'border-primary ring-2 ring-primary/20')}>
            <div className="flex items-center gap-1.5 text-sm font-medium"><Warehouse className="size-4 text-muted-foreground" /> <span className="truncate">{l.name}</span></div>
            <div className="mt-1 text-2xl font-semibold tabular-nums">{l.quantity}</div>
            <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
              {l.articles} article(s)
              {l.isDefault && <Badge variant="secondary">Par défaut</Badge>}
              {l.status !== 'ACTIF' && <Badge variant="outline">Désactivé</Badge>}
            </div>
          </button>
        ))}
      </div>

      <Card className="gap-0 overflow-hidden py-0">
        <div className="flex flex-wrap items-center gap-2 border-b p-3">
          <SearchInput value={search} onChange={setSearch} placeholder="Désignation ou référence..." />
        </div>
        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow className="bg-muted/40 hover:bg-muted/40">
                <TableHead className="pl-4">Emplacement</TableHead>
                <TableHead>Article</TableHead>
                <TableHead>Catégorie</TableHead>
                <TableHead className="text-right">Quantité ici</TableHead>
                <TableHead className="pr-4 text-right">Stock total</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {loading && !rows
                ? Array.from({ length: 8 }, (_, i) => <TableRow key={i}><TableCell colSpan={5} className="pl-4"><Skeleton className="h-7 w-full" /></TableCell></TableRow>)
                : rows?.map((r) => (
                    <TableRow key={`${r.location.id}-${r.article.id}`}>
                      <TableCell className="pl-4 text-sm whitespace-nowrap">
                        {r.location.name}
                        {r.article.storageLocationId === r.location.id && <span className="ml-1.5 text-xs text-muted-foreground">(habituel)</span>}
                      </TableCell>
                      <TableCell>
                        <Link to={`/articles/${r.article.id}`} className="text-sm font-medium hover:underline">{r.article.designation}</Link>
                        {r.article.reference && <div className="text-xs text-muted-foreground">{r.article.reference}</div>}
                      </TableCell>
                      <TableCell className="text-sm text-muted-foreground">{r.article.category.name}</TableCell>
                      <TableCell className="text-right font-medium tabular-nums">{r.quantity} <span className="text-xs font-normal text-muted-foreground">{r.article.unitOfMeasure.abbreviation}</span></TableCell>
                      <TableCell className="pr-4 text-right text-sm text-muted-foreground tabular-nums">{r.article.totalQuantity}</TableCell>
                    </TableRow>
                  ))}
              {rows && rows.length === 0 && (
                <TableRow><TableCell colSpan={5} className="py-10 text-center text-muted-foreground">Aucun stock ne correspond aux critères</TableCell></TableRow>
              )}
            </TableBody>
          </Table>
        </div>
        {meta && <DataPagination meta={meta} onPageChange={setPage} onPageSizeChange={setPageSize} />}
      </Card>
    </>
  );
}
