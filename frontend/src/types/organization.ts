import type { RecordStatus } from './auth';

export type OrgLevelKey = 'department' | 'direction' | 'unit' | 'service';

export interface OrgRef {
  id: string;
  code: string;
  name: string;
}

export interface TreeNode extends OrgRef {
  status: RecordStatus;
}
export interface TreeService extends TreeNode {}
export interface TreeUnit extends TreeNode { services: TreeService[] }
export interface TreeDirection extends TreeNode { units: TreeUnit[] }
export interface TreeDepartment extends TreeNode { directions: TreeDirection[] }

/** Élément d'un niveau tel que renvoyé par /api/{departments|directions|units|services} */
export interface OrgItem extends OrgRef {
  description: string | null;
  status: RecordStatus;
  createdAt: string;
  departmentId?: string;
  directionId?: string;
  unitId?: string;
  department?: OrgRef;
  direction?: OrgRef & { department?: OrgRef };
  unit?: OrgRef & { direction: OrgRef & { department: OrgRef } };
  _count: Record<string, number>;
}

/** Sélection en cascade Département > Direction > Unité > Service */
export interface OrgSelection {
  departmentId: string;
  directionId: string;
  unitId: string;
  serviceId: string;
}

export const EMPTY_SELECTION: OrgSelection = { departmentId: '', directionId: '', unitId: '', serviceId: '' };

export interface Beneficiary {
  id: string;
  matricule: string;
  lastName: string;
  middleName: string | null;
  firstName: string;
  jobTitle: string | null;
  email: string | null;
  phone: string | null;
  status: RecordStatus;
  departmentId: string;
  directionId: string;
  unitId: string;
  serviceId: string;
  department: OrgRef;
  direction: OrgRef;
  unit: OrgRef;
  service: OrgRef;
  createdAt: string;
  _count: { movements: number };
}

export const fullName = (b: { lastName: string; middleName: string | null; firstName: string }) =>
  [b.lastName, b.middleName, b.firstName].filter(Boolean).join(' ');
