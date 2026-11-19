import { env } from './config/env';
import { prisma } from './config/prisma';
import { createApp } from './app';

const app = createApp();

const server = app.listen(env.PORT, () => {
  console.log(`✅ API GESTOCK IT démarrée sur http://localhost:${env.PORT}/api (${env.NODE_ENV})`);
});

/** Arrêt propre : fermeture du serveur HTTP puis de la connexion PostgreSQL. */
async function shutdown(signal: string) {
  console.log(`\n${signal} reçu, arrêt en cours...`);
  server.close(async () => {
    await prisma.$disconnect();
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 10_000).unref();
}

process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));
