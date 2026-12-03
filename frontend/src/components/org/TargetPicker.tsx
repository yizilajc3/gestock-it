import { useMemo } from 'react';
import { Building2, MapPin, UserRound, Users } from 'lucide-react';
import { FormField } from '@/components/form/FormField';
import { BeneficiaryPicker, type BeneficiaryLookup } from '@/components/org/BeneficiaryPicker';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useOrgTree } from '@/hooks/useOrgTree';
import { cn } from '@/lib/utils';

export type TargetKind = 'AGENT' | 'DEPARTEMENT' | 'SERVICE' | 'LIEU';
export interface TargetValue {
  target: TargetKind;
  beneficiary: BeneficiaryLookup | null;
  departmentId: string;
  serviceId: string;
  location: string;
}
export const emptyTarget = (target: TargetKind = 'AGENT', departmentId = ''): TargetValue => ({ target, beneficiary: null, departmentId, serviceId: '', location: '' });

export const TARGET_OPTIONS: { value: TargetKind; label: string; Icon: typeof UserRound }[] = [
  { value: 'AGENT', label: 'Un agent', Icon: UserRound },
  { value: 'DEPARTEMENT', label: 'Un département', Icon: Building2 },
  { value: 'SERVICE', label: 'Un service', Icon: Users },
  { value: 'LIEU', label: 'Un bureau / lieu', Icon: MapPin },
];

const NONE = 'AUCUN';

/** Erreur de saisie du destinataire, ou null. */
export function targetProblem(v: TargetValue): string | null {
  if (v.target === 'AGENT' && !v.beneficiary) return 'Choisissez le bénéficiaire';
  if (v.target === 'DEPARTEMENT' && !v.departmentId) return 'Choisissez le département';
  if (v.target === 'SERVICE' && !v.serviceId) return 'Choisissez le service';
  if (v.target === 'LIEU' && !v.location.trim()) return 'Indiquez le bureau ou le lieu';
  if (v.target === 'LIEU' && !v.departmentId && !v.serviceId) return 'Indiquez le département responsable du lieu';
  return null;
}

/** Champs envoyés à l'API (sorties et réaffectations). */
export function targetPayload(v: TargetValue) {
  return {
    target: v.target,
    beneficiaryId: v.target === 'AGENT' ? v.beneficiary?.id : undefined,
    departmentId: v.target === 'DEPARTEMENT' || (v.target === 'LIEU' && !v.serviceId) ? v.departmentId || undefined : undefined,
    serviceId: v.target === 'SERVICE' || v.target === 'LIEU' ? v.serviceId || undefined : undefined,
    location: v.target === 'LIEU' ? v.location.trim() : undefined,
  };
}

interface Props {
  value: TargetValue;
  onChange: (v: TargetValue) => void;
  error?: string;
  /** Sortie prévue au plan : le département est imposé (agents, services et lieux de ce département) */
  lockedDepartmentId?: string;
}

/**
 * Choix du destinataire d'une sortie ou d'une réaffectation : un agent (rattachement repris
 * de sa fiche), un département, un service, ou un bureau / lieu rattaché à un département.
 */
