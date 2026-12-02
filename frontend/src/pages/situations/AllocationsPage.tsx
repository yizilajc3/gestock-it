import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ChevronDown, ChevronRight, Loader2, PackageCheck, Pencil, Plus, Printer, RefreshCw, Trash2, X } from 'lucide-react';
import { toast } from 'sonner';
import { Can } from '@/components/auth/RouteGuards';
import { ConfirmDialog } from '@/components/data/ConfirmDialog';
import { ExportMenu } from '@/components/data/ExportMenu';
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
import { useOrgTree } from '@/hooks/useOrgTree';
import { api, getErrorMessage } from '@/lib/api';
import { BUDGET_INFO } from '@/lib/budget';
import { cn } from '@/lib/utils';
import type { Article } from '@/types/stock';
import { BudgetPill, Figure, fmtInt, useExerciseYears } from './common';

interface Line {
  id: string; year: number; observation: string | null; articleId: string; code: string; designation: string; unit: string;
  articleActive: boolean; directionId: string; direction: string; planned: number; done: number; vouchers: number;
  remaining: number; excess: number; rate: number | null;
}
interface OutLine { articleId: string; code: string; designation: string; unit: string; directionId: string; direction: string; done: number; vouchers: number }
interface Summary { planned: number; done: number; covered: number; remaining: number; outOfPlan: number; lines: number; linesCompleted: number; rate: number | null }
interface Indicator {
  year: number;
  totals: Summary & { directions: number };
  byDirection: (Summary & { directionId: string; name: string; department: string; items: Line[]; outOfPlanItems: OutLine[] })[];
}

const ALL = 'TOUTES';
const pct = (r: number | null) => (r === null ? '—' : `${r.toLocaleString('fr-FR')} %`);
/** Couleur du taux : vert dès 100 %, orange à partir de 50 %, rouge en dessous */
const tone = (r: number | null) => (r === null ? 'bg-muted-foreground/40' : r >= 100 ? 'bg-success' : r >= 50 ? 'bg-warning' : 'bg-destructive');

function Progress({ rate, className }: { rate: number | null; className?: string }) {
  return (
    <div className={cn('h-2 w-full overflow-hidden rounded-full bg-muted', className)} role="progressbar" aria-valuenow={rate ?? 0} aria-valuemin={0} aria-valuemax={100}>
      <div className={cn('h-full rounded-full transition-[width]', tone(rate))} style={{ width: `${Math.min(100, rate ?? 0)}%` }} />
    </div>
  );
}

/**
 * Indicateur des affectations de l'espace : PRÉVU (plan saisi par direction pour l'exercice)
 * face au FAIT (sorties validées vers la direction). Le taux de réalisation plafonne chaque
 * ligne à son prévu : un dépassement ne compense pas un retard.
 */
