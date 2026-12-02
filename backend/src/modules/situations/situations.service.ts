import type { Prisma } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../../config/prisma';
import { exitDestination, RETURN_LABEL } from '../movements/targets';
import { AppError } from '../../utils/AppError';
import { budgetParam } from '../../utils/budget';
import { localDateParam, localDayRange } from '../../utils/localDays';
import { optionalUuid } from '../../utils/schemas';
import { localDate } from '../analytics/period';
import { getSetting } from '../settings/settings.service';

/**
 * Situations d'état d'un espace (budget) sur une période, calculées depuis les bons VALIDÉS
 * (les bons annulés n'ont plus d'effet). Un article est compté dans le budget auquel il appartient.
 *   - situation des entrées : par article, par fournisseur, détail des réceptions ;
 *   - situation des sorties : par article, direction, service, bénéficiaire, détail ;
 *   - fiche de stock d'un article : chronologie avec solde progressif.
 * La situation du stock (ouverture, entrées, sorties, régularisations, clôture) est l'état du stock.
 */

/** Plafond de lignes de détail renvoyées (au-delà, les synthèses restent exactes). */
export const MAX_DETAIL = 20_000;

const baseQuery = {
  budget: budgetParam,
  from: localDateParam('début'),
  to: localDateParam('fin'),
  articleId: optionalUuid,
  categoryId: optionalUuid,
};

export const entriesSituationQuery = z.object({ ...baseQuery, supplierId: optionalUuid });
export const exitsSituationQuery = z.object({
  ...baseQuery,
  departmentId: optionalUuid,
  directionId: optionalUuid,
  serviceId: optionalUuid,
  beneficiaryId: optionalUuid,
});
export const articleCardQuery = z.object({ from: localDateParam('début'), to: localDateParam('fin') });

export type EntriesSituationQuery = z.infer<typeof entriesSituationQuery>;
export type ExitsSituationQuery = z.infer<typeof exitsSituationQuery>;

const round2 = (n: number) => Math.round(n * 100) / 100;
const fullName = (b: { lastName: string; middleName: string | null; firstName: string }) =>
  [b.lastName, b.middleName, b.firstName].filter(Boolean).join(' ');

/** Lignes de bons validés d'un type, filtrées par budget de l'article, période et critères. */
async function itemsWhere(
  type: 'ENTREE' | 'SORTIE',
  q: z.infer<z.ZodObject<typeof baseQuery>>,
  movement: Prisma.StockMovementWhereInput = {},
): Promise<Prisma.StockMovementItemWhereInput> {
  return {
    articleId: q.articleId,
    article: { budget: q.budget, categoryId: q.categoryId },
    movement: { ...movement, type, status: 'VALIDE', movementDate: await localDayRange(q.from, q.to) },
  };
}

const articleSelect = {
  id: true, code: true, designation: true,
  category: { select: { name: true } },
  unitOfMeasure: { select: { abbreviation: true } },
} as const;

/** Regroupement générique : clé -> agrégat */
function group<T, A>(rows: T[], key: (r: T) => string, init: (r: T) => A, add: (a: A, r: T) => void) {
  const map = new Map<string, A>();
  for (const r of rows) {
    const k = key(r);
    let acc = map.get(k);
    if (!acc) map.set(k, (acc = init(r)));
    add(acc, r);
  }
  return [...map.values()];
}

