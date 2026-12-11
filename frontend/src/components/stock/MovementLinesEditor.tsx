import { PackagePlus, Trash2, TriangleAlert } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { cn } from '@/lib/utils';
import { fmtMoney, type StockDirection } from '@/types/movements';
import { atLocation, inventoryGap, lineProblem, parseQty, type EditableLine, type LinesMode } from '@/lib/lines';
import type { Article } from '@/types/stock';
import { ArticlePicker } from './ArticlePicker';

interface Props {
  mode: LinesMode;
  lines: EditableLine[];
  onChange: (lines: EditableLine[]) => void;
  error?: string;
  /** Erreurs par article renvoyées par l'API (ex. stock insuffisant) */
  lineErrors?: Record<string, string>;
  /** Mode inventaire (régularisation) : saisie de la quantité comptée */
  inventory?: boolean;
  /** Stock des articles dans l'emplacement choisi (sinon : stock total) */
  locationStock?: Map<string, number> | null;
  /** Reprise d'historique : le stock actuel reste inchangé */
  historical?: boolean;
  locationName?: string;
}

export function MovementLinesEditor({ mode, lines: stored, onChange, error, lineErrors = {}, inventory = false, locationStock, locationName, historical = false }: Props) {
  // Affichage et contrôles vus depuis l'emplacement choisi ; les lignes gardent l'article d'origine
  const lines = atLocation(stored, locationStock);
  const original = new Map(stored.map((l) => [l.article.id, l.article]));
  const emit = (next: EditableLine[]) => onChange(next.map((l) => ({ ...l, article: original.get(l.article.id) ?? l.article })));
  const update = (i: number, patch: Partial<EditableLine>) => emit(lines.map((l, idx) => (idx === i ? { ...l, ...patch } : l)));
  const remove = (i: number) => emit(lines.filter((_, idx) => idx !== i));
  const add = (a: Article) =>
    onChange([...stored, { article: a, quantity: '1', unitPrice: '', direction: mode === 'entry' ? 'ENTRANT' : 'SORTANT', counted: '' }]);

  const effective = (l: EditableLine) => {
    if (!inventory) return { q: parseQty(l.quantity) || 0, out: mode === 'exit' || (mode === 'adjustment' && l.direction === 'SORTANT') };
    const gap = inventoryGap(l);
    return { q: Number.isNaN(gap) ? 0 : Math.abs(gap), out: gap < 0 };
  };

  const totalQty = lines.reduce((s, l) => s + effective(l).q, 0);
  const totalValue = lines.reduce((s, l) => {
    const p = Number(l.unitPrice.replace(',', '.'));
    return s + (l.unitPrice.trim() && !Number.isNaN(p) ? p * (parseQty(l.quantity) || 0) : 0);
  }, 0);

  return (
    <div className="space-y-3">
      <ArticlePicker onSelect={add} excludeIds={lines.map((l) => l.article.id)} />

      <div className={cn('overflow-x-auto rounded-md border', error && 'border-destructive')}>
        <Table>
          <TableHeader>
            <TableRow className="bg-muted/40 hover:bg-muted/40">
              <TableHead className="pl-3">Article</TableHead>
              <TableHead className="text-right">{inventory ? 'Stock théorique' : 'Disponible'}{locationName && <div className="text-[11px] font-normal text-muted-foreground">à {locationName}</div>}</TableHead>
              {inventory ? (
                <>
                  <TableHead className="w-28 text-right">Compté</TableHead>
                  <TableHead className="text-right">Écart</TableHead>
                </>
              ) : (
                <>
                  {mode === 'adjustment' && <TableHead className="w-36">Sens</TableHead>}
                  <TableHead className="w-28 text-right">Quantité</TableHead>
                  {mode === 'entry' && <TableHead className="w-32 text-right">Prix unitaire</TableHead>}
                  {mode === 'entry' && <TableHead className="text-right">Montant</TableHead>}
                </>
              )}
              <TableHead className="text-right">Stock après</TableHead>
              <TableHead className="w-10 pr-3"><span className="sr-only">Retirer</span></TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {lines.map((l, i) => {
              const { q, out } = effective(l);
              const after = historical ? l.article.quantity : inventory && Number.isInteger(parseQty(l.counted)) ? parseQty(l.counted) : l.article.quantity + (out ? -q : q);
              const problem = lineErrors[l.article.id] ?? lineProblem(l, mode, inventory, historical);
              const price = Number(l.unitPrice.replace(',', '.'));
              const gap = inventoryGap(l);
              return (
                <TableRow key={l.article.id} className={cn(problem && 'bg-destructive/5')}>
                  <TableCell className="pl-3">
                    <div className="text-sm font-medium">{l.article.designation}</div>
                    {problem && <div role="alert" className="mt-0.5 flex items-center gap-1 text-xs text-destructive"><TriangleAlert className="size-3" /> {problem}</div>}
                  </TableCell>
                  <TableCell className="text-right text-sm tabular-nums">
                    {l.article.quantity} <span className="text-xs text-muted-foreground">{l.article.unitOfMeasure.abbreviation}</span>
                  </TableCell>
                  {inventory ? (
                    <>
                      <TableCell>
                        <Input
                          value={l.counted ?? ''}
                          onChange={(e) => update(i, { counted: e.target.value.replace(/[^\d]/g, '') })}
                          inputMode="numeric"
                          className="h-8 text-right tabular-nums"
                          aria-label={`Quantité comptée pour ${l.article.designation}`}
                          aria-invalid={!!problem}
                        />
                      </TableCell>
                      <TableCell className={cn('text-right font-medium tabular-nums', gap > 0 ? 'text-success' : gap < 0 ? 'text-destructive' : 'text-muted-foreground')}>
                        {Number.isNaN(gap) ? '—' : gap > 0 ? `+${gap}` : gap === 0 ? '0' : `−${-gap}`}
                      </TableCell>
                    </>
                  ) : (
                    <>
                      {mode === 'adjustment' && (
                        <TableCell>
                          <Select value={l.direction} onValueChange={(v) => update(i, { direction: v as StockDirection })}>
                            <SelectTrigger size="sm" className="w-full" aria-label={`Sens pour ${l.article.designation}`}><SelectValue /></SelectTrigger>
                            <SelectContent>
                              <SelectItem value="ENTRANT">Ajout (+)</SelectItem>
                              <SelectItem value="SORTANT">Retrait (−)</SelectItem>
                            </SelectContent>
                          </Select>
                        </TableCell>
                      )}
                      <TableCell>
                        <Input
                          value={l.quantity}
                          onChange={(e) => update(i, { quantity: e.target.value.replace(/[^\d]/g, '') })}
                          inputMode="numeric"
                          className="h-8 text-right tabular-nums"
                          aria-label={`Quantité pour ${l.article.designation}`}
                          aria-invalid={!!problem}
                        />
                      </TableCell>
                      {mode === 'entry' && (
                        <TableCell>
                          <Input
                            value={l.unitPrice}
                            onChange={(e) => update(i, { unitPrice: e.target.value.replace(/[^\d.,]/g, '') })}
                            inputMode="decimal"
                            placeholder="Facultatif"
                            className="h-8 text-right tabular-nums"
                            aria-label={`Prix unitaire pour ${l.article.designation}`}
                          />
                        </TableCell>
                      )}
                      {mode === 'entry' && (
                        <TableCell className="text-right text-sm tabular-nums">{l.unitPrice.trim() && !Number.isNaN(price) ? fmtMoney(price * q) : '—'}</TableCell>
                      )}
                    </>
                  )}
                  <TableCell className={cn('text-right text-sm font-medium tabular-nums', after < 0 ? 'text-destructive' : out ? '' : 'text-success')}>{after}</TableCell>
                  <TableCell className="pr-3">
                    <Button type="button" variant="ghost" size="icon" onClick={() => remove(i)} aria-label={`Retirer ${l.article.designation}`}>
                      <Trash2 className="text-muted-foreground" />
                    </Button>
                  </TableCell>
                </TableRow>
              );
            })}
            {lines.length === 0 && (
              <TableRow>
                <TableCell colSpan={8} className="py-8 text-center text-sm text-muted-foreground">
                  <PackagePlus className="mx-auto mb-1 size-6" /> Recherchez un article ci-dessus pour l'ajouter au bon
                </TableCell>
              </TableRow>
            )}
          </TableBody>
          {lines.length > 0 && (
            <TableFooter>
              <TableRow>
                <TableCell className="pl-3 font-medium">{lines.length} article(s)</TableCell>
                <TableCell />
                {inventory ? (
                  <>
                    <TableCell />
                    <TableCell className="text-right font-semibold tabular-nums">{totalQty} unité(s) d'écart</TableCell>
                  </>
                ) : (
                  <>
                    {mode === 'adjustment' && <TableCell />}
                    <TableCell className="text-right font-semibold tabular-nums">{totalQty}</TableCell>
                    {mode === 'entry' && <TableCell />}
                    {mode === 'entry' && <TableCell className="text-right font-semibold tabular-nums">{totalValue ? fmtMoney(totalValue) : '—'}</TableCell>}
                  </>
                )}
                <TableCell colSpan={2} />
              </TableRow>
            </TableFooter>
          )}
        </Table>
      </div>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    </div>
  );
}

export { inventoryGap, lineProblem, parseQty, toApiLines, type EditableLine, type LinesMode } from '@/lib/lines';
