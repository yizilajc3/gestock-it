import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';
import { readStoredBudget, setApiBudget, storeBudget, type Budget } from '@/lib/budget';

interface BudgetContextValue {
  /** Espace courant ; null tant que l'utilisateur n'a pas choisi */
  budget: Budget | null;
  setBudget: (b: Budget) => void;
  clearBudget: () => void;
}

const BudgetContext = createContext<BudgetContextValue | null>(null);

export function BudgetProvider({ children }: { children: ReactNode }) {
  const [budget, setState] = useState<Budget | null>(() => readStoredBudget());

  const setBudget = useCallback((b: Budget) => {
    setApiBudget(b);
    storeBudget(b);
    setState(b);
  }, []);

  const clearBudget = useCallback(() => {
    setApiBudget(null);
    storeBudget(null);
    setState(null);
  }, []);

  const value = useMemo(() => ({ budget, setBudget, clearBudget }), [budget, setBudget, clearBudget]);
  return <BudgetContext.Provider value={value}>{children}</BudgetContext.Provider>;
}

export function useBudget() {
  const ctx = useContext(BudgetContext);
  if (!ctx) throw new Error('useBudget doit être utilisé dans BudgetProvider');
  return ctx;
}

/** Espace courant, garanti non nul dans les pages de l'application (AppLayout impose le choix). */
export function useCurrentBudget(): Budget {
  const { budget } = useBudget();
  return budget ?? 'EXPLOITATION';
}
