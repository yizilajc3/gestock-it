import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Loader2, Plus, RefreshCw, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { Can } from '@/components/auth/RouteGuards';
import { DataPagination } from '@/components/data/DataPagination';
import { SearchInput } from '@/components/data/SearchInput';
import { FormField } from '@/components/form/FormField';
import { PageHeader } from '@/components/PageHeader';
import { ArticlePicker } from '@/components/stock/ArticlePicker';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { useCurrentBudget } from '@/contexts/BudgetContext';
import { useDebounce } from '@/hooks/useDebounce';
import { useReferentialOptions } from '@/hooks/useReferentialOptions';
import { api, getErrorMessage } from '@/lib/api';
import { cn } from '@/lib/utils';
import { BudgetPill } from '@/pages/situations/common';
import type { PageMeta } from '@/types/auth';
import type { Article } from '@/types/stock';
import { ORDER_STATE, money, type PurchaseOrder } from './purchases';

type Tab = 'EN_COURS' | 'RECUE' | 'SOLDEE' | 'ANNULEE' | 'TOUS';

/** Commandes fournisseurs de l'espace : avancement des réceptions, montants. */
export function PurchaseOrdersPage() {
  const navigate = useNavigate();
  const [tab, setTab] = useState<Tab>('EN_COURS');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(50);
  const [result, setResult] = useState<{ data: PurchaseOrder[]; meta: PageMeta } | null>(null);
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const debounced = useDebounce(search);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const { data } = await api.get<{ data: PurchaseOrder[]; meta: PageMeta }>('/purchase-orders', { params: { state: tab, search: debounced || undefined, page, pageSize } });
      setResult(data);
    } catch (e) {
      toast.error(getErrorMessage(e));
    } finally {
      setLoading(false);
    }
  }, [tab, debounced, page, pageSize]);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => setPage(1), [tab, debounced, pageSize]);

  const tabs: { value: Tab; label: string }[] = [
    { value: 'EN_COURS', label: 'En cours' }, { value: 'RECUE', label: 'Reçues' }, { value: 'SOLDEE', label: 'Soldées' },
    { value: 'ANNULEE', label: 'Annulées' }, { value: 'TOUS', label: 'Toutes' },
  ];

  return (
    <>
      <PageHeader
        title="Commandes fournisseurs"
        description="Commandes passées aux fournisseurs et leurs réceptions : une commande se reçoit en une ou plusieurs livraisons, puis se solde."
        actions={
          <>
            <Button variant="outline" onClick={() => void load()} disabled={loading}><RefreshCw className={cn(loading && 'animate-spin')} /> Actualiser</Button>
            <Can permission="entries.create"><Button onClick={() => setCreating(true)}><Plus /> Nouvelle commande</Button></Can>
          </>
        }
      />
      <div className="mb-4"><BudgetPill /></div>
      <Card className="gap-0 overflow-hidden py-0">
        <div role="tablist" className="flex flex-wrap gap-1 border-b px-3 pt-2">
          {tabs.map((t) => (
            <button key={t.value} type="button" role="tab" aria-selected={tab === t.value} onClick={() => setTab(t.value)}
              className={cn('-mb-px border-b-2 px-3 py-2 text-sm', tab === t.value ? 'border-primary font-medium text-foreground' : 'border-transparent text-muted-foreground hover:text-foreground')}>
              {t.label}
            </button>
          ))}
        </div>
        <div className="border-b p-3"><SearchInput value={search} onChange={setSearch} placeholder="N° de commande, référence, fournisseur…" /></div>
        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow className="bg-muted/40 hover:bg-muted/40">
                <TableHead className="pl-4">Commande</TableHead><TableHead>Fournisseur</TableHead><TableHead>Date</TableHead>
                <TableHead className="w-48">Reçu</TableHead><TableHead className="text-right">Montant</TableHead><TableHead className="pr-4">Situation</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {loading && !result
                ? Array.from({ length: 5 }, (_, i) => <TableRow key={i}><TableCell colSpan={6} className="pl-4"><Skeleton className="h-8 w-full" /></TableCell></TableRow>)
                : result?.data.map((o) => (
                    <TableRow key={o.id} className="cursor-pointer" onClick={() => navigate(`/commandes/${o.id}`)}>
                      <TableCell className="pl-4">
                        <Link to={`/commandes/${o.id}`} className="font-mono text-xs font-medium hover:underline" onClick={(e) => e.stopPropagation()}>{o.number}</Link>
                        {o.reference && <div className="text-xs text-muted-foreground">{o.reference}</div>}
                      </TableCell>
                      <TableCell className="text-sm">{o.supplier.name}</TableCell>
                      <TableCell className="text-sm whitespace-nowrap">{new Date(o.orderDate).toLocaleDateString('fr-FR')}</TableCell>
                      <TableCell>
                        <div className="flex items-center gap-2">
                          <div className="h-2 flex-1 overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full bg-primary" style={{ width: `${o.totals.rate}%` }} /></div>
                          <span className="text-xs text-muted-foreground tabular-nums">{o.totals.received} / {o.totals.ordered}</span>
                        </div>
                      </TableCell>
                      <TableCell className="text-right tabular-nums">{money(o.totals.amount)}</TableCell>
                      <TableCell className="pr-4"><span className={cn('rounded-md px-2 py-0.5 text-xs font-medium whitespace-nowrap', ORDER_STATE[o.state].className)}>{ORDER_STATE[o.state].label}</span></TableCell>
                    </TableRow>
                  ))}
              {result && result.data.length === 0 && <TableRow><TableCell colSpan={6} className="py-12 text-center text-muted-foreground">Aucune commande</TableCell></TableRow>}
            </TableBody>
          </Table>
        </div>
        {result && result.meta.total > 0 && <DataPagination meta={result.meta} onPageChange={setPage} onPageSizeChange={setPageSize} />}
      </Card>
      <OrderFormDialog open={creating} onOpenChange={setCreating} onSaved={(id) => navigate(`/commandes/${id}`)} />
    </>
  );
}

