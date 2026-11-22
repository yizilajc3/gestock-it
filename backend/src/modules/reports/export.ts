import ExcelJS from 'exceljs';
import PDFDocument from 'pdfkit';
import { offsetMinutes } from '../analytics/period';
import { getSettings } from '../settings/settings.service';

/**
 * Générateurs d'exports réutilisables (Excel et PDF) à partir d'une même description
 * de tableau : titre, sous-titre (filtres appliqués), colonnes, lignes, totaux.
 */
export type CellValue = string | number | Date | null | undefined;

export interface Column {
  header: string;
  key: string;
  /** Largeur Excel (caractères) ; la largeur PDF est proportionnelle */
  width: number;
  type?: 'text' | 'int' | 'money' | 'date' | 'datetime';
  align?: 'left' | 'right';
}

export interface Sheet {
  name: string;
  title: string;
  subtitle?: string;
  columns: Column[];
  /** Objets dont les propriétés correspondent aux clés des colonnes */
  rows: readonly object[];
  totals?: Record<string, CellValue>;
}

const NAVY = '1E3A8A';
const NUM_FMT: Record<NonNullable<Column['type']>, string | undefined> = {
  text: undefined, int: '#,##0', money: '#,##0.00', date: 'dd/mm/yyyy', datetime: 'dd/mm/yyyy hh:mm',
};

/** Nom de l'organisation et fuseau horaire (paramètre app.timezone) des dates affichées. */
async function exportContext() {
  const s = await getSettings(['organization.name', 'app.timezone']);
  return { org: String(s['organization.name']), tz: String(s['app.timezone']) };
}

/**
 * Excel ne connaît pas les fuseaux horaires : une date y est une heure « murale ».
 * On écrit donc l'heure locale de l'organisation (sinon 14:51 à Kinshasa s'afficherait 13:51).
 */
function excelWallClock(v: Date, tz: string) {
  return new Date(v.getTime() + offsetMinutes(tz, v) * 60_000);
}

/** Classeur Excel : une feuille par tableau, en-tête figé, filtres automatiques, formats numériques. */
export async function toExcel(sheets: Sheet[]): Promise<Buffer> {
  const { org, tz } = await exportContext();
  const wb = new ExcelJS.Workbook();
  wb.creator = 'GESTOCK IT';
  wb.created = new Date();

  for (const s of sheets) {
    const ws = wb.addWorksheet(s.name.slice(0, 31).replace(/[\\/?*[\]:]/g, '-'), {
      views: [{ state: 'frozen', ySplit: 4 }],
      pageSetup: { orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0, paperSize: 9 },
    });
    // Largeur au moins égale à l'en-tête (gras) : la ligne d'en-tête est sur une seule ligne de hauteur fixe
    ws.columns = s.columns.map((c) => ({ key: c.key, width: Math.max(c.width, Math.ceil(c.header.length * 1.1) + 2), style: { numFmt: NUM_FMT[c.type ?? 'text'] } }));

    ws.mergeCells(1, 1, 1, s.columns.length);
    ws.getCell(1, 1).value = `${org} - ${s.title}`;
    ws.getCell(1, 1).font = { bold: true, size: 14, color: { argb: `FF${NAVY}` } };
    ws.mergeCells(2, 1, 2, s.columns.length);
    ws.getCell(2, 1).value = `${s.subtitle ? `${s.subtitle} - ` : ''}Généré le ${new Date().toLocaleString('fr-FR', { timeZone: tz })} par GESTOCK IT`;
    ws.getCell(2, 1).font = { italic: true, size: 9, color: { argb: 'FF64748B' } };

    const header = ws.getRow(4);
    s.columns.forEach((c, i) => {
      const cell = header.getCell(i + 1);
      cell.value = c.header;
      cell.font = { bold: true, color: { argb: 'FFFFFFFF' } };
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: `FF${NAVY}` } };
      cell.alignment = { vertical: 'middle', horizontal: c.align === 'right' || ['int', 'money'].includes(c.type ?? '') ? 'right' : 'left', wrapText: true };
    });
    header.height = 20;

    const cell = (v: CellValue) => (v instanceof Date ? excelWallClock(v, tz) : v ?? null);
    for (const r of s.rows) {
      ws.addRow(Object.fromEntries(s.columns.map((c) => [c.key, cell((r as Record<string, CellValue>)[c.key])])));
    }
    if (s.totals) {
      const row = ws.addRow(Object.fromEntries(s.columns.map((c) => [c.key, cell(s.totals![c.key])])));
      row.font = { bold: true };
      row.eachCell((cell) => (cell.border = { top: { style: 'thin', color: { argb: `FF${NAVY}` } } }));
    }
    if (s.rows.length) ws.autoFilter = { from: { row: 4, column: 1 }, to: { row: 4 + s.rows.length, column: s.columns.length } };
  }
  return Buffer.from(await wb.xlsx.writeBuffer());
}

