import type { Budget } from '@prisma/client';
import { z } from 'zod';
import { getSettings } from '../modules/settings/settings.service';

/**
 * Espaces de l'application : budget d'investissement (BI) et budget d'exploitation (BE).
 * Chaque article et chaque bon appartient à l'un des deux. Les écrans envoient l'espace
 * courant dans le paramètre `budget` ; sans ce paramètre, les deux budgets sont pris.
 */
export const BUDGETS = ['INVESTISSEMENT', 'EXPLOITATION'] as const satisfies readonly Budget[];

export const budgetEnum = z.enum(BUDGETS, { message: 'Budget invalide : investissement ou exploitation' });
/** Filtre facultatif des listes, rapports et exports */
export const budgetParam = budgetEnum.optional();

export const BUDGET_LABELS: Record<Budget, string> = {
  INVESTISSEMENT: "Budget d'investissement",
  EXPLOITATION: "Budget d'exploitation",
};

/** « du budget d'investissement » */
export const ofBudget = (b: Budget) => (b === 'INVESTISSEMENT' ? "du budget d'investissement" : "du budget d'exploitation");

/** Codes des budgets dans les numéros de bons (paramétrables) : BI et BE par défaut. */
export async function budgetCodes(): Promise<Record<Budget, string>> {
  const s = await getSettings(['documents.investmentCode', 'documents.operatingCode']);
  return { INVESTISSEMENT: String(s['documents.investmentCode']), EXPLOITATION: String(s['documents.operatingCode']) };
}

/** Suffixe des noms de fichiers d'export : -bi / -be */
export async function budgetFileTag(b?: Budget) {
  return b ? `-${(await budgetCodes())[b].toLowerCase()}` : '';
}
