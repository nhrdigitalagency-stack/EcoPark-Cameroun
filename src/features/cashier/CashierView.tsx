import React, { useEffect, useMemo, useState } from 'react';
import {
  Wallet,
  Plus,
  Lock,
  Unlock,
  FileText,
  RotateCcw,
  CheckCircle2,
  XCircle,
  Ban,
  AlertTriangle,
  Search,
} from 'lucide-react';
import { toast } from 'sonner';
import { Modal } from '../../components/ui/Modal';
import { PaymentStatusLabel } from '../../components/ui/StatusIndicator';
import {
  exportReceiptPdf,
  PAYMENT_METHOD_LABELS,
  PAYMENT_PURPOSE_LABELS,
} from '../../lib/exports';
import { formatCurrency, formatDateTime } from '../../lib/format';
import { PERMISSIONS } from '../../lib/permissions';
import { useParkStore } from '../../store/ParkStoreContext';
import type { Payment, PaymentMethod, PaymentPurpose } from '../../types/ecopark';

interface CashierViewProps {
  initialOpenModal?: string;
  initialSearch?: string;
  onClearInitial?: () => void;
  routeSegments?: string[];
  onSubPathChange?: (segments: string[]) => void;
}

export function CashierView({
  initialOpenModal,
  initialSearch,
  onClearInitial,
  routeSegments,
  onSubPathChange,
}: CashierViewProps) {
  const {
    state,
    currentUser,
    activeUserCashSession,
    getCashSessionSummary,
    getVisitFinancials,
    getReservationFinancials,
    openCashSession,
    closeCashSession,
    recordPayment,
    requestRefund,
    approveRefund,
    rejectRefund,
    cancelPayment,
  } = useParkStore();

  const tz = state.settings.timezone;
  const currency = state.settings.currency;

  const [openModal, setOpenModal] = useState(() => routeSegments?.[0] === 'ouverture');
  const [closeModal, setCloseModal] = useState(() => routeSegments?.[0] === 'cloture');
  const [payModal, setPayModal] = useState(() => routeSegments?.[0] === 'encaissement');
  const [refundTarget, setRefundTarget] = useState<Payment | null>(() => {
    if (routeSegments?.[0] === 'remboursement' && routeSegments[1]) {
      return state.payments.find((p) => p.ref === routeSegments[1]) ?? null;
    }
    return null;
  });
  const [cancelTarget, setCancelTarget] = useState<Payment | null>(() => {
    if (routeSegments?.[0] === 'annulation' && routeSegments[1]) {
      return state.payments.find((p) => p.ref === routeSegments[1]) ?? null;
    }
    return null;
  });
  const [rejectTarget, setRejectTarget] = useState<Payment | null>(() => {
    if (routeSegments?.[0] === 'rejet' && routeSegments[1]) {
      return state.payments.find((p) => p.ref === routeSegments[1]) ?? null;
    }
    return null;
  });
  const [ledgerQuery, setLedgerQuery] = useState(
    initialOpenModal ? '' : (initialSearch ?? '')
  );
  const [methodFilter, setMethodFilter] = useState<string>('all');



  // Forms
  const [openingFloat, setOpeningFloat] = useState(30000);
  const [countedCash, setCountedCash] = useState(0);
  const [varianceReason, setVarianceReason] = useState('');

  const [targetType, setTargetType] = useState<'visit' | 'reservation' | 'service'>('visit');
  const [targetId, setTargetId] = useState('');
  const [purpose, setPurpose] = useState<PaymentPurpose>('paiement_complet');
  const [method, setMethod] = useState<PaymentMethod>(
    () => state.settings.activePaymentMethods[0] ?? 'especes'
  );
  const [amount, setAmount] = useState(0);
  const [providerRef, setProviderRef] = useState('');
  const [payNotes, setPayNotes] = useState('');

  const activeServices = useMemo(() => state.services.filter((s) => s.isActive), [state.services]);

  useEffect(() => {
    if (
      state.settings.activePaymentMethods.length > 0 &&
      !state.settings.activePaymentMethods.includes(method)
    ) {
      setMethod(state.settings.activePaymentMethods[0]);
    }
  }, [state.settings.activePaymentMethods, method]);

  const [refundAmount, setRefundAmount] = useState(0);
  const [refundReason, setRefundReason] = useState('');
  const [cancelReason, setCancelReason] = useState('');
  const [rejectReason, setRejectReason] = useState('');

  const activeSummary = activeUserCashSession
    ? getCashSessionSummary(activeUserCashSession.id)
    : null;

  const pendingRefunds = useMemo(
    () => state.payments.filter((p) => p.status === 'en_attente_autorisation'),
    [state.payments]
  );

  // Visible payments: own for cashier, all for responsable/admin
  const visiblePayments = useMemo(() => {
    if (!currentUser) return [];
    const base =
      currentUser.roles.includes('admin') || currentUser.roles.includes('responsable')
        ? state.payments
        : state.payments.filter((p) => p.agentId === currentUser.id);
    const q = ledgerQuery.trim().toLowerCase();
    return base.filter((p) => {
      if (methodFilter !== 'all' && p.method !== methodFilter) return false;
      if (!q) return true;
      return (
        p.ref.toLowerCase().includes(q) ||
        p.receiptRef.toLowerCase().includes(q) ||
        p.linkedLabel.toLowerCase().includes(q) ||
        p.providerReference.toLowerCase().includes(q) ||
        p.agentName.toLowerCase().includes(q)
      );
    });
  }, [state.payments, currentUser, ledgerQuery, methodFilter]);

  // Selectable unpaid visits / reservations
  const visitsWithBalance = useMemo(
    () =>
      state.visits.map((v) => ({
        visit: v,
        fin: getVisitFinancials(v.id),
      })),
    [state.visits, getVisitFinancials]
  );

  const reservationsWithBalance = useMemo(
    () =>
      state.reservations
        .filter((r) => !['annulee', 'non_honoree'].includes(r.status))
        .map((r) => ({
          res: r,
          fin: getReservationFinancials(r.id),
        })),
    [state.reservations, getReservationFinancials]
  );

  const selectedTargetBalance = useMemo(() => {
    if (!targetId) return null;
    if (targetType === 'visit') {
      return getVisitFinancials(targetId);
    }
    if (targetType === 'reservation') {
      return getReservationFinancials(targetId);
    }
    const srv = state.services.find((s) => s.id === targetId);
    return srv
      ? { expected: srv.unitPrice, paidNet: 0, deposits: 0, refunded: 0, balanceDue: srv.unitPrice }
      : null;
  }, [targetType, targetId, getVisitFinancials, getReservationFinancials, state.services]);

  // Visible cash sessions: own for cashier, all for admin/responsable
  const visibleCashSessions = useMemo(() => {
    if (!currentUser) return [];
    if (currentUser.roles.includes('admin') || currentUser.roles.includes('responsable')) {
      return state.cashSessions;
    }
    return state.cashSessions.filter((s) => s.agentId === currentUser.id);
  }, [state.cashSessions, currentUser]);

  // Handle cross-module deep link from VisitorsView / ReservationsView / Global Search
  useEffect(() => {
    if (initialOpenModal === 'pay-visit' && initialSearch) {
      const targetVisit = state.visits.find((v) => v.id === initialSearch);
      if (targetVisit) {
        if (!activeUserCashSession) {
          toast.info('Ouvrez d’abord votre session de caisse pour encaisser ce dossier.');
          setOpenModal(true);
        } else {
          const fin = getVisitFinancials(targetVisit.id);
          setTargetType('visit');
          setTargetId(targetVisit.id);
          setAmount(fin.balanceDue);
          setPurpose(fin.paidNet > 0 ? 'solde' : 'paiement_complet');
          setProviderRef('');
          setPayNotes('');
          setPayModal(true);
        }
      }
      onClearInitial?.();
      return;
    }
    if (initialOpenModal === 'pay-reservation' && initialSearch) {
      const targetRes = state.reservations.find((r) => r.id === initialSearch);
      if (targetRes) {
        if (!activeUserCashSession) {
          toast.info('Ouvrez d’abord votre session de caisse pour encaisser cette réservation.');
          setOpenModal(true);
        } else {
          const fin = getReservationFinancials(targetRes.id);
          setTargetType('reservation');
          setTargetId(targetRes.id);
          setAmount(fin.balanceDue);
          setPurpose(fin.paidNet > 0 ? 'solde' : targetRes.depositExpected > 0 ? 'acompte' : 'paiement_complet');
          setProviderRef('');
          setPayNotes('');
          setPayModal(true);
        }
      }
      onClearInitial?.();
      return;
    }
    if (initialSearch) {
      setLedgerQuery(initialSearch);
      onClearInitial?.();
    }
  }, [
    initialOpenModal,
    initialSearch,
    activeUserCashSession,
    state.visits,
    state.reservations,
    getVisitFinancials,
    getReservationFinancials,
    onClearInitial,
  ]);

  const openNewPaymentModal = () => {
    const firstUnpaidVisit = visitsWithBalance.find((x) => x.fin.balanceDue > 0);
    const firstUnpaidRes = reservationsWithBalance.find((x) => x.fin.balanceDue > 0);
    if (firstUnpaidVisit) {
      setTargetType('visit');
      setTargetId(firstUnpaidVisit.visit.id);
      setAmount(firstUnpaidVisit.fin.balanceDue);
    } else if (firstUnpaidRes) {
      setTargetType('reservation');
      setTargetId(firstUnpaidRes.res.id);
      setAmount(firstUnpaidRes.fin.balanceDue);
    } else if (activeServices[0]) {
      setTargetType('service');
      setTargetId(activeServices[0].id);
      setAmount(activeServices[0].unitPrice);
    } else {
      setTargetType('visit');
      setTargetId('');
      setAmount(0);
    }
    setProviderRef('');
    setPayNotes('');
    setPayModal(true);
  };

  const handleOpenSession = (e: React.FormEvent) => {
    e.preventDefault();
    const res = openCashSession(openingFloat);
    if (!res.ok) {
      toast.error(res.message);
      return;
    }
    toast.success(res.message);
    setOpenModal(false);
  };

  const handleCloseSession = (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeUserCashSession) return;
    const res = closeCashSession(activeUserCashSession.id, countedCash, varianceReason);
    if (!res.ok) {
      toast.error(res.message);
      return;
    }
    toast.success(res.message);
    setCloseModal(false);
    setVarianceReason('');
  };

  const handleRecordPayment = (e: React.FormEvent) => {
    e.preventDefault();
    const res = recordPayment({
      targetType,
      targetId,
      purpose,
      method,
      amount,
      providerReference: providerRef,
      notes: payNotes,
    });
    if (!res.ok) {
      toast.error(res.message);
      return;
    }
    toast.success(res.message);
    setPayModal(false);
    if (res.data) {
      exportReceiptPdf(res.data, state.settings);
    }
  };

  const handleRequestRefund = (e: React.FormEvent) => {
    e.preventDefault();
    if (!refundTarget) return;
    const res = requestRefund(refundTarget.id, refundAmount, refundReason);
    if (!res.ok) {
      toast.error(res.message);
      return;
    }
    toast.success(res.message);
    setRefundTarget(null);
    setRefundReason('');
  };

  const handleCancelPayment = (e: React.FormEvent) => {
    e.preventDefault();
    if (!cancelTarget) return;
    const res = cancelPayment(cancelTarget.id, cancelReason);
    if (!res.ok) {
      toast.error(res.message);
      return;
    }
    toast.success(res.message);
    setCancelTarget(null);
    setCancelReason('');
  };

  const handleRejectRefund = (e: React.FormEvent) => {
    e.preventDefault();
    if (!rejectTarget) return;
    const res = rejectRefund(rejectTarget.id, rejectReason);
    if (!res.ok) {
      toast.error(res.message);
      return;
    }
    toast.success(res.message);
    setRejectTarget(null);
    setRejectReason('');
  };

  const previewVariance = activeSummary ? countedCash - activeSummary.expectedCash : 0;

  return (
    <div className="space-y-6">
      {/* Active Cash Session Banner */}
      <section className="bg-white rounded-[12px] border border-[#E2E8DF] p-6">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-5">
          <div>
            <div className="flex items-center gap-2 text-xs font-medium text-[#5F7367]">
              <span>Session de caisse personnelle</span>
              {activeUserCashSession && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono font-semibold text-[#0E5A33]">
                    {activeUserCashSession.ref}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>Ouverte le {formatDateTime(activeUserCashSession.openedAt, tz)}</span>
                </>
              )}
            </div>

            {activeUserCashSession && activeSummary ? (
              <div className="mt-3 grid grid-cols-2 sm:grid-cols-4 gap-4">
                <div>
                  <div className="text-xs text-[#5F7367]">Fond initial</div>
                  <div className="text-lg font-bold font-mono tabular-nums text-[#14281D]">
                    {formatCurrency(activeUserCashSession.openingFloat, currency)}
                  </div>
                </div>
                <div>
                  <div className="text-xs text-[#5F7367]">Espèces théoriques</div>
                  <div className="text-lg font-bold font-mono tabular-nums text-[#0E5A33]">
                    {formatCurrency(activeSummary.expectedCash, currency)}
                  </div>
                </div>
                <div>
                  <div className="text-xs text-[#5F7367]">Mobile Money / Carte / Vir.</div>
                  <div className="text-lg font-bold font-mono tabular-nums text-[#14281D]">
                    {formatCurrency(
                      activeSummary.mobileMoneyIn + activeSummary.cardIn + activeSummary.transferIn,
                      currency
                    )}
                  </div>
                </div>
                <div>
                  <div className="text-xs text-[#5F7367]">Total net session</div>
                  <div className="text-lg font-bold font-mono tabular-nums text-[#16A34A]">
                    {formatCurrency(activeSummary.totalNet, currency)}
                  </div>
                </div>
              </div>
            ) : (
              <p className="mt-2 text-sm text-[#5F7367]">
                Aucune session de caisse ouverte sur votre compte ({currentUser?.fullName}).
                {PERMISSIONS.canOperateCash(currentUser)
                  ? ' Ouvrez une session pour encaisser des paiements.'
                  : ' Mode consultation et validation.'}
              </p>
            )}
          </div>

          {PERMISSIONS.canOperateCash(currentUser) && (
            <div className="flex flex-wrap items-center gap-2.5 shrink-0">
              {activeUserCashSession ? (
                <>
                  <button
                    type="button"
                    onClick={openNewPaymentModal}
                    className="min-h-[44px] px-4 py-2.5 rounded-[10px] bg-[#0E5A33] hover:bg-[#0A3F25] text-white text-sm font-semibold inline-flex items-center gap-2 cursor-pointer whitespace-nowrap"
                  >
                    <Plus className="w-4 h-4" />
                    <span>Encaisser</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setCountedCash(activeSummary?.expectedCash ?? 0);
                      setCloseModal(true);
                    }}
                    className="min-h-[44px] px-4 py-2.5 rounded-[10px] border border-[#14281D] text-[#14281D] hover:bg-[#F5F7F3] text-sm font-semibold inline-flex items-center gap-2 cursor-pointer whitespace-nowrap"
                  >
                    <Lock className="w-4 h-4" />
                    <span>Clôturer la caisse</span>
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  onClick={() => setOpenModal(true)}
                  className="min-h-[44px] px-5 py-2.5 rounded-[10px] bg-[#0E5A33] hover:bg-[#0A3F25] text-white text-sm font-semibold inline-flex items-center gap-2 cursor-pointer whitespace-nowrap"
                >
                  <Unlock className="w-4 h-4" />
                  <span>Ouvrir ma caisse</span>
                </button>
              )}
            </div>
          )}
        </div>
      </section>

      {/* Refund Approval Queue (Responsable / Admin) */}
      {pendingRefunds.length > 0 && (
        <section className="bg-white rounded-[12px] border border-[#D97706]/40 p-5 space-y-3">
          <div className="flex items-center gap-2 text-sm font-bold text-[#B45309]">
            <AlertTriangle className="w-4 h-4" />
            <span>
              Demandes de remboursement en attente d’autorisation ({pendingRefunds.length})
            </span>
          </div>
          <div className="divide-y divide-[#E2E8DF]">
            {pendingRefunds.map((rf) => {
              const isSelf = rf.requestedBy === currentUser?.id;
              return (
                <div
                  key={rf.id}
                  className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-sm"
                >
                  <div>
                    <div className="font-semibold text-[#14281D]">
                      <span className="font-mono text-xs text-[#0E5A33] mr-2">{rf.ref}</span>
                      {rf.linkedLabel}
                    </div>
                    <div className="text-xs text-[#5F7367] mt-0.5">
                      Demandé par {rf.requestedByName} · Motif : <strong>{rf.reason}</strong>
                    </div>
                  </div>
                  <div className="flex items-center gap-2.5 shrink-0">
                    <span className="font-mono font-bold text-[#DC2626] tabular-nums">
                      -{formatCurrency(rf.amount, rf.currency)}
                    </span>
                    {PERMISSIONS.canApproveRefund(currentUser) && (
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          disabled={isSelf}
                          title={
                            isSelf
                              ? 'Auto-approbation interdite (R7) : un autre responsable doit valider.'
                              : 'Approuver le remboursement'
                          }
                          onClick={() => {
                            const res = approveRefund(rf.id);
                            if (!res.ok) toast.error(res.message);
                            else toast.success(res.message);
                          }}
                          className="min-h-[36px] px-3 rounded-[8px] bg-[#16A34A] hover:bg-[#15803D] disabled:opacity-40 text-white text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>Approuver</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setRejectTarget(rf)}
                          className="min-h-[36px] px-3 rounded-[8px] border border-red-200 text-[#DC2626] hover:bg-red-50 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                        >
                          <XCircle className="w-3.5 h-3.5" />
                          <span>Refuser</span>
                        </button>
                        {isSelf && (
                          <span className="text-[11px] text-[#B45309]">
                            Règle R7 : validation requise par un autre responsable
                          </span>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Operations Ledger (Immutable — R12) */}
      <section className="bg-white rounded-[12px] border border-[#E2E8DF] overflow-hidden">
        <div className="px-5 py-4 border-b border-[#E2E8DF] space-y-3">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-bold text-[#14281D]">Journal des paiements et reçus</h2>
              <p className="text-xs text-[#5F7367]">
                Aucune suppression financière définitive : remboursement ou écriture d’annulation motivée uniquement.
              </p>
            </div>
            <span className="text-xs font-mono text-[#5F7367]">{visiblePayments.length} op.</span>
          </div>
          <div className="flex flex-col sm:flex-row gap-2.5">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-[#5F7367] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="search"
                value={ledgerQuery}
                onChange={(e) => setLedgerQuery(e.target.value)}
                placeholder="Filtrer par PAY-, REC-, visiteur ou réf. Mobile Money / TPE…"
                className="w-full min-h-[38px] pl-9 pr-3 rounded-[8px] border border-[#E2E8DF] text-xs"
              />
            </div>
            <select
              aria-label="Filtrer par moyen de règlement"
              value={methodFilter}
              onChange={(e) => setMethodFilter(e.target.value)}
              className="min-h-[38px] px-3 rounded-[8px] border border-[#E2E8DF] text-xs bg-white"
            >
              <option value="all">Tous les moyens</option>
              {Object.entries(PAYMENT_METHOD_LABELS).map(([k, label]) => (
                <option key={k} value={k}>
                  {label}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[#E2E8DF] bg-[#F5F7F3]/70 text-xs font-semibold text-[#5F7367]">
                <th className="py-3 px-4">Réf. / Reçu</th>
                <th className="py-3 px-4">Objet & nature</th>
                <th className="py-3 px-4">Moyen / Réf. opérateur</th>
                <th className="py-3 px-4 text-right">Montant</th>
                <th className="py-3 px-4">Date & agent</th>
                <th className="py-3 px-4">Statut</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E2E8DF] text-sm">
              {visiblePayments.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-8 px-4 text-center text-xs text-[#5F7367]">
                    Aucun paiement enregistré pour ces critères.
                  </td>
                </tr>
              ) : (
                visiblePayments.map((p) => {
                  const isCredit = p.kind === 'encaissement';
                return (
                  <tr key={p.id} className="hover:bg-[#F5F7F3]/60 transition-colors">
                    <td className="py-3.5 px-4 font-mono text-xs whitespace-nowrap">
                      <div className="font-semibold text-[#0E5A33]">{p.ref}</div>
                      <div className="text-[#5F7367]">{p.receiptRef}</div>
                    </td>
                    <td className="py-3.5 px-4">
                      <div className="font-medium text-[#14281D]">{p.linkedLabel}</div>
                      <div className="text-xs text-[#5F7367]">
                        {p.kind === 'encaissement'
                          ? PAYMENT_PURPOSE_LABELS[p.purpose]
                          : p.kind === 'remboursement'
                          ? `Remboursement — ${p.reason}`
                          : `Annulation — ${p.reason}`}
                      </div>
                    </td>
                    <td className="py-3.5 px-4 text-xs">
                      <div className="font-medium text-[#14281D]">{PAYMENT_METHOD_LABELS[p.method]}</div>
                      {p.providerReference && (
                        <div className="font-mono text-[#5F7367]">{p.providerReference}</div>
                      )}
                    </td>
                    <td
                      className={`py-3.5 px-4 text-right font-mono font-bold tabular-nums whitespace-nowrap ${
                        isCredit ? 'text-[#0E5A33]' : 'text-[#DC2626]'
                      }`}
                    >
                      {isCredit ? '+' : '-'}
                      {formatCurrency(p.amount, p.currency)}
                    </td>
                    <td className="py-3.5 px-4 text-xs text-[#5F7367] whitespace-nowrap">
                      <div className="tabular-nums">{formatDateTime(p.paidAt, tz)}</div>
                      <div>{p.agentName}</div>
                    </td>
                    <td className="py-3.5 px-4">
                      <PaymentStatusLabel status={p.status} />
                    </td>
                    <td className="py-3.5 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => exportReceiptPdf(p, state.settings)}
                          className="px-2.5 py-1.5 rounded-[8px] border border-[#E2E8DF] hover:bg-[#F5F7F3] text-xs font-semibold text-[#14281D] inline-flex items-center gap-1 cursor-pointer"
                        >
                          <FileText className="w-3.5 h-3.5" />
                          <span>Reçu</span>
                        </button>
                        {isCredit && p.status === 'valide' && PERMISSIONS.canRequestRefund(currentUser) && (
                          <button
                            type="button"
                            onClick={() => {
                              setRefundTarget(p);
                              setRefundAmount(p.amount);
                              setRefundReason('');
                            }}
                            className="px-2.5 py-1.5 rounded-[8px] border border-amber-200 text-[#B45309] hover:bg-amber-50 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                          >
                            <RotateCcw className="w-3.5 h-3.5" />
                            <span>Remb.</span>
                          </button>
                        )}
                        {isCredit && p.status === 'valide' && PERMISSIONS.canApproveRefund(currentUser) && (
                          <button
                            type="button"
                            onClick={() => {
                              setCancelTarget(p);
                              setCancelReason('');
                            }}
                            className="px-2.5 py-1.5 rounded-[8px] border border-red-200 text-[#DC2626] hover:bg-red-50 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Ban className="w-3.5 h-3.5" />
                            <span>Annuler</span>
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Cash Sessions History */}
      <section className="bg-white rounded-[12px] border border-[#E2E8DF] overflow-hidden">
        <div className="px-5 py-4 border-b border-[#E2E8DF]">
          <h2 className="text-base font-bold text-[#14281D]">Historique des sessions de caisse</h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[#E2E8DF] bg-[#F5F7F3]/70 text-xs font-semibold text-[#5F7367]">
                <th className="py-3 px-4">Réf.</th>
                <th className="py-3 px-4">Caissier</th>
                <th className="py-3 px-4">Ouverture / Clôture</th>
                <th className="py-3 px-4 text-right">Fond initial</th>
                <th className="py-3 px-4 text-right">Théorique</th>
                <th className="py-3 px-4 text-right">Compté</th>
                <th className="py-3 px-4 text-right">Écart</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E2E8DF] text-xs">
              {visibleCashSessions.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-8 px-4 text-center text-xs text-[#5F7367]">
                    Aucune session de caisse enregistrée pour le moment.
                  </td>
                </tr>
              ) : (
                visibleCashSessions.map((s) => (
                  <tr key={s.id} className="hover:bg-[#F5F7F3]/50">
                    <td className="py-3 px-4 font-mono font-semibold text-[#0E5A33]">{s.ref}</td>
                    <td className="py-3 px-4 font-medium text-[#14281D]">{s.agentName}</td>
                    <td className="py-3 px-4 text-[#5F7367] tabular-nums">
                      <div>Ouv. : {formatDateTime(s.openedAt, tz)}</div>
                      <div>Clôt. : {s.closedAt ? formatDateTime(s.closedAt, tz) : 'En cours'}</div>
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums">
                      {formatCurrency(s.openingFloat, currency)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums">
                      {s.expectedCash !== null ? formatCurrency(s.expectedCash, currency) : '—'}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums">
                      {s.countedCash !== null ? formatCurrency(s.countedCash, currency) : '—'}
                    </td>
                    <td
                      className={`py-3 px-4 text-right font-mono font-bold tabular-nums ${
                        s.variance === null
                          ? 'text-[#5F7367]'
                          : Math.abs(s.variance) > state.settings.cashVarianceThreshold
                          ? 'text-[#DC2626]'
                          : s.variance === 0
                          ? 'text-[#16A34A]'
                          : 'text-[#D97706]'
                      }`}
                    >
                      {s.variance !== null ? formatCurrency(s.variance, currency) : 'Ouverte'}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* OPEN CASH SESSION MODAL */}
      <Modal
        open={openModal}
        onClose={() => setOpenModal(false)}
        title="Ouvrir une session de caisse"
        subtitle="Une seule session ouverte autorisée par agent (règle R8)."
        maxWidthClass="max-w-md"
      >
        <form onSubmit={handleOpenSession} className="space-y-4">
          <div>
            <label htmlFor="opening-float" className="block text-xs font-semibold text-[#14281D] mb-1">
              Fond de caisse espèces initial ({currency})
            </label>
            <input
              id="opening-float"
              type="number"
              min={0}
              step={500}
              required
              value={openingFloat}
              onChange={(e) => setOpeningFloat(Math.max(0, parseInt(e.target.value || '0', 10)))}
              className="w-full min-h-[44px] px-3.5 rounded-[10px] border border-[#E2E8DF] font-mono text-base"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setOpenModal(false)}
              className="min-h-[42px] px-4 rounded-[10px] border border-[#E2E8DF] text-sm font-semibold text-[#5F7367] cursor-pointer"
            >
              Annuler
            </button>
            <button
              type="submit"
              className="min-h-[42px] px-5 rounded-[10px] bg-[#0E5A33] text-white text-sm font-semibold cursor-pointer"
            >
              Ouvrir la caisse
            </button>
          </div>
        </form>
      </Modal>

      {/* CLOSE CASH SESSION MODAL */}
      <Modal
        open={closeModal}
        onClose={() => setCloseModal(false)}
        title={`Clôturer la session ${activeUserCashSession?.ref ?? ''}`}
        subtitle="Vérifiez le montant espèces physique en caisse par rapport au montant théorique."
        maxWidthClass="max-w-md"
      >
        {activeSummary && (
          <form onSubmit={handleCloseSession} className="space-y-4">
            <div className="p-4 rounded-[10px] bg-[#F5F7F3] space-y-1.5 text-xs">
              <div className="flex justify-between">
                <span className="text-[#5F7367]">Fond initial</span>
                <span className="font-mono font-semibold">
                  {formatCurrency(activeUserCashSession?.openingFloat ?? 0, currency)}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#5F7367]">Espèces encaissées</span>
                <span className="font-mono font-semibold text-[#16A34A]">
                  +{formatCurrency(activeSummary.cashIn, currency)}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#5F7367]">Espèces remboursées / annulées</span>
                <span className="font-mono font-semibold text-[#DC2626]">
                  -{formatCurrency(activeSummary.cashRefunds, currency)}
                </span>
              </div>
              <div className="flex justify-between pt-2 border-t border-[#E2E8DF] text-sm font-bold text-[#0E5A33]">
                <span>Espèces théoriques</span>
                <span className="font-mono">{formatCurrency(activeSummary.expectedCash, currency)}</span>
              </div>
            </div>

            <div>
              <label htmlFor="counted-cash" className="block text-xs font-semibold text-[#14281D] mb-1">
                Montant espèces réellement compté ({currency}) *
              </label>
              <input
                id="counted-cash"
                type="number"
                min={0}
                required
                value={countedCash}
                onChange={(e) => setCountedCash(Math.max(0, parseInt(e.target.value || '0', 10)))}
                className="w-full min-h-[44px] px-3.5 rounded-[10px] border border-[#E2E8DF] font-mono text-base"
              />
            </div>

            <div className="flex items-center justify-between text-sm px-3 py-2.5 rounded-[10px] bg-[#F5F7F3]">
              <span className="font-medium text-[#5F7367]">Écart constaté</span>
              <span
                className={`font-mono font-bold ${
                  previewVariance === 0
                    ? 'text-[#16A34A]'
                    : Math.abs(previewVariance) > state.settings.cashVarianceThreshold
                    ? 'text-[#DC2626]'
                    : 'text-[#D97706]'
                }`}
              >
                {previewVariance > 0 ? '+' : ''}
                {formatCurrency(previewVariance, currency)}
              </span>
            </div>

            {Math.abs(previewVariance) > state.settings.cashVarianceThreshold && (
              <div>
                <label htmlFor="var-reason" className="block text-xs font-semibold text-[#DC2626] mb-1">
                  Écart supérieur au seuil ({formatCurrency(state.settings.cashVarianceThreshold, currency)}) — Motif obligatoire *
                </label>
                <textarea
                  id="var-reason"
                  rows={2}
                  required
                  value={varianceReason}
                  onChange={(e) => setVarianceReason(e.target.value)}
                  placeholder="Expliquez l’origine de l’écart (alerte transmise aux responsables)…"
                  className="w-full px-3 py-2 rounded-[10px] border border-red-300 text-sm"
                />
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setCloseModal(false)}
                className="min-h-[42px] px-4 rounded-[10px] border border-[#E2E8DF] text-sm font-semibold text-[#5F7367] cursor-pointer"
              >
                Annuler
              </button>
              <button
                type="submit"
                className="min-h-[42px] px-5 rounded-[10px] bg-[#14281D] text-white text-sm font-semibold cursor-pointer"
              >
                Confirmer la clôture
              </button>
            </div>
          </form>
        )}
      </Modal>

      {/* RECORD PAYMENT MODAL */}
      <Modal
        open={payModal}
        onClose={() => setPayModal(false)}
        title="Enregistrer un encaissement"
        subtitle="Génère une référence PAY-, un reçu PDF REC- et bloque tout sur-paiement (règle R6)."
        maxWidthClass="max-w-lg"
      >
        <form onSubmit={handleRecordPayment} className="space-y-4">
          <div className="grid grid-cols-3 gap-1.5 p-1 rounded-[10px] bg-[#F5F7F3] border border-[#E2E8DF]">
            {(['visit', 'reservation', 'service'] as const).map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => {
                  setTargetType(t);
                  if (t === 'visit') {
                    const first = visitsWithBalance.find((x) => x.fin.balanceDue > 0) ?? visitsWithBalance[0];
                    setTargetId(first?.visit.id ?? '');
                    setAmount(first?.fin.balanceDue ?? 0);
                  } else if (t === 'reservation') {
                    const first =
                      reservationsWithBalance.find((x) => x.fin.balanceDue > 0) ??
                      reservationsWithBalance[0];
                    setTargetId(first?.res.id ?? '');
                    setAmount(first?.fin.balanceDue ?? 0);
                  } else {
                    const first = activeServices[0];
                    setTargetId(first?.id ?? '');
                    setAmount(first?.unitPrice ?? 0);
                  }
                }}
                className={`min-h-[36px] rounded-[8px] text-xs font-semibold cursor-pointer ${
                  targetType === t ? 'bg-white text-[#0E5A33] shadow-xs' : 'text-[#5F7367]'
                }`}
              >
                {t === 'visit' ? 'Visite' : t === 'reservation' ? 'Réservation' : 'Prestation'}
              </button>
            ))}
          </div>

          <div>
            <label htmlFor="pay-target" className="block text-xs font-semibold text-[#14281D] mb-1">
              Dossier à encaisser *
            </label>
            <select
              id="pay-target"
              required
              value={targetId}
              onChange={(e) => {
                const id = e.target.value;
                setTargetId(id);
                if (targetType === 'visit') {
                  const found = visitsWithBalance.find((x) => x.visit.id === id);
                  if (found) setAmount(found.fin.balanceDue);
                } else if (targetType === 'reservation') {
                  const found = reservationsWithBalance.find((x) => x.res.id === id);
                  if (found) setAmount(found.fin.balanceDue);
                } else {
                  const found = activeServices.find((x) => x.id === id);
                  if (found) setAmount(found.unitPrice);
                }
              }}
              className="w-full min-h-[42px] px-3 rounded-[10px] border border-[#E2E8DF] text-sm bg-white"
            >
              {targetType === 'visit' &&
                (visitsWithBalance.length === 0 ? (
                  <option value="" disabled>
                    Aucune visite disponible
                  </option>
                ) : (
                  visitsWithBalance.map(({ visit, fin }) => (
                    <option key={visit.id} value={visit.id}>
                      {visit.ref} — {visit.customerName} (Reste dû : {formatCurrency(fin.balanceDue, currency)})
                    </option>
                  ))
                ))}
              {targetType === 'reservation' &&
                (reservationsWithBalance.length === 0 ? (
                  <option value="" disabled>
                    Aucune réservation disponible
                  </option>
                ) : (
                  reservationsWithBalance.map(({ res, fin }) => (
                    <option key={res.id} value={res.id}>
                      {res.ref} — {res.customerName} (Reste dû : {formatCurrency(fin.balanceDue, currency)})
                    </option>
                  ))
                ))}
              {targetType === 'service' &&
                (activeServices.length === 0 ? (
                  <option value="" disabled>
                    Aucune prestation active configurée
                  </option>
                ) : (
                  activeServices.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.code} — {s.name} ({formatCurrency(s.unitPrice, currency)})
                    </option>
                  ))
                ))}
            </select>
          </div>

          {selectedTargetBalance && (
            <div className="p-3 rounded-[10px] bg-[#F5F7F3] flex items-center justify-between text-xs">
              <span>Prévu : {formatCurrency(selectedTargetBalance.expected, currency)}</span>
              <span>Déjà encaissé : {formatCurrency(selectedTargetBalance.paidNet, currency)}</span>
              <span className="font-bold text-[#0E5A33]">
                Reste dû : {formatCurrency(selectedTargetBalance.balanceDue, currency)}
              </span>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="pay-purpose" className="block text-xs font-semibold text-[#14281D] mb-1">
                Nature
              </label>
              <select
                id="pay-purpose"
                value={purpose}
                onChange={(e) => setPurpose(e.target.value as PaymentPurpose)}
                className="w-full min-h-[42px] px-3 rounded-[10px] border border-[#E2E8DF] text-sm bg-white"
              >
                <option value="paiement_complet">Paiement complet</option>
                <option value="acompte">Acompte</option>
                <option value="solde">Solde</option>
                <option value="autre">Autre</option>
              </select>
            </div>
            <div>
              <label htmlFor="pay-method" className="block text-xs font-semibold text-[#14281D] mb-1">
                Moyen de règlement
              </label>
              <select
                id="pay-method"
                value={method}
                onChange={(e) => setMethod(e.target.value as PaymentMethod)}
                className="w-full min-h-[42px] px-3 rounded-[10px] border border-[#E2E8DF] text-sm bg-white"
              >
                {state.settings.activePaymentMethods.map((m) => (
                  <option key={m} value={m}>
                    {PAYMENT_METHOD_LABELS[m]}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="pay-amount" className="block text-xs font-semibold text-[#14281D] mb-1">
                Montant encaissé ({currency}) *
              </label>
              <input
                id="pay-amount"
                type="number"
                min={1}
                required
                value={amount}
                onChange={(e) => setAmount(Math.max(0, parseInt(e.target.value || '0', 10)))}
                className="w-full min-h-[44px] px-3 rounded-[10px] border border-[#E2E8DF] font-mono text-base font-bold"
              />
            </div>
            {method !== 'especes' && (
              <div>
                <label htmlFor="pay-ref" className="block text-xs font-semibold text-[#14281D] mb-1">
                  N° transaction opérateur / TPE *
                </label>
                <input
                  id="pay-ref"
                  type="text"
                  required
                  value={providerRef}
                  onChange={(e) => setProviderRef(e.target.value)}
                  placeholder="Référence de transaction opérateur"
                  className="w-full min-h-[44px] px-3 rounded-[10px] border border-[#E2E8DF] font-mono text-sm"
                />
              </div>
            )}
          </div>

          <div>
            <label htmlFor="pay-notes" className="block text-xs font-semibold text-[#14281D] mb-1">
              Notes de caisse (optionnel)
            </label>
            <input
              id="pay-notes"
              type="text"
              value={payNotes}
              onChange={(e) => setPayNotes(e.target.value)}
              placeholder="Note interne sur le règlement (optionnel)"
              className="w-full min-h-[40px] px-3 rounded-[10px] border border-[#E2E8DF] text-sm"
            />
          </div>

          <div className="flex justify-end gap-2 pt-3 border-t border-[#E2E8DF]">
            <button
              type="button"
              onClick={() => setPayModal(false)}
              className="min-h-[42px] px-4 rounded-[10px] border border-[#E2E8DF] text-sm font-semibold text-[#5F7367] cursor-pointer"
            >
              Annuler
            </button>
            <button
              type="submit"
              disabled={!targetId}
              className="min-h-[42px] px-5 rounded-[10px] bg-[#0E5A33] hover:bg-[#0A3F25] disabled:opacity-40 text-white text-sm font-semibold cursor-pointer"
            >
              Valider et télécharger le reçu
            </button>
          </div>
        </form>
      </Modal>

      {/* REQUEST REFUND MODAL */}
      <Modal
        open={Boolean(refundTarget)}
        onClose={() => setRefundTarget(null)}
        title={`Demander un remboursement (${refundTarget?.ref ?? ''})`}
        subtitle="Le remboursement sera comptabilisé uniquement après approbation par un responsable ou administrateur différent du demandeur."
        maxWidthClass="max-w-md"
      >
        {refundTarget && (
          <form onSubmit={handleRequestRefund} className="space-y-4">
            <div>
              <label htmlFor="rf-amt" className="block text-xs font-semibold text-[#14281D] mb-1">
                Montant à rembourser (max {formatCurrency(refundTarget.amount, refundTarget.currency)})
              </label>
              <input
                id="rf-amt"
                type="number"
                min={1}
                max={refundTarget.amount}
                required
                value={refundAmount}
                onChange={(e) => setRefundAmount(Math.max(1, parseInt(e.target.value || '1', 10)))}
                className="w-full min-h-[42px] px-3 rounded-[10px] border border-[#E2E8DF] font-mono text-sm"
              />
            </div>
            <div>
              <label htmlFor="rf-reason" className="block text-xs font-semibold text-[#14281D] mb-1">
                Motif obligatoire *
              </label>
              <textarea
                id="rf-reason"
                rows={3}
                required
                value={refundReason}
                onChange={(e) => setRefundReason(e.target.value)}
                placeholder="Motif du remboursement"
                className="w-full px-3 py-2 rounded-[10px] border border-[#E2E8DF] text-sm"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setRefundTarget(null)}
                className="min-h-[40px] px-4 rounded-[10px] border border-[#E2E8DF] text-xs font-semibold text-[#5F7367] cursor-pointer"
              >
                Fermer
              </button>
              <button
                type="submit"
                className="min-h-[40px] px-4 rounded-[10px] bg-[#D97706] text-white text-xs font-semibold cursor-pointer"
              >
                Soumettre pour autorisation
              </button>
            </div>
          </form>
        )}
      </Modal>

      {/* CANCEL PAYMENT MODAL */}
      <Modal
        open={Boolean(cancelTarget)}
        onClose={() => setCancelTarget(null)}
        title={`Annuler le paiement ${cancelTarget?.ref ?? ''}`}
        subtitle="Crée une écriture compensatoire d’annulation sans supprimer la ligne d’origine (règle R12)."
        maxWidthClass="max-w-md"
      >
        <form onSubmit={handleCancelPayment} className="space-y-4">
          <div>
            <label htmlFor="cn-reason" className="block text-xs font-semibold text-[#14281D] mb-1">
              Motif d’annulation obligatoire *
            </label>
            <textarea
              id="cn-reason"
              rows={3}
              required
              value={cancelReason}
              onChange={(e) => setCancelReason(e.target.value)}
              placeholder="Motif de l’annulation"
              className="w-full px-3 py-2 rounded-[10px] border border-red-300 text-sm"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setCancelTarget(null)}
              className="min-h-[40px] px-4 rounded-[10px] border border-[#E2E8DF] text-xs font-semibold text-[#5F7367] cursor-pointer"
            >
              Fermer
            </button>
            <button
              type="submit"
              className="min-h-[40px] px-4 rounded-[10px] bg-[#DC2626] text-white text-xs font-semibold cursor-pointer"
            >
              Émettre l’annulation
            </button>
          </div>
        </form>
      </Modal>

      {/* REJECT REFUND MODAL */}
      <Modal
        open={Boolean(rejectTarget)}
        onClose={() => setRejectTarget(null)}
        title={`Refuser le remboursement ${rejectTarget?.ref ?? ''}`}
        maxWidthClass="max-w-md"
      >
        <form onSubmit={handleRejectRefund} className="space-y-4">
          <div>
            <label htmlFor="rj-reason" className="block text-xs font-semibold text-[#14281D] mb-1">
              Motif du refus *
            </label>
            <textarea
              id="rj-reason"
              rows={2}
              required
              value={rejectReason}
              onChange={(e) => setRejectReason(e.target.value)}
              className="w-full px-3 py-2 rounded-[10px] border border-[#E2E8DF] text-sm"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setRejectTarget(null)}
              className="min-h-[40px] px-4 rounded-[10px] border border-[#E2E8DF] text-xs font-semibold text-[#5F7367] cursor-pointer"
            >
              Annuler
            </button>
            <button
              type="submit"
              className="min-h-[40px] px-4 rounded-[10px] bg-[#DC2626] text-white text-xs font-semibold cursor-pointer"
            >
              Confirmer le refus
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
