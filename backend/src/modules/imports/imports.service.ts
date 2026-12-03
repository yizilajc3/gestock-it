import { inflateRawSync } from 'node:zlib';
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
    { key: 'designation', label: 'Désignation', required: true, help: "Nom de l'article, unique dans son budget", example: 'Souris optique USB' },
    { key: 'reference', label: 'Référence', help: 'Référence fabricant', example: 'M-U0026' },
    { key: 'description', label: 'Description', help: 'Texte libre', example: '' },
    { key: 'category', label: 'Catégorie', required: true, help: "Nom d'une catégorie existante", example: '' },
    { key: 'brand', label: 'Marque', help: "Nom d'une marque existante", example: '' },
    { key: 'model', label: 'Modèle', help: 'Texte libre', example: '' },
    { key: 'unit', label: 'Unité', required: true, help: "Abréviation ou nom d'une unité existante", example: '' },
    { key: 'nature', label: 'Nature', help: 'CONSOMMABLE ou DURABLE (sinon celle de la catégorie)', example: 'CONSOMMABLE' },
    { key: 'minThreshold', label: 'Seuil minimum', required: true, help: 'Nombre entier', example: '10' },
    { key: 'criticalThreshold', label: 'Seuil critique', required: true, help: 'Nombre entier, au plus le seuil minimum', example: '3' },
    { key: 'initialStock', label: 'Stock initial', help: 'Nombre entier (0 si vide)', example: '25' },
    { key: 'initialUnitCost', label: 'Coût unitaire initial', help: "Prix d'achat unitaire du stock initial", example: '12,50' },
    { key: 'supplier', label: 'Fournisseur', help: "Nom d'un fournisseur existant", example: '' },
    { key: 'location', label: 'Emplacement', help: "Nom d'un emplacement existant", example: '' },
  ],
  beneficiaries: [
    { key: 'lastName', label: 'Nom', required: true, help: 'Mis en majuscules', example: 'KABONGO' },
    { key: 'middleName', label: 'Postnom', help: 'Mis en majuscules', example: 'MUKENDI' },
    { key: 'firstName', label: 'Prénom', required: true, help: 'Texte libre', example: 'Marie' },
    { key: 'jobTitle', label: 'Fonction', help: 'Texte libre', example: 'Comptable' },
    { key: 'email', label: 'Email', help: 'Adresse valide', example: '' },
    { key: 'phone', label: 'Téléphone', help: 'Chiffres, espaces, + ( ) . -', example: '' },
    { key: 'department', label: 'Département', required: true, help: "Nom d'un département existant", example: '' },
    { key: 'unit', label: 'Unité', required: true, help: "Nom d'une unité de ce département", example: '' },
    { key: 'service', label: 'Service', required: true, help: "Nom d'un service de cette unité", example: '' },
  ],
};

const TITLES: Record<ImportKind, string> = { articles: 'Articles', beneficiaries: 'Bénéficiaires' };

export function isImportKind(v: unknown): v is ImportKind {
  return typeof v === 'string' && (IMPORT_KINDS as readonly string[]).includes(v);
}

const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[*\s]+/g, ' ').trim().toLowerCase();

/** Référentiels actifs : clé (nom ou abréviation, normalisé) → identifiant */
async function lookups() {
  const index = (rows: { id: string; name: string; abbreviation?: string }[]) => {
    const m = new Map<string, string>();
    for (const r of rows) for (const k of [r.name, r.abbreviation]) if (k) m.set(norm(k), r.id);
    return m;
  };
  const where = { status: 'ACTIF' as const };
  const [categories, brands, units, suppliers, locations] = await Promise.all([
    prisma.category.findMany({ where, select: { id: true, name: true, defaultNature: true } }),
    prisma.brand.findMany({ where, select: { id: true, name: true } }),
    prisma.unitOfMeasure.findMany({ where, select: { id: true, name: true, abbreviation: true } }),
    prisma.supplier.findMany({ where, select: { id: true, name: true } }),
    prisma.storageLocation.findMany({ where, select: { id: true, name: true } }),
  ]);
  return { category: index(categories), categoryNature: new Map(categories.map((c) => [c.id, c.defaultNature])), brand: index(brands), unit: index(units), supplier: index(suppliers), location: index(locations) };
}

/** Services actifs dont l'unité et le département sont actifs, avec leur rattachement. */
async function activeServices() {
  return prisma.service.findMany({
    where: { status: 'ACTIF', unit: { status: 'ACTIF', department: { status: 'ACTIF' } } },
    select: { id: true, name: true, unit: { select: { id: true, name: true, departmentId: true, department: { select: { name: true } } } } },
    orderBy: [{ unit: { department: { name: 'asc' } } }, { unit: { name: 'asc' } }, { name: 'asc' }],
  });
}
const serviceKey = (department: string, unit: string, service: string) => [department, unit, service].map(norm).join('|');

