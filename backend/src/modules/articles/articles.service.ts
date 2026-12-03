import { Prisma, type Budget, type RecordStatus } from '@prisma/client';
import type { z } from 'zod';
import { prisma } from '../../config/prisma';
import type { AuthUser } from '../../types/express';
import { AppError } from '../../utils/AppError';
import { pageMeta, paginate } from '../../utils/pagination';
import type { ClientInfo } from '../../utils/request';
import { afterMovement } from '../alerts/alerts.service';
import { writeAudit } from '../audit/audit.service';
import { BUDGET_LABELS } from '../../utils/budget';
import type { createArticleSchema, listArticlesQuery, StockState, updateArticleSchema } from './articles.schemas';
import { assertBudget } from '../access/access';

const ref = { select: { id: true, name: true } } as const;

export const articleInclude = {
  category: { select: { id: true, code: true, name: true } },
  brand: ref,
  unitOfMeasure: { select: { id: true, name: true, abbreviation: true } },
  defaultSupplier: { select: { id: true, code: true, name: true } },
  storageLocation: { select: { id: true, code: true, name: true } },
  balance: { select: { quantity: true, totalEntries: true, totalExits: true, totalAdjustments: true, lastMovementAt: true } },
  createdBy: { select: { id: true, firstName: true, lastName: true } },
  updatedBy: { select: { id: true, firstName: true, lastName: true } },
} satisfies Prisma.ArticleInclude;

type ArticleRow = Prisma.ArticleGetPayload<{ include: typeof articleInclude }>;

/** Même règle que la vue v_stock_state. */
export function stockStateOf(quantity: number, min: number, critical: number): StockState {
  if (quantity <= 0) return 'RUPTURE';
  if (quantity <= critical) return 'CRITIQUE';
  if (quantity <= min) return 'FAIBLE';
  return 'NORMAL';
}

function present(a: ArticleRow) {
  const quantity = a.balance?.quantity ?? 0;
  return { ...a, quantity, stockState: stockStateOf(quantity, a.minThreshold, a.criticalThreshold) };
}

const snapshot = (a: ArticleRow) => ({
  code: a.code, reference: a.reference, designation: a.designation, description: a.description,
  category: a.category.name, brand: a.brand?.name ?? null, model: a.model, unitOfMeasure: a.unitOfMeasure.abbreviation,
  nature: a.nature, budget: BUDGET_LABELS[a.budget], initialStock: a.initialStock, minThreshold: a.minThreshold, criticalThreshold: a.criticalThreshold,
  defaultSupplier: a.defaultSupplier?.name ?? null, storageLocation: a.storageLocation?.name ?? null, status: a.status,
});

async function getRow(id: string) {
  const a = await prisma.article.findUnique({ where: { id }, include: articleInclude });
  if (!a) throw AppError.notFound('Article introuvable');
  return a;
}

/** Vérifie que chaque référentiel choisi existe et est actif. */
async function assertReferences(d: {
  categoryId?: string; brandId?: string | null; unitOfMeasureId?: string; defaultSupplierId?: string | null; storageLocationId?: string | null;
}) {
  const checks: [string | null | undefined, (id: string) => Promise<{ name: string; status: RecordStatus } | null>, string][] = [
    [d.categoryId, (id) => prisma.category.findUnique({ where: { id } }), 'La catégorie'],
    [d.brandId, (id) => prisma.brand.findUnique({ where: { id } }), 'La marque'],
    [d.unitOfMeasureId, (id) => prisma.unitOfMeasure.findUnique({ where: { id } }), "L'unité de mesure"],
    [d.defaultSupplierId, (id) => prisma.supplier.findUnique({ where: { id } }), 'Le fournisseur'],
    [d.storageLocationId, (id) => prisma.storageLocation.findUnique({ where: { id } }), "L'emplacement"],
  ];
  for (const [id, find, label] of checks) {
    if (!id) continue;
    const row = await find(id);
    if (!row) throw AppError.badRequest(`${label} choisi(e) est introuvable`);
    if (row.status !== 'ACTIF') throw AppError.badRequest(`${label} « ${row.name} » est désactivé(e)`);
  }
}

/** Code suivant de la forme ART-0001 (après le plus grand code ART-n existant). */
async function nextArticleCode(tx: Prisma.TransactionClient) {
  // Verrou : deux créations simultanées n'obtiennent pas le même code. Le compteur
  // ART (table document_sequences) est verrouillé jusqu'à la fin de la transaction.
  await tx.$executeRaw`
    INSERT INTO document_sequences (\`key\`, last_value, updated_at) VALUES ('ART', 0, UTC_TIMESTAMP(3))
    ON DUPLICATE KEY UPDATE updated_at = UTC_TIMESTAMP(3)`;
  const [{ max }] = await tx.$queryRaw<{ max: unknown }[]>`
    SELECT MAX(CAST(SUBSTRING(code, 5) AS UNSIGNED)) AS max FROM articles WHERE code REGEXP '^ART-[0-9]+$'
    LOCK IN SHARE MODE`; // lecture verrouillante : voit les derniers codes validés (pas l'instantané REPEATABLE READ)
  return `ART-${String(Number(max ?? 0) + 1).padStart(4, '0')}`;
}

