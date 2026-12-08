import { Router } from 'express';
import cron from 'node-cron';
import { z } from 'zod';
import type { AlertType, Prisma } from '@prisma/client';
import { env } from '../../config/env';
import { prisma } from '../../config/prisma';
import { reloadScheduler, runJob } from '../../jobs/scheduler';
import { requirePermission } from '../../middlewares/authorize';
import { AppError } from '../../utils/AppError';
import { encryptSecret } from '../../utils/crypto';
import { clientInfo, currentUser } from '../../utils/request';
import { writeAudit } from '../audit/audit.service';
import { emailLayout, sendMail } from '../mail/mail.service';
import { getSettings, SETTING_DEFAULTS, type SettingKey } from './settings.service';
import { RECEIVE_PORTS } from '../mail/smtp-errors';

export const settingsRouter = Router();

// ---------------------------------------------------------------------------
// Paramètres généraux
// ---------------------------------------------------------------------------

const prefix = z.string().trim().toUpperCase().regex(/^[A-Z]{2,5}$/, 'Préfixe : 2 à 5 lettres');
const qty = z.coerce.number().int().min(0).max(1_000_000);
const generalSchema = z
  .object({
    'organization.name': z.string().trim().min(1, "Le nom de l'organisation est requis").max(150),
    'organization.address': z.string().trim().max(300),
    'organization.phone': z.string().trim().max(50),
    'documents.entryPrefix': prefix,
    'documents.exitPrefix': prefix,
    'documents.adjustmentPrefix': prefix,
    'documents.transferPrefix': prefix,
    'documents.investmentCode': z.string().trim().toUpperCase().regex(/^[A-Z]{1,4}$/, 'Code du budget : 1 à 4 lettres'),
    'documents.operatingCode': z.string().trim().toUpperCase().regex(/^[A-Z]{1,4}$/, 'Code du budget : 1 à 4 lettres'),
    'stock.defaultMinThreshold': qty,
    'stock.defaultCriticalThreshold': qty,
    'stock.requireEntryPrice': z.boolean(),
    'security.sessionTimeoutMinutes': z.coerce.number().int().min(5, '5 minutes minimum').max(480, '8 heures maximum'),
    'app.timezone': z.string().refine((tz) => {
      try {
        new Intl.DateTimeFormat('fr-FR', { timeZone: tz });
        return true;
      } catch {
        return false;
      }
    }, 'Fuseau horaire inconnu'),
  })
  .partial()
  .refine((d) => d['stock.defaultCriticalThreshold'] === undefined || d['stock.defaultMinThreshold'] === undefined || d['stock.defaultCriticalThreshold'] <= d['stock.defaultMinThreshold'], {
    message: 'Le seuil critique par défaut doit être inférieur ou égal au seuil minimum',
    path: ['stock.defaultCriticalThreshold'],
  })
  .refine((d) => {
    const all = [d['documents.entryPrefix'], d['documents.exitPrefix'], d['documents.adjustmentPrefix'], d['documents.transferPrefix']].filter(Boolean);
    return new Set(all).size === all.length;
  }, {
    message: 'Les préfixes des bons doivent être différents',
    path: ['documents.exitPrefix'],
  })
  .refine((d) => !d['documents.investmentCode'] || d['documents.investmentCode'] !== d['documents.operatingCode'], {
    message: 'Les codes des deux budgets doivent être différents',
    path: ['documents.operatingCode'],
  });

// Paramètres généraux du formulaire (la clôture des exercices a ses propres routes)
type GeneralKey = Exclude<SettingKey, 'stock.closedThroughYear' | `backup.${string}`>;
const KEYS = (Object.keys(SETTING_DEFAULTS) as SettingKey[]).filter((k): k is GeneralKey => k !== 'stock.closedThroughYear' && !k.startsWith('backup.'));

/** Lecture des paramètres : ouverte à tous (nom de l'organisation, seuils proposés...) ; modification réservée. */
settingsRouter.get('/general', async (_req, res) => {
  res.json({ success: true, data: await getSettings(KEYS) });
});

