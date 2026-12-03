import { Prisma } from '@prisma/client';
import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../../config/prisma';
import { requirePermission } from '../../middlewares/authorize';
import { AppError } from '../../utils/AppError';
import { budgetEnum, BUDGET_LABELS } from '../../utils/budget';
import { localDayRange } from '../../utils/localDays';
import { clientInfo, currentUser } from '../../utils/request';
import { optionalText } from '../../utils/schemas';
import { assertBudget } from '../access/access';
import { writeAudit } from '../audit/audit.service';
import { assertOpenYear } from '../settings/exercise';

/**
 * Enveloppes budgétaires : dotation d'un exercice pour le budget d'investissement ou
 * d'exploitation, comparée aux acquisitions valorisées de l'exercice (bons d'entrée
 * fournisseurs validés, quantité × prix unitaire).
 */
export const budgetsRouter = Router();

const year = z.coerce.number().int().min(2000).max(2100);
const round2 = (n: number) => Math.round(n * 100) / 100;

budgetsRouter.get('/', requirePermission('stock.view'), async (req, res) => {
  const q = z.object({ year, budget: budgetEnum }).parse(req.query);
  const range = (await localDayRange(`${q.year}-01-01`, `${q.year}-12-31`))!;
  const [envelope, lines] = await Promise.all([
    prisma.budgetEnvelope.findUnique({ where: { year_budget: { year: q.year, budget: q.budget } }, include: { updatedBy: { select: { firstName: true, lastName: true } } } }),
    prisma.$queryRaw<{ supplier: string; month: number; priced: unknown; unpriced: unknown; amount: unknown }[]>`
      SELECT s.name AS supplier, MONTH(m.movement_date) AS month,
             SUM(i.unit_price IS NOT NULL) AS priced, SUM(i.unit_price IS NULL) AS unpriced,
             COALESCE(SUM(i.quantity * i.unit_price), 0) AS amount
        FROM stock_movement_items i
        JOIN stock_movements m ON m.id = i.movement_id
        JOIN articles a ON a.id = i.article_id
        JOIN suppliers s ON s.id = m.supplier_id
       WHERE m.type = 'ENTREE' AND m.status = 'VALIDE' AND a.budget = ${q.budget}
         AND m.movement_date BETWEEN ${range.gte} AND ${range.lte}
       GROUP BY s.name, MONTH(m.movement_date)`,
  ]);
  const spent = round2(lines.reduce((s, l) => s + Number(l.amount), 0));
  const amount = envelope ? Number(envelope.amount) : null;
  const bySupplier = [...lines.reduce((m, l) => m.set(l.supplier, (m.get(l.supplier) ?? 0) + Number(l.amount)), new Map<string, number>())]
    .map(([supplier, total]) => ({ supplier, amount: round2(total) })).sort((a, b) => b.amount - a.amount);
  const byMonth = Array.from({ length: 12 }, (_, k) => round2(lines.filter((l) => Number(l.month) === k + 1).reduce((s, l) => s + Number(l.amount), 0)));
  res.json({
    success: true,
    data: {
      year: q.year, budget: q.budget,
      envelope: envelope && { amount, note: envelope.note, updatedAt: envelope.updatedAt, updatedBy: envelope.updatedBy },
      spent, remaining: amount === null ? null : round2(amount - spent),
      rate: amount ? Math.round((spent * 1000) / amount) / 10 : null,
      unpricedLines: lines.reduce((s, l) => s + Number(l.unpriced), 0),
      bySupplier, byMonth,
    },
  });
});

budgetsRouter.put('/', requirePermission('allocations.manage'), async (req, res) => {
  const input = z.object({
    year, budget: budgetEnum,
    amount: z.coerce.number({ message: 'Montant invalide' }).min(0, 'Le montant ne peut pas être négatif').max(1e13).multipleOf(0.01, 'Deux décimales maximum'),
    note: optionalText(1000, 'La note'),
  }).parse(req.body);
  const actor = currentUser(req);
  assertBudget(actor, input.budget);
  await assertOpenYear(input.year, "la modification de l'enveloppe budgétaire");
  const before = await prisma.budgetEnvelope.findUnique({ where: { year_budget: { year: input.year, budget: input.budget } } });
  if (before && Number(before.amount) === input.amount && (before.note ?? null) === input.note) throw AppError.badRequest('Aucune modification');
  await prisma.$transaction(async (tx) => {
    await tx.budgetEnvelope.upsert({
      where: { year_budget: { year: input.year, budget: input.budget } },
      update: { amount: new Prisma.Decimal(input.amount), note: input.note, updatedById: actor.id },
      create: { year: input.year, budget: input.budget, amount: new Prisma.Decimal(input.amount), note: input.note, updatedById: actor.id },
    });
    await writeAudit({
      actor, client: clientInfo(req), action: before ? 'MODIFICATION' : 'CREATION', category: 'PARAMETRE',
      description: `Enveloppe ${BUDGET_LABELS[input.budget]} ${input.year} : ${before ? `${Number(before.amount)} → ` : ''}${input.amount}`,
      oldData: before ? { amount: Number(before.amount), note: before.note } : undefined, newData: { amount: input.amount, note: input.note },
    }, tx);
  });
  res.json({ success: true });
});
