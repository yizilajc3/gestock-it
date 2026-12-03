export type OrderState = 'EN_ATTENTE' | 'PARTIELLE' | 'RECUE' | 'SOLDEE' | 'ANNULEE';

interface UserRef { id: string; firstName: string; lastName: string }

export interface PurchaseOrderLine {
  id: string;
  articleId: string;
  quantity: number;
  unitPrice: number | null;
  received: number;
  remaining: number;
  amount: number | null;
  article: { id: string; code: string; designation: string; unitOfMeasure: { abbreviation: string } };
}

export interface PurchaseOrder {
  id: string;
  number: string;
  budget: 'INVESTISSEMENT' | 'EXPLOITATION';
  orderDate: string;
  expectedDate: string | null;
  reference: string | null;
  note: string | null;
  status: 'OUVERTE' | 'SOLDEE' | 'ANNULEE';
  state: OrderState;
  closedAt: string | null;
  closedReason: string | null;
  supplier: { id: string; code: string; name: string };
  createdBy: UserRef;
  closedBy: UserRef | null;
  lines: PurchaseOrderLine[];
  totals: { ordered: number; received: number; remaining: number; amount: number; rate: number };
  receipts?: { id: string; number: string; status: 'VALIDE' | 'ANNULE'; movementDate: string; invoiceNumber: string | null }[];
}

export const ORDER_STATE: Record<OrderState, { label: string; className: string }> = {
  EN_ATTENTE: { label: 'En attente de livraison', className: 'bg-muted text-muted-foreground' },
  PARTIELLE: { label: 'Livrée en partie', className: 'bg-warning/15 text-warning' },
  RECUE: { label: 'Reçue', className: 'bg-success/12 text-success' },
  SOLDEE: { label: 'Soldée', className: 'bg-primary/10 text-primary' },
  ANNULEE: { label: 'Annulée', className: 'bg-muted text-muted-foreground line-through' },
};

export const money = (n: number | null | undefined) => (n === null || n === undefined ? '—' : n.toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
