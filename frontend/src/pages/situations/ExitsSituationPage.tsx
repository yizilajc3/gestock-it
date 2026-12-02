import { useCallback, useEffect, useMemo, useState } from 'react';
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
import { useOrgTree } from '@/hooks/useOrgTree';
import { useReferentialOptions } from '@/hooks/useReferentialOptions';
import { api, getErrorMessage } from '@/lib/api';
import { cn } from '@/lib/utils';
import { BudgetPill, Figure, PeriodFields, ViewTabs, currentExercise, fmtInt, frDateTime, periodText } from './common';

interface OrgRow { id: string; name: string; quantity: number; vouchers: number; articles: number; beneficiaries: number }
interface ExitsSituation {
  totals: { vouchers: number; lines: number; articles: number; beneficiaries: number; quantity: number };
  byArticle: { articleId: string; code: string; designation: string; category: string; unit: string; quantity: number; vouchers: number; beneficiaries: number }[];
  byDirection: OrgRow[];
  byService: OrgRow[];
  byBeneficiary: { beneficiaryId: string; matricule: string; name: string; service: string; quantity: number; vouchers: number; articles: number }[];
  lines: { movementId: string; number: string; date: string; beneficiary: string; matricule: string; direction: string; service: string; articleId: string; code: string; designation: string; unit: string; quantity: number; reason: string }[];
  truncated: boolean;
}

type View = 'articles' | 'directions' | 'services' | 'beneficiaries' | 'detail';
const ALL = 'TOUS';

