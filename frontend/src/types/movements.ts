import type { Budget } from '@/lib/budget';
import type { ArticleNature } from './stock';
import type { MovementEquipment } from './equipment';

export type MovementType = 'ENTREE' | 'SORTIE' | 'REGULARISATION';
export type MovementStatus = 'VALIDE' | 'ANNULE';
export type StockDirection = 'ENTRANT' | 'SORTANT';

interface UserRef { id: string; firstName: string; lastName: string; email: string }
interface OrgRef { id: string; name: string }

export interface MovementItem {
  id: string;
  articleId: string;
  direction: StockDirection;
  quantity: number;
  unitPrice: string | null;
  stockBefore: number;
  stockAfter: number;
  observation: string | null;
  /** Emplacement de la ligne (magasin de réception, de sortie ou inventorié) */
  location: { id: string; name: string } | null;
  article: {
    id: string; designation: string; reference: string | null; nature: ArticleNature;
    unitOfMeasure: { abbreviation: string; name: string };
  };
}

export interface Movement {
  id: string;
  number: string;
  type: MovementType;
  status: MovementStatus;
  /** Budget du bon ; null pour un ancien bon mélangeant les deux budgets */
  budget: Budget | null;
  movementDate: string;
  /** Reprise d'historique : bon d'avant la mise en service, sans effet sur le stock actuel */
  isHistorical: boolean;
  invoiceNumber: string | null;
  reason: string | null;
  observation: string | null;
  createdAt: string;
  cancelledAt: string | null;
  cancelReason: string | null;
  supplier: { id: string; name: string; contactPerson: string | null; phone: string | null } | null;
  beneficiary: { id: string; lastName: string; middleName: string | null; firstName: string; jobTitle: string | null } | null;
  department: OrgRef | null;
  unit: OrgRef | null;
  service: OrgRef | null;
  /** Sortie vers un bureau ou un lieu */
  location: string | null;
  createdBy: UserRef;
  cancelledBy: UserRef | null;
  attachments: { id: string; originalName: string; mimeType: string; sizeBytes: number; createdAt: string }[];
  items: MovementItem[];
  totals: { lines: number; quantity: number; value: number | null };
  /** Fiche d'un bon : équipements durables sortis (situation actuelle) ou restitués par ce bon */
  equipment?: MovementEquipment[];
}

export const MOVEMENT_META: Record<MovementType, {
  label: string; plural: string; endpoint: string; listPath: string; newPath: string;
  voucher: string; createPermission: string;
}> = {
  ENTREE: { label: 'Entrée', plural: 'Entrées de stock', endpoint: '/entries', listPath: '/entrees', newPath: '/entrees/nouvelle', voucher: "Bon d'entrée", createPermission: 'entries.create' },
  SORTIE: { label: 'Sortie', plural: 'Sorties de stock', endpoint: '/exits', listPath: '/sorties', newPath: '/sorties/nouvelle', voucher: 'Bon de sortie', createPermission: 'exits.create' },
  REGULARISATION: { label: 'Régularisation', plural: 'Régularisations', endpoint: '/adjustments', listPath: '/regularisations', newPath: '/regularisations/nouvelle', voucher: 'Bon de régularisation', createPermission: 'adjustments.create' },
};

export const fmtDateTime = (d: string | null | undefined) =>
  d ? new Date(d).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' }) : '—';
export const fmtMoney = (n: number | null | undefined) =>
  n === null || n === undefined ? '—' : n.toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