settingsRouter.put('/general', requirePermission('settings.manage'), async (req, res) => {
  const input = generalSchema.parse(req.body);
  const actor = currentUser(req);
  const before = await getSettings(KEYS);
  const changed = (Object.keys(input) as GeneralKey[]).filter((k) => JSON.stringify(input[k]) !== JSON.stringify(before[k]));
  if (changed.length) {
    await prisma.$transaction(async (tx) => {
      for (const key of changed) {
        await tx.systemSetting.upsert({
          where: { key },
          update: { value: input[key] as Prisma.InputJsonValue, updatedById: actor.id },
          create: { key, value: input[key] as Prisma.InputJsonValue, updatedById: actor.id },
        });
      }
      await writeAudit({
        actor, client: clientInfo(req), action: 'MODIFICATION_PARAMETRES', category: 'PARAMETRE',
        description: `Modification des paramètres généraux : ${changed.join(', ')}`,
        oldData: Object.fromEntries(changed.map((k) => [k, before[k]])), newData: Object.fromEntries(changed.map((k) => [k, input[k]!])),
      }, tx);
    });
    if (changed.includes('app.timezone') && env.JOBS_ENABLED && env.NODE_ENV !== 'test') await reloadScheduler();
  }
  res.json({ success: true, data: await getSettings(KEYS), changed });
});

// ---------------------------------------------------------------------------
// Configuration email (SMTP)
// ---------------------------------------------------------------------------

const emailList = z.array(z.email('Adresse email invalide').trim().toLowerCase()).max(50, '50 destinataires maximum');
const emailSchema = z.object({
  enabled: z.boolean(),
  host: z.string().trim().max(255).optional().nullable().transform((v) => v || null),
  port: z.coerce.number().int().min(1).max(65535),
  secure: z.boolean(),
  username: z.string().trim().max(255).optional().nullable().transform((v) => v || null),
  /** Nouveau mot de passe ; absent = inchangé */
  password: z.string().max(500).optional(),
  clearPassword: z.boolean().optional(),
  fromName: z.string().trim().min(1).max(150),
  fromEmail: z.union([z.literal(''), z.email('Adresse d’expédition invalide')]).optional().nullable().transform((v) => v || null),
  recipients: emailList,
}).refine((d) => !d.enabled || !!d.host, { message: 'Indiquez le serveur SMTP pour activer l’envoi', path: ['host'] })
  // Erreur fréquente : port de réception (IMAP/POP) saisi à la place du port d'envoi SMTP
  .refine((d) => !RECEIVE_PORTS[d.port], { message: 'Port de réception (IMAP/POP), pas d’envoi : utilisez 465 (SSL/TLS) ou 587 (STARTTLS)', path: ['port'] })
  .refine((d) => !(d.port === 465 && !d.secure), { message: 'Le port 465 exige la case « SSL/TLS » cochée', path: ['secure'] })
  .refine((d) => !(d.port === 587 && d.secure), { message: 'Le port 587 fonctionne avec la case « SSL/TLS » décochée (STARTTLS automatique)', path: ['secure'] });

/** Configuration sans le mot de passe (jamais renvoyé, même chiffré). */
async function publicEmailSettings() {
  const s = await prisma.emailSetting.findFirst() ?? (await prisma.emailSetting.create({ data: {} }));
  const { passwordEncrypted, ...rest } = s;
  return { ...rest, hasPassword: !!passwordEncrypted, transport: env.MAIL_TRANSPORT };
}

settingsRouter.get('/email', requirePermission('email.manage'), async (_req, res) => {
  res.json({ success: true, data: await publicEmailSettings() });
});

