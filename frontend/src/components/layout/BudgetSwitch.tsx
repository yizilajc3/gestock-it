import { useLocation, useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { useBudget } from '@/contexts/BudgetContext';
import { BUDGET_INFO, BUDGET_TONE, type Budget } from '@/lib/budget';
import { cn } from '@/lib/utils';
import { useAllowedBudgets } from '@/hooks/useAllowedBudgets';

/** Fiches propres à un espace : en changeant d'espace, on revient à la liste. */
const DETAIL_PAGES: [RegExp, string][] = [
  [/^\/articles\/[^/]+$/, '/articles'],
  [/^\/mouvements\/[^/]+$/, '/mouvements'],
  [/^\/(entrees|sorties|regularisations)\/nouvelle$/, '/$1'],
  [/^\/transferts\/.+$/, '/transferts'],
  [/^\/situations\/fiche-stock\/[^/]+$/, '/situations/fiche-stock'],
  [/^\/licences\/[^/]+$/, '/licences'],
  [/^\/commandes\/[^/]+$/, '/commandes'],
];

/** Bascule BI / BE de la barre du haut. */
export function BudgetSwitch() {
  const { budget, setBudget } = useBudget();
  const allowed = useAllowedBudgets();
  const navigate = useNavigate();
  const location = useLocation();

  function switchTo(b: Budget) {
    if (b === budget) return;
    setBudget(b);
    const detail = DETAIL_PAGES.find(([re]) => re.test(location.pathname));
    if (detail) navigate(location.pathname.replace(detail[0], detail[1]), { replace: true });
    toast.success(`Vous êtes dans le ${BUDGET_INFO[b].label.charAt(0).toLowerCase()}${BUDGET_INFO[b].label.slice(1)}`);
  }

  return (
    <div role="radiogroup" aria-label="Espace budgétaire" className="flex items-center rounded-lg border bg-muted/60 p-0.5">
      {allowed.map((b) => {
        const active = b === budget;
        return (
          <Tooltip key={b}>
            <TooltipTrigger asChild>
              <button
                type="button"
                role="radio"
                aria-checked={active}
                onClick={() => switchTo(b)}
                className={cn(
                  'h-7 rounded-md px-2.5 text-xs font-semibold tracking-wide transition-colors',
                  active ? cn(BUDGET_TONE[b].solid, 'shadow-xs') : 'text-muted-foreground hover:text-foreground',
                )}
              >
                {BUDGET_INFO[b].code}
                <span className="hidden xl:inline"> · {BUDGET_INFO[b].short}</span>
              </button>
            </TooltipTrigger>
            <TooltipContent>{allowed.length === 1 ? `Votre accès est limité au ${BUDGET_INFO[b].label.toLowerCase()}` : active ? `Espace actuel : ${BUDGET_INFO[b].label.toLowerCase()}` : `Passer au ${BUDGET_INFO[b].label.toLowerCase()}`}</TooltipContent>
          </Tooltip>
        );
      })}
    </div>
  );
}
