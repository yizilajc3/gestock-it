import type { Prisma } from '@prisma/client';

/**
 * Description des 4 niveaux de la hiérarchie DÉPARTEMENT → DIRECTION → UNITÉ → SERVICE.
 * Un seul service générique (org.service.ts) les gère à partir de cette configuration.
 */
export type OrgLevelKey = 'department' | 'direction' | 'unit' | 'service';

export interface OrgFilters {
  departmentId?: string;
  directionId?: string;
  unitId?: string;
}

export interface OrgLevel {
  key: OrgLevelKey;
  /** Libellés français */
  singular: string;
  plural: string;
  /** « le département », « la direction », « l'unité », « le service » */
  the: string;
  /** « du département », « de la direction », « de l'unité », « du service » */
  of: string;
  feminine: boolean;
  /** Champ parent (absent pour le département) */
  parent?: { field: 'departmentId' | 'directionId' | 'unitId'; level: OrgLevelKey };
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
    counts: { directions: 'direction(s)', beneficiaries: 'bénéficiaire(s)', movements: 'mouvement(s)' },
    include: {},
    ancestorWhere: () => ({}),
  },
  direction: {
    key: 'direction', singular: 'direction', plural: 'directions', the: 'la direction', of: 'de la direction', feminine: true,
    parent: { field: 'departmentId', level: 'department' },
    counts: { units: 'unité(s)', beneficiaries: 'bénéficiaire(s)', movements: 'mouvement(s)' },
    include: { department: dep },
    ancestorWhere: (f) => ({ departmentId: f.departmentId }) satisfies Prisma.DirectionWhereInput,
  },
  unit: {
    key: 'unit', singular: 'unité', plural: 'unités', the: "l'unité", of: "de l'unité", feminine: true,
    parent: { field: 'directionId', level: 'direction' },
    counts: { services: 'service(s)', beneficiaries: 'bénéficiaire(s)', movements: 'mouvement(s)' },
    include: { direction: { select: { id: true, code: true, name: true, department: dep } } },
    ancestorWhere: (f) =>
      ({
        directionId: f.directionId,
        direction: f.departmentId ? { departmentId: f.departmentId } : undefined,
      }) satisfies Prisma.UnitWhereInput,
  },
  service: {
    key: 'service', singular: 'service', plural: 'services', the: 'le service', of: 'du service', feminine: false,
    parent: { field: 'unitId', level: 'unit' },
    counts: { beneficiaries: 'bénéficiaire(s)', movements: 'mouvement(s)' },
    include: {
      unit: { select: { id: true, code: true, name: true, direction: { select: { id: true, code: true, name: true, department: dep } } } },
    },
    ancestorWhere: (f) =>
      ({
        unitId: f.unitId,
        unit:
          f.directionId || f.departmentId
            ? { directionId: f.directionId, direction: f.departmentId ? { departmentId: f.departmentId } : undefined }
            : undefined,
      }) satisfies Prisma.ServiceWhereInput,
  },
};
