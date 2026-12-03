import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ArrowLeftRight, History, Loader2, MoreHorizontal, RefreshCw, Tag, Undo2 } from 'lucide-react';
import { toast } from 'sonner';
import { DataPagination } from '@/components/data/DataPagination';
import { SearchInput } from '@/components/data/SearchInput';
import { FormField } from '@/components/form/FormField';
import { emptyTarget, TARGET_OPTIONS, targetPayload, targetProblem, TargetPicker, type TargetKind, type TargetValue } from '@/components/org/TargetPicker';
import { PageHeader } from '@/components/PageHeader';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { useAuth } from '@/contexts/AuthContext';
import { useDebounce } from '@/hooks/useDebounce';
import { useOrgTree } from '@/hooks/useOrgTree';
import { api, getErrorMessage } from '@/lib/api';
import { cn } from '@/lib/utils';
import { BudgetPill } from '@/pages/situations/common';
import type { PageMeta } from '@/types/auth';
import { STATUS_META, type AssignmentStatus, type EquipmentAssignment, type EquipmentDetail } from '@/types/equipment';
import { localDateTimeValue, toApiDate } from './dates';

type Tab = AssignmentStatus | 'TOUS';
const CONDITION_LABELS = { BON: 'bon état', USAGE: 'usagé, réutilisable', DEFECTUEUX: 'défectueux, à réparer' } as const;
const ALL = 'TOUS';
const fmtDate = (d: string | null) => (d ? new Date(d).toLocaleDateString('fr-FR') : '—');
const fmtDateTime = (d: string) => new Date(d).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' });
const textareaClass =
  'w-full rounded-lg border border-input bg-transparent px-2.5 py-2 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 dark:bg-input/30';

function StatusBadge({ status }: { status: AssignmentStatus }) {
  return <span className={cn('rounded-md px-2 py-0.5 text-xs font-medium whitespace-nowrap', STATUS_META[status].className)}>{STATUS_META[status].label}</span>;
}
function TargetIcon({ target }: { target: TargetKind }) {
  const Icon = TARGET_OPTIONS.find((t) => t.value === target)!.Icon;
  return <Icon className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />;
}
const ids = (e: Pick<EquipmentAssignment, 'inventoryNumber' | 'serialNumber'>) =>
  [e.inventoryNumber && `Inv. ${e.inventoryNumber}`, e.serialNumber && `S/N ${e.serialNumber}`].filter(Boolean).join(' · ');

interface Result { data: EquipmentAssignment[]; meta: PageMeta; counts: Record<AssignmentStatus, number> }

/**
 * Registre des équipements durables affectés (une ligne par unité) : à qui, depuis quand,
 * par quel bon. Restitution en stock, mise au rebut, réaffectation et identification.
 */