/** Modèle à remplir : une feuille de saisie, une feuille d'aide et les valeurs acceptées. */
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

  // Valeurs acceptées, pour éviter les erreurs de saisie
  const values = wb.addWorksheet('Valeurs valables');
  const names = (rows: { name: string }[]) => rows.map((r) => [r.name]);
  const lists: [string[], string[][]][] = kind === 'articles'
    ? [
        [['Catégories'], names(await prisma.category.findMany({ where: { status: 'ACTIF' }, select: { name: true }, orderBy: { name: 'asc' } }))],
        [['Marques'], names(await prisma.brand.findMany({ where: { status: 'ACTIF' }, select: { name: true }, orderBy: { name: 'asc' } }))],
        [['Unités', 'Abréviation'], (await prisma.unitOfMeasure.findMany({ where: { status: 'ACTIF' }, select: { abbreviation: true, name: true }, orderBy: { name: 'asc' } })).map((u) => [u.name, u.abbreviation])],
        [['Fournisseurs'], names(await prisma.supplier.findMany({ where: { status: 'ACTIF' }, select: { name: true }, orderBy: { name: 'asc' } }))],
        [['Emplacements'], names(await prisma.storageLocation.findMany({ where: { status: 'ACTIF' }, select: { name: true }, orderBy: { name: 'asc' } }))],
      ]
    : [[['Département', 'Unité', 'Service'], (await activeServices()).map((s) => [s.unit.department.name, s.unit.name, s.name])]];
  let col = 1;
  for (const [titles, rows] of lists) {
    titles.forEach((t, j) => {
      values.getColumn(col + j).width = 30;
      values.getCell(1, col + j).value = t;
      values.getCell(1, col + j).font = { bold: true };
    });
    rows.forEach((r, i) => r.forEach((v, j) => { values.getCell(i + 2, col + j).value = v; }));
    col += titles.length + 1;
  }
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

/** Taille décompressée maximale d'un classeur importé (un modèle rempli de 2 000 lignes fait moins de 2 Mo). */
const MAX_UNZIPPED_BYTES = 50 * 1024 * 1024;
const MAX_ZIP_ENTRIES = 500;

/**
 * Protection contre les « bombes ZIP » : avant qu'ExcelJS ne décompresse tout en mémoire,
 * chaque fichier de l'archive est décompressé avec un plafond global (taille réelle, pas
 * celle annoncée). Archive mal formée, ZIP64 ou méthode inconnue : refusée.
 */
