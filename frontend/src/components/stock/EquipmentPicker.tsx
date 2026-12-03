import { useEffect, useState } from 'react';
import { Laptop, Loader2, Search, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useDebounce } from '@/hooks/useDebounce';
import { api } from '@/lib/api';
import type { EquipmentAssignment } from '@/types/equipment';

export interface PickedEquipment { id: string; label: string; detail: string }

const labelOf = (e: EquipmentAssignment) => e.inventoryNumber || e.serialNumber || e.article.designation;

/** Recherche d'un équipement en service dans le registre (n° d'inventaire, n° de série, article, agent). */
export function EquipmentPicker({ value, onChange }: { value: PickedEquipment | null; onChange: (e: PickedEquipment | null) => void }) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<EquipmentAssignment[]>([]);
  const [loading, setLoading] = useState(false);
  const debounced = useDebounce(query.trim(), 250);

  useEffect(() => {
    if (!debounced) { setResults([]); return; }
    let alive = true;
    setLoading(true);
    api.get<{ data: EquipmentAssignment[] }>('/equipment', { params: { search: debounced, status: 'AFFECTE', pageSize: 8 } })
      .then((r) => alive && setResults(r.data.data))
      .catch(() => alive && setResults([]))
      .finally(() => alive && setLoading(false));
    return () => { alive = false; };
  }, [debounced]);

  if (value) {
    return (
      <div className="flex items-center gap-3 rounded-lg border bg-muted/40 p-2.5">
        <Laptop className="size-4 shrink-0 text-muted-foreground" />
        <div className="min-w-0 flex-1">
          <div className="truncate text-sm font-medium">{value.label}</div>
          <div className="truncate text-xs text-muted-foreground">{value.detail}</div>
        </div>
        <Button variant="ghost" size="icon" className="size-7" aria-label="Changer d'équipement" onClick={() => onChange(null)}><X /></Button>
      </div>
    );
  }
  return (
    <div className="space-y-1.5">
      <div className="relative">
        <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="N° d'inventaire, n° de série, article ou agent…" className="pl-8" aria-label="Rechercher un équipement" />
        {loading && <Loader2 className="absolute top-1/2 right-2.5 size-4 -translate-y-1/2 animate-spin text-muted-foreground" />}
      </div>
      {results.length > 0 && (
        <ul className="max-h-56 overflow-y-auto rounded-lg border">
          {results.map((e) => (
            <li key={e.id}>
              <button
                type="button"
                className="w-full px-3 py-2 text-left text-sm hover:bg-muted"
                onClick={() => onChange({ id: e.id, label: labelOf(e), detail: `${e.article.designation} · ${e.targetLabel}` })}
              >
                <span className="font-medium">{labelOf(e)}</span>
                <span className="block text-xs text-muted-foreground">{e.article.designation} · {e.targetLabel}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {debounced && !loading && !results.length && <p className="text-xs text-muted-foreground">Aucun équipement en service ne correspond.</p>}
    </div>
  );
}
