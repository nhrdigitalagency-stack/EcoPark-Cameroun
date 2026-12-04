import React, { useEffect, useMemo, useState } from 'react';
import {
  UserPlus,
  Search,
  LogOut as ExitIcon,
  Eye,
  Plus,
  Trash2,
  AlertTriangle,
  SlidersHorizontal,
  Users,
  QrCode,
  Wallet,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  DISCOUNT_TYPE_LABELS,
  DiscountSelector,
  computeDiscountPreview,
} from '../../components/ui/DiscountSelector';
import { EmptyState } from '../../components/ui/EmptyState';
import { Modal } from '../../components/ui/Modal';
import { VisitStatusLabel } from '../../components/ui/StatusIndicator';
import { VISIT_TYPE_LABELS } from '../../lib/exports';
import { formatCurrency, formatDateTime, getTodayYmd, getYmdFromIso } from '../../lib/format';
import { canAccessSection, PERMISSIONS } from '../../lib/permissions';
import { useParkStore } from '../../store/ParkStoreContext';
import type { DiscountType, LineItem, NavSection, Visit, VisitType } from '../../types/ecopark';

interface VisitorsViewProps {
  initialOpenModal?: string;
  initialSearch?: string;
  onClearInitial?: () => void;
  onNavigate?: (
    section: NavSection,
    payload?: { openModal?: string; searchId?: string; subSegments?: string[] }
  ) => void;
  routeSegments?: string[];
  onSubPathChange?: (segments: string[]) => void;
}

