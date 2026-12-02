export type AlertType = 'STOCK_FAIBLE' | 'RUPTURE' | 'FORTE_CONSOMMATION' | 'RAPPORT_PERIODIQUE' | 'LICENCE_EXPIRATION';
export type NotificationLevel = 'INFO' | 'SUCCES' | 'AVERTISSEMENT' | 'CRITIQUE';

export interface AppNotification {
  id: string;
  level: NotificationLevel;
  title: string;
  message: string;
  link: string | null;
  alertType: AlertType | null;
  readAt: string | null;
  createdAt: string;
}

export interface AlertLog {
  id: string;
  type: AlertType;
  status: 'ACTIVE' | 'RESOLUE';
  title: string;
  message: string;
  quantityAtTrigger: number | null;
  payload: Record<string, unknown> | null;
  emailSentAt: string | null;
  emailError: string | null;
  triggeredAt: string;
  resolvedAt: string | null;
  article: {
    id: string; code: string; designation: string; minThreshold: number; criticalThreshold: number;
    unitOfMeasure: { abbreviation: string }; balance: { quantity: number } | null; defaultSupplier: { name: string } | null;
  } | null;
}

export interface AlertRule {
  id: string;
  type: AlertType;
  name: string;
  description: string | null;
  enabled: boolean;
  notifyInApp: boolean;
  notifyEmail: boolean;
  cronSchedule: string;
  parameters: Record<string, number>;
  emailRecipients: string[];
  lastRunAt: string | null;
}

export const ALERT_META: Record<Exclude<AlertType, 'RAPPORT_PERIODIQUE' | 'LICENCE_EXPIRATION'>, { title: string; description: string; path: string }> = {
  STOCK_FAIBLE: { title: 'Stock faible', description: 'Articles dont le stock disponible a atteint le seuil minimum.', path: '/alertes/stock-faible' },
  RUPTURE: { title: 'Ruptures', description: 'Articles dont le stock disponible est à zéro.', path: '/alertes/ruptures' },
  FORTE_CONSOMMATION: { title: 'Forte consommation', description: 'Consommables dont les sorties augmentent fortement par rapport à la période précédente.', path: '/alertes/forte-consommation' },
};

export const timeAgo = (iso: string) => {
  const s = Math.round((Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 60) return "à l'instant";
  if (s < 3600) return `il y a ${Math.floor(s / 60)} min`;
  if (s < 86400) return `il y a ${Math.floor(s / 3600)} h`;
  if (s < 7 * 86400) return `il y a ${Math.floor(s / 86400)} j`;
  return new Date(iso).toLocaleDateString('fr-FR');
};
