import { Route, Routes } from 'react-router-dom';
import { AppLayout } from '@/components/layout/AppLayout';
import { allNavItems } from '@/config/navigation';
import { DashboardPage } from '@/pages/DashboardPage';
import { ModulePendingPage } from '@/pages/ModulePendingPage';
import { NotFoundPage } from '@/pages/NotFoundPage';

// Les modules non encore livrés pointent vers une page d'attente.
// Chaque phase remplacera ces routes par les vrais écrans.
const pendingRoutes = allNavItems.filter((i) => i.path !== '/');

export default function App() {
  return (
    <Routes>
      <Route element={<AppLayout />}>
        <Route index element={<DashboardPage />} />
        {pendingRoutes.map((item) => (
          <Route key={item.path} path={item.path.slice(1)} element={<ModulePendingPage item={item} />} />
        ))}
        <Route path="*" element={<NotFoundPage />} />
      </Route>
    </Routes>
  );
}