export function VisitorsView({
  initialOpenModal,
  initialSearch,
  onClearInitial,
  onNavigate,
  routeSegments,
  onSubPathChange,
}: VisitorsViewProps) {
  const {
    state,
    currentUser,
    currentPresentCount,
    getVisitPresentCount,
    getVisitFinancials,
    registerEntry,
    registerExit,
    correctMovement,
    issueTicket,
  } = useParkStore();

  const tz = state.settings.timezone;
  const currency = state.settings.currency;

  const [query, setQuery] = useState(initialSearch ?? '');
  const [statusFilter, setStatusFilter] = useState<string>(() => {
    const seg0 = routeSegments?.[0];
    if (seg0 === 'presents') return 'en_cours';
    if (seg0 === 'termines') return 'terminee';
    if (seg0 === 'annules') return 'annulee';
    return 'all';
  });
  const [typeFilter, setTypeFilter] = useState<string>('all');
  const [dateFilter, setDateFilter] = useState<string>('');
  const [page, setPage] = useState(1);

  const [entryModalOpen, setEntryModalOpen] = useState(() => routeSegments?.[0] === 'nouvelle-entree');
  const [selectedVisitId, setSelectedVisitId] = useState<string | null>(() => {
    if (routeSegments?.[0] === 'dossier' && routeSegments[1]) {
      return state.visits.find((v) => v.ref === routeSegments[1])?.id ?? null;
    }
    return null;
  });

  // New Entry form state
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [customerEmail, setCustomerEmail] = useState('');
  const [visitType, setVisitType] = useState<VisitType>('individuel');
  const [persons, setPersons] = useState<number>(1);
  const activeServices = useMemo(
    () => state.services.filter((s) => s.isActive),
    [state.services]
  );

  const [selectedItems, setSelectedItems] = useState<{ serviceId: string; quantity: number }[]>(() =>
    activeServices[0] ? [{ serviceId: activeServices[0].id, quantity: 1 }] : []
  );
  const [notes, setNotes] = useState('');
  const [issueTicketImmediately, setIssueTicketImmediately] = useState(true);
  const [capacityOverrideReason, setCapacityOverrideReason] = useState('');
  const [discountType, setDiscountType] = useState<DiscountType>('aucune');
  const [discountPercent, setDiscountPercent] = useState<number>(0);
  const [discountFixed, setDiscountFixed] = useState<number>(0);
  const [discountReason, setDiscountReason] = useState('');

  // Exit & Correction state inside Visit Detail Modal
  const [exitPersons, setExitPersons] = useState<number>(1);
  const [showCorrectionForm, setShowCorrectionForm] = useState(false);
  const [correctionDelta, setCorrectionDelta] = useState<number>(0);
  const [correctionReason, setCorrectionReason] = useState('');

  // Keep selected service rows synced with live catalog
  useEffect(() => {
    if (activeServices.length === 0) return;
    const validIds = new Set(activeServices.map((s) => s.id));
    setSelectedItems((prev) => {
      if (prev.length === 0) return [{ serviceId: activeServices[0].id, quantity: 1 }];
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

  useEffect(() => {
    if (initialOpenModal === 'new-entry') {
      setEntryModalOpen(true);
      onClearInitial?.();
    } else if (initialOpenModal === 'active-only') {
      setStatusFilter('en_cours');
      setPage(1);
      onClearInitial?.();
    }
    if (initialSearch) {
      setQuery(initialSearch);
      setPage(1);
      onClearInitial?.();
    }
  }, [initialOpenModal, initialSearch, onClearInitial]);

  const filteredVisits = useMemo(() => {
    const q = query.trim().toLowerCase();
    return state.visits.filter((v) => {
      if (statusFilter !== 'all' && v.status !== statusFilter) return false;
      if (typeFilter !== 'all' && v.visitType !== typeFilter) return false;
      if (dateFilter && getYmdFromIso(v.enteredAt, tz) !== dateFilter) return false;
      if (!q) return true;
      const linkedTicketMatch = state.tickets.some(
        (t) => t.visitId === v.id && t.ref.toLowerCase().includes(q)
      );
      return (
        v.ref.toLowerCase().includes(q) ||
        v.customerName.toLowerCase().includes(q) ||
        v.customerPhone.toLowerCase().includes(q) ||
        linkedTicketMatch
      );
    });
  }, [state.visits, state.tickets, query, statusFilter, typeFilter, dateFilter, tz]);

  const pageSize = 25;
  const totalPages = Math.max(1, Math.ceil(filteredVisits.length / pageSize));
  const paginatedVisits = filteredVisits.slice((page - 1) * pageSize, page * pageSize);

  const selectedVisit: Visit | null = useMemo(
    () => state.visits.find((v) => v.id === selectedVisitId) ?? null,
    [state.visits, selectedVisitId]
  );

  const selectedVisitPresent = selectedVisit ? getVisitPresentCount(selectedVisit.id) : 0;
  const selectedVisitFinancials = selectedVisit ? getVisitFinancials(selectedVisit.id) : null;
  const selectedVisitMovements = useMemo(
    () =>
      selectedVisit
        ? state.movements.filter((m) => m.visitId === selectedVisit.id)
        : [],
    [state.movements, selectedVisit]
  );

  useEffect(() => {
    if (selectedVisit) {
      setExitPersons(Math.max(1, getVisitPresentCount(selectedVisit.id)));
      setShowCorrectionForm(false);
      setCorrectionDelta(0);
      setCorrectionReason('');
    }
  }, [selectedVisitId, selectedVisit, getVisitPresentCount]);



  // Compute line items for New Entry
  const entryLineItems: LineItem[] = useMemo(() => {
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

  const entrySubtotal = entryLineItems.reduce((acc, i) => acc + i.lineTotal, 0);
  const { netTotal: entryTotal } = computeDiscountPreview(
    entrySubtotal,
    discountType,
    discountPercent,
    discountFixed
  );
  const projectedPresence = currentPresentCount + (Number.isFinite(persons) ? persons : 0);
  const willExceedCapacity = projectedPresence > state.settings.maxCapacity;

  const handleEntrySubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const res = registerEntry({
      customerName,
      customerPhone,
      customerEmail,
      visitType,
      persons,
      items: entryLineItems,
      notes,
      issueTicketImmediately,
      capacityOverrideReason,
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
    setEntryModalOpen(false);
    setCustomerName('');
    setCustomerPhone('');
    setCustomerEmail('');
    setVisitType('individuel');
    setPersons(1);
    setSelectedItems(activeServices[0] ? [{ serviceId: activeServices[0].id, quantity: 1 }] : []);
    setNotes('');
    setCapacityOverrideReason('');
    setDiscountType('aucune');
    setDiscountPercent(0);
    setDiscountFixed(0);
    setDiscountReason('');
  };

  const handleExitSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedVisit) return;
    const res = registerExit(selectedVisit.id, exitPersons);
    if (!res.ok) {
      toast.error(res.message);
      return;
    }
    toast.success(res.message);
  };

  const handleCorrectionSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedVisit) return;
    const res = correctMovement(selectedVisit.id, correctionDelta, correctionReason);
    if (!res.ok) {
      toast.error(res.message);
      return;
    }
    toast.success(res.message);
    setShowCorrectionForm(false);
    setCorrectionDelta(0);
    setCorrectionReason('');
  };

  return (
    <div className="space-y-5">
      {/* Header summary & Primary Action */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-white rounded-[12px] border border-[#E2E8DF] p-5">
        <div className="flex flex-wrap items-center gap-6">
          <div>
            <div className="text-xs font-medium text-[#5F7367]">Présents maintenant</div>
            <div className="text-2xl font-extrabold font-mono tabular-nums text-[#0E5A33]">
              {currentPresentCount}{' '}
              <span className="text-sm font-sans font-normal text-[#5F7367]">
                / {state.settings.maxCapacity} pers.
              </span>
            </div>
          </div>
          <div className="h-8 w-px bg-[#E2E8DF] hidden sm:block" />
          <div>
            <div className="text-xs font-medium text-[#5F7367]">Dossiers en cours</div>
            <div className="text-xl font-bold font-mono tabular-nums text-[#14281D]">
              {state.visits.filter((v) => v.status === 'en_cours').length}
            </div>
          </div>
        </div>

        {PERMISSIONS.canRegisterEntry(currentUser) && (
          <button
            type="button"
            onClick={() => setEntryModalOpen(true)}
            className="min-h-[44px] px-4 py-2.5 rounded-[10px] bg-[#0E5A33] hover:bg-[#0A3F25] text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer whitespace-nowrap"
          >
            <UserPlus className="w-4 h-4" />
            <span>Nouvelle entrée</span>
          </button>
        )}
      </div>

      {/* Filters Toolbar */}
      <div className="bg-white rounded-[12px] border border-[#E2E8DF] p-4 flex flex-col lg:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-[#5F7367] absolute left-3.5 top-1/2 -translate-y-1/2" aria-hidden="true" />
          <input
            type="search"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setPage(1);
            }}
            placeholder="Rechercher par nom, référence VIS-, téléphone ou n° billet TKT-…"
            className="w-full min-h-[42px] pl-10 pr-3.5 rounded-[10px] border border-[#E2E8DF] text-sm text-[#14281D]"
          />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Filtrer par statut"
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value);
              setPage(1);
            }}
            className="min-h-[42px] px-3 rounded-[10px] border border-[#E2E8DF] text-sm bg-white text-[#14281D]"
          >
            <option value="all">Tous les statuts</option>
            <option value="en_cours">Présent (en cours)</option>
            <option value="terminee">Sortie validée</option>
            <option value="annulee">Annulée</option>
          </select>

          <select
            aria-label="Filtrer par type"
            value={typeFilter}
            onChange={(e) => {
              setTypeFilter(e.target.value);
              setPage(1);
            }}
            className="min-h-[42px] px-3 rounded-[10px] border border-[#E2E8DF] text-sm bg-white text-[#14281D]"
          >
            <option value="all">Tous les types</option>
            <option value="individuel">Individuel</option>
            <option value="famille">Famille</option>
            <option value="groupe">Groupe</option>
          </select>

          <input
            type="date"
            aria-label="Filtrer par date"
            value={dateFilter}
            onChange={(e) => {
              setDateFilter(e.target.value);
              setPage(1);
            }}
            className="min-h-[42px] px-3 rounded-[10px] border border-[#E2E8DF] text-sm bg-white text-[#14281D]"
          />
        </div>
      </div>

      {/* Registry Table (Desktop) / Cards (Mobile) */}
      <div className="bg-white rounded-[12px] border border-[#E2E8DF] overflow-hidden">
        {paginatedVisits.length === 0 ? (
          <EmptyState
            icon={Users}
            title="Aucune visite trouvée"
            description="Aucun dossier ne correspond aux filtres sélectionnés. Enregistrez une nouvelle entrée pour démarrer."
            actionLabel={PERMISSIONS.canRegisterEntry(currentUser) ? 'Nouvelle entrée' : undefined}
            onAction={() => setEntryModalOpen(true)}
          />
        ) : (
          <>
            {/* Desktop Table */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-[#E2E8DF] bg-[#F5F7F3]/70 text-xs font-semibold text-[#5F7367]">
                    <th className="py-3 px-4">Référence</th>
                    <th className="py-3 px-4">Responsable & contact</th>
                    <th className="py-3 px-4">Type</th>
                    <th className="py-3 px-4 text-right">Présents / Déclarés</th>
                    <th className="py-3 px-4 text-right">Montant prévu / Solde dû</th>
                    <th className="py-3 px-4">Heure d’entrée</th>
                    <th className="py-3 px-4">Statut</th>
                    <th className="py-3 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2E8DF] text-sm">
                  {paginatedVisits.map((v) => {
                    const present = getVisitPresentCount(v.id);
                    const fin = getVisitFinancials(v.id);
                    return (
                      <tr key={v.id} className="hover:bg-[#F5F7F3]/60 transition-colors">
                        <td className="py-3.5 px-4 font-mono text-xs font-semibold text-[#0E5A33] whitespace-nowrap">
                          {v.ref}
                          {v.isTemporary && (
                            <span className="block text-[10px] font-sans text-[#D97706]">Hors ligne</span>
                          )}
                        </td>
                        <td className="py-3.5 px-4">
                          <div className="font-semibold text-[#14281D]">{v.customerName}</div>
                          <div className="text-xs text-[#5F7367]">{v.customerPhone || 'Sans téléphone'}</div>
                        </td>
                        <td className="py-3.5 px-4 text-xs text-[#5F7367]">
                          {VISIT_TYPE_LABELS[v.visitType]}
                        </td>
                        <td className="py-3.5 px-4 text-right font-mono font-bold tabular-nums text-[#14281D]">
                          {present} / {v.personsDeclared}
                        </td>
                        <td className="py-3.5 px-4 text-right font-mono text-xs tabular-nums">
                          <div className="font-semibold text-[#14281D]">
                            {formatCurrency(fin.expected, currency)}
                          </div>
                          <div className={fin.balanceDue > 0 ? 'text-[#D97706]' : 'text-[#16A34A]'}>
                            {fin.balanceDue > 0
                              ? `Dû : ${formatCurrency(fin.balanceDue, currency)}`
                              : 'Soldé'}
                          </div>
                        </td>
                        <td className="py-3.5 px-4 text-xs text-[#5F7367] whitespace-nowrap tabular-nums">
                          {formatDateTime(v.enteredAt, tz)}
                        </td>
                        <td className="py-3.5 px-4">
                          <VisitStatusLabel status={v.status} />
                        </td>
                        <td className="py-3.5 px-4 text-right">
                          <div className="inline-flex items-center gap-1.5">
                            {present > 0 && PERMISSIONS.canRegisterExit(currentUser) && (
                              <button
                                type="button"
                                onClick={() => setSelectedVisitId(v.id)}
                                className="px-2.5 py-1.5 rounded-[8px] border border-[#0E5A33] text-[#0E5A33] hover:bg-[#E8F5E0] text-xs font-semibold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                              >
                                <ExitIcon className="w-3.5 h-3.5" />
                                <span>Sortie</span>
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => setSelectedVisitId(v.id)}
                              className="px-2.5 py-1.5 rounded-[8px] border border-[#E2E8DF] text-[#14281D] hover:bg-[#F5F7F3] text-xs font-semibold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                            >
                              <Eye className="w-3.5 h-3.5" />
                              <span>Fiche</span>
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Mobile Cards */}
            <div className="md:hidden divide-y divide-[#E2E8DF]">
              {paginatedVisits.map((v) => {
                const present = getVisitPresentCount(v.id);
                const fin = getVisitFinancials(v.id);
                return (
                  <div key={v.id} className="p-4 space-y-2.5">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="font-mono text-xs font-semibold text-[#0E5A33]">{v.ref}</div>
                        <div className="font-semibold text-[#14281D]">{v.customerName}</div>
                      </div>
                      <VisitStatusLabel status={v.status} />
                    </div>
                    <div className="flex items-center justify-between text-xs text-[#5F7367]">
                      <span>
                        {VISIT_TYPE_LABELS[v.visitType]} · Présents :{' '}
                        <strong className="font-mono text-[#14281D]">{present}/{v.personsDeclared}</strong>
                      </span>
                      <span className="font-mono font-semibold text-[#14281D]">
                        {formatCurrency(fin.expected, currency)}
                      </span>
                    </div>
                    <div className="flex items-center gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => setSelectedVisitId(v.id)}
                        className="flex-1 min-h-[42px] rounded-[10px] border border-[#0E5A33] text-[#0E5A33] text-xs font-semibold cursor-pointer"
                      >
                        {present > 0 && PERMISSIONS.canRegisterExit(currentUser)
                          ? 'Sortie / Détails'
                          : 'Voir la fiche'}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Pagination */}
            {totalPages > 1 && (
              <div className="px-4 py-3 border-t border-[#E2E8DF] flex items-center justify-between text-xs text-[#5F7367]">
                <span>
                  {filteredVisits.length} visite(s) · Page {page} / {totalPages}
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={page <= 1}
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                    className="px-3 py-1.5 rounded-[8px] border border-[#E2E8DF] disabled:opacity-40 cursor-pointer"
                  >
                    Précédent
                  </button>
                  <button
                    type="button"
                    disabled={page >= totalPages}
                    onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                    className="px-3 py-1.5 rounded-[8px] border border-[#E2E8DF] disabled:opacity-40 cursor-pointer"
                  >
                    Suivant
                  </button>
                </div>
              </div>
            )}
          </>
        )}
      </div>

      {/* NEW ENTRY MODAL */}
      <Modal
        open={entryModalOpen}
        onClose={() => setEntryModalOpen(false)}
        title="Enregistrer une nouvelle entrée"
        subtitle="Crée la visite, incrémente les visiteurs présents et génère optionnellement le billet QR."
      >
        <form onSubmit={handleEntrySubmit} className="space-y-5">
          {willExceedCapacity && (
            <div className="p-4 rounded-[10px] bg-red-50 border border-red-200 space-y-2">
              <div className="flex items-center gap-2 text-sm font-bold text-[#DC2626]">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>
                  Capacité maximale dépassée ({projectedPresence} / {state.settings.maxCapacity} pers.)
                </span>
              </div>
              {PERMISSIONS.canOverrideCapacity(currentUser) ? (
                <div>
                  <label htmlFor="cap-override" className="block text-xs font-semibold text-[#14281D] mb-1">
                    Motif de dérogation (Responsable / Admin obligatoire)
                  </label>
                  <input
                    id="cap-override"
                    type="text"
                    required
                    value={capacityOverrideReason}
                    onChange={(e) => setCapacityOverrideReason(e.target.value)}
                    placeholder="Motif de la dérogation de capacité"
                    className="w-full min-h-[40px] px-3 rounded-[8px] border border-red-300 bg-white text-sm"
                  />
                </div>
              ) : (
                <p className="text-xs text-[#DC2626]">
                  Entrée bloquée (R3). Demandez à un responsable ou administrateur d’enregistrer une
                  dérogation motivée.
                </p>
              )}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="entry-name" className="block text-xs font-semibold text-[#14281D] mb-1">
                Nom du responsable / visiteur *
              </label>
              <input
                id="entry-name"
                type="text"
                required
                value={customerName}
                onChange={(e) => setCustomerName(e.target.value)}
                placeholder="Nom du visiteur ou du responsable"
                className="w-full min-h-[42px] px-3 rounded-[10px] border border-[#E2E8DF] text-sm"
              />
            </div>
            <div>
              <label htmlFor="entry-phone" className="block text-xs font-semibold text-[#14281D] mb-1">
                Téléphone
              </label>
              <input
                id="entry-phone"
                type="tel"
                value={customerPhone}
                onChange={(e) => setCustomerPhone(e.target.value)}
                placeholder="+237 6XX XX XX XX"
                className="w-full min-h-[42px] px-3 rounded-[10px] border border-[#E2E8DF] text-sm"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label htmlFor="entry-type" className="block text-xs font-semibold text-[#14281D] mb-1">
                Type de visite *
              </label>
              <select
                id="entry-type"
                value={visitType}
                onChange={(e) => setVisitType(e.target.value as VisitType)}
                className="w-full min-h-[42px] px-3 rounded-[10px] border border-[#E2E8DF] text-sm bg-white"
              >
                <option value="individuel">Individuel</option>
                <option value="famille">Famille</option>
                <option value="groupe">Groupe</option>
              </select>
            </div>
            <div>
              <label htmlFor="entry-persons" className="block text-xs font-semibold text-[#14281D] mb-1">
                Nombre de personnes *
              </label>
              <input
                id="entry-persons"
                type="number"
                min={1}
                max={500}
                required
                value={persons}
                onChange={(e) => setPersons(Math.max(1, parseInt(e.target.value || '1', 10)))}
                className="w-full min-h-[42px] px-3 rounded-[10px] border border-[#E2E8DF] text-sm font-mono tabular-nums"
              />
            </div>
            <div>
              <label htmlFor="entry-email" className="block text-xs font-semibold text-[#14281D] mb-1">
                E-mail (optionnel)
              </label>
              <input
                id="entry-email"
                type="email"
                value={customerEmail}
                onChange={(e) => setCustomerEmail(e.target.value)}
                placeholder="adresse@domaine.cm"
                className="w-full min-h-[42px] px-3 rounded-[10px] border border-[#E2E8DF] text-sm"
              />
            </div>
          </div>

          {/* Services selection */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-[#14281D]">Prestations associées</span>
              {activeServices.length > 0 && (
                <button
                  type="button"
                  onClick={() =>
                    setSelectedItems((prev) => [
                      ...prev,
                      { serviceId: activeServices[0]?.id ?? '', quantity: 1 },
                    ])
                  }
                  className="text-xs font-semibold text-[#0E5A33] inline-flex items-center gap-1 hover:underline cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Ajouter une ligne</span>
                </button>
              )}
            </div>
            {activeServices.length === 0 ? (
              <div className="p-3 rounded-[10px] bg-amber-50 border border-amber-200 text-xs text-[#92400E]">
                Aucune prestation active configurée dans le catalogue. L’entrée sera enregistrée à 0 {currency} (ajoutez vos tarifs dans <strong>Paramètres & Tarifs</strong>).
              </div>
            ) : selectedItems.map((row, index) => (
              <div key={index} className="flex items-center gap-2">
                <select
                  aria-label="Prestation"
                  value={row.serviceId}
                  onChange={(e) =>
                    setSelectedItems((prev) =>
                      prev.map((item, idx) =>
                        idx === index ? { ...item, serviceId: e.target.value } : item
                      )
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
                  aria-label="Quantité"
                  value={row.quantity}
                  onChange={(e) =>
                    setSelectedItems((prev) =>
                      prev.map((item, idx) =>
                        idx === index
                          ? { ...item, quantity: Math.max(1, parseInt(e.target.value || '1', 10)) }
                          : item
                      )
                    )
                  }
                  className="w-20 min-h-[40px] px-2.5 rounded-[10px] border border-[#E2E8DF] text-sm font-mono text-center"
                />
                {selectedItems.length > 1 && (
                  <button
                    type="button"
                    onClick={() => setSelectedItems((prev) => prev.filter((_, idx) => idx !== index))}
                    aria-label="Supprimer la ligne"
                    className="p-2 text-[#5F7367] hover:text-[#DC2626] cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                )}
              </div>
            ))}
            <DiscountSelector
              subtotal={entrySubtotal}
              currency={currency}
              discountType={discountType}
              discountPercent={discountPercent}
              discountFixed={discountFixed}
              discountReason={discountReason}
              onChangeType={setDiscountType}
              onChangePercent={setDiscountPercent}
              onChangeFixed={setDiscountFixed}
              onChangeReason={setDiscountReason}
              idPrefix="entry"
            />

            <div className="flex items-center justify-between pt-2 border-t border-[#E2E8DF] text-sm">
              <span className="text-[#5F7367]">Montant net prévu (hors caisse)</span>
              <span className="font-mono font-bold text-[#0E5A33] tabular-nums">
                {formatCurrency(entryTotal, currency)}
              </span>
            </div>
          </div>

          <div>
            <label htmlFor="entry-notes" className="block text-xs font-semibold text-[#14281D] mb-1">
              Notes d’accueil
            </label>
            <textarea
              id="entry-notes"
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Informations utiles (guide, accès, remarques)…"
              className="w-full px-3 py-2 rounded-[10px] border border-[#E2E8DF] text-sm"
            />
          </div>

          <label className="flex items-center gap-2.5 text-sm text-[#14281D] cursor-pointer">
            <input
              type="checkbox"
              checked={issueTicketImmediately}
              onChange={(e) => setIssueTicketImmediately(e.target.checked)}
              className="w-4 h-4 accent-[#0E5A33]"
            />
            <span>Générer immédiatement le billet QR associé à cette entrée</span>
          </label>

          <div className="flex items-center justify-end gap-3 pt-3 border-t border-[#E2E8DF]">
            <button
              type="button"
              onClick={() => setEntryModalOpen(false)}
              className="min-h-[42px] px-4 rounded-[10px] border border-[#E2E8DF] text-sm font-semibold text-[#5F7367] hover:bg-[#F5F7F3] cursor-pointer"
            >
              Annuler
            </button>
            <button
              type="submit"
              disabled={willExceedCapacity && !PERMISSIONS.canOverrideCapacity(currentUser)}
              className="min-h-[42px] px-5 rounded-[10px] bg-[#0E5A33] hover:bg-[#0A3F25] disabled:opacity-40 text-white text-sm font-semibold cursor-pointer"
            >
              Valider l’entrée ({persons} pers.)
            </button>
          </div>
        </form>
      </Modal>

      {/* VISIT DETAIL + EXIT + CORRECTION MODAL */}
      <Modal
        open={Boolean(selectedVisit)}
        onClose={() => setSelectedVisitId(null)}
        title={selectedVisit ? `Fiche visite ${selectedVisit.ref}` : ''}
        subtitle={
          selectedVisit
            ? `${selectedVisit.customerName} · ${VISIT_TYPE_LABELS[selectedVisit.visitType]} · Agent : ${selectedVisit.handledByName}`
            : ''
        }
      >
        {selectedVisit && selectedVisitFinancials && (
          <div className="space-y-6">
            {/* Key metrics */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="p-3.5 rounded-[10px] bg-[#F5F7F3]">
                <div className="text-[11px] text-[#5F7367]">Présents</div>
                <div className="text-xl font-bold font-mono tabular-nums text-[#0E5A33]">
                  {selectedVisitPresent} / {selectedVisit.personsDeclared}
                </div>
              </div>
              <div className="p-3.5 rounded-[10px] bg-[#F5F7F3]">
                <div className="text-[11px] text-[#5F7367]">Montant prévu</div>
                <div className="text-base font-bold font-mono tabular-nums text-[#14281D]">
                  {formatCurrency(selectedVisitFinancials.expected, currency)}
                </div>
              </div>
              <div className="p-3.5 rounded-[10px] bg-[#F5F7F3]">
                <div className="text-[11px] text-[#5F7367]">Encaissé net</div>
                <div className="text-base font-bold font-mono tabular-nums text-[#16A34A]">
                  {formatCurrency(selectedVisitFinancials.paidNet, currency)}
                </div>
              </div>
              <div className="p-3.5 rounded-[10px] bg-[#F5F7F3]">
                <div className="text-[11px] text-[#5F7367]">Solde dû</div>
                <div className="text-base font-bold font-mono tabular-nums text-[#D97706]">
                  {formatCurrency(selectedVisitFinancials.balanceDue, currency)}
                </div>
              </div>
            </div>

            {/* Exit Action Panel (R2: prevents double exit) */}
            {selectedVisitPresent > 0 && PERMISSIONS.canRegisterExit(currentUser) && (
              <form
                onSubmit={handleExitSubmit}
                className="p-4 rounded-[10px] bg-[#E8F5E0]/60 border border-[#4CAF1F]/30 flex flex-col sm:flex-row sm:items-end gap-3"
              >
                <div className="flex-1">
                  <label htmlFor="exit-persons" className="block text-xs font-semibold text-[#14281D] mb-1">
                    Enregistrer une sortie (max {selectedVisitPresent} pers. présente(s))
                  </label>
                  <input
                    id="exit-persons"
                    type="number"
                    min={1}
                    max={selectedVisitPresent}
                    value={exitPersons}
                    onChange={(e) => setExitPersons(Math.max(1, parseInt(e.target.value || '1', 10)))}
                    className="w-full min-h-[42px] px-3 rounded-[10px] border border-[#E2E8DF] bg-white text-sm font-mono tabular-nums"
                  />
                </div>
                <button
                  type="submit"
                  className="min-h-[42px] px-4 rounded-[10px] bg-[#0E5A33] hover:bg-[#0A3F25] text-white text-sm font-semibold inline-flex items-center justify-center gap-2 cursor-pointer whitespace-nowrap"
                >
                  <ExitIcon className="w-4 h-4" />
                  <span>Valider la sortie</span>
                </button>
              </form>
            )}

            {/* Quick cross-module actions (Ticket QR + Cashier Payment) */}
            {(PERMISSIONS.canIssueTicket(currentUser) ||
              (canAccessSection(currentUser, 'cashier') && selectedVisitFinancials.balanceDue > 0)) && (
              <div className="flex flex-wrap items-center gap-2">
                {PERMISSIONS.canIssueTicket(currentUser) && (
                  <button
                    type="button"
                    onClick={() => {
                      const res = issueTicket({
                        visitId: selectedVisit.id,
                        reservationId: selectedVisit.reservationId,
                        serviceId: selectedVisit.items[0]?.serviceId ?? null,
                        holderLabel: selectedVisit.customerName,
                        validDate: getTodayYmd(tz),
                        persons: selectedVisit.personsDeclared,
                      });
                      if (!res.ok) {
                        toast.error(res.message);
                      } else {
                        toast.success(`${res.message} Disponible dans Billetterie & QR.`);
                      }
                    }}
                    className="min-h-[40px] px-3.5 rounded-[10px] border border-[#0E5A33] text-[#0E5A33] hover:bg-[#E8F5E0] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <QrCode className="w-4 h-4" />
                    <span>Émettre un billet QR</span>
                  </button>
                )}
                {canAccessSection(currentUser, 'cashier') &&
                  selectedVisitFinancials.balanceDue > 0 &&
                  onNavigate && (
                    <button
                      type="button"
                      onClick={() => {
                        const targetId = selectedVisit.id;
                        setSelectedVisitId(null);
                        onNavigate('cashier', { openModal: 'pay-visit', searchId: targetId });
                      }}
                      className="min-h-[40px] px-3.5 rounded-[10px] bg-[#0E5A33] hover:bg-[#0A3F25] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Wallet className="w-4 h-4" />
                      <span>
                        Encaisser ({formatCurrency(selectedVisitFinancials.balanceDue, currency)})
                      </span>
                    </button>
                  )}
              </div>
            )}

            {/* Motivated Correction (Responsable / Admin only) */}
            {PERMISSIONS.canCorrectMovement(currentUser) && (
              <div>
                <button
                  type="button"
                  onClick={() => setShowCorrectionForm((v) => !v)}
                  className="text-xs font-semibold text-[#0E5A33] inline-flex items-center gap-1.5 hover:underline cursor-pointer"
                >
                  <SlidersHorizontal className="w-3.5 h-3.5" />
                  <span>
                    {showCorrectionForm
                      ? 'Masquer le formulaire de correction'
                      : 'Effectuer une correction motivée (Responsable / Admin)'}
                  </span>
                </button>

                {showCorrectionForm && (
                  <form
                    onSubmit={handleCorrectionSubmit}
                    className="mt-3 p-4 rounded-[10px] border border-[#E2E8DF] bg-[#F5F7F3] space-y-3"
                  >
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div>
                        <label htmlFor="corr-delta" className="block text-xs font-semibold text-[#14281D] mb-1">
                          Delta personnes (+/-)
                        </label>
                        <input
                          id="corr-delta"
                          type="number"
                          required
                          value={correctionDelta}
                          onChange={(e) => setCorrectionDelta(parseInt(e.target.value || '0', 10))}
                          placeholder="-1 ou +1"
                          className="w-full min-h-[40px] px-3 rounded-[10px] border border-[#E2E8DF] bg-white text-sm font-mono"
                        />
                      </div>
                      <div className="sm:col-span-2">
                        <label htmlFor="corr-reason" className="block text-xs font-semibold text-[#14281D] mb-1">
                          Motif obligatoire (journalisé dans l’audit)
                        </label>
                        <input
                          id="corr-reason"
                          type="text"
                          required
                          value={correctionReason}
                          onChange={(e) => setCorrectionReason(e.target.value)}
                          placeholder="Motif de la correction"
                          className="w-full min-h-[40px] px-3 rounded-[10px] border border-[#E2E8DF] bg-white text-sm"
                        />
                      </div>
                    </div>
                    <div className="flex justify-end">
                      <button
                        type="submit"
                        className="min-h-[38px] px-4 rounded-[10px] bg-[#14281D] text-white text-xs font-semibold cursor-pointer"
                      >
                        Appliquer la correction
                      </button>
                    </div>
                  </form>
                )}
              </div>
            )}

            {/* Services summary */}
            <div>
              <h3 className="text-xs font-semibold text-[#5F7367] mb-2">Prestations enregistrées</h3>
              <div className="border border-[#E2E8DF] rounded-[10px] divide-y divide-[#E2E8DF] text-sm">
                {selectedVisit.items.map((item, idx) => (
                  <div key={idx} className="px-3.5 py-2.5 flex items-center justify-between gap-2">
                    <span>
                      {item.serviceName}{' '}
                      <span className="text-xs text-[#5F7367]">× {item.quantity}</span>
                    </span>
                    <span className="font-mono font-semibold tabular-nums">
                      {formatCurrency(item.lineTotal, currency)}
                    </span>
                  </div>
                ))}
                {selectedVisit.discountType && selectedVisit.discountType !== 'aucune' && (
                  <div className="px-3.5 py-2.5 flex items-center justify-between gap-2 bg-[#E8F5E0]/50 text-xs">
                    <div>
                      <span className="font-semibold text-[#0E5A33]">
                        {DISCOUNT_TYPE_LABELS[selectedVisit.discountType]}
                      </span>
                      {selectedVisit.discountReason && (
                        <span className="block text-[#5F7367]">
                          Motif : {selectedVisit.discountReason}
                        </span>
                      )}
                    </div>
                    <span className="font-mono font-bold text-[#0E5A33] tabular-nums">
                      -{formatCurrency(selectedVisit.discountAmount ?? 0, currency)}
                    </span>
                  </div>
                )}
              </div>
            </div>

            {/* Movement timeline */}
            <div>
              <h3 className="text-xs font-semibold text-[#5F7367] mb-2">
                Historique immuable des mouvements ({selectedVisitMovements.length})
              </h3>
              <div className="border border-[#E2E8DF] rounded-[10px] divide-y divide-[#E2E8DF] text-xs">
                {selectedVisitMovements.map((m) => (
                  <div key={m.id} className="px-3.5 py-2.5 flex items-center justify-between gap-3">
                    <div>
                      <span className="font-semibold text-[#14281D] capitalize">{m.type}</span>
                      <span className="text-[#5F7367]"> · par {m.agentName}</span>
                      {m.reason && <div className="text-[#5F7367] mt-0.5">Motif : {m.reason}</div>}
                    </div>
                    <div className="text-right shrink-0">
                      <div
                        className={`font-mono font-bold tabular-nums ${
                          m.deltaPresent > 0 ? 'text-[#16A34A]' : 'text-[#DC2626]'
                        }`}
                      >
                        {m.deltaPresent > 0 ? `+${m.deltaPresent}` : m.deltaPresent} pers.
                      </div>
                      <div className="text-[#5F7367] tabular-nums">{formatDateTime(m.occurredAt, tz)}</div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
