import React, { useEffect, useMemo, useState } from 'react';
import QRCode from 'qrcode';
import {
  CalendarDays,
  CheckCircle2,
  Clock,
  Download,
  Mail,
  MapPin,
  Phone,
  Plus,
  QrCode,
  ShieldCheck,
  Trash2,
  Users,
  ArrowLeft,
  Baby,
  CreditCard,
  AlertCircle,
  Copy,
} from 'lucide-react';
import { toast } from 'sonner';
import { exportTicketPdf } from '../../lib/exports';
import { formatCurrency, formatDateOnly, getTodayYmd } from '../../lib/format';
import { useParkStore } from '../../store/ParkStoreContext';
import type { LineItem, Payment, PaymentMethod, Reservation, Ticket } from '../../types/ecopark';

const PUBLIC_SLOTS = [
  'Matin (08:00 – 12:00)',
  'Après-midi (13:00 – 18:00)',
  'Journée complète (08:00 – 18:00)',
];

interface PublicBookingViewProps {
  standalone?: boolean;
  onBackToLogin?: () => void;
  onSubPathChange?: (segments: string[]) => void;
}

export function PublicBookingView({
  standalone = false,
  onBackToLogin,
  onSubPathChange,
}: PublicBookingViewProps) {
  const { state, submitPublicBooking } = useParkStore();
  const [remotePublicServices, setRemotePublicServices] = useState<typeof state.services>([]);
  const [remoteParkMeta, setRemoteParkMeta] = useState<Partial<typeof state.settings> | null>(null);

  useEffect(() => {
    if (!standalone) return;
    let active = true;
    fetch('/api/public/catalog')
      .then((r) => (r.ok ? r.json() : null))
      .then(
        (
          data: {
            ok?: boolean;
            settings?: Partial<typeof state.settings> | null;
            services?: typeof state.services;
          } | null
        ) => {
          if (!active || !data?.ok) return;
          if (data.settings) setRemoteParkMeta(data.settings);
          if (Array.isArray(data.services) && data.services.length > 0) {
            setRemotePublicServices(data.services);
          }
        }
      )
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [standalone]);

  const effectiveSettings = useMemo(
    () => ({ ...state.settings, ...(remoteParkMeta ?? {}) }),
    [state.settings, remoteParkMeta]
  );
  const currency = effectiveSettings.currency;
  const tz = effectiveSettings.timezone;
  const today = getTodayYmd(tz);

  const publicServices = useMemo(() => {
    const localPublic = state.services.filter(
      (s) =>
        s.isActive &&
        ['entree', 'visite_guidee', 'loisir', 'restauration', 'espace'].includes(s.category)
    );
    return localPublic.length > 0 ? localPublic : remotePublicServices;
  }, [state.services, remotePublicServices]);

  const [reservationDate, setReservationDate] = useState(today);
  const [timeSlot, setTimeSlot] = useState(PUBLIC_SLOTS[0]);
  const [persons, setPersons] = useState<number>(2);
  const [infantsUnder3, setInfantsUnder3] = useState<number>(0);
  const [selectedRows, setSelectedRows] = useState<{ serviceId: string; quantity: number }[]>(() =>
    publicServices[0] ? [{ serviceId: publicServices[0].id, quantity: 2 }] : []
  );

  useEffect(() => {
    if (publicServices.length === 0) return;
    const validIds = new Set(publicServices.map((s) => s.id));
    setSelectedRows((prev) => {
      if (prev.length === 0) return [{ serviceId: publicServices[0].id, quantity: 2 }];
      let changed = false;
      const next = prev.map((row) => {
        if (!validIds.has(row.serviceId)) {
          changed = true;
          return { ...row, serviceId: publicServices[0].id };
        }
        return row;
      });
      return changed ? next : prev;
    });
  }, [publicServices]);

  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [customerEmail, setCustomerEmail] = useState('');
  const [notes, setNotes] = useState('');

  const [payDepositNow, setPayDepositNow] = useState<'acompte' | 'complet' | 'sur_place'>('acompte');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('mobile_money');
  const [providerReference, setProviderReference] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [confirmed, setConfirmed] = useState<{
    reservation: Reservation;
    ticket: Ticket;
    payment?: Payment;
    qrDataUrl: string;
    emailStatus: 'sent' | 'pending_config' | 'error';
    emailMessage: string;
  } | null>(null);

  const lineItems: LineItem[] = useMemo(() => {
    return selectedRows
      .map((row) => {
        const srv = publicServices.find((s) => s.id === row.serviceId);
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
  }, [selectedRows, publicServices]);

  const totalAmount = lineItems.reduce((sum, item) => sum + item.lineTotal, 0);
  const suggestedDeposit = Math.round(totalAmount * 0.3);
  const depositToPay =
    payDepositNow === 'complet'
      ? totalAmount
      : payDepositNow === 'acompte'
      ? suggestedDeposit
      : 0;

  const bookedForSelectedDay = useMemo(
    () =>
      state.reservations
        .filter(
          (r) =>
            r.reservationDate === reservationDate &&
            !['annulee', 'non_honoree'].includes(r.status)
        )
        .reduce((sum, r) => sum + r.persons, 0),
    [state.reservations, reservationDate]
  );

  const remainingCapacity = Math.max(0, effectiveSettings.maxCapacity - bookedForSelectedDay);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (payDepositNow !== 'sur_place' && paymentMethod === 'mobile_money' && !providerReference.trim()) {
      toast.error('Veuillez indiquer la référence de transaction Mobile Money (MTN / Orange).');
      return;
    }

    setSubmitting(true);
    try {
      const res = submitPublicBooking({
        customerName,
        customerPhone,
        customerEmail,
        reservationDate,
        timeSlot,
        persons,
        infantsUnder3,
        items: lineItems,
        depositPaid: depositToPay,
        paymentMethod,
        providerReference,
        notes,
      });

      if (!res.ok || !res.data) {
        toast.error(res.message);
        setSubmitting(false);
        return;
      }

      const { reservation, ticket, payment } = res.data;
      const qrDataUrl = await QRCode.toDataURL(ticket.qrToken, {
        width: 300,
        margin: 1,
        color: { dark: '#14281D', light: '#FFFFFF' },
      });

      let emailStatus: 'sent' | 'pending_config' | 'error' = 'pending_config';
      let emailMessage =
        'Billet généré. Configurez RESEND_API_KEY dans les Secrets pour activer l’envoi automatique par e-mail.';

      try {
        const mailResp = await fetch('/api/emails/send-ticket', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            to: reservation.customerEmail,
            customerName: reservation.customerName,
            reservationRef: reservation.ref,
            ticketRef: ticket.ref,
            validDate: formatDateOnly(ticket.validDate, tz),
            timeSlot: reservation.timeSlot,
            persons: ticket.persons,
            expectedAmountFormatted: formatCurrency(reservation.expectedAmount, currency),
            depositPaidFormatted: formatCurrency(payment?.amount ?? 0, currency),
            qrDataUrl,
            parkName: effectiveSettings.parkName,
          }),
        });
        const mailJson = (await mailResp.json()) as {
          ok?: boolean;
          status?: string;
          message?: string;
        };
        if (mailResp.ok && mailJson.ok) {
          emailStatus = 'sent';
          emailMessage = `Billet QR envoyé par e-mail à ${reservation.customerEmail} via Resend.`;
        } else if (mailJson.status === 'pending_config') {
          emailStatus = 'pending_config';
          emailMessage =
            mailJson.message ||
            'Service e-mail Resend en attente de clé API (RESEND_API_KEY). Téléchargez le PDF ci-dessous.';
        } else {
          emailStatus = 'error';
          emailMessage = mailJson.message || 'Envoi e-mail indisponible pour le moment.';
        }
      } catch {
        emailStatus = 'pending_config';
        emailMessage =
          'Mode hors ligne ou serveur e-mail non configuré : téléchargez votre billet PDF ci-dessous.';
      }

      // Best-effort cloud persistence for standalone online bookings so staff receive them immediately
      if (standalone) {
        fetch('/api/public/booking', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            reservation,
            ticket,
            payment,
          }),
        }).catch(() => undefined);
      }

      setConfirmed({
        reservation,
        ticket,
        payment,
        qrDataUrl,
        emailStatus,
        emailMessage,
      });
      onSubPathChange?.(['confirmation', reservation.ref]);
      toast.success(`Réservation ${reservation.ref} validée !`);
    } finally {
      setSubmitting(false);
    }
  };

  const resetForm = () => {
    setConfirmed(null);
    onSubPathChange?.([]);
    setCustomerName('');
    setCustomerPhone('');
    setCustomerEmail('');
    setProviderReference('');
    setNotes('');
    setInfantsUnder3(0);
  };

  return (
    <div className={standalone ? 'min-h-screen bg-[#F5F7F3] flex flex-col' : 'space-y-6'}>
      {/* Top public header when standalone */}
      {standalone && (
        <header className="bg-[#0A3F25] text-white border-b border-white/10">
          <div className="max-w-5xl mx-auto px-4 sm:px-6 py-4 flex items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <div className="w-11 h-11 rounded-[10px] bg-white p-1 shrink-0">
                <img
                  src={effectiveSettings.logoUrl}
                  alt={effectiveSettings.parkName}
                  className="w-full h-full object-contain"
                />
              </div>
              <div>
                <h1 className="text-base sm:text-lg font-extrabold tracking-tight">
                  {effectiveSettings.parkName}
                </h1>
                <p className="text-xs text-[#E8F5E0]/80">
                  Portail officiel de réservation en ligne & billetterie QR
                </p>
              </div>
            </div>
            {onBackToLogin && (
              <button
                type="button"
                onClick={onBackToLogin}
                className="min-h-[40px] px-3.5 rounded-[10px] border border-white/25 text-xs font-semibold text-white hover:bg-white/10 inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Espace équipe</span>
              </button>
            )}
          </div>
        </header>
      )}

      <div className={standalone ? 'flex-1 max-w-5xl w-full mx-auto px-4 sm:px-6 py-8' : ''}>
        {/* Info banner inside authenticated preview */}
        {!standalone && (
          <div className="bg-white rounded-[12px] border border-[#E2E8DF] p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
            <div>
              <h2 className="text-base font-bold text-[#14281D]">
                Portail public de réservation en ligne (section 3.4)
              </h2>
              <p className="text-xs text-[#5F7367] mt-0.5">
                Les visiteurs réservent directement sans compte équipe, règlent un acompte et reçoivent leur billet QR par e-mail (Resend). Chaque réservation apparaît instantanément dans Réservations & Billetterie.
              </p>
            </div>
            <button
              type="button"
              onClick={async () => {
                const url = `${window.location.origin}/portail-public`;
                try {
                  await navigator.clipboard.writeText(url);
                  toast.success('Lien public copié dans le presse-papiers.');
                } catch {
                  toast.info(`Lien direct : ${url}`);
                }
              }}
              className="text-xs font-mono font-semibold text-[#0E5A33] bg-[#E8F5E0] hover:bg-[#d8efc9] px-3 py-2 rounded-[8px] whitespace-nowrap self-start sm:self-center inline-flex items-center gap-1.5 cursor-pointer transition-colors"
            >
              <Copy className="w-3.5 h-3.5" />
              <span>Copier le lien public (/portail-public)</span>
            </button>
          </div>
        )}

        {confirmed ? (
          <div className="bg-white rounded-[16px] border border-[#E2E8DF] overflow-hidden max-w-2xl mx-auto">
            <div className="bg-[#0E5A33] text-white p-6 flex items-center gap-3.5">
              <CheckCircle2 className="w-9 h-9 text-[#E8F5E0] shrink-0" />
              <div>
                <h2 className="text-lg font-extrabold">Réservation confirmée</h2>
                <p className="text-xs text-[#E8F5E0]/90 mt-0.5">
                  Réf. dossier <strong className="font-mono">{confirmed.reservation.ref}</strong> · Billet{' '}
                  <strong className="font-mono">{confirmed.ticket.ref}</strong>
                </p>
              </div>
            </div>

            <div className="p-6 space-y-6">
              {/* Email status */}
              <div
                className={`p-3.5 rounded-[10px] border text-xs flex items-start gap-2.5 ${
                  confirmed.emailStatus === 'sent'
                    ? 'bg-[#E8F5E0]/70 border-[#4CAF1F]/30 text-[#0E5A33]'
                    : 'bg-amber-50 border-amber-200 text-amber-900'
                }`}
              >
                {confirmed.emailStatus === 'sent' ? (
                  <Mail className="w-4 h-4 shrink-0 mt-0.5" />
                ) : (
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                )}
                <span>{confirmed.emailMessage}</span>
              </div>

              <div className="flex flex-col sm:flex-row items-center gap-6 p-5 rounded-[12px] bg-[#F5F7F3] border border-[#E2E8DF]">
                <div className="bg-white p-3 rounded-[12px] border border-[#E2E8DF] shrink-0">
                  <img
                    src={confirmed.qrDataUrl}
                    alt={`QR Code ${confirmed.ticket.ref}`}
                    className="w-44 h-44"
                  />
                </div>
                <div className="space-y-2 text-sm flex-1 w-full">
                  <div className="font-mono text-xs font-bold text-[#0E5A33]">
                    {confirmed.ticket.ref}
                  </div>
                  <div className="text-base font-bold text-[#14281D]">
                    {confirmed.reservation.customerName}
                  </div>
                  <div className="text-xs text-[#5F7367] space-y-1">
                    <div>
                      Date :{' '}
                      <strong className="text-[#14281D]">
                        {formatDateOnly(confirmed.reservation.reservationDate, tz)}
                      </strong>{' '}
                      · {confirmed.reservation.timeSlot}
                    </div>
                    <div>
                      Visiteurs admis :{' '}
                      <strong className="font-mono text-[#14281D]">
                        {confirmed.ticket.persons} pers.
                      </strong>
                    </div>
                    <div>
                      Montant total :{' '}
                      <strong className="font-mono text-[#14281D]">
                        {formatCurrency(confirmed.reservation.expectedAmount, currency)}
                      </strong>
                    </div>
                    <div>
                      Acompte réglé :{' '}
                      <strong className="font-mono text-[#16A34A]">
                        {formatCurrency(confirmed.payment?.amount ?? 0, currency)}
                      </strong>
                      {confirmed.reservation.expectedAmount - (confirmed.payment?.amount ?? 0) > 0 && (
                        <span className="text-[#D97706] ml-1.5">
                          (Solde sur place :{' '}
                          {formatCurrency(
                            confirmed.reservation.expectedAmount - (confirmed.payment?.amount ?? 0),
                            currency
                          )}
                          )
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[#E2E8DF]">
                <button
                  type="button"
                  onClick={resetForm}
                  className="min-h-[42px] px-4 rounded-[10px] border border-[#E2E8DF] text-xs font-semibold text-[#5F7367] hover:bg-[#F5F7F3] cursor-pointer"
                >
                  Nouvelle réservation
                </button>
                <button
                  type="button"
                  onClick={() => void exportTicketPdf(confirmed.ticket, effectiveSettings, 'A6')}
                  className="min-h-[42px] px-5 rounded-[10px] bg-[#0E5A33] hover:bg-[#0A3F25] text-white text-xs font-semibold inline-flex items-center gap-2 cursor-pointer"
                >
                  <Download className="w-4 h-4" />
                  <span>Télécharger le billet QR (PDF)</span>
                </button>
              </div>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* Booking Form */}
            <form
              onSubmit={handleSubmit}
              className="lg:col-span-8 bg-white rounded-[16px] border border-[#E2E8DF] p-6 space-y-6"
            >
              <div>
                <h2 className="text-lg font-extrabold text-[#14281D]">
                  Réservez votre visite à {effectiveSettings.parkName}
                </h2>
                <p className="text-xs text-[#5F7367] mt-1">
                  Choisissez votre créneau, vos billets et recevez votre QR code d’accès rapide à l’entrée.
                </p>
              </div>

              {/* Step 1: Date & Visitors */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="pub-date" className="block text-xs font-semibold text-[#14281D] mb-1">
                    Date de visite *
                  </label>
                  <input
                    id="pub-date"
                    type="date"
                    min={today}
                    required
                    value={reservationDate}
                    onChange={(e) => setReservationDate(e.target.value)}
                    className="w-full min-h-[42px] px-3 rounded-[10px] border border-[#E2E8DF] text-sm"
                  />
                  <div className="text-[11px] text-[#0E5A33] mt-1 font-medium tabular-nums">
                    Disponibilité estimée : {remainingCapacity} places restantes
                  </div>
                </div>
                <div>
                  <label htmlFor="pub-slot" className="block text-xs font-semibold text-[#14281D] mb-1">
                    Créneau souhaité *
                  </label>
                  <select
                    id="pub-slot"
                    value={timeSlot}
                    onChange={(e) => setTimeSlot(e.target.value)}
                    className="w-full min-h-[42px] px-3 rounded-[10px] border border-[#E2E8DF] text-sm bg-white"
                  >
                    {PUBLIC_SLOTS.map((slot) => (
                      <option key={slot} value={slot}>
                        {slot}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="pub-pers" className="block text-xs font-semibold text-[#14281D] mb-1">
                    Visiteurs payants (adultes & enfants ≥ 3 ans) *
                  </label>
                  <input
                    id="pub-pers"
                    type="number"
                    min={1}
                    max={100}
                    required
                    value={persons}
                    onChange={(e) => setPersons(Math.max(1, parseInt(e.target.value || '1', 10)))}
                    className="w-full min-h-[42px] px-3 rounded-[10px] border border-[#E2E8DF] text-sm font-mono tabular-nums"
                  />
                </div>
                <div>
                  <label htmlFor="pub-infants" className="flex items-center gap-1.5 text-xs font-semibold text-[#14281D] mb-1">
                    <Baby className="w-3.5 h-3.5 text-[#0E5A33]" />
                    <span>Enfants &lt; 3 ans (entrée gratuite)</span>
                  </label>
                  <input
                    id="pub-infants"
                    type="number"
                    min={0}
                    max={20}
                    value={infantsUnder3}
                    onChange={(e) => setInfantsUnder3(Math.max(0, parseInt(e.target.value || '0', 10)))}
                    className="w-full min-h-[42px] px-3 rounded-[10px] border border-[#E2E8DF] text-sm font-mono tabular-nums"
                  />
                </div>
              </div>

              {/* Step 2: Services */}
              <div className="space-y-2.5 pt-2 border-t border-[#E2E8DF]">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-[#14281D]">Billets & activités</span>
                  {publicServices.length > 0 && (
                    <button
                      type="button"
                      onClick={() =>
                        setSelectedRows((prev) => [
                          ...prev,
                          { serviceId: publicServices[0]?.id ?? '', quantity: 1 },
                        ])
                      }
                      className="text-xs font-semibold text-[#0E5A33] hover:underline inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Ajouter une prestation</span>
                    </button>
                  )}
                </div>
                {publicServices.length === 0 ? (
                  <div className="p-3.5 rounded-[10px] bg-amber-50 border border-amber-200 text-xs text-[#92400E]">
                    Aucune prestation publique n’est encore configurée dans le catalogue EcoPark. L’administrateur doit ajouter au moins un billet ou tarif dans <strong>Paramètres & Tarifs</strong>.
                  </div>
                ) : selectedRows.map((row, idx) => (
                  <div key={idx} className="flex items-center gap-2">
                    <select
                      aria-label="Prestation"
                      value={row.serviceId}
                      onChange={(e) =>
                        setSelectedRows((prev) =>
                          prev.map((it, i) => (i === idx ? { ...it, serviceId: e.target.value } : it))
                        )
                      }
                      className="flex-1 min-h-[42px] px-3 rounded-[10px] border border-[#E2E8DF] text-sm bg-white"
                    >
                      {publicServices.map((s) => (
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
                        setSelectedRows((prev) =>
                          prev.map((it, i) =>
                            i === idx
                              ? { ...it, quantity: Math.max(1, parseInt(e.target.value || '1', 10)) }
                              : it
                          )
                        )
                      }
                      className="w-20 min-h-[42px] px-2 rounded-[10px] border border-[#E2E8DF] text-sm font-mono text-center"
                    />
                    {selectedRows.length > 1 && (
                      <button
                        type="button"
                        aria-label="Supprimer"
                        onClick={() => setSelectedRows((prev) => prev.filter((_, i) => i !== idx))}
                        className="p-2 text-[#5F7367] hover:text-[#DC2626] cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                ))}
              </div>

              {/* Step 3: Visitor Contact */}
              <div className="space-y-4 pt-2 border-t border-[#E2E8DF]">
                <div className="text-xs font-semibold text-[#14281D]">Vos coordonnées</div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label htmlFor="pub-name" className="block text-xs font-medium text-[#5F7367] mb-1">
                      Nom complet *
                    </label>
                    <input
                      id="pub-name"
                      type="text"
                      required
                      value={customerName}
                      onChange={(e) => setCustomerName(e.target.value)}
                      placeholder="Votre nom complet"
                      className="w-full min-h-[42px] px-3 rounded-[10px] border border-[#E2E8DF] text-sm"
                    />
                  </div>
                  <div>
                    <label htmlFor="pub-phone" className="block text-xs font-medium text-[#5F7367] mb-1">
                      Téléphone (WhatsApp / Mobile Money) *
                    </label>
                    <input
                      id="pub-phone"
                      type="tel"
                      required
                      value={customerPhone}
                      onChange={(e) => setCustomerPhone(e.target.value)}
                      placeholder="+237 6XX XX XX XX"
                      className="w-full min-h-[42px] px-3 rounded-[10px] border border-[#E2E8DF] text-sm"
                    />
                  </div>
                </div>
                <div>
                  <label htmlFor="pub-email" className="block text-xs font-medium text-[#5F7367] mb-1">
                    Adresse e-mail (envoi automatique du billet QR) *
                  </label>
                  <input
                    id="pub-email"
                    type="email"
                    required
                    value={customerEmail}
                    onChange={(e) => setCustomerEmail(e.target.value)}
                    placeholder="adresse@domaine.cm"
                    className="w-full min-h-[42px] px-3 rounded-[10px] border border-[#E2E8DF] text-sm"
                  />
                </div>
              </div>

              {/* Step 4: Deposit Payment */}
              <div className="space-y-3 pt-2 border-t border-[#E2E8DF]">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-[#14281D]">
                  <CreditCard className="w-4 h-4 text-[#0E5A33]" />
                  <span>Règlement & confirmation immédiate</span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  {[
                    {
                      id: 'acompte' as const,
                      label: 'Acompte 30 %',
                      sub: formatCurrency(suggestedDeposit, currency),
                    },
                    {
                      id: 'complet' as const,
                      label: 'Paiement complet',
                      sub: formatCurrency(totalAmount, currency),
                    },
                    {
                      id: 'sur_place' as const,
                      label: 'Payer à l’accueil',
                      sub: 'Pré-réservation',
                    },
                  ].map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setPayDepositNow(opt.id)}
                      className={`p-3 rounded-[10px] border text-left transition-colors cursor-pointer ${
                        payDepositNow === opt.id
                          ? 'border-[#0E5A33] bg-[#E8F5E0]/60'
                          : 'border-[#E2E8DF] hover:bg-[#F5F7F3]'
                      }`}
                    >
                      <div className="text-xs font-bold text-[#14281D]">{opt.label}</div>
                      <div className="text-xs font-mono text-[#0E5A33] mt-0.5 tabular-nums">
                        {opt.sub}
                      </div>
                    </button>
                  ))}
                </div>

                {payDepositNow !== 'sur_place' && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3.5 rounded-[10px] bg-[#F5F7F3] border border-[#E2E8DF]">
                    <div>
                      <label htmlFor="pub-method" className="block text-[11px] font-semibold text-[#14281D] mb-1">
                        Mode de règlement
                      </label>
                      <select
                        id="pub-method"
                        value={paymentMethod}
                        onChange={(e) => setPaymentMethod(e.target.value as PaymentMethod)}
                        className="w-full min-h-[38px] px-3 rounded-[8px] border border-[#E2E8DF] bg-white text-xs"
                      >
                        <option value="mobile_money">Mobile Money (MTN / Orange)</option>
                        <option value="carte">Carte bancaire</option>
                        <option value="virement">Virement bancaire</option>
                      </select>
                    </div>
                    <div>
                      <label htmlFor="pub-ref" className="block text-[11px] font-semibold text-[#14281D] mb-1">
                        Référence transaction {paymentMethod === 'mobile_money' ? '*' : '(optionnel)'}
                      </label>
                      <input
                        id="pub-ref"
                        type="text"
                        value={providerReference}
                        onChange={(e) => setProviderReference(e.target.value)}
                        placeholder="Référence de transaction (Mobile Money / virement)"
                        className="w-full min-h-[38px] px-3 rounded-[8px] border border-[#E2E8DF] bg-white text-xs font-mono"
                      />
                    </div>
                  </div>
                )}
              </div>

              <div>
                <label htmlFor="pub-notes" className="block text-xs font-medium text-[#5F7367] mb-1">
                  Demande particulière (optionnel)
                </label>
                <input
                  id="pub-notes"
                  type="text"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Précisions éventuelles (accès, accompagnement…)"
                  className="w-full min-h-[40px] px-3 rounded-[10px] border border-[#E2E8DF] text-sm"
                />
              </div>

              <button
                type="submit"
                disabled={submitting || lineItems.length === 0}
                className="w-full min-h-[48px] px-6 rounded-[10px] bg-[#0E5A33] hover:bg-[#0A3F25] disabled:opacity-50 text-white text-sm font-bold inline-flex items-center justify-center gap-2 cursor-pointer transition-colors"
              >
                <QrCode className="w-4 h-4" />
                <span>
                  {submitting
                    ? 'Validation et génération du billet QR…'
                    : depositToPay > 0
                    ? `Confirmer & régler ${formatCurrency(depositToPay, currency)}`
                    : 'Confirmer ma pré-réservation'}
                </span>
              </button>
            </form>

            {/* Right Summary Sidebar */}
            <aside className="lg:col-span-4 space-y-4">
              <div className="bg-white rounded-[16px] border border-[#E2E8DF] p-5 space-y-4">
                <h3 className="text-sm font-bold text-[#14281D]">Récapitulatif de votre visite</h3>
                <div className="space-y-2 text-xs text-[#5F7367]">
                  <div className="flex items-center gap-2">
                    <CalendarDays className="w-4 h-4 text-[#0E5A33] shrink-0" />
                    <span className="font-semibold text-[#14281D]">
                      {formatDateOnly(reservationDate, tz)}
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <Clock className="w-4 h-4 text-[#0E5A33] shrink-0" />
                    <span>{timeSlot}</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <Users className="w-4 h-4 text-[#0E5A33] shrink-0" />
                    <span>
                      {persons} visiteur(s)
                      {infantsUnder3 > 0 ? ` + ${infantsUnder3} enfant(s) < 3 ans (gratuit)` : ''}
                    </span>
                  </div>
                </div>

                <div className="border-t border-[#E2E8DF] pt-3 space-y-2 text-xs">
                  {lineItems.map((it, idx) => (
                    <div key={idx} className="flex items-center justify-between gap-2">
                      <span className="text-[#14281D]">
                        {it.quantity} × {it.serviceName}
                      </span>
                      <span className="font-mono font-semibold tabular-nums">
                        {formatCurrency(it.lineTotal, currency)}
                      </span>
                    </div>
                  ))}
                  {infantsUnder3 > 0 && (
                    <div className="flex items-center justify-between text-[#0E5A33]">
                      <span>{infantsUnder3} × Enfant &lt; 3 ans</span>
                      <span className="font-mono font-semibold">Gratuit</span>
                    </div>
                  )}
                </div>

                <div className="border-t border-[#E2E8DF] pt-3 space-y-1.5 text-sm">
                  <div className="flex items-center justify-between">
                    <span className="text-[#5F7367]">Total estimé</span>
                    <span className="font-mono font-bold text-[#14281D] tabular-nums">
                      {formatCurrency(totalAmount, currency)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-[#5F7367]">À régler maintenant</span>
                    <span className="font-mono font-bold text-[#0E5A33] tabular-nums">
                      {formatCurrency(depositToPay, currency)}
                    </span>
                  </div>
                </div>
              </div>

              <div className="bg-white rounded-[16px] border border-[#E2E8DF] p-5 space-y-2.5 text-xs text-[#5F7367]">
                <div className="flex items-center gap-2 font-bold text-[#14281D]">
                  <ShieldCheck className="w-4 h-4 text-[#0E5A33]" />
                  <span>Informations pratiques</span>
                </div>
                {effectiveSettings.address && (
                  <div className="flex items-start gap-2">
                    <MapPin className="w-3.5 h-3.5 shrink-0 mt-0.5 text-[#0E5A33]" />
                    <span>{effectiveSettings.address}</span>
                  </div>
                )}
                {effectiveSettings.openingHours && (
                  <div className="flex items-center gap-2">
                    <Clock className="w-3.5 h-3.5 shrink-0 text-[#0E5A33]" />
                    <span>Ouvert : {effectiveSettings.openingHours}</span>
                  </div>
                )}
                {effectiveSettings.phone && (
                  <div className="flex items-center gap-2">
                    <Phone className="w-3.5 h-3.5 shrink-0 text-[#0E5A33]" />
                    <span>{effectiveSettings.phone}</span>
                  </div>
                )}
                {effectiveSettings.email && (
                  <div className="flex items-center gap-2">
                    <Mail className="w-3.5 h-3.5 shrink-0 text-[#0E5A33]" />
                    <span>{effectiveSettings.email}</span>
                  </div>
                )}
              </div>
            </aside>
          </div>
        )}
      </div>
    </div>
  );
}
