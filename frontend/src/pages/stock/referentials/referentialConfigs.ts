import { z } from 'zod';

/** Description d'un champ de formulaire de référentiel. */
export interface FieldDef {
  name: string;
  label: string;
  type: 'text' | 'code' | 'email' | 'textarea' | 'nature';
  required?: boolean;
  max: number;
  placeholder?: string;
  /** Largeur dans la grille du formulaire */
  span?: 1 | 2;
}

/** Description d'une colonne du tableau. */
export interface ColumnDef {
  header: string;
  /** Champ affiché ; `sub` = second champ affiché en petit dessous */
  field: string;
  sub?: string;
  mono?: boolean;
  className?: string;
}

export interface ReferentialPageConfig {
  endpoint: string;
  title: string;
  description: string;
  singular: string;
  /** « la catégorie », « le fournisseur »... */
  the: string;
  feminine: boolean;
  managePermission: string;
  searchPlaceholder: string;
  fields: FieldDef[];
  columns: ColumnDef[];
  /** Relations comptées (affichées en colonnes) */
  usage: { relation: string; label: string }[];
  /** Libellé lisible d'une ligne */
  describe: (row: Record<string, unknown>) => string;
}

const code: FieldDef = { name: 'code', label: 'Code', type: 'code', required: true, max: 30, span: 1 };
const description: FieldDef = { name: 'description', label: 'Description', type: 'textarea', max: 1000, span: 2 };

export const REFERENTIAL_PAGES: Record<string, ReferentialPageConfig> = {
  categories: {
    endpoint: '/categories', title: 'Catégories', singular: 'catégorie', the: 'la catégorie', feminine: true,
    description: 'Familles d’articles et nature proposée par défaut (consommable ou équipement durable).',
    managePermission: 'categories.manage',
    searchPlaceholder: 'Rechercher par code, nom ou description...',
    fields: [code, { name: 'name', label: 'Nom', type: 'text', required: true, max: 150 }, { name: 'defaultNature', label: 'Nature par défaut', type: 'nature', required: true, max: 20, span: 2 }, description],
    columns: [{ header: 'Code', field: 'code', mono: true, className: 'w-28' }, { header: 'Catégorie', field: 'name', sub: 'description' }, { header: 'Nature par défaut', field: 'defaultNature' }],
    usage: [{ relation: 'articles', label: 'Articles' }],
    describe: (r) => String(r.name),
  },
  brands: {
    endpoint: '/brands', title: 'Marques', singular: 'marque', the: 'la marque', feminine: true,
    description: 'Fabricants des articles et équipements.',
    managePermission: 'brands.manage',
    searchPlaceholder: 'Rechercher une marque...',
    fields: [{ name: 'name', label: 'Nom de la marque', type: 'text', required: true, max: 100, span: 2 }],
    columns: [{ header: 'Marque', field: 'name' }],
    usage: [{ relation: 'articles', label: 'Articles' }],
    describe: (r) => String(r.name),
  },
  'units-of-measure': {
    endpoint: '/units-of-measure', title: 'Unités de mesure', singular: 'unité de mesure', the: "l'unité de mesure", feminine: true,
    description: 'Unités dans lesquelles les quantités sont comptées (pièce, rame, boîte...).',
    managePermission: 'units_of_measure.manage',
    searchPlaceholder: 'Rechercher par nom ou abréviation...',
    fields: [
      { name: 'name', label: 'Nom', type: 'text', required: true, max: 50 },
      { name: 'abbreviation', label: 'Abréviation', type: 'text', required: true, max: 15, placeholder: 'pce, rame, bte...' },
    ],
    columns: [{ header: 'Unité', field: 'name' }, { header: 'Abréviation', field: 'abbreviation', mono: true }],
    usage: [{ relation: 'articles', label: 'Articles' }],
    describe: (r) => `${r.name} (${r.abbreviation})`,
  },
  suppliers: {
    endpoint: '/suppliers', title: 'Fournisseurs', singular: 'fournisseur', the: 'le fournisseur', feminine: false,
    description: 'Fournisseurs habituels des articles et émetteurs des livraisons.',
    managePermission: 'suppliers.manage',
    searchPlaceholder: 'Rechercher par code, nom, contact, email, téléphone, NIF...',
    fields: [
      code,
      { name: 'name', label: 'Raison sociale', type: 'text', required: true, max: 150 },
      { name: 'contactPerson', label: 'Personne de contact', type: 'text', max: 150 },
      { name: 'phone', label: 'Téléphone', type: 'text', max: 30, placeholder: '+243 ...' },
      { name: 'email', label: 'Email', type: 'email', max: 255 },
      { name: 'taxId', label: 'NIF / RCCM', type: 'text', max: 50 },
      { name: 'address', label: 'Adresse', type: 'textarea', max: 500, span: 2 },
      { name: 'notes', label: 'Notes', type: 'textarea', max: 2000, span: 2 },
    ],
    columns: [
      { header: 'Code', field: 'code', mono: true, className: 'w-28' },
      { header: 'Fournisseur', field: 'name', sub: 'address' },
      { header: 'Contact', field: 'contactPerson', sub: 'phone' },
      { header: 'Email', field: 'email' },
    ],
    usage: [{ relation: 'articles', label: 'Articles' }, { relation: 'movements', label: 'Entrées' }],
    describe: (r) => String(r.name),
  },
  'storage-locations': {
    endpoint: '/storage-locations', title: 'Emplacements', singular: 'emplacement', the: "l'emplacement", feminine: false,
    description: 'Lieux de stockage physique des articles (magasin, rayon, salle...).',
    managePermission: 'storage_locations.manage',
    searchPlaceholder: 'Rechercher par code, nom ou description...',
    fields: [code, { name: 'name', label: 'Nom', type: 'text', required: true, max: 150 }, description],
    columns: [{ header: 'Code', field: 'code', mono: true, className: 'w-28' }, { header: 'Emplacement', field: 'name', sub: 'description' }],
    usage: [{ relation: 'articles', label: 'Articles' }],
    describe: (r) => String(r.name),
  },
};

/** Schéma Zod construit à partir des champs (mêmes règles que l'API). */
export function buildSchema(fields: FieldDef[]) {
  const shape: Record<string, z.ZodType> = {};
  for (const f of fields) {
    let s = z.string().trim().max(f.max, `${f.max} caractères maximum`);
    if (f.required) s = s.min(1, `${f.label} : champ requis`);
    if (f.type === 'code') s = s.regex(/^([A-Za-z0-9][A-Za-z0-9_-]*)?$/, 'Lettres, chiffres, tirets et soulignés uniquement');
    if (f.name === 'phone') s = s.regex(/^[+0-9 ().-]*$/, 'Téléphone invalide');
    shape[f.name] = f.type === 'email' ? z.union([z.literal(''), z.string().trim().email('Adresse email invalide')]) : s;
  }
  return z.object(shape);
}
