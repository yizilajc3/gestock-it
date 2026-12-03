import { useEffect, useMemo, useState } from 'react';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { api } from '@/lib/api';

const ANY = '__any__';

interface Props {
  id?: string;
  value: string;
  onChange: (id: string) => void;
  locations: { id: string; name: string; isDefault?: boolean }[] | undefined;
  /** Libellé de l'option vide (ex. « Emplacement de chaque article ») ; absent = choix obligatoire */
  emptyLabel?: string;
  /** Emplacements à ne pas proposer (ex. l'origine d'un transfert) */
  excludeIds?: string[];
  invalid?: boolean;
}

/** Choix d'un emplacement de stockage actif. */
export function LocationSelect({ id, value, onChange, locations, emptyLabel, excludeIds = [], invalid }: Props) {
  return (
    <Select value={value || (emptyLabel ? ANY : '')} onValueChange={(v) => onChange(v === ANY ? '' : v)}>
      <SelectTrigger id={id} className="w-full" aria-invalid={invalid}>
        <SelectValue placeholder="Choisir un emplacement" />
      </SelectTrigger>
      <SelectContent>
        {emptyLabel && <SelectItem value={ANY}>{emptyLabel}</SelectItem>}
        {(locations ?? []).filter((l) => !excludeIds.includes(l.id)).map((l) => (
          <SelectItem key={l.id} value={l.id}>{l.name}{l.isDefault ? ' (par défaut)' : ''}</SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

/**
 * Quantités des articles dans un emplacement (null si aucun emplacement choisi).
 * Simple confort de saisie : l'API refait le contrôle sous verrou.
 */
export function useLocationStock(locationId: string, articleIds: string[]) {
  const [stock, setStock] = useState<Map<string, number> | null>(null);
  const key = useMemo(() => [...articleIds].sort().join(','), [articleIds]);
  useEffect(() => {
    if (!locationId) { setStock(null); return; }
    if (!key) { setStock(new Map()); return; }
    let alive = true;
    api
      .get<{ data: Record<string, number> }>('/stock/location-quantities', { params: { locationId, articleIds: key } })
      .then((r) => alive && setStock(new Map(Object.entries(r.data.data))))
      .catch(() => alive && setStock(null));
    return () => { alive = false; };
  }, [locationId, key]);
  return stock;
}
