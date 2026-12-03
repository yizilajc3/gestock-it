import type { Prisma } from '@prisma/client';

/**
 * Description des 3 niveaux de la hiérarchie DÉPARTEMENT → UNITÉ → SERVICE.
 * Un seul service générique (org.service.ts) les gère à partir de cette configuration.
 */
export type OrgLevelKey = 'department' | 'unit' | 'service';

export interface OrgFilters {
  departmentId?: string;
  unitId?: string;
}

export interface OrgLevel {
  key: OrgLevelKey;
  /** Libellés français */
  singular: string;
  plural: string;
  /** « le département », « l'unité », « le service » */
  the: string;
  /** « du département », « de l'unité », « du service » */
  of: string;
  feminine: boolean;
  /** Champ parent (absent pour le département) */
  parent?: { field: 'departmentId' | 'unitId'; level: OrgLevelKey };
  /** Relations comptées (sous-éléments, bénéficiaires, mouvements) */
  counts: Record<string, string>;
  /** Parent et ancêtres inclus dans les réponses */
  include: object;
  /** Filtres par ancêtre */
  ancestorWhere: (f: OrgFilters) => object;
}

const dep = { select: { id: true, code: true, name: true } } as const;

export const ORG_LEVELS: Record<OrgLevelKey, OrgLevel> = {
  department: {
    key: 'department', singular: 'département', plural: 'départements', the: 'le département', of: 'du département', feminine: false,
    counts: { units: 'unité(s)', beneficiaries: 'bénéficiaire(s)', movements: 'mouvement(s)' },
    include: {},
    ancestorWhere: () => ({}),
  },
  unit: {
    key: 'unit', singular: 'unité', plural: 'unités', the: "l'unité", of: "de l'unité", feminine: true,
    parent: { field: 'departmentId', level: 'department' },
    counts: { services: 'service(s)', beneficiaries: 'bénéficiaire(s)', movements: 'mouvement(s)' },
    include: { department: dep },
    ancestorWhere: (f) => ({ departmentId: f.departmentId }) satisfies Prisma.UnitWhereInput,
  },
  service: {
    key: 'service', singular: 'service', plural: 'services', the: 'le service', of: 'du service', feminine: false,
    parent: { field: 'unitId', level: 'unit' },
    counts: { beneficiaries: 'bénéficiaire(s)', movements: 'mouvement(s)' },
    include: {
      unit: { select: { id: true, code: true, name: true, department: dep } },
    },
    ancestorWhere: (f) =>
      ({
        unitId: f.unitId,
        unit: f.departmentId ? { departmentId: f.departmentId } : undefined,
      }) satisfies Prisma.ServiceWhereInput,
  },
};
