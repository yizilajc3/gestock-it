import { useMemo } from 'react';
import { Building2, MapPin, UserRound, Users } from 'lucide-react';
import { FormField } from '@/components/form/FormField';
import { BeneficiaryPicker, type BeneficiaryLookup } from '@/components/org/BeneficiaryPicker';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useOrgTree } from '@/hooks/useOrgTree';
import { cn } from '@/lib/utils';

export type TargetKind = 'AGENT' | 'DIRECTION' | 'SERVICE' | 'LIEU';
export interface TargetValue {
  target: TargetKind;
  beneficiary: BeneficiaryLookup | null;
  directionId: string;
  serviceId: string;
  location: string;
  /** Agent qui répond des équipements affectés à une direction, un service ou un lieu */
  responsible: BeneficiaryLookup | null;
}
export const emptyTarget = (target: TargetKind = 'AGENT', directionId = ''): TargetValue => ({ target, beneficiary: null, directionId, serviceId: '', location: '', responsible: null });

export const TARGET_OPTIONS: { value: TargetKind; label: string; Icon: typeof UserRound }[] = [
  { value: 'AGENT', label: 'Un agent', Icon: UserRound },
  { value: 'DIRECTION', label: 'Une direction', Icon: Building2 },
  { value: 'SERVICE', label: 'Un service', Icon: Users },
  { value: 'LIEU', label: 'Un bureau / lieu', Icon: MapPin },
];

const NONE = 'AUCUN';

/** Erreur de saisie du destinataire, ou null. */
export function targetProblem(v: TargetValue, needsResponsible = false): string | null {
  if (needsResponsible && v.target !== 'AGENT' && !v.responsible) return "Désignez l'agent responsable de l'équipement";
  if (v.target === 'AGENT' && !v.beneficiary) return 'Choisissez le bénéficiaire';
  if (v.target === 'DIRECTION' && !v.directionId) return 'Choisissez la direction';
  if (v.target === 'SERVICE' && !v.serviceId) return 'Choisissez le service';
  if (v.target === 'LIEU' && !v.location.trim()) return 'Indiquez le bureau ou le lieu';
  if (v.target === 'LIEU' && !v.directionId && !v.serviceId) return 'Indiquez la direction responsable du lieu';
  return null;
}

/** Champs envoyés à l'API (sorties et réaffectations). */
export function targetPayload(v: TargetValue) {
  return {
    target: v.target,
    beneficiaryId: v.target === 'AGENT' ? v.beneficiary?.id : undefined,
    directionId: v.target === 'DIRECTION' || (v.target === 'LIEU' && !v.serviceId) ? v.directionId || undefined : undefined,
    serviceId: v.target === 'SERVICE' || v.target === 'LIEU' ? v.serviceId || undefined : undefined,
    location: v.target === 'LIEU' ? v.location.trim() : undefined,
    responsibleId: v.target !== 'AGENT' ? v.responsible?.id : undefined,
  };
}

interface Props {
  value: TargetValue;
  onChange: (v: TargetValue) => void;
  error?: string;
  /** Sortie prévue au plan : la direction est imposée (agents, services et lieux de cette direction) */
  lockedDirectionId?: string;
  /** Équipements durables : un agent responsable est demandé hors affectation à un agent */
  needsResponsible?: boolean;
}

/**
 * Choix du destinataire d'une sortie ou d'une réaffectation : un agent (rattachement repris
 * de sa fiche), une direction, un service, ou un bureau / lieu rattaché à une direction.
 */