export function EquipmentPage() {
  const { can } = useAuth();
  const [params, setParams] = useSearchParams();
  const { tree } = useOrgTree();
  const directions = useMemo(
    () => (tree ?? []).flatMap((d) => d.directions.map((x) => ({ id: x.id, name: x.name }))).sort((a, b) => a.name.localeCompare(b.name, 'fr')),
    [tree],
  );
  const [tab, setTab] = useState<Tab>('AFFECTE');
  const [search, setSearch] = useState('');
  const [target, setTarget] = useState(ALL);
  const [direction, setDirection] = useState(ALL);
  const [identified, setIdentified] = useState(ALL);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(50);
  const [result, setResult] = useState<Result | null>(null);
  const [loading, setLoading] = useState(true);
  const [action, setAction] = useState<{ kind: 'identify' | 'return' | 'reassign'; item: EquipmentAssignment } | null>(null);
  const debounced = useDebounce(search);
  // Historique ouvert par lien direct (?id=…) depuis la fiche d'un bon
  const detailId = params.get('id');
  const openDetail = (id: string | null) => setParams((p) => { if (id) p.set('id', id); else p.delete('id'); return p; }, { replace: true });

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const { data } = await api.get<Result>('/equipment', {
        params: {
          status: tab, search: debounced || undefined, target: target === ALL ? undefined : target,
          directionId: direction === ALL ? undefined : direction, identified: identified === ALL ? undefined : identified, page, pageSize,
        },
      });
      setResult(data);
    } catch (e) {
      toast.error(getErrorMessage(e));
    } finally {
      setLoading(false);
    }
  }, [tab, debounced, target, direction, identified, page, pageSize]);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => setPage(1), [tab, debounced, target, direction, identified, pageSize]);

  const c = result?.counts;
  const tabs: { value: Tab; label: string; count?: number }[] = [
    { value: 'AFFECTE', label: 'En service', count: c?.AFFECTE },
    { value: 'RESTITUE', label: 'Restitués', count: c?.RESTITUE },
    { value: 'REBUT', label: 'Au rebut', count: c?.REBUT },
    { value: 'REAFFECTE', label: 'Réaffectés', count: c?.REAFFECTE },
    { value: 'ANNULE', label: 'Annulés', count: c?.ANNULE },
    { value: 'TOUS', label: 'Tous' },
  ];
  const manage = can('exits.create');
  const canMovements = can('movements.view');
  const done = () => { setAction(null); void load(); };

  return (
    <>
      <PageHeader
        title="Équipements affectés"
        description="Chaque unité d'équipement durable sortie du stock : à qui elle est affectée, depuis quand et par quel bon. Restituez, réaffectez ou mettez au rebut."
        actions={<Button variant="outline" onClick={() => void load()} disabled={loading}><RefreshCw className={cn(loading && 'animate-spin')} /> Actualiser</Button>}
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
              {t.count !== undefined && <span className="ml-1.5 rounded bg-muted px-1.5 text-xs tabular-nums">{t.count}</span>}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap gap-2 border-b p-3">
          <SearchInput value={search} onChange={setSearch} placeholder="N° d'inventaire, n° de série, article, agent, lieu, bon..." />
          <Select value={target} onValueChange={setTarget}>
            <SelectTrigger className="w-44" aria-label="Type de destinataire"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>Tous destinataires</SelectItem>
              {TARGET_OPTIONS.map((t) => <SelectItem key={t.value} value={t.value}>{t.label.replace(/^Un(e)? /, '').replace(/^./, (x) => x.toUpperCase())}</SelectItem>)}
            </SelectContent>
          </Select>
          <Select value={direction} onValueChange={setDirection}>
            <SelectTrigger className="w-56" aria-label="Direction"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>Toutes les directions</SelectItem>
              {directions.map((d) => <SelectItem key={d.id} value={d.id}>{d.name}</SelectItem>)}
            </SelectContent>
          </Select>
          <Select value={identified} onValueChange={setIdentified}>
            <SelectTrigger className="w-44" aria-label="Identification"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>Identifiés ou non</SelectItem>
              <SelectItem value="non">À identifier</SelectItem>
              <SelectItem value="oui">Identifiés</SelectItem>
            </SelectContent>
          </Select>
        </div>

        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow className="bg-muted/40 hover:bg-muted/40">
                <TableHead className="pl-4">Équipement</TableHead>
                <TableHead>Affecté à</TableHead>
                <TableHead>Direction</TableHead>
                <TableHead>Depuis</TableHead>
                <TableHead>Situation</TableHead>
                <TableHead className="w-12 pr-4"><span className="sr-only">Actions</span></TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {loading && !result
                ? Array.from({ length: 6 }, (_, i) => <TableRow key={i}><TableCell colSpan={6} className="pl-4"><Skeleton className="h-8 w-full" /></TableCell></TableRow>)
                : result?.data.map((e) => (
                    <TableRow key={e.id}>
                      <TableCell className="pl-4">
                        <button type="button" className="text-left font-medium hover:underline" onClick={() => openDetail(e.id)}>{e.article.designation}</button>
                        <div className="text-xs text-muted-foreground">
                          <span className="font-mono">{e.article.code}</span>
                          {ids(e) ? <> · {ids(e)}</> : <> · <span className="text-warning">à identifier</span></>}
                        </div>
                      </TableCell>
                      <TableCell>
                        <div className="flex items-center gap-1.5 text-sm"><TargetIcon target={e.target} /> {e.targetLabel}</div>
                        {e.responsibleLabel && <div className="text-xs text-muted-foreground">Responsable : {e.responsibleLabel}</div>}
                        {e.warrantyUntil && <div className={cn('text-xs', new Date(e.warrantyUntil) < new Date() ? 'text-muted-foreground' : 'text-success')}>Garantie jusqu'au {fmtDate(e.warrantyUntil)}</div>}
                      </TableCell>
                      <TableCell className="text-sm text-muted-foreground">{e.direction.name}</TableCell>
                      <TableCell className="text-sm whitespace-nowrap">
                        {fmtDate(e.assignedAt)}
                        <div className="text-xs">
                          {canMovements
                            ? <Link to={`/mouvements/${e.exitMovement.id}`} className="font-mono text-muted-foreground hover:underline">{e.exitMovement.number}</Link>
                            : <span className="font-mono text-muted-foreground">{e.exitMovement.number}</span>}
                        </div>
                      </TableCell>
                      <TableCell>
                        <StatusBadge status={e.status} />
                        {e.endedAt && <div className="mt-0.5 text-xs text-muted-foreground">le {fmtDate(e.endedAt)}</div>}
                      </TableCell>
                      <TableCell className="pr-4">
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <Button variant="ghost" size="icon" aria-label={`Actions pour ${e.article.designation}`}><MoreHorizontal /></Button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end">
                            <DropdownMenuItem onSelect={() => openDetail(e.id)}><History /> Historique</DropdownMenuItem>
                            {manage && e.status === 'AFFECTE' && (
                              <>
                                <DropdownMenuItem onSelect={() => setAction({ kind: 'identify', item: e })}><Tag /> Identifier</DropdownMenuItem>
                                <DropdownMenuSeparator />
                                <DropdownMenuItem onSelect={() => setAction({ kind: 'reassign', item: e })}><ArrowLeftRight /> Réaffecter</DropdownMenuItem>
                                <DropdownMenuItem onSelect={() => setAction({ kind: 'return', item: e })}><Undo2 /> Restituer / rebut</DropdownMenuItem>
                              </>
                            )}
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </TableCell>
                    </TableRow>
                  ))}
              {result && result.data.length === 0 && (
                <TableRow><TableCell colSpan={6} className="py-12 text-center text-muted-foreground">Aucun équipement ne correspond à ces critères</TableCell></TableRow>
              )}
            </TableBody>
          </Table>
        </div>
        {result && result.meta.total > 0 && <DataPagination meta={result.meta} onPageChange={setPage} onPageSizeChange={setPageSize} />}
      </Card>

      <DetailDialog id={detailId} onClose={() => openDetail(null)} onAction={(kind, item) => { openDetail(null); setAction({ kind, item }); }} canManage={manage} />
      <IdentifyDialog item={action?.kind === 'identify' ? action.item : null} onClose={() => setAction(null)} onDone={done} />
      <ReturnDialog item={action?.kind === 'return' ? action.item : null} onClose={() => setAction(null)} onDone={done} />
      <ReassignDialog item={action?.kind === 'reassign' ? action.item : null} onClose={() => setAction(null)} onDone={done} />
    </>
  );
}