// ---------------------------------------------------------------------------
// Situation des entrées
// ---------------------------------------------------------------------------
export async function entriesSituation(q: EntriesSituationQuery) {
  const items = await prisma.stockMovementItem.findMany({
    where: await itemsWhere('ENTREE', q, { supplierId: q.supplierId }),
    select: {
      quantity: true, unitPrice: true,
      article: { select: articleSelect },
      movement: {
        select: {
          id: true, number: true, movementDate: true, invoiceNumber: true,
          supplier: { select: { id: true, code: true, name: true } },
        },
      },
    },
    orderBy: [{ movement: { movementDate: 'asc' } }, { movement: { number: 'asc' } }, { article: { designation: 'asc' } }],
  });

  const lines = items.map((i) => {
    const price = i.unitPrice === null ? null : Number(i.unitPrice);
    return {
      movementId: i.movement.id, number: i.movement.number, date: i.movement.movementDate,
      supplierId: i.movement.supplier?.id ?? '', supplier: i.movement.supplier?.name ?? RETURN_LABEL, invoice: i.movement.invoiceNumber ?? '',
      articleId: i.article.id, code: i.article.code, designation: i.article.designation,
      category: i.article.category.name, unit: i.article.unitOfMeasure.abbreviation,
      quantity: i.quantity, unitPrice: price, amount: price === null ? null : round2(price * i.quantity),
    };
  });
  type Line = (typeof lines)[number];
  const addAmount = (a: { amount: number | null; unpriced: number }, l: Line) => {
    if (l.amount === null) a.unpriced += 1;
    else a.amount = round2((a.amount ?? 0) + l.amount);
  };

  const byArticle = group(
    lines, (l) => l.articleId,
    (l) => ({ articleId: l.articleId, code: l.code, designation: l.designation, category: l.category, unit: l.unit, quantity: 0, vouchers: new Set<string>(), amount: null as number | null, unpriced: 0 }),
    (a, l) => { a.quantity += l.quantity; a.vouchers.add(l.movementId); addAmount(a, l); },
  )
    .map(({ vouchers, ...a }) => ({ ...a, vouchers: vouchers.size, averagePrice: a.amount !== null && a.unpriced === 0 && a.quantity ? round2(a.amount / a.quantity) : null }))
    .sort((x, y) => x.designation.localeCompare(y.designation, 'fr'));

  const bySupplier = group(
    lines, (l) => l.supplierId,
    (l) => ({ supplierId: l.supplierId, supplier: l.supplier, quantity: 0, vouchers: new Set<string>(), articles: new Set<string>(), amount: null as number | null, unpriced: 0 }),
    (a, l) => { a.quantity += l.quantity; a.vouchers.add(l.movementId); a.articles.add(l.articleId); addAmount(a, l); },
  )
    .map(({ vouchers, articles, ...a }) => ({ ...a, vouchers: vouchers.size, articles: articles.size }))
    .sort((x, y) => (y.amount ?? 0) - (x.amount ?? 0) || y.quantity - x.quantity || x.supplier.localeCompare(y.supplier, 'fr'));

  const priced = lines.filter((l) => l.amount !== null);
  return {
    period: q.from || q.to ? { from: q.from ?? null, to: q.to ?? null } : null,
    budget: q.budget ?? null,
    totals: {
      vouchers: new Set(lines.map((l) => l.movementId)).size,
      lines: lines.length,
      articles: byArticle.length,
      suppliers: bySupplier.length,
      quantity: lines.reduce((s, l) => s + l.quantity, 0),
      amount: priced.length ? round2(priced.reduce((s, l) => s + l.amount!, 0)) : null,
      unpricedLines: lines.length - priced.length,
    },
    byArticle,
    bySupplier,
    lines: lines.slice(0, MAX_DETAIL),
    truncated: lines.length > MAX_DETAIL,
  };
}

