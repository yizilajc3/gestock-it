import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../../config/prisma';
import type { AuthUser } from '../../types/express';
import { AppError } from '../../utils/AppError';
import { budgetParam } from '../../utils/budget';
import { localDayRange } from '../../utils/localDays';
import type { ClientInfo } from '../../utils/request';
import { optionalText, optionalUuid } from '../../utils/schemas';
import { writeAudit } from '../audit/audit.service';
import { assertBudget } from '../access/access';
import { assertOpenYear } from '../settings/exercise';

/**
 * Indicateur des affectations : PRÉVU (plan saisi par exercice, article et département)
 * face au FAIT (sorties validées de l'article vers le département pendant l'exercice,
 * moins les équipements qu'il a restitués en stock).
 *
 *   taux de réalisation = Σ min(fait, prévu) / Σ prévu
 * Un dépassement sur une ligne ne compense pas un retard sur une autre. Les sorties
 * vers un département d'un article qui n'y était pas prévu sont comptées « hors plan ».
 */

const year = z.coerce.number({ message: 'Exercice invalide' }).int('Exercice invalide').min(2000, 'Exercice invalide').max(2100, 'Exercice invalide');
const quantity = z.coerce
  .number({ message: 'Quantité invalide' })
  .int('La quantité doit être un nombre entier')
  .positive('La quantité prévue doit être supérieure à zéro')
  .max(1_000_000, 'Quantité trop élevée');

export const allocationQuery = z.object({ year, budget: budgetParam, departmentId: optionalUuid });
export const createAllocationSchema = z.object({
  year,
  articleId: z.uuid('Choisissez un article'),
  departmentId: z.uuid('Choisissez un département'),
  quantity,
  observation: optionalText(500, "L'observation"),
});
export const updateAllocationSchema = z.object({ quantity, observation: optionalText(500, "L'observation") });

const round1 = (n: number) => Math.round(n * 10) / 10;
const rate = (done: number, planned: number) => (planned > 0 ? round1((Math.min(done, planned) * 100) / planned) : null);

const planInclude = {
  article: { select: { id: true, code: true, designation: true, budget: true, status: true, unitOfMeasure: { select: { abbreviation: true } } } },
  department: { select: { id: true, code: true, name: true } },
} satisfies Prisma.AllocationPlanInclude;
type PlanRow = Prisma.AllocationPlanGetPayload<{ include: typeof planInclude }>;

