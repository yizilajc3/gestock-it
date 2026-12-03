import type { Budget } from '@/lib/budget';
import type { MovementStatus } from './movements';

interface UserRef { id: string; firstName: string; lastName: string; email: string }
interface LocRef { id: string; name: string }

/** Transfert de stock entre deux emplacements (le stock total ne change pas). */
export interface Transfer {
  id: string;
  number: string;
  status: MovementStatus;
  budget: Budget;
  transferDate: string;
  reason: string | null;
  observation: string | null;
  createdAt: string;
  cancelledAt: string | null;
  cancelReason: string | null;
  fromLocation: LocRef;
  toLocation: LocRef;
  createdBy: UserRef;
  cancelledBy: UserRef | null;
  items: {
    id: string;
    articleId: string;
    quantity: number;
    fromBefore: number;
    toBefore: number;
    observation: string | null;
    article: { id: string; designation: string; reference: string | null; unitOfMeasure: { abbreviation: string; name: string } };
  }[];
  totals: { lines: number; quantity: number };
}

/** Une ligne de l'état du stock par emplacement. */
export interface LocationStockRow {
  location: { id: string; name: string; status: string; isDefault: boolean };
  article: {
    id: string; designation: string; reference: string | null; nature: string; status: string;
    category: { name: string }; unitOfMeasure: { abbreviation: string };
    storageLocationId: string | null; totalQuantity: number;
  };
  quantity: number;
  updatedAt: string;
}

export interface LocationSummary { id: string; name: string; status: string; isDefault: boolean; articles: number; quantity: number }
