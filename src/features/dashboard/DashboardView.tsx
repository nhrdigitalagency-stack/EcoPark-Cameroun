import React, { useMemo, useState } from 'react';
import {
  AreaChart,
  Area,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  Legend,
  ReferenceLine,
} from 'recharts';
import {
  ArrowDownLeft,
  ArrowUpRight,
  CalendarDays,
  Wallet,
  AlertTriangle,
  ScanLine,
  UserPlus,
  ChevronRight,
  TrendingUp,
  Activity,
  MonitorSmartphone,
  BarChart3,
} from 'lucide-react';
import { formatCurrency, formatDateTime, getTodayYmd, getYmdFromIso } from '../../lib/format';
import { PAYMENT_METHOD_LABELS } from '../../lib/exports';
import { canAccessSection, PERMISSIONS } from '../../lib/permissions';
import { useParkStore } from '../../store/ParkStoreContext';
import type { NavSection } from '../../types/ecopark';
import { VisitStatusLabel } from '../../components/ui/StatusIndicator';

interface DashboardViewProps {
  onNavigate: (
    section: NavSection,
    payload?: { openModal?: string; searchId?: string; subSegments?: string[] }
  ) => void;
  routeSegments?: string[];
  onSubPathChange?: (segments: string[]) => void;
}

function getHourInTz(iso: string, tz: string): number {
  try {
    const parts = new Intl.DateTimeFormat('en-GB', {
      timeZone: tz,
      hour: '2-digit',
      hour12: false,
    }).formatToParts(new Date(iso));
    const h = parseInt(parts.find((p) => p.type === 'hour')?.value ?? '12', 10);
    return Number.isNaN(h) ? 12 : h;
  } catch {
    return new Date(iso).getHours();
  }
}

