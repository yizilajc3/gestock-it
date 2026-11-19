import { useRef, useState } from 'react';
import { FileText, Loader2, Paperclip, X } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { api, getErrorMessage } from '@/lib/api';
import { formatBytes } from '@/lib/files';

export interface UploadedFile { id: string; originalName: string; sizeBytes: number; mimeType: string }

const MAX_MB = 5;

/** Téléversement des pièces justificatives (PDF, PNG, JPEG ; contrôle réel côté serveur). */
export function AttachmentUploader({ files, onChange }: { files: UploadedFile[]; onChange: (f: UploadedFile[]) => void }) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);

  async function upload(list: FileList | null) {
    if (!list?.length) return;
    setBusy(true);
    const added: UploadedFile[] = [];
    for (const file of Array.from(list)) {
      if (file.size > MAX_MB * 1024 * 1024) {
        toast.error(`${file.name} : fichier trop volumineux (maximum ${MAX_MB} Mo)`);
        continue;
      }
      const form = new FormData();
      form.append('file', file);
      try {
        // En-tête explicite : sinon axios convertit le FormData en JSON (en-tête par défaut de l'API) ;
        // le navigateur complète lui-même la frontière (boundary) multipart.
        const { data } = await api.post<{ data: UploadedFile }>('/attachments', form, {
          headers: { 'Content-Type': 'multipart/form-data' },
        });
        added.push(data.data);
      } catch (e) {
        toast.error(`${file.name} : ${getErrorMessage(e)}`);
      }
    }
    onChange([...files, ...added].slice(0, 10));
    setBusy(false);
    if (inputRef.current) inputRef.current.value = '';
  }

  return (
    <div className="space-y-2">
      <input
        ref={inputRef}
        type="file"
        accept="application/pdf,image/png,image/jpeg"
        multiple
        className="hidden"
        onChange={(e) => void upload(e.target.files)}
      />
      <Button type="button" variant="outline" size="sm" onClick={() => inputRef.current?.click()} disabled={busy || files.length >= 10}>
        {busy ? <Loader2 className="animate-spin" /> : <Paperclip />} Joindre une facture / un bon de livraison
      </Button>
      <p className="text-xs text-muted-foreground">PDF, PNG ou JPEG - {MAX_MB} Mo maximum par fichier.</p>
      {files.length > 0 && (
        <ul className="space-y-1">
          {files.map((f) => (
            <li key={f.id} className="flex items-center gap-2 rounded-md border px-2 py-1.5 text-sm">
              <FileText className="size-4 text-muted-foreground" />
              <span className="min-w-0 flex-1 truncate">{f.originalName}</span>
              <span className="text-xs text-muted-foreground">{formatBytes(f.sizeBytes)}</span>
              <Button type="button" variant="ghost" size="icon-xs" onClick={() => onChange(files.filter((x) => x.id !== f.id))} aria-label={`Retirer ${f.originalName}`}>
                <X />
              </Button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
