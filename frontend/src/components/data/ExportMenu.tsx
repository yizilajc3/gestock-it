import { useState } from 'react';
import { Download, FileSpreadsheet, FileText, Loader2, Printer } from 'lucide-react';
import { Can } from '@/components/auth/RouteGuards';
import { Button } from '@/components/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { downloadProtectedFile, printProtectedFile } from '@/lib/files';

interface Props {
  /** Chemin de l'export sans extension, ex. /reports/stock-state */
  path: string;
  /** Filtres de l'écran (mêmes paramètres que la liste) */
  params?: Record<string, string | number | undefined | null>;
  /** Nom du fichier téléchargé (sans date ni extension) */
  fileName: string;
  formats?: ('xlsx' | 'pdf')[];
  /** Ajoute un bouton « Imprimer » qui imprime le rapport PDF (et non la page) */
  print?: boolean;
}

/** Menu d'export Excel / PDF (et impression du rapport PDF) reprenant les filtres affichés à l'écran. */
export function ExportMenu({ path, params = {}, fileName, formats = ['xlsx', 'pdf'], print = false }: Props) {
  const [busy, setBusy] = useState<string | null>(null);

  function queryString() {
    return new URLSearchParams(
      Object.entries(params).filter(([, v]) => v !== undefined && v !== null && v !== '').map(([k, v]) => [k, String(v)]),
    ).toString();
  }

  async function run(format: 'xlsx' | 'pdf') {
    const query = queryString();
    setBusy(format);
    try {
      await downloadProtectedFile(`${path}.${format}${query ? `?${query}` : ''}`, `${fileName}-${new Date().toISOString().slice(0, 10)}.${format}`);
    } finally {
      setBusy(null);
    }
  }

  async function printReport() {
    const query = queryString();
    setBusy('print');
    try {
      await printProtectedFile(`${path}.pdf${query ? `?${query}` : ''}`);
    } finally {
      setBusy(null);
    }
  }

  return (
    <Can permission="reports.export">
      {print && (
        <Button variant="outline" disabled={!!busy} onClick={() => void printReport()}>
          {busy === 'print' ? <Loader2 className="animate-spin" /> : <Printer />} Imprimer
        </Button>
      )}
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="outline" disabled={!!busy}>{busy && busy !== 'print' ? <Loader2 className="animate-spin" /> : <Download />} Exporter</Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          {formats.includes('xlsx') && <DropdownMenuItem onSelect={() => void run('xlsx')}><FileSpreadsheet className="text-success" /> Excel (.xlsx)</DropdownMenuItem>}
          {formats.includes('pdf') && <DropdownMenuItem onSelect={() => void run('pdf')}><FileText className="text-destructive" /> PDF</DropdownMenuItem>}
        </DropdownMenuContent>
      </DropdownMenu>
    </Can>
  );
}
