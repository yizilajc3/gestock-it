import ExcelJS from 'exceljs';
import type { Budget } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../../config/prisma';
import type { AuthUser } from '../../types/express.d';
import { AppError } from '../../utils/AppError';
import type { ClientInfo } from '../../utils/request';
import { createArticleSchema } from '../articles/articles.schemas';
import * as articles from '../articles/articles.service';
import { createBeneficiarySchema } from '../beneficiaries/beneficiaries.schemas';
import * as beneficiaries from '../beneficiaries/beneficiaries.service';
import { getSetting } from '../settings/settings.service';

/**
 * Import en masse depuis un classeur Excel (modèle fourni). Toujours en deux temps :
 * la simulation contrôle chaque ligne sans rien enregistrer ; l'import n'enregistre
 * que si TOUTES les lignes sont valides (sinon rien n'est créé et les erreurs sont listées).
 * Chaque création passe par le service habituel (mêmes contrôles, même journal d'audit).
 */
export const IMPORT_KINDS = ['articles', 'beneficiaries'] as const;
export type ImportKind = (typeof IMPORT_KINDS)[number];
export const MAX_ROWS = 2000;

interface Column { key: string; label: string; required?: boolean; help: string; example: string }

const COLUMNS: Record<ImportKind, Column[]> = {
  articles: [
    { key: 'code', label: 'Code', help: 'Facultatif : attribué automatiquement si vide', example: '' },
    { key: 'designation', label: 'Désignation', required: true, help: "Nom de l'article", example: 'Souris optique USB' },
    { key: 'reference', label: 'Référence', help: 'Référence fabricant', example: 'M-U0026' },
    { key: 'description', label: 'Description', help: 'Texte libre', example: '' },
    { key: 'category', label: 'Catégorie', required: true, help: 'Code ou nom d\'une catégorie existante', example: '' },
    { key: 'brand', label: 'Marque', help: "Nom d'une marque existante", example: '' },
    { key: 'model', label: 'Modèle', help: 'Texte libre', example: '' },
    { key: 'unit', label: 'Unité', required: true, help: "Abréviation ou nom d'une unité existante", example: '' },
    { key: 'nature', label: 'Nature', help: 'CONSOMMABLE ou DURABLE (sinon celle de la catégorie)', example: 'CONSOMMABLE' },
    { key: 'minThreshold', label: 'Seuil minimum', required: true, help: 'Nombre entier', example: '10' },
    { key: 'criticalThreshold', label: 'Seuil critique', required: true, help: 'Nombre entier, au plus le seuil minimum', example: '3' },
    { key: 'initialStock', label: 'Stock initial', help: 'Nombre entier (0 si vide)', example: '25' },
    { key: 'initialUnitCost', label: 'Coût unitaire initial', help: "Prix d'achat unitaire du stock initial", example: '12,50' },
    { key: 'supplier', label: 'Fournisseur', help: "Code ou nom d'un fournisseur existant", example: '' },
    { key: 'location', label: 'Emplacement', help: "Code ou nom d'un emplacement existant", example: '' },
  ],
  beneficiaries: [
    { key: 'matricule', label: 'Matricule', required: true, help: 'Unique', example: 'AG-0001' },
    { key: 'lastName', label: 'Nom', required: true, help: 'Mis en majuscules', example: 'KABONGO' },
    { key: 'middleName', label: 'Postnom', help: 'Mis en majuscules', example: 'MUKENDI' },
    { key: 'firstName', label: 'Prénom', required: true, help: 'Texte libre', example: 'Marie' },
    { key: 'jobTitle', label: 'Fonction', help: 'Texte libre', example: 'Comptable' },
    { key: 'email', label: 'Email', help: 'Adresse valide', example: '' },
    { key: 'phone', label: 'Téléphone', help: 'Chiffres, espaces, + ( ) . -', example: '' },
    { key: 'service', label: 'Service', required: true, help: "Code d'un service existant (département, direction et unité en sont déduits)", example: '' },
  ],
};

