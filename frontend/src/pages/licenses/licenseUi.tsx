import { cn } from '@/lib/utils';
import type { License } from '@/types/licenses';

export const frDay = (ymd: string | null) => (ymd ? ymd.split('-').reverse().join('/') : '—');
export const money = (n: number | null) => (n === null ? '—' : n.toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }));

/** Badge d'échéance : perpétuelle, en cours, à renouveler, expirée. */
export function ExpiryBadge({ license, className }: { license: Pick<License, 'expiryState' | 'expiryDate' | 'daysLeft'>; className?: string }) {
  const l = license;
  const map = {
    PERPETUELLE: { text: 'Perpétuelle', cls: 'bg-muted text-muted-foreground' },
    EN_COURS: { text: `Jusqu'au ${frDay(l.expiryDate)}`, cls: 'bg-success/12 text-success' },
    PROCHE: { text: l.daysLeft === 0 ? "Expire aujourd'hui" : `Expire dans ${l.daysLeft} j`, cls: 'bg-warning/15 text-warning' },
    EXPIREE: { text: `Expirée depuis ${-(l.daysLeft ?? 0)} j`, cls: 'bg-destructive/12 text-destructive' },
  }[l.expiryState];
  return <span className={cn('inline-flex items-center rounded-md px-2 py-0.5 text-xs font-medium whitespace-nowrap', map.cls, className)}>{map.text}</span>;
}

/** Jauge des postes attribués. */
export function SeatsGauge({ used, total, className }: { used: number; total: number; className?: string }) {
  const pct = total ? Math.min(100, (used * 100) / total) : 0;
  return (
    <div className={cn('flex items-center gap-2', className)}>
      <div className="h-2 min-w-16 flex-1 overflow-hidden rounded-full bg-muted" role="img" aria-label={`${used} postes attribués sur ${total}`}>
        <div className={cn('h-full rounded-full', used >= total ? 'bg-warning' : 'bg-primary')} style={{ width: `${pct}%` }} />
      </div>
      <span className="shrink-0 text-xs tabular-nums text-muted-foreground">{used} / {total}</span>
    </div>
  );
}
