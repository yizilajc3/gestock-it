import axios, { AxiosError, type AxiosRequestConfig, type InternalAxiosRequestConfig } from 'axios';
import type { UserProfile } from '@/types/auth';
import { apiBudget } from './budget';

/**
 * Client HTTP unique de l'application.
 *
 * - Le jeton d'accès (15 min) est conservé UNIQUEMENT en mémoire (jamais dans
 *   localStorage) : un script injecté ne peut pas le voler durablement.
 * - Le jeton de rafraîchissement est dans un cookie httpOnly que le navigateur
 *   envoie seul à /api/auth/refresh.
 * - Sur un 401, un seul rafraîchissement est lancé (même si plusieurs requêtes
 *   échouent en même temps), puis les requêtes sont rejouées.
 */
export const api = axios.create({
  baseURL: import.meta.env.VITE_API_URL ?? '/api',
  withCredentials: true,
  timeout: 20_000,
  headers: { 'Content-Type': 'application/json' },
});

let accessToken: string | null = null;
let onSessionExpired: (() => void) | null = null;
let onSessionRefreshed: ((user: UserProfile) => void) | null = null;

export function setAccessToken(token: string | null) {
  accessToken = token;
}

export function configureSession(handlers: { onExpired: () => void; onRefreshed: (user: UserProfile) => void }) {
  onSessionExpired = handlers.onExpired;
  onSessionRefreshed = handlers.onRefreshed;
}

export interface RefreshResult {
  accessToken: string;
  user: UserProfile;
}

let refreshing: Promise<RefreshResult> | null = null;

/** Rafraîchit la session (requête unique partagée). */
export function refreshSession(): Promise<RefreshResult> {
  refreshing ??= (async () => {
    try {
      for (let attempt = 0; ; attempt++) {
        try {
          const { data } = await axios.post<RefreshResult>(`${api.defaults.baseURL}/auth/refresh`, null, { withCredentials: true });
          setAccessToken(data.accessToken);
          onSessionRefreshed?.(data.user);
          return data;
        } catch (e) {
          // Un autre onglet vient de renouveler la session : son cookie est déjà posé, on réessaie
          const code = (e as AxiosError<{ code?: string }>).response?.data?.code;
          if (code === 'SESSION_RENOUVELEE' && attempt < 2) {
            await new Promise((r) => setTimeout(r, 400));
            continue;
          }
          throw e;
        }
      }
    } finally {
      refreshing = null;
    }
  })();
  return refreshing;
}

api.interceptors.request.use((config: InternalAxiosRequestConfig) => {
  if (accessToken) config.headers.set('Authorization', `Bearer ${accessToken}`);
  // Espace courant (BI / BE) joint à toutes les lectures, sauf si l'appel précise lui-même `budget`
  const budget = apiBudget();
  if (budget && (config.method ?? 'get').toLowerCase() === 'get') {
    const params = (config.params ?? {}) as Record<string, unknown>;
    if (!('budget' in params)) config.params = { ...params, budget };
  }
  return config;
});

const NO_RETRY = ['/auth/login', '/auth/refresh', '/auth/logout', '/auth/forgot-password', '/auth/reset-password'];

api.interceptors.response.use(
  (response) => response,
  async (error: AxiosError) => {
    const original = error.config as (AxiosRequestConfig & { _retried?: boolean }) | undefined;
    const isAuthCall = NO_RETRY.some((p) => original?.url?.includes(p));

    if (error.response?.status === 401 && original && !original._retried && !isAuthCall) {
      original._retried = true;
      try {
        await refreshSession();
        return api(original);
      } catch {
        setAccessToken(null);
        onSessionExpired?.();
      }
    }
    return Promise.reject(error);
  },
);

/** Extrait un message d'erreur lisible (en français) d'une erreur Axios. */
export function getErrorMessage(error: unknown): string {
  if (axios.isAxiosError(error)) {
    const data = error.response?.data as { message?: string; details?: { champ: string; message: string }[] } | undefined;
    if (data?.details?.length && Array.isArray(data.details) && data.details[0]?.message) return data.details[0].message;
    if (data?.message) return data.message;
    if (error.code === 'ECONNABORTED') return 'Le serveur met trop de temps à répondre';
    if (!error.response) return 'Impossible de joindre le serveur';
  }
  return 'Une erreur inattendue est survenue';
}

/** Code d'erreur métier renvoyé par l'API (ex. COMPTE_VERROUILLE). */
export function getErrorCode(error: unknown): string | undefined {
  return axios.isAxiosError(error) ? (error.response?.data as { code?: string } | undefined)?.code : undefined;
}
