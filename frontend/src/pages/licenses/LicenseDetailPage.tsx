import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, Copy, Eye, EyeOff, KeyRound, Loader2, Pencil, Plus, Power, PowerOff, Undo2 } from 'lucide-react';
import { toast } from 'sonner';
import { Can } from '@/components/auth/RouteGuards';
import { ConfirmDialog } from '@/components/data/ConfirmDialog';
import { FormField } from '@/components/form/FormField';
import { BeneficiaryPicker, type BeneficiaryLookup } from '@/components/org/BeneficiaryPicker';
import { PageHeader } from '@/components/PageHeader';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { useOrgTree } from '@/hooks/useOrgTree';
import { api, getErrorMessage } from '@/lib/api';
import { BUDGET_INFO, BUDGET_TONE } from '@/lib/budget';
import { cn } from '@/lib/utils';
import { assignmentTarget, LICENSE_TYPE_LABELS, TARGET_LABELS, type LicenseAssignment, type LicenseDetail, type LicenseTarget } from '@/types/licenses';
import { LicenseFormDialog } from './LicenseFormDialog';
import { ExpiryBadge, SeatsGauge, frDay, money } from './licenseUi';
import { EquipmentPicker, type PickedEquipment } from '@/components/stock/EquipmentPicker';

const fmtDateTime = (iso: string) => new Date(iso).toLocaleString('fr-FR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });

function Info({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="mt-0.5 text-sm">{children ?? '—'}</dd>
    </div>
  );
}

/** Fiche d'une licence : informations, clé (consultation tracée) et attributions. */
export function LicenseDetailPage() {
  const { id } = useParams<{ id: string }>();
  const [l, setL] = useState<LicenseDetail | null>(null);
  const [editing, setEditing] = useState(false);
  const [assigning, setAssigning] = useState(false);
  const [releasing, setReleasing] = useState<LicenseAssignment | null>(null);
  const [toggling, setToggling] = useState(false);
  const [key, setKey] = useState<string | null>(null);
  const [revealing, setRevealing] = useState(false);

  const load = useCallback(async () => {
    try {
      const { data } = await api.get<{ data: LicenseDetail }>(`/licenses/${id}`);
      setL(data.data);
    } catch (e) {
      toast.error(getErrorMessage(e));
    }
  }, [id]);
  useEffect(() => { void load(); }, [load]);
  // La clé affichée disparaît en quittant la fiche ou après une minute
  useEffect(() => {
    if (!key) return;
    const t = setTimeout(() => setKey(null), 60_000);
    return () => clearTimeout(t);
  }, [key]);

  async function reveal() {
    setRevealing(true);
    try {
      const { data } = await api.post<{ data: { key: string } }>(`/licenses/${id}/key`);
      setKey(data.data.key);
    } catch (e) {
      toast.error(getErrorMessage(e));
    } finally {
      setRevealing(false);
    }
  }

  if (!l) return <div className="space-y-3"><Skeleton className="h-10 w-80" /><Skeleton className="h-64 w-full" /></div>;

  const active = l.assignments.filter((a) => !a.releasedAt);
  const history = l.assignments.filter((a) => a.releasedAt);

  return (
    <>
      <Button asChild variant="ghost" size="sm" className="mb-2 -ml-2 text-muted-foreground">
        <Link to="/licences"><ArrowLeft /> Licences</Link>
      </Button>
      <PageHeader
        title={`${l.software}${l.version ? ` ${l.version}` : ''}`}
        description={`${l.code}${l.publisher ? ` · ${l.publisher}` : ''} · ${LICENSE_TYPE_LABELS[l.type]}${l.status === 'INACTIF' ? ' · désactivée' : ''}`}
        actions={
          <Can permission="licenses.manage">
            <Button variant="outline" onClick={() => setEditing(true)}><Pencil /> Modifier</Button>
            <Button variant="outline" onClick={() => setToggling(true)} className={cn(l.status === 'ACTIF' && 'text-destructive')}>
              {l.status === 'ACTIF' ? <><PowerOff /> Désactiver</> : <><Power /> Réactiver</>}
            </Button>
          </Can>
        }
      />

      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader><CardTitle>Informations</CardTitle></CardHeader>
          <CardContent>
            <dl className="grid gap-4 sm:grid-cols-3">
              <Info label="Budget"><span className={cn('rounded px-1.5 py-0.5 text-xs font-semibold', BUDGET_TONE[l.budget].soft)}>{BUDGET_INFO[l.budget].code} · {BUDGET_INFO[l.budget].label}</span></Info>
              <Info label="Échéance"><ExpiryBadge license={l} /></Info>
              <Info label="Postes attribués"><SeatsGauge used={l.usedSeats} total={l.seats} className="max-w-48" /></Info>
              <Info label="Date d'achat">{frDay(l.purchaseDate)}</Info>
              <Info label="Début de validité">{frDay(l.startDate)}</Info>
              <Info label="Expiration">{l.type === 'PERPETUELLE' ? 'Sans échéance' : frDay(l.expiryDate)}</Info>
              <Info label="Coût">{money(l.cost)}</Info>
              <Info label="Fournisseur">{l.supplier?.name}</Info>
              <Info label="Contrat ou commande">{l.contractRef}</Info>
              {l.notes && <div className="sm:col-span-3"><Info label="Notes"><span className="whitespace-pre-line">{l.notes}</span></Info></div>}
            </dl>
          </CardContent>
        </Card>

        <Card>
          <CardHeader><CardTitle className="flex items-center gap-2"><KeyRound className="size-4" /> Clé de licence</CardTitle></CardHeader>
          <CardContent className="space-y-3 text-sm">
            {!l.hasKey ? (
              <p className="text-muted-foreground">Aucune clé enregistrée.</p>
            ) : key ? (
              <>
                <div className="flex items-center gap-2 rounded-md border bg-muted/40 px-3 py-2">
                  <code className="min-w-0 flex-1 break-all font-mono text-sm">{key}</code>
                  <Button variant="ghost" size="icon" className="size-8" aria-label="Copier la clé" onClick={() => void navigator.clipboard.writeText(key).then(() => toast.success('Clé copiée'))}><Copy /></Button>
                  <Button variant="ghost" size="icon" className="size-8" aria-label="Masquer la clé" onClick={() => setKey(null)}><EyeOff /></Button>
                </div>
                <p className="text-xs text-muted-foreground">Masquée automatiquement après une minute. Cette consultation est inscrite au journal d'audit.</p>
              </>
            ) : (
              <>
                <p className="font-mono tracking-widest text-muted-foreground">•••••-•••••-•••••-•••••</p>
                <Can permission="licenses.keys">
                  <Button variant="outline" size="sm" onClick={() => void reveal()} disabled={revealing}>
                    {revealing ? <Loader2 className="animate-spin" /> : <Eye />} Afficher la clé
                  </Button>
                </Can>
                <p className="text-xs text-muted-foreground">Chiffrée en base. Chaque affichage est tracé dans l'audit.</p>
              </>
            )}
          </CardContent>
        </Card>
      </div>

      <Card className="mt-4 gap-0 overflow-hidden py-0">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b p-4">
          <div>
            <h2 className="font-semibold">Attributions en cours</h2>
            <p className="text-sm text-muted-foreground">{l.freeSeats} poste(s) libre(s) sur {l.seats}</p>
          </div>
          <Can permission="licenses.manage">
            <Button onClick={() => setAssigning(true)} disabled={l.freeSeats === 0 || l.status !== 'ACTIF' || l.expiryState === 'EXPIREE'}
              title={l.freeSeats === 0 ? 'Tous les postes sont attribués' : l.expiryState === 'EXPIREE' ? 'Licence expirée : renouvelez-la' : undefined}>
              <Plus /> Attribuer
            </Button>
          </Can>
        </div>
        <AssignmentsTable rows={active} onRelease={setReleasing} empty="Aucune attribution en cours" />
        {history.length > 0 && (
          <>
            <div className="border-t bg-muted/30 px-4 py-2 text-sm font-medium">Historique ({history.length})</div>
            <AssignmentsTable rows={history} empty="" />
          </>
        )}
      </Card>

      {l.renewals.length > 0 && (
        <Card className="mt-4 gap-0 overflow-hidden py-0">
          <CardHeader className="py-4"><CardTitle>Renouvellements ({l.renewals.length})</CardTitle></CardHeader>
          <div className="overflow-x-auto border-t">
            <Table>
              <TableHeader>
                <TableRow className="bg-muted/40 hover:bg-muted/40">
                  <TableHead className="pl-4">Date</TableHead><TableHead>Ancienne échéance</TableHead><TableHead>Nouvelle échéance</TableHead>
                  <TableHead className="text-right">Coût</TableHead><TableHead className="pr-4">Contrat · par</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {l.renewals.map((r) => (
                  <TableRow key={r.id}>
                    <TableCell className="pl-4 text-sm whitespace-nowrap">{new Date(r.renewedAt).toLocaleDateString('fr-FR')}</TableCell>
                    <TableCell className="text-sm">{frDay(r.previousExpiry)}</TableCell>
                    <TableCell className="text-sm font-medium">{frDay(r.newExpiry)}</TableCell>
                    <TableCell className="text-right tabular-nums">{money(r.cost)}</TableCell>
                    <TableCell className="pr-4 text-sm text-muted-foreground">{[r.contractRef, `${r.renewedBy.firstName} ${r.renewedBy.lastName}`].filter(Boolean).join(' · ')}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </Card>
      )}

      <LicenseFormDialog open={editing} onOpenChange={setEditing} license={l} onSaved={() => void load()} />
      <AssignDialog open={assigning} onOpenChange={setAssigning} license={l} onSaved={() => void load()} />
      <ReleaseDialog assignment={releasing} onOpenChange={(o) => !o && setReleasing(null)} onSaved={() => void load()} />
      <ConfirmDialog
        open={toggling}
        onOpenChange={setToggling}
        title={l.status === 'ACTIF' ? 'Désactiver cette licence ?' : 'Réactiver cette licence ?'}
        description={l.status === 'ACTIF'
          ? <>La licence n'apparaîtra plus dans le registre actif et ne pourra plus être attribuée. Les attributions en cours ({active.length}) restent visibles dans l'historique.</>
          : <>La licence redeviendra attribuable.</>}
        confirmLabel={l.status === 'ACTIF' ? 'Désactiver' : 'Réactiver'}
        destructive={l.status === 'ACTIF'}
        onConfirm={async () => {
          try {
            await api.patch(`/licenses/${l.id}/status`, { status: l.status === 'ACTIF' ? 'INACTIF' : 'ACTIF' });
            toast.success(l.status === 'ACTIF' ? 'Licence désactivée' : 'Licence réactivée');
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

function AssignmentsTable({ rows, onRelease, empty }: { rows: LicenseAssignment[]; onRelease?: (a: LicenseAssignment) => void; empty: string }) {
  if (!rows.length) return empty ? <p className="px-4 py-8 text-center text-sm text-muted-foreground">{empty}</p> : null;
  return (
    <div className="overflow-x-auto">
      <Table>
        <TableHeader>
          <TableRow className="hover:bg-transparent">
            <TableHead className="pl-4">Attribuée à</TableHead><TableHead>Type</TableHead><TableHead className="text-right">Postes</TableHead>
            <TableHead>{onRelease ? 'Depuis le' : 'Période'}</TableHead><TableHead>Note</TableHead>
            {onRelease && <TableHead className="pr-4"><span className="sr-only">Actions</span></TableHead>}
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((a) => (
            <TableRow key={a.id} className={cn(!onRelease && 'text-muted-foreground')}>
              <TableCell className="pl-4">
                <span className="font-medium">{assignmentTarget(a)}</span>
                {a.beneficiary && <div className="text-xs text-muted-foreground">{a.beneficiary.service.name}</div>}
              </TableCell>
              <TableCell className="text-sm">{TARGET_LABELS[a.target]}</TableCell>
              <TableCell className="text-right tabular-nums">{a.seats}</TableCell>
              <TableCell className="text-sm whitespace-nowrap">
                {onRelease ? fmtDateTime(a.assignedAt) : <>{fmtDateTime(a.assignedAt)} → {fmtDateTime(a.releasedAt!)}</>}
                <div className="text-xs text-muted-foreground">par {a.assignedBy.firstName} {a.assignedBy.lastName}</div>
              </TableCell>
              <TableCell className="max-w-64 text-sm text-muted-foreground">{onRelease ? a.note : a.releaseReason && `Libérée : ${a.releaseReason}`}</TableCell>
              {onRelease && (
                <TableCell className="pr-4 text-right">
                  <Can permission="licenses.manage">
                    <Button variant="ghost" size="sm" onClick={() => onRelease(a)}><Undo2 /> Libérer</Button>
                  </Can>
                </TableCell>
              )}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

function AssignDialog({ open, onOpenChange, license, onSaved }: { open: boolean; onOpenChange: (o: boolean) => void; license: LicenseDetail; onSaved: () => void }) {
  const { tree } = useOrgTree();
  const [target, setTarget] = useState<LicenseTarget>('AGENT');
  const [beneficiary, setBeneficiary] = useState<BeneficiaryLookup | null>(null);
  const [directionId, setDirectionId] = useState('');
  const [serviceId, setServiceId] = useState('');
  const [device, setDevice] = useState('');
  const [equipment, setEquipment] = useState<PickedEquipment | null>(null);
  const [seats, setSeats] = useState('1');
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setTarget('AGENT'); setBeneficiary(null); setDirectionId(''); setServiceId(''); setDevice(''); setEquipment(null); setSeats('1'); setNote('');
  }, [open]);

  const directions = useMemo(() => (tree ?? []).flatMap((d) => d.directions.map((x) => ({ id: x.id, name: x.name, parent: d.name }))).sort((a, b) => a.name.localeCompare(b.name, 'fr')), [tree]);
  const services = useMemo(
    () => (tree ?? []).flatMap((d) => d.directions.flatMap((x) => x.units.flatMap((u) => u.services.map((s) => ({ id: s.id, name: s.name, parent: x.name }))))).sort((a, b) => a.name.localeCompare(b.name, 'fr')),
    [tree],
  );

  async function save() {
    const missing = target === 'AGENT' ? !beneficiary : target === 'DIRECTION' ? !directionId : target === 'SERVICE' ? !serviceId : !device.trim() && !equipment;
    if (missing) { toast.error("Choisissez à qui attribuer la licence"); return; }
    setSaving(true);
    try {
      await api.post(`/licenses/${license.id}/assignments`, {
        target, seats: Number(seats), note,
        beneficiaryId: target === 'AGENT' ? beneficiary!.id : undefined,
        directionId: target === 'DIRECTION' ? directionId : undefined,
        serviceId: target === 'SERVICE' ? serviceId : undefined,
        device: target === 'POSTE' ? device || undefined : undefined,
        equipmentId: target === 'POSTE' ? equipment?.id : undefined,
      });
      toast.success('Licence attribuée');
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
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Attribuer {license.software}</DialogTitle>
          <DialogDescription>{license.freeSeats} poste(s) libre(s) sur {license.seats}. L'attribution est tracée dans l'audit.</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-1 rounded-lg border bg-muted/40 p-1 sm:grid-cols-4" role="radiogroup" aria-label="Attribuer à">
            {(Object.keys(TARGET_LABELS) as LicenseTarget[]).map((t) => (
              <button key={t} type="button" role="radio" aria-checked={target === t} onClick={() => setTarget(t)}
                className={cn('rounded-md px-2 py-1.5 text-sm transition-colors', target === t ? 'bg-background font-medium shadow-xs' : 'text-muted-foreground hover:text-foreground')}>
                {t === 'POSTE' ? 'Poste' : TARGET_LABELS[t]}
              </button>
            ))}
          </div>
          {target === 'AGENT' && (
            <FormField id="as-benef" label="Agent" required>
              <BeneficiaryPicker value={beneficiary} onChange={setBeneficiary} />
            </FormField>
          )}
          {target === 'DIRECTION' && (
            <FormField id="as-dir" label="Direction" required>
              <Select value={directionId} onValueChange={setDirectionId}>
                <SelectTrigger id="as-dir" className="w-full"><SelectValue placeholder="Choisir" /></SelectTrigger>
                <SelectContent>{directions.map((d) => <SelectItem key={d.id} value={d.id}>{d.name} <span className="text-muted-foreground">({d.parent})</span></SelectItem>)}</SelectContent>
              </Select>
            </FormField>
          )}
          {target === 'SERVICE' && (
            <FormField id="as-svc" label="Service" required>
              <Select value={serviceId} onValueChange={setServiceId}>
                <SelectTrigger id="as-svc" className="w-full"><SelectValue placeholder="Choisir" /></SelectTrigger>
                <SelectContent>{services.map((s) => <SelectItem key={s.id} value={s.id}>{s.name} <span className="text-muted-foreground">({s.parent})</span></SelectItem>)}</SelectContent>
              </Select>
            </FormField>
          )}
          {target === 'POSTE' && (
            <>
              <FormField id="as-equipment" label="Poste du registre des équipements" hint="Recommandé : la licence suit l'équipement réel">
                <EquipmentPicker value={equipment} onChange={setEquipment} />
              </FormField>
              {!equipment && (
                <FormField id="as-device" label="Ou poste hors registre" hint="Nom de la machine ou numéro de série">
                  <Input id="as-device" value={device} maxLength={100} onChange={(e) => setDevice(e.target.value)} placeholder="Ex. PC-COMPTA-02 ou SN 5CG1234XYZ" />
                </FormField>
              )}
            </>
          )}
          <div className="grid gap-4 sm:grid-cols-[140px_minmax(0,1fr)]">
            <FormField id="as-seats" label="Postes occupés" required>
              <Input id="as-seats" type="number" min={1} max={license.freeSeats} step={1} value={seats} onChange={(e) => setSeats(e.target.value)} />
            </FormField>
            <FormField id="as-note" label="Note">
              <Input id="as-note" value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} placeholder="Ex. installée le 02/12" />
            </FormField>
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Annuler</Button>
          <Button onClick={() => void save()} disabled={saving}>{saving && <Loader2 className="animate-spin" />} Attribuer</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function ReleaseDialog({ assignment, onOpenChange, onSaved }: { assignment: LicenseAssignment | null; onOpenChange: (o: boolean) => void; onSaved: () => void }) {
  const [reason, setReason] = useState('');
  const [saving, setSaving] = useState(false);
  useEffect(() => { if (assignment) setReason(''); }, [assignment]);

  async function save() {
    if (reason.trim().length < 3) { toast.error('Indiquez le motif de la libération'); return; }
    setSaving(true);
    try {
      await api.post(`/licenses/assignments/${assignment!.id}/release`, { reason });
      toast.success('Attribution libérée');
      onSaved();
      onOpenChange(false);
    } catch (e) {
      toast.error(getErrorMessage(e));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={!!assignment} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Libérer l'attribution</DialogTitle>
          <DialogDescription>{assignment && `${assignmentTarget(assignment)} : ${assignment.seats} poste(s) redeviendront libres. L'attribution reste dans l'historique.`}</DialogDescription>
        </DialogHeader>
        <FormField id="rel-reason" label="Motif" required>
          <Input id="rel-reason" value={reason} maxLength={500} onChange={(e) => setReason(e.target.value)} placeholder="Ex. départ de l'agent, poste remplacé" />
        </FormField>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Annuler</Button>
          <Button onClick={() => void save()} disabled={saving}>{saving && <Loader2 className="animate-spin" />} Libérer</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
