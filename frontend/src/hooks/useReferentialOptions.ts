import { useEffect, useState } from 'react';
import { api } from '@/lib/api';
import type { ReferentialOptions } from '@/types/stock';

/** Référentiels actifs (catégories, marques, unités, fournisseurs, emplacements) pour formulaires et filtres. */
export function useReferentialOptions(enabled = true) {
  const [options, setOptions] = useState<ReferentialOptions | null>(null);
  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    api
      .get<{ data: ReferentialOptions }>('/referentials/options')
      .then((r) => alive && setOptions(r.data.data))
      .catch(() => alive && setOptions({ categories: [], brands: [], unitsOfMeasure: [], suppliers: [], storageLocations: [] }));
    return () => {
      alive = false;
    };
  }, [enabled]);
  return options;
}