export async function allocationIndicator(q: z.infer<typeof allocationQuery>) {
  const range = (await localDayRange(`${q.year}-01-01`, `${q.year}-12-31`))!;
  const plans = await prisma.allocationPlan.findMany({
    where: { year: q.year, departmentId: q.departmentId, article: q.budget ? { budget: q.budget } : undefined },
    include: planInclude,
    orderBy: [{ department: { name: 'asc' } }, { article: { designation: 'asc' } }],
  });

  // Sorties validées de l'exercice par article et département, moins les équipements
  // restitués en stock par le département (bons d'entrée de retour)
  const rawExits = (await prisma.$queryRaw<{ article_id: string; department_id: string; quantity: unknown; vouchers: unknown }[]>`
    SELECT i.article_id, m.department_id,
           SUM(CASE WHEN m.type = 'SORTIE' THEN i.quantity ELSE -i.quantity END) AS quantity,
           COUNT(DISTINCT CASE WHEN m.type = 'SORTIE' THEN m.id END) AS vouchers
      FROM stock_movement_items i
      JOIN stock_movements m ON m.id = i.movement_id
      JOIN articles a ON a.id = i.article_id
     WHERE m.status = 'VALIDE' AND m.department_id IS NOT NULL
       AND (m.type = 'SORTIE' OR (m.type = 'ENTREE' AND m.supplier_id IS NULL))
       AND m.movement_date BETWEEN ${range.gte} AND ${range.lte}
       ${q.budget ? Prisma.sql`AND a.budget = ${q.budget}` : Prisma.empty}
       ${q.departmentId ? Prisma.sql`AND m.department_id = ${q.departmentId}` : Prisma.empty}
     GROUP BY i.article_id, m.department_id`);
  const key = (articleId: string, departmentId: string) => `${articleId}|${departmentId}`;
  const net = new Map(rawExits.map((e) => [key(e.article_id, e.department_id), { article_id: e.article_id, department_id: e.department_id, quantity: Number(e.quantity), vouchers: Number(e.vouchers) }]));
  // Équipements réaffectés d'un département à un autre pendant l'exercice : comptés chez le nouveau
  const transfers = await prisma.$queryRaw<{ article_id: string; from_dep: string; to_dep: string; n: unknown }[]>`
    SELECT e.article_id, p.department_id AS from_dep, e.department_id AS to_dep, COUNT(*) AS n
      FROM equipment_assignments e
      JOIN equipment_assignments p ON p.id = e.previous_id
      JOIN articles a ON a.id = e.article_id
     WHERE p.department_id <> e.department_id AND e.status <> 'ANNULE'
       AND e.assigned_at BETWEEN ${range.gte} AND ${range.lte}
       ${q.budget ? Prisma.sql`AND a.budget = ${q.budget}` : Prisma.empty}
     GROUP BY e.article_id, p.department_id, e.department_id`;
  for (const t of transfers) {
    for (const [dep, delta] of [[t.to_dep, Number(t.n)], [t.from_dep, -Number(t.n)]] as const) {
      if (q.departmentId && dep !== q.departmentId) continue;
      const k = key(t.article_id, dep);
      const cur = net.get(k) ?? { article_id: t.article_id, department_id: dep, quantity: 0, vouchers: 0 };
      net.set(k, { ...cur, quantity: cur.quantity + delta });
    }
  }
  const exits = [...net.values()].filter((e) => e.quantity > 0);
  const done = new Map(exits.map((e) => [key(e.article_id, e.department_id), { quantity: e.quantity, vouchers: e.vouchers }]));
  const planned = new Set(plans.map((p) => key(p.articleId, p.departmentId)));

  const line = (p: PlanRow) => {
    const d = done.get(key(p.articleId, p.departmentId));
    const fait = d?.quantity ?? 0;
    return {
      id: p.id, year: p.year, observation: p.observation,
      articleId: p.articleId, code: p.article.code, designation: p.article.designation, unit: p.article.unitOfMeasure.abbreviation,
      budget: p.article.budget, articleActive: p.article.status === 'ACTIF',
      departmentId: p.departmentId, department: p.department.name,
      planned: p.quantity, done: fait, vouchers: d?.vouchers ?? 0,
      remaining: Math.max(0, p.quantity - fait), excess: Math.max(0, fait - p.quantity), rate: rate(fait, p.quantity),
    };
  };
  const lines = plans.map(line);

  // Hors plan : sorties vers un département d'un article qui n'y était pas prévu
  const outIds = exits.filter((e) => !planned.has(key(e.article_id, e.department_id)));
  const [outArticles, outDepartments] = await Promise.all([
    prisma.article.findMany({ where: { id: { in: [...new Set(outIds.map((e) => e.article_id))] } }, select: { id: true, code: true, designation: true, unitOfMeasure: { select: { abbreviation: true } } } }),
    prisma.department.findMany({ where: { id: { in: [...new Set(outIds.map((e) => e.department_id))] } }, select: { id: true, name: true } }),
  ]);
  const outOfPlan = outIds.map((e) => {
    const a = outArticles.find((x) => x.id === e.article_id)!;
    return {
      articleId: a.id, code: a.code, designation: a.designation, unit: a.unitOfMeasure.abbreviation,
      departmentId: e.department_id, department: outDepartments.find((x) => x.id === e.department_id)?.name ?? '',
      done: Number(e.quantity), vouchers: Number(e.vouchers),
    };
  });

  // Synthèse par département
  const depIds = [...new Set([...lines.map((l) => l.departmentId), ...outOfPlan.map((o) => o.departmentId)])];
  const depInfo = new Map<string, { name: string }>();
  plans.forEach((p) => depInfo.set(p.departmentId, { name: p.department.name }));
  outDepartments.forEach((d) => depInfo.set(d.id, { name: d.name }));
  const sum = <T>(rows: T[], f: (r: T) => number) => rows.reduce((s, r) => s + f(r), 0);
  const summarize = (ls: typeof lines, outs: typeof outOfPlan) => {
    const p = sum(ls, (l) => l.planned);
    const covered = sum(ls, (l) => Math.min(l.done, l.planned));
    return {
      planned: p, done: sum(ls, (l) => l.done), covered, remaining: sum(ls, (l) => l.remaining),
      outOfPlan: sum(outs, (o) => o.done), lines: ls.length,
      linesCompleted: ls.filter((l) => l.done >= l.planned).length,
      rate: p > 0 ? round1((covered * 100) / p) : null,
    };
  };
  const byDepartment = depIds
    .map((id) => {
      const ls = lines.filter((l) => l.departmentId === id);
      const outs = outOfPlan.filter((o) => o.departmentId === id);
      return { departmentId: id, ...depInfo.get(id)!, ...summarize(ls, outs), items: ls, outOfPlanItems: outs };
    })
    .sort((a, b) => (a.rate ?? 101) - (b.rate ?? 101) || a.name.localeCompare(b.name, 'fr'));

  return { year: q.year, budget: q.budget ?? null, totals: { ...summarize(lines, outOfPlan), departments: byDepartment.length }, byDepartment, outOfPlan };
}

