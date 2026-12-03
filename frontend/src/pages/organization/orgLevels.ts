import type { OrgItem, OrgLevelKey, OrgRef, OrgSelection } from '@/types/organization';

export interface OrgLevelConfig {
  key: OrgLevelKey;
  endpoint: string;
  title: string;
  singular: string;
  /** « le département », « l'unité »... */
  the: string;
  feminine: boolean;
  description: string;
  /** Profondeur du sélecteur de parent (0 = pas de parent) */
  parentDepth: 0 | 1 | 2;
  /** Compteur des sous-éléments affiché dans le tableau */
  childCount?: { relation: string; label: string };
  /** Chemin des ancêtres pour l'affichage */
  ancestors: (item: OrgItem) => OrgRef[];
  /** Sélection initiale du parent à l'édition */
  selection: (item: OrgItem) => Partial<OrgSelection>;
}

export const ORG_LEVEL_CONFIG: Record<OrgLevelKey, OrgLevelConfig> = {
  department: {
    key: 'department', endpoint: '/departments', title: 'Départements', singular: 'département', the: 'le département', feminine: false,
    description: 'Premier niveau de la structure : Département → Unité → Service.',
    parentDepth: 0,
    childCount: { relation: 'units', label: 'Unités' },
    ancestors: () => [],
    selection: () => ({}),
  },
  unit: {
    key: 'unit', endpoint: '/units', title: 'Unités', singular: 'unité', the: "l'unité", feminine: true,
    description: 'Unités rattachées à un département.',
    parentDepth: 1,
    childCount: { relation: 'services', label: 'Services' },
    ancestors: (i) => (i.department ? [i.department] : []),
    selection: (i) => ({ departmentId: i.departmentId }),
  },
  service: {
    key: 'service', endpoint: '/services', title: 'Services', singular: 'service', the: 'le service', feminine: false,
    description: 'Services rattachés à une unité. Les bénéficiaires sont affectés à un service.',
    parentDepth: 2,
    ancestors: (i) => (i.unit ? [i.unit.department, i.unit] : []),
    selection: (i) => ({ departmentId: i.unit?.department.id, unitId: i.unitId }),
  },
};

/** Identifiant du parent = dernier niveau sélectionné. */
export function parentIdOf(sel: OrgSelection, depth: number): string {
  return [sel.departmentId, sel.unitId][depth - 1] ?? '';
}
