import { randomBytes } from 'node:crypto';
import { z } from 'zod';
import { env } from '../../config/env';
import { prisma } from '../../config/prisma';
import { AppError } from '../../utils/AppError';
import { hashPassword, passwordSchema } from '../../utils/password';
import type { ClientInfo } from '../../utils/request';
import { hashToken } from '../../utils/tokens';
import { writeAudit } from '../audit/audit.service';
import { emailLayout, escapeHtml, sendMail } from '../mail/mail.service';
import { getSetting } from '../settings/settings.service';

/**
 * Mot de passe oublié : un lien à usage unique, valable 30 minutes, est envoyé à l'adresse
 * du compte. La réponse est toujours la même, que le compte existe ou non (aucune
 * information divulguée). Le nouveau mot de passe ferme toutes les sessions ouvertes.
 */
const VALIDITY_MINUTES = 30;

export const forgotSchema = z.object({ email: z.string().trim().toLowerCase().pipe(z.email('Adresse email invalide')) });
export const resetSchema = z.object({ token: z.string().trim().min(20).max(200), newPassword: passwordSchema });

export async function requestReset(email: string, client: ClientInfo) {
  const user = await prisma.user.findUnique({ where: { email }, include: { role: true } });
  if (!user || user.status !== 'ACTIF') return;
  const token = randomBytes(32).toString('base64url');
  await prisma.$transaction(async (tx) => {
    // Un seul lien valable à la fois
    await tx.passwordResetToken.updateMany({ where: { userId: user.id, usedAt: null }, data: { usedAt: new Date() } });
    await tx.passwordResetToken.create({
      data: { userId: user.id, tokenHash: hashToken(token), expiresAt: new Date(Date.now() + VALIDITY_MINUTES * 60_000), ipAddress: client.ipAddress },
    });
  });
  const org = String(await getSetting('organization.name'));
  const link = `${env.APP_URL}/reinitialiser-mot-de-passe?jeton=${encodeURIComponent(token)}`;
  const result = await sendMail({
    to: [user.email],
    subject: 'GESTOCK IT : réinitialisation de votre mot de passe',
    html: emailLayout('Réinitialisation du mot de passe', `<p>Bonjour ${escapeHtml(user.firstName)},</p>
      <p>Une réinitialisation du mot de passe de votre compte GESTOCK IT a été demandée. Ce lien est valable ${VALIDITY_MINUTES} minutes et ne sert qu'une fois :</p>
      <p><a href="${link}" style="color:#1e3a8a">Choisir un nouveau mot de passe</a></p>
      <p>Si vous n'êtes pas à l'origine de cette demande, ignorez ce message : votre mot de passe actuel reste valable.</p>`, org),
    text: `Réinitialisation du mot de passe GESTOCK IT (lien valable ${VALIDITY_MINUTES} minutes) : ${link}`,
  });
  await writeAudit({
    actor: { id: user.id, email: user.email, firstName: user.firstName, lastName: user.lastName, role: user.role.code }, client, action: 'ENVOI_EMAIL', category: 'AUTHENTIFICATION',
    description: result.sent ? 'Lien de réinitialisation du mot de passe envoyé' : `Lien de réinitialisation non envoyé : ${result.reason}`,
    entityType: 'User', entityId: user.id,
  });
}

export async function resetPassword(token: string, newPassword: string, client: ClientInfo) {
  const row = await prisma.passwordResetToken.findUnique({ where: { tokenHash: hashToken(token) }, include: { user: { include: { role: true } } } });
  if (!row || row.usedAt || row.expiresAt <= new Date() || row.user.status !== 'ACTIF') {
    throw new AppError(400, 'Ce lien de réinitialisation est invalide ou expiré : demandez-en un nouveau', 'LIEN_INVALIDE');
  }
  const passwordHash = await hashPassword(newPassword);
  const now = new Date();
  await prisma.$transaction(async (tx) => {
    await tx.passwordResetToken.update({ where: { id: row.id }, data: { usedAt: now } });
    await tx.user.update({
      where: { id: row.userId },
      data: { passwordHash, mustChangePassword: false, passwordChangedAt: now, failedLoginCount: 0, lockedUntil: null },
    });
    await tx.userSession.updateMany({ where: { userId: row.userId, revokedAt: null }, data: { revokedAt: now, revokedReason: 'MOT_DE_PASSE' } });
    const u = row.user;
    await writeAudit({
      actor: { id: u.id, email: u.email, firstName: u.firstName, lastName: u.lastName, role: u.role.code }, client, action: 'CHANGEMENT_MOT_DE_PASSE', category: 'AUTHENTIFICATION',
      description: 'Mot de passe réinitialisé par lien envoyé par email', entityType: 'User', entityId: u.id,
    }, tx);
  });
}