// ---------------------------------------------------------------------------
// Saisie du plan (tracée dans l'audit)
// ---------------------------------------------------------------------------
const label = (p: PlanRow) => `${p.article.code} - ${p.article.designation} pour ${p.department.name} (exercice ${p.year})`;

export async function createAllocation(input: z.infer<typeof createAllocationSchema>, actor: AuthUser, client: ClientInfo) {
  const [article, department] = await Promise.all([
    prisma.article.findUnique({ where: { id: input.articleId } }),
    prisma.department.findUnique({ where: { id: input.departmentId } }),
  ]);
  if (!article) throw AppError.badRequest('Article introuvable');
  assertBudget(actor, article.budget);
  await assertOpenYear(input.year, "la modification du plan d'affectation");
  if (article.status !== 'ACTIF') throw AppError.badRequest(`L'article ${article.code} est désactivé`);
  if (!department) throw AppError.badRequest('Département introuvable');
  if (department.status !== 'ACTIF') throw AppError.badRequest(`Le département « ${department.name} » est désactivé`);
  const exists = await prisma.allocationPlan.findUnique({ where: { year_articleId_departmentId: { year: input.year, articleId: article.id, departmentId: department.id } } });
  if (exists) {
    throw AppError.conflict(`${article.code} est déjà prévu pour ${department.name} en ${input.year} (${exists.quantity}) : modifiez la quantité de cette ligne`);
  }
  return prisma.$transaction(async (tx) => {
    const created = await tx.allocationPlan.create({
      data: { ...input, observation: input.observation ?? null, createdById: actor.id, updatedById: actor.id },
      include: planInclude,
    });
    await writeAudit({
      actor, client, action: 'CREATION', category: 'AFFECTATION',
      description: `Affectation prévue : ${created.quantity} ${created.article.unitOfMeasure.abbreviation} de ${label(created)}`,
      entityType: 'AllocationPlan', entityId: created.id, articleId: created.articleId,
      newData: { year: created.year, article: created.article.code, department: created.department.name, quantity: created.quantity },
    }, tx);
    return created;
  });
}

async function getPlan(id: string) {
  const p = await prisma.allocationPlan.findUnique({ where: { id }, include: planInclude });
  if (!p) throw AppError.notFound("Ligne du plan d'affectation introuvable");
  return p;
}

export async function updateAllocation(id: string, input: z.infer<typeof updateAllocationSchema>, actor: AuthUser, client: ClientInfo) {
  const before = await getPlan(id);
  assertBudget(actor, before.article.budget);
  await assertOpenYear(before.year, "la modification du plan d'affectation");
  return prisma.$transaction(async (tx) => {
    const updated = await tx.allocationPlan.update({
      where: { id }, data: { quantity: input.quantity, observation: input.observation ?? null, updatedById: actor.id }, include: planInclude,
    });
    await writeAudit({
      actor, client, action: 'MODIFICATION', category: 'AFFECTATION',
      description: `Affectation prévue modifiée : ${label(updated)}, ${before.quantity} → ${updated.quantity}`,
      entityType: 'AllocationPlan', entityId: id, articleId: updated.articleId,
      oldData: { quantity: before.quantity, observation: before.observation }, newData: { quantity: updated.quantity, observation: updated.observation },
    }, tx);
    return updated;
  });
}

export async function deleteAllocation(id: string, actor: AuthUser, client: ClientInfo) {
  const before = await getPlan(id);
  assertBudget(actor, before.article.budget);
  await assertOpenYear(before.year, "la modification du plan d'affectation");
  await prisma.$transaction(async (tx) => {
    await tx.allocationPlan.delete({ where: { id } });
    await writeAudit({
      actor, client, action: 'SUPPRESSION', category: 'AFFECTATION',
      description: `Affectation prévue retirée du plan : ${label(before)} (${before.quantity})`,
      entityType: 'AllocationPlan', entityId: id, articleId: before.articleId,
      oldData: { year: before.year, article: before.article.code, department: before.department.name, quantity: before.quantity },
    }, tx);
  });
}