// ---------------------------------------------------------------------------

export async function list(q: z.infer<typeof listArticlesQuery>) {
  let idsInState: string[] | undefined;
  if (q.stockState) {
    const rows = await prisma.$queryRaw<{ article_id: string }[]>`
      SELECT article_id FROM v_stock_state WHERE stock_state = ${q.stockState}`;
    idsInState = rows.map((r) => r.article_id);
  }
  const terms = q.search?.split(/\s+/).filter(Boolean) ?? [];
  const where: Prisma.ArticleWhereInput = {
    id: idsInState ? { in: idsInState } : undefined,
    categoryId: q.categoryId,
    brandId: q.brandId,
    defaultSupplierId: q.supplierId,
    storageLocationId: q.storageLocationId,
    nature: q.nature,
    budget: q.budget,
    status: q.status,
    AND: terms.map((t) => ({
      OR: [
        { code: { contains: t } },
        { designation: { contains: t } },
        { reference: { contains: t } },
        { model: { contains: t } },
        { brand: { name: { contains: t } } },
      ],
    })),
  };
  const orderBy: Prisma.ArticleOrderByWithRelationInput[] =
    q.sort === 'quantity' ? [{ balance: { quantity: q.order } }, { designation: 'asc' }] : [{ [q.sort]: q.order }, { id: 'asc' }];

  const [total, rows] = await prisma.$transaction([
    prisma.article.count({ where }),
    prisma.article.findMany({ where, include: articleInclude, orderBy, ...paginate(q.page, q.pageSize) }),
  ]);
  return { data: rows.map(present), meta: pageMeta(q.page, q.pageSize, total) };
}

/** Synthèse par état de stock (badges de filtre). */
export async function stateSummary(budget?: Budget) {
  const rows = await prisma.$queryRaw<{ stock_state: StockState; n: bigint }[]>`
    SELECT stock_state, count(*) AS n FROM v_stock_state
     WHERE status = 'ACTIF' ${budget ? Prisma.sql`AND budget = ${budget}` : Prisma.empty}
     GROUP BY stock_state`;
  const summary: Record<StockState, number> = { RUPTURE: 0, CRITIQUE: 0, FAIBLE: 0, NORMAL: 0 };
  rows.forEach((r) => (summary[r.stock_state] = Number(r.n)));
  return summary;
}

/** Fiche article : informations, stock et 15 derniers mouvements validés ou annulés. */
export async function get(id: string) {
  const a = await getRow(id);
  const movements = await prisma.stockMovementItem.findMany({
    where: { articleId: id },
    orderBy: { movement: { movementDate: 'desc' } },
    take: 15,
    select: {
      id: true, direction: true, quantity: true, stockBefore: true, stockAfter: true, unitPrice: true,
      movement: {
        select: {
          id: true, number: true, type: true, status: true, movementDate: true, reason: true,
          supplier: { select: { name: true } },
          beneficiary: { select: { lastName: true, firstName: true, matricule: true } },
          service: { select: { name: true } },
          department: { select: { name: true } },
          location: true,
        },
      },
    },
  });
  return { ...present(a), recentMovements: movements };
}

/** Recherche rapide d'articles actifs avec leur stock (formulaires d'entrée et de sortie). */
export async function lookup(q: string, limit: number, budget?: Budget) {
  const terms = q.split(/\s+/).filter(Boolean);
  const rows = await prisma.article.findMany({
    where: {
      status: 'ACTIF',
      budget,
      AND: terms.map((t) => ({
        OR: [
          { code: { contains: t } },
          { designation: { contains: t } },
          { reference: { contains: t } },
          { brand: { name: { contains: t } } },
        ],
      })),
    },
    include: articleInclude,
    orderBy: { designation: 'asc' },
    take: limit,
  });
  return rows.map(present);
}

/** Budget par défaut : un durable relève de l'investissement, sauf pour un utilisateur limité à l'exploitation. */
function defaultBudget(actor: AuthUser, nature: string): Budget {
  const natural: Budget = nature === 'DURABLE' ? 'INVESTISSEMENT' : 'EXPLOITATION';
  return actor.budgets.includes(natural) ? natural : actor.budgets[0];
}

