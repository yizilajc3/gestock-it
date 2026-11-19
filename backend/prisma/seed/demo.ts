import type { ArticleNature, MovementType, PrismaClient, StockDirection, User } from '@prisma/client';
import { hashPassword } from '../../src/utils/password';

/**
 * Données de DÉMONSTRATION (jamais en production).
 * Organisation, référentiels, articles, bénéficiaires, comptes de test et
 * ~45 jours de mouvements réalistes (entrées, sorties, régularisation, annulation).
 * Les soldes sont calculés par les triggers PostgreSQL, comme en exploitation réelle.
 */

// Générateur pseudo-aléatoire déterministe : le jeu de démo est identique à chaque reset
function prng(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rand = prng(20261119);
const pick = <T>(arr: T[]) => arr[Math.floor(rand() * arr.length)];
const between = (min: number, max: number) => min + Math.floor(rand() * (max - min + 1));

function daysAgo(days: number, hour = 9) {
  const d = new Date();
  d.setDate(d.getDate() - days);
  d.setHours(hour, between(0, 59), 0, 0);
  return d;
}

// ----------------------------------------------------------------------
// Organisation : Département → Direction → Unité → Service
// ----------------------------------------------------------------------
const ORGANIZATION = [
  {
    code: 'DAF', name: 'Département Administratif et Financier',
    directions: [
      { code: 'DRH', name: 'Direction des Ressources Humaines', units: [
        { code: 'U-GP', name: 'Unité Gestion du Personnel', services: [
          { code: 'S-PAIE', name: 'Service Paie' },
          { code: 'S-CARR', name: 'Service Carrières et Formation' },
        ] },
      ] },
      { code: 'DFIN', name: 'Direction des Finances', units: [
        { code: 'U-CPT', name: 'Unité Comptabilité', services: [
          { code: 'S-CG', name: 'Service Comptabilité Générale' },
          { code: 'S-TRES', name: 'Service Trésorerie' },
        ] },
      ] },
    ],
  },
  {
    code: 'DTEC', name: 'Département Technique',
    directions: [
      { code: 'DSI', name: 'Direction des Systèmes d’Information', units: [
        { code: 'U-INFRA', name: 'Unité Infrastructure', services: [
          { code: 'S-RES', name: 'Service Réseaux et Télécoms' },
          { code: 'S-SUP', name: 'Service Support Utilisateurs' },
        ] },
        { code: 'U-DEV', name: 'Unité Développement', services: [
          { code: 'S-APP', name: 'Service Applications' },
        ] },
      ] },
      { code: 'DLOG', name: 'Direction de la Logistique', units: [
        { code: 'U-MG', name: 'Unité Moyens Généraux', services: [
          { code: 'S-APPRO', name: 'Service Approvisionnement' },
        ] },
      ] },
    ],
  },
  {
    code: 'DCOM', name: 'Département Commercial',
    directions: [
      { code: 'DCV', name: 'Direction Commerciale et Ventes', units: [
        { code: 'U-VTE', name: 'Unité Ventes', services: [
          { code: 'S-CLI', name: 'Service Clientèle' },
          { code: 'S-MKT', name: 'Service Marketing' },
        ] },
      ] },
    ],
  },
];

const BENEFICIARIES = [
  { matricule: 'MAT-0001', lastName: 'MBUYI', middleName: 'KALONJI', firstName: 'Patrick', jobTitle: 'Chef de service Paie', service: 'S-PAIE' },
  { matricule: 'MAT-0002', lastName: 'KABONGO', middleName: 'TSHIMANGA', firstName: 'Grâce', jobTitle: 'Gestionnaire RH', service: 'S-CARR' },
  { matricule: 'MAT-0003', lastName: 'MUKENDI', middleName: 'NGALULA', firstName: 'Sarah', jobTitle: 'Comptable', service: 'S-CG' },
  { matricule: 'MAT-0004', lastName: 'ILUNGA', middleName: 'MWAMBA', firstName: 'Joseph', jobTitle: 'Trésorier', service: 'S-TRES' },
  { matricule: 'MAT-0005', lastName: 'LUKUSA', middleName: 'BANZA', firstName: 'David', jobTitle: 'Ingénieur réseaux', service: 'S-RES' },
  { matricule: 'MAT-0006', lastName: 'NSIMBA', middleName: 'MAKIESE', firstName: 'Christelle', jobTitle: 'Technicienne support', service: 'S-SUP' },
  { matricule: 'MAT-0007', lastName: 'TSHIBANDA', middleName: 'KAZADI', firstName: 'Eric', jobTitle: 'Technicien support', service: 'S-SUP' },
  { matricule: 'MAT-0008', lastName: 'KAPINGA', middleName: 'MUJINGA', firstName: 'Ruth', jobTitle: 'Développeuse', service: 'S-APP' },
  { matricule: 'MAT-0009', lastName: 'MAKAMBO', middleName: 'LUZOLO', firstName: 'Jean', jobTitle: 'Agent approvisionnement', service: 'S-APPRO' },
  { matricule: 'MAT-0010', lastName: 'BOLAMBA', middleName: 'ENGEMBE', firstName: 'Nadine', jobTitle: 'Chargée de clientèle', service: 'S-CLI' },
  { matricule: 'MAT-0011', lastName: 'NGOY', middleName: 'KASONGO', firstName: 'Michel', jobTitle: 'Responsable marketing', service: 'S-MKT' },
  { matricule: 'MAT-0012', lastName: 'KAYEMBE', middleName: 'MULUMBA', firstName: 'Esther', jobTitle: 'Assistante de direction', service: 'S-CG' },
];

const CATEGORIES: { code: string; name: string; nature: ArticleNature; description: string }[] = [
  { code: 'CONSO', name: 'Consommables informatiques', nature: 'CONSOMMABLE', description: 'Toners, cartouches, supports...' },
  { code: 'MAT', name: 'Matériels informatiques', nature: 'DURABLE', description: 'Postes, périphériques, composants durables' },
  { code: 'FOUR', name: 'Fournitures de bureau', nature: 'CONSOMMABLE', description: 'Papier, classeurs, petites fournitures' },
  { code: 'PIECE', name: 'Pièces de rechange', nature: 'CONSOMMABLE', description: 'Disques, mémoires, alimentations de remplacement' },
  { code: 'RESEAU', name: 'Équipements réseau', nature: 'DURABLE', description: 'Switchs, routeurs, câblage' },
];

const UNITS_OF_MEASURE = [
  { name: 'Pièce', abbreviation: 'pce' },
  { name: 'Rame', abbreviation: 'rame' },
  { name: 'Boîte', abbreviation: 'bte' },
  { name: 'Carton', abbreviation: 'ctn' },
  { name: 'Rouleau', abbreviation: 'rlx' },
  { name: 'Paquet', abbreviation: 'pqt' },
  { name: 'Lot', abbreviation: 'lot' },
];

const BRANDS = ['HP', 'Canon', 'Epson', 'Logitech', 'Dell', 'Cisco', 'TP-Link', 'Samsung', 'Kingston', 'APC', 'Double A', 'Legrand'];

const SUPPLIERS = [
  { code: 'FRN-001', name: 'InfoTech Distribution SARL', contactPerson: 'M. Kalala', phone: '+243 810 000 001', email: 'commandes@infotech.example', address: 'Kinshasa, Gombe' },
  { code: 'FRN-002', name: 'Bureau Plus', contactPerson: 'Mme Mbala', phone: '+243 820 000 002', email: 'ventes@bureauplus.example', address: 'Kinshasa, Limete' },
  { code: 'FRN-003', name: 'NetSolutions Congo', contactPerson: 'M. Tshisekedi', phone: '+243 990 000 003', email: 'contact@netsolutions.example', address: 'Lubumbashi' },
];

const LOCATIONS = [
  { code: 'MAG-A', name: 'Magasin central - Rayon A', description: 'Consommables et fournitures' },
  { code: 'MAG-B', name: 'Magasin central - Rayon B', description: 'Matériels et pièces de rechange' },
  { code: 'SRV', name: 'Salle serveurs', description: 'Équipements réseau' },
];

interface DemoArticle {
  code: string; designation: string; reference: string; category: string; brand?: string; model?: string;
  uom: string; initial: number; min: number; critical: number; supplier: string; location: string;
  /** Poids de consommation (probabilité d'apparaître dans une sortie) */
  usage: number; maxExit: number;
}

const ARTICLES: DemoArticle[] = [
  { code: 'ART-0001', designation: 'Papier A4 80 g', reference: 'DA-A4-80', category: 'FOUR', brand: 'Double A', uom: 'rame', initial: 120, min: 40, critical: 15, supplier: 'FRN-002', location: 'MAG-A', usage: 10, maxExit: 10 },
  { code: 'ART-0002', designation: 'Toner HP 85A', reference: 'CE285A', category: 'CONSO', brand: 'HP', model: 'LaserJet P1102', uom: 'pce', initial: 14, min: 5, critical: 2, supplier: 'FRN-001', location: 'MAG-A', usage: 5, maxExit: 2 },
  { code: 'ART-0003', designation: 'Clavier USB AZERTY', reference: 'K120', category: 'MAT', brand: 'Logitech', model: 'K120', uom: 'pce', initial: 25, min: 5, critical: 2, supplier: 'FRN-001', location: 'MAG-B', usage: 3, maxExit: 2 },
  { code: 'ART-0004', designation: 'Souris optique USB', reference: 'M90', category: 'MAT', brand: 'Logitech', model: 'M90', uom: 'pce', initial: 30, min: 8, critical: 3, supplier: 'FRN-001', location: 'MAG-B', usage: 4, maxExit: 3 },
  { code: 'ART-0005', designation: 'Câble réseau RJ45 Cat6 - 3 m', reference: 'CAT6-3M', category: 'RESEAU', brand: 'Legrand', uom: 'pce', initial: 80, min: 20, critical: 8, supplier: 'FRN-003', location: 'SRV', usage: 4, maxExit: 6 },
  { code: 'ART-0006', designation: 'Switch réseau 24 ports', reference: 'SG350-28', category: 'RESEAU', brand: 'Cisco', model: 'SG350-28', uom: 'pce', initial: 4, min: 1, critical: 0, supplier: 'FRN-003', location: 'SRV', usage: 1, maxExit: 1 },
  { code: 'ART-0007', designation: 'Routeur Wi-Fi', reference: 'ARCHER-C80', category: 'RESEAU', brand: 'TP-Link', model: 'Archer C80', uom: 'pce', initial: 6, min: 2, critical: 1, supplier: 'FRN-003', location: 'SRV', usage: 1, maxExit: 1 },
  { code: 'ART-0008', designation: 'Disque SSD 512 Go', reference: 'MZ-77E500', category: 'PIECE', brand: 'Samsung', model: '870 EVO', uom: 'pce', initial: 12, min: 4, critical: 2, supplier: 'FRN-001', location: 'MAG-B', usage: 2, maxExit: 2 },
  { code: 'ART-0009', designation: 'Mémoire RAM DDR4 8 Go', reference: 'KVR26N19S8/8', category: 'PIECE', brand: 'Kingston', uom: 'pce', initial: 16, min: 4, critical: 2, supplier: 'FRN-001', location: 'MAG-B', usage: 2, maxExit: 2 },
  { code: 'ART-0010', designation: 'Onduleur 1500 VA', reference: 'BX1500MI', category: 'MAT', brand: 'APC', model: 'Back-UPS 1500', uom: 'pce', initial: 5, min: 2, critical: 1, supplier: 'FRN-001', location: 'MAG-B', usage: 1, maxExit: 1 },
  { code: 'ART-0011', designation: "Cartouche d'encre noire", reference: 'C13T664140', category: 'CONSO', brand: 'Epson', model: 'L3150', uom: 'pce', initial: 20, min: 6, critical: 3, supplier: 'FRN-001', location: 'MAG-A', usage: 5, maxExit: 2 },
  { code: 'ART-0012', designation: 'Toner Canon 737', reference: 'CRG-737', category: 'CONSO', brand: 'Canon', model: 'MF211', uom: 'pce', initial: 8, min: 3, critical: 1, supplier: 'FRN-001', location: 'MAG-A', usage: 2, maxExit: 1 },
  { code: 'ART-0013', designation: 'Classeur à levier A4', reference: 'CL-A4-75', category: 'FOUR', uom: 'pce', initial: 60, min: 15, critical: 5, supplier: 'FRN-002', location: 'MAG-A', usage: 3, maxExit: 5 },
  { code: 'ART-0014', designation: 'Stylos à bille bleus', reference: 'STY-BL-50', category: 'FOUR', uom: 'bte', initial: 25, min: 6, critical: 2, supplier: 'FRN-002', location: 'MAG-A', usage: 3, maxExit: 2 },
];

const EXIT_REASONS = [
  'Remplacement de matériel défectueux',
  'Dotation nouvelle recrue',
  'Consommation courante du service',
  "Renouvellement d'équipement",
  'Besoin ponctuel pour réunion',
];

export async function seedDemo(prisma: PrismaClient, opts: { demoPassword: string }) {
  // --- Comptes de démonstration ---
  const roles = await prisma.role.findMany();
  const roleId = (code: string) => roles.find((r) => r.code === code)!.id;
  const passwordHash = await hashPassword(opts.demoPassword);

  const gesmat = await prisma.user.upsert({
    where: { email: 'gesmat@gestock.local' },
    update: {},
    create: { email: 'gesmat@gestock.local', firstName: 'Paul', lastName: 'KASONGO', passwordHash, roleId: roleId('GESMAT'), phone: '+243 810 111 222' },
  });
  await prisma.user.upsert({
    where: { email: 'admin@gestock.local' },
    update: {},
    create: { email: 'admin@gestock.local', firstName: 'Marie', lastName: 'LUMBALA', passwordHash, roleId: roleId('ADMIN') },
  });

  // --- Organisation ---
  const serviceIds = new Map<string, { departmentId: string; directionId: string; unitId: string; serviceId: string }>();
  for (const dep of ORGANIZATION) {
    const department = await prisma.department.upsert({
      where: { code: dep.code }, update: {}, create: { code: dep.code, name: dep.name },
    });
    for (const dir of dep.directions) {
      const direction = await prisma.direction.upsert({
        where: { code: dir.code }, update: {}, create: { code: dir.code, name: dir.name, departmentId: department.id },
      });
      for (const un of dir.units) {
        const unit = await prisma.unit.upsert({
          where: { code: un.code }, update: {}, create: { code: un.code, name: un.name, directionId: direction.id },
        });
        for (const sv of un.services) {
          const service = await prisma.service.upsert({
            where: { code: sv.code }, update: {}, create: { code: sv.code, name: sv.name, unitId: unit.id },
          });
          serviceIds.set(sv.code, { departmentId: department.id, directionId: direction.id, unitId: unit.id, serviceId: service.id });
        }
      }
    }
  }

  for (const b of BENEFICIARIES) {
    const org = serviceIds.get(b.service)!;
    await prisma.beneficiary.upsert({
      where: { matricule: b.matricule },
      update: {},
      create: {
        matricule: b.matricule, lastName: b.lastName, middleName: b.middleName, firstName: b.firstName, jobTitle: b.jobTitle,
        email: `${b.firstName.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')}.${b.lastName.toLowerCase()}@organisation.example`,
        phone: `+243 81${b.matricule.slice(-4)} ${between(100, 999)}`,
        ...org,
      },
    });
  }

  // --- Référentiels ---
  for (const c of CATEGORIES) {
    await prisma.category.upsert({
      where: { code: c.code }, update: {},
      create: { code: c.code, name: c.name, description: c.description, defaultNature: c.nature },
    });
  }
  for (const u of UNITS_OF_MEASURE) {
    await prisma.unitOfMeasure.upsert({ where: { abbreviation: u.abbreviation }, update: {}, create: u });
  }
  for (const name of BRANDS) {
    await prisma.brand.upsert({ where: { name }, update: {}, create: { name } });
  }
  for (const s of SUPPLIERS) {
    await prisma.supplier.upsert({ where: { code: s.code }, update: {}, create: s });
  }
  for (const l of LOCATIONS) {
    await prisma.storageLocation.upsert({ where: { code: l.code }, update: {}, create: l });
  }

  const [categories, uoms, brands, suppliers, locations] = await Promise.all([
    prisma.category.findMany(), prisma.unitOfMeasure.findMany(), prisma.brand.findMany(),
    prisma.supplier.findMany(), prisma.storageLocation.findMany(),
  ]);

  // --- Articles (le solde est créé par trigger avec le stock initial) ---
  for (const a of ARTICLES) {
    const category = categories.find((c) => c.code === a.category)!;
    await prisma.article.upsert({
      where: { code: a.code },
      update: {},
      create: {
        code: a.code, designation: a.designation, reference: a.reference, model: a.model,
        categoryId: category.id,
        nature: category.defaultNature,
        brandId: a.brand ? brands.find((b) => b.name === a.brand)!.id : undefined,
        unitOfMeasureId: uoms.find((u) => u.abbreviation === a.uom)!.id,
        initialStock: a.initial, minThreshold: a.min, criticalThreshold: a.critical,
        defaultSupplierId: suppliers.find((s) => s.code === a.supplier)!.id,
        storageLocationId: locations.find((l) => l.code === a.location)!.id,
        createdById: gesmat.id,
        createdAt: daysAgo(50),
      },
    });
  }

  // --- Mouvements (une seule fois) ---
  if ((await prisma.stockMovement.count()) > 0) {
    return { movements: 0, skipped: true };
  }
  const movements = await seedMovements(prisma, gesmat);
  return { movements, skipped: false };
}

// ----------------------------------------------------------------------
// Mouvements de démonstration
// ----------------------------------------------------------------------
interface Line { articleCode: string; quantity: number; direction?: StockDirection; unitPrice?: number }

async function seedMovements(prisma: PrismaClient, gesmat: User) {
  const articles = await prisma.article.findMany();
  const idByCode = new Map(articles.map((a) => [a.code, a.id]));
  const beneficiaries = await prisma.beneficiary.findMany();
  const suppliers = await prisma.supplier.findMany();
  const actor = { userId: gesmat.id, userName: `${gesmat.firstName} ${gesmat.lastName}`, userEmail: gesmat.email, userRole: 'GESMAT' as const };
  let count = 0;

  async function balance(code: string) {
    const b = await prisma.stockBalance.findUniqueOrThrow({ where: { articleId: idByCode.get(code)! } });
    return b.quantity;
  }

  async function createMovement(
    type: MovementType, date: Date, lines: Line[],
    extra: { supplierCode?: string; invoiceNumber?: string; beneficiaryId?: string; reason?: string; observation?: string } = {},
  ) {
    const prefix = type === 'ENTREE' ? 'BE' : type === 'SORTIE' ? 'BS' : 'RG';
    const beneficiary = extra.beneficiaryId ? beneficiaries.find((b) => b.id === extra.beneficiaryId)! : undefined;

    return prisma.$transaction(async (tx) => {
      const [{ n }] = await tx.$queryRaw<{ n: string }[]>`SELECT gestock_next_document_number(${prefix}, ${date}::timestamptz) AS n`;
      // Lignes triées par article : ordre de verrouillage constant (pas d'interblocage)
      const sorted = [...lines].sort((x, y) => idByCode.get(x.articleCode)!.localeCompare(idByCode.get(y.articleCode)!));

      const movement = await tx.stockMovement.create({
        data: {
          number: n, type, movementDate: date, createdAt: date, createdById: gesmat.id,
          supplierId: extra.supplierCode ? suppliers.find((s) => s.code === extra.supplierCode)!.id : undefined,
          invoiceNumber: extra.invoiceNumber,
          beneficiaryId: beneficiary?.id,
          departmentId: beneficiary?.departmentId, directionId: beneficiary?.directionId,
          unitId: beneficiary?.unitId, serviceId: beneficiary?.serviceId,
          reason: extra.reason, observation: extra.observation,
          items: {
            create: sorted.map((l) => ({
              articleId: idByCode.get(l.articleCode)!,
              quantity: l.quantity,
              direction: l.direction ?? (type === 'SORTIE' ? 'SORTANT' : 'ENTRANT'),
              unitPrice: l.unitPrice,
            })),
          },
        },
        include: { items: true },
      });

      // Journal d'audit : une ligne par article mouvementé
      await tx.auditLog.createMany({
        data: movement.items.map((item) => ({
          ...actor,
          action: type === 'ENTREE' ? 'ENTREE_STOCK' : type === 'SORTIE' ? 'SORTIE_STOCK' : 'REGULARISATION',
          category: 'MOUVEMENT',
          description: `${type === 'ENTREE' ? 'Entrée' : type === 'SORTIE' ? 'Sortie' : 'Régularisation'} ${movement.number} : ${item.quantity} unité(s)`,
          entityType: 'StockMovement', entityId: movement.id,
          articleId: item.articleId, quantityBefore: item.stockBefore, quantityAfter: item.stockAfter,
          movementRef: movement.number, reason: extra.reason, createdAt: date,
        })),
      });
      count++;
      return movement;
    });
  }

  // Réceptions fournisseurs
  await createMovement('ENTREE', daysAgo(42, 10), [
    { articleCode: 'ART-0001', quantity: 100, unitPrice: 6.5 },
    { articleCode: 'ART-0013', quantity: 40, unitPrice: 3.2 },
    { articleCode: 'ART-0014', quantity: 20, unitPrice: 4.0 },
  ], { supplierCode: 'FRN-002', invoiceNumber: 'FAC-BP-2026-0412', observation: 'Livraison complète' });
  await createMovement('ENTREE', daysAgo(35, 11), [
    { articleCode: 'ART-0002', quantity: 10, unitPrice: 78 },
    { articleCode: 'ART-0011', quantity: 12, unitPrice: 14 },
    { articleCode: 'ART-0008', quantity: 6, unitPrice: 55 },
    { articleCode: 'ART-0009', quantity: 8, unitPrice: 29 },
  ], { supplierCode: 'FRN-001', invoiceNumber: 'FAC-IT-7781' });
  await createMovement('ENTREE', daysAgo(20, 9), [
    { articleCode: 'ART-0005', quantity: 50, unitPrice: 2.5 },
    { articleCode: 'ART-0006', quantity: 2, unitPrice: 420 },
  ], { supplierCode: 'FRN-003', invoiceNumber: 'BL-NS-1190' });
  await createMovement('ENTREE', daysAgo(8, 14), [
    { articleCode: 'ART-0001', quantity: 60, unitPrice: 6.6 },
    { articleCode: 'ART-0004', quantity: 10, unitPrice: 9 },
  ], { supplierCode: 'FRN-002', invoiceNumber: 'FAC-BP-2026-0533' });

  // Sorties quotidiennes sur 40 jours ; consommation plus forte sur les 15 derniers jours
  const weighted = ARTICLES.flatMap((a) => Array<DemoArticle>(a.usage).fill(a));
  for (let day = 40; day >= 1; day--) {
    const date = daysAgo(day);
    if (date.getDay() === 0 || date.getDay() === 6) continue; // pas de sortie le week-end
    const exitsToday = day <= 15 ? between(2, 4) : between(1, 2);
    for (let e = 0; e < exitsToday; e++) {
      const lines: Line[] = [];
      for (let l = 0; l < between(1, 3); l++) {
        const art = pick(weighted);
        if (lines.some((x) => x.articleCode === art.code)) continue;
        const factor = day <= 15 && art.code === 'ART-0001' ? 2 : 1; // le papier A4 s'emballe
        const available = await balance(art.code);
        const qty = Math.min(available, between(1, art.maxExit * factor));
        if (qty > 0) lines.push({ articleCode: art.code, quantity: qty });
      }
      if (!lines.length) continue;
      await createMovement('SORTIE', daysAgo(day, between(8, 16)), lines, {
        beneficiaryId: pick(beneficiaries).id,
        reason: pick(EXIT_REASONS),
      });
    }
  }

  // Inventaire : écart constaté sur les classeurs
  await createMovement('REGULARISATION', daysAgo(5, 15), [
    { articleCode: 'ART-0013', quantity: 3, direction: 'SORTANT' },
  ], { reason: 'Inventaire mensuel : 3 classeurs endommagés (humidité) retirés du stock', observation: 'Constat signé par le chef de magasin' });

  // Situations d'alerte réalistes pour la démonstration
  const support = beneficiaries.find((b) => b.matricule === 'MAT-0006')!;
  const toner = await balance('ART-0002');
  if (toner > 0) {
    await createMovement('SORTIE', daysAgo(1, 10), [{ articleCode: 'ART-0002', quantity: toner }], {
      beneficiaryId: support.id, reason: 'Remplacement des toners du parc d’imprimantes',
    }); // → rupture
  }
  const ink = await balance('ART-0011');
  if (ink > 4) {
    await createMovement('SORTIE', daysAgo(1, 11), [{ articleCode: 'ART-0011', quantity: ink - 4 }], {
      beneficiaryId: support.id, reason: 'Dotation des imprimantes jet d’encre',
    }); // → stock faible
  }

  // Une sortie saisie par erreur puis annulée (le stock est automatiquement restitué)
  const wrong = await createMovement('SORTIE', daysAgo(3, 9), [{ articleCode: 'ART-0010', quantity: 1 }], {
    beneficiaryId: pick(beneficiaries).id, reason: 'Remplacement onduleur',
  });
  const cancelledAt = daysAgo(3, 10);
  await prisma.$transaction(async (tx) => {
    await tx.stockMovement.update({
      where: { id: wrong.id },
      data: { status: 'ANNULE', cancelledAt, cancelledById: gesmat.id, cancelReason: 'Erreur de bénéficiaire, sortie ressaisie' },
    });
    await tx.auditLog.create({
      data: {
        ...actor, action: 'ANNULATION', category: 'MOUVEMENT',
        description: `Annulation du bon ${wrong.number}`, entityType: 'StockMovement', entityId: wrong.id,
        articleId: wrong.items[0].articleId, quantityBefore: wrong.items[0].stockAfter, quantityAfter: wrong.items[0].stockBefore,
        movementRef: wrong.number, reason: 'Erreur de bénéficiaire, sortie ressaisie', createdAt: cancelledAt,
      },
    });
  });

  return count;
}
