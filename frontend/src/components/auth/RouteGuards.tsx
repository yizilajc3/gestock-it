import type { ReactNode } from 'react';
import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { Loader2 } from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { AccessDeniedPage } from '@/pages/AccessDeniedPage';

export function FullPageLoader({ label = 'Chargement...' }: { label?: string }) {
  return (
    <div className="flex h-dvh items-center justify-center gap-2 bg-background text-sm text-muted-foreground">
      <Loader2 className="size-4 animate-spin" /> {label}
    </div>
  );
}

/** Exige une session ; impose le changement du mot de passe provisoire. */
export function RequireAuth() {
  const { status, user, loggedOutByUser } = useAuth();
  const location = useLocation();

  if (status === 'loading') return <FullPageLoader label="Vérification de la session..." />;
  if (status === 'anonymous' || !user) {
    const redirect = location.pathname + location.search;
    if (loggedOutByUser || redirect === '/') return <Navigate to="/connexion" replace />;
    return <Navigate to={`/connexion?redirect=${encodeURIComponent(redirect)}`} replace />;
  }
  if (user.mustChangePassword && location.pathname !== '/changer-mot-de-passe') {
    return <Navigate to="/changer-mot-de-passe" replace />;
  }
  return <Outlet />;
}

/** Affiche la page uniquement si l'utilisateur a la permission (l'API vérifie de toute façon). */
export function RequirePermission({ permission, children }: { permission?: string; children: ReactNode }) {
  const { can } = useAuth();
  if (permission && !can(permission)) return <AccessDeniedPage />;
  return <>{children}</>;
}

/** Composant conditionnel : n'affiche son contenu que si toutes les permissions sont présentes. */
export function Can({ permission, children }: { permission: string | string[]; children: ReactNode }) {
  const { can } = useAuth();
  const list = Array.isArray(permission) ? permission : [permission];
  return can(...list) ? <>{children}</> : null;
}
