import PDFDocument from 'pdfkit';
import { drawLogo } from '../../utils/pdfLogo';
import { getSettings } from '../settings/settings.service';
import { totalsOf, type MovementFull } from './movements.service';
import { exitDestination, RETURN_LABEL } from './targets';

const TITLES = { ENTREE: "BON D'ENTRÉE", SORTIE: 'BON DE SORTIE', REGULARISATION: 'BON DE RÉGULARISATION' } as const;
const NAVY = '#1e3a8a';
const GREY = '#64748b';
const LINE = '#cbd5e1';

const fmtDate = (d: Date) =>
  d.toLocaleString('fr-FR', { dateStyle: 'long', timeStyle: 'short', timeZone: 'Africa/Kinshasa' });
const fmtNumber = (n: number) => n.toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).replace(/ | /g, ' ');
const person = (u: { firstName: string; lastName: string } | null) => (u ? `${u.firstName} ${u.lastName}` : '');

/**
 * Génère le bon PDF (A4) d'un mouvement : en-tête de l'organisation, références,
 * tableau des articles, totaux, observations, blocs de signature et mention
 * « ANNULÉ » en filigrane le cas échéant.
 */
export async function renderVoucherPdf(m: MovementFull): Promise<Buffer> {
  const org = await getSettings(['organization.name', 'organization.address', 'organization.phone']);
  const doc = new PDFDocument({ size: 'A4', margin: 40, bufferPages: true, info: { Title: `${TITLES[m.type]} ${m.number}`, Author: 'GESTOCK IT' } });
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

  doc.font('Helvetica-Bold').fontSize(18).fillColor('#0f172a').text(TITLES[m.type], left, 28, { width, align: 'right' });
  doc.font('Helvetica').fontSize(11).fillColor(NAVY).text(`N° ${m.number}`, { width, align: 'right' });
  doc.fontSize(9).fillColor(GREY).text(fmtDate(m.movementDate), { width, align: 'right' });
  // Bon d'avant la mise en service : saisi après coup, sans effet sur le stock actuel
  if (m.isHistorical) doc.font('Helvetica-Bold').fontSize(8.5).fillColor(NAVY).text("REPRISE D'HISTORIQUE", { width, align: 'right' });

  // --- Bloc d'informations
  let y = 105;
  doc.roundedRect(left, y, width, 78, 4).lineWidth(0.8).strokeColor(LINE).stroke();
  const info: [string, string][] = [];
  if (m.type === 'ENTREE') {
    if (m.supplier) {
      info.push(['Fournisseur', m.supplier.name]);
      info.push(['Facture / BL', m.invoiceNumber ?? '-']);
    } else {
      // Bon de retour : équipement affecté rendu par un département
      info.push(['Origine', `${RETURN_LABEL}${m.department ? ` - ${m.department.name}` : ''}`]);
      info.push(['Motif', m.reason ?? '']);
    }
  } else if (m.type === 'SORTIE' && m.beneficiary) {
    const b = m.beneficiary;
    info.push(['Bénéficiaire', `${[b.lastName, b.middleName, b.firstName].filter(Boolean).join(' ')}`]);
    info.push(['Fonction', b.jobTitle ?? '-']);
    info.push(['Rattachement', [m.department?.name, m.unit?.name, m.service?.name].filter(Boolean).join(' > ')]);
    info.push(['Motif', m.reason ?? '']);
  } else if (m.type === 'SORTIE') {
    info.push(['Destinataire', exitDestination(m)]);
    info.push(['Rattachement', [m.department?.name, m.unit?.name, m.service?.name].filter(Boolean).join(' > ')]);
    info.push(['Motif', m.reason ?? '']);
  } else {
    info.push(['Justification', m.reason ?? '']);
  }
  info.push(['Gestionnaire', `${person(m.createdBy)} - enregistré le ${fmtDate(m.createdAt)}`]);
  let iy = y + 8;
  for (const [k, v] of info.slice(0, 5)) {
    doc.font('Helvetica-Bold').fontSize(8.5).fillColor(GREY).text(k.toUpperCase(), left + 10, iy, { width: 95 });
    doc.font('Helvetica').fontSize(9).fillColor('#0f172a').text(v, left + 108, iy, { width: width - 118, height: 12, ellipsis: true });
    iy += 13.5;
  }

  // --- Tableau des lignes
  y += 92;
  const priced = m.type === 'ENTREE';
  const cols = priced
    ? [{ h: 'N°', w: 24 }, { h: 'Désignation', w: 240 }, { h: 'Unité', w: 40 }, { h: 'Quantité', w: 55, r: true }, { h: 'P.U.', w: 70, r: true }, { h: 'Montant', w: width - 429, r: true }]
    : m.type === 'REGULARISATION'
      ? [{ h: 'N°', w: 24 }, { h: 'Désignation', w: 285 }, { h: 'Unité', w: 45 }, { h: 'Sens', w: 55 }, { h: 'Quantité', w: width - 409, r: true }]
      : [{ h: 'N°', w: 24 }, { h: 'Désignation', w: 320 }, { h: 'Unité', w: 50 }, { h: 'Quantité', w: width - 394, r: true }];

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

  m.items.forEach((item, idx) => {
    if (y > doc.page.height - 170) {
      doc.addPage();
      y = header(doc.page.margins.top);
    }
    const values = priced
      ? [String(idx + 1), item.article.designation, item.article.unitOfMeasure.abbreviation, String(item.quantity),
         item.unitPrice !== null ? fmtNumber(Number(item.unitPrice)) : '-',
         item.unitPrice !== null ? fmtNumber(Number(item.unitPrice) * item.quantity) : '-']
      : m.type === 'REGULARISATION'
        ? [String(idx + 1), item.article.designation, item.article.unitOfMeasure.abbreviation, item.direction === 'ENTRANT' ? 'Ajout' : 'Retrait', String(item.quantity)]
        : [String(idx + 1), item.article.designation, item.article.unitOfMeasure.abbreviation, String(item.quantity)];
    if (idx % 2 === 1) doc.rect(left, y, width, 17).fill('#f1f5f9');
    let x = left;
    doc.font('Helvetica').fontSize(8.5).fillColor('#0f172a');
    cols.forEach((c, ci) => {
      doc.text(values[ci], x + 4, y + 5, { width: c.w - 8, align: c.r ? 'right' : 'left', height: 10, ellipsis: true });
      x += c.w;
    });
    y += 17;
  });
  doc.moveTo(left, y).lineTo(left + width, y).lineWidth(0.8).strokeColor(LINE).stroke();

  // --- Totaux
  const t = totalsOf(m);
  y += 8;
  doc.font('Helvetica-Bold').fontSize(9.5).fillColor('#0f172a');
  doc.text(`${t.lines} article(s) - quantité totale : ${t.quantity}`, left, y, { width: width / 2 });
  if (priced && t.value !== null) doc.text(`Montant total : ${fmtNumber(t.value)}`, left + width / 2, y, { width: width / 2, align: 'right' });
  y += 20;

  if (m.observation) {
    doc.font('Helvetica-Bold').fontSize(8.5).fillColor(GREY).text('OBSERVATION', left, y);
    doc.font('Helvetica').fontSize(9).fillColor('#0f172a').text(m.observation, left, y + 12, { width });
    y = doc.y + 10;
  }

  // --- Signatures
  if (y > doc.page.height - 150) {
    doc.addPage();
    y = doc.page.margins.top;
  }
  y += 10;
  const signers =
    m.type === 'ENTREE' ? ['Le Gestionnaire (GESMAT)', 'Le Livreur / Fournisseur'] :
    m.type === 'SORTIE' ? ['Le Gestionnaire (GESMAT)', 'Le Bénéficiaire'] :
    ['Le Gestionnaire (GESMAT)', 'Le Responsable'];
  const sw = (width - 30) / 2;
  signers.forEach((s, i) => {
    const x = left + i * (sw + 30);
    doc.font('Helvetica-Bold').fontSize(9).fillColor('#0f172a').text(s, x, y, { width: sw, align: 'center' });
    doc.font('Helvetica').fontSize(8).fillColor(GREY).text(i === 0 ? person(m.createdBy) : 'Nom, date et signature', x, y + 13, { width: sw, align: 'center' });
    doc.moveTo(x + 20, y + 70).lineTo(x + sw - 20, y + 70).lineWidth(0.6).strokeColor(LINE).stroke();
  });

  // --- Mention d'annulation
  if (m.status === 'ANNULE') {
    doc.save();
    doc.rotate(-30, { origin: [doc.page.width / 2, doc.page.height / 2] });
    doc.font('Helvetica-Bold').fontSize(80).fillColor('#dc2626').opacity(0.18)
      .text('ANNULÉ', 0, doc.page.height / 2 - 50, { width: doc.page.width, align: 'center' });
    doc.restore();
    doc.opacity(1).font('Helvetica-Bold').fontSize(9).fillColor('#dc2626')
      .text(`Annulé le ${m.cancelledAt ? fmtDate(m.cancelledAt) : ''} par ${person(m.cancelledBy)} - Motif : ${m.cancelReason ?? ''}`, left, doc.page.height - 75, { width });
  }

  // --- Pied de page (toutes les pages)
  const range = doc.bufferedPageRange();
  for (let i = range.start; i < range.start + range.count; i++) {
    doc.switchToPage(i);
    // Le pied de page est écrit dans la marge basse : on la neutralise pour éviter un saut de page
    const bottom = doc.page.margins.bottom;
    doc.page.margins.bottom = 0;
    doc.font('Helvetica').fontSize(7.5).fillColor(GREY).text(
      `${TITLES[m.type]} ${m.number} - document généré le ${fmtDate(new Date())} par GESTOCK IT - page ${i + 1}/${range.count}`,
      left, doc.page.height - 30, { width, align: 'center', lineBreak: false },
    );
    doc.page.margins.bottom = bottom;
  }
  doc.end();
  return done;
}
