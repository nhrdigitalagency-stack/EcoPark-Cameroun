import React, { useEffect, useState } from 'react';
import { Toaster, toast } from 'sonner';
import { AppShell } from './components/layout/AppShell';
import { AuditView } from './features/audit/AuditView';
import { LoginView } from './features/auth/LoginView';
import { CashierView } from './features/cashier/CashierView';
import { DashboardView } from './features/dashboard/DashboardView';
import { ExtendedModulesView } from './features/extended/ExtendedModulesView';
import { GateKioskView } from './features/gate/GateKioskView';
import { NotificationsView } from './features/notifications/NotificationsView';
import { PublicBookingView } from './features/public/PublicBookingView';
import { ReportsView } from './features/reports/ReportsView';
import { ReservationsView } from './features/reservations/ReservationsView';
import { SettingsView } from './features/settings/SettingsView';
import { SyncView } from './features/sync/SyncView';
import { TicketsView } from './features/tickets/TicketsView';
import { ProfileView, UsersView } from './features/users/UsersView';
import { VisitorsView } from './features/visitors/VisitorsView';
import { LaunchSplash } from './components/ui/LaunchSplash';
import { canAccessSection } from './lib/permissions';
import { ParkStoreProvider, useParkStore } from './store/ParkStoreContext';
import type { NavSection } from './types/ecopark';

function isInitialPublicPortalUrl(): boolean {
  if (typeof window === 'undefined') return false;
  const params = new URLSearchParams(window.location.search);
  return params.get('mode') === 'public' || window.location.hash === '#/reserver';
}

function AuthenticatedApp() {
  const { state, currentUser, logout } = useParkStore();
  const [activeSection, setActiveSection] = useState<NavSection>('dashboard');
  const [pendingModal, setPendingModal] = useState<string | undefined>(undefined);
  const [pendingSearch, setPendingSearch] = useState<string | undefined>(undefined);
  const [showPublicPortal, setShowPublicPortal] = useState<boolean>(isInitialPublicPortalUrl);

  // Automatic inactivity logout per settings.sessionTimeoutMinutes
  useEffect(() => {
    if (!currentUser) return;
    const timeoutMs = Math.max(5, state.settings.sessionTimeoutMinutes) * 60 * 1000;
    let timer = setTimeout(() => {
      toast.warning('Session expirée pour cause d’inactivité.');
      logout();
    }, timeoutMs);

    const resetTimer = () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        toast.warning('Session expirée pour cause d’inactivité.');
        logout();
      }, timeoutMs);
    };

    const events = ['mousedown', 'keydown', 'touchstart', 'scroll'];
    events.forEach((ev) => window.addEventListener(ev, resetTimer, { passive: true }));

    return () => {
      clearTimeout(timer);
      events.forEach((ev) => window.removeEventListener(ev, resetTimer));
    };
  }, [currentUser, state.settings.sessionTimeoutMinutes, logout]);

  // Guard active section if roles change
  useEffect(() => {
    if (currentUser && !canAccessSection(currentUser, activeSection)) {
      setActiveSection('dashboard');
    }
  }, [currentUser, activeSection]);

  if (!currentUser) {
    if (showPublicPortal) {
      return (
        <PublicBookingView
          standalone
          onBackToLogin={() => setShowPublicPortal(false)}
        />
      );
    }
    return <LoginView onOpenPublicPortal={() => setShowPublicPortal(true)} />;
  }

  const handleNavigate = (
    section: NavSection,
    payload?: { openModal?: string; searchId?: string }
  ) => {
    if (!canAccessSection(currentUser, section)) {
      toast.error('Accès refusé : votre rôle ne permet pas d’ouvrir ce module.');
      return;
    }
    setActiveSection(section);
    setPendingModal(payload?.openModal);
    setPendingSearch(payload?.searchId);
  };

  const clearInitial = () => {
    setPendingModal(undefined);
    setPendingSearch(undefined);
  };

  // Full-bleed Gate / Security display without sidebar clutter
  if (activeSection === 'gate') {
    return <GateKioskView onExitKiosk={() => setActiveSection('dashboard')} />;
  }

  const renderSection = () => {
    switch (activeSection) {
      case 'dashboard':
        return <DashboardView onNavigate={handleNavigate} />;
      case 'visitors':
        return (
          <VisitorsView
            initialOpenModal={pendingModal}
            initialSearch={pendingSearch}
            onClearInitial={clearInitial}
            onNavigate={handleNavigate}
          />
        );
      case 'reservations':
        return (
          <ReservationsView
            initialSearch={pendingSearch}
            onClearInitial={clearInitial}
            onNavigate={handleNavigate}
          />
        );
      case 'tickets':
        return (
          <TicketsView
            initialOpenModal={pendingModal}
            initialSearch={pendingSearch}
            onClearInitial={clearInitial}
          />
        );
      case 'cashier':
        return (
          <CashierView
            initialOpenModal={pendingModal}
            initialSearch={pendingSearch}
            onClearInitial={clearInitial}
          />
        );
      case 'extended':
        return <ExtendedModulesView />;
      case 'public_portal':
        return <PublicBookingView />;
      case 'reports':
        return <ReportsView />;
      case 'users':
        return <UsersView />;
      case 'settings':
        return <SettingsView />;
      case 'notifications':
        return <NotificationsView onNavigate={handleNavigate} />;
      case 'audit':
        return <AuditView />;
      case 'sync':
        return <SyncView />;
      case 'profile':
        return <ProfileView />;
      default:
        return <DashboardView onNavigate={handleNavigate} />;
    }
  };

  return (
    <AppShell activeSection={activeSection} onNavigate={handleNavigate}>
      {renderSection()}
    </AppShell>
  );
}

export default function App() {
  const [showSplash, setShowSplash] = useState(true);

  return (
    <ParkStoreProvider>
      <Toaster position="top-right" richColors closeButton />
      {showSplash && <LaunchSplash durationMs={5000} onComplete={() => setShowSplash(false)} />}
      <AuthenticatedApp />
    </ParkStoreProvider>
  );
}
