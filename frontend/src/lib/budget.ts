/**
 * Espaces de travail : budget d'investissement (BI) et budget d'exploitation (BE).
 * L'espace choisi est mémorisé dans le navigateur (localStorage) et envoyé à l'API
 * avec chaque lecture (paramètre `budget`) : listes, rapports, tableau de bord et exports
 * ne montrent que les articles et les bons de cet espace.
 */
export type Budget = 'INVESTISSEMENT' | 'EXPLOITATION';
export const BUDGETS: Budget[] = ['INVESTISSEMENT', 'EXPLOITATION'];

export const BUDGET_INFO: Record<Budget, { code: string; label: string; short: string; description: string }> = {
  INVESTISSEMENT: {
    code: 'BI',
    label: "Budget d'investissement",
    short: 'Investissement',
    description: 'Équipements durables inventoriés : ordinateurs, serveurs, imprimantes, matériel réseau.',
  },
  EXPLOITATION: {
    code: 'BE',
    label: "Budget d'exploitation",
    short: 'Exploitation',
    description: 'Fonctionnement courant : consommables, accessoires et petites fournitures.',
  },
};

/** Couleurs propres à chaque espace (repère visuel constant). */
export const BUDGET_TONE: Record<Budget, { solid: string; soft: string; text: string; ring: string }> = {
  INVESTISSEMENT: {
    solid: 'bg-violet-600 text-white',
    soft: 'bg-violet-500/12 text-violet-700 dark:text-violet-300',
    text: 'text-violet-600 dark:text-violet-400',
    ring: 'ring-violet-500/40 hover:border-violet-500/60',
  },
  EXPLOITATION: {
    solid: 'bg-teal-600 text-white',
    soft: 'bg-teal-500/12 text-teal-700 dark:text-teal-300',
    text: 'text-teal-600 dark:text-teal-400',
    ring: 'ring-teal-500/40 hover:border-teal-500/60',
  },
};

const KEY = 'gestock.budget';

export function readStoredBudget(): Budget | null {
  try {
    const v = localStorage.getItem(KEY);
    return v === 'INVESTISSEMENT' || v === 'EXPLOITATION' ? v : null;
  } catch {
    return null;
  }
}

export function storeBudget(b: Budget | null) {
  try {
    if (b) localStorage.setItem(KEY, b);
    else localStorage.removeItem(KEY);
  } catch {
    /* stockage indisponible : l'espace reste en mémoire */
  }
}

/** Espace courant lu par le client HTTP (initialisé dès le chargement). */
let current: Budget | null = readStoredBudget();
export const apiBudget = () => current;
export function setApiBudget(b: Budget | null) {
  current = b;
}
