import { createHash, randomBytes, randomInt } from 'node:crypto';
import jwt, { type SignOptions } from 'jsonwebtoken';
import { env } from '../config/env';

export interface AccessTokenPayload {
  sub: string; // identifiant utilisateur
  sid: string; // identifiant de session
}

const ISSUER = 'gestock-it';
const AUDIENCE = 'gestock-it-web';

export function signAccessToken(payload: AccessTokenPayload): string {
  return jwt.sign(payload, env.JWT_ACCESS_SECRET, {
    algorithm: 'HS256',
    expiresIn: env.JWT_ACCESS_EXPIRES_IN as SignOptions['expiresIn'],
    issuer: ISSUER,
    audience: AUDIENCE,
  });
}

/** Vérifie signature, algorithme, émetteur, audience et expiration. Renvoie null si invalide. */
export function verifyAccessToken(token: string): AccessTokenPayload | null {
  try {
    const decoded = jwt.verify(token, env.JWT_ACCESS_SECRET, {
      algorithms: ['HS256'],
      issuer: ISSUER,
      audience: AUDIENCE,
    });
    if (typeof decoded === 'string' || typeof decoded.sub !== 'string' || typeof decoded.sid !== 'string') return null;
    return { sub: decoded.sub, sid: decoded.sid };
  } catch {
    return null;
  }
}

/** Jeton de rafraîchissement opaque (384 bits d'aléa). */
export function generateRefreshToken(): string {
  return randomBytes(48).toString('base64url');
}

/** Empreinte stockée en base : un vol de la base ne donne pas accès aux sessions. */
export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

/**
 * Mot de passe temporaire conforme à la politique (12 caractères, majuscule,
 * minuscule, chiffre), sans caractères ambigus (0/O, 1/l/I).
 */
export function generateTemporaryPassword(): string {
  const upper = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const lower = 'abcdefghijkmnpqrstuvwxyz';
  const digits = '23456789';
  const all = upper + lower + digits;
  const chars = [upper[randomInt(upper.length)], lower[randomInt(lower.length)], digits[randomInt(digits.length)]];
  while (chars.length < 12) chars.push(all[randomInt(all.length)]);
  // Mélange de Fisher-Yates
  for (let i = chars.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return chars.join('');
}
