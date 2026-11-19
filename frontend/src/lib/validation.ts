import { z } from 'zod';

/** Même politique que l'API (backend/src/utils/password.ts). */
export const passwordPolicy = z
  .string()
  .min(10, 'Au moins 10 caractères')
  .max(128, 'Au maximum 128 caractères')
  .regex(/[a-z]/, 'Au moins une minuscule')
  .regex(/[A-Z]/, 'Au moins une majuscule')
  .regex(/[0-9]/, 'Au moins un chiffre');

export const PASSWORD_RULES = [
  { label: '10 caractères minimum', test: (v: string) => v.length >= 10 },
  { label: 'Une minuscule', test: (v: string) => /[a-z]/.test(v) },
  { label: 'Une majuscule', test: (v: string) => /[A-Z]/.test(v) },
  { label: 'Un chiffre', test: (v: string) => /[0-9]/.test(v) },
];
