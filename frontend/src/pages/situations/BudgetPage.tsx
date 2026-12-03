import { useCallback, useEffect, useState } from 'react';
import { Loader2, Pencil, Wallet } from 'lucide-react';
import { toast } from 'sonner';
import { Can } from '@/components/auth/RouteGuards';
import { FormField } from '@/components/form/FormField';
import { PageHeader } from '@/components/PageHeader';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { useCurrentBudget } from '@/contexts/BudgetContext';
import { api, getErrorMessage } from '@/lib/api';
import { BUDGET_INFO } from '@/lib/budget';
import { cn } from '@/lib/utils';
import { BudgetPill, Figure, useExerciseYears } from './common';

interface Envelope {
  year: number;
  budget: string;
  envelope: { amount: number; note: string | null; updatedAt: string; updatedBy: { firstName: string; lastName: string } } | null;
  spent: number;
  remaining: number | null;
  rate: number | null;
  unpricedLines: number;
  bySupplier: { supplier: string; amount: number }[];
  byMonth: number[];
}

const money = (n: number | null | undefined) => (n === null || n === undefined ? '—' : n.toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
const MONTHS = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];

/**
 * Enveloppe budgétaire de l'exercice (dotation du BI ou du BE) face aux acquisitions
 * valorisées : bons d'entrée validés, quantité × prix unitaire.
 */
export function BudgetPage() {
  const budget = useCurrentBudget();
  const years = useExerciseYears();
  const [year, setYear] = useState(String(new Date().getFullYear()));
  const [data, setData] = useState<Envelope | null>(null);
  const [editing, setEditing] = useState(false);

  const load = useCallback(async () => {
    try {
      const { data: r } = await api.get<{ data: Envelope }>('/budget-envelopes', { params: { year } });
      setData(r.data);
    } catch (e) {
      toast.error(getErrorMessage(e));
    }
  }, [year]);
  useEffect(() => { void load(); }, [load]);

  const max = Math.max(1, ...(data?.byMonth ?? [0]));
  const over = data?.remaining !== null && data?.remaining !== undefined && data.remaining < 0;

  return (
    <>
      <PageHeader
        title="Budget : dotation et dépenses"
        description="Dotation de l'exercice pour l'espace courant, comparée aux acquisitions valorisées (bons d'entrée validés, quantité × prix unitaire)."
        actions={
          <>
            <Select value={year} onValueChange={setYear}>
              <SelectTrigger className="w-36" aria-label="Exercice"><SelectValue /></SelectTrigger>
              <SelectContent>{[...new Set([String(new Date().getFullYear()), ...years.map(String)])].map((y) => <SelectItem key={y} value={y}>Exercice {y}</SelectItem>)}</SelectContent>
            </Select>
            <Can permission="allocations.manage"><Button onClick={() => setEditing(true)} disabled={!data}><Pencil /> Fixer la dotation</Button></Can>
          </>
        }
      />
      <div className="mb-4"><BudgetPill /></div>

      {!data ? <Skeleton className="h-64" /> : (
        <>
          <div className="mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Figure label={`Dotation ${data.year}`} value={data.envelope ? money(data.envelope.amount) : 'Non fixée'} hint={data.envelope ? `par ${data.envelope.updatedBy.firstName} ${data.envelope.updatedBy.lastName}` : undefined} />
            <Figure label="Dépensé (acquisitions)" value={money(data.spent)} />
            <Figure label="Reste" value={money(data.remaining)} tone={over ? 'destructive' : 'success'} hint={over ? 'Dépassement de la dotation' : undefined} />
            <Figure label="Taux de consommation" value={data.rate === null ? '—' : `${data.rate.toLocaleString('fr-FR')} %`} />
          </div>
          {data.envelope && (
            <div className="mb-4 h-3 overflow-hidden rounded-full bg-muted" role="img" aria-label={`${data.rate ?? 0} % de la dotation consommée`}>
              <div className={cn('h-full rounded-full', over ? 'bg-destructive' : 'bg-primary')} style={{ width: `${Math.min(100, data.rate ?? 0)}%` }} />
            </div>
          )}
          {data.unpricedLines > 0 && (
            <p className="mb-4 text-sm text-warning">{data.unpricedLines} ligne(s) d'entrée de l'exercice sans prix : elles ne sont pas comptées dans les dépenses.</p>
          )}

          <div className="grid gap-4 lg:grid-cols-2">
            <Card>
              <CardHeader><CardTitle className="flex items-center gap-2"><Wallet className="size-4" /> Dépenses par mois</CardTitle></CardHeader>
              <CardContent>
                <div className="flex h-40 items-end gap-1.5">
                  {data.byMonth.map((v, k) => (
                    <div key={k} className="flex flex-1 flex-col items-center gap-1" title={`${MONTHS[k]} : ${money(v)}`}>
                      <div className={cn('w-full rounded-t', BUDGET_INFO[budget] ? 'bg-primary/70' : 'bg-primary')} style={{ height: `${(v / max) * 100}%`, minHeight: v ? 2 : 0 }} />
                      <span className="text-[10px] text-muted-foreground">{MONTHS[k]}</span>
                    </div>
                  ))}
                </div>
              </CardContent>
            </Card>
            <Card>
              <CardHeader><CardTitle>Dépenses par fournisseur</CardTitle></CardHeader>
              <CardContent>
                {data.bySupplier.length === 0 ? <p className="text-sm text-muted-foreground">Aucune acquisition chiffrée sur l'exercice.</p> : (
                  <ul className="space-y-2">
                    {data.bySupplier.map((s) => (
                      <li key={s.supplier} className="flex items-center gap-3 text-sm">
                        <span className="min-w-0 flex-1 truncate">{s.supplier}</span>
                        <span className="tabular-nums">{money(s.amount)}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </CardContent>
            </Card>
          </div>
          {data.envelope?.note && <p className="mt-4 text-sm text-muted-foreground">Note : {data.envelope.note}</p>}
        </>
      )}

      <EnvelopeDialog open={editing} onOpenChange={setEditing} year={Number(year)} budget={budget} current={data?.envelope ?? null} onSaved={() => void load()} />
    </>
  );
}

function EnvelopeDialog({ open, onOpenChange, year, budget, current, onSaved }: {
  open: boolean; onOpenChange: (o: boolean) => void; year: number; budget: string; current: Envelope['envelope']; onSaved: () => void;
}) {
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  useEffect(() => { if (open) { setAmount(current ? String(current.amount) : ''); setNote(current?.note ?? ''); } }, [open, current]);
  async function save() {
    setSaving(true);
    try {
      await api.put('/budget-envelopes', { year, budget, amount: Number(amount.replace(',', '.')), note });
      toast.success(`Dotation ${year} enregistrée`);
      onSaved();
      onOpenChange(false);
    } catch (e) {
      toast.error(getErrorMessage(e));
    } finally {
      setSaving(false);
    }
  }
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Dotation {year}</DialogTitle>
          <DialogDescription>Montant alloué à l'espace courant pour l'exercice. Chaque modification est tracée dans l'audit.</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <FormField id="env-amount" label="Montant" required>
            <Input id="env-amount" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="Ex. 25000" />
          </FormField>
          <FormField id="env-note" label="Note">
            <Input id="env-note" value={note} maxLength={1000} onChange={(e) => setNote(e.target.value)} placeholder="Ex. budget voté le 15/01" />
          </FormField>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Annuler</Button>
          <Button onClick={() => void save()} disabled={saving || !/^\d+([.,]\d{1,2})?$/.test(amount.trim())}>{saving && <Loader2 className="animate-spin" />} Enregistrer</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