// ---------------------------------------------------------------------------
// Situation des sorties
// ---------------------------------------------------------------------------
export async function exitsSituation(q: ExitsSituationQuery) {
  const ref = { select: { id: true, name: true } } as const;
  const items = await prisma.stockMovementItem.findMany({
    where: await itemsWhere('SORTIE', q, {
      departmentId: q.departmentId, directionId: q.directionId, serviceId: q.serviceId, beneficiaryId: q.beneficiaryId,
    }),
    select: {
      quantity: true,
      article: { select: articleSelect },
      movement: {
        select: {
          id: true, number: true, movementDate: true, reason: true, location: true,
          beneficiary: { select: { id: true, matricule: true, lastName: true, middleName: true, firstName: true } },
          department: ref, direction: ref, service: ref,
        },
      },
    },
    orderBy: [{ movement: { movementDate: 'asc' } }, { movement: { number: 'asc' } }, { article: { designation: 'asc' } }],
  });

  const lines = items.map((i) => {
    const m = i.movement;
    return {
      movementId: m.id, number: m.number, date: m.movementDate, reason: m.reason ?? '',
      // Sortie vers une direction, un service ou un lieu : pas d'agent, destinataire en clair
      beneficiaryId: m.beneficiary?.id ?? '', matricule: m.beneficiary?.matricule ?? '', beneficiary: m.beneficiary ? fullName(m.beneficiary) : exitDestination(m),
      departmentId: m.department?.id ?? '', department: m.department?.name ?? '',
      directionId: m.direction?.id ?? '', direction: m.direction?.name ?? '',
      serviceId: m.service?.id ?? '', service: m.service?.name ?? '',
      articleId: i.article.id, code: i.article.code, designation: i.article.designation,
      category: i.article.category.name, unit: i.article.unitOfMeasure.abbreviation, quantity: i.quantity,
    };
  });
  type Line = (typeof lines)[number];

  const byOrg = (id: (l: Line) => string, name: (l: Line) => string) =>
    group(
      lines, id,
      (l) => ({ id: id(l), name: name(l), quantity: 0, vouchers: new Set<string>(), articles: new Set<string>(), beneficiaries: new Set<string>() }),
      (a, l) => { a.quantity += l.quantity; a.vouchers.add(l.movementId); a.articles.add(l.articleId); if (l.beneficiaryId) a.beneficiaries.add(l.beneficiaryId); },
    )
      .map(({ vouchers, articles, beneficiaries, ...a }) => ({ ...a, vouchers: vouchers.size, articles: articles.size, beneficiaries: beneficiaries.size }))
      .sort((x, y) => y.quantity - x.quantity || x.name.localeCompare(y.name, 'fr'));

  const byArticle = group(
    lines, (l) => l.articleId,
    (l) => ({ articleId: l.articleId, code: l.code, designation: l.designation, category: l.category, unit: l.unit, quantity: 0, vouchers: new Set<string>(), beneficiaries: new Set<string>() }),
    (a, l) => { a.quantity += l.quantity; a.vouchers.add(l.movementId); if (l.beneficiaryId) a.beneficiaries.add(l.beneficiaryId); },
  )
    .map(({ vouchers, beneficiaries, ...a }) => ({ ...a, vouchers: vouchers.size, beneficiaries: beneficiaries.size }))
    .sort((x, y) => y.quantity - x.quantity || x.designation.localeCompare(y.designation, 'fr'));

  const byBeneficiary = group(
    lines.filter((l) => l.beneficiaryId), (l) => l.beneficiaryId,
    (l) => ({ beneficiaryId: l.beneficiaryId, matricule: l.matricule, name: l.beneficiary, service: l.service, quantity: 0, vouchers: new Set<string>(), articles: new Set<string>() }),
    (a, l) => { a.quantity += l.quantity; a.vouchers.add(l.movementId); a.articles.add(l.articleId); },
  )
    .map(({ vouchers, articles, ...a }) => ({ ...a, vouchers: vouchers.size, articles: articles.size }))
    .sort((x, y) => y.quantity - x.quantity || x.name.localeCompare(y.name, 'fr'));

  return {
    period: q.from || q.to ? { from: q.from ?? null, to: q.to ?? null } : null,
    budget: q.budget ?? null,
    totals: {
      vouchers: new Set(lines.map((l) => l.movementId)).size,
      lines: lines.length,
      articles: byArticle.length,
      beneficiaries: byBeneficiary.length,
      quantity: lines.reduce((s, l) => s + l.quantity, 0),
    },
    byArticle,
    byDirection: byOrg((l) => l.directionId, (l) => l.direction),
    byService: byOrg((l) => l.serviceId, (l) => l.service).filter((g) => g.id),
    byBeneficiary,
    lines: lines.slice(0, MAX_DETAIL),
    truncated: lines.length > MAX_DETAIL,
  };
}

// ---------------------------------------------------------------------------
// Fiche de stock d'un article
// ---------------------------------------------------------------------------
const TYPE_LABELS = { ENTREE: 'Entrée', SORTIE: 'Sortie', REGULARISATION: 'Régularisation' } as const;

