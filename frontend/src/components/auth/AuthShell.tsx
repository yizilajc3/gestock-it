import type { ReactNode } from 'react';
import { ArrowDownToLine, ArrowUpFromLine, PackageOpen, ShieldCheck } from 'lucide-react';

/** Mise en page des écrans d'authentification : panneau de marque + formulaire. */
export function AuthShell({ title, subtitle, children }: { title: string; subtitle: string; children: ReactNode }) {
  return (
    <div className="grid min-h-dvh bg-background lg:grid-cols-[1.1fr_1fr]">
      <aside className="relative hidden overflow-hidden bg-sidebar p-10 text-sidebar-foreground lg:flex lg:flex-col">
        <div className="flex items-center gap-2.5">
          <div className="flex size-9 items-center justify-center rounded-md bg-sidebar-primary text-sidebar-primary-foreground">
            <PackageOpen className="size-5" />
          </div>
          <span className="text-lg font-semibold tracking-wide">GESTOCK IT</span>
        </div>

        <div className="my-auto max-w-md">
          <h2 className="text-3xl leading-tight font-semibold">Le stock informatique, tracé de l'entrée à la sortie.</h2>
          <p className="mt-3 text-sidebar-muted">
            Articles, bons d'entrée et de sortie, bénéficiaires, alertes de réapprovisionnement et journal d'audit
            dans un seul outil.
          </p>
          <ul className="mt-8 space-y-3 text-sm">
            <li className="flex items-center gap-3">
              <span className="flex size-8 items-center justify-center rounded-md bg-success/20 text-success"><ArrowDownToLine className="size-4" /></span>
              Entrées validées et chiffrées
            </li>
            <li className="flex items-center gap-3">
              <span className="flex size-8 items-center justify-center rounded-md bg-destructive/20 text-destructive"><ArrowUpFromLine className="size-4" /></span>
              Sorties contrôlées, jamais au-delà du stock
            </li>
            <li className="flex items-center gap-3">
              <span className="flex size-8 items-center justify-center rounded-md bg-sidebar-primary/25 text-sidebar-primary-foreground"><ShieldCheck className="size-4" /></span>
              Chaque opération inscrite au journal d'audit
            </li>
          </ul>
        </div>
        <p className="text-xs text-sidebar-muted">© {new Date().getFullYear()} GESTOCK IT</p>
      </aside>

      <main className="flex items-center justify-center px-4 py-10 sm:px-8">
        <div className="w-full max-w-sm">
          <div className="mb-8 flex items-center gap-2.5 lg:hidden">
            <div className="flex size-9 items-center justify-center rounded-md bg-primary text-primary-foreground">
              <PackageOpen className="size-5" />
            </div>
            <span className="text-lg font-semibold tracking-wide">GESTOCK IT</span>
          </div>
          <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
          <p className="mt-1.5 mb-6 text-sm text-muted-foreground">{subtitle}</p>
          {children}
        </div>
      </main>
    </div>
  );
}