export function TargetPicker({ value, onChange, error, lockedDepartmentId }: Props) {
  const { tree } = useOrgTree();
  const departments = useMemo(
    () => (tree ?? []).map((d) => ({ id: d.id, name: d.name })).sort((a, b) => a.name.localeCompare(b.name, 'fr')),
    [tree],
  );
  const services = useMemo(
    () => (tree ?? []).flatMap((d) => d.units.flatMap((u) => u.services.map((s) => ({ id: s.id, name: s.name, departmentId: d.id, department: d.name }))))
      .sort((a, b) => a.name.localeCompare(b.name, 'fr')),
    [tree],
  );
  const lockedName = departments.find((d) => d.id === lockedDepartmentId)?.name;
  const scopedServices = lockedDepartmentId ? services.filter((s) => s.departmentId === lockedDepartmentId) : value.target === 'LIEU' && value.departmentId ? services.filter((s) => s.departmentId === value.departmentId) : services;
  const set = (patch: Partial<TargetValue>) => onChange({ ...value, ...patch });
  const outside = value.target === 'AGENT' && lockedDepartmentId && value.beneficiary && value.beneficiary.department.id !== lockedDepartmentId;

  return (
    <div className="space-y-3">
      <div role="radiogroup" aria-label="Type de destinataire" className="grid grid-cols-2 gap-1.5">
        {TARGET_OPTIONS.map(({ value: v, label, Icon }) => (
          <button
            key={v} type="button" role="radio" aria-checked={value.target === v}
            onClick={() => onChange({ ...emptyTarget(v, lockedDepartmentId ?? (v === 'DEPARTEMENT' || v === 'LIEU' ? value.departmentId : '')) })}
            className={cn(
              'flex items-center gap-2 rounded-md border px-2.5 py-2 text-left text-sm transition-colors',
              value.target === v ? 'border-primary bg-primary/5 font-medium text-foreground' : 'text-muted-foreground hover:bg-muted',
            )}
          >
            <Icon className="size-4 shrink-0" /> {label}
          </button>
        ))}
      </div>

      {value.target === 'AGENT' && (
        <>
          <BeneficiaryPicker value={value.beneficiary} onChange={(b) => set({ beneficiary: b })} invalid={!!error} />
          {value.beneficiary && (
            <p className="text-xs text-muted-foreground">
              {[value.beneficiary.department.name, value.beneficiary.service.name].join(' · ')} — rattachement repris de la fiche de l'agent.
            </p>
          )}
          {outside && <p className="text-xs text-warning">Cet agent n'appartient pas au département {lockedName} : la sortie comptera pour son propre département.</p>}
        </>
      )}

      {value.target === 'DEPARTEMENT' && (
        <FormField id="target-department" label="Département" required>
          <Select value={value.departmentId} onValueChange={(v) => set({ departmentId: v })} disabled={!!lockedDepartmentId}>
            <SelectTrigger id="target-department" className="w-full" aria-invalid={!!error}><SelectValue placeholder="Choisir le département" /></SelectTrigger>
            <SelectContent>{departments.map((d) => <SelectItem key={d.id} value={d.id}>{d.name}</SelectItem>)}</SelectContent>
          </Select>
        </FormField>
      )}

      {value.target === 'SERVICE' && (
        <FormField id="target-service" label="Service" required>
          <Select value={value.serviceId} onValueChange={(v) => set({ serviceId: v })}>
            <SelectTrigger id="target-service" className="w-full" aria-invalid={!!error}><SelectValue placeholder="Choisir le service" /></SelectTrigger>
            <SelectContent>{scopedServices.map((s) => <SelectItem key={s.id} value={s.id}>{s.name} <span className="text-muted-foreground">· {s.department}</span></SelectItem>)}</SelectContent>
          </Select>
        </FormField>
      )}

      {value.target === 'LIEU' && (
        <>
          <FormField id="target-location" label="Bureau ou lieu" required>
            <Input id="target-location" value={value.location} maxLength={150} onChange={(e) => set({ location: e.target.value })} placeholder="Ex. Bureau 104, Salle de réunion B" aria-invalid={!!error && !value.location.trim()} />
          </FormField>
          <FormField id="target-department" label="Département responsable" required>
            <Select value={value.departmentId} onValueChange={(v) => set({ departmentId: v, serviceId: '' })} disabled={!!lockedDepartmentId}>
              <SelectTrigger id="target-department" className="w-full"><SelectValue placeholder="Choisir le département" /></SelectTrigger>
              <SelectContent>{departments.map((d) => <SelectItem key={d.id} value={d.id}>{d.name}</SelectItem>)}</SelectContent>
            </Select>
          </FormField>
          <FormField id="target-lieu-service" label="Service (facultatif)">
            <Select value={value.serviceId || NONE} onValueChange={(v) => set({ serviceId: v === NONE ? '' : v })} disabled={!value.departmentId}>
              <SelectTrigger id="target-lieu-service" className="w-full"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value={NONE}>Aucun service précis</SelectItem>
                {scopedServices.map((s) => <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>)}
              </SelectContent>
            </Select>
          </FormField>
        </>
      )}

      {error && <p role="alert" className="text-xs text-destructive">{error}</p>}
    </div>
  );
}
