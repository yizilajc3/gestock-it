import { useEffect, useRef, useState } from 'react';
import { CheckCircle2, Download, FileSpreadsheet, FlaskConical, Loader2, Upload, XCircle } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { api, getErrorMessage } from '@/lib/api';
import { downloadProtectedFile } from '@/lib/files';
import { cn } from '@/lib/utils';

interface Report {
  simulated: boolean; total: number; valid: number; invalid: number; created: number;
  rows: { line: number; label: string; errors: string[] }[];
}

const TITLES = { articles: 'Importer des articles', beneficiaries: 'Importer des bénéficiaires' };

/**
 * Import Excel en deux temps : simulation (contrôle de chaque ligne, rien n'est enregistré),
 * puis import, possible seulement quand toutes les lignes sont valides.
 */
export function ImportDialog({ kind, open, onOpenChange, budget, onImported }: {
  kind: 'articles' | 'beneficiaries'; open: boolean; onOpenChange: (o: boolean) => void; budget?: string; onImported: () => void;
}) {
  const [file, setFile] = useState<File | null>(null);
  const [report, setReport] = useState<Report | null>(null);
  const [busy, setBusy] = useState<'sim' | 'import' | null>(null);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => { if (open) { setFile(null); setReport(null); } }, [open]);

  async function run(simulate: boolean) {
    if (!file) return;
    setBusy(simulate ? 'sim' : 'import');
    try {
      const form = new FormData();
      form.append('file', file);
      const { data } = await api.post<{ data: Report }>(`/imports/${kind}`, form, { params: { simulation: simulate ? 1 : undefined, budget } });
      setReport(data.data);
      if (data.data.created) {
        toast.success(`${data.data.created} fiche(s) importée(s)`);
        onImported();
      } else if (!simulate) toast.error('Import refusé : corrigez les lignes en erreur');
    } catch (e) {
      toast.error(getErrorMessage(e));
    } finally {
      setBusy(null);
    }
  }

  const errorRows = report?.rows.filter((r) => r.errors.length) ?? [];
  const ready = report?.simulated && report.invalid === 0;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{TITLES[kind]}</DialogTitle>
          <DialogDescription>
            Remplissez le modèle Excel, lancez la simulation pour contrôler chaque ligne, puis importez. Rien n'est enregistré tant qu'une ligne est en erreur.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3">
          <Button variant="outline" size="sm" onClick={() => void downloadProtectedFile(`/imports/${kind}/template`, `modele-import-${kind}.xlsx`)}>
            <Download /> Télécharger le modèle
          </Button>
          <button type="button" onClick={() => input.current?.click()}
            className="flex w-full items-center gap-3 rounded-md border border-dashed p-4 text-left text-sm hover:bg-muted/40">
            <FileSpreadsheet className="size-6 text-muted-foreground" />
            <span>{file ? <><span className="font-medium">{file.name}</span> <span className="text-muted-foreground">· cliquer pour changer</span></> : 'Choisir le fichier Excel rempli (.xlsx, 5 Mo maximum)'}</span>
          </button>
          <input ref={input} type="file" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" className="hidden" aria-label="Fichier à importer"
            onChange={(e) => { setFile(e.target.files?.[0] ?? null); setReport(null); e.target.value = ''; }} />

          {report && (
            <div className="space-y-2">
              <div className={cn('flex items-center gap-2 rounded-md px-3 py-2 text-sm', report.invalid ? 'bg-destructive/10 text-destructive' : 'bg-success/12 text-success')}>
                {report.invalid ? <XCircle className="size-4" /> : <CheckCircle2 className="size-4" />}
                {report.created
                  ? `${report.created} fiche(s) créée(s) sur ${report.total}.`
                  : report.invalid
                    ? `${report.invalid} ligne(s) en erreur sur ${report.total} : rien n'a été enregistré.`
                    : `${report.total} ligne(s) valides : vous pouvez importer.`}
              </div>
              {errorRows.length > 0 && (
                <ul className="max-h-64 divide-y overflow-y-auto rounded-md border text-sm">
                  {errorRows.map((r) => (
                    <li key={r.line} className="px-3 py-2">
                      <div className="font-medium">Ligne {r.line} · {r.label}</div>
                      <ul className="mt-0.5 list-disc pl-5 text-xs text-destructive">{r.errors.map((e) => <li key={e}>{e}</li>)}</ul>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>{report?.created ? 'Fermer' : 'Annuler'}</Button>
          <Button variant="outline" disabled={!file || !!busy || !!report?.created} onClick={() => void run(true)}>
            {busy === 'sim' ? <Loader2 className="animate-spin" /> : <FlaskConical />} Simuler
          </Button>
          <Button disabled={!ready || !!busy} onClick={() => void run(false)}>
            {busy === 'import' ? <Loader2 className="animate-spin" /> : <Upload />} Importer
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
