/**
 * Vide la base GESTOCK IT en gardant les comptes utilisateurs.
 *
 *   npm run db:vider              → affiche ce qui serait effacé (aucune modification)
 *   npm run db:vider -- --oui     → efface réellement (IRRÉVERSIBLE : faites une sauvegarde avant)
 *
 * Gardé : utilisateurs, rôles, permissions, droits particuliers, sessions, paramètres
 *   (organisation, email), règles d'alerte, historique des migrations.
 * Effacé : tout le reste, y compris le journal d'audit, les référentiels (articles, catégories,
 *   marques, unités, fournisseurs, emplacements, départements, unités, services, agents),
 *   les pièces jointes (fichiers compris) et la numérotation des bons (repart à 00001).
 *   Un emplacement par défaut « Magasin principal » est recréé (exigé pour créer des articles).
 *
 * Les triggers d'immuabilité bloquent DELETE : on passe par TRUNCATE, contraintes de clés
 * étrangères suspendues sur une connexion unique. Les triggers et la garde du journal
 * d'audit restent en place : la protection s'applique de nouveau dès la fin du script.
 */
import 'dotenv/config';
import fs from 'node:fs/promises';
import path from 'node:path';
import { PrismaClient } from '@prisma/client';

/** Tables vidées (ordre indifférent : clés étrangères suspendues) */
const PURGE = [
  'stock_transfer_items', 'stock_transfers',
  'attachments', 'stock_movement_items', 'stock_movements',
  'stock_location_balances', 'stock_balances',
  'license_renewals', 'license_assignments', 'software_licenses',
  'equipment_assignments', 'allocation_plans',
  'purchase_order_lines', 'purchase_orders', 'budget_envelopes',
  'alert_logs', 'notifications', 'audit_logs',
  'document_sequences', 'backup_runs',
  'articles', 'categories', 'brands', 'units_of_measure', 'suppliers', 'storage_locations',
  'beneficiaries', 'services', 'units', 'departments',
];
/** Tables conservées */
const KEEP = [
  'users', 'roles', 'permissions', 'role_permissions', 'user_permission_overrides',
  'user_sessions', 'password_reset_tokens', 'system_settings', 'email_settings', 'alert_rules',
  'audit_logs_truncate_guard', '_prisma_migrations',
];

const confirm = process.argv.includes('--oui');
const url = process.env.DATABASE_URL;
if (!url) throw new Error('DATABASE_URL manquant dans backend/.env');
// Une seule connexion : SET FOREIGN_KEY_CHECKS ne vaut que pour la session courante
const prisma = new PrismaClient({ datasourceUrl: `${url}${url.includes('?') ? '&' : '?'}connection_limit=1` });

async function main() {
  const [{ db }] = await prisma.$queryRawUnsafe<{ db: string }[]>('SELECT DATABASE() AS db');
  const tables = (await prisma.$queryRawUnsafe<{ t: string }[]>(
    "SELECT table_name AS t FROM information_schema.tables WHERE table_schema = DATABASE() AND table_type = 'BASE TABLE'",
  )).map((r) => r.t);

  const unknown = tables.filter((t) => !PURGE.includes(t) && !KEEP.includes(t));
  if (unknown.length) console.log(`⚠ Tables non prévues par ce script (laissées telles quelles) : ${unknown.join(', ')}`);

  const count = async (t: string) => Number((await prisma.$queryRawUnsafe<{ n: bigint }[]>(`SELECT COUNT(*) AS n FROM \`${t}\``))[0].n);
  const users = await count('users');
  console.log(`Base « ${db} » : ${users} utilisateur(s) conservé(s).`);
  const toPurge = PURGE.filter((t) => tables.includes(t));
  let total = 0;
  for (const t of toPurge) {
    const n = await count(t);
    total += n;
    if (n) console.log(`  - ${t} : ${n} ligne(s)`);
  }

  if (!confirm) {
    console.log(`\n${total} ligne(s) seraient effacées. Rien n'a été modifié.`);
    console.log('Faites une sauvegarde (scripts\\backup.ps1), puis relancez avec : npm run db:vider -- --oui');
    return;
  }

  // Fichiers des pièces jointes, lus avant de vider la table
  const files = tables.includes('attachments')
    ? (await prisma.$queryRawUnsafe<{ f: string }[]>('SELECT stored_name AS f FROM attachments')).map((r) => r.f)
    : [];

  await prisma.$executeRawUnsafe('SET FOREIGN_KEY_CHECKS = 0');
  try {
    for (const t of toPurge) await prisma.$executeRawUnsafe(`TRUNCATE TABLE \`${t}\``);
  } finally {
    await prisma.$executeRawUnsafe('SET FOREIGN_KEY_CHECKS = 1');
  }
  // L'application exige un emplacement par défaut (stock des articles sans emplacement attitré)
  await prisma.storageLocation.create({
    data: { name: 'Magasin principal', description: 'Emplacement par défaut recréé après la purge de la base', isDefault: true },
  });

  // Même racine que l'API (UPLOAD_DIR relatif au dossier backend) ; noms « AAAA/MM/uuid.ext »
  const dir = path.resolve(process.cwd(), process.env.UPLOAD_DIR ?? 'uploads');
  let removed = 0;
  for (const f of files) {
    const file = path.resolve(dir, f);
    if (!file.startsWith(dir + path.sep)) continue; // jamais en dehors du dossier des pièces jointes
    try {
      await fs.unlink(file);
      removed++;
    } catch {
      /* fichier déjà absent */
    }
  }
  console.log(`\n✅ ${total} ligne(s) effacée(s), ${removed} fichier(s) joint(s) supprimé(s). Utilisateurs conservés : ${await count('users')}.`);
}

main()
  .catch((e) => {
    console.error('❌ Échec :', e instanceof Error ? e.message : e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
