import type { Budget } from '@/lib/budget';
export type RoleCode = 'SUPER_ADMIN' | 'ADMIN' | 'GESMAT';
export type RecordStatus = 'ACTIF' | 'INACTIF';

export interface UserProfile {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  phone: string | null;
  role: { code: RoleCode; name: string };
  permissions: string[];
  /** Espaces budgétaires accessibles (fixés par le Super Administrateur) */
  budgets?: Budget[];
  mustChangePassword: boolean;
  lastLoginAt: string | null;
}

export interface ManagedUser {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  phone: string | null;
  status: RecordStatus;
  mustChangePassword: boolean;
  lastLoginAt: string | null;
  lockedUntil: string | null;
  createdAt: string;
  updatedAt: string;
  role: { code: RoleCode; name: string };
  createdBy: { id: string; firstName: string; lastName: string } | null;
  accessInvestment: boolean;
  accessOperating: boolean;
  _count: { permissionOverrides: number };
}

export interface PageMeta {
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}

export interface Paginated<T> {
  data: T[];
  meta: PageMeta;
}

export const ROLE_LABELS: Record<RoleCode, string> = {
  SUPER_ADMIN: 'Super Administrateur',
  ADMIN: 'Administrateur',
  GESMAT: 'Gestionnaire des matériels',
};
