import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowDownToLine, ArrowUpFromLine, Eye, FileDown, MoreHorizontal, Plus, RefreshCw, SlidersHorizontal } from 'lucide-react';
import { toast } from 'sonner';
import { Can } from '@/components/auth/RouteGuards';
import { DataPagination } from '@/components/data/DataPagination';
import { ExportMenu } from '@/components/data/ExportMenu';
import { SearchInput } from '@/components/data/SearchInput';
import { PageHeader } from '@/components/PageHeader';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { useDebounce } from '@/hooks/useDebounce';
import { useReferentialOptions } from '@/hooks/useReferentialOptions';
import { api, getErrorMessage } from '@/lib/api';
import { openProtectedFile } from '@/lib/files';
import { cn } from '@/lib/utils';
import type { Paginated } from '@/types/auth';
import { fmtDateTime, fmtMoney, MOVEMENT_META, type Movement, type MovementType } from '@/types/movements';
import { fullName } from '@/types/organization';
import { destinationLabel } from '@/types/equipment';

const ALL = 'TOUS';

const TYPE_BADGE: Record<MovementType, { label: string; className: string; Icon: typeof ArrowDownToLine }> = {
  ENTREE: { label: 'Entrée', className: 'bg-success/15 text-success', Icon: ArrowDownToLine },
  SORTIE: { label: 'Sortie', className: 'bg-destructive/10 text-destructive', Icon: ArrowUpFromLine },
  REGULARISATION: { label: 'Régularisation', className: 'bg-primary/10 text-primary', Icon: SlidersHorizontal },
};

export function MovementTypeBadge({ type }: { type: MovementType }) {
  const t = TYPE_BADGE[type];
  return <Badge className={t.className}><t.Icon /> {t.label}</Badge>;
}

interface Props {
  /** Type affiché ; absent = historique de tous les mouvements */
  type?: MovementType;
  /** Présentation « bons » (accès direct aux PDF) */
  vouchers?: boolean;
  title: string;
  description: string;
}

