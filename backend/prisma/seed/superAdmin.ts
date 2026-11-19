import type { PrismaClient } from '@prisma/client';
import { z } from 'zod';
import { hashPassword, passwordSchema } from '../../src/utils/password';

const inputSchema = z.object({
  email: z.string().trim().toLowerCase().pipe(z.email('Adresse email invalide')),
  password: passwordSchema,
  firstName: z.string().trim().min(1, 'Prénom requis'),
  lastName: z.string().trim().min(1, 'Nom requis'),
});

export type SuperAdminInput = z.input<typeof inputSchema>;

/**
 * Crée le premier Super Administrateur.
 * Ne modifie JAMAIS un compte existant (ni son mot de passe).
 */
export async function ensureSuperAdmin(prisma: PrismaClient, input: SuperAdminInput) {
  const data = inputSchema.parse(input);

  const existing = await prisma.user.findUnique({ where: { email: data.email } });
  if (existing) return { created: false, email: data.email };

  const role = await prisma.role.findUniqueOrThrow({ where: { code: 'SUPER_ADMIN' } });
  const user = await prisma.user.create({
    data: {
      email: data.email,
      firstName: data.firstName,
      lastName: data.lastName,
      passwordHash: await hashPassword(data.password),
      roleId: role.id,
      mustChangePassword: true,
      passwordChangedAt: new Date(),
    },
  });

  await prisma.auditLog.create({
    data: {
      action: 'CREATION',
      category: 'UTILISATEUR',
      description: `Création du premier Super Administrateur (${user.email})`,
      entityType: 'User',
      entityId: user.id,
      newData: { email: user.email, firstName: user.firstName, lastName: user.lastName, role: 'SUPER_ADMIN' },
    },
  });

  return { created: true, email: data.email };
}

export function superAdminFromEnv(): SuperAdminInput {
  const { SUPERADMIN_EMAIL, SUPERADMIN_PASSWORD, SUPERADMIN_FIRST_NAME, SUPERADMIN_LAST_NAME } = process.env;
  if (!SUPERADMIN_EMAIL || !SUPERADMIN_PASSWORD) {
    throw new Error('Définissez SUPERADMIN_EMAIL et SUPERADMIN_PASSWORD dans backend/.env');
  }
  return {
    email: SUPERADMIN_EMAIL,
    password: SUPERADMIN_PASSWORD,
    firstName: SUPERADMIN_FIRST_NAME ?? 'Super',
    lastName: SUPERADMIN_LAST_NAME ?? 'Administrateur',
  };
}
