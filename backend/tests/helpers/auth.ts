import { randomUUID } from 'node:crypto';
import type { RoleCode } from '@prisma/client';
import request from 'supertest';
import type { Express } from 'express';
import { prisma } from '../../src/config/prisma';
import { hashPassword } from '../../src/utils/password';

export const TEST_PASSWORD = 'MotDePasse2026';

/** Crée un utilisateur de test avec un mot de passe connu. */
export async function createTestUser(role: RoleCode, opts: { mustChangePassword?: boolean; status?: 'ACTIF' | 'INACTIF' } = {}) {
  const r = await prisma.role.findUniqueOrThrow({ where: { code: role } });
  return prisma.user.create({
    data: {
      email: `${role.toLowerCase()}-${randomUUID().slice(0, 8)}@test.local`,
      firstName: 'Test',
      lastName: role,
      passwordHash: await hashPassword(TEST_PASSWORD),
      roleId: r.id,
      mustChangePassword: opts.mustChangePassword ?? false,
      status: opts.status ?? 'ACTIF',
    },
  });
}

/** Connecte un utilisateur ; renvoie un agent (cookies conservés) et le jeton d'accès. */
export async function loginAs(app: Express, email: string, password = TEST_PASSWORD) {
  const agent = request.agent(app);
  const res = await agent.post('/api/auth/login').send({ email, password });
  if (res.status !== 200) throw new Error(`Connexion impossible (${res.status}) : ${JSON.stringify(res.body)}`);
  return { agent, token: res.body.accessToken as string, user: res.body.user, res };
}

export const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });
