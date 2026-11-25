import { toast } from 'sonner';
import { api, getErrorMessage } from './api';

/**
 * Ouvre un document protégé (PDF, pièce jointe) dans un nouvel onglet.
 * Le fichier est récupéré avec le jeton d'accès, puis affiché via une URL locale temporaire.
 */
export async function openProtectedFile(url: string) {
  // L'onglet est ouvert immédiatement (sinon le navigateur bloque la fenêtre surgissante)
  const tab = window.open('', '_blank');
  try {
    const { data, headers } = await api.get<Blob>(url, { responseType: 'blob' });
    const blobUrl = URL.createObjectURL(new Blob([data], { type: String(headers['content-type'] ?? 'application/pdf') }));
    if (tab) tab.location.href = blobUrl;
    else window.location.href = blobUrl;
    setTimeout(() => URL.revokeObjectURL(blobUrl), 60_000);
  } catch (e) {
    tab?.close();
    toast.error(await blobErrorMessage(e));
  }
}

/** Télécharge un fichier protégé sous le nom donné. */
export async function downloadProtectedFile(url: string, filename: string) {
  try {
    const { data, headers } = await api.get<Blob>(url, { responseType: 'blob' });
    const blobUrl = URL.createObjectURL(data);
    const a = document.createElement('a');
    a.href = blobUrl;
    a.download = /filename="([^"]+)"/.exec(String(headers['content-disposition'] ?? ''))?.[1] ?? filename;
    a.click();
    setTimeout(() => URL.revokeObjectURL(blobUrl), 10_000);
  } catch (e) {
    toast.error(await blobErrorMessage(e));
  }
}

/** Les erreurs d'une requête « blob » arrivent sous forme de Blob JSON. */
async function blobErrorMessage(e: unknown) {
  const data = (e as { response?: { data?: unknown } }).response?.data;
  if (data instanceof Blob) {
    try {
      return (JSON.parse(await data.text()) as { message?: string }).message ?? 'Téléchargement impossible';
    } catch {
      /* ignore */
    }
  }
  return getErrorMessage(e);
}

export function formatBytes(n: number) {
  if (n < 1024) return `${n} o`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(0)} Ko`;
  return `${(n / 1024 / 1024).toFixed(1)} Mo`;
}
