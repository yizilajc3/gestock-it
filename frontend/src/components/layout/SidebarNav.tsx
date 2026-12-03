import { useEffect, useMemo, useState } from 'react';
import { Link, NavLink, useLocation } from 'react-router-dom';
import { ChevronRight, PackageOpen, type LucideIcon } from 'lucide-react';
import { MENU_ALIASES, menu, tabPermission } from '@/config/navigation';
import { useAuth } from '@/contexts/AuthContext';
import { useBudget } from '@/contexts/BudgetContext';
import { BUDGET_INFO, BUDGET_TONE } from '@/lib/budget';
import { cn } from '@/lib/utils';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';

interface SidebarNavProps {
  collapsed?: boolean;
  onNavigate?: () => void;
}

const STORAGE_KEY = 'gestock.menu.open';
function readOpen(): string[] {
  try { return JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '[]') as string[]; } catch { return []; }
}
function writeOpen(titles: string[]) {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(titles)); } catch { /* stockage indisponible : sans mémorisation */ }
}

const under = (pathname: string, path: string) => (path === '/' ? pathname === '/' : pathname === path || pathname.startsWith(`${path}/`));

/** Entrée de menu affichable pour l'utilisateur : cible, libellé, icône, état actif. */
interface VisibleEntry { key: string; to: string; label: string; icon: LucideIcon; active: boolean }

/**
 * Menu latéral : 7 sections repliables. La section de la page en cours s'ouvre d'elle-même ;
 * les autres restent comme l'utilisateur les a laissées (mémorisé dans le navigateur).
 */
export function SidebarNav({ collapsed = false, onNavigate }: SidebarNavProps) {
  const { can } = useAuth();
  const { budget } = useBudget();
  const location = useLocation();
  // Une page retirée du menu surligne l'entrée qui la remplace
  const pathname = MENU_ALIASES[location.pathname] ?? location.pathname;

  // Seules les entrées autorisées sont affichées ; un groupe mène à son premier onglet autorisé
  const sections = useMemo(() => menu
    .map((s) => ({
      title: s.title,
      entries: s.entries.flatMap((e): VisibleEntry[] => {
        if (e.kind === 'page') {
          return can(e.item.permission) ? [{ key: e.item.path, to: e.item.path, label: e.item.label, icon: e.item.icon, active: under(pathname, e.item.path) }] : [];
        }
        const tabs = e.group.tabs.filter((t) => can(tabPermission(t.path)));
        if (!tabs.length) return [];
        return [{ key: e.group.label, to: tabs[0].path, label: e.group.label, icon: e.group.icon, active: tabs.some((t) => under(pathname, t.path)) }];
      }),
    }))
    .filter((s) => s.entries.length > 0), [can, pathname]);

  const current = sections.find((s) => s.entries.some((e) => e.active))?.title;
  const [open, setOpen] = useState<string[]>(readOpen);
  useEffect(() => {
    if (current && !open.includes(current)) setOpen((o) => { const n = [...o, current]; writeOpen(n); return n; });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [current]);
  const toggle = (title: string) => setOpen((o) => { const n = o.includes(title) ? o.filter((t) => t !== title) : [...o, title]; writeOpen(n); return n; });

  const renderEntry = (e: VisibleEntry) => {
    const link = (
      <Link
        to={e.to}
        onClick={onNavigate}
        aria-current={e.active ? 'page' : undefined}
        className={cn(
          'flex items-center gap-2.5 rounded-md px-2 py-1.5 text-[13px] transition-colors',
          'hover:bg-sidebar-accent hover:text-sidebar-accent-foreground',
          'focus-visible:outline-2 focus-visible:outline-sidebar-ring',
          collapsed && 'justify-center px-0 py-2',
          e.active
            ? 'bg-sidebar-primary text-sidebar-primary-foreground hover:bg-sidebar-primary hover:text-sidebar-primary-foreground'
            : 'text-sidebar-foreground/85',
        )}
      >
        <e.icon className="size-4 shrink-0" />
        {!collapsed && <span className="truncate">{e.label}</span>}
      </Link>
    );
    return (
      <li key={e.key}>
        {collapsed ? (
          <Tooltip>
            <TooltipTrigger asChild>{link}</TooltipTrigger>
            <TooltipContent side="right">{e.label}</TooltipContent>
          </Tooltip>
        ) : link}
      </li>
    );
  };

  return (
    <div className="flex h-full flex-col bg-sidebar text-sidebar-foreground">
      <div className={cn('flex h-14 shrink-0 items-center gap-2 border-b border-sidebar-border px-4', collapsed && 'justify-center px-0')}>
        <div className="flex size-8 items-center justify-center rounded-md bg-sidebar-primary text-sidebar-primary-foreground">
          <PackageOpen className="size-4.5" />
        </div>
        {!collapsed && (
          <div className="leading-tight">
            <div className="text-sm font-semibold tracking-wide">GESTOCK IT</div>
            <div className="text-[11px] text-sidebar-muted">Gestion de stock informatique</div>
          </div>
        )}
      </div>

      {budget && (
        <NavLink
          to="/espace"
          onClick={onNavigate}
          title="Changer d'espace"
          className={cn('mx-2 mt-3 flex items-center gap-2 rounded-md px-2 py-2 text-xs font-semibold', BUDGET_TONE[budget].solid, collapsed && 'justify-center px-0')}
        >
          <span className="rounded bg-white/20 px-1.5 py-0.5 tracking-wide">{BUDGET_INFO[budget].code}</span>
          {!collapsed && <span className="truncate">{BUDGET_INFO[budget].label}</span>}
        </NavLink>
      )}

      <nav className="flex-1 overflow-y-auto px-2 py-3" aria-label="Menu principal">
        {sections.map((section, i) => {
          // Menu réduit à des icônes : toutes les entrées, séparées par section
          if (collapsed) {
            return (
              <div key={section.title ?? i}>
                {i > 0 && <div className="mx-2 my-2 border-t border-sidebar-border" />}
                <ul className="space-y-0.5">{section.entries.map(renderEntry)}</ul>
              </div>
            );
          }
          if (!section.title) return <ul key={i} className="mb-2 space-y-0.5">{section.entries.map(renderEntry)}</ul>;
          const isOpen = open.includes(section.title) || section.title === current;
          const id = `menu-${section.title}`;
          return (
            <div key={section.title} className="mb-1">
              <button
                type="button"
                onClick={() => toggle(section.title!)}
                aria-expanded={isOpen}
                aria-controls={id}
                className={cn(
                  'flex w-full items-center gap-1 rounded-md px-2 py-1.5 text-[10.5px] font-semibold tracking-wider uppercase transition-colors',
                  'text-sidebar-muted hover:bg-sidebar-accent hover:text-sidebar-accent-foreground',
                  section.title === current && 'text-sidebar-foreground',
                )}
              >
                <ChevronRight className={cn('size-3.5 shrink-0 transition-transform', isOpen && 'rotate-90')} />
                <span className="truncate">{section.title}</span>
                {!isOpen && <span className="ml-auto text-[10px] font-normal tracking-normal normal-case">{section.entries.length}</span>}
              </button>
              {isOpen && <ul id={id} className="mt-0.5 mb-2 space-y-0.5">{section.entries.map(renderEntry)}</ul>}
            </div>
          );
        })}
      </nav>

      {!collapsed && (
        <div className="shrink-0 border-t border-sidebar-border px-4 py-2 text-[11px] text-sidebar-muted">
          Version 0.1.0
        </div>
      )}
    </div>
  );
}
