import { ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import type { PageMeta } from '@/types/auth';

interface Props {
  meta: PageMeta;
  onPageChange: (page: number) => void;
  onPageSizeChange?: (size: number) => void;
}

/** Pagination des tableaux (pilotée par l'API). */
export function DataPagination({ meta, onPageChange, onPageSizeChange }: Props) {
  const from = meta.total === 0 ? 0 : (meta.page - 1) * meta.pageSize + 1;
  const to = Math.min(meta.page * meta.pageSize, meta.total);

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-t px-4 py-3 text-sm">
      <span className="text-muted-foreground">
        {meta.total === 0 ? 'Aucun résultat' : `${from}–${to} sur ${meta.total}`}
      </span>
      <div className="flex items-center gap-3">
        {onPageSizeChange && (
          <div className="hidden items-center gap-2 sm:flex">
            <span className="text-muted-foreground">Lignes</span>
            <Select value={String(meta.pageSize)} onValueChange={(v) => onPageSizeChange(Number(v))}>
              <SelectTrigger size="sm" className="w-18" aria-label="Lignes par page"><SelectValue /></SelectTrigger>
              <SelectContent>
                {[10, 20, 50, 100].map((n) => <SelectItem key={n} value={String(n)}>{n}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
        )}
        <span className="text-muted-foreground tabular-nums">Page {meta.page} / {meta.totalPages}</span>
        <div className="flex gap-1">
          <Button variant="outline" size="icon-sm" onClick={() => onPageChange(1)} disabled={meta.page <= 1} aria-label="Première page"><ChevronsLeft /></Button>
          <Button variant="outline" size="icon-sm" onClick={() => onPageChange(meta.page - 1)} disabled={meta.page <= 1} aria-label="Page précédente"><ChevronLeft /></Button>
          <Button variant="outline" size="icon-sm" onClick={() => onPageChange(meta.page + 1)} disabled={meta.page >= meta.totalPages} aria-label="Page suivante"><ChevronRight /></Button>
          <Button variant="outline" size="icon-sm" onClick={() => onPageChange(meta.totalPages)} disabled={meta.page >= meta.totalPages} aria-label="Dernière page"><ChevronsRight /></Button>
        </div>
      </div>
    </div>
  );
}
