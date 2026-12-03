import { useEffect, useState } from 'react';
import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { useBudget } from '@/contexts/BudgetContext';
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '@/components/ui/sheet';
import { useSidebarState } from '@/hooks/useSidebarState';
import { cn } from '@/lib/utils';
import { PageTabs } from './PageTabs';
import { SidebarNav } from './SidebarNav';
import { Topbar } from './Topbar';
import { useAllowedBudgets } from '@/hooks/useAllowedBudgets';

/** Gabarit principal : menu latéral rétractable + barre supérieure + contenu. */
export function AppLayout() {
  const { collapsed, toggle } = useSidebarState();
  const [mobileOpen, setMobileOpen] = useState(false);
  const { budget, setBudget } = useBudget();
  const location = useLocation();
  const allowed = useAllowedBudgets();
  // Espace mémorisé non autorisé, ou un seul budget accessible : l'espace est imposé
  const effective = budget && allowed.includes(budget) ? budget : allowed.length === 1 ? allowed[0] : null;
  useEffect(() => { if (effective && effective !== budget) setBudget(effective); }, [effective, budget, setBudget]);

  // Entrée dans l'application : choix de l'espace BI / BE
  if (!effective) return <Navigate to="/espace" replace state={{ from: location.pathname + location.search }} />;
  if (effective !== budget) return null;

  return (
    <div className="flex h-dvh overflow-hidden bg-background print:block print:h-auto print:overflow-visible">
      <aside
        className={cn(
          'hidden shrink-0 border-r border-sidebar-border transition-[width] duration-200 md:block print:hidden',
          collapsed ? 'w-16' : 'w-64',
        )}
      >
        <SidebarNav collapsed={collapsed} />
      </aside>

      <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
        <SheetContent side="left" className="w-72 border-0 p-0 [&>button]:text-sidebar-foreground">
          <SheetTitle className="sr-only">Menu principal</SheetTitle>
          <SheetDescription className="sr-only">Navigation dans les modules de GESTOCK IT</SheetDescription>
          <SidebarNav onNavigate={() => setMobileOpen(false)} />
        </SheetContent>
      </Sheet>

      <div className="flex min-w-0 flex-1 flex-col">
        <Topbar collapsed={collapsed} onToggleSidebar={toggle} onOpenMobileMenu={() => setMobileOpen(true)} />
        <main className="flex-1 overflow-y-auto print:overflow-visible">
          <div className="mx-auto w-full max-w-[1600px] p-4 md:p-6">
            <PageTabs />
            <Outlet key={budget} />
          </div>
        </main>
      </div>
    </div>
  );
}
