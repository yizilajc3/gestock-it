import { History } from 'lucide-react';
import { cn } from '@/lib/utils';

/**
 * Reprise d'historique : bon d'avant la mise en service de l'application, saisi avec sa
 * vraie date. Le stock actuel ne change pas ; le stock de départ de l'article est recalculé.
 */
export function HistoricalToggle({ checked, onChange, kind, disabled }: {
  checked: boolean;
  onChange: (v: boolean) => void;
  kind: 'entry' | 'exit';
  disabled?: boolean;
}) {
  return (
    <label className={cn('flex cursor-pointer gap-3 rounded-md border p-3 text-sm', checked && 'border-primary bg-primary/5', disabled && 'cursor-not-allowed opacity-60')}>
      <input type="checkbox" className="mt-0.5 size-4 shrink-0 accent-[var(--primary)]" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
      <span className="space-y-1">
        <span className="flex items-center gap-1.5 font-medium"><History className="size-4" /> Reprise d&apos;historique</span>
        <span className="block text-xs text-muted-foreground">
          {kind === 'entry' ? 'Entrée' : 'Sortie'} faite avant la mise en service de l&apos;application. Saisissez sa vraie date : le stock actuel
          ne change pas, le stock de départ de l&apos;article est recalculé. Conseil : saisissez d&apos;abord les sorties, puis les entrées.
        </span>
      </span>
    </label>
  );
}
