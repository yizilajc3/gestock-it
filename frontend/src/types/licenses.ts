import type { Budget } from '@/lib/budget';

export type LicenseType = 'PERPETUELLE' | 'ABONNEMENT';
export type LicenseTarget = 'AGENT' | 'DEPARTEMENT' | 'SERVICE' | 'POSTE';
export type ExpiryState = 'PERPETUELLE' | 'EN_COURS' | 'PROCHE' | 'EXPIREE';

interface UserRef { id: string; firstName: string; lastName: string }

export interface License {
  id: string;
  code: string;
  software: string;
  publisher: string | null;
  version: string | null;
  type: LicenseType;
  seats: number;
  budget: Budget;
  purchaseDate: string | null;
  startDate: string | null;
  expiryDate: string | null;
  cost: number | null;
  supplierId: string | null;
  supplier: { id: string; code: string; name: string } | null;
  contractRef: string | null;
  notes: string | null;
  status: 'ACTIF' | 'INACTIF';
  hasKey: boolean;
  usedSeats: number;
  freeSeats: number;
  daysLeft: number | null;
  expiryState: ExpiryState;
  createdAt: string;
  updatedAt: string;
  createdBy: UserRef | null;
  updatedBy: UserRef | null;
}

export interface LicenseAssignment {
  id: string;
  target: LicenseTarget;
  seats: number;
  device: string | null;
  note: string | null;
  assignedAt: string;
  releasedAt: string | null;
  releaseReason: string | null;
  beneficiary: { id: string; matricule: string; lastName: string; middleName: string | null; firstName: string; service: { name: string } } | null;
  department: { id: string; name: string } | null;
  service: { id: string; name: string } | null;
  equipment: { id: string; inventoryNumber: string | null; serialNumber: string | null; status: string; article: { code: string; designation: string } } | null;
  assignedBy: UserRef;
  releasedBy: UserRef | null;
}

export interface LicenseRenewal {
  id: string;
  previousExpiry: string | null;
  newExpiry: string;
  cost: number | null;
  contractRef: string | null;
  renewedAt: string;
  renewedBy: UserRef;
}

export type LicenseDetail = License & { assignments: LicenseAssignment[]; renewals: LicenseRenewal[] };

export const LICENSE_TYPE_LABELS: Record<LicenseType, string> = { PERPETUELLE: 'Perpétuelle', ABONNEMENT: 'Abonnement' };
export const TARGET_LABELS: Record<LicenseTarget, string> = { AGENT: 'Agent', DEPARTEMENT: 'Département', SERVICE: 'Service', POSTE: 'Poste informatique' };

/** Bénéficiaire d'une attribution en clair */
export function assignmentTarget(a: LicenseAssignment) {
  if (a.beneficiary) return `${[a.beneficiary.lastName, a.beneficiary.middleName, a.beneficiary.firstName].filter(Boolean).join(' ')} (${a.beneficiary.matricule})`;
  return a.department?.name ?? a.service?.name ?? a.device ?? '';
}
