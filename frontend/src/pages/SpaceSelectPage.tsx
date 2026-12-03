import { useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { ArrowRight, Building, LogOut, PackageOpen, Wrench } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/contexts/AuthContext';
import { useBudget } from '@/contexts/BudgetContext';
import { api } from '@/lib/api';
import { BUDGET_INFO, BUDGET_TONE, type Budget } from '@/lib/budget';
import { cn } from '@/lib/utils';
import { useAllowedBudgets } from '@/hooks/useAllowedBudgets';

interface Figures { articles: number; alerts: number }
const ICONS = { INVESTISSEMENT: Building, EXPLOITATION: Wrench } as const;

/**
 * Choix de l'espace à l'entrée dans l'application : budget d'investissement (BI)
 * ou budget d'exploitation (BE). On peut ensuite basculer à tout moment depuis la barre du haut.
 */
export function SpaceSelectPage() {
  const { user, logout, can } = useAuth();
  const { budget: currentBudget, setBudget } = useBudget();
  const navigate = useNavigate();
  const location = useLocation();
  const from = (location.state as { from?: string } | null)?.from ?? '/';
  const [figures, setFigures] = useState<Partial<Record<Budget, Figures>>>({});
  const allowed = useAllowedBudgets();
  const allowedKey = allowed.join(',');

  useEffect(() => {
    let alive = true;
    for (const b of allowed) {
      void Promise.all([
        can('articles.view') ? api.get<{ data: Record<string, number> }>('/articles/summary', { params: { budget: b } }) : null,
        can('alerts.view') ? api.get<{ data: Record<string, number> }>('/alerts/summary', { params: { budget: b } }) : null,
      ]).then(([articles, alerts]) => {
        if (!alive) return;
        const sum = (r: { data: { data: Record<string, number> } } | null) => (r ? Object.values(r.data.data).reduce((s, n) => s + n, 0) : 0);
        setFigures((f) => ({ ...f, [b]: { articles: sum(articles), alerts: sum(alerts) } }));
      }).catch(() => { /* chiffres facultatifs */ });
    }
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [can, allowedKey]);

  function choose(b: Budget) {
    setBudget(b);
    navigate(from, { replace: true });
  }

  return (
    <div className="flex min-h-dvh flex-col bg-background">
      <header className="flex h-14 items-center gap-2.5 border-b bg-card px-4 md:px-6">
        <div className="flex size-8 items-center justify-center rounded-md bg-primary text-primary-foreground">
          <PackageOpen className="size-4.5" />
        </div>
        <span className="font-semibold tracking-wide">GESTOCK IT</span>
        <Button variant="ghost" size="sm" className="ml-auto text-muted-foreground" onClick={() => void logout()}>
          <LogOut /> Se déconnecter
        </Button>
      </header>

      <main className="mx-auto flex w-full max-w-4xl flex-1 flex-col justify-center px-4 py-10">
        <p className="text-sm text-muted-foreground">Bonjour {user?.firstName},</p>
        <h1 className="mt-1 text-2xl font-semibold tracking-tight md:text-3xl">Dans quel budget travaillez-vous ?</h1>
        <p className="mt-2 max-w-2xl text-sm text-muted-foreground">
          Les articles, les bons, le stock et les rapports sont séparés par budget. Vous pourrez changer d'espace à tout moment
          depuis la barre du haut.
        </p>

        <div className="mt-8 grid gap-4 md:grid-cols-2">
          {allowed.map((b) => {
            const info = BUDGET_INFO[b];
            const tone = BUDGET_TONE[b];
            const Icon = ICONS[b];
            const f = figures[b];
            return (
              <button
                key={b}
                type="button"
                onClick={() => choose(b)}
                className={cn(
                  'group flex flex-col rounded-xl border bg-card p-6 text-left shadow-xs transition',
                  'hover:shadow-md focus-visible:ring-4 focus-visible:outline-none',
                  tone.ring,
                  currentBudget === b && 'ring-2',
                )}
              >
                <div className="flex items-start justify-between">
                  <span className={cn('flex size-12 items-center justify-center rounded-lg text-lg font-bold', tone.solid)}>{info.code}</span>
                  <Icon className={cn('size-6', tone.text)} />
                </div>
                <h2 className="mt-5 text-lg font-semibold">{info.label}</h2>
                <p className="mt-1 text-sm text-muted-foreground">{info.description}</p>
                <div className="mt-5 flex items-center gap-4 text-sm">
                  {f ? (
                    <>
                      {can('articles.view') && <span><strong className="tabular-nums">{f.articles}</strong> <span className="text-muted-foreground">article(s) actif(s)</span></span>}
                      {can('alerts.view') && f.alerts > 0 && <span className="text-warning"><strong className="tabular-nums">{f.alerts}</strong> alerte(s)</span>}
                    </>
                  ) : (
                    <span className="text-muted-foreground">&nbsp;</span>
                  )}
                  <span className={cn('ml-auto inline-flex items-center gap-1 font-medium', tone.text)}>
                    Entrer <ArrowRight className="size-4 transition group-hover:translate-x-0.5" />
                  </span>
                </div>
              </button>
            );
          })}
        </div>
      </main>
    </div>
  );
}
