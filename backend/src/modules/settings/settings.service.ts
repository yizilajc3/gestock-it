import { prisma } from '../../config/prisma';

/** Valeurs par défaut si un paramètre est absent en base. */
export const SETTING_DEFAULTS = {
  'organization.name': 'Mon Organisation',
  'organization.address': '',
  'organization.phone': '',
  'documents.entryPrefix': 'BE',
  'documents.exitPrefix': 'BS',
  'documents.adjustmentPrefix': 'RG',
  'documents.transferPrefix': 'TR',
  /** Codes des budgets dans les numéros de bons : BS-BI-2026-00001, BS-BE-2026-00001 */
  'documents.investmentCode': 'BI',
  'documents.operatingCode': 'BE',
  'stock.defaultMinThreshold': 5,
  'stock.defaultCriticalThreshold': 2,
  /** Prix unitaire obligatoire sur les bons d'entrée (valorisation du stock) */
  'stock.requireEntryPrice': true as boolean,
  'security.sessionTimeoutMinutes': 30,
  'app.timezone': 'Africa/Kinshasa',
  /** Dernier exercice clos (0 : aucun) ; géré à part, par le Super Administrateur */
  'stock.closedThroughYear': 0,
  /** Sauvegarde automatique quotidienne (base + pièces justificatives) ; gérée à part */
  'backup.enabled': true as boolean,
  'backup.time': '02:30' as string,
  'backup.retentionDays': 30 as number,
} as const;

export type SettingKey = keyof typeof SETTING_DEFAULTS;

/** Lit un paramètre système (avec valeur par défaut typée). */
export async function getSetting<K extends SettingKey>(key: K): Promise<(typeof SETTING_DEFAULTS)[K]> {
  const row = await prisma.systemSetting.findUnique({ where: { key } });
  return (row?.value ?? SETTING_DEFAULTS[key]) as (typeof SETTING_DEFAULTS)[K];
}

export async function getSettings<K extends SettingKey>(keys: K[]) {
  const rows = await prisma.systemSetting.findMany({ where: { key: { in: keys } } });
  return Object.fromEntries(keys.map((k) => [k, rows.find((r) => r.key === k)?.value ?? SETTING_DEFAULTS[k]])) as {
    [P in K]: (typeof SETTING_DEFAULTS)[P];
  };
}
