import { z } from 'zod';
import { paginationSchema, searchParam } from '../../utils/pagination';
import { passwordSchema } from '../../utils/password';

const roleCode = z.enum(['SUPER_ADMIN', 'ADMIN', 'GESMAT'], { message: 'Rôle invalide' });
const name = (label: string) => z.string().trim().min(1, `${label} requis`).max(100, `${label} trop long`);
const phone = z
  .string()
  .trim()
  .max(30, 'Téléphone trop long')
  .regex(/^[+0-9 ().-]*$/, 'Téléphone invalide')
  .optional()
  .transform((v) => (v ? v : null));

export const listUsersQuery = paginationSchema.extend({
  search: searchParam,
  role: roleCode.optional(),
  status: z.enum(['ACTIF', 'INACTIF']).optional(),
  sort: z.enum(['lastName', 'email', 'createdAt', 'lastLoginAt']).default('lastName'),
  order: z.enum(['asc', 'desc']).default('asc'),
});

export const createUserSchema = z.object({
  email: z.string().trim().toLowerCase().pipe(z.email('Adresse email invalide')),
  firstName: name('Prénom'),
  lastName: name('Nom'),
  phone,
  role: roleCode,
  /** Facultatif : à défaut, un mot de passe provisoire est généré */
  password: passwordSchema.optional(),
});

export const updateUserSchema = z.object({
  email: z.string().trim().toLowerCase().pipe(z.email('Adresse email invalide')).optional(),
  firstName: name('Prénom').optional(),
  lastName: name('Nom').optional(),
  phone,
  role: roleCode.optional(),
});

export const statusSchema = z.object({
  status: z.enum(['ACTIF', 'INACTIF'], { message: 'Statut invalide' }),
  reason: z.string().trim().max(500).optional(),
});

export const idParam = z.object({ id: z.uuid('Identifiant invalide') });
