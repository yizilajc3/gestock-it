import { NavLink, useLocation } from 'react-router-dom';
import { tabGroupOf, tabPermission } from '@/config/navigation';
import { useAuth } from '@/contexts/AuthContext';
import { cn } from '@/lib/utils';

/**
 * Onglets des pages regroupées sous une seule entrée de menu (référentiels, structure,
 * alertes, consommations, audit, paramètres). Chaque onglet garde sa propre adresse.
 */
export function PageTabs() {
  const { pathname } = useLocation();
  const { can } = useAuth();
  const group = tabGroupOf(pathname);
  const tabs = group?.tabs.filter((t) => can(tabPermission(t.path))) ?? [];
  if (!group || tabs.length < 2) return null;

  return (
    <nav aria-label={group.label} className="-mt-1 mb-4 overflow-x-auto border-b print:hidden">
      <ul className="flex min-w-max gap-1">
        {tabs.map((t) => (
          <li key={t.path}>
            <NavLink
              to={t.path}
              className={({ isActive }) => cn(
                '-mb-px inline-block border-b-2 px-3 py-2 text-sm whitespace-nowrap transition-colors',
                isActive ? 'border-primary font-medium text-foreground' : 'border-transparent text-muted-foreground hover:text-foreground',
              )}
            >
              {t.label}
            </NavLink>
          </li>
        ))}
      </ul>
    </nav>
  );
}
