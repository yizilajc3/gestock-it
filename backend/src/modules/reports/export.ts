import ExcelJS from 'exceljs';
import PDFDocument from 'pdfkit';
import { drawLogo } from '../../utils/pdfLogo';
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
  /** Colonne absente du PDF (ex. catégorie quand les lignes sont regroupées par catégorie) */
  pdfHidden?: boolean;
}

export interface Sheet {
  name: string;
  title: string;
  subtitle?: string;
  columns: Column[];
  /** Objets dont les propriétés correspondent aux clés des colonnes */
  rows: readonly object[];
  totals?: Record<string, CellValue>;
  /** PDF : courte présentation affichée sous le titre de la section */
  description?: string;
  /** PDF : lignes regroupées par cette colonne, avec sous-totaux des colonnes numériques */
  groupBy?: { key: string; label?: string; sum?: string[] };
  /** PDF : couleur d'une cellule selon la ligne (ex. état « Rupture » en rouge) */
  tone?: (row: Record<string, CellValue>) => { key: string; tone: Tone } | undefined;
}

export type Tone = 'default' | 'good' | 'warn' | 'bad';

/** Présentation du rapport : titre, objet, critères, chiffres clés, points d'attention. */
export interface ReportMeta {
  title: string;
  subtitle?: string;
  /** Critères appliqués (libellé, valeur) */
  criteria?: [string, string][];
  /** Chiffres clés affichés en tête */
  summary?: { label: string; value: string; hint?: string; tone?: Tone }[];
  /** Constats et recommandations, en phrases courtes */
  notes?: string[];
  /** Nom de la personne qui édite le rapport */
  author?: string;
  /** Bloc de signatures en fin de rapport (par défaut : oui) */
  signatures?: boolean;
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
export async function toExcel(sheets: Sheet[], meta?: ReportMeta): Promise<Buffer> {
  const { org, tz } = await exportContext();
  const wb = new ExcelJS.Workbook();
  wb.creator = 'GESTOCK IT';
  wb.created = new Date();

  // Feuille de synthèse : objet, critères, chiffres clés et points d'attention
  if (meta && (meta.summary?.length || meta.criteria?.length || meta.notes?.length)) {
    const ws = wb.addWorksheet('Synthèse', { pageSetup: { orientation: 'portrait', fitToPage: true, fitToWidth: 1, fitToHeight: 0, paperSize: 9 } });
    ws.columns = [{ width: 34 }, { width: 70 }];
    ws.getCell('A1').value = `${org} - ${meta.title}`;
    ws.getCell('A1').font = { bold: true, size: 14, color: { argb: `FF${NAVY}` } };
    ws.getCell('A2').value = `Généré le ${new Date().toLocaleString('fr-FR', { timeZone: tz })}${meta.author ? ` par ${meta.author}` : ''}`;
    ws.getCell('A2').font = { italic: true, size: 9, color: { argb: 'FF64748B' } };
    const block = (title: string, rows: [string, string][]) => {
      if (!rows.length) return;
      ws.addRow([]);
      const h = ws.addRow([title]);
      h.font = { bold: true, color: { argb: 'FFFFFFFF' } };
      h.getCell(1).fill = h.getCell(2).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: `FF${NAVY}` } };
      for (const [k, v] of rows) {
        const r = ws.addRow([k, v]);
        r.getCell(1).font = { bold: true };
        r.getCell(2).alignment = { wrapText: true, vertical: 'top' };
      }
    };
    block('Critères', [...(meta.subtitle ? [['Objet', meta.subtitle] as [string, string]] : []), ...(meta.criteria ?? [])]);
    block('Chiffres clés', (meta.summary ?? []).map((t) => [t.label, t.hint ? `${t.value} (${t.hint})` : t.value]));
    block("Points d'attention", (meta.notes ?? []).map((n, i) => [`${i + 1}.`, n]));
  }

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

// ---------------------------------------------------------------------------
// Rapport PDF mis en forme
// ---------------------------------------------------------------------------
const C = {
  navy: '#1e3a8a', ink: '#0f172a', grey: '#64748b', line: '#cbd5e1', zebra: '#f1f5f9', soft: '#eff6ff',
  group: '#e2e8f0', good: '#15803d', warn: '#b45309', bad: '#b91c1c',
};
const TONE_COLOR: Record<Tone, string> = { default: C.ink, good: C.good, warn: C.warn, bad: C.bad };
const ROW_FONT = 7.5;
const LINE_H = 9.2;
const MAX_LINES = 3;

