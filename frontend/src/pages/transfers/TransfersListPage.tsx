import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowRight, Plus, RefreshCw } from 'lucide-react';
import { toast } from 'sonner';
import { Can } from '@/components/auth/RouteGuards';
import { DataPagination } from '@/components/data/DataPagination';
import { SearchInput } from '@/components/data/SearchInput';
import { PageHeader } from '@/components/PageHeader';
import { LocationSelect } from '@/components/stock/LocationSelect';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { useDebounce } from '@/hooks/useDebounce';
import { useReferentialOptions } from '@/hooks/useReferentialOptions';
import { api, getErrorMessage } from '@/lib/api';
import { cn } from '@/lib/utils';
import type { Paginated } from '@/types/auth';
import { fmtDateTime } from '@/types/movements';
import type { Transfer } from '@/types/transfers';

const ALL = 'TOUS';

/** Transferts de stock entre emplacements. */
export function TransfersListPage() {
  const navigate = useNavigate();
  const options = useReferentialOptions();
  const [result, setResult] = useState<Paginated<Transfer> | null>(null);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState(ALL);
  const [locationId, setLocationId] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const debounced = useDebounce(search);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const { data } = await api.get<Paginated<Transfer>>('/transfers', {
        params: {
          page, pageSize, search: debounced || undefined, status: status === ALL ? undefined : status,
          locationId: locationId || undefined, from: from || undefined, to: to || undefined,
        },
      });
      setResult(data);
    } catch (e) {
      toast.error(getErrorMessage(e));
    } finally {
      setLoading(false);
    }
  }, [page, pageSize, debounced, status, locationId, from, to]);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => setPage(1), [debounced, status, locationId, from, to, pageSize]);

  return (
    <>
      <PageHeader
        title="Transferts entre emplacements"
        description="Déplacement de stock d'un magasin à un autre : le stock total ne change pas, seule sa répartition."
        actions={
          <>
            <Button variant="outline" onClick={() => void load()} disabled={loading}><RefreshCw className={cn(loading && 'animate-spin')} /> Actualiser</Button>
            <Can permission="transfers.create">
              <Button asChild><Link to="/transferts/nouveau"><Plus /> Nouveau transfert</Link></Button>
            </Can>
          </>
        }
      />
      <Card className="gap-0 overflow-hidden py-0">
        <div className="flex flex-wrap items-center gap-2 border-b p-3">
          <SearchInput value={search} onChange={setSearch} placeholder="N° de transfert, motif, article..." />
          <div className="w-56"><LocationSelect value={locationId} onChange={setLocationId} locations={options?.storageLocations} emptyLabel="Tous les emplacements" /></div>
          <Select value={status} onValueChange={setStatus}>
            <SelectTrigger className="w-36" aria-label="Filtrer par statut"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>Tous statuts</SelectItem>
              <SelectItem value="VALIDE">Validés</SelectItem>
              <SelectItem value="ANNULE">Annulés</SelectItem>
            </SelectContent>
          </Select>
          <div className="flex items-center gap-1.5 text-sm">
            <span className="text-muted-foreground">Du</span>
            <Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="w-38" aria-label="Date de début" />
            <span className="text-muted-foreground">au</span>
            <Input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="w-38" aria-label="Date de fin" />
          </div>
        </div>
        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow className="bg-muted/40 hover:bg-muted/40">
                <TableHead className="pl-4">N° de transfert</TableHead>
                <TableHead>Date</TableHead>
                <TableHead>Origine → destination</TableHead>
                <TableHead>Motif</TableHead>
                <TableHead className="text-right">Articles</TableHead>
                <TableHead className="text-right">Quantité</TableHead>
                <TableHead>Gestionnaire</TableHead>
                <TableHead className="pr-4">Statut</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {loading && !result
                ? Array.from({ length: 6 }, (_, i) => <TableRow key={i}><TableCell colSpan={8} className="pl-4"><Skeleton className="h-7 w-full" /></TableCell></TableRow>)
                : result?.data.map((t) => (
                    <TableRow key={t.id} className={cn('cursor-pointer', t.status === 'ANNULE' && 'opacity-60')} onClick={() => navigate(`/transferts/${t.id}`)}>
                      <TableCell className="pl-4 font-mono text-xs font-medium whitespace-nowrap">{t.number}</TableCell>
                      <TableCell className="text-sm whitespace-nowrap">{fmtDateTime(t.transferDate)}</TableCell>
                      <TableCell className="text-sm">
                        <span className="inline-flex items-center gap-1.5">{t.fromLocation.name} <ArrowRight className="size-3.5 text-muted-foreground" /> {t.toLocation.name}</span>
                      </TableCell>
                      <TableCell className="max-w-64 truncate text-sm text-muted-foreground">{t.reason ?? '—'}</TableCell>
                      <TableCell className="text-right tabular-nums">{t.totals.lines}</TableCell>
                      <TableCell className="text-right font-medium tabular-nums">{t.totals.quantity}</TableCell>
                      <TableCell className="text-sm whitespace-nowrap">{t.createdBy.firstName} {t.createdBy.lastName}</TableCell>
                      <TableCell className="pr-4">
                        {t.status === 'VALIDE' ? <Badge className="bg-success/15 text-success">Validé</Badge> : <Badge variant="secondary">Annulé</Badge>}
                      </TableCell>
                    </TableRow>
                  ))}
              {result && result.data.length === 0 && (
                <TableRow><TableCell colSpan={8} className="py-10 text-center text-muted-foreground">Aucun transfert ne correspond aux critères</TableCell></TableRow>
              )}
            </TableBody>
          </Table>
        </div>
        {result && <DataPagination meta={result.meta} onPageChange={setPage} onPageSizeChange={setPageSize} />}
      </Card>
    </>
  );
}
