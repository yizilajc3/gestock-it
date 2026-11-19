import { useCallback, useState } from 'react';

const KEY = 'gestock.sidebar.collapsed';

function read(): boolean {
  try {
    return localStorage.getItem(KEY) === '1';
  } catch {
    return false;
  }
}

/** État rétracté / déployé du menu latéral, mémorisé dans le navigateur. */
export function useSidebarState() {
  const [collapsed, setCollapsed] = useState<boolean>(read);

  const toggle = useCallback(() => {
    setCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(KEY, next ? '1' : '0');
      } catch {
        /* stockage indisponible : on garde l'état en mémoire */
      }
      return next;
    });
  }, []);

  return { collapsed, toggle };
}
