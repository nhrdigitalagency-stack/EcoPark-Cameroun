import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Toaster, toast } from 'sonner';
import { AppShell } from './components/layout/AppShell';
import { LaunchSplash } from './components/ui/LaunchSplash';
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
import { canAccessSection } from './lib/permissions';
import {
  buildStaffPath,
  parsePathname,
  SECTION_LABELS_SHORT,
  syncBrowserUrl,
  syncDocumentTitle,
} from './lib/router';
import { ParkStoreProvider, useParkStore } from './store/ParkStoreContext';
import type { NavSection } from './types/ecopark';

function readInitialBrowserRoute() {
  if (typeof window === 'undefined') {
    return { kind: 'auth' as const, subSegments: [] as string[], rawPath: '/' };
  }
  return parsePathname(window.location.pathname, window.location.search, window.location.hash);
}

function AuthenticatedApp() {
  const { state, currentUser, isRestoringSession, needsAdminBootstrap, logout } = useParkStore();
  const initialRouteRef = useRef(readInitialBrowserRoute());

  const [activeSection, setActiveSection] = useState<NavSection>(
    () => initialRouteRef.current.section ?? 'dashboard'
  );
  const [subSegments, setSubSegments] = useState<string[]>(
    () => (initialRouteRef.current.kind === 'staff' ? initialRouteRef.current.subSegments : [])
  );
  const [publicSubSegments, setPublicSubSegments] = useState<string[]>(
    () => (initialRouteRef.current.kind === 'public' ? initialRouteRef.current.subSegments : [])
  );
  const [authSubSegment, setAuthSubSegment] = useState<string>(
    () => (initialRouteRef.current.kind === 'auth' ? initialRouteRef.current.subSegments[0] ?? '' : '')
  );
  const [pendingModal, setPendingModal] = useState<string | undefined>(undefined);
  const [pendingSearch, setPendingSearch] = useState<string | undefined>(undefined);
  const [showPublicPortal, setShowPublicPortal] = useState<boolean>(
    () => initialRouteRef.current.kind === 'public'
  );

  // Sync browser URL & document title whenever route state changes
  const currentUrlPath = useMemo(() => {
    if (!currentUser) {
      if (showPublicPortal) {
        return publicSubSegments.length > 0
          ? `/portail-public/${publicSubSegments.join('/')}`
          : '/portail-public';
      }
      if (needsAdminBootstrap) {
        return '/connexion/activation-superadmin';
      }
      return authSubSegment ? `/connexion/${authSubSegment}` : '/connexion';
    }
    return buildStaffPath(currentUser, activeSection, subSegments);
  }, [
    currentUser,
    showPublicPortal,
    publicSubSegments,
    needsAdminBootstrap,
    authSubSegment,
    activeSection,
    subSegments,
  ]);

  useEffect(() => {
    if (isRestoringSession && !currentUser) {
      return;
    }
    syncBrowserUrl(currentUrlPath, false);
    if (!currentUser) {
      if (showPublicPortal) {
        syncDocumentTitle(['Portail réservation en ligne', ...publicSubSegments]);
      } else if (needsAdminBootstrap) {
        syncDocumentTitle(['Activation Super Administrateur']);
      } else {
        syncDocumentTitle(['Connexion espace équipe']);
      }
    } else {
      syncDocumentTitle([SECTION_LABELS_SHORT[activeSection], ...subSegments]);
    }
  }, [
    currentUrlPath,
    currentUser,
    isRestoringSession,
    showPublicPortal,
    publicSubSegments,
    needsAdminBootstrap,
    activeSection,
    subSegments,
  ]);

  // Listen to browser Back / Forward navigation (popstate)
  useEffect(() => {
    const onPopState = () => {
      const parsed = parsePathname(window.location.pathname, window.location.search, window.location.hash);
      if (!currentUser) {
        if (parsed.kind === 'public') {
          setShowPublicPortal(true);
          setPublicSubSegments(parsed.subSegments);
        } else {
          setShowPublicPortal(false);
          setAuthSubSegment(parsed.subSegments[0] ?? '');
        }
        return;
      }

      if (parsed.kind === 'staff' && parsed.section) {
        if (canAccessSection(currentUser, parsed.section)) {
          setActiveSection(parsed.section);
          setSubSegments(parsed.subSegments);
        } else {
          setActiveSection('dashboard');
          setSubSegments([]);
        }
      } else if (parsed.kind === 'public') {
        if (canAccessSection(currentUser, 'public_portal')) {
          setActiveSection('public_portal');
          setSubSegments(parsed.subSegments);
        }
      }
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [currentUser]);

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
      setSubSegments([]);
    }
  }, [currentUser, activeSection]);

  const handleSubPathChange = useCallback((nextSegments: string[]) => {
    const clean = nextSegments.map((s) => s.trim()).filter(Boolean);
    setSubSegments((prev) => (prev.join('/') === clean.join('/') ? prev : clean));
  }, []);

  const handlePublicSubPathChange = useCallback((nextSegments: string[]) => {
    const clean = nextSegments.map((s) => s.trim()).filter(Boolean);
    setPublicSubSegments((prev) => (prev.join('/') === clean.join('/') ? prev : clean));
  }, []);

  const handleNavigate = useCallback(
    (
      section: NavSection,
      payload?: { openModal?: string; searchId?: string; subSegments?: string[] }
    ) => {
      if (!currentUser) return;
      if (!canAccessSection(currentUser, section)) {
        toast.error('Accès refusé : votre rôle ne permet pas d’ouvrir ce module.');
        return;
      }
      setActiveSection(section);
      setSubSegments(payload?.subSegments ?? []);
      setPendingModal(payload?.openModal);
      setPendingSearch(payload?.searchId);
    },
    [currentUser]
  );

  const clearInitial = useCallback(() => {
    setPendingModal(undefined);
    setPendingSearch(undefined);
  }, []);

  if (!currentUser) {
    if (isRestoringSession && !showPublicPortal) {
      return (
        <div className="min-h-screen flex items-center justify-center bg-[#F6F9F5] text-sm text-[#5F7367]">
          Restauration de la session…
        </div>
      );
    }
    if (showPublicPortal) {
      return (
        <PublicBookingView
          standalone
          onBackToLogin={() => {
            setShowPublicPortal(false);
            setPublicSubSegments([]);
          }}
          onSubPathChange={handlePublicSubPathChange}
        />
      );
    }
    return (
      <LoginView
        initialAuthSubPath={authSubSegment}
        onAuthSubPathChange={setAuthSubSegment}
        onOpenPublicPortal={() => {
          setShowPublicPortal(true);
          setPublicSubSegments([]);
        }}
      />
    );
  }

  // Full-bleed Gate / Security display without sidebar clutter
  if (activeSection === 'gate') {
    return (
      <GateKioskView
        currentPath={currentUrlPath}
        onExitKiosk={() => handleNavigate('dashboard')}
      />
    );
  }

  const renderSection = () => {
    switch (activeSection) {
      case 'dashboard':
        return (
          <DashboardView
            onNavigate={handleNavigate}
            routeSegments={subSegments}
            onSubPathChange={handleSubPathChange}
          />
        );
      case 'visitors':
        return (
          <VisitorsView
            initialOpenModal={pendingModal}
            initialSearch={pendingSearch}
            onClearInitial={clearInitial}
            onNavigate={handleNavigate}
            routeSegments={subSegments}
            onSubPathChange={handleSubPathChange}
          />
        );
      case 'reservations':
        return (
          <ReservationsView
            initialSearch={pendingSearch}
            onClearInitial={clearInitial}
            onNavigate={handleNavigate}
            routeSegments={subSegments}
            onSubPathChange={handleSubPathChange}
          />
        );
      case 'tickets':
        return (
          <TicketsView
            initialOpenModal={pendingModal}
            initialSearch={pendingSearch}
            onClearInitial={clearInitial}
            routeSegments={subSegments}
            onSubPathChange={handleSubPathChange}
          />
        );
      case 'cashier':
        return (
          <CashierView
            initialOpenModal={pendingModal}
            initialSearch={pendingSearch}
            onClearInitial={clearInitial}
            routeSegments={subSegments}
            onSubPathChange={handleSubPathChange}
          />
        );
      case 'extended':
        return (
          <ExtendedModulesView
            routeSegments={subSegments}
            onSubPathChange={handleSubPathChange}
          />
        );
      case 'public_portal':
        return <PublicBookingView onSubPathChange={handleSubPathChange} />;
      case 'reports':
        return (
          <ReportsView
            routeSegments={subSegments}
            onSubPathChange={handleSubPathChange}
          />
        );
      case 'users':
        return (
          <UsersView
            routeSegments={subSegments}
            onSubPathChange={handleSubPathChange}
          />
        );
      case 'settings':
        return (
          <SettingsView
            routeSegments={subSegments}
            onSubPathChange={handleSubPathChange}
          />
        );
      case 'notifications':
        return (
          <NotificationsView
            onNavigate={handleNavigate}
            routeSegments={subSegments}
            onSubPathChange={handleSubPathChange}
          />
        );
      case 'audit':
        return (
          <AuditView
            routeSegments={subSegments}
            onSubPathChange={handleSubPathChange}
          />
        );
      case 'sync':
        return <SyncView />;
      case 'profile':
        return <ProfileView />;
      default:
        return (
          <DashboardView
            onNavigate={handleNavigate}
            routeSegments={subSegments}
            onSubPathChange={handleSubPathChange}
          />
        );
    }
  };

  return (
    <AppShell
      activeSection={activeSection}
      currentPath={currentUrlPath}
      onNavigate={handleNavigate}
    >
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
