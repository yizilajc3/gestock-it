import type { Request } from 'express';
import type { AuthUser } from '../types/express';
import { AppError } from './AppError';

/** Contexte client (IP, navigateur) enregistré dans l'audit et les sessions. */
export interface ClientInfo {
  ipAddress: string | null;
  userAgent: string | null;
}

export function clientInfo(req: Request): ClientInfo {
  const ip = req.ip ?? req.socket.remoteAddress ?? null;
  return {
    ipAddress: ip ? ip.replace(/^::ffff:/, '').slice(0, 64) : null,
    userAgent: req.get('user-agent')?.slice(0, 500) ?? null,
  };
}

/** Utilisateur authentifié (garanti par le middleware `authenticate`). */
export function currentUser(req: Request): AuthUser {
  if (!req.user) throw AppError.unauthorized();
  return req.user;
}
