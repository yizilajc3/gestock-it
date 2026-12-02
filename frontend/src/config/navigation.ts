import {
  LayoutDashboard, Package, Tags, Award, Ruler, Truck, Warehouse,
  ArrowDownToLine, ArrowUpFromLine, History, FileInput, FileOutput, SlidersHorizontal,
  Building2, Landmark, Boxes, Network, Users,
  ClipboardList, TrendingUp, PieChart, BarChart3, FileClock, CalendarRange,
  TriangleAlert, PackageX, Flame, Bell,
  PackagePlus, PackageMinus, BookOpenText, Target, KeyRound, Laptop,
  ScrollText, LogIn, FilePen,
  UserCog, ShieldCheck, Settings, Mail,
  type LucideIcon,
} from 'lucide-react';

export interface NavItem {
  label: string;
  path: string;
  icon: LucideIcon;
  /** Permission requise pour voir le module (contrôlée aussi par l'API). */
  permission: string;
  /** Phase de développement dans laquelle le module est livré. */
  phase: number;
  description: string;
}

export interface NavSection {
  title: string;
  items: NavItem[];
}

/** Menu latéral de GESTOCK IT (cahier des charges §15). */
export const navigation: NavSection[] = [
  {
    title: 'Tableau de bord',
    items: [
      { label: 'Tableau de bord', path: '/', icon: LayoutDashboard, phase: 9, permission: 'dashboard.view', description: "Vue d'ensemble des stocks, mouvements et alertes." },
    ],
  },
  {
    title: 'Gestion du stock',
    items: [
      { label: 'Articles', path: '/articles', icon: Package, phase: 5, permission: 'articles.view', description: 'Fiches articles : consommables et équipements durables.' },
      { label: 'Catégories', path: '/categories', icon: Tags, phase: 5, permission: 'referentials.view', description: 'Catégories d’articles.' },
      { label: 'Marques', path: '/marques', icon: Award, phase: 5, permission: 'referentials.view', description: 'Marques des articles.' },
      { label: 'Unités de mesure', path: '/unites-mesure', icon: Ruler, phase: 5, permission: 'referentials.view', description: 'Unités de mesure (pièce, rame, boîte...).' },
      { label: 'Fournisseurs', path: '/fournisseurs', icon: Truck, phase: 5, permission: 'referentials.view', description: 'Fournisseurs et coordonnées.' },
      { label: 'Emplacements', path: '/emplacements', icon: Warehouse, phase: 5, permission: 'referentials.view', description: 'Emplacements de stockage.' },
    ],
  },
  {
    title: 'Mouvements',
    items: [
      { label: 'Entrées de stock', path: '/entrees', icon: ArrowDownToLine, phase: 6, permission: 'movements.view', description: 'Enregistrement des réceptions.' },
      { label: 'Sorties de stock', path: '/sorties', icon: ArrowUpFromLine, phase: 7, permission: 'movements.view', description: 'Sorties vers un agent, une direction, un service ou un lieu.' },
      { label: 'Équipements affectés', path: '/equipements', icon: Laptop, phase: 18, permission: 'movements.view', description: 'Suivi des équipements durables : affectation, restitution, rebut, réaffectation.' },
      { label: 'Historique des mouvements', path: '/mouvements', icon: History, phase: 8, permission: 'movements.view', description: 'Tous les mouvements validés et annulés.' },
      { label: "Bons d'entrée", path: '/bons-entree', icon: FileInput, phase: 6, permission: 'vouchers.view', description: "Bons d'entrée générés (PDF)." },
      { label: 'Bons de sortie', path: '/bons-sortie', icon: FileOutput, phase: 7, permission: 'vouchers.view', description: 'Bons de sortie générés (PDF).' },
      { label: 'Régularisations', path: '/regularisations', icon: SlidersHorizontal, phase: 8, permission: 'movements.view', description: 'Corrections de stock justifiées.' },
    ],
  },
  {
    title: 'Situations',
    items: [
      { label: 'Situation du stock', path: '/situations/stock', icon: ClipboardList, phase: 16, permission: 'stock.view', description: 'Stock d’ouverture, entrées, sorties, régularisations et stock de clôture.' },
      { label: 'Situation des entrées', path: '/situations/entrees', icon: PackagePlus, phase: 16, permission: 'stock.view', description: 'Réceptions par article et par fournisseur, avec montants.' },
      { label: 'Situation des sorties', path: '/situations/sorties', icon: PackageMinus, phase: 16, permission: 'stock.view', description: 'Sorties par article, direction, service et bénéficiaire.' },
      { label: 'Affectations : prévu / fait', path: '/situations/affectations', icon: Target, phase: 17, permission: 'stock.view', description: 'Plan d’affectation par direction et taux de réalisation.' },
      { label: 'Fiche de stock', path: '/situations/fiche-stock', icon: BookOpenText, phase: 16, permission: 'stock.view', description: 'Chronologie d’un article avec solde progressif.' },
    ],
  },
  {
    title: 'Licences',
    items: [
      { label: "Licences d'applications", path: '/licences', icon: KeyRound, phase: 18, permission: 'licenses.view', description: 'Registre des licences, attributions et échéances.' },
    ],
  },
  {
    title: 'Organisation',
    items: [
      { label: 'Départements', path: '/departements', icon: Building2, phase: 4, permission: 'organization.view', description: 'Départements de l’organisation.' },
      { label: 'Directions', path: '/directions', icon: Landmark, phase: 4, permission: 'organization.view', description: 'Directions rattachées aux départements.' },
      { label: 'Unités', path: '/unites', icon: Boxes, phase: 4, permission: 'organization.view', description: 'Unités rattachées aux directions.' },
      { label: 'Services', path: '/services', icon: Network, phase: 4, permission: 'organization.view', description: 'Services rattachés aux unités.' },
      { label: 'Bénéficiaires', path: '/beneficiaires', icon: Users, phase: 4, permission: 'beneficiaries.view', description: 'Agents bénéficiaires des sorties.' },
    ],
  },
  {
    title: 'Rapports',
    items: [
      { label: 'Articles les plus consommés', path: '/rapports/top-articles', icon: TrendingUp, phase: 10, permission: 'statistics.view', description: 'Classement des articles les plus sortis.' },
      { label: 'Consommation par département', path: '/rapports/consommation-departements', icon: PieChart, phase: 10, permission: 'statistics.view', description: 'Répartition des sorties par département.' },
      { label: 'Consommation par service', path: '/rapports/consommation-services', icon: BarChart3, phase: 10, permission: 'statistics.view', description: 'Répartition des sorties par service.' },
      { label: 'Historique des mouvements', path: '/rapports/mouvements', icon: FileClock, phase: 13, permission: 'reports.view', description: 'Rapport des mouvements exportable.' },
      { label: 'Rapports périodiques', path: '/rapports/periodiques', icon: CalendarRange, phase: 11, permission: 'reports.view', description: 'Rapports automatiques tous les 15 jours.' },
    ],
  },
  {
    title: 'Alertes',
    items: [
      { label: 'Stock faible', path: '/alertes/stock-faible', icon: TriangleAlert, phase: 11, permission: 'alerts.view', description: 'Articles sous le seuil minimum.' },
      { label: 'Ruptures', path: '/alertes/ruptures', icon: PackageX, phase: 11, permission: 'alerts.view', description: 'Articles en rupture de stock.' },
      { label: 'Forte consommation', path: '/alertes/forte-consommation', icon: Flame, phase: 11, permission: 'alerts.view', description: 'Consommation anormale sur 15 jours.' },
      { label: 'Notifications', path: '/notifications', icon: Bell, phase: 11, permission: 'notifications.view', description: 'Notifications reçues.' },
    ],
  },
  {
    title: 'Audit',
    items: [
      { label: 'Journal des opérations', path: '/audit/operations', icon: ScrollText, phase: 12, permission: 'audit.view', description: 'Journal d’audit immuable.' },
      { label: 'Historique des connexions', path: '/audit/connexions', icon: LogIn, phase: 12, permission: 'audit.view', description: 'Connexions et déconnexions.' },
      { label: 'Historique des modifications', path: '/audit/modifications', icon: FilePen, phase: 12, permission: 'audit.view', description: 'Données avant / après modification.' },
    ],
  },
  {
    title: 'Administration',
    items: [
      { label: 'Utilisateurs', path: '/admin/utilisateurs', icon: UserCog, phase: 3, permission: 'users.view', description: 'Comptes utilisateurs.' },
      { label: 'Rôles et permissions', path: '/admin/roles', icon: ShieldCheck, phase: 3, permission: 'users.view', description: 'Rôles et matrice des permissions.' },
      { label: 'Paramètres généraux', path: '/admin/parametres', icon: Settings, phase: 11, permission: 'settings.manage', description: 'Seuils, notifications, application.' },
      { label: 'Configuration email', path: '/admin/email', icon: Mail, phase: 11, permission: 'email.manage', description: 'Serveur SMTP et destinataires.' },
    ],
  },
];

export const allNavItems: NavItem[] = navigation.flatMap((s) => s.items);
