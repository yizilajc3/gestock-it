import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Printer, RefreshCw } from 'lucide-react';
import { toast } from 'sonner';
import { ExportMenu } from '@/components/data/ExportMenu';
import { PageHeader } from '@/components/PageHeader';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { useReferentialOptions } from '@/hooks/useReferentialOptions';
import { api, getErrorMessage } from '@/lib/api';
import { cn } from '@/lib/utils';
import { BudgetPill, Figure, PeriodFields, ViewTabs, currentExercise, fmtInt, fmtMoney, frDateTime, periodText } from './common';

interface EntriesSituation {
  totals: { vouchers: number; lines: number; articles: number; suppliers: number; quantity: number; amount: number | null; unpricedLines: number };
  byArticle: { articleId: string; code: string; designation: string; category: string; unit: string; quantity: number; vouchers: number; amount: number | null; unpriced: number; averagePrice: number | null }[];
  bySupplier: { supplierId: string; supplier: string; quantity: number; vouchers: number; articles: number; amount: number | null; unpriced: number }[];
  lines: { movementId: string; number: string; date: string; supplier: string; invoice: string; articleId: string; code: string; designation: string; unit: string; quantity: number; unitPrice: number | null; amount: number | null }[];
  truncated: boolean;
}

type View = 'articles' | 'suppliers' | 'detail';
const ALL = 'TOUS';