export async function articleCard(articleId: string, q: z.infer<typeof articleCardQuery>) {
  const article = await prisma.article.findUnique({
    where: { id: articleId },
    select: {
      ...articleSelect, reference: true, budget: true, nature: true, status: true,
      initialStock: true, minThreshold: true, criticalThreshold: true, createdAt: true,
      balance: { select: { quantity: true } },
    },
  });
  if (!article) throw AppError.notFound('Article introuvable');
  const range = await localDayRange(q.from, q.to);

  const items = await prisma.stockMovementItem.findMany({
    where: { articleId, movement: { status: 'VALIDE', movementDate: range?.lte ? { lte: range.lte } : undefined } },
    select: {
      direction: true, quantity: true, unitPrice: true, observation: true,
      movement: {
        select: {
          id: true, number: true, type: true, movementDate: true, createdAt: true, reason: true, invoiceNumber: true,
          supplier: { select: { name: true } },
          beneficiary: { select: { matricule: true, lastName: true, middleName: true, firstName: true } },
          service: { select: { name: true } }, direction: { select: { name: true } }, location: true,
        },
      },
    },
    orderBy: [{ movement: { movementDate: 'asc' } }, { movement: { createdAt: 'asc' } }],
  });

  const delta = (i: (typeof items)[number]) => (i.direction === 'ENTRANT' ? i.quantity : -i.quantity);
  const before = range?.gte ? items.filter((i) => i.movement.movementDate < range.gte!) : [];
  const inPeriod = range?.gte ? items.filter((i) => i.movement.movementDate >= range.gte!) : items;
  const opening = article.initialStock + before.reduce((s, i) => s + delta(i), 0);

  let balance = opening;
  const rows = inPeriod.map((i) => {
    const m = i.movement;
    balance += delta(i);
    const party =
      m.type === 'ENTREE' ? (m.supplier ? [m.supplier.name, m.invoiceNumber && `facture ${m.invoiceNumber}`].filter(Boolean).join(', ') : `${RETURN_LABEL}${m.direction ? ` - ${m.direction.name}` : ''}`)
      : m.type === 'SORTIE' && m.beneficiary ? `${fullName(m.beneficiary)} (${m.beneficiary.matricule})${m.service ? ` - ${m.service.name}` : ''}`
      : m.type === 'SORTIE' ? exitDestination(m)
      : m.reason ?? '';
    return {
      movementId: m.id, number: m.number, date: m.movementDate, type: m.type, typeLabel: TYPE_LABELS[m.type], party,
      entry: i.direction === 'ENTRANT' ? i.quantity : null,
      exit: i.direction === 'SORTANT' ? i.quantity : null,
      unitPrice: i.unitPrice === null ? null : Number(i.unitPrice),
      balance,
    };
  });
  const sum = (t: keyof typeof TYPE_LABELS) => inPeriod.filter((i) => i.movement.type === t).reduce((s, i) => s + (t === 'REGULARISATION' ? delta(i) : i.quantity), 0);

  return {
    article: {
      id: article.id, code: article.code, designation: article.designation, reference: article.reference,
      category: article.category.name, unit: article.unitOfMeasure.abbreviation, budget: article.budget, nature: article.nature,
      status: article.status, initialStock: article.initialStock, minThreshold: article.minThreshold,
      criticalThreshold: article.criticalThreshold, currentStock: article.balance?.quantity ?? 0,
    },
    period: q.from || q.to ? { from: q.from ?? null, to: q.to ?? null } : null,
    opening,
    totals: { entries: sum('ENTREE'), exits: sum('SORTIE'), adjustments: sum('REGULARISATION'), movements: rows.length },
    closing: balance,
    rows,
  };
}

// ---------------------------------------------------------------------------
// Exercices disponibles (années civiles ayant des bons, plus l'année en cours)
// ---------------------------------------------------------------------------
export async function exerciseYears() {
  const tz = String(await getSetting('app.timezone'));
  const [first] = await prisma.$queryRaw<{ d: Date | null }[]>`SELECT MIN(movement_date) AS d FROM stock_movements`;
  const current = Number(localDate(tz, new Date()).slice(0, 4));
  const start = first?.d ? Math.min(current, Number(localDate(tz, new Date(first.d)).slice(0, 4))) : current;
  return Array.from({ length: current - start + 1 }, (_, i) => current - i);
}
