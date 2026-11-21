import { z } from 'zod';
import { addDays, startOfLocalDay } from '../modules/analytics/period';
import { getSetting } from '../modules/settings/settings.service';
import { AppError } from './AppError';

/**
 * Filtres de dates « du … au … » saisis à l'écran : des journées LOCALES de l'organisation
 * (paramètre app.timezone, ex. Africa/Kinshasa), bornes incluses.
 * « au 15/11 » couvre donc le 15/11 jusqu'à 23:59:59.999 heure locale, quel que soit le fuseau
 * du serveur ou du navigateur.
 */
export const localDateParam = (label: 'début' | 'fin') =>
  z.string().regex(/^\d{4}-\d{2}-\d{2}$/, `Date de ${label} invalide (AAAA-MM-JJ)`).optional();

export interface LocalDayRange { gte?: Date; lte?: Date }

/** Bornes UTC d'un intervalle de journées locales ; undefined si aucune date. */
export async function localDayRange(from?: string, to?: string): Promise<LocalDayRange | undefined> {
  if (!from && !to) return undefined;
  if (from && to && from > to) throw AppError.badRequest('La date de début doit précéder la date de fin');
  const tz = String(await getSetting('app.timezone'));
  return {
    gte: from ? startOfLocalDay(tz, from) : undefined,
    lte: to ? new Date(startOfLocalDay(tz, addDays(to, 1)).getTime() - 1) : undefined,
  };
}
