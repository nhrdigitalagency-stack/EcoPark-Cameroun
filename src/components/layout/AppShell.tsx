import React, { useMemo, useState } from 'react';
import {
  LayoutDashboard,
  Users,
  CalendarDays,
  QrCode,
  Wallet,
  BarChart3,
  UserCog,
  Settings,
  Bell,
  FileClock,
  RefreshCw,
  LogOut,
  Search,
  Menu,
  X,
  Wifi,
  WifiOff,
  UserPlus,
  ScanLine,
  LogOut as ExitIcon,
  Building2,
  MonitorSmartphone,
  Globe,
} from 'lucide-react';
import { OFFICIAL_LOGO_URL } from '../../data/seed';
import { canAccessSection, PERMISSIONS, ROLE_LABELS } from '../../lib/permissions';
import { useParkStore } from '../../store/ParkStoreContext';
import type { NavSection } from '../../types/ecopark';
import { PWAInstallButton } from '../ui/PWAInstallButton';

interface AppShellProps {
  activeSection: NavSection;
  currentPath: string;
  onNavigate: (
    section: NavSection,
    payload?: { openModal?: string; searchId?: string; subSegments?: string[] }
  ) => void;
  children: React.ReactNode;
}

const NAV_ITEMS: {
  id: NavSection;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  group: 'operations' | 'gestion';
}[] = [
  { id: 'dashboard', label: 'Tableau de bord', icon: LayoutDashboard, group: 'operations' },
  { id: 'visitors', label: 'Visiteurs & Entrées', icon: Users, group: 'operations' },
  { id: 'reservations', label: 'Réservations', icon: CalendarDays, group: 'operations' },
  { id: 'tickets', label: 'Billetterie & QR', icon: QrCode, group: 'operations' },
  { id: 'gate', label: 'Écran Porte / Sécurité', icon: MonitorSmartphone, group: 'operations' },
  { id: 'cashier', label: 'Caisse & Paiements', icon: Wallet, group: 'operations' },
  { id: 'extended', label: 'Espaces, Resto & Lodges', icon: Building2, group: 'operations' },
  { id: 'public_portal', label: 'Portail Réservation', icon: Globe, group: 'operations' },
  { id: 'reports', label: 'Rapports & Exports', icon: BarChart3, group: 'gestion' },
  { id: 'users', label: 'Utilisateurs & Rôles', icon: UserCog, group: 'gestion' },
  { id: 'settings', label: 'Paramètres & Tarifs', icon: Settings, group: 'gestion' },
  { id: 'audit', label: 'Journal d’audit', icon: FileClock, group: 'gestion' },
  { id: 'sync', label: 'Synchronisation & PWA', icon: RefreshCw, group: 'gestion' },
];

const SECTION_TITLES: Record<NavSection, string> = {
  dashboard: 'Tableau de bord',
  visitors: 'Visiteurs, entrées et sorties',
  reservations: 'Réservations',
  tickets: 'Billetterie et contrôle QR',
  gate: 'Écran porte & sécurité',
  cashier: 'Caisse, paiements et reçus',
  extended: 'Espaces, restauration et hébergements',
  public_portal: 'Portail public de réservation en ligne',
  reports: 'Rapports et exports',
  users: 'Utilisateurs et rôles',
  settings: 'Paramètres du parc, tarifs et cloud',
  notifications: 'Notifications et alertes',
  audit: 'Journal d’audit',
  sync: 'Synchronisation hors ligne & PWA',
  profile: 'Mon profil',
};

