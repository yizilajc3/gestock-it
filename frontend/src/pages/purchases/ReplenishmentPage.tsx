import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { RefreshCw, ShoppingCart } from 'lucide-react';
import { toast } from 'sonner';
import { Can } from '@/components/auth/RouteGuards';
import { PageHeader } from '@/components/PageHeader';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { useCurrentBudget } from '@/contexts/BudgetContext';
import { api, getErrorMessage } from '@/lib/api';
import { cn } from '@/lib/utils';
import { BudgetPill } from '@/pages/situations/common';
import { OrderFormDialog, type DraftLine } from './PurchaseOrdersPage';
import { money } from './purchases';

interface Suggestion {
  articleId: string; code: string; designation: string; unit: string;
  available: number; minThreshold: number; onOrder: number; planRemaining: number; suggested: number;
  reason: 'RUPTURE' | 'SEUIL' | 'PLAN'; supplier: { id: string; name: string } | null; unitCost: number | null;
}
const REASONS = { RUPTURE: { label: 'Rupture', cls: 'text-destructive' }, SEUIL: { label: 'Sous le seuil', cls: 'text-warning' }, PLAN: { label: "Plan d'affectation", cls: 'text-primary' } };

/**
 * Réapprovisionnement : articles en rupture, sous leur seuil ou insuffisants pour le plan
 * d'affectation, déduction faite des commandes en cours. On coche, on ajuste, on commande.
 */
export function ReplenishmentPage() {
  const budget = useCurrentBudget();
  const navigate = useNavigate();
  const [rows, setRows] = useState<Suggestion[] | null>(null);
  const [picked, setPicked] = useState<Record<string, string>>({});
  const [ordering, setOrdering] = useState<{ supplierId?: string; lines: DraftLine[] } | null>(null);

  const load = useCallback(async () => {
    try {
      const { data } = await api.get<{ data: Suggestion[] }>('/purchase-orders/replenishment', { params: { budget } });
      setRows(data.data);
      setPicked({});
    } catch (e) {
      toast.error(getErrorMessage(e));
    }
  }, [budget]);
  useEffect(() => { void load(); }, [load]);

  const selected = useMemo(() => (rows ?? []).filter((r) => picked[r.articleId] !== undefined), [rows, picked]);
  const suppliers = [...new Set(selected.map((r) => r.supplier?.id ?? ''))];

  function order() {
    // Une commande par fournisseur : on commande ceux du premier fournisseur sélectionné
    const supplierId = suppliers[0] || undefined;
    const lines = selected.filter((r) => (r.supplier?.id ?? '') === (supplierId ?? ''))
      .map((r) => ({ article: { id: r.articleId, code: r.code, designation: r.designation, unit: r.unit }, quantity: picked[r.articleId] || String(r.suggested), unitPrice: r.unitCost === null ? '' : String(r.unitCost).replace('.', ',') }));
    if (suppliers.length > 1) toast.info('Les articles de plusieurs fournisseurs sont sélectionnés : une commande est préparée pour le premier fournisseur.');
    setOrdering({ supplierId, lines });
  }

  return (
    <>
      <PageHeader
        title="Réapprovisionnement"
        description="Articles à commander : en rupture, sous le seuil minimum ou insuffisants pour le plan d'affectation de l'exercice, déduction faite des commandes en cours."
        actions={
          <>
            <Button variant="outline" onClick={() => void load()}><RefreshCw /> Actualiser</Button>
            <Can permission="entries.create"><Button disabled={!selected.length} onClick={order}><ShoppingCart /> Commander ({selected.length})</Button></Can>
          </>
        }
      />
      <div className="mb-4"><BudgetPill /></div>
      <Card className="gap-0 overflow-hidden py-0">
        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow className="bg-muted/40 hover:bg-muted/40">
                <TableHead className="w-10 pl-4"><span className="sr-only">Choisir</span></TableHead>
                <TableHead>Article</TableHead><TableHead>Motif</TableHead><TableHead className="text-right">Disponible</TableHead>
                <TableHead className="text-right">Seuil</TableHead><TableHead className="text-right">Plan restant</TableHead><TableHead className="text-right">Déjà commandé</TableHead>
                <TableHead className="w-28">À commander</TableHead><TableHead>Fournisseur habituel</TableHead><TableHead className="pr-4 text-right">Coût moyen</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {!rows ? <TableRow><TableCell colSpan={10} className="pl-4"><Skeleton className="h-24 w-full" /></TableCell></TableRow>
                : rows.map((r) => {
                    const on = picked[r.articleId] !== undefined;
                    return (
                      <TableRow key={r.articleId} className={cn(on && 'bg-primary/5')}>
                        <TableCell className="pl-4">
                          <input type="checkbox" className="size-4" aria-label={`Commander ${r.code}`} checked={on}
                            onChange={() => setPicked((p) => { const n = { ...p }; if (on) delete n[r.articleId]; else n[r.articleId] = String(r.suggested); return n; })} />
                        </TableCell>
                        <TableCell><div className="font-medium">{r.designation}</div><div className="font-mono text-xs text-muted-foreground">{r.code}</div></TableCell>
                        <TableCell className={cn('text-sm', REASONS[r.reason].cls)}>{REASONS[r.reason].label}</TableCell>
                        <TableCell className="text-right tabular-nums">{r.available} <span className="text-xs text-muted-foreground">{r.unit}</span></TableCell>
                        <TableCell className="text-right tabular-nums text-muted-foreground">{r.minThreshold}</TableCell>
                        <TableCell className="text-right tabular-nums">{r.planRemaining || '—'}</TableCell>
                        <TableCell className="text-right tabular-nums">{r.onOrder || '—'}</TableCell>
                        <TableCell>
                          <Input aria-label={`Quantité à commander ${r.code}`} inputMode="numeric" value={on ? picked[r.articleId] : String(r.suggested)} disabled={!on}
                            onChange={(e) => setPicked((p) => ({ ...p, [r.articleId]: e.target.value }))} />
                        </TableCell>
                        <TableCell className="text-sm text-muted-foreground">{r.supplier?.name ?? '—'}</TableCell>
                        <TableCell className="pr-4 text-right tabular-nums">{money(r.unitCost)}</TableCell>
                      </TableRow>
                    );
                  })}
              {rows && rows.length === 0 && <TableRow><TableCell colSpan={10} className="py-12 text-center text-muted-foreground">Rien à commander : le stock couvre les seuils et le plan d'affectation.</TableCell></TableRow>}
            </TableBody>
          </Table>
        </div>
      </Card>
      <OrderFormDialog open={!!ordering} onOpenChange={(o) => !o && setOrdering(null)} initial={ordering ?? undefined} onSaved={(id) => navigate(`/commandes/${id}`)} />
    </>
  );
}
