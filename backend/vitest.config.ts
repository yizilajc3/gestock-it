import { defineConfig } from 'vitest/config';

/**
 * Les tests utilisent une base DÉDIÉE (gestock_it_test), réinitialisée
 * (migrations appliquées) avant chaque exécution : la base de développement
 * n'est jamais touchée.
 */
export const TEST_DATABASE_URL =
  process.env.TEST_DATABASE_URL ??
  'mysql://gestock:gestock_dev_password@127.0.0.1:3306/gestock_it_test';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    globalSetup: ['tests/globalSetup.ts'],
    fileParallelism: false,
    testTimeout: 20_000,
    hookTimeout: 120_000,
    env: {
      NODE_ENV: 'test',
      DATABASE_URL: TEST_DATABASE_URL,
      JWT_ACCESS_SECRET: 'test_access_secret_0123456789_0123456789',
      JWT_REFRESH_SECRET: 'test_refresh_secret_0123456789_0123456789',
      LOGIN_RATE_LIMIT: '10000',
      UPLOAD_DIR: 'uploads-test',
      BACKUP_DIR: 'backups-test',
      MAIL_TRANSPORT: 'json',
      JOBS_ENABLED: 'false',
      ALERT_EMAIL_DELAY_MS: '300',
    },
  },
});
