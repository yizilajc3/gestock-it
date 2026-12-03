import { execSync } from 'node:child_process';
import { PrismaClient } from '@prisma/client';
import { TEST_DATABASE_URL } from '../vitest.config';
import { seedBase } from '../prisma/seed/base';

/**
 * Prépare la base de test sans rien détruire :
 *  1. crée la base gestock_it_test si elle n'existe pas ;
 *  2. applique les migrations manquantes (prisma migrate deploy) ;
 *  3. charge/synchronise les données de référence (rôles, permissions...).
 * Les tests utilisent des codes uniques : ils peuvent être rejoués sur la même base.
 */
export default async function setup() {
  const url = new URL(TEST_DATABASE_URL);
  const dbName = url.pathname.slice(1);
  if (!dbName.endsWith('_test')) {
    throw new Error('Par sécurité, le nom de la base de test doit se terminer par "_test"');
  }

  // Connexion via information_schema (accessible à tout compte) pour créer la base de test
  const adminUrl = new URL(TEST_DATABASE_URL);
  adminUrl.pathname = '/information_schema';
  const admin = new PrismaClient({ datasourceUrl: adminUrl.toString() });
  try {
    const safeName = dbName.replace(/[^A-Za-z0-9_]/g, '');
    await admin.$executeRawUnsafe(`CREATE DATABASE IF NOT EXISTS \`${safeName}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);
  } finally {
    await admin.$disconnect();
  }

  execSync('npx prisma migrate deploy', {
    env: { ...process.env, DATABASE_URL: TEST_DATABASE_URL },
    stdio: 'pipe',
  });

  const prisma = new PrismaClient({ datasourceUrl: TEST_DATABASE_URL });
  try {
    await seedBase(prisma);
    // Les tests chiffrent leurs entrées quand ils en ont besoin : la règle « prix obligatoire »
    // est désactivée ici et vérifiée par son propre test (valuation.test.ts)
    await prisma.systemSetting.upsert({ where: { key: 'stock.requireEntryPrice' }, update: { value: false }, create: { key: 'stock.requireEntryPrice', value: false } });
  } finally {
    await prisma.$disconnect();
  }
}