const TITLES: Record<ImportKind, string> = { articles: 'Articles', beneficiaries: 'Bénéficiaires' };

export function isImportKind(v: unknown): v is ImportKind {
  return typeof v === 'string' && (IMPORT_KINDS as readonly string[]).includes(v);
}

const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[*\s]+/g, ' ').trim().toLowerCase();

/** Référentiels actifs : clé (code ou nom, normalisé) → identifiant */
async function lookups(kind: ImportKind) {
  const index = (rows: { id: string; code?: string; name: string; abbreviation?: string }[]) => {
    const m = new Map<string, string>();
    for (const r of rows) for (const k of [r.code, r.name, r.abbreviation]) if (k) m.set(norm(k), r.id);
    return m;
  };
  if (kind === 'articles') {
    const where = { status: 'ACTIF' as const };
    const [categories, brands, units, suppliers, locations] = await Promise.all([
      prisma.category.findMany({ where, select: { id: true, code: true, name: true } }),
      prisma.brand.findMany({ where, select: { id: true, name: true } }),
      prisma.unitOfMeasure.findMany({ where, select: { id: true, name: true, abbreviation: true } }),
      prisma.supplier.findMany({ where, select: { id: true, code: true, name: true } }),
      prisma.storageLocation.findMany({ where, select: { id: true, code: true, name: true } }),
    ]);
    return { category: index(categories), brand: index(brands), unit: index(units), supplier: index(suppliers), location: index(locations) };
  }
  const services = await prisma.service.findMany({ where: { status: 'ACTIF' }, select: { id: true, code: true, name: true } });
  return { service: index(services) };
}

/** Modèle à remplir : une feuille de saisie et une feuille d'aide avec les codes valables. */
export async function template(kind: ImportKind) {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'GESTOCK IT';
  const sheet = wb.addWorksheet(TITLES[kind]);
  const cols = COLUMNS[kind];
  sheet.columns = cols.map((c) => ({ header: c.required ? `${c.label} *` : c.label, key: c.key, width: Math.max(14, c.label.length + 6) }));
  sheet.getRow(1).font = { bold: true };
  sheet.views = [{ state: 'frozen', ySplit: 1 }];

  const help = wb.addWorksheet('Aide');
  help.columns = [{ header: 'Colonne', width: 24 }, { header: 'Obligatoire', width: 12 }, { header: 'Contenu attendu', width: 70 }, { header: 'Exemple', width: 22 }];
  help.getRow(1).font = { bold: true };
  for (const c of cols) help.addRow([c.label, c.required ? 'Oui' : 'Non', c.help, c.example]);
  help.addRow([]);
  help.addRow(["Saisissez une ligne par fiche dans la première feuille, à partir de la ligne 2. Ne modifiez pas les titres de colonnes."]);

  // Codes valables, pour éviter les erreurs de saisie
  const codes = wb.addWorksheet('Codes valables');
  const lists: [string, { code?: string | null; name: string }[]][] = kind === 'articles'
    ? [
        ['Catégories', await prisma.category.findMany({ where: { status: 'ACTIF' }, select: { code: true, name: true }, orderBy: { name: 'asc' } })],
        ['Marques', await prisma.brand.findMany({ where: { status: 'ACTIF' }, select: { name: true }, orderBy: { name: 'asc' } })],
        ['Unités', (await prisma.unitOfMeasure.findMany({ where: { status: 'ACTIF' }, select: { abbreviation: true, name: true }, orderBy: { name: 'asc' } })).map((u) => ({ code: u.abbreviation, name: u.name }))],
        ['Fournisseurs', await prisma.supplier.findMany({ where: { status: 'ACTIF' }, select: { code: true, name: true }, orderBy: { name: 'asc' } })],
        ['Emplacements', await prisma.storageLocation.findMany({ where: { status: 'ACTIF' }, select: { code: true, name: true }, orderBy: { name: 'asc' } })],
      ]
    : [['Services', await prisma.service.findMany({ where: { status: 'ACTIF' }, select: { code: true, name: true }, orderBy: { code: 'asc' } })]];
  lists.forEach(([title, rows], k) => {
    const col = k * 3 + 1;
    codes.getColumn(col).width = 16;
    codes.getColumn(col + 1).width = 34;
    codes.getCell(1, col).value = title;
    codes.getCell(1, col).font = { bold: true };
    rows.forEach((r, i) => {
      codes.getCell(i + 2, col).value = r.code ?? '';
      codes.getCell(i + 2, col + 1).value = r.name;
    });
  });
  return Buffer.from(await wb.xlsx.writeBuffer());
}

