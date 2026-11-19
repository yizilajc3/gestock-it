import { PackagePlus, Trash2, TriangleAlert } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { cn } from '@/lib/utils';
import { fmtMoney, type StockDirection } from '@/types/movements';
import type { Article } from '@/types/stock';
import { ArticlePicker } from './ArticlePicker';

export interface EditableLine {
  article: Article;
  quantity: string;
  unitPrice: string;
  direction: StockDirection;
  /** Inventaire : quantité physiquement comptée (l'écart donne le sens et la quantité) */
  counted?: string;
}

export type LinesMode = 'entry' | 'exit' | 'adjustment';

interface Props {
  mode: LinesMode;
  lines: EditableLine[];
  onChange: (lines: EditableLine[]) => void;
  error?: string;
  /** Erreurs par article renvoyées par l'API (ex. stock insuffisant) */
  lineErrors?: Record<string, string>;
  /** Mode inventaire (régularisation) : saisie de la quantité comptée */
  inventory?: boolean;
}

export const parseQty = (v: string | undefined) => (v !== undefined && /^\d+$/.test(v.trim()) ? Number(v) : NaN);

/** Écart d'inventaire : compté − disponible (positif = ajout, négatif = retrait). */
export const inventoryGap = (l: EditableLine) => parseQty(l.counted) - l.article.quantity;

/** Contrôle local d'une ligne (l'API refait TOUJOURS le contrôle sous verrou). */
export function lineProblem(l: EditableLine, mode: LinesMode, inventory = false): string | null {
  if (inventory) {
    const c = parseQty(l.counted);
    if (!Number.isInteger(c)) return 'Quantité comptée requise (entier ≥ 0)';
    if (c === l.article.quantity) return 'Aucun écart : retirez cette ligne';
    return null;
  }
  const q = parseQty(l.quantity);
  if (!Number.isInteger(q) || q <= 0) return 'Quantité entière > 0 requise';
  const out = mode === 'exit' || (mode === 'adjustment' && l.direction === 'SORTANT');
  if (out && q > l.article.quantity) return `Stock insuffisant (disponible : ${l.article.quantity})`;
  if (mode === 'entry' && l.unitPrice.trim() && !/^\d+([.,]\d{1,2})?$/.test(l.unitPrice.trim())) return 'Prix invalide (2 décimales max.)';
  return null;
}

export function MovementLinesEditor({ mode, lines, onChange, error, lineErrors = {}, inventory = false }: Props) {
  const update = (i: number, patch: Partial<EditableLine>) => onChange(lines.map((l, idx) => (idx === i ? { ...l, ...patch } : l)));
  const remove = (i: number) => onChange(lines.filter((_, idx) => idx !== i));
  const add = (a: Article) =>
    onChange([...lines, { article: a, quantity: '1', unitPrice: '', direction: mode === 'entry' ? 'ENTRANT' : 'SORTANT', counted: '' }]);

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
              <TableHead className="text-right">{inventory ? 'Stock théorique' : 'Disponible'}</TableHead>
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
              const after = inventory && Number.isInteger(parseQty(l.counted)) ? parseQty(l.counted) : l.article.quantity + (out ? -q : q);
              const problem = lineErrors[l.article.id] ?? lineProblem(l, mode, inventory);
              const price = Number(l.unitPrice.replace(',', '.'));
              const gap = inventoryGap(l);
              return (
                <TableRow key={l.article.id} className={cn(problem && 'bg-destructive/5')}>
                  <TableCell className="pl-3">
                    <div className="text-sm font-medium">{l.article.designation}</div>
                    <div className="font-mono text-xs text-muted-foreground">{l.article.code}</div>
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

/** Convertit les lignes éditées au format de l'API. */
export function toApiLines(lines: EditableLine[], mode: LinesMode, inventory = false) {
  return lines.map((l) => {
    if (inventory) {
      const gap = inventoryGap(l);
      return { articleId: l.article.id, quantity: Math.abs(gap), direction: gap > 0 ? 'ENTRANT' : 'SORTANT' };
    }
    return {
      articleId: l.article.id,
      quantity: parseQty(l.quantity),
      ...(mode === 'entry' && l.unitPrice.trim() ? { unitPrice: Number(l.unitPrice.replace(',', '.')) } : {}),
      ...(mode === 'adjustment' ? { direction: l.direction } : {}),
    };
  });
}
