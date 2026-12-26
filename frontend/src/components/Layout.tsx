import React, { useEffect, useState } from 'react';
import {
  PackageSearch,
  Camera,
  Send,
  CreditCard,
  Tag,
  Receipt,
  UserCircle,
  WifiOff,
  LogOut,
  Sun,
  Moon,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { getResolvedTheme, toggleThemeQuick } from '../lib/theme';

export type TabKey = 'inventory' | 'scan' | 'erp' | 'cobro' | 'prices' | 'expenses' | 'profile';

interface LayoutProps {
  activeTab: TabKey;
  onChangeTab: (tab: TabKey) => void;
  children: React.ReactNode;
}

const NAV_ITEMS: {
  key: TabKey;
  label: string;
  shortLabel: string;
  icon: React.ComponentType<{ className?: string }>;
  erpOnly?: boolean;
}[] = [
  { key: 'inventory', label: 'Existencias', shortLabel: 'Stock', icon: PackageSearch },
  { key: 'scan', label: 'Capturar', shortLabel: 'Foto', icon: Camera },
  { key: 'erp', label: 'Pedido ERP', shortLabel: 'ERP', icon: Send, erpOnly: true },
  { key: 'cobro', label: 'Cobranza', shortLabel: 'Cobro', icon: CreditCard },
  { key: 'prices', label: 'Precios', shortLabel: 'Precios', icon: Tag },
  { key: 'expenses', label: 'Viáticos', shortLabel: 'Viáticos', icon: Receipt },
  { key: 'profile', label: 'Perfil', shortLabel: 'Perfil', icon: UserCircle },
];

export function Layout({ activeTab, onChangeTab, children }: LayoutProps) {
  const { user, isOnline, logout } = useAuth();
  const [resolvedTheme, setResolvedTheme] = useState<'light' | 'dark'>(() => getResolvedTheme());
  const visibleNavItems = NAV_ITEMS.filter((n) => !n.erpOnly || user?.can_sync_erp);
  // Keep mobile bottom bar airy (max 5 primary field-sales tabs); Viáticos & Perfil live in mobile top header
  const mobileBottomItems = visibleNavItems.filter((n) => n.key !== 'expenses' && n.key !== 'profile');
  const currentNav = visibleNavItems.find((n) => n.key === activeTab);

  useEffect(() => {
    const sync = () => setResolvedTheme(getResolvedTheme());
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    mq.addEventListener('change', sync);
    window.addEventListener('cvs:theme-change', sync);
    window.addEventListener('storage', sync);
    return () => {
      mq.removeEventListener('change', sync);
      window.removeEventListener('cvs:theme-change', sync);
      window.removeEventListener('storage', sync);
    };
  }, []);

  const handleToggleTheme = () => {
    toggleThemeQuick();
    setResolvedTheme(getResolvedTheme());
  };

  return (
    <div className="min-h-dvh flex flex-col md:flex-row bg-[var(--surface-canvas)] text-[var(--ink-primary)]">
      {/* Desktop Sidebar */}
      <aside className="hidden md:flex md:w-56 md:flex-col md:fixed md:inset-y-0 bg-[var(--surface-rail)] border-r border-[var(--line-subtle)]">
        <div className="px-5 pt-6 pb-5 border-b border-[var(--line-subtle)]">
          <div className="flex items-center gap-2.5">
            <span className="text-lg font-bold tracking-tight text-[var(--brand)] leading-none">
              CVS
            </span>
            <span className="text-sm font-semibold text-[var(--ink-primary)] leading-none">
              Ventas
            </span>
          </div>
          <p className="mt-1.5 text-xs text-[var(--ink-secondary)] truncate tabular">
            {user?.branch} · #{user?.agent_code}
          </p>
        </div>

        <nav aria-label="Navegación principal" className="flex-1 py-4 px-2.5 space-y-0.5">
          {visibleNavItems.map(({ key, label, icon: Icon }) => {
            const active = activeTab === key;
            return (
              <button
                key={key}
                type="button"
                aria-current={active ? 'page' : undefined}
                onClick={() => onChangeTab(key)}
                className={`w-full flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm transition-colors ${
                  active
                    ? 'bg-[var(--brand-soft)] text-[var(--brand)] font-semibold'
                    : 'text-[var(--ink-secondary)] font-medium hover:bg-[var(--surface-subtle)] hover:text-[var(--ink-primary)]'
                }`}
              >
                <Icon className="h-[18px] w-[18px] shrink-0" />
                <span>{label}</span>
              </button>
            );
          })}
        </nav>

        <div className="p-3.5 border-t border-[var(--line-subtle)] space-y-2">
          <p className="px-1 text-xs font-medium text-[var(--ink-secondary)] truncate" title={user?.full_name}>
            {user?.full_name}
          </p>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={handleToggleTheme}
              aria-label={resolvedTheme === 'dark' ? 'Cambiar a tema claro' : 'Cambiar a tema oscuro'}
              title={resolvedTheme === 'dark' ? 'Tema claro' : 'Tema oscuro'}
              className="flex h-9 w-9 items-center justify-center rounded-lg border border-[var(--line-subtle)] bg-[var(--surface-sheet)] text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] shrink-0"
            >
              {resolvedTheme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
            <button
              type="button"
              onClick={logout}
              className="flex-1 flex items-center justify-center gap-1.5 h-9 rounded-lg border border-[var(--line-subtle)] bg-[var(--surface-sheet)] px-2.5 text-xs font-medium text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]"
            >
              <LogOut className="h-3.5 w-3.5" />
              Salir
            </button>
          </div>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex-1 flex flex-col md:pl-56 pb-[calc(5rem+env(safe-area-inset-bottom))] md:pb-10">
        {/* Compact mobile header */}
        <header className="sticky top-0 z-20 flex md:hidden items-center justify-between bg-[var(--surface-sheet)] border-b border-[var(--line-subtle)] px-4 pt-[env(safe-area-inset-top)] min-h-14">
          <div className="flex items-center gap-2 min-w-0">
            <span className="text-sm font-bold text-[var(--brand)] shrink-0">CVS</span>
            <span className="text-[var(--line-strong)]">/</span>
            <span className="font-semibold text-[15px] text-[var(--ink-primary)] truncate">
              {currentNav?.label || 'Ventas'}
            </span>
          </div>
          <div className="flex items-center gap-0.5">
            <button
              type="button"
              onClick={() => onChangeTab('expenses')}
              aria-label="Viáticos"
              aria-current={activeTab === 'expenses' ? 'page' : undefined}
              className={`flex h-10 w-10 items-center justify-center rounded-lg transition-colors ${
                activeTab === 'expenses'
                  ? 'bg-[var(--brand-soft)] text-[var(--brand)]'
                  : 'text-[var(--ink-secondary)] hover:bg-[var(--surface-subtle)]'
              }`}
            >
              <Receipt className="h-[18px] w-[18px]" />
            </button>
            <button
              type="button"
              onClick={() => onChangeTab('profile')}
              aria-label="Perfil"
              aria-current={activeTab === 'profile' ? 'page' : undefined}
              className={`flex h-10 w-10 items-center justify-center rounded-lg transition-colors ${
                activeTab === 'profile'
                  ? 'bg-[var(--brand-soft)] text-[var(--brand)]'
                  : 'text-[var(--ink-secondary)] hover:bg-[var(--surface-subtle)]'
              }`}
            >
              <UserCircle className="h-[18px] w-[18px]" />
            </button>
            <button
              type="button"
              onClick={handleToggleTheme}
              aria-label={resolvedTheme === 'dark' ? 'Cambiar a tema claro' : 'Cambiar a tema oscuro'}
              className="flex h-10 w-10 items-center justify-center rounded-lg text-[var(--ink-secondary)] hover:bg-[var(--surface-subtle)]"
            >
              {resolvedTheme === 'dark' ? <Sun className="h-[18px] w-[18px]" /> : <Moon className="h-[18px] w-[18px]" />}
            </button>
            <button
              type="button"
              onClick={logout}
              aria-label="Cerrar sesión"
              className="flex h-10 w-10 items-center justify-center rounded-lg text-[var(--ink-secondary)] hover:bg-[var(--surface-subtle)]"
            >
              <LogOut className="h-[18px] w-[18px]" />
            </button>
          </div>
        </header>

        {/* Offline status bar */}
        {!isOnline && (
          <div
            role="status"
            aria-live="polite"
            className="bg-[var(--stock-warn-bg)] border-b border-[var(--line-subtle)] text-[var(--stock-warn)] px-4 py-2 text-xs sm:text-sm font-medium flex items-center justify-center gap-2"
          >
            <WifiOff className="h-4 w-4 shrink-0" />
            <span>Sin conexión. Mostrando datos en caché.</span>
          </div>
        )}

        <main className="flex-1 w-full max-w-5xl mx-auto px-4 sm:px-8 py-6">
          {children}
        </main>
      </div>

      {/* Mobile bottom bar (max 5 primary field-sales tabs) */}
      <nav
        aria-label="Navegación móvil"
        className="fixed bottom-0 inset-x-0 z-30 flex md:hidden bg-[var(--surface-sheet)] border-t border-[var(--line-subtle)] pb-[env(safe-area-inset-bottom)]"
      >
        {mobileBottomItems.map(({ key, shortLabel, icon: Icon }) => {
          const active = activeTab === key;
          return (
            <button
              key={key}
              type="button"
              aria-current={active ? 'page' : undefined}
              onClick={() => onChangeTab(key)}
              className={`relative flex-1 flex flex-col items-center justify-center gap-1 min-h-14 py-2 text-[11px] font-medium ${
                active ? 'text-[var(--brand)] font-semibold' : 'text-[var(--ink-secondary)]'
              }`}
            >
              {active && (
                <span
                  aria-hidden="true"
                  className="absolute top-0 inset-x-3 h-0.5 bg-[var(--brand)]"
                />
              )}
              <Icon className="h-5 w-5" />
              <span>{shortLabel}</span>
            </button>
          );
        })}
      </nav>
    </div>
  );
}