/** Texte d'une cellule, quel que soit son type (nombre, formule, lien, texte enrichi). */
function cellText(cell: ExcelJS.Cell): string {
  const v = cell.value;
  if (v === null || v === undefined) return '';
  if (typeof v === 'number') return String(v);
  if (typeof v === 'string') return v.trim();
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  if (typeof v === 'object') {
    if ('result' in v && v.result !== undefined && v.result !== null) return String(v.result).trim();
    if ('text' in v && typeof v.text === 'string') return v.text.trim();
    if ('richText' in v) return v.richText.map((t) => t.text).join('').trim();
  }
  return String(cell.text ?? '').trim();
}

async function readRows(kind: ImportKind, buffer: Buffer) {
  // Un classeur .xlsx est une archive ZIP : signature vérifiée avant toute lecture
  if (buffer.length < 4 || buffer.readUInt32LE(0) !== 0x04034b50) {
    throw AppError.badRequest('Fichier invalide : utilisez le modèle Excel (.xlsx) fourni');
  }
  const wb = new ExcelJS.Workbook();
  try {
    await wb.xlsx.load(buffer as unknown as ExcelJS.Buffer);
  } catch {
    throw AppError.badRequest('Classeur Excel illisible');
  }
  const sheet = wb.worksheets[0];
  if (!sheet) throw AppError.badRequest('Le classeur ne contient aucune feuille');
  const cols = COLUMNS[kind];
  const headerRow = sheet.getRow(1);
  const position = new Map<string, number>();
  headerRow.eachCell((cell, col) => {
    const label = norm(cellText(cell));
    const c = cols.find((x) => norm(x.label) === label);
    if (c) position.set(c.key, col);
  });
  const missing = cols.filter((c) => c.required && !position.has(c.key)).map((c) => c.label);
  if (missing.length) throw AppError.badRequest(`Colonnes obligatoires absentes : ${missing.join(', ')}. Utilisez le modèle fourni.`);

  const rows: { line: number; values: Record<string, string> }[] = [];
  for (let r = 2; r <= sheet.rowCount; r++) {
    const row = sheet.getRow(r);
    const values: Record<string, string> = {};
    for (const [key, col] of position) values[key] = cellText(row.getCell(col));
    if (Object.values(values).every((v) => v === '')) continue;
    rows.push({ line: r, values });
    if (rows.length > MAX_ROWS) throw AppError.badRequest(`Trop de lignes : ${MAX_ROWS} au maximum par import`);
  }
  if (!rows.length) throw AppError.badRequest('Aucune ligne à importer : remplissez la première feuille à partir de la ligne 2');
  return rows;
}

export interface RowReport { line: number; label: string; errors: string[] }

const labelOf = (kind: ImportKind, key: string) => COLUMNS[kind].find((c) => c.key === key)?.label ?? key;
const PATH_TO_COLUMN: Record<string, string> = {
  categoryId: 'category', brandId: 'brand', unitOfMeasureId: 'unit', defaultSupplierId: 'supplier', storageLocationId: 'location',
  departmentId: 'service', directionId: 'service', unitId: 'service', serviceId: 'service',
};
const decimal = (v: string) => v.replace(/\s/g, '').replace(',', '.');

