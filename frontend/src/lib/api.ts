import axios from 'axios';

/**
 * Client HTTP unique de l'application.
 * En développement, Vite redirige /api vers le backend (voir vite.config.ts).
 * En production, nginx fait le même travail.
 */
export const api = axios.create({
  baseURL: import.meta.env.VITE_API_URL ?? '/api',
  withCredentials: true,
  timeout: 20_000,
  headers: { 'Content-Type': 'application/json' },
});

/** Extrait un message d'erreur lisible (en français) d'une erreur Axios. */
export function getErrorMessage(error: unknown): string {
  if (axios.isAxiosError(error)) {
    const data = error.response?.data as { message?: string } | undefined;
    if (data?.message) return data.message;
    if (error.code === 'ECONNABORTED') return 'Le serveur met trop de temps à répondre';
    if (!error.response) return 'Impossible de joindre le serveur';
  }
  return 'Une erreur inattendue est survenue';
}
