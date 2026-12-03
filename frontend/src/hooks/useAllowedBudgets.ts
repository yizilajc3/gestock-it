import { useAuth } from '@/contexts/AuthContext';
import { BUDGETS, type Budget } from '@/lib/budget';

/**
 * Espaces budgétaires auxquels l'utilisateur connecté a accès (fixés par le Super
 * Administrateur). Le serveur refuse de toute façon l'autre budget : ceci n'évite
 * que de le proposer à l'écran.
 */
export function useAllowedBudgets(): Budget[] {
  const { user } = useAuth();
  const allowed = user?.budgets?.filter((b) => (BUDGETS as readonly Budget[]).includes(b));
  return allowed?.length ? allowed : [...BUDGETS];
}
