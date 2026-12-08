import PDFDocument from 'pdfkit';
import { drawLogo } from '../../utils/pdfLogo';
import { getSettings } from '../settings/settings.service';
import type { getTransfer } from './transfers.service';

type Transfer = Awaited<ReturnType<typeof getTransfer>>;

const TITLE = 'BON DE TRANSFERT';
const NAVY = '#1e3a8a';
const GREY = '#64748b';
const LINE = '#cbd5e1';
const INK = '#0f172a';

const fmtDate = (d: Date) =>
  d.toLocaleString('fr-FR', { dateStyle: 'long', timeStyle: 'short', timeZone: 'Africa/Kinshasa' });
const person = (u: { firstName: string; lastName: string } | null) => (u ? `${u.firstName} ${u.lastName}` : '');

/**
 * Bon PDF (A4) d'un transfert entre emplacements : en-tête de l'organisation,
 * emplacements d'origine et de destination, tableau des articles, totaux,
 * signatures (remise et réception) et mention « ANNULÉ » le cas échéant.
 */
export async function renderTransferPdf(t: Transfer): Promise<Buffer> {
  const org = await getSettings(['organization.name', 'organization.address', 'organization.phone']);
  const doc = new PDFDocument({ size: 'A4', margin: 40, bufferPages: true, info: { Title: `${TITLE} ${t.number}`, Author: 'GESTOCK IT' } });
  const chunks: Buffer[] = [];
  doc.on('data', (c: Buffer) => chunks.push(c));
  const done = new Promise<Buffer>((resolve) => doc.on('end', () => resolve(Buffer.concat(chunks))));

  const left = doc.page.margins.left;
  const width = doc.page.width - left - doc.page.margins.right;

  // --- En-tête
  doc.rect(0, 0, doc.page.width, 8).fill(NAVY);
  const logoW = drawLogo(doc, left, 22, 50);
  const ox = left + (logoW ? logoW + 12 : 0);
  const ow = width * 0.62 - (ox - left);
  doc.fillColor(NAVY).font('Helvetica-Bold').fontSize(15).text(String(org['organization.name']), ox, 28, { width: ow });
  doc.fillColor(GREY).font('Helvetica').fontSize(9);
  if (org['organization.address']) doc.text(String(org['organization.address']), ox, doc.y, { width: ow });
  if (org['organization.phone']) doc.text(`Tél. : ${org['organization.phone']}`, ox, doc.y, { width: ow });
  doc.text('Gestion du stock informatique - GESTOCK IT', ox, doc.y, { width: ow });

  doc.font('Helvetica-Bold').fontSize(18).fillColor(INK).text(TITLE, left, 28, { width, align: 'right' });
  doc.font('Helvetica').fontSize(11).fillColor(NAVY).text(`N° ${t.number}`, { width, align: 'right' });
  doc.fontSize(9).fillColor(GREY).text(fmtDate(t.transferDate), { width, align: 'right' });

  // --- Origine -> destination
  let y = 105;
  const boxW = (width - 40) / 2;
  const place = (label: string, name: string, x: number) => {
    doc.roundedRect(x, y, boxW, 44, 4).lineWidth(0.8).strokeColor(LINE).stroke();
    doc.font('Helvetica-Bold').fontSize(8).fillColor(GREY).text(label, x + 10, y + 8, { width: boxW - 20 });
    doc.font('Helvetica-Bold').fontSize(11).fillColor(INK).text(name, x + 10, y + 21, { width: boxW - 20, height: 14, ellipsis: true });
  };
  place("EMPLACEMENT D'ORIGINE", t.fromLocation.name, left);
  doc.font('Helvetica-Bold').fontSize(16).fillColor(NAVY).text('>', left + boxW, y + 13, { width: 40, align: 'center' });
  place('EMPLACEMENT DE DESTINATION', t.toLocation.name, left + boxW + 40);
  y += 54;

  // --- Informations
  const info: [string, string][] = [
    ['Budget', t.budget === 'INVESTISSEMENT' ? 'Investissement' : 'Exploitation'],
    ['Motif', t.reason ?? '-'],
    ['Gestionnaire', `${person(t.createdBy)} - enregistré le ${fmtDate(t.createdAt)}`],
  ];
  doc.roundedRect(left, y, width, 8 + info.length * 13.5, 4).lineWidth(0.8).strokeColor(LINE).stroke();
  let iy = y + 7;
  for (const [k, v] of info) {
    doc.font('Helvetica-Bold').fontSize(8.5).fillColor(GREY).text(k.toUpperCase(), left + 10, iy, { width: 95 });
    doc.font('Helvetica').fontSize(9).fillColor(INK).text(v, left + 108, iy, { width: width - 118, height: 12, ellipsis: true });
    iy += 13.5;
  }
  y += 18 + info.length * 13.5;

  // --- Tableau des articles
  const cols = [{ h: 'N°', w: 24 }, { h: 'Désignation', w: 250 }, { h: 'Référence', w: 110 }, { h: 'Unité', w: 50 }, { h: 'Quantité', w: width - 434, r: true }];
  const header = (yy: number) => {
    doc.rect(left, yy, width, 18).fill(NAVY);
    let x = left;
    doc.font('Helvetica-Bold').fontSize(8.5).fillColor('#ffffff');
    for (const c of cols) {
      doc.text(c.h, x + 4, yy + 5, { width: c.w - 8, align: c.r ? 'right' : 'left' });
      x += c.w;
    }
    return yy + 18;
  };
  y = header(y);
  t.items.forEach((item, idx) => {
    if (y > doc.page.height - 170) {
      doc.addPage();
      y = header(doc.page.margins.top);
    }
    const values = [String(idx + 1), item.article.designation, item.article.reference ?? '-', item.article.unitOfMeasure.abbreviation, String(item.quantity)];
    if (idx % 2 === 1) doc.rect(left, y, width, 17).fill('#f1f5f9');
    let x = left;
    doc.font('Helvetica').fontSize(8.5).fillColor(INK);
    cols.forEach((c, ci) => {
      doc.text(values[ci], x + 4, y + 5, { width: c.w - 8, align: c.r ? 'right' : 'left', height: 10, ellipsis: true });
      x += c.w;
    });
    y += 17;
  });
  doc.moveTo(left, y).lineTo(left + width, y).lineWidth(0.8).strokeColor(LINE).stroke();

  // --- Totaux
  y += 8;
  doc.font('Helvetica-Bold').fontSize(9.5).fillColor(INK).text(`${t.totals.lines} article(s) - quantité totale transférée : ${t.totals.quantity}`, left, y, { width });
  y += 20;
  if (t.observation) {
    doc.font('Helvetica-Bold').fontSize(8.5).fillColor(GREY).text('OBSERVATION', left, y);
    doc.font('Helvetica').fontSize(9).fillColor(INK).text(t.observation, left, y + 12, { width });
    y = doc.y + 10;
  }

  // --- Signatures : remise à l'origine, réception à la destination
  if (y > doc.page.height - 150) {
    doc.addPage();
    y = doc.page.margins.top;
  }
  y += 10;
  const signers: [string, string][] = [
    ['Remis par (Gestionnaire)', person(t.createdBy)],
    [`Reçu par (${t.toLocation.name})`, 'Nom, date et signature'],
  ];
  const sw = (width - 30) / 2;
  signers.forEach(([title, sub], i) => {
    const x = left + i * (sw + 30);
    doc.font('Helvetica-Bold').fontSize(9).fillColor(INK).text(title, x, y, { width: sw, align: 'center', height: 12, ellipsis: true });
    doc.font('Helvetica').fontSize(8).fillColor(GREY).text(sub, x, y + 13, { width: sw, align: 'center' });
    doc.moveTo(x + 20, y + 70).lineTo(x + sw - 20, y + 70).lineWidth(0.6).strokeColor(LINE).stroke();
  });

  // --- Mention d'annulation
  if (t.status === 'ANNULE') {
    doc.save();
    doc.rotate(-30, { origin: [doc.page.width / 2, doc.page.height / 2] });
    doc.font('Helvetica-Bold').fontSize(80).fillColor('#dc2626').opacity(0.18)
      .text('ANNULÉ', 0, doc.page.height / 2 - 50, { width: doc.page.width, align: 'center' });
    doc.restore();
    doc.opacity(1).font('Helvetica-Bold').fontSize(9).fillColor('#dc2626')
      .text(`Annulé le ${t.cancelledAt ? fmtDate(t.cancelledAt) : ''} par ${person(t.cancelledBy)} - Motif : ${t.cancelReason ?? ''}`, left, doc.page.height - 75, { width });
  }

  // --- Pied de page (toutes les pages)
  const range = doc.bufferedPageRange();
  for (let i = range.start; i < range.start + range.count; i++) {
    doc.switchToPage(i);
    const bottom = doc.page.margins.bottom;
    doc.page.margins.bottom = 0;
    doc.font('Helvetica').fontSize(7.5).fillColor(GREY).text(
      `${TITLE} ${t.number} - document généré le ${fmtDate(new Date())} par GESTOCK IT - page ${i + 1}/${range.count}`,
      left, doc.page.height - 30, { width, align: 'center', lineBreak: false },
    );
    doc.page.margins.bottom = bottom;
  }
  doc.end();
  return done;
}