/** Liste des mouvements (entrées, sorties, régularisations, historique, bons). */
export function MovementsListPage({ type, vouchers, title, description }: Props) {
  const navigate = useNavigate();
  const meta = type ? MOVEMENT_META[type] : null;
  const options = useReferentialOptions(type === 'ENTREE' || !type);
  const [result, setResult] = useState<Paginated<Movement> | null>(null);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState(ALL);
  const [typeFilter, setTypeFilter] = useState(ALL);
  const [supplierId, setSupplierId] = useState(ALL);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const debounced = useDebounce(search);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const { data } = await api.get<Paginated<Movement>>(meta?.endpoint ?? '/movements', {
        params: {
          page, pageSize,
          search: debounced || undefined,
          status: status === ALL ? undefined : status,
          type: !type && typeFilter !== ALL ? typeFilter : undefined,
          supplierId: supplierId === ALL ? undefined : supplierId,
          from: from || undefined,
          to: to || undefined,
        },
      });
      setResult(data);
    } catch (e) {
      toast.error(getErrorMessage(e));
    } finally {
      setLoading(false);
    }
  }, [meta?.endpoint, type, page, pageSize, debounced, status, typeFilter, supplierId, from, to]);

  useEffect(() => {
    void load();
  }, [load]);
  useEffect(() => setPage(1), [debounced, status, typeFilter, supplierId, from, to, pageSize]);

  const pdfUrl = (m: Movement) => `${MOVEMENT_META[m.type].endpoint}/${m.id}/pdf`;
  const counterpart = (m: Movement) =>
    m.type === 'ENTREE' ? m.supplier?.name ?? "Retour d'équipement affecté" : m.type === 'SORTIE' ? (m.beneficiary ? fullName(m.beneficiary) : destinationLabel(m)) : m.reason;
  const showType = !type;
  const showSupplier = type === 'ENTREE';

  return (
    <>
      <PageHeader
        title={title}
        description={description}
        actions={
          <>
            <Button variant="outline" onClick={() => void load()} disabled={loading}>
              <RefreshCw className={cn(loading && 'animate-spin')} /> Actualiser
            </Button>
            <ExportMenu
              path="/reports/movements"
              fileName={type ? MOVEMENT_META[type].plural.toLowerCase().replace(/s+/g, '-') : 'mouvements'}
              params={{ type: type ?? (typeFilter !== ALL ? typeFilter : undefined), status: status === ALL ? undefined : status, supplierId: supplierId === ALL ? undefined : supplierId, search: debounced, from, to }}
            />
            {meta && !vouchers && (
              <Can permission={meta.createPermission}>
                <Button asChild><Link to={meta.newPath}><Plus /> {`Nouvelle ${meta.label.toLowerCase()}`}</Link></Button>
              </Can>
            )}
          </>
        }
      />

      <Card className="gap-0 overflow-hidden py-0">
        <div className="flex flex-wrap items-center gap-2 border-b p-3">
          <SearchInput
            value={search}
            onChange={setSearch}
            placeholder={type === 'SORTIE' ? 'N° de bon, bénéficiaire, motif, article...' : type === 'ENTREE' ? 'N° de bon, facture, fournisseur, article...' : 'N° de bon, motif, article...'}
          />
          {showType && (
            <Select value={typeFilter} onValueChange={setTypeFilter}>
              <SelectTrigger className="w-44" aria-label="Filtrer par type"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL}>Tous les types</SelectItem>
                <SelectItem value="ENTREE">Entrées</SelectItem>
                <SelectItem value="SORTIE">Sorties</SelectItem>
                <SelectItem value="REGULARISATION">Régularisations</SelectItem>
              </SelectContent>
            </Select>
          )}
          {showSupplier && (
            <Select value={supplierId} onValueChange={setSupplierId}>
              <SelectTrigger className="w-52" aria-label="Filtrer par fournisseur"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL}>Tous les fournisseurs</SelectItem>
                {options?.suppliers.map((s) => <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>)}
              </SelectContent>
            </Select>
          )}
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
                <TableHead className="pl-4">N° de bon</TableHead>
                <TableHead>Date</TableHead>
                {showType && <TableHead>Type</TableHead>}
                <TableHead>{type === 'ENTREE' ? 'Fournisseur' : type === 'SORTIE' ? 'Bénéficiaire' : type === 'REGULARISATION' ? 'Justification' : 'Fournisseur / bénéficiaire / motif'}</TableHead>
                <TableHead className="text-right">Articles</TableHead>
                <TableHead className="text-right">Quantité</TableHead>
                {type === 'ENTREE' && <TableHead className="text-right">Montant</TableHead>}
                <TableHead>Gestionnaire</TableHead>
                <TableHead>Statut</TableHead>
                <TableHead className="w-12 pr-4"><span className="sr-only">Actions</span></TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {loading && !result
                ? Array.from({ length: 8 }, (_, i) => <TableRow key={i}><TableCell colSpan={10} className="pl-4"><Skeleton className="h-7 w-full" /></TableCell></TableRow>)
                : result?.data.map((m) => (
                    <TableRow key={m.id} className={cn('cursor-pointer', m.status === 'ANNULE' && 'opacity-60')} onClick={() => navigate(`/mouvements/${m.id}`)}>
                      <TableCell className="pl-4 font-mono text-xs font-medium whitespace-nowrap">
                        {m.number}
                        {m.isHistorical && <div className="font-sans text-[11px] font-normal text-muted-foreground">Reprise d&apos;historique</div>}
                      </TableCell>
                      <TableCell className="text-sm whitespace-nowrap">{fmtDateTime(m.movementDate)}</TableCell>
                      {showType && <TableCell><MovementTypeBadge type={m.type} /></TableCell>}
                      <TableCell className="max-w-72">
                        <div className="truncate text-sm">{counterpart(m) ?? '—'}</div>
                        <div className="truncate text-xs text-muted-foreground">
                          {m.type === 'ENTREE' ? (m.invoiceNumber ? `Facture ${m.invoiceNumber}` : '') : m.type === 'SORTIE' ? [m.service?.name, m.reason].filter(Boolean).join(' · ') : ''}
                        </div>
                      </TableCell>
                      <TableCell className="text-right tabular-nums">{m.totals.lines}</TableCell>
                      <TableCell className="text-right font-medium tabular-nums">{m.totals.quantity}</TableCell>
                      {type === 'ENTREE' && <TableCell className="text-right tabular-nums">{fmtMoney(m.totals.value)}</TableCell>}
                      <TableCell className="text-sm whitespace-nowrap">{m.createdBy.firstName} {m.createdBy.lastName}</TableCell>
                      <TableCell>
                        {m.status === 'VALIDE' ? <Badge className="bg-success/15 text-success">Validé</Badge> : <Badge variant="secondary">Annulé</Badge>}
                      </TableCell>
                      <TableCell className="pr-4" onClick={(e) => e.stopPropagation()}>
                        {vouchers ? (
                          <Button variant="outline" size="sm" onClick={() => void openProtectedFile(pdfUrl(m))}><FileDown /> PDF</Button>
                        ) : (
                          <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                              <Button variant="ghost" size="icon" aria-label={`Actions pour ${m.number}`}><MoreHorizontal /></Button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end">
                              <DropdownMenuItem onSelect={() => navigate(`/mouvements/${m.id}`)}><Eye /> Voir le détail</DropdownMenuItem>
                              <Can permission="vouchers.view">
                                <DropdownMenuItem onSelect={() => void openProtectedFile(pdfUrl(m))}><FileDown /> {MOVEMENT_META[m.type].voucher} (PDF)</DropdownMenuItem>
                              </Can>
                            </DropdownMenuContent>
                          </DropdownMenu>
                        )}
                      </TableCell>
                    </TableRow>
                  ))}
              {result && result.data.length === 0 && (
                <TableRow><TableCell colSpan={10} className="py-10 text-center text-muted-foreground">Aucun mouvement ne correspond aux critères</TableCell></TableRow>
              )}
            </TableBody>
          </Table>
        </div>
        {result && <DataPagination meta={result.meta} onPageChange={setPage} onPageSizeChange={setPageSize} />}
      </Card>
    </>
  );
}
