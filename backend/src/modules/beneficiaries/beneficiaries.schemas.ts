import { z } from 'zod';
import { paginationSchema, searchParam } from '../../utils/pagination';
import { optionalText, optionalUuid } from '../../utils/schemas';

const upperName = (label: string) =>
  z.string().trim().min(1, `${label} requis`).max(100, `${label} trop long`).transform((v) => v.toUpperCase());
const capitalized = (label: string) =>
  z
    .string()
    .trim()
    .min(1, `${label} requis`)
    .max(100, `${label} trop long`)
    .transform((v) => v.charAt(0).toUpperCase() + v.slice(1));

const email = z
  .union([z.literal(''), z.email('Adresse email invalide').max(255)])
  .optional()
  .nullable()
  .transform((v) => (v ? v.toLowerCase() : null));

const phone = z
  .string()
  .trim()
  .max(30, 'Téléphone trop long')
  .regex(/^[+0-9 ().-]*$/, 'Téléphone invalide')
  .optional()
  .nullable()
  .transform((v) => (v ? v : null));

const org = {
  departmentId: z.uuid('Département requis'),
  directionId: z.uuid('Direction requise'),
  unitId: z.uuid('Unité requise'),
  serviceId: z.uuid('Service requis'),
};

export const createBeneficiarySchema = z.object({
  matricule: z.string().trim().toUpperCase().min(1, 'Le matricule est requis').max(50, 'Matricule trop long'),
  lastName: upperName('Nom'),
  middleName: optionalText(100, 'Le postnom').transform((v) => v?.toUpperCase() ?? null),
  firstName: capitalized('Prénom'),
  jobTitle: optionalText(150, 'La fonction'),
  email,
  phone,
  ...org,
});

export const updateBeneficiarySchema = createBeneficiarySchema.partial();

export const listBeneficiariesQuery = paginationSchema.extend({
  search: searchParam,
  status: z.enum(['ACTIF', 'INACTIF']).optional(),
  departmentId: optionalUuid,
  directionId: optionalUuid,
  unitId: optionalUuid,
  serviceId: optionalUuid,
  sort: z.enum(['lastName', 'matricule', 'createdAt']).default('lastName'),
  order: z.enum(['asc', 'desc']).default('asc'),
});

/** Recherche rapide (formulaire de sortie) */
export const lookupQuery = z.object({
  q: z.string().trim().min(1, 'Saisissez au moins un caractère').max(100),
  limit: z.coerce.number().int().min(1).max(20).default(10),
});
