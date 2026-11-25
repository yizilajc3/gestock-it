import { useEffect, useState, type ReactNode } from 'react';
import { api } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useCurrentBudget } from '@/contexts/BudgetContext';
import { BUDGET_INFO, BUDGET_TONE } from '@/lib/budget';
import { cn } from '@/lib/utils';

/** Date locale AAAA-MM-JJ → JJ/MM/AAAA (sans conversion de fuseau). */
export const frDate = (ymd: string) => ymd.slice(0, 10).split('-').reverse().join('/');
export const frDateTime = (iso: string) =>
  new Date(iso).toLocaleString('fr-FR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
export const fmtInt = (n: number) => n.toLocaleString('fr-FR');
export const fmtMoney = (n: number | null | undefined) =>
  n === null || n === undefined ? '—' : n.toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export function periodText(from: string, to: string) {
  if (from && to && from.slice(0, 4) === to.slice(0, 4) && from.endsWith('-01-01') && to.endsWith('-12-31')) return `exercice ${from.slice(0, 4)}`;
  if (from && to) return `du ${frDate(from)} au ${frDate(to)}`;
  if (from) return `depuis le ${frDate(from)}`;
  if (to) return `jusqu'au ${frDate(to)}`;
  return 'toutes périodes';
}

/** Premier jour du mois courant et date du jour (AAAA-MM-JJ, heure locale du navigateur). */
export function currentMonth() {
  const d = new Date();
  const ymd = (x: Date) => `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;
  return { from: ymd(new Date(d.getFullYear(), d.getMonth(), 1)), to: ymd(d) };
}

/** Exercice en cours : du 1er janvier au 31 décembre de l'année courante. */
export function currentExercise() {
  const y = new Date().getFullYear();
  return { from: `${y}-01-01`, to: `${y}-12-31` };
}

/** Pastille de l'espace courant (rappel sur chaque situation et à l'impression). */
export function BudgetPill({ className }: { className?: string }) {
  const b = useCurrentBudget();
  return (
    <span className={cn('inline-flex items-center gap-1.5 rounded-md px-2 py-0.5 text-xs font-semibold', BUDGET_TONE[b].soft, className)}>
      {BUDGET_INFO[b].code} · {BUDGET_INFO[b].label}
    </span>
  );
}

/** Exercices disponibles (années civiles), du plus récent au plus ancien. */
export function useExerciseYears() {
  const [years, setYears] = useState<number[]>([new Date().getFullYear()]);
  useEffect(() => {
    let alive = true;
    api.get<{ data: number[] }>('/situations/years').then((r) => alive && r.data.data.length && setYears(r.data.data)).catch(() => undefined);
    return () => { alive = false; };
  }, []);
  return years;
}

export function PeriodFields({ from, to, onChange }: { from: string; to: string; onChange: (from: string, to: string) => void }) {
  const years = useExerciseYears();
  return (
    <div className="flex flex-wrap items-center gap-1.5 text-sm">
      <span className="text-muted-foreground">Exercice</span>
      {years.map((y) => {
        const active = from === `${y}-01-01` && to === `${y}-12-31`;
        return (
          <Button key={y} type="button" size="sm" variant={active ? 'default' : 'outline'} className="h-8" onClick={() => onChange(`${y}-01-01`, `${y}-12-31`)}>
            {y}
          </Button>
        );
      })}
      <span className="ml-2 text-muted-foreground">ou du</span>
      <Input type="date" value={from} onChange={(e) => onChange(e.target.value, to)} className="w-40" aria-label="Date de début" />
      <span className="text-muted-foreground">au</span>
      <Input type="date" value={to} onChange={(e) => onChange(from, e.target.value)} className="w-40" aria-label="Date de fin" />
      {(from || to) && <Button variant="ghost" size="sm" onClick={() => onChange('', '')}>Toutes périodes</Button>}
    </div>
  );
}

/** Indicateur chiffré en tête de situation. */
export function Figure({ label, value, hint, tone }: { label: string; value: ReactNode; hint?: string; tone?: 'success' | 'destructive' }) {
  return (
    <div className="rounded-lg border bg-card px-4 py-3">
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className={cn('mt-0.5 text-xl font-semibold tabular-nums', tone === 'success' && 'text-success', tone === 'destructive' && 'text-destructive')}>{value}</div>
      {hint && <div className="text-[11px] text-muted-foreground">{hint}</div>}
    </div>
  );
}

/** Onglets simples (synthèses d'une situation). */
export function ViewTabs<T extends string>({ value, onChange, tabs }: { value: T; onChange: (v: T) => void; tabs: { value: T; label: string; count?: number }[] }) {
  return (
    <div role="tablist" className="flex flex-wrap gap-1 border-b px-3 pt-2 print:hidden">
      {tabs.map((t) => (
        <button
          key={t.value}
          type="button"
          role="tab"
          aria-selected={value === t.value}
          onClick={() => onChange(t.value)}
          className={cn(
            '-mb-px border-b-2 px-3 py-2 text-sm transition-colors',
            value === t.value ? 'border-primary font-medium text-foreground' : 'border-transparent text-muted-foreground hover:text-foreground',
          )}
        >
          {t.label}
          {t.count !== undefined && <span className="ml-1.5 rounded bg-muted px-1.5 text-xs tabular-nums">{t.count}</span>}
        </button>
      ))}
    </div>
  );
}
