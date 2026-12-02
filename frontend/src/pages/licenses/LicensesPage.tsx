import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { KeyRound, Plus, RefreshCw } from 'lucide-react';
import { toast } from 'sonner';
import { Can } from '@/components/auth/RouteGuards';
import { DataPagination } from '@/components/data/DataPagination';
import { ExportMenu } from '@/components/data/ExportMenu';
import { SearchInput } from '@/components/data/SearchInput';
import { PageHeader } from '@/components/PageHeader';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { useDebounce } from '@/hooks/useDebounce';
import { api, getErrorMessage } from '@/lib/api';
import { cn } from '@/lib/utils';
import { BudgetPill } from '@/pages/situations/common';
import type { PageMeta } from '@/types/auth';
import { LICENSE_TYPE_LABELS, type License } from '@/types/licenses';
import { LicenseFormDialog } from './LicenseFormDialog';
import { ExpiryBadge, SeatsGauge, money } from './licenseUi';

interface Result {
  data: License[];
  meta: PageMeta;
  summary: { total: number; proche: number; expiree: number; seats: number; daysBefore: number };
}
const ALL = 'TOUS';
type Tab = 'toutes' | 'proche' | 'expiree';

/** Registre des licences d'applications de l'espace, avec leurs échéances. */
export function LicensesPage() {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  // L'onglet d'échéance est dans l'adresse (lien direct depuis les notifications d'alerte)
  const tab = (params.get('echeance') as Tab | null) ?? 'toutes';
  const setTab = (t: Tab) => setParams((p) => { if (t === 'toutes') p.delete('echeance'); else p.set('echeance', t); return p; }, { replace: true });
  const [search, setSearch] = useState('');
  const [type, setType] = useState(ALL);
  const [status, setStatus] = useState('ACTIF');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(50);
  const [result, setResult] = useState<Result | null>(null);
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const debounced = useDebounce(search);

  const query = {
    search: debounced || undefined,
    type: type === ALL || tab !== 'toutes' ? undefined : type,
    status,
    echeance: tab === 'toutes' ? undefined : tab,
  };

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const { data } = await api.get<Result>('/licenses', { params: { ...query, page, pageSize } });
      setResult(data);
    } catch (e) {
      toast.error(getErrorMessage(e));
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [debounced, type, status, tab, page, pageSize]);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => setPage(1), [debounced, type, status, tab, pageSize]);

  const s = result?.summary;
  const tabs: { value: Tab; label: string; count?: number; tone?: string }[] = [
    { value: 'toutes', label: 'Toutes', count: s?.total },
    { value: 'proche', label: `À renouveler (${s?.daysBefore ?? 90} j)`, count: s?.proche, tone: 'text-warning' },
    { value: 'expiree', label: 'Expirées', count: s?.expiree, tone: 'text-destructive' },
  ];

  return (
    <>
      <PageHeader
        title="Licences d'applications"
        description="Registre des licences, postes attribués et échéances des abonnements. Les clés sont chiffrées."
        actions={
          <>
            <Button variant="outline" onClick={() => void load()} disabled={loading}><RefreshCw className={cn(loading && 'animate-spin')} /> Actualiser</Button>
            <ExportMenu path="/reports/licenses" fileName="licences" params={query} />
            <Can permission="licenses.manage"><Button onClick={() => setCreating(true)}><Plus /> Nouvelle licence</Button></Can>
          </>
        }
      />
      <div className="mb-4"><BudgetPill /></div>

      <Card className="gap-0 overflow-hidden py-0">
        <div role="tablist" className="flex flex-wrap gap-1 border-b px-3 pt-2">
          {tabs.map((t) => (
            <button
              key={t.value} type="button" role="tab" aria-selected={tab === t.value} onClick={() => setTab(t.value)}
              className={cn('-mb-px border-b-2 px-3 py-2 text-sm transition-colors', tab === t.value ? 'border-primary font-medium text-foreground' : 'border-transparent text-muted-foreground hover:text-foreground')}
            >
              {t.label}
              {t.count !== undefined && <span className={cn('ml-1.5 rounded bg-muted px-1.5 text-xs tabular-nums', t.count > 0 && t.tone)}>{t.count}</span>}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap gap-2 border-b p-3">
          <SearchInput value={search} onChange={setSearch} placeholder="Rechercher (logiciel, éditeur, code, contrat)..." />
          {tab === 'toutes' && (
            <Select value={type} onValueChange={setType}>
              <SelectTrigger className="w-44" aria-label="Type de licence"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL}>Tous les types</SelectItem>
                <SelectItem value="ABONNEMENT">Abonnements</SelectItem>
                <SelectItem value="PERPETUELLE">Perpétuelles</SelectItem>
              </SelectContent>
            </Select>
          )}
          <Select value={status} onValueChange={setStatus}>
            <SelectTrigger className="w-44" aria-label="Statut"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="ACTIF">Licences actives</SelectItem>
              <SelectItem value="INACTIF">Désactivées</SelectItem>
              <SelectItem value="TOUS">Toutes</SelectItem>
            </SelectContent>
          </Select>
        </div>

        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow className="bg-muted/40 hover:bg-muted/40">
                <TableHead className="pl-4">Logiciel</TableHead>
                <TableHead>Type</TableHead>
                <TableHead className="w-44">Postes attribués</TableHead>
                <TableHead>Échéance</TableHead>
                <TableHead>Fournisseur</TableHead>
                <TableHead className="pr-4 text-right">Coût</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {loading && !result
                ? Array.from({ length: 6 }, (_, i) => <TableRow key={i}><TableCell colSpan={6} className="pl-4"><Skeleton className="h-8 w-full" /></TableCell></TableRow>)
                : result?.data.map((l) => (
                    <TableRow key={l.id} className={cn('cursor-pointer', l.status === 'INACTIF' && 'opacity-60')} onClick={() => navigate(`/licences/${l.id}`)}>
                      <TableCell className="pl-4">
                        <Link to={`/licences/${l.id}`} className="font-medium hover:underline" onClick={(e) => e.stopPropagation()}>{l.software}{l.version ? ` ${l.version}` : ''}</Link>
                        <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                          <span className="font-mono">{l.code}</span>
                          {l.publisher && <span>· {l.publisher}</span>}
                          {l.hasKey && <KeyRound className="size-3" aria-label="Clé enregistrée" />}
                          {l.status === 'INACTIF' && <span>· désactivée</span>}
                        </div>
                      </TableCell>
                      <TableCell className="text-sm">{LICENSE_TYPE_LABELS[l.type]}</TableCell>
                      <TableCell><SeatsGauge used={l.usedSeats} total={l.seats} /></TableCell>
                      <TableCell><ExpiryBadge license={l} /></TableCell>
                      <TableCell className="text-sm text-muted-foreground">{l.supplier?.name ?? '—'}</TableCell>
                      <TableCell className="pr-4 text-right tabular-nums">{money(l.cost)}</TableCell>
                    </TableRow>
                  ))}
              {result && result.data.length === 0 && (
                <TableRow>
                  <TableCell colSpan={6} className="py-12 text-center text-muted-foreground">
                    {tab === 'proche' ? 'Aucune licence à renouveler prochainement' : tab === 'expiree' ? 'Aucune licence expirée' : 'Aucune licence enregistrée dans cet espace'}
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </div>
        {result && result.meta.total > 0 && <DataPagination meta={result.meta} onPageChange={setPage} onPageSizeChange={setPageSize} />}
      </Card>

      <LicenseFormDialog open={creating} onOpenChange={setCreating} onSaved={(l) => navigate(`/licences/${l.id}`)} />
    </>
  );
}
