import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PrismaClient } from '@prisma/client';
import { parseDatabaseRule } from '../src/middlewares/errorHandler';
import { createContext } from './helpers/fixtures';

const prisma = new PrismaClient();
let ctx: Awaited<ReturnType<typeof createContext>>;

/** Vérifie qu'une promesse échoue avec la règle métier MariaDB attendue. */
async function expectRule(promise: Promise<unknown>, code: string) {
  const err = await promise.then(
    () => null,
    (e: unknown) => e,
  );
  expect(err, `une erreur ${code} était attendue`).not.toBeNull();
  expect(parseDatabaseRule(err)?.code).toBe(code);
}

beforeAll(async () => {
  ctx = await createContext(prisma);
});
afterAll(async () => {
  await prisma.$disconnect();
});

describe('Solde de stock maintenu par la base', () => {
  it("crée le solde à la création de l'article avec le stock initial", async () => {
    const a = await ctx.article(12);
    expect(await ctx.balance(a.id)).toBe(12);
  });

  it('applique entrées et sorties, et calcule lui-même stock avant / après', async () => {
    const a = await ctx.article(10);
    // Les valeurs fournies par le "client" sont volontairement fausses : elles doivent être ignorées
    const entry = await ctx.movement('ENTREE', [{ articleId: a.id, quantity: 5, stockBefore: 999, stockAfter: 999 }]);
    expect(entry.items[0]).toMatchObject({ stockBefore: 10, stockAfter: 15 });

    const exit = await ctx.movement('SORTIE', [{ articleId: a.id, quantity: 4 }]);
    expect(exit.items[0]).toMatchObject({ stockBefore: 15, stockAfter: 11 });
    expect(await ctx.balance(a.id)).toBe(11);

    const b = await prisma.stockBalance.findUniqueOrThrow({ where: { articleId: a.id } });
    expect(b).toMatchObject({ totalEntries: 5, totalExits: 4, totalAdjustments: 0 });
  });

  it('refuse une sortie supérieure au stock disponible, sans effet partiel', async () => {
    const a = await ctx.article(3);
    const b = await ctx.article(10);
    // Bon de 2 lignes : la seconde est impossible → tout le bon est rejeté
    await expectRule(
      prisma.$transaction((tx) =>
        ctx.movement('SORTIE', [{ articleId: b.id, quantity: 2 }, { articleId: a.id, quantity: 4 }], tx),
      ),
      'STOCK_INSUFFISANT',
    );
    expect(await ctx.balance(a.id)).toBe(3);
    expect(await ctx.balance(b.id)).toBe(10);
  });

  it('sérialise les sorties concurrentes : le stock ne devient jamais négatif', async () => {
    const a = await ctx.article(5);

    // Transaction 1 : prend 3 unités puis garde le verrou 600 ms
    const t1 = prisma.$transaction(async (tx) => {
      await ctx.movement('SORTIE', [{ articleId: a.id, quantity: 3 }], tx);
      await tx.$queryRaw`SELECT SLEEP(0.6)`;
    }, { timeout: 10_000 });

    // Transaction 2 : démarre pendant que T1 détient le verrou et demande aussi 3 unités
    await new Promise((r) => setTimeout(r, 150));
    const t2 = prisma.$transaction((tx) => ctx.movement('SORTIE', [{ articleId: a.id, quantity: 3 }], tx), { timeout: 10_000 });

    const [r1, r2] = await Promise.allSettled([t1, t2]);
    expect(r1.status).toBe('fulfilled');
    expect(r2.status).toBe('rejected');
    expect(parseDatabaseRule((r2 as PromiseRejectedResult).reason)?.code).toBe('STOCK_INSUFFISANT');
    expect(await ctx.balance(a.id)).toBe(2);
  });

  it('applique les régularisations dans les deux sens', async () => {
    const a = await ctx.article(10);
    await ctx.movement('REGULARISATION', [{ articleId: a.id, quantity: 2, direction: 'SORTANT' }]);
    const b = await ctx.article(10);
    await ctx.movement('REGULARISATION', [{ articleId: b.id, quantity: 3, direction: 'ENTRANT' }]);
    expect(await ctx.balance(a.id)).toBe(8);
    expect(await ctx.balance(b.id)).toBe(13);
    const bal = await prisma.stockBalance.findUniqueOrThrow({ where: { articleId: a.id } });
    expect(bal.totalAdjustments).toBe(-2);
  });

  it("refuse une ligne de sortie dans le sens entrant", async () => {
    const a = await ctx.article(10);
    await expectRule(ctx.movement('SORTIE', [{ articleId: a.id, quantity: 1, direction: 'ENTRANT' }]), 'SENS_INVALIDE');
  });
});

