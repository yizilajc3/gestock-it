/**
 * Création du premier Super Administrateur.
 *
 *   npm run create:superadmin
 *
 * Lit SUPERADMIN_EMAIL, SUPERADMIN_PASSWORD, SUPERADMIN_FIRST_NAME, SUPERADMIN_LAST_NAME
 * (backend/.env ou variables d'environnement). Le compte devra changer son mot de passe
 * à la première connexion. Un compte existant n'est jamais modifié.
 */
import 'dotenv/config';
import { PrismaClient } from '@prisma/client';
import { ZodError } from 'zod';
import { seedBase } from './seed/base';
import { ensureSuperAdmin, superAdminFromEnv } from './seed/superAdmin';

const prisma = new PrismaClient();

async function main() {
  await seedBase(prisma); // garantit l'existence des rôles et permissions
  const result = await ensureSuperAdmin(prisma, superAdminFromEnv());
  console.log(
    result.created
      ? `✅ Super Administrateur créé : ${result.email} (changement de mot de passe exigé à la première connexion)`
      : `ℹ️  Un compte ${result.email} existe déjà : aucune modification effectuée`,
  );
}

main()
  .catch((e) => {
    if (e instanceof ZodError) {
      console.error('❌ Données invalides :');
      e.issues.forEach((i) => console.error(`   - ${i.path.join('.')} : ${i.message}`));
    } else {
      console.error('❌', e instanceof Error ? e.message : e);
    }
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