settingsRouter.put('/email', requirePermission('email.manage'), async (req, res) => {
  const input = emailSchema.parse(req.body);
  const actor = currentUser(req);
  const before = await publicEmailSettings();
  const { password, clearPassword, ...data } = input;
  await prisma.$transaction(async (tx) => {
    await tx.emailSetting.update({
      where: { id: before.id },
      data: {
        ...data,
        updatedById: actor.id,
        ...(password ? { passwordEncrypted: encryptSecret(password) } : clearPassword ? { passwordEncrypted: null } : {}),
      },
    });
    const { id: _id, updatedAt: _u, updatedById: _b, transport: _t, ...old } = before;
    await writeAudit({
      actor, client: clientInfo(req), action: 'MODIFICATION_PARAMETRES', category: 'PARAMETRE',
      description: `Modification de la configuration email${password ? ' (mot de passe SMTP changé)' : clearPassword ? ' (mot de passe SMTP supprimé)' : ''}`,
      oldData: old, newData: { ...data, hasPassword: password ? true : clearPassword ? false : before.hasPassword },
    }, tx);
  });
  res.json({ success: true, data: await publicEmailSettings() });
});

settingsRouter.post('/email/test', requirePermission('email.manage'), async (req, res) => {
  const { to } = z.object({ to: z.email('Adresse email invalide') }).parse(req.body);
  const result = await sendMail({
    to: [to],
    subject: '[GESTOCK IT] Email de test',
    html: emailLayout(
      'Email de test',
      '<p>Ceci est un email de test envoyé depuis GESTOCK IT. La configuration SMTP fonctionne.</p>',
      String((await getSettings(['organization.name']))['organization.name']),
    ),
    text: 'Ceci est un email de test envoyé depuis GESTOCK IT. La configuration SMTP fonctionne.',
  });
  await writeAudit({
    actor: currentUser(req), client: clientInfo(req), action: 'ENVOI_EMAIL', category: 'PARAMETRE',
    description: result.sent ? `Email de test envoyé à ${to}` : `Échec de l'email de test à ${to} : ${result.reason}`,
  });
  if (!result.sent) throw new AppError(502, `L'email n'a pas pu être envoyé : ${result.reason}`, 'EMAIL_ECHEC');
  res.json({ success: true, message: `Email de test envoyé à ${to}` });
});

// ---------------------------------------------------------------------------
// Règles d'alerte
// ---------------------------------------------------------------------------

const ruleType = z.object({ type: z.enum(['STOCK_FAIBLE', 'RUPTURE', 'FORTE_CONSOMMATION', 'RAPPORT_PERIODIQUE', 'LICENCE_EXPIRATION']) });
const parameterSchemas: Record<AlertType, z.ZodType> = {
  STOCK_FAIBLE: z.object({}).strict(),
  RUPTURE: z.object({}).strict(),
  FORTE_CONSOMMATION: z.object({
    periodDays: z.coerce.number().int().min(3).max(90),
    increasePercent: z.coerce.number().int().min(1).max(1000),
    minQuantity: z.coerce.number().int().min(1).max(100000),
  }),
  RAPPORT_PERIODIQUE: z.object({
    periodDays: z.coerce.number().int().min(1).max(90),
    topArticles: z.coerce.number().int().min(3).max(50).default(10),
  }),
  LICENCE_EXPIRATION: z.object({
    daysBefore: z.coerce.number({ message: 'Nombre de jours invalide' }).int().min(1, '1 jour minimum').max(365, '365 jours maximum'),
  }),
};
const ruleSchema = z.object({
  enabled: z.boolean().optional(),
  notifyInApp: z.boolean().optional(),
  notifyEmail: z.boolean().optional(),
  cronSchedule: z.string().trim().max(50).refine((c) => cron.validate(c), 'Expression de planification (cron) invalide').optional(),
  parameters: z.record(z.string(), z.unknown()).optional(),
  emailRecipients: emailList.optional(),
});

settingsRouter.get('/alert-rules', requirePermission('alerts.view'), async (_req, res) => {
  res.json({ success: true, data: await prisma.alertRule.findMany({ orderBy: { type: 'asc' } }) });
});