export function AllocationsPage() {
  const budget = useCurrentBudget();
  const years = useExerciseYears();
  const { tree } = useOrgTree();
  const thisYear = new Date().getFullYear();
  const yearOptions = useMemo(() => [...new Set([thisYear + 1, ...years])].sort((a, b) => b - a), [years, thisYear]);
  const [year, setYear] = useState(String(thisYear));
  const [direction, setDirection] = useState(ALL);
  const [data, setData] = useState<Indicator | null>(null);
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<Line | null>(null);
  const [removing, setRemoving] = useState<Line | null>(null);

  const directions = useMemo(
    () => (tree ?? []).flatMap((d) => d.directions.map((x) => ({ id: x.id, name: x.name, department: d.name }))).sort((a, b) => a.name.localeCompare(b.name, 'fr')),
    [tree],
  );
  const params = { year, directionId: direction === ALL ? undefined : direction };

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const { data } = await api.get<{ data: Indicator }>('/allocations', { params });
      setData(data.data);
    } catch (e) {
      toast.error(getErrorMessage(e));
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [year, direction]);
  useEffect(() => { void load(); }, [load]);

  const t = data?.totals;

  return (
    <>
      <PageHeader
        title="Affectations : prévu et fait"
        description="Le plan fixe, pour l'exercice, les quantités prévues par direction. Le fait correspond aux sorties validées vers chaque direction (agents, services, lieux), moins les équipements restitués en stock. Le bouton « Affecter » d'une ligne ouvre le bon de sortie pré-rempli."
        actions={
          <div className="flex gap-2 print:hidden">
            <Button variant="outline" onClick={() => void load()} disabled={loading}><RefreshCw className={cn(loading && 'animate-spin')} /> Actualiser</Button>
            <ExportMenu path="/reports/allocations" fileName="affectations" params={params} />
            <Button variant="outline" onClick={() => window.print()}><Printer /> Imprimer</Button>
            <Can permission="allocations.manage">
              <Button onClick={() => setAdding(true)}><Plus /> Ajouter au plan</Button>
            </Can>
          </div>
        }
      />

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <BudgetPill />
        <span className="text-sm text-muted-foreground">Exercice</span>
        <Select value={year} onValueChange={setYear}>
          <SelectTrigger className="w-32" aria-label="Exercice"><SelectValue /></SelectTrigger>
          <SelectContent>{yearOptions.map((y) => <SelectItem key={y} value={String(y)}>{y}</SelectItem>)}</SelectContent>
        </Select>
        <Select value={direction} onValueChange={setDirection}>
          <SelectTrigger className="w-72" aria-label="Direction"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>Toutes les directions</SelectItem>
            {directions.map((d) => <SelectItem key={d.id} value={d.id}>{d.name}</SelectItem>)}
          </SelectContent>
        </Select>
      </div>

      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-5">
        <div className="col-span-2 rounded-lg border bg-card px-4 py-3 lg:col-span-1">
          <div className="text-xs text-muted-foreground">Taux de réalisation</div>
          <div className="mt-0.5 text-2xl font-semibold tabular-nums">{t ? pct(t.rate) : '…'}</div>
          <Progress rate={t?.rate ?? null} className="mt-2" />
          {t && t.lines > 0 && <div className="mt-1 text-[11px] text-muted-foreground">{t.linesCompleted} ligne(s) sur {t.lines} entièrement servie(s)</div>}
        </div>
        <Figure label="Prévu" value={t ? fmtInt(t.planned) : '…'} hint={data ? `${data.byDirection.filter((d) => d.lines > 0).length} direction(s) au plan` : undefined} />
        <Figure label="Fait" value={t ? fmtInt(t.done) : '…'} tone="success" hint="sorties validées sur le plan" />
        <Figure label="Reste à affecter" value={t ? fmtInt(t.remaining) : '…'} />
        <Figure label="Hors plan" value={t ? fmtInt(t.outOfPlan) : '…'} hint="sorties non prévues" />
      </div>

      {loading && !data ? (
        <Card className="space-y-2 p-4">{Array.from({ length: 5 }, (_, i) => <Skeleton key={i} className="h-8 w-full" />)}</Card>
      ) : data && data.totals.lines === 0 ? (
        <Card className="items-center gap-2 py-14 text-center text-muted-foreground">
          <p>Aucun plan d'affectation pour l'exercice {year} dans le {BUDGET_INFO[budget].label.toLowerCase()}.</p>
          {data.totals.outOfPlan > 0 && <p className="text-sm">{fmtInt(data.totals.outOfPlan)} unité(s) déjà sorties vers les directions seront rapprochées du plan dès sa saisie.</p>}
          <Can permission="allocations.manage"><Button variant="outline" onClick={() => setAdding(true)}><Plus /> Ajouter une première ligne</Button></Can>
        </Card>
      ) : data ? (
        <div className="space-y-3">
          {data.byDirection.map((d) => {
            const expanded = open[d.directionId] ?? data.byDirection.length <= 3;
            return (
              <Card key={d.directionId} className="gap-0 overflow-hidden py-0 print:break-inside-avoid">
                <button
                  type="button"
                  className="grid w-full grid-cols-[20px_minmax(0,1fr)] items-center gap-x-3 gap-y-2 p-4 text-left hover:bg-muted/40 xl:grid-cols-[20px_minmax(0,1.4fr)_minmax(160px,1fr)_repeat(4,76px)]"
                  onClick={() => setOpen((o) => ({ ...o, [d.directionId]: !expanded }))}
                  aria-expanded={expanded}
                >
                  {expanded ? <ChevronDown className="size-4 text-muted-foreground" /> : <ChevronRight className="size-4 text-muted-foreground" />}
                  <span>
                    <span className="block font-medium">{d.name}</span>
                    <span className="block text-xs text-muted-foreground">{d.department}</span>
                    <span className="mt-1 block text-xs text-muted-foreground xl:hidden">
                      Prévu {fmtInt(d.planned)} · fait {fmtInt(d.done)} · reste {fmtInt(d.remaining)}{d.outOfPlan ? ` · hors plan ${fmtInt(d.outOfPlan)}` : ''}
                    </span>
                  </span>
                  <span className="col-start-2 flex items-center gap-2 xl:col-start-auto">
                    <Progress rate={d.rate} className="min-w-0 flex-1" />
                    <span className="w-16 shrink-0 text-right text-sm font-semibold tabular-nums">{pct(d.rate)}</span>
                  </span>
                  <Stat label="Prévu" value={d.planned} />
                  <Stat label="Fait" value={d.done} className="text-success" />
                  <Stat label="Reste" value={d.remaining} />
                  <Stat label="Hors plan" value={d.outOfPlan} className="text-muted-foreground" />
                </button>
                {expanded && (
                  <div className="overflow-x-auto border-t">
                    <Table>
                      <TableHeader>
                        <TableRow className="bg-muted/40 hover:bg-muted/40">
                          <TableHead className="pl-4">Article</TableHead><TableHead className="text-right">Prévu</TableHead>
                          <TableHead className="text-right">Fait</TableHead><TableHead className="text-right">Reste</TableHead>
                          <TableHead className="w-48">Réalisation</TableHead><TableHead>Observation</TableHead>
                          <TableHead className="w-40 pr-4 print:hidden"><span className="sr-only">Actions</span></TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {d.items.map((l) => (
                          <TableRow key={l.id}>
                            <TableCell className="pl-4">
                              <Link to={`/situations/fiche-stock/${l.articleId}`} className="font-mono text-xs text-muted-foreground hover:underline">{l.code}</Link>{' '}
                              <span className="font-medium">{l.designation}</span>
                              {!l.articleActive && <span className="ml-1 text-xs text-muted-foreground">(désactivé)</span>}
                            </TableCell>
                            <TableCell className="text-right tabular-nums">{fmtInt(l.planned)} <span className="text-xs text-muted-foreground">{l.unit}</span></TableCell>
                            <TableCell className="text-right text-success tabular-nums">
                              {fmtInt(l.done)}
                              {l.excess > 0 && <span className="ml-1 text-xs text-warning">(+{l.excess})</span>}
                            </TableCell>
                            <TableCell className="text-right tabular-nums">{fmtInt(l.remaining)}</TableCell>
                            <TableCell><div className="flex min-w-36 items-center gap-2"><Progress rate={l.rate} className="min-w-0 flex-1" /><span className="w-14 shrink-0 text-right text-xs tabular-nums">{pct(l.rate)}</span></div></TableCell>
                            <TableCell className="max-w-56 truncate text-sm text-muted-foreground" title={l.observation ?? ''}>{l.observation}</TableCell>
                            <TableCell className="pr-4 print:hidden">
                              <div className="flex items-center justify-end gap-1">
                                {l.remaining > 0 && l.articleActive && (
                                  <Can permission="exits.create">
                                    <Button asChild variant="outline" size="sm" className="h-8">
                                      <Link
                                        to={`/sorties/nouvelle?article=${l.articleId}&direction=${l.directionId}&quantite=${l.remaining}&exercice=${l.year}`}
                                        aria-label={`Affecter ${l.code} à ${l.direction}`}
                                      >
                                        <PackageCheck /> Affecter
                                      </Link>
                                    </Button>
                                  </Can>
                                )}
                                <Can permission="allocations.manage">
                                  <Button variant="ghost" size="icon" className="size-8" aria-label={`Modifier ${l.code}`} onClick={() => setEditing(l)}><Pencil /></Button>
                                  <Button variant="ghost" size="icon" className="size-8 text-destructive" aria-label={`Retirer ${l.code}`} onClick={() => setRemoving(l)}><Trash2 /></Button>
                                </Can>
                              </div>
                            </TableCell>
                          </TableRow>
                        ))}
                        {d.outOfPlanItems.map((o) => (
                          <TableRow key={`hors-${o.articleId}`} className="text-muted-foreground">
                            <TableCell className="pl-4"><span className="font-mono text-xs">{o.code}</span> {o.designation} <span className="ml-1 rounded bg-muted px-1.5 py-0.5 text-[11px]">hors plan</span></TableCell>
                            <TableCell className="text-right">—</TableCell>
                            <TableCell className="text-right tabular-nums">{fmtInt(o.done)} <span className="text-xs">{o.unit}</span></TableCell>
                            <TableCell colSpan={4} className="text-xs">{o.vouchers} bon(s) de sortie sans ligne prévue</TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>
                )}
              </Card>
            );
          })}
        </div>
      ) : null}

      <AddDialog open={adding} onOpenChange={setAdding} year={Number(year)} directions={directions} defaultDirection={direction === ALL ? '' : direction} onSaved={() => void load()} />
      <EditDialog line={editing} onOpenChange={(o) => !o && setEditing(null)} onSaved={() => void load()} />
      <ConfirmDialog
        open={!!removing}
        onOpenChange={(o) => !o && setRemoving(null)}
        title="Retirer cette ligne du plan ?"
        description={removing && <>{removing.code} {removing.designation} ne sera plus prévu pour {removing.direction} en {removing.year}. Les sorties déjà faites restent, comptées hors plan. Le retrait est tracé dans l'audit.</>}
        confirmLabel="Retirer"
        destructive
        onConfirm={async () => {
          try {
            await api.delete(`/allocations/${removing!.id}`);
            toast.success('Ligne retirée du plan');
            void load();
          } catch (e) {
            toast.error(getErrorMessage(e));
            throw e;
          }
        }}
      />
    </>
  );
}

function Stat({ label, value, className }: { label: string; value: number; className?: string }) {
  return (
    <span className="hidden text-right xl:block">
      <span className="block text-[11px] text-muted-foreground">{label}</span>
      <span className={cn('block text-sm font-semibold tabular-nums', className)}>{fmtInt(value)}</span>
    </span>
  );
}

function AddDialog({ open, onOpenChange, year, directions, defaultDirection, onSaved }: {
  open: boolean; onOpenChange: (o: boolean) => void; year: number; defaultDirection: string;
  directions: { id: string; name: string; department: string }[]; onSaved: () => void;
}) {
  const budget = useCurrentBudget();
  const [directionId, setDirectionId] = useState('');
  const [article, setArticle] = useState<Article | null>(null);
  const [quantity, setQuantity] = useState('');
  const [observation, setObservation] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setDirectionId(defaultDirection);
    setArticle(null);
    setQuantity('');
    setObservation('');
  }, [open, defaultDirection]);

  async function save(again: boolean) {
    if (!directionId || !article || !(Number(quantity) > 0)) {
      toast.error('Choisissez la direction, l’article et une quantité supérieure à zéro');
      return;
    }
    setSaving(true);
    try {
      await api.post('/allocations', { year, directionId, articleId: article.id, quantity: Number(quantity), observation });
      toast.success(`${article.code} prévu pour ${directions.find((d) => d.id === directionId)?.name}`);
      onSaved();
      if (again) { setArticle(null); setQuantity(''); setObservation(''); } else onOpenChange(false);
    } catch (e) {
      toast.error(getErrorMessage(e));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Ajouter au plan d'affectation {year}</DialogTitle>
          <DialogDescription>Quantité prévue d'un article du {BUDGET_INFO[budget].label.toLowerCase()} pour une direction.</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <FormField id="alloc-direction" label="Direction" required>
            <Select value={directionId} onValueChange={setDirectionId}>
              <SelectTrigger id="alloc-direction" className="w-full"><SelectValue placeholder="Choisir" /></SelectTrigger>
              <SelectContent>{directions.map((d) => <SelectItem key={d.id} value={d.id}>{d.name} <span className="text-muted-foreground">({d.department})</span></SelectItem>)}</SelectContent>
            </Select>
          </FormField>
          <FormField id="alloc-article" label="Article" required>
            {article ? (
              <div className="flex items-center justify-between gap-2 rounded-md border px-3 py-2 text-sm">
                <span><span className="font-mono text-xs text-muted-foreground">{article.code}</span> {article.designation}</span>
                <Button variant="ghost" size="icon" className="size-7" aria-label="Changer d'article" onClick={() => setArticle(null)}><X /></Button>
              </div>
            ) : (
              <ArticlePicker onSelect={setArticle} placeholder="Rechercher un article (code, désignation, marque)..." />
            )}
          </FormField>
          <div className="grid gap-4 sm:grid-cols-[180px_minmax(0,1fr)]">
            <FormField id="alloc-qty" label={`Quantité prévue${article ? ` (${article.unitOfMeasure.abbreviation})` : ''}`} required>
              <Input id="alloc-qty" type="number" min={1} step={1} value={quantity} onChange={(e) => setQuantity(e.target.value)} />
            </FormField>
            <FormField id="alloc-obs" label="Observation">
              <Input id="alloc-obs" value={observation} maxLength={500} onChange={(e) => setObservation(e.target.value)} placeholder="Ex. dotation des nouveaux bureaux" />
            </FormField>
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => void save(true)} disabled={saving}>Enregistrer et ajouter une autre</Button>
          <Button onClick={() => void save(false)} disabled={saving}>{saving && <Loader2 className="animate-spin" />} Enregistrer</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function EditDialog({ line, onOpenChange, onSaved }: { line: Line | null; onOpenChange: (o: boolean) => void; onSaved: () => void }) {
  const [quantity, setQuantity] = useState('');
  const [observation, setObservation] = useState('');
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    if (line) { setQuantity(String(line.planned)); setObservation(line.observation ?? ''); }
  }, [line]);

  async function save() {
    if (!(Number(quantity) > 0)) { toast.error('La quantité prévue doit être supérieure à zéro'); return; }
    setSaving(true);
    try {
      await api.patch(`/allocations/${line!.id}`, { quantity: Number(quantity), observation });
      toast.success('Quantité prévue modifiée');
      onSaved();
      onOpenChange(false);
    } catch (e) {
      toast.error(getErrorMessage(e));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={!!line} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Modifier le prévu</DialogTitle>
          <DialogDescription>{line && `${line.code} ${line.designation} pour ${line.direction}, exercice ${line.year}. Déjà fait : ${line.done} ${line.unit}.`}</DialogDescription>
        </DialogHeader>
        <div className="grid gap-4 sm:grid-cols-[140px_minmax(0,1fr)]">
          <FormField id="edit-qty" label="Quantité prévue" required>
            <Input id="edit-qty" type="number" min={1} step={1} value={quantity} onChange={(e) => setQuantity(e.target.value)} />
          </FormField>
          <FormField id="edit-obs" label="Observation">
            <Input id="edit-obs" value={observation} maxLength={500} onChange={(e) => setObservation(e.target.value)} />
          </FormField>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Annuler</Button>
          <Button onClick={() => void save()} disabled={saving}>{saving && <Loader2 className="animate-spin" />} Enregistrer</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
