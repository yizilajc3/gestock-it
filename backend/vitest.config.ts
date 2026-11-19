import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    env: {
      NODE_ENV: 'test',
      DATABASE_URL: process.env.DATABASE_URL ?? 'postgresql://gestock:gestock_dev_password@localhost:5432/gestock_it?schema=public',
      JWT_ACCESS_SECRET: 'test_access_secret_0123456789_0123456789',
      JWT_REFRESH_SECRET: 'test_refresh_secret_0123456789_0123456789',
    },
  },
});
