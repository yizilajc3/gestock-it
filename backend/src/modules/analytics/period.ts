import type { Budget } from '@prisma/client';
import { z } from 'zod';
import { AppError } from '../../utils/AppError';
import { budgetParam } from '../../utils/budget';

export const PERIOD_PRESETS = ['today', 'week', 'month', '15d', '30d', 'custom'] as const;
export type PeriodPreset = (typeof PERIOD_PRESETS)[number];

export const periodQuery = z.object({
  budget: budgetParam,
  period: z.enum(PERIOD_PRESETS).default('30d'),
  from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Date de début invalide (AAAA-MM-JJ)').optional(),
  to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Date de fin invalide (AAAA-MM-JJ)').optional(),
});

export interface Period {
  preset: PeriodPreset;
  from: Date;
  to: Date;
  /** Bornes en dates locales (AAAA-MM-JJ, fuseau de l'organisation) */
  fromDate: string;
  toDate: string;
  days: number;
  label: string;
  timezone: string;
  /** Espace (budget) filtré ; absent = les deux budgets */
  budget?: Budget;
}

/** Décalage (minutes) d'un fuseau horaire à une date donnée. */
export function offsetMinutes(timeZone: string, at: Date) {
  const part = new Intl.DateTimeFormat('en-US', { timeZone, timeZoneName: 'longOffset' })
    .formatToParts(at)
    .find((p) => p.type === 'timeZoneName')?.value ?? 'GMT';
  const m = /GMT([+-])(\d{2}):?(\d{2})?/.exec(part);
  return m ? (m[1] === '-' ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3] ?? 0)) : 0;
}

/** Date locale (AAAA-MM-JJ) d'un instant dans le fuseau. */
export function localDate(timeZone: string, at: Date) {
  return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(at);
}

/** Instant UTC correspondant à minuit (heure locale) d'une date AAAA-MM-JJ. */
export function startOfLocalDay(timeZone: string, ymd: string) {
  const utcMidnight = new Date(`${ymd}T00:00:00Z`);
  return new Date(utcMidnight.getTime() - offsetMinutes(timeZone, utcMidnight) * 60_000);
}

export function addDays(ymd: string, n: number) {
  const d = new Date(`${ymd}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

const fmt = (ymd: string) => ymd.split('-').reverse().join('/');

/**
 * Résout un filtre de période (aujourd'hui, cette semaine, ce mois, 15 / 30 derniers jours,
 * personnalisée) en bornes [from, to] calculées dans le fuseau de l'organisation.
 */
export function resolvePeriod(q: z.infer<typeof periodQuery>, timeZone: string, now = new Date()): Period {
  const today = localDate(timeZone, now);
  let fromDate: string;
  let toDate = today;
  let label: string;

  switch (q.period) {
    case 'today':
      fromDate = today;
      label = "Aujourd'hui";
      break;
    case 'week': {
      const dow = new Date(`${today}T12:00:00Z`).getUTCDay(); // 0 = dimanche
      fromDate = addDays(today, -((dow + 6) % 7)); // lundi
      label = 'Cette semaine';
      break;
    }
    case 'month':
      fromDate = `${today.slice(0, 7)}-01`;
      label = 'Ce mois';
      break;
    case '15d':
      fromDate = addDays(today, -14);
      label = '15 derniers jours';
      break;
    case '30d':
      fromDate = addDays(today, -29);
      label = '30 derniers jours';
      break;
    case 'custom':
      if (!q.from || !q.to) throw AppError.badRequest('Indiquez les dates de début et de fin de la période');
      if (q.from > q.to) throw AppError.badRequest('La date de début doit précéder la date de fin');
      fromDate = q.from;
      toDate = q.to;
      label = `Du ${fmt(q.from)} au ${fmt(q.to)}`;
      break;
  }

  const from = startOfLocalDay(timeZone, fromDate);
  const to = new Date(startOfLocalDay(timeZone, addDays(toDate, 1)).getTime() - 1);
  const days = Math.round((startOfLocalDay(timeZone, addDays(toDate, 1)).getTime() - from.getTime()) / 86_400_000);
  if (days > 3660) throw AppError.badRequest('Période trop longue (10 ans maximum)');
  return { preset: q.period, from, to, fromDate, toDate, days, label, timezone: timeZone, budget: q.budget };
}
