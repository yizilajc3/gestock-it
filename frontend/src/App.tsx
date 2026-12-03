import type { ReactElement } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import { RequireAuth, RequirePermission } from '@/components/auth/RouteGuards';
import { AppLayout } from '@/components/layout/AppLayout';
import { allNavItems } from '@/config/navigation';
import { AccountPasswordPage } from '@/pages/account/AccountPasswordPage';
import { RolesPage } from '@/pages/admin/RolesPage';
import { UsersPage } from '@/pages/admin/users/UsersPage';
import { ChangePasswordPage } from '@/pages/auth/ChangePasswordPage';
import { LoginPage } from '@/pages/auth/LoginPage';
import { DashboardPage } from '@/pages/DashboardPage';
import { ModulePendingPage } from '@/pages/ModulePendingPage';
import { NotFoundPage } from '@/pages/NotFoundPage';
import { SpaceSelectPage } from '@/pages/SpaceSelectPage';
import { BeneficiariesPage } from '@/pages/organization/BeneficiariesPage';
import { OrgLevelPage } from '@/pages/organization/OrgLevelPage';
import { ArticleDetailPage } from '@/pages/stock/articles/ArticleDetailPage';
import { ArticlesPage } from '@/pages/stock/articles/ArticlesPage';
import { ReferentialPage } from '@/pages/stock/referentials/ReferentialPage';
import { SupplierDetailPage } from '@/pages/stock/referentials/SupplierDetailPage';
import { EntryFormPage } from '@/pages/movements/EntryFormPage';
import { EquipmentPage } from '@/pages/movements/EquipmentPage';
import { ExitFormPage } from '@/pages/movements/ExitFormPage';
import { AdjustmentFormPage } from '@/pages/movements/AdjustmentFormPage';
import { StockStatePage } from '@/pages/reports/StockStatePage';
import { EntriesSituationPage } from '@/pages/situations/EntriesSituationPage';
import { ExitsSituationPage } from '@/pages/situations/ExitsSituationPage';
import { StockCardPage } from '@/pages/situations/StockCardPage';
import { AllocationsPage } from '@/pages/situations/AllocationsPage';
import { LicensesPage } from '@/pages/licenses/LicensesPage';
import { LicenseDetailPage } from '@/pages/licenses/LicenseDetailPage';
import { ConsumptionPage } from '@/pages/reports/ConsumptionPage';
import { AlertsPage } from '@/pages/alerts/AlertsPage';
import { NotificationsPage } from '@/pages/alerts/NotificationsPage';
import { PeriodicReportsPage } from '@/pages/alerts/PeriodicReportsPage';
import { EmailSettingsPage } from '@/pages/admin/EmailSettingsPage';
import { SettingsPage } from '@/pages/admin/SettingsPage';
import { AuditPage } from '@/pages/audit/AuditPage';
import { MovementDetailPage } from '@/pages/movements/MovementDetailPage';
import { MovementsListPage } from '@/pages/movements/MovementsListPage';
import { BudgetPage } from '@/pages/situations/BudgetPage';
import { PurchaseOrdersPage } from '@/pages/purchases/PurchaseOrdersPage';
import { PurchaseOrderDetailPage } from '@/pages/purchases/PurchaseOrderDetailPage';
import { ReplenishmentPage } from '@/pages/purchases/ReplenishmentPage';
import { ForgotPasswordPage, ResetPasswordPage } from '@/pages/auth/PasswordResetPages';
import { BackupsPage } from '@/pages/admin/BackupsPage';
import { TransfersListPage } from '@/pages/transfers/TransfersListPage';
import { TransferFormPage } from '@/pages/transfers/TransferFormPage';
import { TransferDetailPage } from '@/pages/transfers/TransferDetailPage';
import { LocationStockPage } from '@/pages/situations/LocationStockPage';

