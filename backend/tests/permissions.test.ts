import { afterAll, describe, expect, it } from 'vitest';
import { PrismaClient } from '@prisma/client';
import { PERMISSIONS, ROLE_PERMISSIONS } from '../src/config/permissions';

const prisma = new PrismaClient();
afterAll(() => prisma.$disconnect());

/** Une permission est "en lecture" si elle consulte ou exporte, sans rien modifier. */
const isReadOnly = (code: string) => /\.(view|export)$/.test(code);

describe('Matrice RBAC', () => {
  it("l'Administrateur n'a que des permissions de consultation", () => {
    const writes = ROLE_PERMISSIONS.ADMIN.filter((c) => !isReadOnly(c));
    expect(writes).toEqual([]);
  });

  it('le Super Administrateur possède toutes les permissions', () => {
    expect(new Set(ROLE_PERMISSIONS.SUPER_ADMIN)).toEqual(new Set(Object.values(PERMISSIONS).map((p) => p.code)));
  });

  it('le GESMAT gère le stock mais pas la configuration, les rôles ni les utilisateurs', () => {
    const g = ROLE_PERMISSIONS.GESMAT;
    for (const p of ['articles.create', 'articles.update', 'entries.create', 'exits.create', 'adjustments.create', 'suppliers.manage'] as const) {
      expect(g).toContain(p);
    }
    for (const p of ['settings.manage', 'email.manage', 'roles.manage', 'users.manage', 'alerts.configure', 'organization.manage'] as const) {
      expect(g).not.toContain(p);
    }
  });

  it('aucune permission ne permet de modifier le journal d’audit', () => {
    const auditCodes = Object.values(PERMISSIONS).map((p) => p.code).filter((c) => c.startsWith('audit.'));
    expect(auditCodes).toEqual(['audit.view']);
  });

  it('la base contient exactement la matrice déclarée', async () => {
    const roles = await prisma.role.findMany({ include: { permissions: { include: { permission: true } } } });
    for (const role of roles) {
      const inDb = role.permissions.map((rp) => rp.permission.code).sort();
      expect(inDb).toEqual([...ROLE_PERMISSIONS[role.code]].sort());
    }
  });
});
