import { useEffect, useState } from 'react';
import { CalendarRange } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';

export type PeriodPreset = 'today' | 'week' | 'month' | '15d' | '30d' | 'custom';
export interface PeriodValue { period: PeriodPreset; from?: string; to?: string }

const PRESETS: { value: PeriodPreset; label: string }[] = [
  { value: 'today', label: "Aujourd'hui" },
  { value: 'week', label: 'Cette semaine' },
  { value: 'month', label: 'Ce mois' },
  { value: '15d', label: '15 derniers jours' },
  { value: '30d', label: '30 derniers jours' },
  { value: 'custom', label: 'Personnalisée' },
];

/** Filtre de période commun au tableau de bord et aux analyses (une seule ligne, au-dessus des graphiques). */
export function PeriodFilter({ value, onChange }: { value: PeriodValue; onChange: (v: PeriodValue) => void }) {
  const [from, setFrom] = useState(value.from ?? '');
  const [to, setTo] = useState(value.to ?? '');
  useEffect(() => {
    setFrom(value.from ?? '');
    setTo(value.to ?? '');
  }, [value.from, value.to]);

  const customValid = from && to && from <= to;

  return (
    <div className="flex flex-wrap items-center gap-2">
      <div className="inline-flex flex-wrap rounded-lg border bg-card p-0.5" role="radiogroup" aria-label="Période">
        {PRESETS.map((p) => (
          <button
            key={p.value}
            type="button"
            role="radio"
            aria-checked={value.period === p.value}
            onClick={() => (p.value === 'custom' ? onChange({ period: 'custom', from: from || undefined, to: to || undefined }) : onChange({ period: p.value }))}
            className={cn(
              'rounded-md px-2.5 py-1 text-sm transition-colors',
              value.period === p.value ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:bg-muted hover:text-foreground',
            )}
          >
            {p.label}
          </button>
        ))}
      </div>
      {value.period === 'custom' && (
        <div className="flex flex-wrap items-center gap-1.5 text-sm">
          <CalendarRange className="size-4 text-muted-foreground" />
          <Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="h-8 w-38" aria-label="Date de début" />
          <span className="text-muted-foreground">au</span>
          <Input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="h-8 w-38" aria-label="Date de fin" />
          <Button size="sm" disabled={!customValid} onClick={() => onChange({ period: 'custom', from, to })}>Appliquer</Button>
          {from && to && from > to && <span className="text-xs text-destructive">La date de début doit précéder la date de fin</span>}
        </div>
      )}
    </div>
  );
}

/** Paramètres d'API correspondant au filtre (la période personnalisée exige ses deux dates). */
export function periodParams(v: PeriodValue) {
  return v.period === 'custom' ? { period: 'custom', from: v.from, to: v.to } : { period: v.period };
}
export const periodReady = (v: PeriodValue) => v.period !== 'custom' || !!(v.from && v.to);