settingsRouter.patch('/alert-rules/:type', requirePermission('alerts.configure'), async (req, res) => {
  const { type } = ruleType.parse(req.params);
  const input = ruleSchema.parse(req.body);
  const parameters = input.parameters ? (parameterSchemas[type].parse(input.parameters) as Prisma.InputJsonValue) : undefined;
  const before = await prisma.alertRule.findUnique({ where: { type } });
  if (!before) throw AppError.notFound("Règle d'alerte introuvable");
  const actor = currentUser(req);
  const after = await prisma.$transaction(async (tx) => {
    const updated = await tx.alertRule.update({ where: { type }, data: { ...input, parameters } });
    await writeAudit({
      actor, client: clientInfo(req), action: 'MODIFICATION_PARAMETRES', category: 'ALERTE',
      description: `Modification de la règle d'alerte « ${updated.name} »`,
      oldData: { enabled: before.enabled, notifyInApp: before.notifyInApp, notifyEmail: before.notifyEmail, cronSchedule: before.cronSchedule, parameters: before.parameters as Prisma.InputJsonValue, emailRecipients: before.emailRecipients },
      newData: { enabled: updated.enabled, notifyInApp: updated.notifyInApp, notifyEmail: updated.notifyEmail, cronSchedule: updated.cronSchedule, parameters: updated.parameters as Prisma.InputJsonValue, emailRecipients: updated.emailRecipients },
    }, tx);
    return updated;
  });
  if (env.JOBS_ENABLED && env.NODE_ENV !== 'test') await reloadScheduler();
  res.json({ success: true, data: after });
});

/** Exécution immédiate d'une règle (contrôle, ou génération du rapport). */
settingsRouter.post('/alert-rules/:type/run', requirePermission('alerts.configure'), async (req, res) => {
  const { type } = ruleType.parse(req.params);
  const outcome = await runJob(type);
  await writeAudit({
    actor: currentUser(req), client: clientInfo(req), action: 'MODIFICATION_PARAMETRES', category: 'ALERTE',
    description: `Exécution manuelle de la règle ${type}`, newData: JSON.parse(JSON.stringify(outcome)) as Prisma.InputJsonValue,
  });
  res.json({ success: true, data: outcome });
});

// ---------------------------------------------------------------------------
// Clôture des exercices : un exercice clos est figé (bons, annulations, plan)
// ---------------------------------------------------------------------------
settingsRouter.get('/exercise', async (_req, res) => {
  const tz = String(await getSettings(['app.timezone']).then((x) => x['app.timezone']));
  const currentYear = Number(new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric' }).format(new Date()));
  res.json({ success: true, data: { closedThroughYear: Number((await getSettings(['stock.closedThroughYear']))['stock.closedThroughYear']) || 0, currentYear } });
});

settingsRouter.put('/exercise', requirePermission('settings.manage'), async (req, res) => {
  const tz = String((await getSettings(['app.timezone']))['app.timezone']);
  const currentYear = Number(new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric' }).format(new Date()));
  const { closedThroughYear, reason } = z.object({
    closedThroughYear: z.coerce.number().int().min(0).max(currentYear - 1, `L'exercice en cours (${currentYear}) ne peut pas être clos avant le 31 décembre`),
    reason: z.string().trim().min(5, 'Indiquez le motif (5 caractères au moins)').max(500),
  }).parse(req.body);
  const before = Number((await getSettings(['stock.closedThroughYear']))['stock.closedThroughYear']) || 0;
  if (closedThroughYear !== before) {
    const actor = currentUser(req);
    await prisma.$transaction(async (tx) => {
      await tx.systemSetting.upsert({
        where: { key: 'stock.closedThroughYear' },
        update: { value: closedThroughYear, updatedById: actor.id },
        create: { key: 'stock.closedThroughYear', value: closedThroughYear, updatedById: actor.id },
      });
      await writeAudit({
        actor, client: clientInfo(req), action: 'MODIFICATION_PARAMETRES', category: 'PARAMETRE', reason,
        description: closedThroughYear > before
          ? `Clôture des exercices jusqu'à ${closedThroughYear}`
          : closedThroughYear === 0 ? 'Réouverture de tous les exercices' : `Réouverture des exercices après ${closedThroughYear}`,
        oldData: { closedThroughYear: before }, newData: { closedThroughYear },
      }, tx);
    });
  }
  res.json({ success: true, data: { closedThroughYear, currentYear } });
});
