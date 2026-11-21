/**
 * Traduit les erreurs SMTP (Nodemailer) en messages compréhensibles par un administrateur,
 * avec la correction à apporter. Le détail technique est conservé entre parenthèses.
 */

/** Ports de RÉCEPTION des emails : souvent saisis par erreur à la place d'un port d'envoi SMTP. */
export const RECEIVE_PORTS: Record<number, string> = { 993: 'IMAP SSL', 143: 'IMAP', 995: 'POP3 SSL', 110: 'POP3' };

const SEND_PORTS_HINT = 'Utilisez le port 465 (case « SSL/TLS » cochée) ou 587 (case décochée, STARTTLS).';

export function receivePortMessage(port: number) {
  return `Le port ${port} sert à la réception des emails (${RECEIVE_PORTS[port]}), pas à l'envoi. ${SEND_PORTS_HINT}`;
}

interface SmtpTarget { host: string | null; port: number; secure: boolean; username: string | null; hasPassword: boolean }

export function explainSmtpError(e: unknown, t: SmtpTarget): string {
  const err = (e ?? {}) as { message?: string; code?: string; responseCode?: number };
  const raw = String(err.message ?? 'Erreur SMTP inconnue').replace(/\s+/g, ' ').trim();
  const detail = ` (détail : ${raw.slice(0, 160)})`;
  const server = `${t.host}:${t.port}`;

  // Un serveur IMAP / POP a répondu à la place d'un serveur SMTP
  if (/IMAP|POP3|\+OK|Dovecot ready/i.test(raw) || (err.code === 'EPROTOCOL' && RECEIVE_PORTS[t.port])) {
    return `Le serveur ${server} est un serveur de réception (IMAP/POP), pas un serveur d'envoi SMTP. ${SEND_PORTS_HINT}`;
  }
  if (err.code === 'EAUTH' || err.responseCode === 535 || err.responseCode === 534) {
    const missing = t.username && !t.hasPassword ? ' Aucun mot de passe n\'est enregistré : saisissez-le puis enregistrez.' : '';
    return `Authentification refusée par ${server} : vérifiez l'identifiant (généralement l'adresse email complète) et le mot de passe.${missing}${detail}`;
  }
  if (/wrong version number|ssl3_get_record|unknown protocol|EPROTO/i.test(raw)) {
    return `Réglage SSL incorrect pour le port ${t.port} : cochez « SSL/TLS » pour le port 465, décochez-la pour le port 587.${detail}`;
  }
  if (err.code === 'EDNS' || /ENOTFOUND|EAI_AGAIN/.test(raw)) {
    return `Serveur SMTP « ${t.host} » introuvable : vérifiez son nom (ex. smtp.mon-domaine.cd ou mail.mon-domaine.cd).${detail}`;
  }
  if (/ECONNREFUSED/.test(raw)) {
    return `Connexion refusée par ${server} : aucun service SMTP sur ce port. ${SEND_PORTS_HINT}${detail}`;
  }
  if (err.code === 'ETIMEDOUT' || /timeout|ETIMEDOUT/i.test(raw)) {
    return `Pas de réponse de ${server} : port bloqué (pare-feu, fournisseur d'accès) ou mauvais port. ${SEND_PORTS_HINT}${detail}`;
  }
  if (/certificate|self[- ]signed|CERT_/i.test(raw)) {
    return `Certificat TLS du serveur ${t.host} refusé (expiré, autosigné ou nom différent).${detail}`;
  }
  if (err.responseCode === 550 || err.responseCode === 553 || /sender|relay/i.test(raw)) {
    return `Le serveur refuse l'expéditeur ou le destinataire : l'adresse d'expédition doit souvent être celle du compte SMTP.${detail}`;
  }
  return raw.slice(0, 500);
}
