import { useEffect, useRef, useState } from 'react';
import { Loader2, PackageSearch, Search } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { useDebounce } from '@/hooks/useDebounce';
import { api } from '@/lib/api';
import { cn } from '@/lib/utils';
import type { Article } from '@/types/stock';
import { StockStateBadge } from './StockStateBadge';

interface Props {
  onSelect: (article: Article) => void;
  /** Articles déjà présents dans le bon (affichés comme indisponibles) */
  excludeIds?: string[];
  placeholder?: string;
  autoFocus?: boolean;
}

/** Recherche d'article (code, désignation, référence, marque) avec stock disponible. */
export function ArticlePicker({ onSelect, excludeIds = [], placeholder = 'Rechercher un article à ajouter (code, désignation, marque)...', autoFocus }: Props) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<Article[]>([]);
  const [loading, setLoading] = useState(false);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const debounced = useDebounce(query.trim(), 250);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!debounced) {
      setResults([]);
      return;
    }
    let alive = true;
    setLoading(true);
    api
      .get<{ data: Article[] }>('/articles/lookup', { params: { q: debounced } })
      .then((r) => alive && (setResults(r.data.data), setActive(0)))
      .catch(() => alive && setResults([]))
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [debounced]);

  function choose(a: Article) {
    if (excludeIds.includes(a.id)) return;
    onSelect(a);
    setQuery('');
    setResults([]);
    inputRef.current?.focus();
  }

  function onKeyDown(e: React.KeyboardEvent) {
    if (!results.length) return;
    if (e.key === 'ArrowDown') { e.preventDefault(); setActive((i) => (i + 1) % results.length); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive((i) => (i - 1 + results.length) % results.length); }
    else if (e.key === 'Enter') { e.preventDefault(); choose(results[active]); }
    else if (e.key === 'Escape') setOpen(false);
  }

  return (
    <div className="relative">
      <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
      <Input
        ref={inputRef}
        value={query}
        autoFocus={autoFocus}
        onChange={(e) => { setQuery(e.target.value); setOpen(true); }}
        onFocus={() => setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        onKeyDown={onKeyDown}
        placeholder={placeholder}
        aria-label="Rechercher un article"
        className="h-10 pl-8"
      />
      {loading && <Loader2 className="absolute top-1/2 right-2.5 size-4 -translate-y-1/2 animate-spin text-muted-foreground" />}
      {open && debounced && !loading && (
        <div className="absolute top-full right-0 left-0 z-50 mt-1 max-h-80 overflow-y-auto rounded-md border bg-popover shadow-lg">
          {results.length === 0 ? (
            <div className="flex items-center gap-2 px-3 py-3 text-sm text-muted-foreground"><PackageSearch className="size-4" /> Aucun article actif trouvé</div>
          ) : (
            <ul role="listbox">
              {results.map((a, i) => {
                const taken = excludeIds.includes(a.id);
                return (
                  <li key={a.id}>
                    <button
                      type="button"
                      disabled={taken}
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => choose(a)}
                      onMouseEnter={() => setActive(i)}
                      className={cn('flex w-full items-center gap-3 px-3 py-2 text-left disabled:opacity-50', i === active && 'bg-accent')}
                    >
                      <span className="w-20 shrink-0 font-mono text-xs">{a.code}</span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-medium">{a.designation}</span>
                        <span className="block truncate text-xs text-muted-foreground">
                          {[a.brand?.name, a.reference, a.category.name].filter(Boolean).join(' · ')}
                          {taken && ' · déjà dans le bon'}
                        </span>
                      </span>
                      <span className="shrink-0 text-right">
                        <span className="block text-sm font-semibold tabular-nums">{a.quantity} <span className="text-xs font-normal text-muted-foreground">{a.unitOfMeasure.abbreviation}</span></span>
                        <StockStateBadge state={a.stockState} className="mt-0.5 text-[10px]" />
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