describe('Immuabilité des mouvements', () => {
  it('interdit la modification et la suppression des lignes', async () => {
    const a = await ctx.article(10);
    const m = await ctx.movement('SORTIE', [{ articleId: a.id, quantity: 1 }]);
    await expectRule(prisma.stockMovementItem.update({ where: { id: m.items[0].id }, data: { quantity: 9 } }), 'MOUVEMENT_IMMUABLE');
    await expectRule(prisma.stockMovementItem.delete({ where: { id: m.items[0].id } }), 'MOUVEMENT_IMMUABLE');
  });

  it('interdit la suppression et la modification du mouvement', async () => {
    const a = await ctx.article(10);
    const m = await ctx.movement('SORTIE', [{ articleId: a.id, quantity: 1 }]);
    await expectRule(prisma.stockMovement.delete({ where: { id: m.id } }), 'MOUVEMENT_IMMUABLE');
    await expectRule(prisma.stockMovement.update({ where: { id: m.id }, data: { reason: 'Autre motif' } }), 'MOUVEMENT_IMMUABLE');
  });

  it("l'annulation restitue le stock, est tracée et n'est possible qu'une fois", async () => {
    const a = await ctx.article(10);
    const m = await ctx.movement('SORTIE', [{ articleId: a.id, quantity: 4 }]);
    expect(await ctx.balance(a.id)).toBe(6);

    const cancel = { status: 'ANNULE' as const, cancelledAt: new Date(), cancelledById: ctx.user.id, cancelReason: 'Erreur de saisie' };
    await prisma.stockMovement.update({ where: { id: m.id }, data: cancel });
    expect(await ctx.balance(a.id)).toBe(10);
    const bal = await prisma.stockBalance.findUniqueOrThrow({ where: { articleId: a.id } });
    expect(bal.totalExits).toBe(0);

    await expectRule(prisma.stockMovement.update({ where: { id: m.id }, data: cancel }), 'MOUVEMENT_ANNULE');
  });

  it('exige une justification pour annuler', async () => {
    const a = await ctx.article(10);
    const m = await ctx.movement('SORTIE', [{ articleId: a.id, quantity: 1 }]);
    await expect(
      prisma.stockMovement.update({ where: { id: m.id }, data: { status: 'ANNULE', cancelledAt: new Date(), cancelledById: ctx.user.id } }),
    ).rejects.toThrow(/stock_movements_annulation_chk/);
  });

  it("refuse d'annuler une entrée déjà consommée", async () => {
    const a = await ctx.article(0);
    const entry = await ctx.movement('ENTREE', [{ articleId: a.id, quantity: 5 }]);
    await ctx.movement('SORTIE', [{ articleId: a.id, quantity: 4 }]);
    await expectRule(
      prisma.stockMovement.update({
        where: { id: entry.id },
        data: { status: 'ANNULE', cancelledAt: new Date(), cancelledById: ctx.user.id, cancelReason: 'Test' },
      }),
      'ANNULATION_IMPOSSIBLE',
    );
    expect(await ctx.balance(a.id)).toBe(1);
  });

  it('les mouvements annulés sont exclus de la vue d’état de stock', async () => {
    const a = await ctx.article(10);
    await ctx.movement('ENTREE', [{ articleId: a.id, quantity: 5 }]);
    const m = await ctx.movement('SORTIE', [{ articleId: a.id, quantity: 3 }]);
    await prisma.stockMovement.update({
      where: { id: m.id },
      data: { status: 'ANNULE', cancelledAt: new Date(), cancelledById: ctx.user.id, cancelReason: 'Test' },
    });
    const [raw] = await prisma.$queryRaw<Record<string, unknown>[]>`
      SELECT total_entries, total_exits, computed_quantity, available_quantity, ecart FROM v_stock_state WHERE article_id = ${a.id}`;
    const row = Object.fromEntries(Object.entries(raw).map(([k, v]) => [k, Number(v)]));
    expect(row).toEqual({ total_entries: 5, total_exits: 0, computed_quantity: 15, available_quantity: 15, ecart: 0 });
  });
});

