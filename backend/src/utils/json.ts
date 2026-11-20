import type { Prisma } from '@prisma/client';

/** Liste de chaînes stockée en JSON (MariaDB n'a pas de type tableau) : valeur sûre même si la donnée est altérée. */
export function stringList(value: Prisma.JsonValue | null | undefined): string[] {
  return Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : [];
}
