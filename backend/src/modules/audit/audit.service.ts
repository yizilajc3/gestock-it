import type { AuditAction, AuditCategory, Prisma, RoleCode } from '@prisma/client';
import { prisma } from '../../config/prisma';
import type { ClientInfo } from '../../utils/request';

export interface AuditActor {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  role: RoleCode;
}

export interface AuditEntry {
  actor?: AuditActor | null;
  /** Email saisi lors d'un échec de connexion (aucun compte associé) */
  attemptedEmail?: string;
  action: AuditAction;
  category: AuditCategory;
  description: string;
  entityType?: string;
  entityId?: string;
  articleId?: string;
  quantityBefore?: number;
  quantityAfter?: number;
  movementRef?: string;
  reason?: string;
  oldData?: Prisma.InputJsonValue;
  newData?: Prisma.InputJsonValue;
  client?: ClientInfo;
}

/** Champs sensibles jamais écrits dans le journal. */
const SENSITIVE_KEYS = new Set(['password', 'passwordHash', 'passwordEncrypted', 'refreshTokenHash', 'previousTokenHash', 'token']);

export function redact<T>(value: T): T {
  if (Array.isArray(value)) return value.map(redact) as T;
  if (value && typeof value === 'object' && !(value instanceof Date)) {
    return Object.fromEntries(
      Object.entries(value).filter(([k]) => !SENSITIVE_KEYS.has(k)).map(([k, v]) => [k, redact(v)]),
    ) as T;
  }
  return value;
}

/**
 * Écrit une ligne dans le journal d'audit (immuable).
 * Accepte un client de transaction pour être atomique avec l'opération tracée.
 */
export async function writeAudit(entry: AuditEntry, db: Prisma.TransactionClient = prisma) {
  const { actor, client } = entry;
  await db.auditLog.create({
    data: {
      userId: actor?.id,
      userName: actor ? `${actor.firstName} ${actor.lastName}` : null,
      userEmail: actor?.email ?? entry.attemptedEmail ?? null,
      userRole: actor?.role,
      action: entry.action,
      category: entry.category,
      description: entry.description,
      entityType: entry.entityType,
      entityId: entry.entityId,
      articleId: entry.articleId,
      quantityBefore: entry.quantityBefore,
      quantityAfter: entry.quantityAfter,
      movementRef: entry.movementRef,
      reason: entry.reason,
      oldData: entry.oldData === undefined ? undefined : redact(entry.oldData),
      newData: entry.newData === undefined ? undefined : redact(entry.newData),
      ipAddress: client?.ipAddress,
      userAgent: client?.userAgent,
    },
  });
}
