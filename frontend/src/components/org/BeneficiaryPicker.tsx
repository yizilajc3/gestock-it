import { useEffect, useRef, useState } from 'react';
import { Loader2, Search, UserRound, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useDebounce } from '@/hooks/useDebounce';
import { api } from '@/lib/api';
import { cn } from '@/lib/utils';
import { fullName, type OrgRef } from '@/types/organization';

export interface BeneficiaryLookup {
  id: string;
  matricule: string;
  lastName: string;
  middleName: string | null;
  firstName: string;
  jobTitle: string | null;
  department: OrgRef;
  direction: OrgRef;
  unit: OrgRef;
  service: OrgRef;
}

interface Props {
  value: BeneficiaryLookup | null;
  onChange: (b: BeneficiaryLookup | null) => void;
  invalid?: boolean;
}

/** Recherche d'un bénéficiaire actif (matricule, nom, postnom, prénom) avec son rattachement. */
export function BeneficiaryPicker({ value, onChange, invalid }: Props) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<BeneficiaryLookup[]>([]);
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
      .get<{ data: BeneficiaryLookup[] }>('/beneficiaries/lookup', { params: { q: debounced } })
      .then((r) => alive && (setResults(r.data.data), setActive(0)))
      .catch(() => alive && setResults([]))
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [debounced]);

  if (value) {
    return (
      <div className="flex items-start gap-3 rounded-md border bg-muted/40 p-3">
        <div className="flex size-9 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary"><UserRound className="size-4.5" /></div>
        <div className="min-w-0 flex-1">
          <div className="font-medium">{fullName(value)}</div>
          <div className="text-xs text-muted-foreground">Matricule {value.matricule}{value.jobTitle ? ` · ${value.jobTitle}` : ''}</div>
        </div>
        <Button type="button" variant="ghost" size="icon-sm" onClick={() => { onChange(null); setTimeout(() => inputRef.current?.focus()); }} aria-label="Changer de bénéficiaire">
          <X />
        </Button>
      </div>
    );
  }

  function choose(b: BeneficiaryLookup) {
    onChange(b);
    setQuery('');
    setResults([]);
  }

  return (
    <div className="relative">
      <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
      <Input
        ref={inputRef}
        value={query}
        onChange={(e) => { setQuery(e.target.value); setOpen(true); }}
        onFocus={() => setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        onKeyDown={(e) => {
          if (!results.length) return;
          if (e.key === 'ArrowDown') { e.preventDefault(); setActive((i) => (i + 1) % results.length); }
          else if (e.key === 'ArrowUp') { e.preventDefault(); setActive((i) => (i - 1 + results.length) % results.length); }
          else if (e.key === 'Enter') { e.preventDefault(); choose(results[active]); }
        }}
        placeholder="Matricule, nom, postnom ou prénom..."
        aria-label="Rechercher un bénéficiaire"
        aria-invalid={invalid}
        className="h-10 pl-8"
      />
      {loading && <Loader2 className="absolute top-1/2 right-2.5 size-4 -translate-y-1/2 animate-spin text-muted-foreground" />}
      {open && debounced && !loading && (
        <div className="absolute top-full right-0 left-0 z-50 mt-1 max-h-72 overflow-y-auto rounded-md border bg-popover shadow-lg">
          {results.length === 0 ? (
            <div className="px-3 py-3 text-sm text-muted-foreground">Aucun bénéficiaire actif trouvé</div>
          ) : (
            <ul role="listbox">
              {results.map((b, i) => (
                <li key={b.id}>
                  <button
                    type="button"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => choose(b)}
                    onMouseEnter={() => setActive(i)}
                    className={cn('w-full px-3 py-2 text-left', i === active && 'bg-accent')}
                  >
                    <div className="text-sm font-medium">{fullName(b)} <span className="font-mono text-xs font-normal text-muted-foreground">{b.matricule}</span></div>
                    <div className="truncate text-xs text-muted-foreground">{b.service.name} · {b.unit.name} · {b.department.name}</div>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
