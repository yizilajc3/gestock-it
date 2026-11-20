import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import { env } from '../config/env';

/**
 * Chiffrement symétrique AES-256-GCM des secrets stockés en base (mot de passe SMTP).
 * Format : v1:<iv base64>:<tag base64>:<chiffré base64>. Une copie de la base seule
 * ne suffit pas à lire le secret : il faut aussi la clé (variable d'environnement).
 */
const key = createHash('sha256')
  .update(env.SETTINGS_ENCRYPTION_KEY ?? `gestock-settings:${env.JWT_REFRESH_SECRET}`)
  .digest();

export function encryptSecret(plain: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const data = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  return ['v1', iv.toString('base64'), cipher.getAuthTag().toString('base64'), data.toString('base64')].join(':');
}

/** Renvoie null si le secret ne peut pas être déchiffré (clé changée, donnée altérée). */
export function decryptSecret(stored: string | null | undefined): string | null {
  if (!stored) return null;
  const [version, iv, tag, data] = stored.split(':');
  if (version !== 'v1' || !iv || !tag || !data) return null;
  try {
    const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(iv, 'base64'));
    decipher.setAuthTag(Buffer.from(tag, 'base64'));
    return Buffer.concat([decipher.update(Buffer.from(data, 'base64')), decipher.final()]).toString('utf8');
  } catch {
    return null;
  }
}
