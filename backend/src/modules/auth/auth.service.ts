import type { Prisma } from '@prisma/client';
import { env } from '../../config/env';
import { prisma } from '../../config/prisma';
import { AppError } from '../../utils/AppError';
import { hashPassword, verifyPassword } from '../../utils/password';
import type { ClientInfo } from '../../utils/request';
import { generateRefreshToken, hashToken, signAccessToken } from '../../utils/tokens';
import { writeAudit } from '../audit/audit.service';
import { accessInclude, allowedBudgets, effectivePermissions } from '../access/access';

/** Délai pendant lequel l'ancien jeton reste accepté après rotation (onglets simultanés). */
const ROTATION_GRACE_MS = 30_000;

/** Hachage factice : la vérification prend le même temps que l'email existe ou non. */
let dummyHash: Promise<string> | null = null;
const getDummyHash = () => (dummyHash ??= hashPassword('Mot-de-passe-factice-0'));

// Rôle, permissions et exceptions propres à l'utilisateur
const userWithRole = accessInclude;
type UserWithRole = Prisma.UserGetPayload<{ include: typeof userWithRole }>;

/** Profil renvoyé au frontend (aucune donnée sensible). */
export function toProfile(user: UserWithRole) {
  return {
    id: user.id,
    email: user.email,
    firstName: user.firstName,
    lastName: user.lastName,
    phone: user.phone,
    role: { code: user.role.code, name: user.role.name },
    permissions: effectivePermissions(user),
    budgets: allowedBudgets(user),
    mustChangePassword: user.mustChangePassword,
    lastLoginAt: user.lastLoginAt,
  };
}

export type UserProfile = ReturnType<typeof toProfile>;

const actorOf = (u: UserWithRole) => ({ id: u.id, email: u.email, firstName: u.firstName, lastName: u.lastName, role: u.role.code });

async function idleTimeoutMinutes(): Promise<number> {
  const setting = await prisma.systemSetting.findUnique({ where: { key: 'security.sessionTimeoutMinutes' } });
  const value = Number(setting?.value);
  return Number.isFinite(value) && value > 0 ? value : env.SESSION_IDLE_MINUTES;
}

function refreshExpiry() {
  return new Date(Date.now() + env.JWT_REFRESH_EXPIRES_DAYS * 24 * 3600 * 1000);
}

// ---------------------------------------------------------------------------
// Connexion
// ---------------------------------------------------------------------------
/**
 * Verrouillage progressif : à partir de LOGIN_MAX_ATTEMPTS échecs, 1 minute, puis 2, 4, 8...
 * plafonné à LOGIN_WINDOW_MINUTES. Un blocage volontaire d'un compte par un tiers reste court,
 * et chaque nouvel échec l'allonge.
 */
function lockMinutes(failures: number) {
  return failures < env.LOGIN_MAX_ATTEMPTS ? 0 : Math.min(env.LOGIN_WINDOW_MINUTES, 2 ** (failures - env.LOGIN_MAX_ATTEMPTS));
}
const lockedError = (until: Date, now: Date) =>
  new AppError(423, `Trop de tentatives échouées : connexion bloquée. Réessayez dans ${Math.max(1, Math.ceil((until.getTime() - now.getTime()) / 60_000))} minute(s).`, 'COMPTE_VERROUILLE');

/**
 * Email inconnu : on reproduit le même verrouillage (échecs récents lus dans le journal d'audit),
 * pour qu'aucune réponse ne permette de savoir si un compte existe.
 */
async function unknownEmailLogin(email: string, password: string, client: ClientInfo, now: Date): Promise<never> {
  const since = new Date(now.getTime() - env.LOGIN_WINDOW_MINUTES * 60_000);
  const recent = await prisma.auditLog.findMany({
    where: { action: 'ECHEC_CONNEXION', createdAt: { gte: since }, userId: null, userEmail: email },
    select: { createdAt: true }, orderBy: { createdAt: 'desc' }, take: 50,
  });
  const lockedUntil = recent.length ? new Date(recent[0].createdAt.getTime() + lockMinutes(recent.length) * 60_000) : null;
  await writeAudit({ attemptedEmail: email, action: 'ECHEC_CONNEXION', category: 'AUTHENTIFICATION', description: 'Tentative de connexion avec un email inconnu', client });
  if (lockedUntil && lockedUntil > now) throw lockedError(lockedUntil, now);
  await verifyPassword(await getDummyHash(), password);
  const minutes = lockMinutes(recent.length + 1);
  if (minutes) throw lockedError(new Date(now.getTime() + minutes * 60_000), now);
  throw new AppError(401, 'Email ou mot de passe incorrect', 'IDENTIFIANTS_INVALIDES');
}

