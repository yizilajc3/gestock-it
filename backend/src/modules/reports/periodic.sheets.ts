import type { PeriodicReport } from '../alerts/report.service';
import type { Sheet } from './export';

const fr = (d: string) => new Date(d).toLocaleDateString('fr-FR', { timeZone: 'Africa/Kinshasa' });

/** Feuilles du rapport périodique (export Excel / PDF et pièce jointe de l'email). */
export function periodicReportSheets(r: PeriodicReport): Sheet[] {
  const subtitle = `Du ${fr(`${r.period.from}T12:00:00Z`)} au ${fr(`${r.period.to}T12:00:00Z`)} - ${r.totals.quantity} unité(s) sortie(s), ${r.totals.movements} bon(s)`;
  const stockCols = [
    { header: 'Code', key: 'code', width: 12 }, { header: 'Article', key: 'designation', width: 40 },
    { header: 'Disponible', key: 'available', width: 12, type: 'int' as const }, { header: 'Seuil minimum', key: 'minThreshold', width: 14, type: 'int' as const },
  ];
  return [
    {
      name: 'Articles', title: 'Rapport périodique - articles les plus sortis', subtitle,
      columns: [{ header: 'Code', key: 'code', width: 12 }, { header: 'Article', key: 'designation', width: 40 }, { header: 'Quantité', key: 'quantity', width: 12, type: 'int' }, { header: 'Unité', key: 'unit', width: 8 }, { header: 'Bons', key: 'movements', width: 8, type: 'int' }],
      rows: r.topArticles,
    },
    { name: 'Départements', title: 'Rapport périodique - départements', subtitle, columns: [{ header: 'Département', key: 'name', width: 40 }, { header: 'Quantité', key: 'quantity', width: 12, type: 'int' }, { header: 'Bons', key: 'movements', width: 8, type: 'int' }], rows: r.departments },
    { name: 'Ruptures', title: 'Rapport périodique - articles en rupture', subtitle, columns: stockCols, rows: r.outOfStock },
    { name: 'Stock faible', title: 'Rapport périodique - articles en stock faible', subtitle, columns: stockCols, rows: r.lowStock },
    {
      name: 'Réapprovisionnement', title: 'Rapport périodique - recommandations de réapprovisionnement', subtitle,
      columns: [...stockCols, { header: 'Consommé (période)', key: 'consumedInPeriod', width: 16, type: 'int' }, { header: 'Quantité conseillée', key: 'suggestedQuantity', width: 16, type: 'int' }, { header: 'Unité', key: 'unit', width: 8 }],
      rows: r.recommendations,
    },
  ];
}
