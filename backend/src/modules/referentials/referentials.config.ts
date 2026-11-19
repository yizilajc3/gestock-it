import { z } from 'zod';
import type { PermissionCode } from '../../config/permissions';
import { codeField, optionalText } from '../../utils/schemas';

/**
 * Référentiels du stock : catégories, marques, unités de mesure, fournisseurs, emplacements.
 * Un seul service générique (referentials.service.ts) les gère à partir de cette configuration.
 */
export type ReferentialKey = 'category' | 'brand' | 'unitOfMeasure' | 'supplier' | 'storageLocation';

export interface ReferentialConfig {
  key: ReferentialKey;
  /** Segment d'URL : /api/{path} */
  path: string;
  label: string;
  /** « la catégorie », « le fournisseur », « l'unité de mesure »... */
  the: string;
  /** « de la catégorie », « du fournisseur »... */
  of: string;
  feminine: boolean;
  managePermission: PermissionCode;
  /** Champs pris en compte par la recherche texte */
  searchFields: string[];
  /** Champs uniques (vérifiés avant écriture avec un message clair) */
  uniqueFields: { field: string; label: string; insensitive?: boolean }[];
  /** Relations bloquant la suppression */
  usage: Record<string, string>;
  sortFields: [string, ...string[]];
  defaultSort: string;
  create: z.ZodObject;
  update: z.ZodObject;
  /** Libellé lisible d'un enregistrement (journal d'audit) */
  describe: (row: Record<string, unknown>) => string;
}

const name = (max = 150) => z.string().trim().min(1, 'Le nom est requis').max(max, `Le nom ne doit pas dépasser ${max} caractères`);
const email = z
  .union([z.literal(''), z.email('Adresse email invalide').max(255)])
  .optional()
  .nullable()
  .transform((v) => (v ? v.toLowerCase() : null));
const phone = z
  .string().trim().max(30, 'Téléphone trop long').regex(/^[+0-9 ().-]*$/, 'Téléphone invalide')
  .optional().nullable().transform((v) => (v ? v : null));

const categoryShape = {
  code: codeField,
  name: name(),
  description: optionalText(1000, 'La description'),
  defaultNature: z.enum(['CONSOMMABLE', 'DURABLE'], { message: 'Nature invalide' }).default('CONSOMMABLE'),
};
/** En modification, pas de valeur par défaut : un champ absent reste inchangé. */
const categoryUpdateShape = { ...categoryShape, defaultNature: z.enum(['CONSOMMABLE', 'DURABLE'], { message: 'Nature invalide' }) };
const brandShape = { name: name(100) };
const uomShape = {
  name: name(50),
  abbreviation: z.string().trim().min(1, "L'abréviation est requise").max(15, '15 caractères maximum'),
};
const supplierShape = {
  code: codeField,
  name: name(),
  contactPerson: optionalText(150, 'Le contact'),
  phone,
  email,
  address: optionalText(500, "L'adresse"),
  taxId: optionalText(50, "L'identifiant fiscal"),
  notes: optionalText(2000, 'Les notes'),
};
const locationShape = { code: codeField, name: name(), description: optionalText(1000, 'La description') };

export const REFERENTIALS: Record<ReferentialKey, ReferentialConfig> = {
  category: {
    key: 'category', path: 'categories', label: 'catégorie', the: 'la catégorie', of: 'de la catégorie', feminine: true,
    managePermission: 'categories.manage',
    searchFields: ['code', 'name', 'description'],
    uniqueFields: [{ field: 'code', label: 'code' }, { field: 'name', label: 'nom', insensitive: true }],
    usage: { articles: 'article(s)' },
    sortFields: ['name', 'code', 'createdAt'], defaultSort: 'name',
    create: z.object(categoryShape), update: z.object(categoryUpdateShape).partial(),
    describe: (r) => `${r.code} - ${r.name}`,
  },
  brand: {
    key: 'brand', path: 'brands', label: 'marque', the: 'la marque', of: 'de la marque', feminine: true,
    managePermission: 'brands.manage',
    searchFields: ['name'],
    uniqueFields: [{ field: 'name', label: 'nom', insensitive: true }],
    usage: { articles: 'article(s)' },
    sortFields: ['name', 'createdAt'], defaultSort: 'name',
    create: z.object(brandShape), update: z.object(brandShape).partial(),
    describe: (r) => String(r.name),
  },
  unitOfMeasure: {
    key: 'unitOfMeasure', path: 'units-of-measure', label: 'unité de mesure', the: "l'unité de mesure", of: "de l'unité de mesure", feminine: true,
    managePermission: 'units_of_measure.manage',
    searchFields: ['name', 'abbreviation'],
    uniqueFields: [{ field: 'name', label: 'nom', insensitive: true }, { field: 'abbreviation', label: 'abréviation', insensitive: true }],
    usage: { articles: 'article(s)' },
    sortFields: ['name', 'abbreviation', 'createdAt'], defaultSort: 'name',
    create: z.object(uomShape), update: z.object(uomShape).partial(),
    describe: (r) => `${r.name} (${r.abbreviation})`,
  },
  supplier: {
    key: 'supplier', path: 'suppliers', label: 'fournisseur', the: 'le fournisseur', of: 'du fournisseur', feminine: false,
    managePermission: 'suppliers.manage',
    searchFields: ['code', 'name', 'contactPerson', 'email', 'phone', 'taxId'],
    uniqueFields: [{ field: 'code', label: 'code' }, { field: 'name', label: 'nom', insensitive: true }],
    usage: { articles: 'article(s)', movements: 'entrée(s) de stock' },
    sortFields: ['name', 'code', 'createdAt'], defaultSort: 'name',
    create: z.object(supplierShape), update: z.object(supplierShape).partial(),
    describe: (r) => `${r.code} - ${r.name}`,
  },
  storageLocation: {
    key: 'storageLocation', path: 'storage-locations', label: 'emplacement', the: "l'emplacement", of: "de l'emplacement", feminine: false,
    managePermission: 'storage_locations.manage',
    searchFields: ['code', 'name', 'description'],
    uniqueFields: [{ field: 'code', label: 'code' }, { field: 'name', label: 'nom', insensitive: true }],
    usage: { articles: 'article(s)' },
    sortFields: ['name', 'code', 'createdAt'], defaultSort: 'name',
    create: z.object(locationShape), update: z.object(locationShape).partial(),
    describe: (r) => `${r.code} - ${r.name}`,
  },
};
