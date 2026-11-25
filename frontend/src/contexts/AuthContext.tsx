import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { toast } from 'sonner';
import { api, configureSession, refreshSession, setAccessToken } from '@/lib/api';
import type { UserProfile } from '@/types/auth';
import { useBudget } from './BudgetContext';

type Status = 'loading' | 'authenticated' | 'anonymous';

interface AuthContextValue {
  status: Status;
  user: UserProfile | null;
  /** Vrai si la session a été fermée volontairement (pas de retour vers la dernière page) */
  loggedOutByUser: boolean;
  login: (email: string, password: string) => Promise<UserProfile>;
  logout: (reason?: string) => Promise<void>;
  changePassword: (currentPassword: string, newPassword: string) => Promise<void>;
  /** Contrôle d'affichage uniquement : la sécurité réelle est assurée par l'API. */
  can: (...permissions: string[]) => boolean;
}

const AuthContext = createContext<AuthContextValue | null>(null);

/** Déconnexion côté interface après inactivité (l'API applique la même règle). */
const IDLE_MINUTES = 30;
const ACTIVITY_EVENTS = ['mousedown', 'keydown', 'scroll', 'touchstart'] as const;

export function AuthProvider({ children }: { children: ReactNode }) {
  const { clearBudget } = useBudget();
  const [status, setStatus] = useState<Status>('loading');
  const [user, setUser] = useState<UserProfile | null>(null);
  const [loggedOutByUser, setLoggedOutByUser] = useState(false);
  const lastActivity = useRef(Date.now());

  const clear = useCallback(() => {
    setAccessToken(null);
    setUser(null);
    setStatus('anonymous');
  }, []);

  // Restauration de la session au chargement (cookie httpOnly)
  useEffect(() => {
    configureSession({
      onExpired: () => {
        setUser((current) => {
          if (current) toast.warning('Votre session a expiré, veuillez vous reconnecter');
          return null;
        });
        setStatus('anonymous');
      },
      onRefreshed: (u) => setUser(u),
    });
    refreshSession()
      .then(({ user: u }) => {
        setUser(u);
        setStatus('authenticated');
      })
      .catch(() => clear());
  }, [clear]);

  const login = useCallback(async (email: string, password: string) => {
    const { data } = await api.post<{ accessToken: string; user: UserProfile }>('/auth/login', { email, password });
    setAccessToken(data.accessToken);
    setUser(data.user);
    setLoggedOutByUser(false);
    setStatus('authenticated');
    lastActivity.current = Date.now();
    return data.user;
  }, []);

  const logout = useCallback(
    async (reason?: string) => {
      try {
        await api.post('/auth/logout');
      } catch {
        /* session déjà fermée côté serveur */
      }
      setLoggedOutByUser(true);
      clear();
      // À la prochaine connexion, l'espace (BI / BE) est choisi de nouveau
      clearBudget();
      if (reason) toast.info(reason);
    },
    [clear, clearBudget],
  );

  const changePassword = useCallback(async (currentPassword: string, newPassword: string) => {
    const { data } = await api.post<{ user: UserProfile }>('/auth/change-password', { currentPassword, newPassword });
    setUser(data.user);
  }, []);

  const can = useCallback((...permissions: string[]) => !!user && permissions.every((p) => user.permissions.includes(p)), [user]);

  // Surveillance de l'inactivité
  useEffect(() => {
    if (status !== 'authenticated') return;
    const touch = () => {
      lastActivity.current = Date.now();
    };
    ACTIVITY_EVENTS.forEach((e) => window.addEventListener(e, touch, { passive: true }));
    const timer = window.setInterval(() => {
      if (Date.now() - lastActivity.current > IDLE_MINUTES * 60_000) {
        void logout(`Vous avez été déconnecté après ${IDLE_MINUTES} minutes d'inactivité`);
      }
    }, 30_000);
    return () => {
      ACTIVITY_EVENTS.forEach((e) => window.removeEventListener(e, touch));
      window.clearInterval(timer);
    };
  }, [status, logout]);

  const value = useMemo(
    () => ({ status, user, loggedOutByUser, login, logout, changePassword, can }),
    [status, user, loggedOutByUser, login, logout, changePassword, can],
  );
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth doit être utilisé dans <AuthProvider>');
  return ctx;
}
