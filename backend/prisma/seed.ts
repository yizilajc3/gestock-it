/**
 * Seed GESTOCK IT
 *
 *   npm run seed              → référence + Super Admin + données de démonstration
 *   SEED_DEMO=false npm run seed → référence + Super Admin uniquement (production)
 *
 * Idempotent : peut être relancé sans doublons ; les mouvements de démonstration
 * ne sont créés que si la base n'en contient aucun.
 */
import 'dotenv/config';
import { PrismaClient } from '@prisma/client';
import { seedBase } from './seed/base';
import { ensureSuperAdmin, superAdminFromEnv } from './seed/superAdmin';
import { seedDemo } from './seed/demo';

const prisma = new PrismaClient();

async function main() {
  console.log('🌱 Seed GESTOCK IT');

  const base = await seedBase(prisma);
  console.log(`   ✔ ${base.roles} rôles, ${base.permissions} permissions, règles d'alerte et paramètres`);

  const admin = await ensureSuperAdmin(prisma, superAdminFromEnv());
  console.log(`   ✔ Super Administrateur ${admin.email} ${admin.created ? 'créé' : 'déjà présent'}`);

  if (process.env.SEED_DEMO === 'false' || process.argv.includes('--base-only')) {
    console.log('   ℹ Données de démonstration ignorées (SEED_DEMO=false)');
    return;
  }
  if (process.env.NODE_ENV === 'production') {
    console.log('   ⚠ NODE_ENV=production : données de démonstration ignorées');
    return;
  }

  const demoPassword = process.env.DEMO_PASSWORD;
  if (!demoPassword) throw new Error('Définissez DEMO_PASSWORD dans backend/.env pour les comptes de démonstration');

  const demo = await seedDemo(prisma, { demoPassword });
  console.log(
    demo.skipped
      ? '   ✔ Données de démonstration déjà présentes (mouvements non recréés)'
      : `   ✔ Données de démonstration : organisation, référentiels, articles, ${demo.movements} mouvements`,
  );
}

main()
  .then(() => console.log('✅ Seed terminé'))
  .catch((e) => {
    console.error('❌ Échec du seed :', e instanceof Error ? e.message : e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