export async function create(input: z.infer<typeof createArticleSchema>, actor: AuthUser, client: ClientInfo) {
  await assertReferences(input);
  if (input.budget) assertBudget(actor, input.budget);
  if (input.code && (await prisma.article.findUnique({ where: { code: input.code } }))) {
    throw AppError.conflict(`Le code article « ${input.code} » est déjà utilisé`);
  }
  const category = await prisma.category.findUniqueOrThrow({ where: { id: input.categoryId } });

  const article = await prisma.$transaction(async (tx) => {
    const code = input.code ?? (await nextArticleCode(tx));
    const created = await tx.article.create({
      data: {
        ...input,
        code,
        nature: input.nature ?? category.defaultNature, // consommable / durable proposé par la catégorie
        // Espace de saisie ; à défaut, un équipement durable relève de l'investissement
        budget: input.budget ?? defaultBudget(actor, input.nature ?? category.defaultNature),
        brandId: input.brandId ?? null,
        defaultSupplierId: input.defaultSupplierId ?? null,
        storageLocationId: input.storageLocationId ?? null,
        createdById: actor.id,
        updatedById: actor.id,
      },
      include: articleInclude, // le solde est créé par trigger avec le stock initial
    });
    await writeAudit({
      actor, client, action: 'CREATION', category: 'ARTICLE',
      description: `Création de l'article ${created.code} - ${created.designation} (stock initial : ${created.initialStock})`,
      entityType: 'Article', entityId: created.id, articleId: created.id,
      quantityBefore: 0, quantityAfter: created.initialStock, newData: snapshot(created),
    }, tx);
    return created;
  });
  await afterMovement([article.id]);
  return present(article);
}

export async function update(id: string, input: z.infer<typeof updateArticleSchema>, actor: AuthUser, client: ClientInfo) {
  const before = await getRow(id);
  assertBudget(actor, before.budget);
  if (input.budget) assertBudget(actor, input.budget);
  if (input.initialStock !== undefined && Number(input.initialStock) !== before.initialStock) {
    throw new AppError(409, 'Le stock initial ne peut plus être modifié : utilisez une régularisation justifiée', 'STOCK_INITIAL_FIGE');
  }
  const { initialStock: _ignored, ...data } = input;
  const min = data.minThreshold ?? before.minThreshold;
  const critical = data.criticalThreshold ?? before.criticalThreshold;
  if (critical > min) throw AppError.badRequest('Le seuil critique doit être inférieur ou égal au seuil minimum');
  if (data.code && data.code !== before.code && (await prisma.article.findUnique({ where: { code: data.code } }))) {
    throw AppError.conflict(`Le code article « ${data.code} » est déjà utilisé`);
  }
  // Seules les références modifiées sont contrôlées (une ancienne référence désactivée reste acceptée)
  await assertReferences({
    categoryId: data.categoryId !== before.categoryId ? data.categoryId : undefined,
    brandId: data.brandId !== before.brandId ? data.brandId : undefined,
    unitOfMeasureId: data.unitOfMeasureId !== before.unitOfMeasureId ? data.unitOfMeasureId : undefined,
    defaultSupplierId: data.defaultSupplierId !== before.defaultSupplierId ? data.defaultSupplierId : undefined,
    storageLocationId: data.storageLocationId !== before.storageLocationId ? data.storageLocationId : undefined,
  });

  const after = await prisma.$transaction(async (tx) => {
    const updated = await tx.article.update({ where: { id }, data: { ...data, updatedById: actor.id }, include: articleInclude });
    await writeAudit({
      actor, client, action: 'MODIFICATION', category: 'ARTICLE',
      description: before.budget !== updated.budget
        ? `Modification de l'article ${updated.code} - ${updated.designation} (reclassé du ${BUDGET_LABELS[before.budget].charAt(0).toLowerCase()}${BUDGET_LABELS[before.budget].slice(1)} au ${BUDGET_LABELS[updated.budget].charAt(0).toLowerCase()}${BUDGET_LABELS[updated.budget].slice(1)})`
        : `Modification de l'article ${updated.code} - ${updated.designation}`,
      entityType: 'Article', entityId: id, articleId: id, oldData: snapshot(before), newData: snapshot(updated),
    }, tx);
    return updated;
  });
  // Un changement de seuil peut ouvrir ou résoudre une alerte
  await afterMovement([id]);
  return present(after);
}

export async function setStatus(id: string, status: RecordStatus, reason: string | undefined, actor: AuthUser, client: ClientInfo) {
  const before = await getRow(id);
  assertBudget(actor, before.budget);
  if (before.status === status) return present(before);
  const after = await prisma.$transaction(async (tx) => {
    const updated = await tx.article.update({ where: { id }, data: { status, updatedById: actor.id }, include: articleInclude });
    await writeAudit({
      actor, client, reason, category: 'ARTICLE',
      action: status === 'ACTIF' ? 'ACTIVATION' : 'DESACTIVATION',
      description: `${status === 'ACTIF' ? 'Réactivation' : 'Désactivation'} de l'article ${updated.code} - ${updated.designation}`,
      entityType: 'Article', entityId: id, articleId: id, oldData: { status: before.status }, newData: { status },
    }, tx);
    return updated;
  });
  await afterMovement([id]);
  return present(after);
}

