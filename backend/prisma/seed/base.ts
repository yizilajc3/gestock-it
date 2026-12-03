import type { Prisma, PrismaClient, RoleCode } from '@prisma/client';
import { PERMISSIONS, ROLE_LABELS, ROLE_PERMISSIONS } from '../../src/config/permissions';

/**
 * Données de référence indispensables (production comprise) :
 * rôles, permissions, matrice RBAC, règles d'alerte, paramètres.
 * Idempotent : peut être relancé sans créer de doublons.
 */
export async function seedBase(prisma: PrismaClient) {
  // --- Permissions ---
  for (const p of Object.values(PERMISSIONS)) {
    await prisma.permission.upsert({
      where: { code: p.code },
      update: { module: p.module, description: p.description },
      create: p,
    });
  }
  const permissions = await prisma.permission.findMany();
  const permissionIdByCode = new Map(permissions.map((p) => [p.code, p.id]));

  // --- Rôles + matrice (resynchronisée à chaque exécution) ---
  for (const code of Object.keys(ROLE_PERMISSIONS) as RoleCode[]) {
    const role = await prisma.role.upsert({
      where: { code },
      update: { name: ROLE_LABELS[code].name, description: ROLE_LABELS[code].description },
      create: { code, name: ROLE_LABELS[code].name, description: ROLE_LABELS[code].description, isSystem: true },
    });
    const wanted = ROLE_PERMISSIONS[code].map((c) => permissionIdByCode.get(c)!);
    await prisma.$transaction([
      prisma.rolePermission.deleteMany({ where: { roleId: role.id, permissionId: { notIn: wanted } } }),
      prisma.rolePermission.createMany({
        data: wanted.map((permissionId) => ({ roleId: role.id, permissionId })),
        skipDuplicates: true,
      }),
    ]);
  }

  // --- Règles d'alerte ---
  const rules: Prisma.AlertRuleCreateInput[] = [
    {
      type: 'STOCK_FAIBLE',
      name: 'Stock faible',
      description: 'Le stock disponible atteint le seuil minimum configuré sur l’article.',
      cronSchedule: '*/30 * * * *',
      notifyEmail: true,
    },
    {
      type: 'RUPTURE',
      name: 'Rupture de stock',
      description: 'Le stock disponible atteint zéro.',
      cronSchedule: '*/15 * * * *',
      notifyEmail: true,
    },
    {
      type: 'FORTE_CONSOMMATION',
      name: 'Forte consommation',
      description: 'Consommables dont les sorties des 15 derniers jours augmentent fortement par rapport aux 15 jours précédents.',
      cronSchedule: '0 7 * * *',
      parameters: { periodDays: 15, increasePercent: 50, minQuantity: 10 },
      notifyEmail: true,
    },
    {
      type: 'RAPPORT_PERIODIQUE',
      name: 'Rapport de consommation périodique',
      description: 'Rapport automatique de consommation envoyé tous les 15 jours.',
      cronSchedule: '0 7 1,16 * *',
      parameters: { periodDays: 15, topArticles: 10 },
      notifyEmail: true,
    },
  ];
  for (const rule of rules) {
    await prisma.alertRule.upsert({ where: { type: rule.type }, update: {}, create: rule });
  }

  // --- Paramètres généraux ---
  const settings: { key: string; value: Prisma.InputJsonValue; description: string }[] = [
    { key: 'organization.name', value: 'Mon Organisation', description: "Nom de l'organisation affiché sur les bons et rapports" },
    { key: 'organization.address', value: '', description: 'Adresse imprimée sur les documents' },
    { key: 'organization.phone', value: '', description: 'Téléphone imprimé sur les documents' },
    { key: 'documents.entryPrefix', value: 'BE', description: "Préfixe des bons d'entrée" },
    { key: 'documents.exitPrefix', value: 'BS', description: 'Préfixe des bons de sortie' },
    { key: 'documents.adjustmentPrefix', value: 'RG', description: 'Préfixe des régularisations' },
    { key: 'documents.transferPrefix', value: 'TR', description: 'Préfixe des transferts entre emplacements' },
    { key: 'stock.defaultMinThreshold', value: 5, description: 'Seuil minimum proposé à la création d’un article' },
    { key: 'stock.defaultCriticalThreshold', value: 2, description: 'Seuil critique proposé à la création d’un article' },
    { key: 'security.sessionTimeoutMinutes', value: 30, description: "Déconnexion après inactivité (minutes)" },
    { key: 'app.timezone', value: 'Africa/Kinshasa', description: 'Fuseau horaire des rapports et tâches planifiées' },
  ];
  for (const s of settings) {
    await prisma.systemSetting.upsert({ where: { key: s.key }, update: {}, create: s });
  }

  // --- Configuration email (une seule ligne, désactivée par défaut) ---
  if ((await prisma.emailSetting.count()) === 0) {
    await prisma.emailSetting.create({ data: { enabled: false } });
  }

  return { permissions: permissions.length, roles: Object.keys(ROLE_PERMISSIONS).length };
}
