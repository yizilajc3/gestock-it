import { randomUUID } from 'node:crypto';
import type { MovementType, Prisma, PrismaClient, StockDirection } from '@prisma/client';

const uid = () => randomUUID().slice(0, 8).toUpperCase();

/** Jeu de données minimal et isolé (codes uniques) pour un test. */
export async function createContext(prisma: PrismaClient) {
  const s = uid();
  const role = await prisma.role.findUniqueOrThrow({ where: { code: 'GESMAT' } });
  const user = await prisma.user.create({
    data: { email: `gesmat-${s}@test.local`, firstName: 'Test', lastName: 'GESMAT', passwordHash: 'x', roleId: role.id },
  });
  const department = await prisma.department.create({ data: { code: `DEP-${s}`, name: `Département ${s}` } });
  const direction = await prisma.direction.create({ data: { code: `DIR-${s}`, name: `Direction ${s}`, departmentId: department.id } });
  const unit = await prisma.unit.create({ data: { code: `UNI-${s}`, name: `Unité ${s}`, directionId: direction.id } });
  const service = await prisma.service.create({ data: { code: `SRV-${s}`, name: `Service ${s}`, unitId: unit.id } });
  const beneficiary = await prisma.beneficiary.create({
    data: {
      matricule: `M-${s}`, lastName: 'NOM', firstName: 'Prénom',
      departmentId: department.id, directionId: direction.id, unitId: unit.id, serviceId: service.id,
    },
  });
  const category = await prisma.category.create({ data: { code: `CAT-${s}`, name: `Catégorie ${s}` } });
  const uom = await prisma.unitOfMeasure.create({ data: { name: `Unité ${s}`, abbreviation: `u${s}` } });

  async function article(initialStock: number) {
    return prisma.article.create({
      data: {
        code: `ART-${uid()}`, designation: 'Article de test', categoryId: category.id,
        unitOfMeasureId: uom.id, initialStock, minThreshold: 2, criticalThreshold: 1,
      },
    });
  }

  /** Crée un mouvement validé (numéro attribué par la fonction MariaDB). */
  async function movement(
    type: MovementType,
    lines: { articleId: string; quantity: number; direction?: StockDirection; stockBefore?: number; stockAfter?: number }[],
    db: PrismaClient | Prisma.TransactionClient = prisma,
  ) {
    const prefix = type === 'ENTREE' ? 'BE' : type === 'SORTIE' ? 'BS' : 'RG';
    const [{ n }] = await db.$queryRaw<{ n: string }[]>`SELECT gestock_next_document_number(${prefix}, UTC_TIMESTAMP(3)) AS n`;
    const exit = type === 'SORTIE';
    return db.stockMovement.create({
      data: {
        number: n, type, budget: 'EXPLOITATION', movementDate: new Date(), createdById: user.id,
        beneficiaryId: exit ? beneficiary.id : undefined,
        departmentId: exit ? department.id : undefined, directionId: exit ? direction.id : undefined,
        unitId: exit ? unit.id : undefined, serviceId: exit ? service.id : undefined,
        reason: type === 'ENTREE' ? undefined : 'Motif de test',
        items: {
          create: lines.map((l) => ({
            articleId: l.articleId,
            quantity: l.quantity,
            direction: l.direction ?? (exit ? 'SORTANT' : 'ENTRANT'),
            stockBefore: l.stockBefore,
            stockAfter: l.stockAfter,
          })),
        },
      },
      include: { items: true },
    });
  }

  async function balance(articleId: string) {
    return (await prisma.stockBalance.findUniqueOrThrow({ where: { articleId } })).quantity;
  }

  return { user, department, direction, unit, service, beneficiary, category, uom, article, movement, balance };
}
