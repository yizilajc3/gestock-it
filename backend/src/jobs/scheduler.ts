import cron, { type ScheduledTask } from 'node-cron';
import type { AlertType } from '@prisma/client';
import { prisma } from '../config/prisma';
import { checkHighConsumption, checkLicenseExpiry, checkStockAlerts } from '../modules/alerts/alerts.service';
import { generatePeriodicReport } from '../modules/alerts/report.service';
import { getSetting } from '../modules/settings/settings.service';
import { runScheduledBackupIfDue } from '../modules/backups/backups.service';

/**
 * Tâches planifiées (node-cron), une par règle d'alerte, selon son expression cron
 * (Administration > Paramètres). Rechargées après chaque modification d'une règle.
 */
const tasks = new Map<AlertType, ScheduledTask>();
const running = new Set<AlertType>();
let backupTask: ScheduledTask | null = null;

export const JOBS: Record<AlertType, () => Promise<unknown>> = {
  STOCK_FAIBLE: () => checkStockAlerts(),
  RUPTURE: () => checkStockAlerts(),
  FORTE_CONSOMMATION: () => checkHighConsumption(),
  RAPPORT_PERIODIQUE: () => generatePeriodicReport(),
  LICENCE_EXPIRATION: () => checkLicenseExpiry(),
};

/** Exécute une tâche (jamais deux fois en parallèle) et horodate la règle. */
export async function runJob(type: AlertType) {
  if (running.has(type)) return { skipped: true };
  running.add(type);
  const started = Date.now();
  try {
    const result = await JOBS[type]();
    await prisma.alertRule.updateMany({ where: { type }, data: { lastRunAt: new Date() } });
    console.log(`[TÂCHES] ${type} terminé en ${Date.now() - started} ms`, JSON.stringify(result ?? {}).slice(0, 200));
    return { skipped: false, result };
  } catch (e) {
    console.error(`[TÂCHES] ${type} en échec`, e);
    throw e;
  } finally {
    running.delete(type);
  }
}

export async function reloadScheduler() {
  tasks.forEach((t) => void t.stop());
  tasks.clear();
  const timezone = String(await getSetting('app.timezone'));
  const rules = await prisma.alertRule.findMany({ where: { enabled: true } });
  for (const rule of rules) {
    if (!cron.validate(rule.cronSchedule)) {
      console.error(`[TÂCHES] Expression cron invalide pour ${rule.type} : ${rule.cronSchedule}`);
      continue;
    }
    tasks.set(rule.type, cron.schedule(rule.cronSchedule, () => void runJob(rule.type).catch(() => undefined), { timezone, name: `gestock-${rule.type}` }));
  }
  // Sauvegarde quotidienne : vérifiée toutes les 10 minutes (rattrapage si le serveur était éteint)
  backupTask?.stop();
  backupTask = cron.schedule('*/10 * * * *', () => void runScheduledBackupIfDue().catch((e) => console.error('[SAUVEGARDE] Échec', e)), { timezone, name: 'gestock-backup' });
  setTimeout(() => void runScheduledBackupIfDue().catch((e) => console.error('[SAUVEGARDE] Échec', e)), 60_000).unref();
  console.log(`[TÂCHES] ${tasks.size} tâche(s) planifiée(s) : ${[...tasks.keys()].join(', ') || 'aucune'}`);
}

export function stopScheduler() {
  tasks.forEach((t) => void t.stop());
  void backupTask?.stop();
  backupTask = null;
  tasks.clear();
}
