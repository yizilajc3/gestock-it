import { PrismaClient } from '@prisma/client';
import { isProd } from './env';

/** Instance unique du client Prisma (évite les connexions multiples en mode watch). */
const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };

export const prisma =
  globalForPrisma.prisma ??
  new PrismaClient({
    log: isProd ? ['error'] : ['warn', 'error'],
  });

if (!isProd) globalForPrisma.prisma = prisma;