export function TargetPicker({ value, onChange, error, lockedDirectionId, needsResponsible = false }: Props) {
  const { tree } = useOrgTree();
  const directions = useMemo(
    () => (tree ?? []).flatMap((d) => d.directions.map((x) => ({ id: x.id, name: x.name, department: d.name }))).sort((a, b) => a.name.localeCompare(b.name, 'fr')),
    [tree],
  );
  const services = useMemo(
    () => (tree ?? []).flatMap((d) => d.directions.flatMap((x) => x.units.flatMap((u) => u.services.map((s) => ({ id: s.id, name: s.name, directionId: x.id, direction: x.name })))))
      .sort((a, b) => a.name.localeCompare(b.name, 'fr')),
    [tree],
  );
  const lockedName = directions.find((d) => d.id === lockedDirectionId)?.name;
  const scopedServices = lockedDirectionId ? services.filter((s) => s.directionId === lockedDirectionId) : value.target === 'LIEU' && value.directionId ? services.filter((s) => s.directionId === value.directionId) : services;
  const set = (patch: Partial<TargetValue>) => onChange({ ...value, ...patch });
  const outside = value.target === 'AGENT' && lockedDirectionId && value.beneficiary && value.beneficiary.direction.id !== lockedDirectionId;

  return (
    <div className="space-y-3">
      <div role="radiogroup" aria-label="Type de destinataire" className="grid grid-cols-2 gap-1.5">
        {TARGET_OPTIONS.map(({ value: v, label, Icon }) => (
          <button
            key={v} type="button" role="radio" aria-checked={value.target === v}
            onClick={() => onChange({ ...emptyTarget(v, lockedDirectionId ?? (v === 'DIRECTION' || v === 'LIEU' ? value.directionId : '')) })}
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
              {[value.beneficiary.direction.name, value.beneficiary.service.name].join(' · ')} — rattachement repris de la fiche de l'agent.
            </p>
          )}
          {outside && <p className="text-xs text-warning">Cet agent n'appartient pas à la direction {lockedName} : la sortie comptera pour sa propre direction.</p>}
        </>
      )}

      {value.target === 'DIRECTION' && (
        <FormField id="target-direction" label="Direction" required>
          <Select value={value.directionId} onValueChange={(v) => set({ directionId: v })} disabled={!!lockedDirectionId}>
            <SelectTrigger id="target-direction" className="w-full" aria-invalid={!!error}><SelectValue placeholder="Choisir la direction" /></SelectTrigger>
            <SelectContent>{directions.map((d) => <SelectItem key={d.id} value={d.id}>{d.name} <span className="text-muted-foreground">· {d.department}</span></SelectItem>)}</SelectContent>
          </Select>
        </FormField>
      )}

      {value.target === 'SERVICE' && (
        <FormField id="target-service" label="Service" required>
          <Select value={value.serviceId} onValueChange={(v) => set({ serviceId: v })}>
            <SelectTrigger id="target-service" className="w-full" aria-invalid={!!error}><SelectValue placeholder="Choisir le service" /></SelectTrigger>
            <SelectContent>{scopedServices.map((s) => <SelectItem key={s.id} value={s.id}>{s.name} <span className="text-muted-foreground">· {s.direction}</span></SelectItem>)}</SelectContent>
          </Select>
        </FormField>
      )}

      {value.target === 'LIEU' && (
        <>
          <FormField id="target-location" label="Bureau ou lieu" required>
            <Input id="target-location" value={value.location} maxLength={150} onChange={(e) => set({ location: e.target.value })} placeholder="Ex. Bureau 104, Salle de réunion B" aria-invalid={!!error && !value.location.trim()} />
          </FormField>
          <FormField id="target-direction" label="Direction responsable" required>
            <Select value={value.directionId} onValueChange={(v) => set({ directionId: v, serviceId: '' })} disabled={!!lockedDirectionId}>
              <SelectTrigger id="target-direction" className="w-full"><SelectValue placeholder="Choisir la direction" /></SelectTrigger>
              <SelectContent>{directions.map((d) => <SelectItem key={d.id} value={d.id}>{d.name}</SelectItem>)}</SelectContent>
            </Select>
          </FormField>
          <FormField id="target-lieu-service" label="Service (facultatif)">
            <Select value={value.serviceId || NONE} onValueChange={(v) => set({ serviceId: v === NONE ? '' : v })} disabled={!value.directionId}>
              <SelectTrigger id="target-lieu-service" className="w-full"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value={NONE}>Aucun service précis</SelectItem>
                {scopedServices.map((s) => <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>)}
              </SelectContent>
            </Select>
          </FormField>
        </>
      )}

      {needsResponsible && value.target !== 'AGENT' && (
        <FormField id="target-responsible" label="Agent responsable" required hint="Il répond de l'équipement ; il doit appartenir à la même direction.">
          <BeneficiaryPicker value={value.responsible} onChange={(b) => set({ responsible: b })} invalid={!!error && !value.responsible} />
        </FormField>
      )}
      {error && <p role="alert" className="text-xs text-destructive">{error}</p>}
    </div>
  );
}