/** Référence lisible et unique du document (date et heure locales de génération). */
function reportReference(tz: string, now: Date) {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat('fr-FR', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' })
      .formatToParts(now).map((x) => [x.type, x.value]),
  );
  return `RPT-${p.year}${p.month}${p.day}-${p.hour}${p.minute}${p.second}`;
}

/**
 * PDF A4 paysage d'un rapport : en-tête de l'organisation (coordonnées, titre, référence,
 * auteur), encadré des critères, chiffres clés, points d'attention, puis une section
 * numérotée par tableau (texte replié sur plusieurs lignes, sous-totaux par groupe,
 * couleurs d'état, totaux), signatures et pied de page « page x / y » sur chaque page.
 */
export async function toPdf(sheets: Sheet[], meta?: ReportMeta): Promise<Buffer> {
  const { org, tz } = await exportContext();
  const coords = await getSettings(['organization.address', 'organization.phone']);
  const now = new Date();
  const m: ReportMeta = meta ?? { title: sheets[0]?.title ?? 'Rapport', subtitle: sheets[0]?.subtitle };
  const reference = reportReference(tz, now);
  const generated = now.toLocaleString('fr-FR', { dateStyle: 'long', timeStyle: 'short', timeZone: tz });

  const doc = new PDFDocument({ size: 'A4', layout: 'landscape', margins: { top: 36, bottom: 40, left: 36, right: 36 }, bufferPages: true, info: { Title: `${m.title} - ${reference}`, Author: m.author ?? 'GESTOCK IT', Subject: m.subtitle ?? '' } });
  const chunks: Buffer[] = [];
  doc.on('data', (c: Buffer) => chunks.push(c));
  const done = new Promise<Buffer>((resolve) => doc.on('end', () => resolve(Buffer.concat(chunks))));
  const left = doc.page.margins.left;
  const width = doc.page.width - left - doc.page.margins.right;
  const bottom = () => doc.page.height - doc.page.margins.bottom - 8;
  let y = 0;

  /** En-tête courant des pages suivantes : rappel du titre et de la référence. */
  const runningHeader = () => {
    doc.rect(0, 0, doc.page.width, 4).fill(C.navy);
    const lw = drawLogo(doc, left, 8, 16);
    const lx = left + (lw ? lw + 8 : 0);
    doc.font('Helvetica-Bold').fontSize(8.5).fillColor(C.navy).text(org, lx, 14, { width: width / 2 - (lx - left), lineBreak: false, ellipsis: true });
    doc.font('Helvetica').fontSize(8).fillColor(C.grey).text(`${m.title} - ${reference}`, left + width / 2, 14, { width: width / 2, align: 'right', lineBreak: false, ellipsis: true });
    doc.moveTo(left, 27).lineTo(left + width, 27).lineWidth(0.5).strokeColor(C.line).stroke();
    return 36;
  };
  const newPage = () => {
    doc.addPage();
    y = runningHeader();
  };
  const ensure = (h: number) => {
    if (y + h > bottom()) newPage();
  };

  // --- En-tête de la première page
  doc.rect(0, 0, doc.page.width, 6).fill(C.navy);
  const logoW = drawLogo(doc, left, 18, 44);
  const ox = left + (logoW ? logoW + 12 : 0);
  const ow = width * 0.5 - (ox - left);
  doc.font('Helvetica-Bold').fontSize(14).fillColor(C.navy).text(org, ox, 22, { width: ow });
  doc.font('Helvetica').fontSize(8.5).fillColor(C.grey);
  if (coords['organization.address']) doc.text(String(coords['organization.address']), ox, doc.y, { width: ow });
  if (coords['organization.phone']) doc.text(`Tél. : ${coords['organization.phone']}`, ox, doc.y, { width: ow });
  doc.text('Gestion du stock informatique - GESTOCK IT', ox, doc.y, { width: ow });
  const leftBottom = Math.max(doc.y, logoW ? 18 + 44 : 0);
  doc.font('Helvetica-Bold').fontSize(7.5).fillColor(C.grey).text('RAPPORT', left + width * 0.45, 22, { width: width * 0.55, align: 'right', characterSpacing: 1.5 });
  doc.font('Helvetica-Bold').fontSize(17).fillColor(C.ink).text(m.title, left + width * 0.45, doc.y + 1, { width: width * 0.55, align: 'right' });
  doc.font('Helvetica').fontSize(8.5).fillColor(C.navy).text(`Réf. ${reference}`, left + width * 0.45, doc.y + 2, { width: width * 0.55, align: 'right' });
  doc.fillColor(C.grey).text(`Édité le ${generated}${m.author ? ` par ${m.author}` : ''}`, left + width * 0.45, doc.y, { width: width * 0.55, align: 'right' });
  y = Math.max(leftBottom, doc.y) + 8;
  doc.moveTo(left, y).lineTo(left + width, y).lineWidth(1).strokeColor(C.navy).stroke();
  y += 10;

  // --- Objet du rapport et critères
  // L'objet (sous-titre) n'est repris que si aucun critère détaillé ne le remplace
  const criteria: [string, string][] = m.criteria?.length ? m.criteria : m.subtitle ? [['Objet', m.subtitle]] : [];
  if (criteria.length) {
    const colW = width / 2 - 16;
    const pairs = criteria.map(([k, v]) => ({ k, v, h: Math.max(11, doc.font('Helvetica').fontSize(8.5).heightOfString(v, { width: colW - 92 })) }));
    const half = Math.ceil(pairs.length / 2);
    const colH = (list: typeof pairs) => list.reduce((s, p) => s + p.h + 3, 0);
    const boxH = Math.max(colH(pairs.slice(0, half)), colH(pairs.slice(half))) + 16;
    doc.roundedRect(left, y, width, boxH, 4).fillAndStroke(C.soft, C.line);
    [pairs.slice(0, half), pairs.slice(half)].forEach((list, ci) => {
      let cy = y + 8;
      const x = left + 10 + ci * (width / 2);
      for (const p of list) {
        doc.font('Helvetica-Bold').fontSize(7.5).fillColor(C.grey).text(p.k.toUpperCase(), x, cy + 1, { width: 88 });
        doc.font('Helvetica').fontSize(8.5).fillColor(C.ink).text(p.v, x + 92, cy, { width: colW - 92 });
        cy += p.h + 3;
      }
    });
    y += boxH + 12;
  }

  // --- Chiffres clés
  if (m.summary?.length) {
    doc.font('Helvetica-Bold').fontSize(10).fillColor(C.navy).text('Chiffres clés', left, y);
    y += 15;
    const perRow = Math.min(6, m.summary.length);
    const gap = 8;
    const tileW = (width - gap * (perRow - 1)) / perRow;
    for (let i = 0; i < m.summary.length; i += perRow) {
      const row = m.summary.slice(i, i + perRow);
      const tileH = row.some((t) => t.hint) ? 50 : 40;
      ensure(tileH + 6);
      row.forEach((t, j) => {
        const x = left + j * (tileW + gap);
        doc.roundedRect(x, y, tileW, tileH, 4).lineWidth(0.8).strokeColor(C.line).stroke();
        doc.rect(x, y + 4, 2.5, tileH - 8).fill(TONE_COLOR[t.tone ?? 'default'] === C.ink ? C.navy : TONE_COLOR[t.tone ?? 'default']);
        doc.font('Helvetica-Bold').fontSize(6.8).fillColor(C.grey).text(t.label.toUpperCase(), x + 9, y + 6, { width: tileW - 14, height: 9, ellipsis: true, lineBreak: false });
        doc.font('Helvetica-Bold').fontSize(14).fillColor(TONE_COLOR[t.tone ?? 'default']).text(t.value, x + 9, y + 17, { width: tileW - 14, height: 17, ellipsis: true, lineBreak: false });
        if (t.hint) doc.font('Helvetica').fontSize(6.8).fillColor(C.grey).text(t.hint, x + 9, y + 36, { width: tileW - 14, height: 9, ellipsis: true, lineBreak: false });
      });
      y += tileH + 6;
    }
    y += 6;
  }

  // --- Points d'attention
  if (m.notes?.length) {
    ensure(40);
    doc.font('Helvetica-Bold').fontSize(10).fillColor(C.navy).text("Points d'attention", left, y);
    y += 15;
    for (const n of m.notes) {
      const h = doc.font('Helvetica').fontSize(8.5).heightOfString(n, { width: width - 14 });
      ensure(h + 4);
      doc.circle(left + 3, y + 4.5, 1.6).fill(C.navy);
      doc.fillColor(C.ink).text(n, left + 12, y, { width: width - 14 });
      y += h + 4;
    }
    y += 6;
  }

  // --- Sections (un tableau chacune)
  const right = (c: Column) => c.align === 'right' || c.type === 'int' || c.type === 'money';
  sheets.forEach((sheet, si) => {
    // Colonnes imprimées : sans celles masquées en PDF ni celles entièrement vides (plus de place pour les autres)
    const filled = (k: string) =>
      (sheet.rows as Record<string, CellValue>[]).some((r) => r[k] !== null && r[k] !== undefined && r[k] !== '') ||
      (sheet.totals?.[k] ?? '') !== '';
    const s = { ...sheet, columns: sheet.columns.filter((c, i) => !c.pdfHidden && (i === 0 || !sheet.rows.length || filled(c.key))) };
    const total = s.columns.reduce((a, c) => a + c.width, 0);
    const widths = s.columns.map((c) => (c.width / total) * width);
    const sectionTitle = `${sheets.length > 1 ? `${si + 1}. ` : ''}${s.title}`;

    // Lignes à afficher : tri par groupe si demandé, avec sous-totaux
    const numericKeys = s.columns.filter((c) => c.type === 'int' || c.type === 'money').map((c) => c.key);
    type Line = { cells: Record<string, CellValue>; kind: 'row' | 'group' | 'subtotal'; index: number };
    const lines: Line[] = [];
    const rows = s.rows as Record<string, CellValue>[];
    if (s.groupBy && rows.length) {
      const g = s.groupBy;
      const groups = new Map<string, Record<string, CellValue>[]>();
      for (const r of rows) {
        const k = String(r[g.key] ?? '') || 'Sans catégorie';
        groups.set(k, [...(groups.get(k) ?? []), r]);
      }
      for (const [name, list] of [...groups.entries()].sort((a, b) => a[0].localeCompare(b[0], 'fr'))) {
        lines.push({ cells: { [s.columns[0].key]: `${g.label ? `${g.label} : ` : ''}${name} (${list.length})` }, kind: 'group', index: 0 });
        list.forEach((r, i) => lines.push({ cells: r, kind: 'row', index: i }));
        const sub: Record<string, CellValue> = { [s.columns[0].key]: `Sous-total ${name}` };
        for (const k of g.sum ?? numericKeys) sub[k] = list.reduce((n, r) => n + (typeof r[k] === 'number' ? (r[k] as number) : 0), 0);
        lines.push({ cells: sub, kind: 'subtotal', index: 0 });
      }
    } else rows.forEach((r, i) => lines.push({ cells: r, kind: 'row', index: i }));

    const isEmpty = (v: CellValue) => v === null || v === undefined || v === '';
    /** Largeur de chaque cellule : le libellé d'un sous-total ou du total s'étale sur les colonnes vides qui le suivent */
    const cellWidths = (cells: Record<string, CellValue>, spanLabel: boolean) => {
      if (!spanLabel) return widths;
      let n = 1;
      while (n < s.columns.length && isEmpty(cells[s.columns[n].key])) n++;
      return widths.map((w, i) => (i === 0 ? widths.slice(0, n).reduce((a, b) => a + b, 0) : i < n ? 0 : w));
    };
    const heightOf = (cells: Record<string, CellValue>, bold: boolean) => {
      doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(ROW_FONT);
      const ws = cellWidths(cells, bold);
      let h = LINE_H;
      s.columns.forEach((c, i) => {
        const text = formatCell(cells[c.key], c.type, tz);
        if (!text || right(c) || !ws[i]) return;
        h = Math.max(h, Math.min(MAX_LINES * LINE_H, doc.heightOfString(text, { width: ws[i] - 6, lineGap: 0.5 })));
      });
      return h + 6;
    };
    const header = (cont: boolean) => {
      doc.font('Helvetica-Bold').fontSize(ROW_FONT);
      const hh = Math.max(...s.columns.map((c, i) => doc.heightOfString(c.header, { width: widths[i] - 6 }))) + 8;
      if (cont) {
        doc.font('Helvetica-Oblique').fontSize(8).fillColor(C.grey).text(`${sectionTitle} (suite)`, left, y);
        y += 12;
      }
      doc.rect(left, y, width, hh).fill(C.navy);
      let x = left;
      doc.font('Helvetica-Bold').fontSize(ROW_FONT).fillColor('#ffffff');
      s.columns.forEach((c, i) => {
        doc.text(c.header, x + 3, y + 4, { width: widths[i] - 6, align: right(c) ? 'right' : 'left' });
        x += widths[i];
      });
      y += hh;
    };
    const drawLine = (l: Line | { cells: Record<string, CellValue>; kind: 'total'; index: number }) => {
      const bold = l.kind !== 'row';
      const h = l.kind === 'group' ? 15 : heightOf(l.cells, bold);
      if (y + h > bottom()) {
        newPage();
        header(true);
      }
      if (l.kind === 'group') doc.rect(left, y, width, h).fill(C.group);
      else if (l.kind === 'subtotal') doc.rect(left, y, width, h).fill(C.soft);
      else if (l.kind === 'row' && l.index % 2 === 1) doc.rect(left, y, width, h).fill(C.zebra);
      if (l.kind === 'total') doc.moveTo(left, y).lineTo(left + width, y).lineWidth(1).strokeColor(C.navy).stroke();
      if (l.kind === 'group') {
        doc.font('Helvetica-Bold').fontSize(8).fillColor(C.navy).text(String(l.cells[s.columns[0].key]), left + 4, y + 4, { width: width - 8, lineBreak: false, ellipsis: true });
      } else {
        let x = left;
        const tone = l.kind === 'row' && s.tone ? s.tone(l.cells) : undefined;
        const ws = cellWidths(l.cells, bold);
        s.columns.forEach((c, i) => {
          if (!ws[i]) {
            x += widths[i];
            return;
          }
          const colored = tone && tone.key === c.key;
          doc.font(bold || colored ? 'Helvetica-Bold' : 'Helvetica').fontSize(ROW_FONT).fillColor(colored ? TONE_COLOR[tone.tone] : C.ink);
          doc.text(formatCell(l.cells[c.key], c.type, tz), x + 3, y + 3.5, { width: ws[i] - 6, align: right(c) ? 'right' : 'left', height: h - 5, ellipsis: true, lineGap: 0.5 });
          x += widths[i];
        });
      }
      y += h;
    };

    // Titre de section (jamais seul en bas de page)
    ensure(70);
    doc.font('Helvetica-Bold').fontSize(11).fillColor(C.navy).text(sectionTitle, left, y, { continued: false });
    doc.font('Helvetica').fontSize(8).fillColor(C.grey).text(`${rows.length} ligne(s)${s.groupBy ? ` - regroupées par ${s.groupBy.label?.toLowerCase() ?? 'groupe'}` : ''}`, left, y + 2, { width, align: 'right' });
    y += 15;
    if (s.description) {
      const h = doc.font('Helvetica').fontSize(8.5).heightOfString(s.description, { width });
      doc.fillColor(C.grey).text(s.description, left, y, { width });
      y += h + 5;
    }
    if (!rows.length) {
      doc.roundedRect(left, y, width, 24, 3).lineWidth(0.6).strokeColor(C.line).stroke();
      doc.font('Helvetica-Oblique').fontSize(8.5).fillColor(C.grey).text('Aucune donnée pour les critères choisis.', left, y + 8, { width, align: 'center' });
      y += 36;
      return;
    }
    header(false);
    lines.forEach(drawLine);
    if (s.totals) drawLine({ cells: s.totals, kind: 'total', index: 0 });
    doc.moveTo(left, y).lineTo(left + width, y).lineWidth(0.6).strokeColor(C.line).stroke();
    y += 16;
  });

  // --- Signatures
  if (m.signatures !== false) {
    ensure(95);
    y += 6;
    const sw = (width - 60) / 2;
    [['Établi par', m.author ?? ''], ['Visa du responsable', 'Nom, date et signature']].forEach(([title, sub], i) => {
      const x = left + i * (sw + 60);
      doc.font('Helvetica-Bold').fontSize(9).fillColor(C.ink).text(title, x, y, { width: sw, align: 'center' });
      doc.font('Helvetica').fontSize(8).fillColor(C.grey).text(sub, x, y + 13, { width: sw, align: 'center' });
      doc.moveTo(x + 40, y + 70).lineTo(x + sw - 40, y + 70).lineWidth(0.6).strokeColor(C.line).stroke();
    });
    y += 80;
  }

  // --- Pied de page (toutes les pages)
  const range = doc.bufferedPageRange();
  for (let i = range.start; i < range.start + range.count; i++) {
    doc.switchToPage(i);
    const b = doc.page.margins.bottom;
    doc.page.margins.bottom = 0;
    const fy = doc.page.height - 24;
    doc.moveTo(left, fy - 5).lineTo(left + width, fy - 5).lineWidth(0.5).strokeColor(C.line).stroke();
    doc.font('Helvetica').fontSize(7).fillColor(C.grey);
    doc.text(`GESTOCK IT - ${org}`, left, fy, { width: width / 3, lineBreak: false, ellipsis: true });
    doc.text(`${m.title} - Réf. ${reference}`, left + width / 3, fy, { width: width / 3, align: 'center', lineBreak: false, ellipsis: true });
    doc.text(`Page ${i + 1} / ${range.count}`, left + (2 * width) / 3, fy, { width: width / 3, align: 'right', lineBreak: false });
    doc.page.margins.bottom = b;
  }
  doc.end();
  return done;
}
