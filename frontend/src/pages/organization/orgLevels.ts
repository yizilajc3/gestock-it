import type { OrgItem, OrgLevelKey, OrgRef, OrgSelection } from '@/types/organization';

export interface OrgLevelConfig {
  key: OrgLevelKey;
  endpoint: string;
  title: string;
  singular: string;
  /** « le département », « la direction »... */
  the: string;
  feminine: boolean;
  description: string;
  /** Profondeur du sélecteur de parent (0 = pas de parent) */
  parentDepth: 0 | 1 | 2 | 3;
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
    description: 'Premier niveau de la structure : Département → Direction → Unité → Service.',
    parentDepth: 0,
    childCount: { relation: 'directions', label: 'Directions' },
    ancestors: () => [],
    selection: () => ({}),
  },
  direction: {
    key: 'direction', endpoint: '/directions', title: 'Directions', singular: 'direction', the: 'la direction', feminine: true,
    description: 'Directions rattachées à un département.',
    parentDepth: 1,
    childCount: { relation: 'units', label: 'Unités' },
    ancestors: (i) => (i.department ? [i.department] : []),
    selection: (i) => ({ departmentId: i.departmentId }),
  },
  unit: {
    key: 'unit', endpoint: '/units', title: 'Unités', singular: 'unité', the: "l'unité", feminine: true,
    description: 'Unités rattachées à une direction.',
    parentDepth: 2,
    childCount: { relation: 'services', label: 'Services' },
    ancestors: (i) => (i.direction ? [i.direction.department!, i.direction].filter(Boolean) : []),
    selection: (i) => ({ departmentId: i.direction?.department?.id, directionId: i.directionId }),
  },
  service: {
    key: 'service', endpoint: '/services', title: 'Services', singular: 'service', the: 'le service', feminine: false,
    description: 'Services rattachés à une unité. Les bénéficiaires sont affectés à un service.',
    parentDepth: 3,
    ancestors: (i) => (i.unit ? [i.unit.direction.department, i.unit.direction, i.unit] : []),
    selection: (i) => ({ departmentId: i.unit?.direction.department.id, directionId: i.unit?.direction.id, unitId: i.unitId }),
  },
};

/** Identifiant du parent = dernier niveau sélectionné. */
export function parentIdOf(sel: OrgSelection, depth: number): string {
  return [sel.departmentId, sel.directionId, sel.unitId][depth - 1] ?? '';
}
