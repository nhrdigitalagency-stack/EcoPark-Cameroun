import React, { useEffect, useMemo, useState } from 'react';
import {
  CalendarDays,
  List,
  Plus,
  Search,
  CheckCircle2,
  ArrowRightCircle,
  XCircle,
  QrCode,
  Trash2,
  ChevronLeft,
  ChevronRight,
  Wallet,
  AlertTriangle,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  DISCOUNT_TYPE_LABELS,
  DiscountSelector,
  computeDiscountPreview,
} from '../../components/ui/DiscountSelector';
import { EmptyState } from '../../components/ui/EmptyState';
import { Modal } from '../../components/ui/Modal';
import { ReservationStatusLabel } from '../../components/ui/StatusIndicator';
import { formatCurrency, formatDateOnly, getTodayYmd } from '../../lib/format';
import { canAccessSection, PERMISSIONS } from '../../lib/permissions';
import { useParkStore } from '../../store/ParkStoreContext';
import type {
  DiscountType,
  LineItem,
  NavSection,
  Reservation,
  ReservationStatus,
} from '../../types/ecopark';

const TIME_SLOTS = [
  'Matin (08:00 – 12:00)',
  'Après-midi (13:00 – 18:00)',
  'Journée complète (08:00 – 18:00)',
];

interface ReservationsViewProps {
  initialSearch?: string;
  onClearInitial?: () => void;
  onNavigate?: (section: NavSection, payload?: { openModal?: string; searchId?: string }) => void;
  routeSegments?: string[];
  onSubPathChange?: (segments: string[]) => void;
}

