import type { Budget } from '@/lib/budget';
import type { RecordStatus } from './auth';

export type ArticleNature = 'CONSOMMABLE' | 'DURABLE';
export type StockState = 'RUPTURE' | 'CRITIQUE' | 'FAIBLE' | 'NORMAL';

export const NATURE_LABELS: Record<ArticleNature, string> = {
  CONSOMMABLE: 'Consommable',
  DURABLE: 'Équipement durable',
};

export const STOCK_STATE_LABELS: Record<StockState, string> = {
  RUPTURE: 'Rupture',
  CRITIQUE: 'Critique',
  FAIBLE: 'Stock faible',
  NORMAL: 'Normal',
};

export interface ReferentialOptions {
  categories: { id: string; code: string; name: string; defaultNature: ArticleNature }[];
  brands: { id: string; name: string }[];
  unitsOfMeasure: { id: string; name: string; abbreviation: string }[];
  suppliers: { id: string; code: string; name: string }[];
  storageLocations: { id: string; code: string; name: string }[];
}

interface Ref { id: string; name: string }

export interface Article {
  id: string;
  code: string;
  reference: string | null;
  designation: string;
  description: string | null;
  model: string | null;
  nature: ArticleNature;
  /** Espace de l'article : budget d'investissement ou d'exploitation */
  budget: Budget;
  initialStock: number;
  /** Coût unitaire du stock initial (décimal renvoyé en texte) */
  initialUnitCost?: string | number | null;
  minThreshold: number;
  criticalThreshold: number;
  status: RecordStatus;
  createdAt: string;
  updatedAt: string;
  categoryId: string;
  brandId: string | null;
  unitOfMeasureId: string;
  defaultSupplierId: string | null;
  storageLocationId: string | null;
  category: Ref & { code: string };
  brand: Ref | null;
  unitOfMeasure: Ref & { abbreviation: string };
  defaultSupplier: (Ref & { code: string }) | null;
  storageLocation: (Ref & { code: string }) | null;
  balance: { quantity: number; totalEntries: number; totalExits: number; totalAdjustments: number; lastMovementAt: string | null } | null;
  createdBy: { id: string; firstName: string; lastName: string } | null;
  updatedBy: { id: string; firstName: string; lastName: string } | null;
  quantity: number;
  stockState: StockState;
}

export interface ArticleMovementLine {
  id: string;
  direction: 'ENTRANT' | 'SORTANT';
  quantity: number;
  stockBefore: number;
  stockAfter: number;
  unitPrice: string | null;
  movement: {
    id: string;
    number: string;
    type: 'ENTREE' | 'SORTIE' | 'REGULARISATION';
    status: 'VALIDE' | 'ANNULE';
    movementDate: string;
    reason: string | null;
    supplier: { name: string } | null;
    beneficiary: { lastName: string; firstName: string; matricule: string } | null;
    service: { name: string } | null;
    department?: { name: string } | null;
    location?: string | null;
  };
}

export interface ArticleDetail extends Article {
  recentMovements: ArticleMovementLine[];
}