/** Historique complet d'un équipement : affectations successives, restitution ou rebut. */
function DetailDialog({ id, onClose, onAction, canManage }: {
  id: string | null; onClose: () => void; canManage: boolean;
  onAction: (kind: 'identify' | 'return' | 'reassign', item: EquipmentAssignment) => void;
}) {
  const canMovements = useAuth().can('movements.view');
  const [d, setD] = useState<EquipmentDetail | null>(null);
  useEffect(() => {
    if (!id) return;
    setD((x) => (x?.id === id ? x : null));
    api.get<{ data: EquipmentDetail }>(`/equipment/${id}`).then((r) => setD(r.data.data)).catch((e) => { toast.error(getErrorMessage(e)); onClose(); });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);
  const current = d?.history[d.history.length - 1];

  return (
    <Dialog open={!!id} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{d ? d.article.designation : 'Équipement'}</DialogTitle>
          <DialogDescription>{d ? `${d.article.code}${ids(d) ? ` · ${ids(d)}` : ' · non identifié'} · sorti par ${d.exitMovement.number}` : 'Chargement…'}</DialogDescription>
        </DialogHeader>
        {!d ? <Skeleton className="h-40" /> : (
          <ol className="relative space-y-4 border-l pl-5">
            {d.history.map((h) => (
              <li key={h.id} className="relative">
                <span className={cn('absolute top-1 -left-[1.6rem] size-2.5 rounded-full border-2 border-background', h.status === 'AFFECTE' ? 'bg-success' : 'bg-muted-foreground/40')} />
                <div className="flex flex-wrap items-center gap-2">
                  <TargetIcon target={h.target} />
                  <span className="font-medium">{h.targetLabel}</span>
                  <StatusBadge status={h.status} />
                </div>
                <div className="mt-0.5 text-xs text-muted-foreground">
                  Depuis le {fmtDateTime(h.assignedAt)} · {h.direction.name} · par {h.assignedBy.firstName} {h.assignedBy.lastName}
                </div>
                {h.endedAt && (
                  <div className="mt-1 text-xs">
                    {STATUS_META[h.status].label} le {fmtDateTime(h.endedAt)}{h.endedBy ? ` par ${h.endedBy.firstName} ${h.endedBy.lastName}` : ''} : {h.endReason}
                    {h.returnMovement && <> · {canMovements
                      ? <Link to={`/mouvements/${h.returnMovement.id}`} className="font-mono text-primary hover:underline">{h.returnMovement.number}</Link>
                      : <span className="font-mono">{h.returnMovement.number}</span>}</>}
                  </div>
                )}
                {h.responsibleLabel && <div className="mt-1 text-xs text-muted-foreground">Responsable : {h.responsibleLabel}</div>}
                {h.returnCondition && <div className="mt-1 text-xs">État au retour : {CONDITION_LABELS[h.returnCondition]}</div>}
                {h.note && <div className="mt-1 text-xs text-muted-foreground">Note : {h.note}</div>}
              </li>
            ))}
          </ol>
        )}
        {canManage && current?.status === 'AFFECTE' && (
          <DialogFooter>
            <Button variant="outline" onClick={() => onAction('identify', current)}><Tag /> Identifier</Button>
            <Button variant="outline" onClick={() => onAction('reassign', current)}><ArrowLeftRight /> Réaffecter</Button>
            <Button onClick={() => onAction('return', current)}><Undo2 /> Restituer / rebut</Button>
          </DialogFooter>
        )}
      </DialogContent>
    </Dialog>
  );
}

/** Dernière valeur non nulle : le contenu d'une fenêtre reste affiché pendant sa fermeture. */
function useLast<T>(value: T | null): T | null {
  const last = useRef(value);
  if (value) last.current = value;
  return value ?? last.current;
}

function useSubmit(onDone: () => void) {
  const [saving, setSaving] = useState(false);
  const run = async (fn: () => Promise<unknown>, ok: string) => {
    setSaving(true);
    try {
      await fn();
      toast.success(ok);
      onDone();
    } catch (e) {
      toast.error(getErrorMessage(e));
    } finally {
      setSaving(false);
    }
  };
  return { saving, run };
}

function IdentifyDialog({ item: current, onClose, onDone }: { item: EquipmentAssignment | null; onClose: () => void; onDone: () => void }) {
  const item = useLast(current);
  const [f, setF] = useState({ inventoryNumber: '', serialNumber: '', warrantyUntil: '', note: '' });
  const { saving, run } = useSubmit(onDone);
  useEffect(() => { if (current) setF({ inventoryNumber: current.inventoryNumber ?? '', serialNumber: current.serialNumber ?? '', warrantyUntil: current.warrantyUntil?.slice(0, 10) ?? '', note: current.note ?? '' }); }, [current]);
  return (
    <Dialog open={!!current} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Identifier l'équipement</DialogTitle>
          <DialogDescription>{item?.article.designation} affecté à {item?.targetLabel}. Un numéro ne peut être porté que par un seul équipement en service.</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <FormField id="eq-inv" label="N° d'inventaire"><Input id="eq-inv" value={f.inventoryNumber} maxLength={50} onChange={(e) => setF({ ...f, inventoryNumber: e.target.value })} /></FormField>
          <FormField id="eq-sn" label="N° de série"><Input id="eq-sn" className="font-mono" value={f.serialNumber} maxLength={100} onChange={(e) => setF({ ...f, serialNumber: e.target.value })} /></FormField>
          <FormField id="eq-warranty" label="Fin de garantie"><Input id="eq-warranty" type="date" value={f.warrantyUntil} onChange={(e) => setF({ ...f, warrantyUntil: e.target.value })} /></FormField>
          <FormField id="eq-note" label="Note"><textarea id="eq-note" rows={2} maxLength={1000} value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} className={textareaClass} /></FormField>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Annuler</Button>
          <Button disabled={saving} onClick={() => void run(() => api.patch(`/equipment/${item!.id}/identification`, f), 'Équipement identifié')}>
            {saving && <Loader2 className="animate-spin" />} Enregistrer
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function ReturnDialog({ item: current, onClose, onDone }: { item: EquipmentAssignment | null; onClose: () => void; onDone: () => void }) {
  const item = useLast(current);
  const [outcome, setOutcome] = useState<'STOCK' | 'REBUT'>('STOCK');
  const [condition, setCondition] = useState<'BON' | 'USAGE' | 'DEFECTUEUX'>('BON');
  const [reason, setReason] = useState('');
  const [date, setDate] = useState(localDateTimeValue(new Date()));
  const [error, setError] = useState('');
  const { saving, run } = useSubmit(onDone);
  useEffect(() => { if (current) { setOutcome('STOCK'); setReason(''); setDate(localDateTimeValue(new Date())); setError(''); } }, [current]);
  const submit = () => {
    if (reason.trim().length < 5) { setError('Indiquez le motif (5 caractères au moins)'); return; }
    void run(
      () => api.post(`/equipment/${item!.id}/return`, { outcome, condition: outcome === 'STOCK' ? condition : undefined, reason: reason.trim(), date: toApiDate(date) }),
      outcome === 'STOCK' ? 'Équipement restitué : bon de retour créé, stock mis à jour' : 'Équipement mis au rebut',
    );
  };
  return (
    <Dialog open={!!current} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Restituer l'équipement</DialogTitle>
          <DialogDescription>{item?.article.designation}{item && ids(item) ? ` (${ids(item)})` : ''}, affecté à {item?.targetLabel}.</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div role="radiogroup" aria-label="Issue de la restitution" className="grid gap-2">
            {([
              ['STOCK', 'Retour en stock', "Un bon d'entrée de retour remet l'unité en stock. Le « fait » de la direction diminue d'autant."],
              ['REBUT', 'Mise au rebut', "L'équipement est hors d'usage : il sort définitivement, sans retour en stock."],
            ] as const).map(([v, label, hint]) => (
              <button key={v} type="button" role="radio" aria-checked={outcome === v} onClick={() => setOutcome(v)}
                className={cn('rounded-md border p-2.5 text-left text-sm', outcome === v ? 'border-primary bg-primary/5' : 'hover:bg-muted')}>
                <div className="font-medium">{label}</div>
                <div className="text-xs text-muted-foreground">{hint}</div>
              </button>
            ))}
          </div>
          {outcome === 'STOCK' && (
            <FormField id="ret-condition" label="État constaté" required>
              <Select value={condition} onValueChange={(v) => setCondition(v as typeof condition)}>
                <SelectTrigger id="ret-condition" className="w-full"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="BON">Bon état</SelectItem>
                  <SelectItem value="USAGE">Usagé, réutilisable</SelectItem>
                  <SelectItem value="DEFECTUEUX">Défectueux, à réparer</SelectItem>
                </SelectContent>
              </Select>
            </FormField>
          )}
          <FormField id="ret-reason" label="Motif" required error={error}>
            <Input id="ret-reason" value={reason} maxLength={1000} onChange={(e) => { setReason(e.target.value); setError(''); }} placeholder={outcome === 'STOCK' ? "Ex. départ de l'agent, fin de mission" : 'Ex. écran cassé, irréparable'} />
          </FormField>
          <FormField id="ret-date" label="Date">
            <Input id="ret-date" type="datetime-local" value={date} max={localDateTimeValue(new Date())} onChange={(e) => setDate(e.target.value)} />
          </FormField>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Annuler</Button>
          <Button variant={outcome === 'REBUT' ? 'destructive' : 'default'} disabled={saving} onClick={submit}>
            {saving && <Loader2 className="animate-spin" />} {outcome === 'STOCK' ? 'Restituer en stock' : 'Mettre au rebut'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function ReassignDialog({ item: current, onClose, onDone }: { item: EquipmentAssignment | null; onClose: () => void; onDone: () => void }) {
  const item = useLast(current);
  const [target, setTarget] = useState<TargetValue>(emptyTarget());
  const [reason, setReason] = useState('');
  const [date, setDate] = useState(localDateTimeValue(new Date()));
  const [errors, setErrors] = useState<{ target?: string; reason?: string }>({});
  const { saving, run } = useSubmit(onDone);
  useEffect(() => { if (current) { setTarget(emptyTarget()); setReason(''); setDate(localDateTimeValue(new Date())); setErrors({}); } }, [current]);
  const submit = () => {
    const e = { target: targetProblem(target, true) ?? undefined, reason: reason.trim().length < 5 ? 'Indiquez le motif (5 caractères au moins)' : undefined };
    setErrors(e);
    if (e.target || e.reason) return;
    void run(() => api.post(`/equipment/${item!.id}/reassign`, { ...targetPayload(target), reason: reason.trim(), date: toApiDate(date) }), 'Équipement réaffecté');
  };
  return (
    <Dialog open={!!current} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Réaffecter l'équipement</DialogTitle>
          <DialogDescription>{item?.article.designation}, actuellement affecté à {item?.targetLabel}. Il passe directement au nouveau destinataire, sans retour en stock ; l'historique est conservé.</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <TargetPicker value={target} onChange={(v) => { setTarget(v); setErrors((x) => ({ ...x, target: undefined })); }} error={errors.target} needsResponsible />
          <FormField id="re-reason" label="Motif" required error={errors.reason}>
            <Input id="re-reason" value={reason} maxLength={1000} onChange={(e) => { setReason(e.target.value); setErrors((x) => ({ ...x, reason: undefined })); }} placeholder="Ex. mutation de l'agent, nouveau poste" />
          </FormField>
          <FormField id="re-date" label="Date">
            <Input id="re-date" type="datetime-local" value={date} max={localDateTimeValue(new Date())} onChange={(e) => setDate(e.target.value)} />
          </FormField>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Annuler</Button>
          <Button disabled={saving} onClick={submit}>{saving && <Loader2 className="animate-spin" />} Réaffecter</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
