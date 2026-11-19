import { CircleAlert, CircleCheck, OctagonX, TriangleAlert } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { cn } from '@/lib/utils';
import { STOCK_STATE_LABELS, type StockState } from '@/types/stock';

const STYLES: Record<StockState, { className: string; Icon: typeof CircleCheck }> = {
  RUPTURE: { className: 'bg-destructive text-white', Icon: OctagonX },
  CRITIQUE: { className: 'bg-destructive/15 text-destructive', Icon: CircleAlert },
  FAIBLE: { className: 'bg-warning/20 text-warning-foreground dark:text-warning', Icon: TriangleAlert },
  NORMAL: { className: 'bg-success/15 text-success', Icon: CircleCheck },
};

/** État du stock : rouge (rupture, critique), orange (faible), vert (normal). */
export function StockStateBadge({ state, className }: { state: StockState; className?: string }) {
  const { className: style, Icon } = STYLES[state];
  return (
    <Badge className={cn(style, className)}>
      <Icon /> {STOCK_STATE_LABELS[state]}
    </Badge>
  );
}