/** Écrans déjà livrés ; les autres modules du menu affichent une page d'attente. */
const IMPLEMENTED: Record<string, ReactElement> = {
  '/admin/utilisateurs': <UsersPage />,
  '/admin/roles': <RolesPage />,
  '/departements': <OrgLevelPage key="department" level="department" />,
  '/unites': <OrgLevelPage key="unit" level="unit" />,
  '/services': <OrgLevelPage key="service" level="service" />,
  '/beneficiaires': <BeneficiariesPage />,
  '/articles': <ArticlesPage />,
  '/entrees': <MovementsListPage key="entrees" type="ENTREE" title="Entrées de stock" description="Réceptions de marchandises validées par le gestionnaire." />,
  '/sorties': <MovementsListPage key="sorties" type="SORTIE" title="Sorties de stock" description="Sorties vers les bénéficiaires, validées par le gestionnaire." />,
  '/bons-sortie': <MovementsListPage key="bons-sortie" type="SORTIE" vouchers title="Bons de sortie" description="Consultation et impression des bons de sortie (PDF)." />,
  '/regularisations': <MovementsListPage key="regularisations" type="REGULARISATION" title="Régularisations" description="Corrections de stock justifiées (inventaires, casse, pertes, erreurs)." />,
  '/mouvements': <MovementsListPage key="mouvements" title="Historique des mouvements" description="Toutes les entrées, sorties et régularisations, validées ou annulées." />,
  '/rapports/mouvements': <MovementsListPage key="rapport-mouvements" title="Historique des mouvements" description="Rapport des mouvements par période, type et statut." />,
  '/situations/stock': <StockStatePage />,
  '/situations/emplacements': <LocationStockPage />,
  '/transferts': <TransfersListPage />,
  '/situations/entrees': <EntriesSituationPage />,
  '/situations/sorties': <ExitsSituationPage />,
  '/situations/fiche-stock': <StockCardPage key="picker" />,
  '/situations/affectations': <AllocationsPage />,
  '/situations/budget': <BudgetPage />,
  '/equipements': <EquipmentPage />,
  '/commandes': <PurchaseOrdersPage />,
  '/reapprovisionnement': <ReplenishmentPage />,
  '/licences': <LicensesPage />,
  '/rapports/periodiques': <PeriodicReportsPage />,
  '/alertes/stock-faible': <AlertsPage key="faible" type="STOCK_FAIBLE" />,
  '/alertes/ruptures': <AlertsPage key="rupture" type="RUPTURE" />,
  '/alertes/forte-consommation': <AlertsPage key="forte" type="FORTE_CONSOMMATION" />,
  '/notifications': <NotificationsPage />,
  '/admin/parametres': <SettingsPage />,
  '/audit/operations': <AuditPage key="operations" view="operations" />,
  '/audit/connexions': <AuditPage key="connexions" view="connexions" />,
  '/audit/modifications': <AuditPage key="modifications" view="modifications" />,
  '/admin/email': <EmailSettingsPage />,
  '/admin/sauvegardes': <BackupsPage />,
  '/rapports/top-articles': <ConsumptionPage key="articles" focus="articles" />,
  '/rapports/consommation-departements': <ConsumptionPage key="departments" focus="departments" />,
  '/rapports/consommation-services': <ConsumptionPage key="services" focus="services" />,
  '/bons-entree': <MovementsListPage key="bons-entree" type="ENTREE" vouchers title="Bons d'entrée" description="Consultation et impression des bons d'entrée (PDF)." />,
  '/categories': <ReferentialPage key="categories" kind="categories" />,
  '/marques': <ReferentialPage key="brands" kind="brands" />,
  '/unites-mesure': <ReferentialPage key="units-of-measure" kind="units-of-measure" />,
  '/fournisseurs': <ReferentialPage key="suppliers" kind="suppliers" />,
  '/emplacements': <ReferentialPage key="storage-locations" kind="storage-locations" />,
};

export default function App() {
  return (
    <Routes>
      <Route path="/connexion" element={<LoginPage />} />
      <Route path="/mot-de-passe-oublie" element={<ForgotPasswordPage />} />
      <Route path="/reinitialiser-mot-de-passe" element={<ResetPasswordPage />} />

      <Route element={<RequireAuth />}>
        <Route path="/changer-mot-de-passe" element={<ChangePasswordPage />} />
        <Route path="/espace" element={<SpaceSelectPage />} />

        <Route element={<AppLayout />}>
          <Route
            index
            element={<RequirePermission permission="dashboard.view"><DashboardPage /></RequirePermission>}
          />
          {allNavItems
            .filter((i) => i.path !== '/')
            .map((item) => (
              <Route
                key={item.path}
                path={item.path.slice(1)}
                element={
                  <RequirePermission permission={item.permission}>
                    {IMPLEMENTED[item.path] ?? <ModulePendingPage item={item} />}
                  </RequirePermission>
                }
              />
            ))}
          <Route
            path="commandes/:id"
            element={<RequirePermission permission="movements.view"><PurchaseOrderDetailPage /></RequirePermission>}
          />
          <Route
            path="fournisseurs/:id"
            element={<RequirePermission permission="referentials.view"><SupplierDetailPage /></RequirePermission>}
          />
          <Route
            path="articles/:id"
            element={<RequirePermission permission="articles.view"><ArticleDetailPage /></RequirePermission>}
          />
          <Route
            path="entrees/nouvelle"
            element={<RequirePermission permission="entries.create"><EntryFormPage /></RequirePermission>}
          />
          <Route
            path="sorties/nouvelle"
            element={<RequirePermission permission="exits.create"><ExitFormPage /></RequirePermission>}
          />
          <Route
            path="regularisations/nouvelle"
            element={<RequirePermission permission="adjustments.create"><AdjustmentFormPage /></RequirePermission>}
          />
          <Route
            path="transferts/nouveau"
            element={<RequirePermission permission="transfers.create"><TransferFormPage /></RequirePermission>}
          />
          <Route
            path="transferts/:id"
            element={<RequirePermission permission="movements.view"><TransferDetailPage /></RequirePermission>}
          />
          <Route
            path="mouvements/:id"
            element={<RequirePermission permission="movements.view"><MovementDetailPage /></RequirePermission>}
          />
          <Route
            path="licences/:id"
            element={<RequirePermission permission="licenses.view"><LicenseDetailPage /></RequirePermission>}
          />
          <Route
            path="situations/fiche-stock/:id"
            element={<RequirePermission permission="stock.view"><StockCardPage /></RequirePermission>}
          />
          {/* Ancienne adresse de l'état du stock */}
          <Route path="rapports/etat-stock" element={<Navigate to="/situations/stock" replace />} />
          <Route path="mon-compte/mot-de-passe" element={<AccountPasswordPage />} />
          <Route path="*" element={<NotFoundPage />} />
        </Route>
      </Route>
    </Routes>
  );
}