/** Situation des sorties de l'espace : par article, direction, service, bénéficiaire et en détail. */
export function ExitsSituationPage() {
  const options = useReferentialOptions();
  const { tree } = useOrgTree(false);
  const [{ from, to }, setPeriod] = useState(currentExercise);
  const [category, setCategory] = useState(ALL);
  const [direction, setDirection] = useState(ALL);
  const [view, setView] = useState<View>('articles');
  const [data, setData] = useState<ExitsSituation | null>(null);
  const [loading, setLoading] = useState(true);

  const directions = useMemo(
    () => (tree ?? []).flatMap((d) => d.directions.map((x) => ({ id: x.id, name: x.name, department: d.name }))).sort((a, b) => a.name.localeCompare(b.name, 'fr')),
    [tree],
  );
  const params = {
    from: from || undefined, to: to || undefined,
    categoryId: category === ALL ? undefined : category,
    directionId: direction === ALL ? undefined : direction,
  };

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const { data } = await api.get<{ data: ExitsSituation }>('/situations/exits', { params });
      setData(data.data);
    } catch (e) {
      toast.error(getErrorMessage(e));
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [from, to, category, direction]);

  useEffect(() => { void load(); }, [load]);

  const t = data?.totals;
  const period = periodText(from, to);

  const orgTable = (rows: OrgRow[], label: string) => (
    <Table>
      <TableHeader>
        <TableRow className="bg-muted/40 hover:bg-muted/40">
          <TableHead className="pl-4">{label}</TableHead><TableHead className="text-right">Quantité sortie</TableHead>
          <TableHead className="text-right">Bons</TableHead><TableHead className="text-right">Articles différents</TableHead>
          <TableHead className="pr-4 text-right">Bénéficiaires</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((r) => (
          <TableRow key={r.id}>
            <TableCell className="pl-4 font-medium">{r.name}</TableCell>
            <TableCell className="text-right text-destructive tabular-nums">−{fmtInt(r.quantity)}</TableCell>
            <TableCell className="text-right tabular-nums">{r.vouchers}</TableCell>
            <TableCell className="text-right tabular-nums">{r.articles}</TableCell>
            <TableCell className="pr-4 text-right tabular-nums">{r.beneficiaries}</TableCell>
          </TableRow>
        ))}
        {!rows.length && <Empty colSpan={5} />}
      </TableBody>
      {t && rows.length > 0 && (
        <TableFooter>
          <TableRow className="font-semibold">
            <TableCell className="pl-4">Total</TableCell>
            <TableCell className="text-right text-destructive tabular-nums">−{fmtInt(t.quantity)}</TableCell>
            <TableCell className="text-right tabular-nums">{t.vouchers}</TableCell>
            <TableCell colSpan={2} />
          </TableRow>
        </TableFooter>
      )}
    </Table>
  );

  return (
    <>
      <PageHeader
        title="Situation des sorties"
        description={`Sorties validées ${period}, par article, direction, service et bénéficiaire. Bons annulés exclus.`}
        actions={
          <div className="flex gap-2 print:hidden">
            <Button variant="outline" onClick={() => void load()} disabled={loading}><RefreshCw className={cn(loading && 'animate-spin')} /> Actualiser</Button>
            <ExportMenu path="/reports/situations/exits" fileName="situation-des-sorties" params={params} />
            <Button variant="outline" onClick={() => window.print()}><Printer /> Imprimer</Button>
          </div>
        }
      />

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <BudgetPill />
        <span className="hidden text-sm print:inline">Situation des sorties, {period}</span>
      </div>

      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-4">
        <Figure label="Bons de sortie" value={t ? fmtInt(t.vouchers) : '…'} hint={t ? `${t.lines} ligne(s)` : undefined} />
        <Figure label="Quantité sortie" value={t ? fmtInt(t.quantity) : '…'} tone="destructive" />
        <Figure label="Articles différents" value={t ? fmtInt(t.articles) : '…'} />
        <Figure label="Bénéficiaires servis" value={t ? fmtInt(t.beneficiaries) : '…'} />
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
            <Select value={direction} onValueChange={setDirection}>
              <SelectTrigger className="w-72" aria-label="Direction"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL}>Toutes les directions</SelectItem>
                {directions.map((d) => <SelectItem key={d.id} value={d.id}>{d.name} <span className="text-muted-foreground">({d.department})</span></SelectItem>)}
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
            { value: 'directions', label: 'Par direction', count: data?.byDirection.length },
            { value: 'services', label: 'Par service', count: data?.byService.length },
            { value: 'beneficiaries', label: 'Par bénéficiaire', count: data?.byBeneficiary.length },
            { value: 'detail', label: 'Détail des sorties', count: data?.lines.length },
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
                  <TableHead className="text-right">Quantité sortie</TableHead><TableHead className="text-right">Bons</TableHead>
                  <TableHead className="pr-4 text-right">Bénéficiaires</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.byArticle.map((r) => (
                  <TableRow key={r.articleId}>
                    <TableCell className="pl-4 font-mono text-xs"><Link to={`/situations/fiche-stock/${r.articleId}`} className="hover:underline">{r.code}</Link></TableCell>
                    <TableCell className="font-medium">{r.designation}</TableCell>
                    <TableCell className="text-sm text-muted-foreground">{r.category}</TableCell>
                    <TableCell className="text-sm">{r.unit}</TableCell>
                    <TableCell className="text-right text-destructive tabular-nums">−{fmtInt(r.quantity)}</TableCell>
                    <TableCell className="text-right tabular-nums">{r.vouchers}</TableCell>
                    <TableCell className="pr-4 text-right tabular-nums">{r.beneficiaries}</TableCell>
                  </TableRow>
                ))}
                {!data.byArticle.length && <Empty colSpan={7} />}
              </TableBody>
              {t && data.byArticle.length > 0 && (
                <TableFooter>
                  <TableRow className="font-semibold">
                    <TableCell className="pl-4" colSpan={4}>Total ({t.articles} articles)</TableCell>
                    <TableCell className="text-right text-destructive tabular-nums">−{fmtInt(t.quantity)}</TableCell>
                    <TableCell className="text-right tabular-nums">{t.vouchers}</TableCell>
                    <TableCell className="pr-4 text-right tabular-nums">{t.beneficiaries}</TableCell>
                  </TableRow>
                </TableFooter>
              )}
            </Table>
          ) : data && view === 'directions' ? (
            orgTable(data.byDirection, 'Direction')
          ) : data && view === 'services' ? (
            orgTable(data.byService, 'Service')
          ) : data && view === 'beneficiaries' ? (
            <Table>
              <TableHeader>
                <TableRow className="bg-muted/40 hover:bg-muted/40">
                  <TableHead className="pl-4">Matricule</TableHead><TableHead>Bénéficiaire</TableHead><TableHead>Service</TableHead>
                  <TableHead className="text-right">Quantité reçue</TableHead><TableHead className="text-right">Bons</TableHead>
                  <TableHead className="pr-4 text-right">Articles différents</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.byBeneficiary.map((r) => (
                  <TableRow key={r.beneficiaryId}>
                    <TableCell className="pl-4 font-mono text-xs">{r.matricule}</TableCell>
                    <TableCell className="font-medium">{r.name}</TableCell>
                    <TableCell className="text-sm text-muted-foreground">{r.service}</TableCell>
                    <TableCell className="text-right tabular-nums">{fmtInt(r.quantity)}</TableCell>
                    <TableCell className="text-right tabular-nums">{r.vouchers}</TableCell>
                    <TableCell className="pr-4 text-right tabular-nums">{r.articles}</TableCell>
                  </TableRow>
                ))}
                {!data.byBeneficiary.length && <Empty colSpan={6} />}
              </TableBody>
            </Table>
          ) : data ? (
            <Table>
              <TableHeader>
                <TableRow className="bg-muted/40 hover:bg-muted/40">
                  <TableHead className="pl-4">Date</TableHead><TableHead>N° de bon</TableHead><TableHead>Destinataire</TableHead>
                  <TableHead>Service</TableHead><TableHead>Article</TableHead><TableHead className="text-right">Quantité</TableHead>
                  <TableHead className="pr-4">Motif</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.lines.map((l, i) => (
                  <TableRow key={`${l.movementId}-${l.articleId}-${i}`}>
                    <TableCell className="pl-4 text-sm whitespace-nowrap">{frDateTime(l.date)}</TableCell>
                    <TableCell className="font-mono text-xs"><Link to={`/mouvements/${l.movementId}`} className="hover:underline">{l.number}</Link></TableCell>
                    <TableCell className="text-sm">{l.beneficiary}{l.matricule && <span className="text-xs text-muted-foreground"> ({l.matricule})</span>}</TableCell>
                    <TableCell className="text-sm text-muted-foreground">{l.service}</TableCell>
                    <TableCell><span className="font-mono text-xs text-muted-foreground">{l.code}</span> {l.designation}</TableCell>
                    <TableCell className="text-right text-destructive tabular-nums">−{fmtInt(l.quantity)} <span className="text-xs text-muted-foreground">{l.unit}</span></TableCell>
                    <TableCell className="max-w-64 truncate pr-4 text-sm text-muted-foreground" title={l.reason}>{l.reason}</TableCell>
                  </TableRow>
                ))}
                {!data.lines.length && <Empty colSpan={7} />}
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
  return <TableRow><TableCell colSpan={colSpan} className="py-10 text-center text-muted-foreground">Aucune sortie sur cette période dans ce budget</TableCell></TableRow>;
}
