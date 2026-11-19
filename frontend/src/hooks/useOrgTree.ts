import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import { api } from '@/lib/api';
import type { TreeDepartment } from '@/types/organization';

/**
 * Arborescence Département > Direction > Unité > Service, partagée par tous les
 * formulaires et filtres. Mise en cache ; `invalidateOrgTree()` après chaque modification.
 */
let version = 0;
const listeners = new Set<() => void>();
const cache = new Map<string, Promise<TreeDepartment[]>>();

export function invalidateOrgTree() {
  cache.clear();
  version++;
  listeners.forEach((l) => l());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function fetchTree(activeOnly: boolean) {
  const key = String(activeOnly);
  if (!cache.has(key)) {
    const p = api
      .get<{ data: TreeDepartment[] }>('/organization/tree', { params: { activeOnly } })
      .then((r) => r.data.data)
      .catch((e) => {
        cache.delete(key);
        throw e;
      });
    cache.set(key, p);
  }
  return cache.get(key)!;
}

export function useOrgTree(activeOnly = true) {
  const v = useSyncExternalStore(subscribe, () => version);
  const [tree, setTree] = useState<TreeDepartment[] | null>(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    let alive = true;
    fetchTree(activeOnly)
      .then((t) => alive && (setTree(t), setError(false)))
      .catch(() => alive && setError(true));
    return () => {
      alive = false;
    };
  }, [activeOnly, v]);

  const reload = useCallback(() => invalidateOrgTree(), []);
  return { tree, loading: !tree && !error, error, reload };
}
