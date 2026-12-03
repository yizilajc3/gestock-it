import type { Budget } from '@/lib/budget';
import type { TargetKind } from '@/components/org/TargetPicker';

export type AssignmentStatus = 'AFFECTE' | 'RESTITUE' | 'REBUT' | 'REAFFECTE' | 'ANNULE';

interface UserRef { id: string; firstName: string; lastName: string }
interface Ref { id: string; name: string }

export interface EquipmentAssignment {
  id: string;
  status: AssignmentStatus;
  serialNumber: string | null;
  inventoryNumber: string | null;
  note: string | null;
  target: TargetKind;
  targetLabel: string;
  location: string | null;
  responsibleLabel: string | null;
  warrantyUntil: string | null;
  returnCondition: 'BON' | 'USAGE' | 'DEFECTUEUX' | null;
  assignedAt: string;
  endedAt: string | null;
  endReason: string | null;
  previousId: string | null;
  nextId: string | null;
  article: { id: string; code: string; designation: string; budget: Budget; unitOfMeasure: { abbreviation: string }; category: { name: string } };
  exitMovement: { id: string; number: string; movementDate: string };
  returnMovement: { id: string; number: string; movementDate: string } | null;
  beneficiary: { id: string; matricule: string; lastName: string; middleName: string | null; firstName: string } | null;
  department: Ref;
  direction: Ref;
  unit: Ref | null;
  service: Ref | null;
  assignedBy: UserRef;
  endedBy: UserRef | null;
}
export type EquipmentDetail = EquipmentAssignment & { history: EquipmentAssignment[] };

export const STATUS_META: Record<AssignmentStatus, { label: string; className: string }> = {
  AFFECTE: { label: 'En service', className: 'bg-success/12 text-success' },
  RESTITUE: { label: 'Restitué en stock', className: 'bg-primary/10 text-primary' },
  REBUT: { label: 'Mis au rebut', className: 'bg-destructive/12 text-destructive' },
  REAFFECTE: { label: 'Réaffecté', className: 'bg-muted text-muted-foreground' },
  ANNULE: { label: 'Bon annulé', className: 'bg-muted text-muted-foreground' },
};

/** Équipement d'un bon (fiche du mouvement). */
export interface MovementEquipment {
  id: string;
  status: AssignmentStatus;
  serialNumber: string | null;
  inventoryNumber: string | null;
  target: TargetKind;
  location: string | null;
  assignedAt: string;
  endedAt: string | null;
  article: { code: string; designation: string };
  beneficiary: { matricule: string; lastName: string; firstName: string } | null;
  direction: { name: string };
  service: { name: string } | null;
}

/**
 * Nom d'une structure précédé de son niveau, sans doublon : « Service Paie », mais
 * « Service Réseaux et Télécoms » reste tel quel s'il commence déjà par « Service ».
 */
export function orgName(kind: 'Service' | 'Direction', name: string) {
  return name.toLowerCase().startsWith(kind.toLowerCase()) ? name : `${kind} ${name}`;
}

/** Destinataire d'un équipement ou d'un bon de sortie en clair. */
export function destinationLabel(m: {
  beneficiary?: { matricule: string; lastName: string; middleName?: string | null; firstName: string } | null;
  location?: string | null; service?: { name: string } | null; direction?: { name: string } | null;
}) {
  if (m.beneficiary) return `${[m.beneficiary.lastName, m.beneficiary.middleName, m.beneficiary.firstName].filter(Boolean).join(' ')} (${m.beneficiary.matricule})`;
  if (m.location) return `${m.location}${m.service ? ` · ${orgName('Service', m.service.name)}` : m.direction ? ` · ${orgName('Direction', m.direction.name)}` : ''}`;
  if (m.service) return orgName('Service', m.service.name);
  return m.direction ? orgName('Direction', m.direction.name) : '—';
}