export function ReservationsView({
  initialSearch,
  onClearInitial,
  onNavigate,
  routeSegments,
  onSubPathChange,
}: ReservationsViewProps) {
  const {
    state,
    currentUser,
    currentPresentCount,
    getReservationFinancials,
    createReservation,
    transitionReservationStatus,
    convertReservationToVisit,
    issueTicket,
  } = useParkStore();

  const tz = state.settings.timezone;
  const currency = state.settings.currency;
  const today = getTodayYmd(tz);

  const [viewMode, setViewMode] = useState<'list' | 'calendar'>(() =>
    routeSegments?.[0] === 'calendrier' ? 'calendar' : 'list'
  );
  const [query, setQuery] = useState(initialSearch ?? '');
  const [statusFilter, setStatusFilter] = useState<string>(() =>
    routeSegments?.[0] === 'liste' && routeSegments[1] ? routeSegments[1] : 'all'
  );
  const [dateFilter, setDateFilter] = useState<string>('');

  useEffect(() => {
    if (initialSearch) {
      setViewMode('list');
      setQuery(initialSearch);
      onClearInitial?.();
    }
  }, [initialSearch, onClearInitial]);
  const [calendarMonth, setCalendarMonth] = useState(() => {
    const d = new Date();
    return new Date(d.getFullYear(), d.getMonth(), 1);
  });

  const [newModalOpen, setNewModalOpen] = useState(
    () => routeSegments?.[0] === 'nouvelle-reservation'
  );
  const [selectedResId, setSelectedResId] = useState<string | null>(() => {
    if (routeSegments?.[0] === 'dossier' && routeSegments[1]) {
      const ref = routeSegments[1].toLowerCase();
      return state.reservations.find((r) => r.ref.toLowerCase() === ref)?.id ?? null;
    }
    return null;
  });



  // New Reservation Form
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [customerEmail, setCustomerEmail] = useState('');
  const [reservationDate, setReservationDate] = useState(today);
  const [timeSlot, setTimeSlot] = useState(TIME_SLOTS[0]);
  const [persons, setPersons] = useState(4);
  const activeServices = useMemo(() => state.services.filter((s) => s.isActive), [state.services]);

  const [selectedItems, setSelectedItems] = useState<{ serviceId: string; quantity: number }[]>(() =>
    activeServices[0] ? [{ serviceId: activeServices[0].id, quantity: 4 }] : []
  );
  const [depositExpected, setDepositExpected] = useState(0);
  const [notes, setNotes] = useState('');
  const [discountType, setDiscountType] = useState<DiscountType>('aucune');
  const [discountPercent, setDiscountPercent] = useState<number>(0);
  const [discountFixed, setDiscountFixed] = useState<number>(0);
  const [discountReason, setDiscountReason] = useState('');

  // Status / Conversion Modal actions
  const [convertPersons, setConvertPersons] = useState<number>(1);
  const [convertOverrideReason, setConvertOverrideReason] = useState('');
  const [actionReason, setActionReason] = useState('');
  const [pendingAction, setPendingAction] = useState<'annulee' | 'non_honoree' | null>(null);

  useEffect(() => {
    if (activeServices.length === 0) return;
    const validIds = new Set(activeServices.map((s) => s.id));
    setSelectedItems((prev) => {
      if (prev.length === 0) return [{ serviceId: activeServices[0].id, quantity: 4 }];
      let changed = false;
      const next = prev.map((row) => {
        if (!validIds.has(row.serviceId)) {
          changed = true;
          return { ...row, serviceId: activeServices[0].id };
        }
        return row;
      });
      return changed ? next : prev;
    });
  }, [activeServices]);

  const filteredReservations = useMemo(() => {
    const q = query.trim().toLowerCase();
    return state.reservations.filter((r) => {
      if (statusFilter !== 'all' && r.status !== statusFilter) return false;
      if (dateFilter && r.reservationDate !== dateFilter) return false;
      if (!q) return true;
      return (
        r.ref.toLowerCase().includes(q) ||
        r.customerName.toLowerCase().includes(q) ||
        r.customerPhone.toLowerCase().includes(q)
      );
    });
  }, [state.reservations, query, statusFilter, dateFilter]);

  const selectedRes: Reservation | null = useMemo(
    () => state.reservations.find((r) => r.id === selectedResId) ?? null,
    [state.reservations, selectedResId]
  );

  const openResDetail = (res: Reservation) => {
    setSelectedResId(res.id);
    setConvertPersons(res.persons);
    setConvertOverrideReason('');
    setPendingAction(null);
    setActionReason('');
  };

  const formLineItems: LineItem[] = useMemo(() => {
    return selectedItems
      .map((row) => {
        const srv = activeServices.find((s) => s.id === row.serviceId);
        if (!srv || row.quantity <= 0) return null;
        return {
          serviceId: srv.id,
          serviceName: srv.name,
          quantity: row.quantity,
          unitPrice: srv.unitPrice,
          lineTotal: srv.unitPrice * row.quantity,
        };
      })
      .filter((x): x is LineItem => x !== null);
  }, [selectedItems, activeServices]);

  const formSubtotal = formLineItems.reduce((sum, i) => sum + i.lineTotal, 0);
  const { netTotal: formTotal } = computeDiscountPreview(
    formSubtotal,
    discountType,
    discountPercent,
    discountFixed
  );

  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault();
    const res = createReservation({
      customerName,
      customerPhone,
      customerEmail,
      reservationDate,
      timeSlot,
      persons,
      items: formLineItems,
      depositExpected,
      notes,
      discountType,
      discountPercent,
      discountAmount: discountFixed,
      discountReason,
    });
    if (!res.ok) {
      toast.error(res.message);
      return;
    }
    toast.success(res.message);
    setNewModalOpen(false);
    setCustomerName('');
    setCustomerPhone('');
    setCustomerEmail('');
    setNotes('');
    setDiscountType('aucune');
    setDiscountPercent(0);
    setDiscountFixed(0);
    setDiscountReason('');
  };

  const handleTransition = (status: ReservationStatus, reason = '') => {
    if (!selectedRes) return;
    const res = transitionReservationStatus(selectedRes.id, status, reason);
    if (!res.ok) {
      toast.error(res.message);
      return;
    }
    toast.success(res.message);
    setPendingAction(null);
    setActionReason('');
  };

  const handleConvert = () => {
    if (!selectedRes) return;
    const res = convertReservationToVisit(selectedRes.id, convertPersons, convertOverrideReason);
    if (!res.ok) {
      toast.error(res.message);
      return;
    }
    toast.success(res.message);
    setConvertOverrideReason('');
  };

  const handleIssueResTicket = () => {
    if (!selectedRes) return;
    const res = issueTicket({
      reservationId: selectedRes.id,
      visitId: selectedRes.linkedVisitId ?? null,
      serviceId: selectedRes.items[0]?.serviceId ?? null,
      holderLabel: selectedRes.customerName,
      validDate: selectedRes.reservationDate,
      persons: selectedRes.persons,
    });
    if (!res.ok) {
      toast.error(res.message);
      return;
    }
    toast.success(`${res.message} Retrouvez-le dans Billetterie & QR.`);
  };

  // Calendar matrix computation
  const calendarDays = useMemo(() => {
    const year = calendarMonth.getFullYear();
    const month = calendarMonth.getMonth();
    const firstDay = new Date(year, month, 1);
    const startWeekday = (firstDay.getDay() + 6) % 7; // Monday = 0
    const daysInMonth = new Date(year, month + 1, 0).getDate();

    const cells: { ymd: string | null; dayNum: number | null; count: number; persons: number }[] = [];
    for (let i = 0; i < startWeekday; i++) {
      cells.push({ ymd: null, dayNum: null, count: 0, persons: 0 });
    }
    for (let d = 1; d <= daysInMonth; d++) {
      const ymd = `${year}-${String(month + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      const matching = state.reservations.filter(
        (r) => r.reservationDate === ymd && !['annulee', 'non_honoree'].includes(r.status)
      );
      cells.push({
        ymd,
        dayNum: d,
        count: matching.length,
        persons: matching.reduce((acc, r) => acc + r.persons, 0),
      });
    }
    return cells;
  }, [calendarMonth, state.reservations]);

  const monthLabel = calendarMonth.toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' });

  return (
    <div className="space-y-5">
      {/* Top Action & View Switcher */}
      <div className="bg-white rounded-[12px] border border-[#E2E8DF] p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-1 p-1 rounded-[10px] bg-[#F5F7F3] border border-[#E2E8DF] self-start">
          <button
            type="button"
            onClick={() => setViewMode('list')}
            className={`min-h-[38px] px-3.5 rounded-[8px] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer ${
              viewMode === 'list' ? 'bg-white text-[#0E5A33] shadow-xs' : 'text-[#5F7367]'
            }`}
          >
            <List className="w-4 h-4" />
            <span>Liste ({filteredReservations.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setViewMode('calendar')}
            className={`min-h-[38px] px-3.5 rounded-[8px] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer ${
              viewMode === 'calendar' ? 'bg-white text-[#0E5A33] shadow-xs' : 'text-[#5F7367]'
            }`}
          >
            <CalendarDays className="w-4 h-4" />
            <span>Calendrier</span>
          </button>
        </div>

        {PERMISSIONS.canManageReservations(currentUser) && (
          <button
            type="button"
            onClick={() => setNewModalOpen(true)}
            className="min-h-[44px] px-4 py-2.5 rounded-[10px] bg-[#0E5A33] hover:bg-[#0A3F25] text-white text-sm font-semibold inline-flex items-center justify-center gap-2 cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            <span>Nouvelle réservation</span>
          </button>
        )}
      </div>

      {/* Calendar View */}
      {viewMode === 'calendar' && (
        <section className="bg-white rounded-[12px] border border-[#E2E8DF] p-5">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-base font-bold text-[#14281D] capitalize">{monthLabel}</h2>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                aria-label="Mois précédent"
                onClick={() =>
                  setCalendarMonth((m) => new Date(m.getFullYear(), m.getMonth() - 1, 1))
                }
                className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-[8px] border border-[#E2E8DF] hover:bg-[#F5F7F3] cursor-pointer"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <button
                type="button"
                aria-label="Mois suivant"
                onClick={() =>
                  setCalendarMonth((m) => new Date(m.getFullYear(), m.getMonth() + 1, 1))
                }
                className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-[8px] border border-[#E2E8DF] hover:bg-[#F5F7F3] cursor-pointer"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div className="grid grid-cols-7 gap-1.5 text-center text-xs font-semibold text-[#5F7367] mb-2">
            {['Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam', 'Dim'].map((d) => (
              <div key={d} className="py-1">
                {d}
              </div>
            ))}
          </div>

          <div className="grid grid-cols-7 gap-1.5">
            {calendarDays.map((cell, idx) =>
              cell.ymd ? (
                <button
                  key={cell.ymd}
                  type="button"
                  onClick={() => {
                    setDateFilter(cell.ymd ?? '');
                    setViewMode('list');
                  }}
                  className={`min-h-[72px] p-2 rounded-[10px] border text-left flex flex-col justify-between transition-colors cursor-pointer ${
                    cell.ymd === today
                      ? 'border-[#0E5A33] bg-[#E8F5E0]/60'
                      : 'border-[#E2E8DF] hover:bg-[#F5F7F3]'
                  }`}
                >
                  <span className="text-xs font-bold font-mono text-[#14281D]">{cell.dayNum}</span>
                  {cell.count > 0 && (
                    <div className="text-[11px] leading-tight">
                      <div className="font-semibold text-[#0E5A33]">{cell.count} rés.</div>
                      <div className="text-[#5F7367] font-mono">{cell.persons} pers.</div>
                    </div>
                  )}
                </button>
              ) : (
                <div key={`empty-${idx}`} className="min-h-[72px]" />
              )
            )}
          </div>
        </section>
      )}

      {/* List View */}
      {viewMode === 'list' && (
        <>
          <div className="bg-white rounded-[12px] border border-[#E2E8DF] p-4 flex flex-col md:flex-row gap-3">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-[#5F7367] absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Rechercher par référence RES-, nom client ou téléphone…"
                className="w-full min-h-[42px] pl-10 pr-3.5 rounded-[10px] border border-[#E2E8DF] text-sm"
              />
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <select
                aria-label="Statut réservation"
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="min-h-[42px] px-3 rounded-[10px] border border-[#E2E8DF] text-sm bg-white"
              >
                <option value="all">Tous les statuts</option>
                <option value="en_attente">En attente</option>
                <option value="confirmee">Confirmée</option>
                <option value="arrivee_enregistree">Arrivée enregistrée</option>
                <option value="terminee">Terminée</option>
                <option value="annulee">Annulée</option>
                <option value="non_honoree">Non honorée</option>
              </select>
              <input
                type="date"
                aria-label="Date réservation"
                value={dateFilter}
                onChange={(e) => setDateFilter(e.target.value)}
                className="min-h-[42px] px-3 rounded-[10px] border border-[#E2E8DF] text-sm bg-white"
              />
              {dateFilter && (
                <button
                  type="button"
                  onClick={() => setDateFilter('')}
                  className="text-xs font-semibold text-[#0E5A33] hover:underline px-2 cursor-pointer"
                >
                  Effacer date
                </button>
              )}
            </div>
          </div>

          <div className="bg-white rounded-[12px] border border-[#E2E8DF] overflow-hidden">
            {filteredReservations.length === 0 ? (
              <EmptyState
                icon={CalendarDays}
                title="Aucune réservation correspondante"
                description="Créez une réservation à l’accueil pour planifier l’arrivée des familles ou groupes."
                actionLabel={PERMISSIONS.canManageReservations(currentUser) ? 'Nouvelle réservation' : undefined}
                onAction={() => setNewModalOpen(true)}
              />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-[#E2E8DF] bg-[#F5F7F3]/70 text-xs font-semibold text-[#5F7367]">
                      <th className="py-3 px-4">Réf.</th>
                      <th className="py-3 px-4">Client / Responsable</th>
                      <th className="py-3 px-4">Date & créneau</th>
                      <th className="py-3 px-4 text-right">Pers.</th>
                      <th className="py-3 px-4 text-right">Prévu / Encaissé / Solde</th>
                      <th className="py-3 px-4">Statut</th>
                      <th className="py-3 px-4 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E2E8DF] text-sm">
                    {filteredReservations.map((r) => {
                      const fin = getReservationFinancials(r.id);
                      return (
                        <tr key={r.id} className="hover:bg-[#F5F7F3]/60 transition-colors">
                          <td className="py-3.5 px-4 font-mono text-xs font-semibold text-[#0E5A33] whitespace-nowrap">
                            {r.ref}
                          </td>
                          <td className="py-3.5 px-4">
                            <div className="font-semibold text-[#14281D]">{r.customerName}</div>
                            <div className="text-xs text-[#5F7367]">{r.customerPhone}</div>
                          </td>
                          <td className="py-3.5 px-4 text-xs">
                            <div className="font-semibold text-[#14281D] tabular-nums">
                              {formatDateOnly(r.reservationDate, tz)}
                            </div>
                            <div className="text-[#5F7367]">{r.timeSlot}</div>
                          </td>
                          <td className="py-3.5 px-4 text-right font-mono font-bold tabular-nums">
                            {r.persons}
                          </td>
                          <td className="py-3.5 px-4 text-right font-mono text-xs tabular-nums">
                            <div className="font-semibold text-[#14281D]">
                              Prévu : {formatCurrency(fin.expected, currency)}
                            </div>
                            <div className="text-[#16A34A]">
                              Encaissé : {formatCurrency(fin.paidNet, currency)}
                            </div>
                            <div className={fin.balanceDue > 0 ? 'text-[#D97706]' : 'text-[#5F7367]'}>
                              Solde : {formatCurrency(fin.balanceDue, currency)}
                            </div>
                          </td>
                          <td className="py-3.5 px-4">
                            <ReservationStatusLabel status={r.status} />
                          </td>
                          <td className="py-3.5 px-4 text-right">
                            <button
                              type="button"
                              onClick={() => openResDetail(r)}
                              className="px-3 py-1.5 rounded-[8px] border border-[#E2E8DF] text-xs font-semibold text-[#14281D] hover:bg-[#F5F7F3] cursor-pointer whitespace-nowrap"
                            >
                              Gérer
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      )}

      {/* NEW RESERVATION MODAL */}
      <Modal
        open={newModalOpen}
        onClose={() => setNewModalOpen(false)}
        title="Nouvelle réservation"
        subtitle="Une réservation n’est jamais comptabilisée comme recette tant qu’aucun paiement n’est encaissé (règle R5)."
      >
        <form onSubmit={handleCreate} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="res-name" className="block text-xs font-semibold text-[#14281D] mb-1">
                Client / Responsable *
              </label>
              <input
                id="res-name"
                type="text"
                required
                value={customerName}
                onChange={(e) => setCustomerName(e.target.value)}
                placeholder="Nom du client ou de l’organisation"
                className="w-full min-h-[42px] px-3 rounded-[10px] border border-[#E2E8DF] text-sm"
              />
            </div>
            <div>
              <label htmlFor="res-phone" className="block text-xs font-semibold text-[#14281D] mb-1">
                Téléphone *
              </label>
              <input
                id="res-phone"
                type="tel"
                required
                value={customerPhone}
                onChange={(e) => setCustomerPhone(e.target.value)}
                placeholder="+237 6XX XX XX XX"
                className="w-full min-h-[42px] px-3 rounded-[10px] border border-[#E2E8DF] text-sm"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label htmlFor="res-date" className="block text-xs font-semibold text-[#14281D] mb-1">
                Date prévue *
              </label>
              <input
                id="res-date"
                type="date"
                required
                value={reservationDate}
                onChange={(e) => setReservationDate(e.target.value)}
                className="w-full min-h-[42px] px-3 rounded-[10px] border border-[#E2E8DF] text-sm"
              />
            </div>
            <div>
              <label htmlFor="res-slot" className="block text-xs font-semibold text-[#14281D] mb-1">
                Créneau
              </label>
              <select
                id="res-slot"
                value={timeSlot}
                onChange={(e) => setTimeSlot(e.target.value)}
                className="w-full min-h-[42px] px-3 rounded-[10px] border border-[#E2E8DF] text-sm bg-white"
              >
                {TIME_SLOTS.map((slot) => (
                  <option key={slot} value={slot}>
                    {slot}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="res-persons" className="block text-xs font-semibold text-[#14281D] mb-1">
                Personnes *
              </label>
              <input
                id="res-persons"
                type="number"
                min={1}
                required
                value={persons}
                onChange={(e) => setPersons(Math.max(1, parseInt(e.target.value || '1', 10)))}
                className="w-full min-h-[42px] px-3 rounded-[10px] border border-[#E2E8DF] text-sm font-mono"
              />
            </div>
          </div>

          {/* Services */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-[#14281D]">Prestations réservées</span>
              {activeServices.length > 0 && (
                <button
                  type="button"
                  onClick={() =>
                    setSelectedItems((prev) => [
                      ...prev,
                      { serviceId: activeServices[0]?.id ?? '', quantity: 1 },
                    ])
                  }
                  className="text-xs font-semibold text-[#0E5A33] hover:underline inline-flex items-center gap-1 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Ajouter</span>
                </button>
              )}
            </div>
            {activeServices.length === 0 ? (
              <div className="p-3 rounded-[10px] bg-amber-50 border border-amber-200 text-xs text-[#92400E]">
                Aucune prestation active dans le catalogue. Ajoutez vos tarifs dans <strong>Paramètres & Tarifs</strong> pour chiffrer les réservations.
              </div>
            ) : selectedItems.map((row, idx) => (
              <div key={idx} className="flex items-center gap-2">
                <select
                  value={row.serviceId}
                  onChange={(e) =>
                    setSelectedItems((prev) =>
                      prev.map((it, i) => (i === idx ? { ...it, serviceId: e.target.value } : it))
                    )
                  }
                  className="flex-1 min-h-[40px] px-3 rounded-[10px] border border-[#E2E8DF] text-sm bg-white"
                >
                  {activeServices.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name} — {formatCurrency(s.unitPrice, currency)}
                    </option>
                  ))}
                </select>
                <input
                  type="number"
                  min={1}
                  value={row.quantity}
                  onChange={(e) =>
                    setSelectedItems((prev) =>
                      prev.map((it, i) =>
                        i === idx
                          ? { ...it, quantity: Math.max(1, parseInt(e.target.value || '1', 10)) }
                          : it
                      )
                    )
                  }
                  className="w-20 min-h-[40px] px-2 rounded-[10px] border border-[#E2E8DF] text-sm font-mono text-center"
                />
                {selectedItems.length > 1 && (
                  <button
                    type="button"
                    onClick={() => setSelectedItems((prev) => prev.filter((_, i) => i !== idx))}
                    className="p-2 text-[#5F7367] hover:text-[#DC2626] cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                )}
              </div>
            ))}
          </div>

          <DiscountSelector
            subtotal={formSubtotal}
            currency={currency}
            discountType={discountType}
            discountPercent={discountPercent}
            discountFixed={discountFixed}
            discountReason={discountReason}
            onChangeType={setDiscountType}
            onChangePercent={setDiscountPercent}
            onChangeFixed={setDiscountFixed}
            onChangeReason={setDiscountReason}
            idPrefix="res"
          />

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-[#E2E8DF]">
            <div>
              <label htmlFor="res-deposit" className="block text-xs font-semibold text-[#14281D] mb-1">
                Acompte attendu ({currency})
              </label>
              <input
                id="res-deposit"
                type="number"
                min={0}
                step={500}
                value={depositExpected}
                onChange={(e) => setDepositExpected(Math.max(0, parseInt(e.target.value || '0', 10)))}
                className="w-full min-h-[42px] px-3 rounded-[10px] border border-[#E2E8DF] text-sm font-mono"
              />
            </div>
            <div>
              <label htmlFor="res-email" className="block text-xs font-semibold text-[#14281D] mb-1">
                E-mail client (pour confirmation)
              </label>
              <input
                id="res-email"
                type="email"
                value={customerEmail}
                onChange={(e) => setCustomerEmail(e.target.value)}
                placeholder="adresse@domaine.cm"
                className="w-full min-h-[42px] px-3 rounded-[10px] border border-[#E2E8DF] text-sm"
              />
            </div>
          </div>

          <div>
            <label htmlFor="res-notes" className="block text-xs font-semibold text-[#14281D] mb-1">
              Notes
            </label>
            <textarea
              id="res-notes"
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="w-full px-3 py-2 rounded-[10px] border border-[#E2E8DF] text-sm"
            />
          </div>

          <div className="flex items-center justify-between pt-3 border-t border-[#E2E8DF]">
            <div className="text-sm">
              Total prévu :{' '}
              <strong className="font-mono text-[#0E5A33]">{formatCurrency(formTotal, currency)}</strong>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setNewModalOpen(false)}
                className="min-h-[42px] px-4 rounded-[10px] border border-[#E2E8DF] text-sm font-semibold text-[#5F7367] cursor-pointer"
              >
                Annuler
              </button>
              <button
                type="submit"
                className="min-h-[42px] px-5 rounded-[10px] bg-[#0E5A33] hover:bg-[#0A3F25] text-white text-sm font-semibold cursor-pointer"
              >
                Créer la réservation
              </button>
            </div>
          </div>
        </form>
      </Modal>

      {/* RESERVATION DETAIL MODAL */}
      <Modal
        open={Boolean(selectedRes)}
        onClose={() => setSelectedResId(null)}
        title={selectedRes ? `Réservation ${selectedRes.ref}` : ''}
        subtitle={
          selectedRes
            ? `${selectedRes.customerName} · ${formatDateOnly(selectedRes.reservationDate, tz)} · ${selectedRes.timeSlot}`
            : ''
        }
      >
        {selectedRes && (() => {
          const fin = getReservationFinancials(selectedRes.id);
          return (
            <div className="space-y-5">
              <div className="flex items-center justify-between">
                <ReservationStatusLabel status={selectedRes.status} />
                <span className="text-xs text-[#5F7367]">
                  Créée par {selectedRes.createdByName}
                </span>
              </div>

              {/* Financial breakdown (R5) */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="p-3 rounded-[10px] bg-[#F5F7F3]">
                  <div className="text-[11px] text-[#5F7367]">Montant prévu</div>
                  <div className="text-sm font-bold font-mono tabular-nums text-[#14281D]">
                    {formatCurrency(fin.expected, currency)}
                  </div>
                </div>
                <div className="p-3 rounded-[10px] bg-[#F5F7F3]">
                  <div className="text-[11px] text-[#5F7367]">Acompte attendu</div>
                  <div className="text-sm font-bold font-mono tabular-nums text-[#14281D]">
                    {formatCurrency(selectedRes.depositExpected, currency)}
                  </div>
                </div>
                <div className="p-3 rounded-[10px] bg-[#F5F7F3]">
                  <div className="text-[11px] text-[#5F7367]">Encaissé net</div>
                  <div className="text-sm font-bold font-mono tabular-nums text-[#16A34A]">
                    {formatCurrency(fin.paidNet, currency)}
                  </div>
                </div>
                <div className="p-3 rounded-[10px] bg-[#F5F7F3]">
                  <div className="text-[11px] text-[#5F7367]">Solde dû</div>
                  <div className="text-sm font-bold font-mono tabular-nums text-[#D97706]">
                    {formatCurrency(fin.balanceDue, currency)}
                  </div>
                </div>
              </div>

              {/* Convert to visit without re-entry (R4 + R3 capacity check) */}
              {(selectedRes.status === 'confirmee' || selectedRes.status === 'en_attente') &&
                PERMISSIONS.canRegisterEntry(currentUser) && (() => {
                  const projected = currentPresentCount + convertPersons;
                  const exceeds = projected > state.settings.maxCapacity;
                  return (
                    <div className="p-4 rounded-[10px] bg-[#E8F5E0]/70 border border-[#4CAF1F]/30 space-y-3">
                      <div className="text-xs font-semibold text-[#0E5A33]">
                        Arrivée du groupe — Conversion directe en visite (sans ressaisie)
                      </div>
                      {exceeds && (
                        <div className="p-3 rounded-[8px] bg-red-50 border border-red-200 space-y-2">
                          <div className="flex items-center gap-1.5 text-xs font-bold text-[#DC2626]">
                            <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                            <span>
                              Capacité dépassée ({projected} / {state.settings.maxCapacity} pers.)
                            </span>
                          </div>
                          {PERMISSIONS.canOverrideCapacity(currentUser) ? (
                            <input
                              type="text"
                              value={convertOverrideReason}
                              onChange={(e) => setConvertOverrideReason(e.target.value)}
                              placeholder="Motif de dérogation obligatoire (Responsable / Admin)…"
                              className="w-full min-h-[36px] px-2.5 rounded-[8px] border border-red-300 bg-white text-xs"
                            />
                          ) : (
                            <p className="text-[11px] text-[#DC2626]">
                              Demandez à un responsable ou administrateur d’autoriser la dérogation (R3).
                            </p>
                          )}
                        </div>
                      )}
                      <div className="flex flex-col sm:flex-row sm:items-center gap-3">
                        <div className="flex items-center gap-2">
                          <label htmlFor="conv-pers" className="text-xs text-[#14281D]">
                            Personnes présentes à l’arrivée :
                          </label>
                          <input
                            id="conv-pers"
                            type="number"
                            min={1}
                            value={convertPersons}
                            onChange={(e) =>
                              setConvertPersons(Math.max(1, parseInt(e.target.value || '1', 10)))
                            }
                            className="w-20 min-h-[38px] px-2.5 rounded-[8px] border border-[#E2E8DF] bg-white font-mono text-sm"
                          />
                        </div>
                        <button
                          type="button"
                          disabled={exceeds && !PERMISSIONS.canOverrideCapacity(currentUser)}
                          onClick={handleConvert}
                          className="min-h-[40px] px-4 rounded-[10px] bg-[#0E5A33] hover:bg-[#0A3F25] disabled:opacity-40 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                        >
                          <ArrowRightCircle className="w-4 h-4" />
                          <span>Convertir en visite</span>
                        </button>
                      </div>
                    </div>
                  );
                })()}

              {/* Direct Cashier payment shortcut for Caissier / Responsable / Admin */}
              {canAccessSection(currentUser, 'cashier') &&
                fin.balanceDue > 0 &&
                !['annulee', 'non_honoree'].includes(selectedRes.status) &&
                onNavigate && (
                  <div className="flex flex-wrap items-center justify-between gap-2 p-3.5 rounded-[10px] bg-[#F5F7F3] border border-[#E2E8DF]">
                    <div className="text-xs text-[#5F7367]">
                      Solde à encaisser :{' '}
                      <strong className="font-mono text-[#0E5A33]">
                        {formatCurrency(fin.balanceDue, currency)}
                      </strong>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        const resId = selectedRes.id;
                        setSelectedResId(null);
                        onNavigate('cashier', { openModal: 'pay-reservation', searchId: resId });
                      }}
                      className="min-h-[38px] px-3.5 rounded-[10px] bg-[#0E5A33] hover:bg-[#0A3F25] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Wallet className="w-3.5 h-3.5" />
                      <span>Encaisser à la caisse</span>
                    </button>
                  </div>
                )}

              {/* R9 Workflow Buttons */}
              {PERMISSIONS.canManageReservations(currentUser) && (
                <div className="flex flex-wrap items-center gap-2">
                  {selectedRes.status === 'en_attente' && (
                    <button
                      type="button"
                      onClick={() => handleTransition('confirmee')}
                      className="min-h-[40px] px-3.5 rounded-[10px] bg-[#1D4ED8] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <CheckCircle2 className="w-4 h-4" />
                      <span>Confirmer</span>
                    </button>
                  )}
                  {selectedRes.status === 'arrivee_enregistree' && (
                    <button
                      type="button"
                      onClick={() => handleTransition('terminee')}
                      className="min-h-[40px] px-3.5 rounded-[10px] bg-[#0E5A33] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <CheckCircle2 className="w-4 h-4" />
                      <span>Marquer terminée</span>
                    </button>
                  )}
                  {PERMISSIONS.canIssueTicket(currentUser) &&
                    !['annulee', 'non_honoree'].includes(selectedRes.status) && (
                      <button
                        type="button"
                        onClick={handleIssueResTicket}
                        className="min-h-[40px] px-3.5 rounded-[10px] border border-[#0E5A33] text-[#0E5A33] hover:bg-[#E8F5E0] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <QrCode className="w-4 h-4" />
                        <span>Émettre billet QR</span>
                      </button>
                    )}
                  {['en_attente', 'confirmee'].includes(selectedRes.status) && (
                    <button
                      type="button"
                      onClick={() => setPendingAction('annulee')}
                      className="min-h-[40px] px-3.5 rounded-[10px] border border-red-200 text-[#DC2626] hover:bg-red-50 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <XCircle className="w-4 h-4" />
                      <span>Annuler</span>
                    </button>
                  )}
                  {selectedRes.status === 'confirmee' && (
                    <button
                      type="button"
                      onClick={() => setPendingAction('non_honoree')}
                      className="min-h-[40px] px-3.5 rounded-[10px] border border-[#E2E8DF] text-[#5F7367] hover:bg-[#F5F7F3] text-xs font-semibold cursor-pointer"
                    >
                      Marquer non honorée
                    </button>
                  )}
                </div>
              )}

              {pendingAction && (
                <div className="p-4 rounded-[10px] bg-red-50 border border-red-200 space-y-2.5">
                  <label htmlFor="res-reason" className="block text-xs font-semibold text-[#DC2626]">
                    Motif obligatoire ({pendingAction === 'annulee' ? 'Annulation' : 'Non honorée'})
                  </label>
                  <input
                    id="res-reason"
                    type="text"
                    value={actionReason}
                    onChange={(e) => setActionReason(e.target.value)}
                    placeholder="Indiquez la raison…"
                    className="w-full min-h-[40px] px-3 rounded-[8px] border border-red-300 bg-white text-sm"
                  />
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setPendingAction(null)}
                      className="px-3 py-1.5 text-xs text-[#5F7367] cursor-pointer"
                    >
                      Fermer
                    </button>
                    <button
                      type="button"
                      onClick={() => handleTransition(pendingAction, actionReason)}
                      className="px-3.5 py-1.5 rounded-[8px] bg-[#DC2626] text-white text-xs font-semibold cursor-pointer"
                    >
                      Confirmer
                    </button>
                  </div>
                </div>
              )}

              {/* Services details */}
              <div>
                <h3 className="text-xs font-semibold text-[#5F7367] mb-2">Prestations</h3>
                <div className="border border-[#E2E8DF] rounded-[10px] divide-y divide-[#E2E8DF] text-sm">
                  {selectedRes.items.map((item, idx) => (
                    <div key={idx} className="px-3.5 py-2.5 flex items-center justify-between">
                      <span>
                        {item.serviceName} <span className="text-xs text-[#5F7367]">× {item.quantity}</span>
                      </span>
                      <span className="font-mono font-semibold tabular-nums">
                        {formatCurrency(item.lineTotal, currency)}
                      </span>
                    </div>
                  ))}
                  {selectedRes.discountType && selectedRes.discountType !== 'aucune' && (
                    <div className="px-3.5 py-2.5 flex items-center justify-between gap-2 bg-[#E8F5E0]/50 text-xs">
                      <div>
                        <span className="font-semibold text-[#0E5A33]">
                          {DISCOUNT_TYPE_LABELS[selectedRes.discountType]}
                        </span>
                        {selectedRes.discountReason && (
                          <span className="block text-[#5F7367]">
                            Motif : {selectedRes.discountReason}
                          </span>
                        )}
                      </div>
                      <span className="font-mono font-bold text-[#0E5A33] tabular-nums">
                        -{formatCurrency(selectedRes.discountAmount ?? 0, currency)}
                      </span>
                    </div>
                  )}
                </div>
              </div>

              {selectedRes.notes && (
                <div className="text-xs text-[#5F7367] bg-[#F5F7F3] p-3 rounded-[10px]">
                  <strong>Notes :</strong> {selectedRes.notes}
                </div>
              )}
              {selectedRes.cancelReason && (
                <div className="text-xs text-[#DC2626] bg-red-50 p-3 rounded-[10px]">
                  <strong>Motif ({selectedRes.status}) :</strong> {selectedRes.cancelReason}
                </div>
              )}
            </div>
          );
        })()}
      </Modal>
    </div>
  );
}
