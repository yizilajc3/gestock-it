import { readFileSync } from 'node:fs';
import path from 'node:path';
import nodemailer, { type SendMailOptions } from 'nodemailer';
import { env } from '../../config/env';
import { prisma } from '../../config/prisma';
import { decryptSecret } from '../../utils/crypto';
import { stringList } from '../../utils/json';
import { explainSmtpError } from './smtp-errors';

export interface MailMessage {
  to: string[];
  subject: string;
  html: string;
  text: string;
  attachments?: { filename: string; content: Buffer; contentType: string }[];
}

/** Logo de l'organisation, intégré au message (pièce jointe « cid ») : affiché sans image distante */
const LOGO_CID = 'logo-sep@gestock-it';
const LOGO_FILE = path.resolve(process.cwd(), 'src/assets/logo-sep-email.png');
let logoCache: Buffer | null | undefined;
function emailLogo(): Buffer | null {
  if (logoCache === undefined) {
    try {
      logoCache = readFileSync(LOGO_FILE);
    } catch {
      logoCache = null; // logo absent : en-tête texte seul
    }
  }
  return logoCache;
}

export type MailResult = { sent: true; messageId: string } | { sent: false; reason: string };

/** Derniers messages « envoyés » en mode json (tests, démonstration sans serveur SMTP). */
export const outbox: (MailMessage & { at: Date; inlineImages: string[] })[] = [];

/** Destinataires configurés (Configuration email), éventuellement complétés par ceux d'une règle. */
export async function configuredRecipients(extra: string[] = []) {
  const settings = await prisma.emailSetting.findFirst();
  return [...new Set([...stringList(settings?.recipients), ...extra].map((e) => e.trim().toLowerCase()).filter(Boolean))];
}

/**
 * Envoie un email avec la configuration SMTP enregistrée (Administration > Configuration email).
 * Ne lève jamais d'exception : le résultat indique la raison d'un non-envoi, consignée par l'appelant.
 */
export async function sendMail(message: MailMessage): Promise<MailResult> {
  if (!message.to.length) return { sent: false, reason: 'Aucun destinataire configuré' };
  const settings = await prisma.emailSetting.findFirst();
  if (!settings?.enabled) return { sent: false, reason: "L'envoi d'emails est désactivé" };
  if (env.MAIL_TRANSPORT === 'smtp' && !settings.host) return { sent: false, reason: 'Serveur SMTP non configuré' };

  const from = `"${settings.fromName.replace(/"/g, '')}" <${settings.fromEmail ?? settings.username ?? 'no-reply@gestock.local'}>`;
  const transporter =
    env.MAIL_TRANSPORT === 'json'
      ? nodemailer.createTransport({ jsonTransport: true })
      : nodemailer.createTransport({
          host: settings.host!,
          port: settings.port,
          secure: settings.secure,
          auth: settings.username ? { user: settings.username, pass: decryptSecret(settings.passwordEncrypted) ?? '' } : undefined,
          connectionTimeout: 15_000,
          greetingTimeout: 10_000,
          socketTimeout: 30_000,
        });

  try {
    // Copie des pièces jointes : Nodemailer peut les modifier (encodage) pendant l'envoi
    const attachments: NonNullable<SendMailOptions['attachments']> = message.attachments?.map((a) => ({ ...a })) ?? [];
    const logo = emailLogo();
    if (logo && message.html.includes(`cid:${LOGO_CID}`)) {
      attachments.push({ filename: 'logo-sep.png', content: logo, contentType: 'image/png', cid: LOGO_CID, contentDisposition: 'inline' });
    }
    const info = await transporter.sendMail({ from, to: message.to, subject: message.subject, html: message.html, text: message.text, attachments });
    if (env.MAIL_TRANSPORT === 'json') {
      outbox.push({ ...message, at: new Date(), inlineImages: attachments.flatMap((a) => (a.cid ? [a.cid] : [])) });
      if (outbox.length > 50) outbox.shift();
    }
    return { sent: true, messageId: String(info.messageId) };
  } catch (e) {
    return {
      sent: false,
      reason: explainSmtpError(e, { host: settings.host, port: settings.port, secure: settings.secure, username: settings.username, hasPassword: !!settings.passwordEncrypted }),
    };
  }
}

/** Gabarit HTML sobre et lisible dans tous les clients de messagerie. */
export function emailLayout(title: string, body: string, orgName: string) {
  return `<!doctype html><html lang="fr"><body style="margin:0;background:#f1f5f9;font-family:Arial,Helvetica,sans-serif;color:#0f172a">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f1f5f9;padding:24px 0"><tr><td align="center">
<table role="presentation" width="640" cellpadding="0" cellspacing="0" style="max-width:640px;background:#ffffff;border-radius:8px;overflow:hidden">
${emailHeader(orgName)}
<tr><td style="padding:24px"><h1 style="margin:0 0 16px;font-size:18px">${escapeHtml(title)}</h1>${body}</td></tr>
<tr><td style="padding:12px 24px;background:#f8fafc;color:#64748b;font-size:12px">Message automatique de GESTOCK IT - <a href="${env.APP_URL}" style="color:#1e3a8a">ouvrir l'application</a></td></tr>
</table></td></tr></table></body></html>`;
}

/** En-tête : logo sur fond blanc avec le nom de l'application, sinon bandeau texte. */
function emailHeader(orgName: string) {
  if (!emailLogo()) {
    return `<tr><td style="background:#1e3a8a;color:#ffffff;padding:16px 24px;font-size:16px;font-weight:bold">GESTOCK IT · ${escapeHtml(orgName)}</td></tr>`;
  }
  return `<tr><td style="padding:16px 24px;background:#ffffff;border-top:6px solid #1e3a8a;border-bottom:1px solid #e2e8f0">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>
<td valign="middle"><img src="cid:${LOGO_CID}" width="150" height="64" alt="${escapeHtml(orgName)}" style="display:block;border:0;outline:none;text-decoration:none"></td>
<td valign="middle" align="right" style="font-size:14px;font-weight:bold;color:#1e3a8a">GESTOCK IT<div style="font-size:12px;font-weight:normal;color:#64748b">${escapeHtml(orgName)}</div></td>
</tr></table></td></tr>`;
}

export function escapeHtml(s: string) {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}

/** Tableau HTML simple pour les emails. */
export function emailTable(headers: string[], rows: (string | number)[][]) {
  const th = headers.map((h) => `<th align="left" style="padding:6px 8px;border-bottom:2px solid #1e3a8a;font-size:12px">${escapeHtml(h)}</th>`).join('');
  const tr = rows
    .map((r) => `<tr>${r.map((c) => `<td style="padding:6px 8px;border-bottom:1px solid #e2e8f0;font-size:13px">${escapeHtml(String(c))}</td>`).join('')}</tr>`)
    .join('');
  return `<table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="border-collapse:collapse;margin:8px 0 16px"><thead><tr>${th}</tr></thead><tbody>${tr}</tbody></table>`;
}
