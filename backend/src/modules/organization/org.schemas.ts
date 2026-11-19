import { z } from 'zod';
import { paginationSchema, searchParam } from '../../utils/pagination';
import { codeField, optionalText, optionalUuid } from '../../utils/schemas';

export const listOrgQuery = paginationSchema.extend({
  search: searchParam,
  status: z.enum(['ACTIF', 'INACTIF']).optional(),
  departmentId: optionalUuid,
  directionId: optionalUuid,
  unitId: optionalUuid,
  sort: z.enum(['code', 'name', 'createdAt']).default('name'),
  order: z.enum(['asc', 'desc']).default('asc'),
});

const name = z.string().trim().min(1, 'Le nom est requis').max(150, 'Le nom ne doit pas dépasser 150 caractères');

export const createOrgSchema = z.object({
  code: codeField,
  name,
  description: optionalText(1000, 'La description'),
  /** Identifiant du parent (obligatoire sauf pour un département) */
  parentId: z.uuid('Parent invalide').optional(),
});

export const updateOrgSchema = z.object({
  code: codeField.optional(),
  name: name.optional(),
  // .optional() externe : champ absent = inchangé (et non effacé)
  description: optionalText(1000, 'La description').optional(),
  parentId: z.uuid('Parent invalide').optional(),
});

export const treeQuery = z.object({
  activeOnly: z
    .enum(['true', 'false'])
    .default('false')
    .transform((v) => v === 'true'),
});