function zodErrors(kind: ImportKind, error: z.ZodError) {
  return error.issues.map((i) => {
    const key = String(i.path[0] ?? '');
    return `${labelOf(kind, PATH_TO_COLUMN[key] ?? key)} : ${i.message}`;
  });
}

/** Contrôle de toutes les lignes ; renvoie pour chacune la saisie prête à créer ou ses erreurs. */
async function check(kind: ImportKind, rows: { line: number; values: Record<string, string> }[], budget: Budget | undefined) {
  const maps = await lookups(kind);
  const seen = new Map<string, number>();
  const results: (RowReport & { input?: unknown })[] = [];
  const requirePrice = kind === 'articles' && (await getSetting('stock.requireEntryPrice'));

  const resolve = (map: Map<string, string> | undefined, key: string, value: string, errors: string[], required = false) => {
    if (!value) {
      if (required) errors.push(`${labelOf(kind, key)} : obligatoire`);
      return undefined;
    }
    const id = map?.get(norm(value));
    if (!id) errors.push(`${labelOf(kind, key)} : « ${value} » introuvable ou inactif`);
    return id;
  };

  if (kind === 'articles') {
    const codes = rows.map((r) => r.values.code?.toUpperCase()).filter(Boolean) as string[];
    const taken = new Set((await prisma.article.findMany({ where: { code: { in: codes } }, select: { code: true } })).map((a) => a.code.toUpperCase()));
    for (const { line, values: v } of rows) {
      const errors: string[] = [];
      const raw = {
        code: v.code || undefined,
        designation: v.designation,
        reference: v.reference || null,
        description: v.description || null,
        categoryId: resolve(maps.category, 'category', v.category, errors, true) ?? '00000000-0000-4000-8000-000000000000',
        brandId: resolve(maps.brand, 'brand', v.brand, errors) ?? null,
        model: v.model || null,
        unitOfMeasureId: resolve(maps.unit, 'unit', v.unit, errors, true) ?? '00000000-0000-4000-8000-000000000000',
        nature: v.nature ? v.nature.toUpperCase() : undefined,
        budget,
        minThreshold: decimal(v.minThreshold ?? ''),
        criticalThreshold: decimal(v.criticalThreshold ?? ''),
        initialStock: v.initialStock ? decimal(v.initialStock) : 0,
        initialUnitCost: v.initialUnitCost ? decimal(v.initialUnitCost) : null,
        defaultSupplierId: resolve(maps.supplier, 'supplier', v.supplier, errors) ?? null,
        storageLocationId: resolve(maps.location, 'location', v.location, errors) ?? null,
      };
      if (v.minThreshold === '') errors.push('Seuil minimum : obligatoire');
      if (v.criticalThreshold === '') errors.push('Seuil critique : obligatoire');
      const parsed = createArticleSchema.safeParse(raw);
      if (!parsed.success) errors.push(...zodErrors(kind, parsed.error).filter((e) => !errors.some((x) => x.startsWith(e.split(' : ')[0]))));
      if (parsed.success) {
        const d = parsed.data;
        if (requirePrice && d.initialStock > 0 && (d.initialUnitCost === null || d.initialUnitCost === undefined)) {
          errors.push("Coût unitaire initial : obligatoire quand un stock initial est saisi (valorisation)");
        }
      }
      const code = v.code?.trim().toUpperCase();
      if (code) {
        if (taken.has(code)) errors.push(`Code : « ${code} » déjà utilisé par un article existant`);
        const k = `code:${code}`;
        if (seen.has(k)) errors.push(`Code : « ${code} » en double dans le fichier (ligne ${seen.get(k)})`);
        else seen.set(k, line);
      }
      results.push({ line, label: v.designation || '(sans désignation)', errors: [...new Set(errors)], input: parsed.success ? parsed.data : undefined });
    }
    return results;
  }

  const matricules = rows.map((r) => r.values.matricule?.toUpperCase()).filter(Boolean) as string[];
  const taken = new Set((await prisma.beneficiary.findMany({ where: { matricule: { in: matricules } }, select: { matricule: true } })).map((b) => b.matricule.toUpperCase()));
  const serviceIds = [...new Set(rows.map((r) => maps.service?.get(norm(r.values.service ?? ''))).filter(Boolean))] as string[];
  const chain = new Map((await prisma.service.findMany({
    where: { id: { in: serviceIds } },
    select: { id: true, unit: { select: { id: true, status: true, direction: { select: { id: true, status: true, departmentId: true, department: { select: { status: true } } } } } } },
  })).map((s) => [s.id, s]));
  for (const { line, values: v } of rows) {
    const errors: string[] = [];
    const serviceId = resolve(maps.service, 'service', v.service, errors, true);
    const s = serviceId ? chain.get(serviceId) : undefined;
    if (s && (s.unit.status !== 'ACTIF' || s.unit.direction.status !== 'ACTIF' || s.unit.direction.department.status !== 'ACTIF')) {
      errors.push(`Service : « ${v.service} » est rattaché à une unité, une direction ou un département inactif`);
    }
    const raw = {
      matricule: v.matricule, lastName: v.lastName, middleName: v.middleName || null, firstName: v.firstName,
      jobTitle: v.jobTitle || null, email: v.email || null, phone: v.phone || null,
      departmentId: s?.unit.direction.departmentId ?? '00000000-0000-4000-8000-000000000000',
      directionId: s?.unit.direction.id ?? '00000000-0000-4000-8000-000000000000',
      unitId: s?.unit.id ?? '00000000-0000-4000-8000-000000000000',
      serviceId: serviceId ?? '00000000-0000-4000-8000-000000000000',
    };
    const parsed = createBeneficiarySchema.safeParse(raw);
    if (!parsed.success) errors.push(...zodErrors(kind, parsed.error).filter((e) => !e.startsWith('Service')));
    const m = v.matricule?.trim().toUpperCase();
    if (m) {
      if (taken.has(m)) errors.push(`Matricule : « ${m} » déjà attribué à un bénéficiaire existant`);
      const k = `mat:${m}`;
      if (seen.has(k)) errors.push(`Matricule : « ${m} » en double dans le fichier (ligne ${seen.get(k)})`);
      else seen.set(k, line);
    }
    results.push({ line, label: [v.lastName, v.firstName].filter(Boolean).join(' ') || '(sans nom)', errors: [...new Set(errors)], input: parsed.success ? parsed.data : undefined });
  }
  return results;
}