export async function login(email: string, password: string, client: ClientInfo) {
  const user = await prisma.user.findUnique({ where: { email }, include: userWithRole });
  const now = new Date();
  if (!user) return unknownEmailLogin(email, password, client, now);

  if (user.lockedUntil && user.lockedUntil > now) {
    await writeAudit({ actor: actorOf(user), action: 'ECHEC_CONNEXION', category: 'AUTHENTIFICATION', description: 'Tentative de connexion pendant un blocage', client });
    throw lockedError(user.lockedUntil, now);
  }

  if (!(await verifyPassword(user.passwordHash, password))) {
    const attempts = user.failedLoginCount + 1;
    const minutes = lockMinutes(attempts);
    const lockedUntil = minutes ? new Date(now.getTime() + minutes * 60_000) : null;
    await prisma.user.update({ where: { id: user.id }, data: { failedLoginCount: attempts, lockedUntil } });
    await writeAudit({
      actor: actorOf(user), action: 'ECHEC_CONNEXION', category: 'AUTHENTIFICATION', client,
      description: lockedUntil
        ? `Mot de passe incorrect (${attempts} échecs) - connexion bloquée ${minutes} minute(s)`
        : `Mot de passe incorrect (tentative ${attempts}/${env.LOGIN_MAX_ATTEMPTS})`,
    });
    if (lockedUntil) throw lockedError(lockedUntil, now);
    throw new AppError(401, 'Email ou mot de passe incorrect', 'IDENTIFIANTS_INVALIDES');
  }

  if (user.status !== 'ACTIF') {
    await writeAudit({ actor: actorOf(user), action: 'ECHEC_CONNEXION', category: 'AUTHENTIFICATION', description: 'Tentative de connexion sur un compte désactivé', client });
    throw new AppError(403, 'Ce compte est désactivé. Contactez un administrateur.', 'COMPTE_DESACTIVE');
  }

  const refreshToken = generateRefreshToken();
  const session = await prisma.$transaction(async (tx) => {
    await tx.user.update({ where: { id: user.id }, data: { failedLoginCount: 0, lockedUntil: null, lastLoginAt: now } });
    const s = await tx.userSession.create({
      data: {
        userId: user.id, refreshTokenHash: hashToken(refreshToken), expiresAt: refreshExpiry(),
        lastUsedAt: now, ipAddress: client.ipAddress, userAgent: client.userAgent,
      },
    });
    await writeAudit({ actor: actorOf(user), action: 'CONNEXION', category: 'AUTHENTIFICATION', description: 'Connexion réussie', entityType: 'UserSession', entityId: s.id, client }, tx);
    return s;
  });

  return {
    accessToken: signAccessToken({ sub: user.id, sid: session.id }),
    refreshToken,
    user: toProfile({ ...user, lastLoginAt: now }),
  };
}

// ---------------------------------------------------------------------------
// Rafraîchissement avec rotation et détection de réutilisation
// ---------------------------------------------------------------------------
export async function refresh(refreshToken: string | undefined, client: ClientInfo) {
  const expired = new AppError(401, 'Session expirée, veuillez vous reconnecter', 'SESSION_EXPIREE');
  if (!refreshToken) throw expired;

  const hash = hashToken(refreshToken);
  const now = new Date();
  let session = await prisma.userSession.findUnique({ where: { refreshTokenHash: hash }, include: { user: { include: userWithRole } } });

  if (!session) {
    // Ancien jeton présenté : rotation concurrente (grâce) ou vol présumé
    const previous = await prisma.userSession.findUnique({ where: { previousTokenHash: hash }, include: { user: { include: userWithRole } } });
    if (previous && !previous.revokedAt) {
      if (previous.rotatedAt && now.getTime() - previous.rotatedAt.getTime() <= ROTATION_GRACE_MS) {
        throw new AppError(409, 'Session renouvelée par un autre onglet, nouvelle tentative nécessaire', 'SESSION_RENOUVELEE');
      }
      await prisma.$transaction(async (tx) => {
        await tx.userSession.update({ where: { id: previous.id }, data: { revokedAt: now, revokedReason: 'REUTILISATION' } });
        await writeAudit({
          actor: actorOf(previous.user), action: 'DECONNEXION', category: 'AUTHENTIFICATION', client,
          description: 'Réutilisation d’un ancien jeton de session détectée : session révoquée par sécurité',
          entityType: 'UserSession', entityId: previous.id,
        }, tx);
      });
    }
    throw expired;
  }

  if (session.revokedAt || session.expiresAt <= now) throw expired;

  const idle = await idleTimeoutMinutes();
  if (session.lastUsedAt && now.getTime() - session.lastUsedAt.getTime() > idle * 60_000) {
    await prisma.$transaction(async (tx) => {
      await tx.userSession.update({ where: { id: session!.id }, data: { revokedAt: now, revokedReason: 'INACTIVITE' } });
      await writeAudit({
        actor: actorOf(session!.user), action: 'DECONNEXION', category: 'AUTHENTIFICATION', client,
        description: `Déconnexion automatique après ${idle} minutes d'inactivité`, entityType: 'UserSession', entityId: session!.id,
      }, tx);
    });
    throw new AppError(401, `Session fermée après ${idle} minutes d'inactivité`, 'SESSION_INACTIVE');
  }

  if (session.user.status !== 'ACTIF') throw new AppError(401, 'Ce compte est désactivé', 'COMPTE_DESACTIVE');

  const newToken = generateRefreshToken();
  // Mise à jour conditionnelle : si deux requêtes tournent le même jeton, une seule gagne
  const { count } = await prisma.userSession.updateMany({
    where: { id: session.id, refreshTokenHash: hash, revokedAt: null },
    data: { refreshTokenHash: hashToken(newToken), previousTokenHash: hash, rotatedAt: now, lastUsedAt: now },
  });
  if (count === 0) throw new AppError(409, 'Session renouvelée par un autre onglet, nouvelle tentative nécessaire', 'SESSION_RENOUVELEE');

  session = { ...session, lastUsedAt: now };
  return {
    accessToken: signAccessToken({ sub: session.userId, sid: session.id }),
    refreshToken: newToken,
    user: toProfile(session.user),
  };
}