export interface DraftLine { article: Pick<Article, 'id' | 'code' | 'designation'> & { unit?: string }; quantity: string; unitPrice: string }

/** Nouvelle commande : fournisseur, articles, quantités et prix (pré-remplie depuis le réapprovisionnement). */
export function OrderFormDialog({ open, onOpenChange, onSaved, initial }: {
  open: boolean; onOpenChange: (o: boolean) => void; onSaved: (id: string) => void;
  initial?: { supplierId?: string; lines: DraftLine[] };
}) {
  const budget = useCurrentBudget();
  const options = useReferentialOptions(open);
  const [supplierId, setSupplierId] = useState('');
  const [reference, setReference] = useState('');
  const [expectedDate, setExpectedDate] = useState('');
  const [lines, setLines] = useState<DraftLine[]>([]);
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    if (!open) return;
    setSupplierId(initial?.supplierId ?? ''); setReference(''); setExpectedDate(''); setLines(initial?.lines ?? []);
  }, [open, initial]);

  const invalid = !supplierId || !lines.length || lines.some((l) => !/^\d+$/.test(l.quantity) || Number(l.quantity) <= 0 || (l.unitPrice.trim() && !/^\d+([.,]\d{1,2})?$/.test(l.unitPrice.trim())));
  async function save() {
    setSaving(true);
    try {
      const { data } = await api.post<{ data: PurchaseOrder }>('/purchase-orders', {
        budget, supplierId, reference, expectedDate,
        lines: lines.map((l) => ({ articleId: l.article.id, quantity: Number(l.quantity), unitPrice: l.unitPrice.trim() ? Number(l.unitPrice.replace(',', '.')) : null })),
      });
      toast.success(`Commande ${data.data.number} enregistrée`);
      onOpenChange(false);
      onSaved(data.data.id);
    } catch (e) {
      toast.error(getErrorMessage(e));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>Nouvelle commande fournisseur</DialogTitle>
          <DialogDescription>Elle sera reçue par un ou plusieurs bons d'entrée. Les prix servent de prix par défaut à la réception.</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-3">
            <FormField id="po-supplier" label="Fournisseur" required>
              <Select value={supplierId} onValueChange={setSupplierId}>
                <SelectTrigger id="po-supplier" className="w-full"><SelectValue placeholder="Choisir" /></SelectTrigger>
                <SelectContent>{options?.suppliers.map((s) => <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>)}</SelectContent>
              </Select>
            </FormField>
            <FormField id="po-ref" label="Référence"><Input id="po-ref" value={reference} maxLength={100} onChange={(e) => setReference(e.target.value)} placeholder="Ex. demande d'achat DA-12" /></FormField>
            <FormField id="po-date" label="Livraison prévue"><Input id="po-date" type="date" value={expectedDate} onChange={(e) => setExpectedDate(e.target.value)} /></FormField>
          </div>
          <ArticlePicker excludeIds={lines.map((l) => l.article.id)} onSelect={(a) => setLines((ls) => [...ls, { article: { id: a.id, code: a.code, designation: a.designation, unit: a.unitOfMeasure?.abbreviation }, quantity: '1', unitPrice: '' }])} />
          {lines.length > 0 && (
            <Table>
              <TableHeader><TableRow><TableHead>Article</TableHead><TableHead className="w-28">Quantité</TableHead><TableHead className="w-32">Prix unitaire</TableHead><TableHead className="w-10" /></TableRow></TableHeader>
              <TableBody>
                {lines.map((l, k) => (
                  <TableRow key={l.article.id}>
                    <TableCell className="text-sm"><span className="font-mono text-xs text-muted-foreground">{l.article.code}</span> {l.article.designation}</TableCell>
                    <TableCell><Input aria-label={`Quantité ${l.article.code}`} inputMode="numeric" value={l.quantity} onChange={(e) => setLines((ls) => ls.map((x, i) => (i === k ? { ...x, quantity: e.target.value } : x)))} /></TableCell>
                    <TableCell><Input aria-label={`Prix ${l.article.code}`} inputMode="decimal" value={l.unitPrice} placeholder="0,00" onChange={(e) => setLines((ls) => ls.map((x, i) => (i === k ? { ...x, unitPrice: e.target.value } : x)))} /></TableCell>
                    <TableCell><Button variant="ghost" size="icon" className="size-8" aria-label={`Retirer ${l.article.code}`} onClick={() => setLines((ls) => ls.filter((_, i) => i !== k))}><Trash2 /></Button></TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Annuler</Button>
          <Button onClick={() => void save()} disabled={saving || invalid}>{saving && <Loader2 className="animate-spin" />} Enregistrer la commande</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