export function AppShell({ activeSection, currentPath, onNavigate, children }: AppShellProps) {
  const {
    state,
    currentUser,
    isOffline,
    setSimulatedOffline,
    outbox,
    currentPresentCount,
    unreadNotificationsCount,
    logout,
  } = useParkStore();

  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [globalQuery, setGlobalQuery] = useState('');
  const [searchFocused, setSearchFocused] = useState(false);

  const visibleNav = useMemo(
    () => NAV_ITEMS.filter((item) => canAccessSection(currentUser, item.id)),
    [currentUser]
  );

  const pendingOpsCount = useMemo(
    () => outbox.filter((o) => o.status === 'pending' || o.status === 'conflict').length,
    [outbox]
  );

  // Live global search across visits, reservations, tickets, payments (strictly role-scoped)
  const searchResults = useMemo(() => {
    const q = globalQuery.trim().toLowerCase();
    if (q.length < 2) return [];
    const results: { type: string; ref: string; label: string; section: NavSection }[] = [];

    if (canAccessSection(currentUser, 'visitors')) {
      for (const v of state.visits) {
        if (
          v.ref.toLowerCase().includes(q) ||
          v.customerName.toLowerCase().includes(q) ||
          v.customerPhone.toLowerCase().includes(q)
        ) {
          results.push({ type: 'Visite', ref: v.ref, label: v.customerName, section: 'visitors' });
        }
      }
    }
    if (canAccessSection(currentUser, 'reservations')) {
      for (const r of state.reservations) {
        if (
          r.ref.toLowerCase().includes(q) ||
          r.customerName.toLowerCase().includes(q) ||
          r.customerPhone.toLowerCase().includes(q)
        ) {
          results.push({
            type: 'Réservation',
            ref: r.ref,
            label: r.customerName,
            section: 'reservations',
          });
        }
      }
    }
    if (canAccessSection(currentUser, 'tickets')) {
      for (const t of state.tickets) {
        if (t.ref.toLowerCase().includes(q) || t.holderLabel.toLowerCase().includes(q)) {
          results.push({ type: 'Billet', ref: t.ref, label: t.holderLabel, section: 'tickets' });
        }
      }
    }
    if (canAccessSection(currentUser, 'cashier')) {
      for (const p of state.payments) {
        if (
          p.ref.toLowerCase().includes(q) ||
          p.receiptRef.toLowerCase().includes(q) ||
          p.linkedLabel.toLowerCase().includes(q)
        ) {
          results.push({ type: 'Paiement', ref: p.ref, label: p.linkedLabel, section: 'cashier' });
        }
      }
    }
    return results.slice(0, 8);
  }, [globalQuery, currentUser, state.visits, state.reservations, state.tickets, state.payments]);

  const capacityPercent = Math.min(
    100,
    Math.round((currentPresentCount / Math.max(1, state.settings.maxCapacity)) * 100)
  );

  const isControlePrimary =
    Boolean(currentUser?.roles.includes('controle')) &&
    !PERMISSIONS.canRegisterEntry(currentUser) &&
    !canAccessSection(currentUser, 'cashier');

  const renderSidebarContent = () => (
    <div className="flex flex-col h-full eco-glass-dark text-white border-r border-[#52E526]/18 relative overflow-hidden">
      {/* Subtle ambient botanical glow */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-24 -right-20 w-56 h-56 rounded-full bg-[#52E526]/14 blur-3xl"
      />
      {/* Brand Header */}
      <div className="relative px-5 pt-5 pb-4 border-b border-white/10">
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => {
              onNavigate('dashboard');
              setMobileMenuOpen(false);
            }}
            className="flex items-center gap-3 text-left cursor-pointer group"
          >
            <div className="bg-white rounded-[10px] px-2.5 py-1.5 shrink-0 ring-1 ring-[#52E526]/40 shadow-[0_0_16px_-4px_rgba(82,229,38,0.45)] group-hover:shadow-[0_0_22px_-2px_rgba(82,229,38,0.7)] transition-all duration-200">
              <img
                src={state.settings.logoUrl || OFFICIAL_LOGO_URL}
                alt={state.settings.parkName}
                referrerPolicy="no-referrer"
                className="h-8 w-auto object-contain"
              />
            </div>
            <div className="min-w-0">
              <div className="text-sm font-bold tracking-tight text-white truncate">
                {state.settings.parkName}
              </div>
              <div className="text-[11px] text-emerald-200/75 truncate">Exploitation & Accueil</div>
            </div>
          </button>
          <button
            type="button"
            onClick={() => setMobileMenuOpen(false)}
            aria-label="Fermer le menu"
            className="lg:hidden p-2 rounded-[10px] text-white/80 hover:bg-white/10 cursor-pointer transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Live Park Presence mini meter in sidebar */}
        <div className="mt-4 px-3 py-2.5 rounded-[10px] bg-white/[0.07] border border-[#52E526]/20 backdrop-blur-md">
          <div className="flex items-baseline justify-between text-xs">
            <span className="text-white/80 inline-flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-[#52E526] eco-live-dot shrink-0" aria-hidden="true" />
              Présents dans le parc
            </span>
            <span className="font-mono font-semibold text-white tabular-nums">
              {currentPresentCount} / {state.settings.maxCapacity}
            </span>
          </div>
          <div className="mt-2 h-1.5 w-full rounded-full bg-white/15 overflow-hidden">
            <div
              className={`h-full rounded-full transition-all duration-500 ${
                capacityPercent >= 95
                  ? 'bg-[#EF4444]'
                  : capacityPercent >= 80
                  ? 'bg-[#F59E0B]'
                  : 'eco-neon-bar'
              }`}
              style={{ width: `${capacityPercent}%` }}
            />
          </div>
        </div>
      </div>

      {/* Navigation */}
      <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-5" aria-label="Navigation principale">
        <div>
          <div className="px-3 mb-1.5 text-[11px] font-semibold text-white/55">Opérations</div>
          <ul className="space-y-1">
            {visibleNav
              .filter((n) => n.group === 'operations')
              .map((item) => {
                const Icon = item.icon;
                const active = activeSection === item.id;
                return (
                  <li key={item.id}>
                    <button
                      type="button"
                      onClick={() => {
                        onNavigate(item.id);
                        setMobileMenuOpen(false);
                      }}
                      className={`w-full min-h-[42px] flex items-center gap-3 px-3 py-2 rounded-[10px] text-sm font-medium cursor-pointer whitespace-nowrap ${
                        active
                          ? 'eco-nav-active text-white font-semibold'
                          : 'eco-nav-item text-white/85 hover:text-white'
                      }`}
                    >
                      <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                      <span className="truncate">{item.label}</span>
                    </button>
                  </li>
                );
              })}
          </ul>
        </div>

        <div>
          <div className="px-3 mb-1.5 text-[11px] font-semibold text-white/55">Gestion & Suivi</div>
          <ul className="space-y-1">
            {visibleNav
              .filter((n) => n.group === 'gestion')
              .map((item) => {
                const Icon = item.icon;
                const active = activeSection === item.id;
                return (
                  <li key={item.id}>
                    <button
                      type="button"
                      onClick={() => {
                        onNavigate(item.id);
                        setMobileMenuOpen(false);
                      }}
                      className={`w-full min-h-[42px] flex items-center justify-between gap-2 px-3 py-2 rounded-[10px] text-sm font-medium cursor-pointer whitespace-nowrap ${
                        active
                          ? 'eco-nav-active text-white font-semibold'
                          : 'eco-nav-item text-white/85 hover:text-white'
                      }`}
                    >
                      <span className="flex items-center gap-3 min-w-0">
                        <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                        <span className="truncate">{item.label}</span>
                      </span>
                      {item.id === 'sync' && pendingOpsCount > 0 && (
                        <span className="text-xs font-mono font-bold text-[#FDE047] tabular-nums">
                          {pendingOpsCount}
                        </span>
                      )}
                    </button>
                  </li>
                );
              })}
          </ul>
        </div>
      </nav>

      {/* Bottom Profile & Logout */}
      {currentUser && (
        <div className="p-3 border-t border-white/10 bg-[#0A3F25]/60">
          <button
            type="button"
            onClick={() => {
              onNavigate('profile');
              setMobileMenuOpen(false);
            }}
            className="w-full flex items-center gap-3 px-2.5 py-2 rounded-[10px] hover:bg-white/10 transition-colors text-left cursor-pointer"
          >
            <div className="w-9 h-9 rounded-full bg-[#4CAF1F] text-white font-bold text-xs flex items-center justify-center shrink-0">
              {currentUser.fullName
                .split(' ')
                .map((p) => p[0])
                .slice(0, 2)
                .join('')
                .toUpperCase()}
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-sm font-semibold text-white truncate">{currentUser.fullName}</div>
              <div className="text-[11px] text-white/70 truncate">
                {currentUser.roles.map((r) => ROLE_LABELS[r]).join(' · ')}
              </div>
            </div>
          </button>
          <button
            type="button"
            onClick={logout}
            className="mt-1.5 w-full min-h-[40px] flex items-center justify-center gap-2 px-3 py-2 rounded-[10px] text-xs font-semibold text-white/85 hover:bg-white/10 hover:text-white transition-colors cursor-pointer"
          >
            <LogOut className="w-4 h-4" aria-hidden="true" />
            <span>Déconnexion</span>
          </button>
        </div>
      )}
    </div>
  );

  return (
    <div className="min-h-screen flex bg-[#F5F7F3] text-[#14281D]">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:block w-64 shrink-0 sticky top-0 h-screen no-print">
        {renderSidebarContent()}
      </aside>

      {/* Mobile Sidebar Drawer */}
      {mobileMenuOpen && (
        <div
          className="fixed inset-0 z-50 lg:hidden flex bg-[#14281D]/55 no-print"
          onClick={(e) => {
            if (e.target === e.currentTarget) setMobileMenuOpen(false);
          }}
        >
          <div className="w-72 max-w-[85vw] h-full shadow-2xl">{renderSidebarContent()}</div>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Offline alert strip when offline */}
        {isOffline && (
          <div
            role="status"
            className="bg-[#D97706] text-white px-4 py-2 text-xs font-medium flex flex-wrap items-center justify-between gap-2 no-print"
          >
            <span>
              Mode hors ligne actif — Les entrées, sorties, validations de billets et paiements Espèces/Mobile Money sont mis en file d’attente ({pendingOpsCount}).
            </span>
            <button
              type="button"
              onClick={() => onNavigate('sync')}
              className="underline font-semibold cursor-pointer whitespace-nowrap"
            >
              Voir la file ({pendingOpsCount})
            </button>
          </div>
        )}

        {/* Top Bar */}
        <header className="sticky top-0 z-30 eco-glass border-x-0 border-t-0 px-4 lg:px-7 h-16 flex items-center justify-between gap-4 no-print">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Ouvrir le menu"
              className="lg:hidden min-h-[44px] min-w-[44px] -ml-2 flex items-center justify-center rounded-[10px] text-[#14281D] hover:bg-[#F5F7F3] cursor-pointer"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="min-w-0">
              <h1 className="text-base sm:text-lg font-bold text-[#14281D] truncate leading-tight">
                {SECTION_TITLES[activeSection]}
              </h1>
              <div
                title={currentPath}
                className="text-[11px] font-mono text-[#0E5A33]/80 truncate leading-tight"
              >
                {currentPath}
              </div>
            </div>
          </div>

          {/* Search & Utilities */}
          <div className="flex items-center gap-2.5 sm:gap-3 shrink-0">
            {/* Global instant search */}
            <div className="relative hidden md:block w-64 lg:w-72">
              <Search
                className="w-4 h-4 text-[#5F7367] absolute left-3 top-1/2 -translate-y-1/2"
                aria-hidden="true"
              />
              <input
                type="search"
                value={globalQuery}
                onFocus={() => setSearchFocused(true)}
                onBlur={() => setTimeout(() => setSearchFocused(false), 180)}
                onChange={(e) => setGlobalQuery(e.target.value)}
                placeholder="Rechercher VIS-, RES-, TKT-, nom…"
                aria-label="Recherche globale"
                className="w-full h-10 pl-9 pr-3 rounded-[10px] border border-[#E2E8DF] bg-[#F5F7F3] text-sm text-[#14281D] placeholder:text-[#5F7367] focus:bg-white focus:border-[#0E5A33]"
              />
              {searchFocused && searchResults.length > 0 && (
                <div className="absolute right-0 mt-1.5 w-80 bg-white rounded-[12px] border border-[#E2E8DF] shadow-lg py-1.5 z-50">
                  {searchResults.map((res, idx) => (
                    <button
                      key={`${res.ref}-${idx}`}
                      type="button"
                      onMouseDown={() => {
                        onNavigate(res.section, { searchId: res.ref });
                        setGlobalQuery('');
                      }}
                      className="w-full px-3.5 py-2 text-left hover:bg-[#F5F7F3] flex items-center justify-between gap-2 cursor-pointer"
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-mono font-semibold text-[#0E5A33]">{res.ref}</div>
                        <div className="text-xs text-[#14281D] truncate">{res.label}</div>
                      </div>
                      <span className="text-[11px] text-[#5F7367] shrink-0">{res.type}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* PWA Install Button */}
            <PWAInstallButton compact />

            {/* Online/Offline mode control */}
            <button
              type="button"
              onClick={() => setSimulatedOffline(!isOffline)}
              title={
                isOffline
                  ? 'Cliquez pour rétablir la connexion et synchroniser'
                  : 'Cliquez pour tester le mode hors ligne'
              }
              className={`min-h-[40px] px-3 rounded-[10px] border text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                isOffline
                  ? 'border-[#D97706] bg-amber-50 text-[#B45309]'
                  : 'border-[#E2E8DF] bg-white text-[#14281D] hover:bg-[#F5F7F3]'
              }`}
            >
              {isOffline ? (
                <>
                  <WifiOff className="w-3.5 h-3.5" aria-hidden="true" />
                  <span className="hidden sm:inline">Hors ligne</span>
                </>
              ) : (
                <>
                  <Wifi className="w-3.5 h-3.5 text-[#16A34A]" aria-hidden="true" />
                  <span className="hidden sm:inline">En ligne</span>
                </>
              )}
            </button>

            {/* Notifications */}
            <button
              type="button"
              onClick={() => onNavigate('notifications')}
              aria-label={`Notifications (${unreadNotificationsCount} non lues)`}
              className={`relative min-h-[40px] min-w-[40px] flex items-center justify-center rounded-[10px] border transition-colors cursor-pointer ${
                activeSection === 'notifications'
                  ? 'border-[#0E5A33] bg-[#E8F5E0] text-[#0E5A33]'
                  : 'border-[#E2E8DF] bg-white text-[#14281D] hover:bg-[#F5F7F3]'
              }`}
            >
              <Bell className="w-4 h-4" />
              {unreadNotificationsCount > 0 && (
                <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-[#DC2626] text-white text-[10px] font-bold flex items-center justify-center tabular-nums">
                  {unreadNotificationsCount}
                </span>
              )}
            </button>

            {/* Primary quick action */}
            {PERMISSIONS.canRegisterEntry(currentUser) && (
              <button
                type="button"
                onClick={() => onNavigate('visitors', { openModal: 'new-entry' })}
                className="hidden sm:inline-flex items-center gap-2 min-h-[40px] px-4 rounded-[10px] eco-neon-btn text-white text-xs font-semibold cursor-pointer whitespace-nowrap shrink-0"
              >
                <UserPlus className="w-4 h-4" aria-hidden="true" />
                <span>Nouvelle entrée</span>
              </button>
            )}
          </div>
        </header>

        {/* Page Viewport */}
        <main className="flex-1 p-4 sm:p-6 lg:p-7 pb-24 lg:pb-8 max-w-[1440px] w-full mx-auto">
          <div key={activeSection} className="eco-page-enter">
            {children}
          </div>
        </main>

        {/* Mobile Bottom Quick Actions Bar (compact <= 64px, touch targets >= 44px) */}
        <nav
          aria-label="Actions rapides mobiles"
          className="lg:hidden fixed bottom-0 inset-x-0 z-40 eco-glass border-x-0 border-b-0 px-2 py-1.5 grid grid-cols-4 gap-1 no-print"
        >
          {isControlePrimary ? (
            <>
              <button
                type="button"
                onClick={() => onNavigate('tickets', { openModal: 'scanner' })}
                className="min-h-[48px] flex flex-col items-center justify-center gap-0.5 rounded-[10px] text-[11px] font-semibold text-[#0E5A33] bg-[#E8F5E0] cursor-pointer"
              >
                <ScanLine className="w-4 h-4" />
                <span>Scanner</span>
              </button>
              <button
                type="button"
                onClick={() => onNavigate('gate')}
                className="min-h-[48px] flex flex-col items-center justify-center gap-0.5 rounded-[10px] text-[11px] font-medium text-[#14281D] hover:bg-[#F5F7F3] cursor-pointer"
              >
                <MonitorSmartphone className="w-4 h-4" />
                <span>Porte</span>
              </button>
              <button
                type="button"
                onClick={() => onNavigate('visitors', { openModal: 'active-only' })}
                className="min-h-[48px] flex flex-col items-center justify-center gap-0.5 rounded-[10px] text-[11px] font-medium text-[#14281D] hover:bg-[#F5F7F3] cursor-pointer"
              >
                <ExitIcon className="w-4 h-4" />
                <span>Sorties</span>
              </button>
              <button
                type="button"
                onClick={() => onNavigate('dashboard')}
                className="min-h-[48px] flex flex-col items-center justify-center gap-0.5 rounded-[10px] text-[11px] font-medium text-[#14281D] hover:bg-[#F5F7F3] cursor-pointer"
              >
                <LayoutDashboard className="w-4 h-4" />
                <span>Présents</span>
              </button>
            </>
          ) : !PERMISSIONS.canRegisterEntry(currentUser) && canAccessSection(currentUser, 'cashier') ? (
            <>
              <button
                type="button"
                onClick={() => onNavigate('cashier')}
                className="min-h-[48px] flex flex-col items-center justify-center gap-0.5 rounded-[10px] text-[11px] font-semibold text-[#0E5A33] bg-[#E8F5E0] cursor-pointer"
              >
                <Wallet className="w-4 h-4" />
                <span>Caisse</span>
              </button>
              <button
                type="button"
                onClick={() => onNavigate('reservations')}
                className="min-h-[48px] flex flex-col items-center justify-center gap-0.5 rounded-[10px] text-[11px] font-medium text-[#14281D] hover:bg-[#F5F7F3] cursor-pointer"
              >
                <CalendarDays className="w-4 h-4" />
                <span>Réserv.</span>
              </button>
              <button
                type="button"
                onClick={() => onNavigate('reports')}
                className="min-h-[48px] flex flex-col items-center justify-center gap-0.5 rounded-[10px] text-[11px] font-medium text-[#14281D] hover:bg-[#F5F7F3] cursor-pointer"
              >
                <BarChart3 className="w-4 h-4" />
                <span>Rapports</span>
              </button>
              <button
                type="button"
                onClick={() => onNavigate('dashboard')}
                className="min-h-[48px] flex flex-col items-center justify-center gap-0.5 rounded-[10px] text-[11px] font-medium text-[#14281D] hover:bg-[#F5F7F3] cursor-pointer"
              >
                <LayoutDashboard className="w-4 h-4" />
                <span>Accueil</span>
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={() => onNavigate('visitors', { openModal: 'new-entry' })}
                className="min-h-[48px] flex flex-col items-center justify-center gap-0.5 rounded-[10px] text-[11px] font-semibold text-[#0E5A33] bg-[#E8F5E0] cursor-pointer"
              >
                <UserPlus className="w-4 h-4" />
                <span>Entrée</span>
              </button>
              <button
                type="button"
                onClick={() => onNavigate('visitors', { openModal: 'active-only' })}
                className="min-h-[48px] flex flex-col items-center justify-center gap-0.5 rounded-[10px] text-[11px] font-medium text-[#14281D] hover:bg-[#F5F7F3] cursor-pointer"
              >
                <Users className="w-4 h-4" />
                <span>Sorties</span>
              </button>
              <button
                type="button"
                onClick={() => onNavigate('tickets', { openModal: 'scanner' })}
                className="min-h-[48px] flex flex-col items-center justify-center gap-0.5 rounded-[10px] text-[11px] font-medium text-[#14281D] hover:bg-[#F5F7F3] cursor-pointer"
              >
                <QrCode className="w-4 h-4" />
                <span>Scanner</span>
              </button>
              <button
                type="button"
                onClick={() =>
                  onNavigate(canAccessSection(currentUser, 'cashier') ? 'cashier' : 'reservations')
                }
                className="min-h-[48px] flex flex-col items-center justify-center gap-0.5 rounded-[10px] text-[11px] font-medium text-[#14281D] hover:bg-[#F5F7F3] cursor-pointer"
              >
                <Wallet className="w-4 h-4" />
                <span>{canAccessSection(currentUser, 'cashier') ? 'Caisse' : 'Réserv.'}</span>
              </button>
            </>
          )}
        </nav>
      </div>
    </div>
  );
}
