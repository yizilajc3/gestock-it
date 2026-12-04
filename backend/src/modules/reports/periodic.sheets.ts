import type { PeriodicReport } from '../alerts/report.service';
import type { ReportMeta, Sheet } from './export';

const fr = (d: string) => new Date(d).toLocaleDateString('fr-FR', { timeZone: 'Africa/Kinshasa' });

/** Feuilles du rapport périodique (export Excel / PDF et pièce jointe de l'email). */
export function periodicReportSheets(r: PeriodicReport): Sheet[] {
  const subtitle = `Du ${fr(`${r.period.from}T12:00:00Z`)} au ${fr(`${r.period.to}T12:00:00Z`)} - ${r.totals.quantity} unité(s) sortie(s), ${r.totals.movements} bon(s)`;
  const stockCols = [
    { header: 'Article', key: 'designation', width: 40 },
    { header: 'Disponible', key: 'available', width: 12, type: 'int' as const }, { header: 'Seuil minimum', key: 'minThreshold', width: 14, type: 'int' as const },
  ];
  return [
    {
      name: 'Articles', title: 'Rapport périodique - articles les plus sortis', subtitle,
      columns: [{ header: 'Article', key: 'designation', width: 40 }, { header: 'Quantité', key: 'quantity', width: 12, type: 'int' }, { header: 'Unité', key: 'unit', width: 8 }, { header: 'Bons', key: 'movements', width: 8, type: 'int' }],
      rows: r.topArticles,
    },
    { name: 'Départements', title: 'Rapport périodique - départements', subtitle, columns: [{ header: 'Département', key: 'name', width: 40 }, { header: 'Quantité', key: 'quantity', width: 12, type: 'int' }, { header: 'Bons', key: 'movements', width: 8, type: 'int' }], rows: r.departments },
    { name: 'Ruptures', title: 'Rapport périodique - articles en rupture', subtitle, columns: stockCols, rows: r.outOfStock },
    { name: 'Stock faible', title: 'Rapport périodique - articles en stock faible', subtitle, columns: stockCols, rows: r.lowStock },
    {
      name: 'Réapprovisionnement', title: 'Rapport périodique - recommandations de réapprovisionnement', subtitle,
      columns: [...stockCols, { header: 'Consommé (période)', key: 'consumedInPeriod', width: 16, type: 'int' }, { header: 'Quantité conseillée', key: 'suggestedQuantity', width: 16, type: 'int' }, { header: 'Unité', key: 'unit', width: 8 }],
      rows: r.recommendations,
      description: 'Quantité conseillée : de quoi revenir au double du seuil minimum, ou couvrir 30 jours au rythme observé si c’est davantage.',
    },
  ];
}

const n = (v: number) => v.toLocaleString('fr-FR').replace(/\u202f|\u00a0/g, ' ');

/** Présentation du rapport périodique (PDF) : chiffres clés et recommandations. */
export function periodicReportMeta(r: PeriodicReport): ReportMeta {
  const top = r.topArticles[0];
  return {
    title: 'Rapport périodique de consommation',
    subtitle: `Du ${fr(`${r.period.from}T12:00:00Z`)} au ${fr(`${r.period.to}T12:00:00Z`)} (${r.period.days} jours)`,
    summary: [
      { label: 'Unités sorties', value: n(r.totals.quantity) },
      { label: 'Bons de sortie', value: n(r.totals.movements) },
      { label: 'Départements servis', value: n(r.departments.length) },
      { label: 'En rupture', value: n(r.outOfStock.length), tone: r.outOfStock.length ? 'bad' : 'good' },
      { label: 'Stock faible', value: n(r.lowStock.length), tone: r.lowStock.length ? 'warn' : 'good' },
      { label: 'À commander', value: n(r.recommendations.length), tone: r.recommendations.length ? 'warn' : 'good' },
    ],
    notes: [
      ...(top ? [`Article le plus sorti : ${top.designation} (${n(top.quantity)} ${top.unit}).`] : []),
      ...(r.outOfStock.length ? [`Ruptures : ${r.outOfStock.slice(0, 6).map((a) => a.designation).join(', ')}${r.outOfStock.length > 6 ? '...' : ''}.`] : []),
      ...r.recommendations.slice(0, 5).map((a) => `Commander ${n(a.suggestedQuantity)} ${a.unit} de ${a.designation} (disponible ${n(a.available)}, ${n(a.consumedInPeriod)} consommé(s) sur la période).`),
      ...(!r.recommendations.length ? ['Aucun réapprovisionnement nécessaire selon la consommation observée.'] : []),
    ],
  };
}
