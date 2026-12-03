import { localDate } from '../analytics/period';
import { AppError } from '../../utils/AppError';
import { getSetting } from './settings.service';

/**
 * Clôture des exercices (années civiles, heure locale de l'organisation). Un exercice clos
 * est figé : plus aucun bon daté de cette année, plus d'annulation de ses bons, plus de
 * réaffectation datée de cette année ni de modification de son plan d'affectation.
 * Seul le Super Administrateur clôt ou rouvre un exercice (tracé dans l'audit).
 */

/** Dernier exercice clos (0 : aucun). */
export async function closedThroughYear(): Promise<number> {
  return Number(await getSetting('stock.closedThroughYear')) || 0;
}

/** Exercice (année locale) d'un instant. */
export async function exerciseOf(at: Date): Promise<number> {
  return Number(localDate(String(await getSetting('app.timezone')), at).slice(0, 4));
}

export async function assertOpenYear(year: number, what: string) {
  const closed = await closedThroughYear();
  if (year <= closed) {
    throw new AppError(409, `L'exercice ${year} est clos (clôture jusqu'à ${closed}) : ${what} n'est plus possible`, 'EXERCICE_CLOS');
  }
}

export async function assertOpenDate(at: Date, what: string) {
  await assertOpenYear(await exerciseOf(at), what);
}
