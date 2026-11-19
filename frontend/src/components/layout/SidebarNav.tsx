import { NavLink } from 'react-router-dom';
import { PackageOpen } from 'lucide-react';
import { navigation } from '@/config/navigation';
import { useAuth } from '@/contexts/AuthContext';
import { cn } from '@/lib/utils';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';

interface SidebarNavProps {
  collapsed?: boolean;
  onNavigate?: () => void;
}

/** Contenu du menu latéral (partagé entre la version bureau et le tiroir mobile). */
export function SidebarNav({ collapsed = false, onNavigate }: SidebarNavProps) {
  const { can } = useAuth();
  // Seuls les modules autorisés pour le rôle sont affichés
  const sections = navigation
    .map((s) => ({ ...s, items: s.items.filter((i) => can(i.permission)) }))
    .filter((s) => s.items.length > 0);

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

      <nav className="flex-1 overflow-y-auto px-2 py-3" aria-label="Menu principal">
        {sections.map((section) => (
          <div key={section.title} className="mb-3">
            {!collapsed && section.items.length > 1 && (
              <div className="px-2 pb-1 text-[10.5px] font-semibold uppercase tracking-wider text-sidebar-muted">
                {section.title}
              </div>
            )}
            {collapsed && section.items.length > 1 && <div className="mx-2 my-2 border-t border-sidebar-border" />}
            <ul className="space-y-0.5">
              {section.items.map((item) => {
                const link = (
                  <NavLink
                    to={item.path}
                    end={item.path === '/'}
                    onClick={onNavigate}
                    className={({ isActive }) =>
                      cn(
                        'flex items-center gap-2.5 rounded-md px-2 py-1.5 text-[13px] transition-colors',
                        'hover:bg-sidebar-accent hover:text-sidebar-accent-foreground',
                        'focus-visible:outline-2 focus-visible:outline-sidebar-ring',
                        collapsed && 'justify-center px-0 py-2',
                        isActive
                          ? 'bg-sidebar-primary text-sidebar-primary-foreground hover:bg-sidebar-primary hover:text-sidebar-primary-foreground'
                          : 'text-sidebar-foreground/85',
                      )
                    }
                  >
                    <item.icon className="size-4 shrink-0" />
                    {!collapsed && <span className="truncate">{item.label}</span>}
                  </NavLink>
                );
                return (
                  <li key={item.path + item.label}>
                    {collapsed ? (
                      <Tooltip>
                        <TooltipTrigger asChild>{link}</TooltipTrigger>
                        <TooltipContent side="right">{item.label}</TooltipContent>
                      </Tooltip>
                    ) : (
                      link
                    )}
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </nav>

      {!collapsed && (
        <div className="shrink-0 border-t border-sidebar-border px-4 py-2 text-[11px] text-sidebar-muted">
          Version 0.1.0
        </div>
      )}
    </div>
  );
}