export async function runImport(kind: ImportKind, buffer: Buffer, simulate: boolean, actor: AuthUser, client: ClientInfo, budget: Budget | undefined) {
  const rows = await readRows(kind, buffer);
  const checked = await check(kind, rows, budget);
  const invalid = checked.filter((r) => r.errors.length);
  const report = checked.map(({ line, label, errors }) => ({ line, label, errors }));
  if (simulate || invalid.length) {
    return { simulated: true, total: rows.length, valid: rows.length - invalid.length, invalid: invalid.length, created: 0, rows: report };
  }
  let created = 0;
  for (const r of checked) {
    try {
      if (kind === 'articles') await articles.create(r.input as z.infer<typeof createArticleSchema>, actor, client);
      else await beneficiaries.create(r.input as z.infer<typeof createBeneficiarySchema>, actor, client);
      created++;
    } catch (e) {
      // Cas rare (saisie concurrente) : on s'arrête et on dit précisément où
      const message = e instanceof AppError ? e.message : 'erreur inattendue';
      throw new AppError(409, `Import interrompu à la ligne ${r.line} (${message}) : ${created} fiche(s) déjà créée(s), corrigez puis réimportez les lignes suivantes`, 'IMPORT_INTERROMPU');
    }
  }
  return { simulated: false, total: rows.length, valid: rows.length, invalid: 0, created, rows: report };
}
