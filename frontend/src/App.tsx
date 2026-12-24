import { useState } from 'react';
import { AuthProvider, useAuth } from './context/AuthContext';
import { Layout, TabKey } from './components/Layout';
import { LoginPage } from './pages/LoginPage';
import { InventoryPage } from './pages/InventoryPage';
import { ScanOrderPage } from './pages/ScanOrderPage';
import { ErpOrderPage } from './pages/ErpOrderPage';
import { CobroPage } from './pages/CobroPage';
import { PricesPage } from './pages/PricesPage';
import { ExpensesPage } from './pages/ExpensesPage';
import { ProfilePage } from './pages/ProfilePage';

function AppContent() {
  const { user, loading } = useAuth();
  const [activeTab, setActiveTab] = useState<TabKey>('inventory');

  if (loading) {
    return (
      <div className="min-h-dvh flex items-center justify-center bg-[var(--surface-canvas)] text-[var(--ink-secondary)] text-sm">
        Cargando tu sesión...
      </div>
    );
  }

  if (!user) {
    return <LoginPage />;
  }

  return (
    <Layout activeTab={activeTab} onChangeTab={setActiveTab}>
      {activeTab === 'inventory' && <InventoryPage onNavigate={setActiveTab} />}
      {activeTab === 'scan' && <ScanOrderPage onNavigate={setActiveTab} />}
      {activeTab === 'erp' && user.can_sync_erp && <ErpOrderPage />}
      {activeTab === 'cobro' && <CobroPage />}
      {activeTab === 'prices' && <PricesPage />}
      {activeTab === 'expenses' && <ExpensesPage />}
      {activeTab === 'profile' && <ProfilePage />}
    </Layout>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <AppContent />
    </AuthProvider>
  );
}