// ---------------------------------------------------------------------------
// Déconnexion, profil, mot de passe
// ---------------------------------------------------------------------------
/**
 * Déconnexion : la session est retrouvée par le jeton d'accès s'il est encore valide, sinon par le
 * cookie de rafraîchissement. Elle fonctionne donc aussi après expiration du jeton d'accès (15 min),
 * et ne révèle rien si la session est déjà fermée (aucune erreur, rien à révoquer).
 */
export async function logout(ref: { sessionId?: string; refreshToken?: string }, client: ClientInfo) {
  const hash = ref.refreshToken ? hashToken(ref.refreshToken) : undefined;
  const or: Prisma.UserSessionWhereInput[] = [];
  if (ref.sessionId) or.push({ id: ref.sessionId });
  if (hash) or.push({ refreshTokenHash: hash }, { previousTokenHash: hash });
  if (!or.length) return;

  const session = await prisma.userSession.findFirst({ where: { OR: or, revokedAt: null }, include: { user: { include: userWithRole } } });
  if (!session) return;
  await prisma.$transaction(async (tx) => {
    const { count } = await tx.userSession.updateMany({ where: { id: session.id, revokedAt: null }, data: { revokedAt: new Date(), revokedReason: 'DECONNEXION' } });
    if (count === 0) return;
    await writeAudit({ actor: actorOf(session.user), action: 'DECONNEXION', category: 'AUTHENTIFICATION', description: 'Déconnexion', entityType: 'UserSession', entityId: session.id, client }, tx);
  });
}

export async function getProfile(userId: string) {
  const user = await prisma.user.findUniqueOrThrow({ where: { id: userId }, include: userWithRole });
  return toProfile(user);
}

export async function changePassword(userId: string, sessionId: string, currentPassword: string, newPassword: string, client: ClientInfo) {
  const user = await prisma.user.findUniqueOrThrow({ where: { id: userId }, include: userWithRole });
  if (!(await verifyPassword(user.passwordHash, currentPassword))) {
    throw new AppError(400, 'Le mot de passe actuel est incorrect', 'MOT_DE_PASSE_INCORRECT');
  }
  const passwordHash = await hashPassword(newPassword);
  const now = new Date();
  await prisma.$transaction(async (tx) => {
    await tx.user.update({ where: { id: userId }, data: { passwordHash, mustChangePassword: false, passwordChangedAt: now } });
    // Les autres sessions ouvertes sont fermées ; la session courante est conservée
    await tx.userSession.updateMany({
      where: { userId, revokedAt: null, id: { not: sessionId } },
      data: { revokedAt: now, revokedReason: 'MOT_DE_PASSE' },
    });
    await writeAudit({ actor: actorOf(user), action: 'CHANGEMENT_MOT_DE_PASSE', category: 'AUTHENTIFICATION', description: 'Changement de mot de passe', entityType: 'User', entityId: userId, client }, tx);
  });
  return getProfile(userId);
}