export function DashboardView({
  onNavigate,
  routeSegments,
  onSubPathChange,
}: DashboardViewProps) {
  const {
    state,
    currentUser,
    currentPresentCount,
    getVisitPresentCount,
    userNotifications,
    outbox,
  } = useParkStore();
  const seg0 = routeSegments?.[0];
  const [periodDays, setPeriodDays] = useState<7 | 30>(() =>
    seg0 === '30-jours' ? 30 : 7
  );

  React.useEffect(() => {
    if (seg0 === '30-jours' && periodDays !== 30) setPeriodDays(30);
    else if (!seg0 && periodDays !== 7) setPeriodDays(7);
  }, [seg0]);

  const handleSelectPeriod = (days: 7 | 30) => {
    setPeriodDays(days);
    onSubPathChange?.(days === 30 ? ['30-jours'] : []);
  };

  const tz = state.settings.timezone;
  const currency = state.settings.currency;
  const today = getTodayYmd(tz);

  // Today's KPIs
  const todayStats = useMemo(() => {
    let entriesToday = 0;
    let exitsToday = 0;

    for (const m of state.movements) {
      if (getYmdFromIso(m.occurredAt, tz) !== today) continue;
      if (m.type === 'entree') entriesToday += m.persons;
      if (m.type === 'sortie') exitsToday += m.persons;
    }

    const resToday = state.reservations.filter((r) => r.reservationDate === today).length;
    const resPending = state.reservations.filter((r) => r.status === 'en_attente').length;
    const resUpcoming = state.reservations.filter(
      (r) => r.reservationDate > today && !['annulee', 'non_honoree'].includes(r.status)
    ).length;

    let revenueTodayNet = 0;
    let revenueWeekNet = 0;
    const weekAgoYmd = getYmdFromIso(new Date(Date.now() - 6 * 86400 * 1000).toISOString(), tz);
    const byMethod: Record<string, number> = {
      especes: 0,
      mobile_money: 0,
      carte: 0,
      virement: 0,
    };

    for (const p of state.payments) {
      if (p.status !== 'valide') continue;
      const ymd = getYmdFromIso(p.paidAt, tz);
      const delta = p.kind === 'encaissement' ? p.amount : -p.amount;
      if (ymd === today) revenueTodayNet += delta;
      if (ymd >= weekAgoYmd && ymd <= today) {
        revenueWeekNet += delta;
        if (p.method in byMethod) byMethod[p.method] += delta;
      }
    }

    const totalExpectedToday = state.visits
      .filter((v) => getYmdFromIso(v.enteredAt, tz) === today)
      .reduce((acc, v) => acc + v.expectedAmount, 0);

    const pendingRefunds = state.payments.filter((p) => p.status === 'en_attente_autorisation').length;

    return {
      entriesToday,
      exitsToday,
      resToday,
      resPending,
      resUpcoming,
      revenueTodayNet,
      revenueWeekNet,
      totalExpectedToday,
      byMethod,
      pendingRefunds,
    };
  }, [state.movements, state.reservations, state.payments, state.visits, tz, today]);

  // Real-time Hourly Visitor Affluence (Today: 08h -> 18h or current hour)
  const realtimeHourlyAffluence = useMemo(() => {
    const nowHour = Math.min(20, Math.max(18, getHourInTz(new Date().toISOString(), tz)));
    const startHour = 7;
    const buckets: {
      hour: number;
      heure: string;
      entrees: number;
      sorties: number;
      presents: number;
    }[] = [];

    for (let h = startHour; h <= nowHour; h++) {
      buckets.push({
        hour: h,
        heure: `${String(h).padStart(2, '0')}h`,
        entrees: 0,
        sorties: 0,
        presents: 0,
      });
    }

    const todayMovements = state.movements
      .filter((m) => getYmdFromIso(m.occurredAt, tz) === today)
      .sort((a, b) => new Date(a.occurredAt).getTime() - new Date(b.occurredAt).getTime());

    // Baseline before today (if any carry-over visits)
    let runningPresent = state.movements
      .filter((m) => getYmdFromIso(m.occurredAt, tz) < today)
      .reduce((sum, m) => sum + m.deltaPresent, 0);

    for (const bucket of buckets) {
      for (const m of todayMovements) {
        const mh = getHourInTz(m.occurredAt, tz);
        const targetHour = Math.max(startHour, Math.min(nowHour, mh));
        if (targetHour === bucket.hour) {
          if (m.type === 'entree') bucket.entrees += m.persons;
          if (m.type === 'sortie') bucket.sorties += m.persons;
          runningPresent += m.deltaPresent;
        }
      }
      bucket.presents = Math.max(0, runningPresent);
    }

    return buckets;
  }, [state.movements, tz, today]);

  // Weekly Revenue Trends (7 days: Net Collected vs Expected in FCFA)
  const weeklyRevenueData = useMemo(() => {
    const days: {
      date: string;
      jour: string;
      encaisse: number;
      prevu: number;
    }[] = [];

    for (let i = 6; i >= 0; i--) {
      const d = new Date(Date.now() - i * 86400 * 1000);
      const ymd = getYmdFromIso(d.toISOString(), tz);
      const weekday = d
        .toLocaleDateString('fr-FR', { weekday: 'short', timeZone: tz })
        .replace('.', '');
      const dayLabel = `${weekday.charAt(0).toUpperCase()}${weekday.slice(1)} ${ymd.slice(8, 10)}`;
      days.push({ date: ymd, jour: dayLabel, encaisse: 0, prevu: 0 });
    }

    const map = new Map(days.map((d) => [d.date, d]));

    for (const p of state.payments) {
      if (p.status !== 'valide') continue;
      const bucket = map.get(getYmdFromIso(p.paidAt, tz));
      if (!bucket) continue;
      bucket.encaisse += p.kind === 'encaissement' ? p.amount : -p.amount;
    }

    for (const v of state.visits) {
      const bucket = map.get(getYmdFromIso(v.enteredAt, tz));
      if (!bucket) continue;
      bucket.prevu += v.expectedAmount;
    }

    return days.map((d) => ({ ...d, encaisse: Math.max(0, d.encaisse) }));
  }, [state.payments, state.visits, tz]);

  // 7 or 30 day attendance bar chart
  const attendanceChartData = useMemo(() => {
    const days: { date: string; label: string; entrees: number; sorties: number }[] = [];
    for (let i = periodDays - 1; i >= 0; i--) {
      const d = new Date(Date.now() - i * 86400 * 1000);
      const ymd = getYmdFromIso(d.toISOString(), tz);
      const label = `${ymd.slice(8, 10)}/${ymd.slice(5, 7)}`;
      days.push({ date: ymd, label, entrees: 0, sorties: 0 });
    }
    const map = new Map(days.map((d) => [d.date, d]));
    for (const m of state.movements) {
      const ymd = getYmdFromIso(m.occurredAt, tz);
      const bucket = map.get(ymd);
      if (!bucket) continue;
      if (m.type === 'entree') bucket.entrees += m.persons;
      if (m.type === 'sortie') bucket.sorties += m.persons;
    }
    return days;
  }, [state.movements, periodDays, tz]);

  const capacityRatio = Math.round(
    (currentPresentCount / Math.max(1, state.settings.maxCapacity)) * 100
  );
  const unreadAlerts = userNotifications.filter((n) => !n.isRead).slice(0, 5);
  const pendingOutbox = outbox.filter((o) => o.status === 'pending' || o.status === 'conflict').length;
  const totalByMethod = Object.values(todayStats.byMethod).reduce((a, b) => a + Math.max(0, b), 0);

  return (
    <div className="space-y-6">
      {/* Dominant Focal Anchor: Live Park Presence & Capacity Gauge */}
      <section className="eco-neon-card rounded-[14px] p-6 relative overflow-hidden">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-20 -right-16 w-64 h-64 rounded-full bg-[#52E526]/10 blur-3xl"
        />
        <div className="relative flex flex-col lg:flex-row lg:items-center justify-between gap-6">
          <div className="space-y-2 flex-1">
            <div className="flex items-center gap-2 text-xs font-medium text-[#5F7367]">
              <span className="w-2 h-2 rounded-full bg-[#52E526] eco-live-dot shrink-0" aria-hidden="true" />
              <span>Fréquentation instantanée (en personnes)</span>
              <span aria-hidden="true">·</span>
              <span>{state.settings.parkName}</span>
            </div>
            <div className="flex items-baseline gap-3">
              <span className="text-4xl sm:text-5xl font-extrabold text-[#0E5A33] font-mono tabular-nums tracking-tight">
                {currentPresentCount}
              </span>
              <span className="text-base font-medium text-[#5F7367] tabular-nums">
                / {state.settings.maxCapacity} personnes max ({capacityRatio}%)
              </span>
            </div>
            <div className="w-full max-w-xl h-2.5 rounded-full bg-[#EAF1E7] border border-[#D7E4D2] overflow-hidden mt-2">
              <div
                className={`h-full rounded-full transition-all duration-500 ${
                  capacityRatio >= 95
                    ? 'bg-[#DC2626]'
                    : capacityRatio >= 80
                    ? 'bg-[#D97706]'
                    : 'eco-neon-bar'
                }`}
                style={{ width: `${Math.min(100, capacityRatio)}%` }}
              />
            </div>
            <p className="text-xs text-[#5F7367]">
              Règle R2 : présents = somme des entrées moins les sorties et corrections autorisées.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            {PERMISSIONS.canRegisterEntry(currentUser) && (
              <button
                type="button"
                onClick={() => onNavigate('visitors', { openModal: 'new-entry' })}
                className="min-h-[44px] px-4 py-2.5 rounded-[10px] eco-neon-btn text-white text-sm font-semibold inline-flex items-center gap-2 cursor-pointer whitespace-nowrap"
              >
                <UserPlus className="w-4 h-4" />
                <span>Nouvelle entrée</span>
              </button>
            )}
            {PERMISSIONS.canValidateTicket(currentUser) && (
              <button
                type="button"
                onClick={() => onNavigate('tickets', { openModal: 'scanner' })}
                className="min-h-[44px] px-4 py-2.5 rounded-[10px] border border-[#0E5A33]/70 bg-white/80 text-[#0E5A33] hover:bg-[#E8F5E0] text-sm font-semibold inline-flex items-center gap-2 cursor-pointer whitespace-nowrap eco-neon-outline"
              >
                <ScanLine className="w-4 h-4" />
                <span>Scanner billet</span>
              </button>
            )}
            {canAccessSection(currentUser, 'gate') && !PERMISSIONS.canRegisterEntry(currentUser) && (
              <button
                type="button"
                onClick={() => onNavigate('gate')}
                className="min-h-[44px] px-4 py-2.5 rounded-[10px] eco-neon-btn text-white text-sm font-semibold inline-flex items-center gap-2 cursor-pointer whitespace-nowrap"
              >
                <MonitorSmartphone className="w-4 h-4" />
                <span>Écran Porte</span>
              </button>
            )}
            {canAccessSection(currentUser, 'cashier') && (
              <button
                type="button"
                onClick={() => onNavigate('cashier')}
                className="min-h-[44px] px-4 py-2.5 rounded-[10px] border border-[#E2E8DF] bg-white/85 hover:bg-[#F5F7F3] text-[#14281D] text-sm font-semibold inline-flex items-center gap-2 cursor-pointer whitespace-nowrap eco-neon-outline"
              >
                <Wallet className="w-4 h-4" />
                <span>Caisse</span>
              </button>
            )}
            {canAccessSection(currentUser, 'reports') && !PERMISSIONS.canRegisterEntry(currentUser) && (
              <button
                type="button"
                onClick={() => onNavigate('reports')}
                className="min-h-[44px] px-4 py-2.5 rounded-[10px] border border-[#E2E8DF] bg-white/85 hover:bg-[#F5F7F3] text-[#14281D] text-sm font-semibold inline-flex items-center gap-2 cursor-pointer whitespace-nowrap eco-neon-outline"
              >
                <BarChart3 className="w-4 h-4" />
                <span>Rapports</span>
              </button>
            )}
          </div>
        </div>
      </section>

      {/* 4-Column KPI Strip */}
      <section className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4 eco-stagger">
        <button
          type="button"
          onClick={() => canAccessSection(currentUser, 'visitors') && onNavigate('visitors')}
          className="eco-neon-card rounded-[14px] p-5 text-left cursor-pointer"
        >
          <div className="flex items-center justify-between text-xs font-medium text-[#5F7367]">
            <span>Entrées du jour</span>
            <ArrowDownLeft className="w-4 h-4 text-[#16A34A]" aria-hidden="true" />
          </div>
          <div className="mt-2 text-2xl font-bold font-mono tabular-nums text-[#14281D]">
            {todayStats.entriesToday} <span className="text-sm font-sans font-normal text-[#5F7367]">pers.</span>
          </div>
          <div className="mt-1 text-xs text-[#5F7367]">
            {state.visits.filter((v) => getYmdFromIso(v.enteredAt, tz) === today).length} dossier(s) aujourd’hui
          </div>
        </button>

        <button
          type="button"
          onClick={() =>
            canAccessSection(currentUser, 'visitors') &&
            onNavigate('visitors', { openModal: 'active-only' })
          }
          className="eco-neon-card rounded-[14px] p-5 text-left cursor-pointer"
        >
          <div className="flex items-center justify-between text-xs font-medium text-[#5F7367]">
            <span>Sorties du jour</span>
            <ArrowUpRight className="w-4 h-4 text-[#5F7367]" aria-hidden="true" />
          </div>
          <div className="mt-2 text-2xl font-bold font-mono tabular-nums text-[#14281D]">
            {todayStats.exitsToday} <span className="text-sm font-sans font-normal text-[#5F7367]">pers.</span>
          </div>
          <div className="mt-1 text-xs text-[#5F7367]">
            {state.visits.filter((v) => v.status === 'en_cours').length} visite(s) encore sur site
          </div>
        </button>

        <button
          type="button"
          onClick={() => canAccessSection(currentUser, 'reservations') && onNavigate('reservations')}
          className="eco-neon-card rounded-[14px] p-5 text-left cursor-pointer"
        >
          <div className="flex items-center justify-between text-xs font-medium text-[#5F7367]">
            <span>Réservations</span>
            <CalendarDays className="w-4 h-4 text-[#0E5A33]" aria-hidden="true" />
          </div>
          <div className="mt-2 text-2xl font-bold font-mono tabular-nums text-[#14281D]">
            {todayStats.resToday} <span className="text-sm font-sans font-normal text-[#5F7367]">aujourd’hui</span>
          </div>
          <div className="mt-1 text-xs text-[#5F7367]">
            {todayStats.resPending} en attente · {todayStats.resUpcoming} à venir
          </div>
        </button>

        <button
          type="button"
          onClick={() =>
            canAccessSection(currentUser, 'cashier')
              ? onNavigate('cashier')
              : canAccessSection(currentUser, 'reports') && onNavigate('reports', { subSegments: ['recettes'] })
          }
          className="eco-neon-card rounded-[14px] p-5 text-left cursor-pointer"
        >
          <div className="flex items-center justify-between text-xs font-medium text-[#5F7367]">
            <span>Recettes encaissées (jour)</span>
            <Wallet className="w-4 h-4 text-[#4CAF1F]" aria-hidden="true" />
          </div>
          <div className="mt-2 text-2xl font-bold font-mono tabular-nums text-[#0E5A33]">
            {formatCurrency(todayStats.revenueTodayNet, currency)}
          </div>
          <div className="mt-1 text-xs text-[#5F7367] tabular-nums">
            Semaine (7 j) : {formatCurrency(todayStats.revenueWeekNet, currency)}
          </div>
        </button>
      </section>

      {/* Dynamic Recharts Row 1: Real-Time Hourly Visitor Affluence + Weekly Revenue Trends */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
        {/* Real-time Visitor Affluence (Today by Hour) */}
        <section className="xl:col-span-6 eco-neon-card rounded-[14px] p-6">
          <div className="flex items-start justify-between gap-3 mb-5">
            <div>
              <div className="flex items-center gap-2">
                <Activity className="w-4 h-4 text-[#0E5A33]" aria-hidden="true" />
                <h2 className="text-base font-bold text-[#14281D]">
                  Affluence des visiteurs en temps réel
                </h2>
              </div>
              <p className="text-xs text-[#5F7367] mt-0.5">
                Courbe de présence horaire du jour (en personnes) par rapport à la capacité max
              </p>
            </div>
            <span className="text-xs font-mono font-semibold text-[#0E5A33] tabular-nums whitespace-nowrap">
              Actuel : {currentPresentCount} pers.
            </span>
          </div>

          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={realtimeHourlyAffluence} margin={{ top: 8, right: 12, left: -16, bottom: 0 }}>
                <defs>
                  <linearGradient id="ecoPresenceFill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#4CAF1F" stopOpacity={0.32} />
                    <stop offset="95%" stopColor="#4CAF1F" stopOpacity={0.02} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8DF" vertical={false} />
                <XAxis dataKey="heure" tick={{ fontSize: 11, fill: '#5F7367' }} axisLine={false} tickLine={false} />
                <YAxis tick={{ fontSize: 11, fill: '#5F7367' }} axisLine={false} tickLine={false} allowDecimals={false} />
                <Tooltip
                  contentStyle={{
                    borderRadius: '10px',
                    border: '1px solid #E2E8DF',
                    fontSize: '12px',
                  }}
                />
                <Legend wrapperStyle={{ fontSize: '12px' }} />
                <ReferenceLine
                  y={state.settings.maxCapacity}
                  stroke="#DC2626"
                  strokeDasharray="4 4"
                  label={{ value: `Cap. max (${state.settings.maxCapacity})`, position: 'insideTopRight', fill: '#DC2626', fontSize: 10 }}
                />
                <Area
                  type="monotone"
                  dataKey="presents"
                  name="Visiteurs présents"
                  stroke="#0E5A33"
                  strokeWidth={2.5}
                  fill="url(#ecoPresenceFill)"
                />
                <Area
                  type="monotone"
                  dataKey="entrees"
                  name="Entrées / heure"
                  stroke="#4CAF1F"
                  strokeWidth={1.8}
                  fillOpacity={0}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </section>

        {/* Weekly Revenue Trends (7 days) */}
        <section className="xl:col-span-6 eco-neon-card rounded-[14px] p-6">
          <div className="flex items-start justify-between gap-3 mb-5">
            <div>
              <div className="flex items-center gap-2">
                <TrendingUp className="w-4 h-4 text-[#0E5A33]" aria-hidden="true" />
                <h2 className="text-base font-bold text-[#14281D]">
                  Tendances des revenus sur la semaine
                </h2>
              </div>
              <p className="text-xs text-[#5F7367] mt-0.5">
                Recettes réellement encaissées (nettes) vs montant prévu sur les 7 derniers jours
              </p>
            </div>
            <span className="text-xs font-mono font-bold text-[#0E5A33] tabular-nums whitespace-nowrap">
              {formatCurrency(todayStats.revenueWeekNet, currency)}
            </span>
          </div>

          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={weeklyRevenueData} margin={{ top: 8, right: 12, left: 4, bottom: 0 }}>
                <defs>
                  <linearGradient id="ecoRevenueFill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#0E5A33" stopOpacity={0.28} />
                    <stop offset="95%" stopColor="#0E5A33" stopOpacity={0.02} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8DF" vertical={false} />
                <XAxis dataKey="jour" tick={{ fontSize: 11, fill: '#5F7367' }} axisLine={false} tickLine={false} />
                <YAxis
                  tick={{ fontSize: 11, fill: '#5F7367' }}
                  axisLine={false}
                  tickLine={false}
                  tickFormatter={(val: number) => (val >= 1000 ? `${Math.round(val / 1000)}k` : String(val))}
                />
                <Tooltip
                  formatter={(value: unknown) => formatCurrency(Number(value ?? 0), currency)}
                  contentStyle={{
                    borderRadius: '10px',
                    border: '1px solid #E2E8DF',
                    fontSize: '12px',
                  }}
                />
                <Legend wrapperStyle={{ fontSize: '12px' }} />
                <Area
                  type="monotone"
                  dataKey="encaisse"
                  name={`Encaissé net (${currency})`}
                  stroke="#0E5A33"
                  strokeWidth={2.5}
                  fill="url(#ecoRevenueFill)"
                />
                <Area
                  type="monotone"
                  dataKey="prevu"
                  name={`Prévu visites (${currency})`}
                  stroke="#D97706"
                  strokeDasharray="4 4"
                  strokeWidth={1.8}
                  fillOpacity={0}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </section>
      </div>

      {/* Dynamic Recharts Row 2: Attendance History (7 / 30 days) + Payment Methods Breakdown */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
        <section className="xl:col-span-8 eco-neon-card rounded-[14px] p-6">
          <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
            <div>
              <h2 className="text-base font-bold text-[#14281D]">Flux entrées et sorties par jour</h2>
              <p className="text-xs text-[#5F7367]">Nombre de personnes entrées et sorties sur la période</p>
            </div>
            <div className="flex items-center gap-1 p-1 rounded-[10px] bg-[#F5F7F3] border border-[#E2E8DF]">
              <button
                type="button"
                onClick={() => handleSelectPeriod(7)}
                className={`px-3 py-1.5 text-xs font-semibold rounded-[8px] transition-colors cursor-pointer ${
                  periodDays === 7 ? 'bg-white text-[#0E5A33] shadow-xs' : 'text-[#5F7367] hover:text-[#14281D]'
                }`}
              >
                7 jours
              </button>
              <button
                type="button"
                onClick={() => handleSelectPeriod(30)}
                className={`px-3 py-1.5 text-xs font-semibold rounded-[8px] transition-colors cursor-pointer ${
                  periodDays === 30 ? 'bg-white text-[#0E5A33] shadow-xs' : 'text-[#5F7367] hover:text-[#14281D]'
                }`}
              >
                30 jours
              </button>
            </div>
          </div>

          <div className="h-60 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={attendanceChartData} margin={{ top: 4, right: 8, left: -16, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8DF" vertical={false} />
                <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#5F7367' }} axisLine={false} tickLine={false} />
                <YAxis tick={{ fontSize: 11, fill: '#5F7367' }} axisLine={false} tickLine={false} allowDecimals={false} />
                <Tooltip
                  contentStyle={{
                    borderRadius: '10px',
                    border: '1px solid #E2E8DF',
                    fontSize: '12px',
                  }}
                />
                <Legend wrapperStyle={{ fontSize: '12px' }} />
                <Bar dataKey="entrees" name="Entrées (pers.)" fill="#0E5A33" radius={[4, 4, 0, 0]} maxBarSize={26} />
                <Bar dataKey="sorties" name="Sorties (pers.)" fill="#4CAF1F" radius={[4, 4, 0, 0]} maxBarSize={26} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>

        {/* Payment Methods Breakdown */}
        <section className="xl:col-span-4 eco-neon-card rounded-[14px] p-6 flex flex-col justify-between">
          <div>
            <h2 className="text-base font-bold text-[#14281D]">Répartition par moyen de règlement</h2>
            <p className="text-xs text-[#5F7367] mt-0.5">
              Recettes nettes des 7 derniers jours (hors réservations impayées)
            </p>

            <div className="mt-5 space-y-4">
              {Object.entries(todayStats.byMethod).map(([method, amount]) => {
                const safeAmount = Math.max(0, amount);
                const pct = totalByMethod > 0 ? Math.round((safeAmount / totalByMethod) * 100) : 0;
                return (
                  <div key={method}>
                    <div className="flex items-center justify-between text-xs mb-1.5">
                      <span className="font-medium text-[#14281D]">
                        {PAYMENT_METHOD_LABELS[method] || method}
                      </span>
                      <span className="font-mono font-semibold text-[#14281D] tabular-nums">
                        {formatCurrency(safeAmount, currency)} ({pct}%)
                      </span>
                    </div>
                    <div className="h-2 w-full rounded-full bg-[#EAF1E7] overflow-hidden">
                      <div
                        className="h-full rounded-full eco-neon-bar transition-all duration-500"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="mt-6 pt-4 border-t border-[#E2E8DF] flex items-center justify-between text-sm">
            <span className="font-medium text-[#5F7367]">Total net (7 jours)</span>
            <span className="font-mono font-bold text-[#0E5A33] tabular-nums">
              {formatCurrency(totalByMethod, currency)}
            </span>
          </div>
        </section>
      </div>

      {/* Bottom Split: Operational Alerts + Active Visitors */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
        <section className="xl:col-span-5 eco-neon-card rounded-[14px] p-6">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-base font-bold text-[#14281D]">Alertes & actions à traiter</h2>
            <button
              type="button"
              onClick={() => onNavigate('notifications')}
              className="text-xs font-semibold text-[#0E5A33] hover:underline cursor-pointer"
            >
              Tout voir
            </button>
          </div>

          <div className="divide-y divide-[#E2E8DF]">
            {pendingOutbox > 0 && (
              <button
                type="button"
                onClick={() => onNavigate('sync')}
                className="w-full py-3 flex items-start justify-between gap-3 text-left hover:bg-[#F5F7F3]/70 -mx-2 px-2 rounded-[8px] cursor-pointer"
              >
                <div className="flex items-start gap-2.5">
                  <AlertTriangle className="w-4 h-4 text-[#D97706] shrink-0 mt-0.5" />
                  <div>
                    <div className="text-sm font-semibold text-[#14281D]">
                      {pendingOutbox} opération(s) hors ligne en attente
                    </div>
                    <div className="text-xs text-[#5F7367]">
                      Vérifier l’état de synchronisation dès le retour du réseau.
                    </div>
                  </div>
                </div>
                <ChevronRight className="w-4 h-4 text-[#5F7367] shrink-0 mt-0.5" />
              </button>
            )}

            {todayStats.pendingRefunds > 0 && canAccessSection(currentUser, 'cashier') && (
              <button
                type="button"
                onClick={() => onNavigate('cashier')}
                className="w-full py-3 flex items-start justify-between gap-3 text-left hover:bg-[#F5F7F3]/70 -mx-2 px-2 rounded-[8px] cursor-pointer"
              >
                <div className="flex items-start gap-2.5">
                  <AlertTriangle className="w-4 h-4 text-[#DC2626] shrink-0 mt-0.5" />
                  <div>
                    <div className="text-sm font-semibold text-[#14281D]">
                      {todayStats.pendingRefunds} demande(s) de remboursement en attente
                    </div>
                    <div className="text-xs text-[#5F7367]">
                      Validation requise par un responsable ou administrateur.
                    </div>
                  </div>
                </div>
                <ChevronRight className="w-4 h-4 text-[#5F7367] shrink-0 mt-0.5" />
              </button>
            )}

            {unreadAlerts.map((alert) => {
              const target: NavSection =
                alert.entityType === 'ticket'
                  ? 'tickets'
                  : alert.entityType === 'reservation'
                  ? 'reservations'
                  : alert.entityType === 'cash_session' || alert.entityType === 'payment'
                  ? 'cashier'
                  : alert.entityType === 'user'
                  ? 'users'
                  : 'visitors';
              const safeTarget: NavSection = canAccessSection(currentUser, target)
                ? target
                : 'notifications';
              return (
                <button
                  key={alert.id}
                  type="button"
                  onClick={() =>
                    onNavigate(
                      safeTarget,
                      safeTarget !== 'notifications' && alert.entityId
                        ? { searchId: alert.entityId }
                        : undefined
                    )
                  }
                  className="w-full py-3 flex items-start justify-between gap-3 text-left hover:bg-[#F5F7F3]/70 -mx-2 px-2 rounded-[8px] cursor-pointer"
                >
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-[#14281D] truncate">{alert.title}</div>
                    <div className="text-xs text-[#5F7367] line-clamp-2 mt-0.5">{alert.body}</div>
                  </div>
                  <ChevronRight className="w-4 h-4 text-[#5F7367] shrink-0 mt-0.5" />
                </button>
              );
            })}

            {unreadAlerts.length === 0 && pendingOutbox === 0 && todayStats.pendingRefunds === 0 && (
              <p className="py-6 text-sm text-[#5F7367] text-center">
                Aucune alerte critique en attente. Exploitation nominale.
              </p>
            )}
          </div>
        </section>

        <section className="xl:col-span-7 eco-neon-card rounded-[14px] p-6">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h2 className="text-base font-bold text-[#14281D]">Visiteurs récents & présents sur site</h2>
              <p className="text-xs text-[#5F7367]">Suivi direct des dossiers actifs et sorties récentes</p>
            </div>
            {canAccessSection(currentUser, 'visitors') && (
              <button
                type="button"
                onClick={() => onNavigate('visitors')}
                className="text-xs font-semibold text-[#0E5A33] hover:underline cursor-pointer"
              >
                Ouvrir le registre
              </button>
            )}
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#E2E8DF] text-xs font-semibold text-[#5F7367]">
                  <th className="py-2.5 pr-3">Réf.</th>
                  <th className="py-2.5 px-3">Responsable</th>
                  <th className="py-2.5 px-3 text-right">Présents</th>
                  <th className="py-2.5 px-3">Entrée</th>
                  <th className="py-2.5 pl-3">Statut</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E8DF] text-sm">
                {state.visits.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-8 text-center text-xs text-[#5F7367]">
                      Aucune visite enregistrée pour le moment.
                    </td>
                  </tr>
                ) : (
                  state.visits.slice(0, 6).map((v) => {
                    const present = getVisitPresentCount(v.id);
                    const canOpenVisitors = canAccessSection(currentUser, 'visitors');
                    return (
                      <tr
                        key={v.id}
                        onClick={() => {
                          if (canOpenVisitors) {
                            onNavigate('visitors', { searchId: v.ref });
                          }
                        }}
                        className={`transition-colors ${
                          canOpenVisitors ? 'hover:bg-[#F5F7F3]/80 cursor-pointer' : ''
                        }`}
                      >
                        <td className="py-3 pr-3 font-mono text-xs font-semibold text-[#0E5A33] whitespace-nowrap">
                          {v.ref}
                        </td>
                        <td className="py-3 px-3 font-medium text-[#14281D]">{v.customerName}</td>
                        <td className="py-3 px-3 text-right font-mono font-bold tabular-nums text-[#14281D]">
                          {present} / {v.personsDeclared}
                        </td>
                        <td className="py-3 px-3 text-xs text-[#5F7367] whitespace-nowrap tabular-nums">
                          {formatDateTime(v.enteredAt, tz)}
                        </td>
                        <td className="py-3 pl-3">
                          <VisitStatusLabel status={v.status} />
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </section>
      </div>

      {/* Detailed Audit Logging Module */}
      {canAccessSection(currentUser, 'audit') && (
        <section className="eco-neon-card rounded-[14px] p-6 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <h2 className="text-base font-bold text-[#14281D]">
                Journal d’audit détaillé en temps réel (Caisse, Admin & Sécurité)
              </h2>
              <p className="text-xs text-[#5F7367]">
                Suivi de toutes les actions sensibles, modifications de caisse et connexions administrateur
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('audit')}
              className="text-xs font-semibold text-[#0E5A33] hover:underline inline-flex items-center gap-1 cursor-pointer self-start sm:self-center"
            >
              <span>Voir tout le journal d’audit</span>
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#E2E8DF] text-xs font-semibold text-[#5F7367]">
                  <th className="py-2.5 pr-3">Horodatage</th>
                  <th className="py-2.5 px-3">Auteur / Acteur</th>
                  <th className="py-2.5 px-3">Module / Action</th>
                  <th className="py-2.5 px-3">Détails de l’opération</th>
                  <th className="py-2.5 pl-3 text-right">Statut</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E8DF] text-xs">
                {(state.auditLogs ?? []).length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-6 text-center text-[#5F7367]">
                      Aucun événement d’audit enregistré pour l’instant.
                    </td>
                  </tr>
                ) : (
                  (state.auditLogs ?? []).slice(0, 8).map((log) => (
                    <tr key={log.id} className="hover:bg-[#F5F7F3]/70">
                      <td className="py-2.5 pr-3 font-mono text-[#5F7367] whitespace-nowrap">
                        {formatDateTime(log.at, tz)}
                      </td>
                      <td className="py-2.5 px-3 font-medium text-[#14281D]">
                        {log.userName} <span className="text-[10px] text-[#5F7367]">({log.userId})</span>
                      </td>
                      <td className="py-2.5 px-3 font-semibold text-[#0E5A33]">
                        {log.action}
                      </td>
                      <td className="py-2.5 px-3 text-[#5F7367] max-w-xs truncate" title={log.details}>
                        {log.details || log.reason || '—'}
                      </td>
                      <td className="py-2.5 pl-3 text-right">
                        <span
                          className={`inline-flex items-center px-2 py-0.5 rounded-[6px] font-semibold text-[10px] ${
                            log.result === 'succes'
                              ? 'bg-[#E8F5E0] text-[#0E5A33]'
                              : log.result === 'refuse'
                              ? 'bg-amber-50 text-amber-800'
                              : 'bg-red-50 text-[#DC2626]'
                          }`}
                        >
                          {log.result === 'succes' ? 'Succès' : log.result === 'refuse' ? 'Refusé' : 'Erreur'}
                        </span>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}