export function assertZipWithinLimits(buffer: Buffer) {
  const invalid = () => AppError.badRequest('Fichier invalide : utilisez le modèle Excel (.xlsx) fourni');
  const tooBig = () => AppError.badRequest('Classeur trop volumineux une fois décompressé (50 Mo au maximum)');
  // Fin du répertoire central : dans les 22 + 65 535 derniers octets
  let eocd = -1;
  for (let i = buffer.length - 22; i >= Math.max(0, buffer.length - 22 - 0xffff); i--) {
    if (buffer.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw invalid();
  const entries = buffer.readUInt16LE(eocd + 10);
  const cdSize = buffer.readUInt32LE(eocd + 12);
  const cdOffset = buffer.readUInt32LE(eocd + 16);
  if (entries === 0xffff || cdOffset === 0xffffffff || cdOffset + cdSize > eocd) throw invalid();
  if (entries > MAX_ZIP_ENTRIES) throw AppError.badRequest('Classeur trop complexe : utilisez le modèle Excel fourni');
  let total = 0;
  let pos = cdOffset;
  for (let n = 0; n < entries; n++) {
    if (pos + 46 > eocd || buffer.readUInt32LE(pos) !== 0x02014b50) throw invalid();
    const method = buffer.readUInt16LE(pos + 10);
    const compressed = buffer.readUInt32LE(pos + 20);
    const local = buffer.readUInt32LE(pos + 42);
    if (compressed === 0xffffffff || local === 0xffffffff || local + 30 > cdOffset || buffer.readUInt32LE(local) !== 0x04034b50) throw invalid();
    const start = local + 30 + buffer.readUInt16LE(local + 26) + buffer.readUInt16LE(local + 28);
    if (start + compressed > cdOffset) throw invalid();
    // Taille réelle, mesurée en décompressant avec un plafond (les tailles annoncées peuvent mentir)
    const remaining = MAX_UNZIPPED_BYTES - total;
    let size: number;
    if (method === 0) size = compressed;
    else if (method === 8) {
      try {
        size = inflateRawSync(buffer.subarray(start, start + compressed), { maxOutputLength: remaining + 1 }).length;
      } catch (e) {
        if (e instanceof RangeError) throw tooBig();
        throw invalid();
      }
    } else throw invalid();
    total += size;
    if (total > MAX_UNZIPPED_BYTES) throw tooBig();
    pos += 46 + buffer.readUInt16LE(pos + 28) + buffer.readUInt16LE(pos + 30) + buffer.readUInt16LE(pos + 32);
  }
}

async function readRows(kind: ImportKind, buffer: Buffer) {
  // Un classeur .xlsx est une archive ZIP : signature vérifiée avant toute lecture
  if (buffer.length < 4 || buffer.readUInt32LE(0) !== 0x04034b50) {
    throw AppError.badRequest('Fichier invalide : utilisez le modèle Excel (.xlsx) fourni');
  }
  assertZipWithinLimits(buffer);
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
  departmentId: 'department', unitId: 'unit', serviceId: 'service',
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
    const maps = await lookups();
    const designations = [...new Set(rows.map((r) => r.values.designation).filter(Boolean))];
    const taken = new Set((await prisma.article.findMany({ where: { designation: { in: designations } }, select: { designation: true, budget: true } }))
      .map((a) => `${a.budget}|${norm(a.designation)}`));
    for (const { line, values: v } of rows) {
      const errors: string[] = [];
      const raw = {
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
      if (parsed.success) {
        // Une désignation est unique dans son budget (à défaut, un durable relève de l'investissement)
        const d = parsed.data;
        const nature = d.nature ?? maps.categoryNature.get(d.categoryId) ?? 'CONSOMMABLE';
        const target = d.budget ?? (nature === 'DURABLE' ? 'INVESTISSEMENT' : 'EXPLOITATION');
        const k = `${target}|${norm(d.designation)}`;
        if (taken.has(k)) errors.push(`Désignation : « ${d.designation} » existe déjà dans ce budget`);
        if (seen.has(k)) errors.push(`Désignation : « ${d.designation} » en double dans le fichier (ligne ${seen.get(k)})`);
        else seen.set(k, line);
      }
      results.push({ line, label: v.designation || '(sans désignation)', errors: [...new Set(errors)], input: parsed.success ? parsed.data : undefined });
    }
    return results;
  }

  // Doublons : même nom complet dans le même service (en base ou dans le fichier)
  const person = (last: unknown, middle: unknown, first: unknown, serviceId: string) =>
    [last, middle, first].map((x) => norm(String(x ?? ''))).join('|') + `|${serviceId}`;
  const taken = new Set((await prisma.beneficiary.findMany({ select: { lastName: true, middleName: true, firstName: true, serviceId: true } }))
    .map((b) => person(b.lastName, b.middleName, b.firstName, b.serviceId)));
  const services = new Map((await activeServices()).map((s) => [serviceKey(s.unit.department.name, s.unit.name, s.name), s]));
  for (const { line, values: v } of rows) {
    const errors: string[] = [];
    for (const key of ['department', 'unit', 'service']) if (!v[key]) errors.push(`${labelOf(kind, key)} : obligatoire`);
    const s = v.department && v.unit && v.service ? services.get(serviceKey(v.department, v.unit, v.service)) : undefined;
    if (v.department && v.unit && v.service && !s) {
      errors.push(`Service : « ${v.service} » introuvable ou inactif dans l'unité « ${v.unit} » du département « ${v.department} »`);
    }
    const serviceId = s?.id;
    const raw = {
      lastName: v.lastName, middleName: v.middleName || null, firstName: v.firstName,
      jobTitle: v.jobTitle || null, email: v.email || null, phone: v.phone || null,
      departmentId: s?.unit.departmentId ?? '00000000-0000-4000-8000-000000000000',
      unitId: s?.unit.id ?? '00000000-0000-4000-8000-000000000000',
      serviceId: serviceId ?? '00000000-0000-4000-8000-000000000000',
    };
    const parsed = createBeneficiarySchema.safeParse(raw);
    if (!parsed.success) errors.push(...zodErrors(kind, parsed.error).filter((e) => !['Département', 'Unité', 'Service'].some((l) => e.startsWith(l))));
    if (serviceId && v.lastName && v.firstName) {
      const name = [v.lastName, v.middleName, v.firstName].filter(Boolean).join(' ');
      const k = `agent:${person(v.lastName, v.middleName, v.firstName, serviceId)}`;
      if (taken.has(k.slice(6))) errors.push(`Agent : « ${name} » existe déjà dans le service « ${v.service} »`);
      if (seen.has(k)) errors.push(`Agent : « ${name} » en double dans le fichier (ligne ${seen.get(k)})`);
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