describe('Règles de données', () => {
  it('fige le stock initial après création', async () => {
    const a = await ctx.article(10);
    await expectRule(prisma.article.update({ where: { id: a.id }, data: { initialStock: 50 } }), 'STOCK_INITIAL_FIGE');
    await prisma.article.update({ where: { id: a.id }, data: { designation: 'Nouveau libellé' } }); // autorisé
  });

  it('refuse un seuil critique supérieur au seuil minimum', async () => {
    await expect(
      prisma.article.create({
        data: { code: 'ART-SEUIL', designation: 'X', categoryId: ctx.category.id, unitOfMeasureId: ctx.uom.id, minThreshold: 2, criticalThreshold: 5 },
      }),
    ).rejects.toThrow(/articles_critical_threshold_chk/);
  });

  it('exige bénéficiaire et motif pour une sortie', async () => {
    await expect(
      prisma.stockMovement.create({ data: { number: 'BS-TEST-NOBEN', type: 'SORTIE', budget: 'EXPLOITATION', movementDate: new Date(), createdById: ctx.user.id } }),
    ).rejects.toThrow(/stock_movements_sortie_chk/);
  });

  it('exige une justification pour une régularisation', async () => {
    await expect(
      prisma.stockMovement.create({ data: { number: 'RG-TEST-NOREASON', type: 'REGULARISATION', budget: 'EXPLOITATION', movementDate: new Date(), createdById: ctx.user.id } }),
    ).rejects.toThrow(/stock_movements_regularisation_chk/);
  });

  it('garantit la cohérence Département > Direction > Unité > Service', async () => {
    const other = await prisma.department.create({ data: { code: `DEP-A-${Date.now()}`, name: `Autre département ${Date.now()}` } });
    await expectRule(
      prisma.beneficiary.create({
        data: {
          matricule: `M-INC-${Date.now()}`, lastName: 'X', firstName: 'Y',
          departmentId: other.id, directionId: ctx.direction.id, unitId: ctx.unit.id, serviceId: ctx.service.id,
        },
      }),
      'HIERARCHIE_INVALIDE',
    );
  });

  it("empêche de déplacer une direction déjà utilisée", async () => {
    const other = await prisma.department.create({ data: { code: `DEP-D-${Date.now()}`, name: `Département destination ${Date.now()}` } });
    await expectRule(
      prisma.direction.update({ where: { id: ctx.direction.id }, data: { departmentId: other.id } }),
      'HIERARCHIE_UTILISEE',
    );
  });

  it('numérote les bons sans doublon, même en parallèle', async () => {
    const numbers = await Promise.all(
      Array.from({ length: 20 }, () => prisma.$queryRaw<{ n: string }[]>`SELECT gestock_next_document_number('TST', UTC_TIMESTAMP(3)) AS n`),
    );
    const values = numbers.map(([r]) => r.n);
    expect(new Set(values).size).toBe(20);
    expect(values.every((v) => /^TST-\d{4}-\d{5}$/.test(v))).toBe(true);
  });
});

describe("Journal d'audit immuable", () => {
  it('interdit modification, suppression et vidage', async () => {
    const log = await prisma.auditLog.create({
      data: { action: 'CREATION', category: 'SYSTEME', description: 'Entrée de test' },
    });
    await expectRule(prisma.auditLog.update({ where: { id: log.id }, data: { description: 'falsifié' } }), 'AUDIT_IMMUABLE');
    await expectRule(prisma.auditLog.delete({ where: { id: log.id } }), 'AUDIT_IMMUABLE');
    await expectRule(prisma.auditLog.deleteMany({}), 'AUDIT_IMMUABLE');
    // MariaDB : pas de trigger sur TRUNCATE ; la table de garde (clé étrangère) le rend impossible
    await expect(prisma.$executeRawUnsafe('TRUNCATE audit_logs')).rejects.toThrow(/truncate/i);
    expect(await prisma.auditLog.findUnique({ where: { id: log.id } })).not.toBeNull();
  });
});