function formatCell(v: CellValue, type: Column['type'], tz: string) {
  if (v === null || v === undefined || v === '') return '';
  if (v instanceof Date) {
    return type === 'date'
      ? v.toLocaleDateString('fr-FR', { timeZone: tz })
      : v.toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short', timeZone: tz });
  }
  if (typeof v === 'number') {
    const s = type === 'money' ? v.toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : v.toLocaleString('fr-FR');
    return s.replace(/ | /g, ' ');
  }
  return String(v);
}

/** PDF A4 paysage : en-tête de l'organisation, tableau paginé (en-tête répété), totaux, pied de page. */
export async function toPdf(sheets: Sheet[]): Promise<Buffer> {
  const { org, tz } = await exportContext();
  const doc = new PDFDocument({ size: 'A4', layout: 'landscape', margin: 32, bufferPages: true, info: { Title: sheets[0]?.title ?? 'Rapport', Author: 'GESTOCK IT' } });
  const chunks: Buffer[] = [];
  doc.on('data', (c: Buffer) => chunks.push(c));
  const done = new Promise<Buffer>((resolve) => doc.on('end', () => resolve(Buffer.concat(chunks))));
  const left = doc.page.margins.left;
  const width = doc.page.width - left - doc.page.margins.right;
  const bottomLimit = () => doc.page.height - doc.page.margins.bottom - 24;

  sheets.forEach((s, si) => {
    if (si > 0) doc.addPage();
    doc.rect(0, 0, doc.page.width, 6).fill(`#${NAVY}`);
    doc.fillColor(`#${NAVY}`).font('Helvetica-Bold').fontSize(13).text(org, left, 20);
    doc.fillColor('#0f172a').fontSize(15).text(s.title, left, 20, { width, align: 'right' });
    doc.font('Helvetica').fontSize(8.5).fillColor('#64748b')
      .text(`${s.subtitle ? `${s.subtitle} - ` : ''}${s.rows.length} ligne(s)`, left, 40, { width, align: 'right' });

    const total = s.columns.reduce((a, c) => a + c.width, 0);
    const widths = s.columns.map((c) => (c.width / total) * width);
    const right = (c: Column) => c.align === 'right' || c.type === 'int' || c.type === 'money';
    const header = (y: number) => {
      doc.rect(left, y, width, 16).fill(`#${NAVY}`);
      let x = left;
      doc.font('Helvetica-Bold').fontSize(7.5).fillColor('#ffffff');
      s.columns.forEach((c, i) => {
        doc.text(c.header, x + 3, y + 4.5, { width: widths[i] - 6, align: right(c) ? 'right' : 'left', height: 9, ellipsis: true, lineBreak: false });
        x += widths[i];
      });
      return y + 16;
    };

    let y = header(58);
    const drawRow = (r: Record<string, CellValue>, idx: number, bold = false) => {
      if (y > bottomLimit()) {
        doc.addPage();
        y = header(doc.page.margins.top);
      }
      if (idx % 2 === 1 && !bold) doc.rect(left, y, width, 14).fill('#f1f5f9');
      let x = left;
      doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(7.5).fillColor('#0f172a');
      s.columns.forEach((c, i) => {
        doc.text(formatCell(r[c.key], c.type, tz), x + 3, y + 3.5, { width: widths[i] - 6, align: right(c) ? 'right' : 'left', height: 9, ellipsis: true, lineBreak: false });
        x += widths[i];
      });
      y += 14;
    };
    s.rows.forEach((r, i) => drawRow(r as Record<string, CellValue>, i));
    if (!s.rows.length) {
      doc.font('Helvetica-Oblique').fontSize(9).fillColor('#64748b').text('Aucune donnée pour les critères choisis.', left, y + 8);
    }
    if (s.totals) {
      doc.moveTo(left, y).lineTo(left + width, y).lineWidth(0.8).strokeColor(`#${NAVY}`).stroke();
      drawRow(s.totals, 0, true);
    }
  });

  const range = doc.bufferedPageRange();
  const generated = new Date().toLocaleString('fr-FR', { timeZone: tz });
  for (let i = range.start; i < range.start + range.count; i++) {
    doc.switchToPage(i);
    const bottom = doc.page.margins.bottom;
    doc.page.margins.bottom = 0;
    doc.font('Helvetica').fontSize(7).fillColor('#64748b')
      .text(`GESTOCK IT - ${org} - généré le ${generated} - page ${i + 1}/${range.count}`, left, doc.page.height - 20, { width, align: 'center', lineBreak: false });
    doc.page.margins.bottom = bottom;
  }
  doc.end();
  return done;
}
