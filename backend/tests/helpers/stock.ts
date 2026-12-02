import { randomUUID } from 'node:crypto';
import type { Express } from 'express';
import request from 'supertest';
import { prisma } from '../../src/config/prisma';
import { bearer } from './auth';

const uid = () => randomUUID().slice(0, 6).toUpperCase();

/** Prépare référentiels, fournisseur, bénéficiaire et articles pour les tests de mouvements. */
export async function stockFixture(app: Express, saToken: string) {
  const s = uid();
  const post = (path: string, body: object) => request(app).post(`/api/${path}`).set(bearer(saToken)).send(body).then((r) => {
    if (r.status !== 201) throw new Error(`${path} : ${r.status} ${JSON.stringify(r.body)}`);
    return r.body.data;
  });
  const category = await post('categories', { code: `C${s}`, name: `Catégorie ${s}` });
  const uom = await post('units-of-measure', { name: `Pièce ${s}`, abbreviation: `p${s}` });
  const supplier = await post('suppliers', { code: `F${s}`, name: `Fournisseur ${s}` });
  const dep = await post('departments', { code: `D${s}`, name: `Département ${s}` });
  const dir = await post('directions', { code: `DI${s}`, name: `Direction ${s}`, parentId: dep.id });
  const unit = await post('units', { code: `U${s}`, name: `Unité ${s}`, parentId: dir.id });
  const service = await post('services', { code: `S${s}`, name: `Service ${s}`, parentId: unit.id });
  const beneficiary = await post('beneficiaries', {
    matricule: `M${s}`, lastName: 'KALALA', firstName: 'Jean',
    departmentId: dep.id, directionId: dir.id, unitId: unit.id, serviceId: service.id,
  });
  const article = (initialStock: number, designation = `Article ${uid()}`) =>
    post('articles', { designation, categoryId: category.id, unitOfMeasureId: uom.id, initialStock, minThreshold: 2, criticalThreshold: 1 });
  const stock = async (articleId: string) => (await prisma.stockBalance.findUniqueOrThrow({ where: { articleId } })).quantity;
  return { category, uom, supplier, dep, dir, unit, service, beneficiary, article, stock, s };
}

/**
 * Date de référence (10:00 UTC) dont la fenêtre [jour + before, jour + after] ne contient
 * encore aucun mouvement : la base de test est conservée d'une exécution à l'autre, et les
 * totaux des analyses portent sur toute la période, pas seulement sur les données du test.
 */
export async function freeWindow(before: number, after: number): Promise<Date> {
  for (let attempt = 0; attempt < 100; attempt++) {
    const day = new Date(Date.UTC(2001 + Math.floor(Math.random() * 20), 0, 1, 10));
    day.setUTCDate(day.getUTCDate() + Math.floor(Math.random() * 365));
    const from = new Date(day);
    from.setUTCDate(from.getUTCDate() + before - 2); // marge pour les journées locales (fuseau)
    const to = new Date(day);
    to.setUTCDate(to.getUTCDate() + after + 2);
    if ((await prisma.stockMovement.count({ where: { movementDate: { gte: from, lte: to } } })) === 0) return day;
  }
  throw new Error('Aucune période libre trouvée dans la base de test');
}
