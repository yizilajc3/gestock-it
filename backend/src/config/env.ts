import 'dotenv/config';
import { z } from 'zod';

/**
 * Validation stricte des variables d'environnement au démarrage.
 * L'application refuse de démarrer si une variable est absente ou invalide.
 */
const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  PORT: z.coerce.number().int().positive().default(4000),
  DATABASE_URL: z.string().min(1, 'DATABASE_URL est requise'),
  CORS_ORIGIN: z.string().default('http://localhost:5173'),
  JWT_ACCESS_SECRET: z.string().min(32, 'JWT_ACCESS_SECRET doit contenir au moins 32 caractères'),
  JWT_REFRESH_SECRET: z.string().min(32, 'JWT_REFRESH_SECRET doit contenir au moins 32 caractères'),
  JWT_ACCESS_EXPIRES_IN: z.string().default('15m'),
  JWT_REFRESH_EXPIRES_DAYS: z.coerce.number().int().positive().default(7),
  LOGIN_MAX_ATTEMPTS: z.coerce.number().int().positive().default(5),
  LOGIN_WINDOW_MINUTES: z.coerce.number().int().positive().default(15),
  /** Nombre maximal de tentatives de connexion par adresse IP et par fenêtre */
  LOGIN_RATE_LIMIT: z.coerce.number().int().positive().default(20),
  /** Déconnexion après inactivité si aucun paramètre n'est défini en base */
  SESSION_IDLE_MINUTES: z.coerce.number().int().positive().default(30),
  /** Interface compilée servie par l'API si ce dossier existe (relatif au dossier de l'API) */
  FRONTEND_DIST: z.string().default('../frontend/dist'),
  UPLOAD_DIR: z.string().default('uploads'),
  UPLOAD_MAX_SIZE_MB: z.coerce.number().positive().default(5),
  /** Dossier des sauvegardes automatiques (relatif au dossier de l'API) */
  BACKUP_DIR: z.string().default('../backups'),
  /** Outil de sauvegarde MariaDB ; détecté automatiquement (XAMPP, mariadb-dump, mysqldump) si absent */
  MYSQLDUMP_PATH: z.string().optional(),
  /** Clé de chiffrement des secrets stockés en base (mot de passe SMTP). Dérivée de JWT_REFRESH_SECRET si absente. */
  SETTINGS_ENCRYPTION_KEY: z.string().min(32, 'SETTINGS_ENCRYPTION_KEY doit contenir au moins 32 caractères').optional(),
  /** smtp = envoi réel ; json = aucun envoi, message conservé (tests, démonstration) */
  MAIL_TRANSPORT: z.enum(['smtp', 'json']).default('smtp'),
  /** Adresse publique de l'application (liens dans les emails) */
  APP_URL: z.string().url().default('http://localhost:5173'),
  /** Délai avant l'envoi d'une alerte par email : une alerte résolue entre-temps n'est pas envoyée */
  ALERT_EMAIL_DELAY_MS: z.coerce.number().int().min(0).max(600_000).default(5000),
  /** Active les tâches planifiées node-cron (désactivées pendant les tests) */
  /** Cookie de session « Secure » (HTTPS obligatoire). Par défaut : activé en production. */
  COOKIE_SECURE: z.enum(['true', 'false']).optional(),
  JOBS_ENABLED: z
    .enum(['true', 'false'])
    .default('true')
    .transform((v) => v === 'true'),
});

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  console.error('❌ Configuration invalide :');
  for (const issue of parsed.error.issues) {
    console.error(`   - ${issue.path.join('.')} : ${issue.message}`);
  }
  process.exit(1);
}

export const env = parsed.data;
export const isProd = env.NODE_ENV === 'production';
export const cookieSecure = env.COOKIE_SECURE ? env.COOKIE_SECURE === 'true' : isProd;