/** Situation des entrées de l'espace : réceptions de la période par article, par fournisseur et en détail. */
export function EntriesSituationPage() {
  const options = useReferentialOptions();
  const [{ from, to }, setPeriod] = useState(currentExercise);
  const [category, setCategory] = useState(ALL);
  const [supplier, setSupplier] = useState(ALL);
  const [view, setView] = useState<View>('articles');
  const [data, setData] = useState<EntriesSituation | null>(null);
  const [loading, setLoading] = useState(true);

  const params = {
    from: from || undefined, to: to || undefined,
    categoryId: category === ALL ? undefined : category,
    supplierId: supplier === ALL ? undefined : supplier,
  };

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const { data } = await api.get<{ data: EntriesSituation }>('/situations/entries', { params });
      setData(data.data);
    } catch (e) {
      toast.error(getErrorMessage(e));
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [from, to, category, supplier]);

  useEffect(() => { void load(); }, [load]);

  const t = data?.totals;
  const period = periodText(from, to);

  return (
    <>
      <PageHeader
        title="Situation des entrées"
        description={`Réceptions validées ${period}, par article et par fournisseur. Bons annulés exclus.`}
        actions={
          <div className="flex gap-2 print:hidden">
            <Button variant="outline" onClick={() => void load()} disabled={loading}><RefreshCw className={cn(loading && 'animate-spin')} /> Actualiser</Button>
            <ExportMenu path="/reports/situations/entries" fileName="situation-des-entrees" params={params} />
            <Button variant="outline" onClick={() => window.print()}><Printer /> Imprimer</Button>
          </div>
        }
      />

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <BudgetPill />
        <span className="hidden text-sm print:inline">Situation des entrées, {period}</span>
      </div>

      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-4">
        <Figure label="Bons d'entrée" value={t ? fmtInt(t.vouchers) : '…'} hint={t ? `${t.lines} ligne(s)` : undefined} />
        <Figure label="Quantité reçue" value={t ? fmtInt(t.quantity) : '…'} tone="success" hint={t ? `${t.articles} article(s) différent(s)` : undefined} />
        <Figure label="Fournisseurs" value={t ? fmtInt(t.suppliers) : '…'} />
        <Figure
          label="Montant des réceptions"
          value={t ? fmtMoney(t.amount) : '…'}
          hint={t?.unpricedLines ? `${t.unpricedLines} ligne(s) sans prix non comptée(s)` : t ? 'Toutes les lignes ont un prix' : undefined}
        />
      </div>

      <Card className="gap-0 overflow-hidden py-0 print:border-0 print:shadow-none">
        <div className="space-y-2 border-b p-3 print:hidden">
          <div className="flex flex-wrap gap-2">
            <Select value={category} onValueChange={setCategory}>
              <SelectTrigger className="w-56" aria-label="Catégorie"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL}>Toutes les catégories</SelectItem>
                {options?.categories.map((c) => <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>)}
              </SelectContent>
            </Select>
            <Select value={supplier} onValueChange={setSupplier}>
              <SelectTrigger className="w-64" aria-label="Fournisseur"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL}>Tous les fournisseurs</SelectItem>
                {options?.suppliers.map((s) => <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <PeriodFields from={from} to={to} onChange={(f, tt) => setPeriod({ from: f, to: tt })} />
        </div>

        <ViewTabs
          value={view}
          onChange={setView}
          tabs={[
            { value: 'articles', label: 'Par article', count: data?.byArticle.length },
            { value: 'suppliers', label: 'Par fournisseur', count: data?.bySupplier.length },
            { value: 'detail', label: 'Détail des réceptions', count: data?.lines.length },
          ]}
        />

        <div className="overflow-x-auto">
          {loading && !data ? (
            <div className="space-y-2 p-4">{Array.from({ length: 6 }, (_, i) => <Skeleton key={i} className="h-6 w-full" />)}</div>
          ) : data && view === 'articles' ? (
            <Table>
              <TableHeader>
                <TableRow className="bg-muted/40 hover:bg-muted/40">
                  <TableHead className="pl-4">Code</TableHead><TableHead>Article</TableHead><TableHead>Catégorie</TableHead><TableHead>Unité</TableHead>
                  <TableHead className="text-right">Quantité reçue</TableHead><TableHead className="text-right">Bons</TableHead>
                  <TableHead className="text-right">Prix moyen</TableHead><TableHead className="pr-4 text-right">Montant</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.byArticle.map((r) => (
                  <TableRow key={r.articleId}>
                    <TableCell className="pl-4 font-mono text-xs"><Link to={`/situations/fiche-stock/${r.articleId}`} className="hover:underline">{r.code}</Link></TableCell>
                    <TableCell className="font-medium">{r.designation}</TableCell>
                    <TableCell className="text-sm text-muted-foreground">{r.category}</TableCell>
                    <TableCell className="text-sm">{r.unit}</TableCell>
                    <TableCell className="text-right text-success tabular-nums">+{fmtInt(r.quantity)}</TableCell>
                    <TableCell className="text-right tabular-nums">{r.vouchers}</TableCell>
                    <TableCell className="text-right tabular-nums">{fmtMoney(r.averagePrice)}</TableCell>
                    <TableCell className="pr-4 text-right tabular-nums">{fmtMoney(r.amount)}{r.unpriced > 0 && r.amount !== null && <span className="text-muted-foreground"> *</span>}</TableCell>
                  </TableRow>
                ))}
                {!data.byArticle.length && <Empty colSpan={8} />}
              </TableBody>
              {t && data.byArticle.length > 0 && (
                <TableFooter>
                  <TableRow className="font-semibold">
                    <TableCell className="pl-4" colSpan={4}>Total ({t.articles} articles)</TableCell>
                    <TableCell className="text-right text-success tabular-nums">+{fmtInt(t.quantity)}</TableCell>
                    <TableCell className="text-right tabular-nums">{t.vouchers}</TableCell>
                    <TableCell />
                    <TableCell className="pr-4 text-right tabular-nums">{fmtMoney(t.amount)}</TableCell>
                  </TableRow>
                </TableFooter>
              )}
            </Table>
          ) : data && view === 'suppliers' ? (
            <Table>
              <TableHeader>
                <TableRow className="bg-muted/40 hover:bg-muted/40">
                  <TableHead className="pl-4">Fournisseur</TableHead><TableHead className="text-right">Bons</TableHead>
                  <TableHead className="text-right">Articles différents</TableHead><TableHead className="text-right">Quantité reçue</TableHead>
                  <TableHead className="pr-4 text-right">Montant</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.bySupplier.map((r) => (
                  <TableRow key={r.supplierId}>
                    <TableCell className="pl-4 font-medium">{r.supplier}</TableCell>
                    <TableCell className="text-right tabular-nums">{r.vouchers}</TableCell>
                    <TableCell className="text-right tabular-nums">{r.articles}</TableCell>
                    <TableCell className="text-right text-success tabular-nums">+{fmtInt(r.quantity)}</TableCell>
                    <TableCell className="pr-4 text-right tabular-nums">{fmtMoney(r.amount)}</TableCell>
                  </TableRow>
                ))}
                {!data.bySupplier.length && <Empty colSpan={5} />}
              </TableBody>
              {t && data.bySupplier.length > 0 && (
                <TableFooter>
                  <TableRow className="font-semibold">
                    <TableCell className="pl-4">Total ({t.suppliers} fournisseurs)</TableCell>
                    <TableCell className="text-right tabular-nums">{t.vouchers}</TableCell><TableCell />
                    <TableCell className="text-right text-success tabular-nums">+{fmtInt(t.quantity)}</TableCell>
                    <TableCell className="pr-4 text-right tabular-nums">{fmtMoney(t.amount)}</TableCell>
                  </TableRow>
                </TableFooter>
              )}
            </Table>
          ) : data ? (
            <Table>
              <TableHeader>
                <TableRow className="bg-muted/40 hover:bg-muted/40">
                  <TableHead className="pl-4">Date</TableHead><TableHead>N° de bon</TableHead><TableHead>Fournisseur</TableHead><TableHead>Facture</TableHead>
                  <TableHead>Article</TableHead><TableHead className="text-right">Quantité</TableHead><TableHead className="text-right">P.U.</TableHead>
                  <TableHead className="pr-4 text-right">Montant</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.lines.map((l, i) => (
                  <TableRow key={`${l.movementId}-${l.articleId}-${i}`}>
                    <TableCell className="pl-4 text-sm whitespace-nowrap">{frDateTime(l.date)}</TableCell>
                    <TableCell className="font-mono text-xs"><Link to={`/mouvements/${l.movementId}`} className="hover:underline">{l.number}</Link></TableCell>
                    <TableCell className="text-sm">{l.supplier}</TableCell>
                    <TableCell className="text-sm text-muted-foreground">{l.invoice || '—'}</TableCell>
                    <TableCell><span className="font-mono text-xs text-muted-foreground">{l.code}</span> {l.designation}</TableCell>
                    <TableCell className="text-right text-success tabular-nums">+{fmtInt(l.quantity)} <span className="text-xs text-muted-foreground">{l.unit}</span></TableCell>
                    <TableCell className="text-right tabular-nums">{fmtMoney(l.unitPrice)}</TableCell>
                    <TableCell className="pr-4 text-right tabular-nums">{fmtMoney(l.amount)}</TableCell>
                  </TableRow>
                ))}
                {!data.lines.length && <Empty colSpan={8} />}
              </TableBody>
            </Table>
          ) : null}
        </div>
        {data?.truncated && <p className="border-t p-3 text-xs text-muted-foreground">Détail limité aux 20 000 premières lignes ; les synthèses restent complètes. Réduisez la période pour tout afficher.</p>}
      </Card>
    </>
  );
}

function Empty({ colSpan }: { colSpan: number }) {
  return <TableRow><TableCell colSpan={colSpan} className="py-10 text-center text-muted-foreground">Aucune entrée sur cette période dans ce budget</TableCell></TableRow>;
}
