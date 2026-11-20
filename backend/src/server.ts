import { env } from './config/env';
import { prisma } from './config/prisma';
import { createApp } from './app';
import { reloadScheduler, stopScheduler } from './jobs/scheduler';

const app = createApp();

const server = app.listen(env.PORT, () => {
  console.log(`✅ API GESTOCK IT démarrée sur http://localhost:${env.PORT}/api (${env.NODE_ENV})`);
  // Tâches planifiées : alertes de stock, forte consommation, rapport périodique
  if (env.JOBS_ENABLED && env.NODE_ENV !== 'test') {
    reloadScheduler().catch((e) => console.error('[TÂCHES] Démarrage impossible', e));
  }
});

/** Arrêt propre : fermeture du serveur HTTP puis de la connexion PostgreSQL. */
async function shutdown(signal: string) {
  console.log(`\n${signal} reçu, arrêt en cours...`);
  stopScheduler();
  server.close(async () => {
    await prisma.$disconnect();
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 10_000).unref();
}

process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));
