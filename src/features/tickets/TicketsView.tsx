import React, { useEffect, useMemo, useRef, useState } from 'react';
import QRCode from 'qrcode';
import {
  QrCode,
  ScanLine,
  Plus,
  Printer,
  Download,
  CheckCircle2,
  AlertTriangle,
  XCircle,
  HelpCircle,
  Camera,
  CameraOff,
  Ban,
  Search,
} from 'lucide-react';
import { toast } from 'sonner';
import { Modal } from '../../components/ui/Modal';
import { TicketStatusLabel } from '../../components/ui/StatusIndicator';
import { exportTicketPdf } from '../../lib/exports';
import { formatDateOnly, formatDateTime, getTodayYmd } from '../../lib/format';
import { PERMISSIONS } from '../../lib/permissions';
import { useParkStore } from '../../store/ParkStoreContext';
import type { Ticket, TicketValidationCode } from '../../types/ecopark';

interface TicketsViewProps {
  initialOpenModal?: string;
  initialSearch?: string;
  onClearInitial?: () => void;
  routeSegments?: string[];
  onSubPathChange?: (segments: string[]) => void;
}

function playFeedbackTone(success: boolean) {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.type = success ? 'sine' : 'sawtooth';
    osc.frequency.setValueAtTime(success ? 880 : 220, ctx.currentTime);
    gain.gain.setValueAtTime(0.08, ctx.currentTime);
    osc.start();
    osc.stop(ctx.currentTime + (success ? 0.14 : 0.28));
  } catch {
    // ignore audio block
  }
}

export function TicketsView({
  initialOpenModal,
  initialSearch,
  onClearInitial,
  routeSegments,
  onSubPathChange,
}: TicketsViewProps) {
  const {
    state,
    currentUser,
    scanHistory,
    issueTicket,
    reprintTicket,
    cancelTicket,
    validateTicket,
  } = useParkStore();

  const tz = state.settings.timezone;
  const today = getTodayYmd(tz);

  const activeServices = useMemo(() => state.services.filter((s) => s.isActive), [state.services]);

  const [activeTab, setActiveTab] = useState<'scanner' | 'list'>(() => {
    if (routeSegments?.[0] === 'scanner') return 'scanner';
    if (routeSegments?.[0] === 'registre' || routeSegments?.[0] === 'billet') return 'list';
    return initialOpenModal === 'scanner' || !PERMISSIONS.canIssueTicket(currentUser)
      ? 'scanner'
      : 'list';
  });
  const [ticketQuery, setTicketQuery] = useState(initialSearch ?? '');
  const [ticketStatusFilter, setTicketStatusFilter] = useState<string>('all');
  const [issueModalOpen, setIssueModalOpen] = useState(
    () => routeSegments?.[0] === 'nouveau-billet'
  );
  const [previewTicket, setPreviewTicket] = useState<Ticket | null>(() => {
    if (routeSegments?.[0] === 'billet' && routeSegments[1]) {
      return state.tickets.find((t) => t.ref === routeSegments[1]) ?? null;
    }
    return null;
  });
  const [previewQrUrl, setPreviewQrUrl] = useState<string>('');
  const [cancelReason, setCancelReason] = useState('');
  const [showCancelBox, setShowCancelBox] = useState(false);



  // Issue ticket form
  const [holderLabel, setHolderLabel] = useState('');
  const [serviceId, setServiceId] = useState(() => activeServices[0]?.id ?? '');
  const [validDate, setValidDate] = useState(today);
  const [persons, setPersons] = useState(1);
  const [maxEntries, setMaxEntries] = useState(1);

  useEffect(() => {
    if (activeServices.length === 0) {
      if (serviceId !== '') setServiceId('');
      return;
    }
    if (!activeServices.some((s) => s.id === serviceId)) {
      setServiceId(activeServices[0].id);
    }
  }, [activeServices, serviceId]);

  // Scanner state
  const [scanInput, setScanInput] = useState('');
  const [personsToAdmit, setPersonsToAdmit] = useState<number>(1);
  const [lastResult, setLastResult] = useState<{
    code: TicketValidationCode;
    message: string;
    ticket?: Ticket;
    admitted?: number;
    remainingPersons?: number;
  } | null>(null);
  const [cameraActive, setCameraActive] = useState(false);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const scanInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (initialOpenModal === 'scanner') {
      setActiveTab('scanner');
      onClearInitial?.();
    } else if (initialSearch) {
      setActiveTab('list');
      setTicketQuery(initialSearch);
      onClearInitial?.();
    }
  }, [initialOpenModal, initialSearch, onClearInitial]);

  const filteredTickets = useMemo(() => {
    const q = ticketQuery.trim().toLowerCase();
    return state.tickets.filter((t) => {
      if (ticketStatusFilter !== 'all' && t.status !== ticketStatusFilter) return false;
      if (!q) return true;
      return (
        t.ref.toLowerCase().includes(q) ||
        t.holderLabel.toLowerCase().includes(q) ||
        t.serviceName.toLowerCase().includes(q)
      );
    });
  }, [state.tickets, ticketQuery, ticketStatusFilter]);

  // Autofocus input for USB scanner on scanner tab
  useEffect(() => {
    if (activeTab === 'scanner') {
      scanInputRef.current?.focus();
    }
  }, [activeTab]);

  // Generate QR preview when opening ticket modal
  useEffect(() => {
    if (!previewTicket) {
      setPreviewQrUrl('');
      setShowCancelBox(false);
      setCancelReason('');
      return;
    }
    QRCode.toDataURL(previewTicket.qrToken, {
      width: 280,
      margin: 1,
      color: { dark: '#14281D', light: '#FFFFFF' },
    })
      .then(setPreviewQrUrl)
      .catch(() => setPreviewQrUrl(''));
  }, [previewTicket]);

  // Camera cleanup
  const stopCamera = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setCameraActive(false);
  };

  useEffect(() => stopCamera, []);

  const startCamera = async () => {
    try {
      if (!navigator.mediaDevices?.getUserMedia) {
        toast.error('Caméra non disponible sur ce navigateur. Utilisez la saisie manuelle ou douchette USB.');
        return;
      }
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment' },
      });
      streamRef.current = stream;
      setCameraActive(true);
      setTimeout(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          videoRef.current.play().catch(() => undefined);
        }
      }, 100);

      // Native BarcodeDetector loop when available
      const DetectorCtor = (window as unknown as { BarcodeDetector?: new (opts: { formats: string[] }) => { detect: (el: HTMLVideoElement) => Promise<{ rawValue: string }[]> } }).BarcodeDetector;
      if (DetectorCtor) {
        const detector = new DetectorCtor({ formats: ['qr_code'] });
        const interval = setInterval(async () => {
          if (!videoRef.current || !streamRef.current) {
            clearInterval(interval);
            return;
          }
          try {
            const barcodes = await detector.detect(videoRef.current);
            if (barcodes.length > 0 && barcodes[0].rawValue) {
              clearInterval(interval);
              stopCamera();
              runValidation(barcodes[0].rawValue);
            }
          } catch {
            // ignore frame detection error
          }
        }, 450);
      } else {
        toast.info('Caméra ouverte. Si la détection automatique QR n’est pas supportée par votre navigateur, saisissez la référence TKT-.');
      }
    } catch {
      toast.error('Impossible d’accéder à la caméra (permission refusée ou périphérique absent).');
    }
  };

  const matchedTicketPreview = useMemo(() => {
    const cleaned = scanInput.trim();
    if (!cleaned) return null;
    return state.tickets.find(
      (t) => t.qrToken === cleaned || t.ref.toLowerCase() === cleaned.toLowerCase()
    );
  }, [scanInput, state.tickets]);

  useEffect(() => {
    if (matchedTicketPreview) {
      const rem = Math.max(1, matchedTicketPreview.persons - matchedTicketPreview.personsUsed);
      setPersonsToAdmit(rem);
    }
  }, [matchedTicketPreview]);

  const runValidation = (value: string, count?: number) => {
    if (!value.trim()) return;
    const res = validateTicket(value, count);
    setLastResult(res);
    const isOk = res.code === 'OK' || res.code === 'PARTIAL_OK';
    playFeedbackTone(isOk);
    if (typeof navigator !== 'undefined' && navigator.vibrate) {
      navigator.vibrate(isOk ? 80 : [120, 60, 120]);
    }
    setScanInput('');
    scanInputRef.current?.focus();
  };

  const handleScanSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    runValidation(scanInput, matchedTicketPreview ? personsToAdmit : undefined);
  };

  const handleIssueSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const res = issueTicket({
      serviceId,
      holderLabel,
      validDate,
      persons,
      maxEntries,
    });
    if (!res.ok) {
      toast.error(res.message);
      return;
    }
    toast.success(res.message);
    setIssueModalOpen(false);
    setHolderLabel('');
    setPersons(1);
    if (res.data) setPreviewTicket(res.data);
  };

  const handleDownloadPdf = async (ticket: Ticket, format: 'A6' | '80mm') => {
    const rep = reprintTicket(ticket.id);
    const updated = rep.data ?? ticket;
    setPreviewTicket(updated);
    await exportTicketPdf(updated, state.settings, format);
    toast.success(`Billet ${updated.ref} téléchargé (${format}).`);
  };

  const handleCancelTicket = () => {
    if (!previewTicket) return;
    const res = cancelTicket(previewTicket.id, cancelReason);
    if (!res.ok) {
      toast.error(res.message);
      return;
    }
    toast.success(res.message);
    setPreviewTicket(null);
  };

  const resultVisual = useMemo(() => {
    if (!lastResult) return null;
    switch (lastResult.code) {
      case 'OK':
        return {
          bg: 'bg-[#16A34A] text-white',
          icon: CheckCircle2,
          title: 'VALIDE — ENTRÉE AUTORISÉE',
        };
      case 'PARTIAL_OK':
        return {
          bg: 'bg-[#D97706] text-white',
          icon: AlertTriangle,
          title: 'ADMISSION PARTIELLE GROUPE',
        };
      case 'ALREADY_USED':
      case 'CANCELLED':
      case 'EXPIRED':
      case 'NOT_VALID_TODAY':
        return {
          bg: 'bg-[#DC2626] text-white',
          icon: XCircle,
          title:
            lastResult.code === 'ALREADY_USED'
              ? 'REFUSÉ — BILLET DÉJÀ UTILISÉ'
              : lastResult.code === 'CANCELLED'
              ? 'REFUSÉ — BILLET ANNULÉ'
              : lastResult.code === 'EXPIRED'
              ? 'REFUSÉ — BILLET EXPIRÉ'
              : 'REFUSÉ — NON VALABLE AUJOURD’HUI',
        };
      default:
        return {
          bg: 'bg-[#475569] text-white',
          icon: HelpCircle,
          title: 'BILLET INCONNU',
        };
    }
  }, [lastResult]);

  return (
    <div className="space-y-5">
      {/* Top Bar: Tabs + Issue Button */}
      <div className="bg-white rounded-[12px] border border-[#E2E8DF] p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-1 p-1 rounded-[10px] bg-[#F5F7F3] border border-[#E2E8DF] self-start">
          <button
            type="button"
            onClick={() => setActiveTab('scanner')}
            className={`min-h-[38px] px-4 rounded-[8px] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer ${
              activeTab === 'scanner' ? 'bg-white text-[#0E5A33] shadow-xs' : 'text-[#5F7367]'
            }`}
          >
            <ScanLine className="w-4 h-4" />
            <span>Scanner & Contrôle</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('list')}
            className={`min-h-[38px] px-4 rounded-[8px] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer ${
              activeTab === 'list' ? 'bg-white text-[#0E5A33] shadow-xs' : 'text-[#5F7367]'
            }`}
          >
            <QrCode className="w-4 h-4" />
            <span>Registre billets ({state.tickets.length})</span>
          </button>
        </div>

        {PERMISSIONS.canIssueTicket(currentUser) && (
          <button
            type="button"
            onClick={() => setIssueModalOpen(true)}
            className="min-h-[44px] px-4 py-2.5 rounded-[10px] bg-[#0E5A33] hover:bg-[#0A3F25] text-white text-sm font-semibold inline-flex items-center justify-center gap-2 cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            <span>Émettre un billet QR</span>
          </button>
        )}
      </div>

      {/* SCANNER TAB */}
      {activeTab === 'scanner' && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
          <div className="xl:col-span-7 space-y-5">
            {/* Full-width Validation Result Banner (aria-live) */}
            <div aria-live="assertive">
              {lastResult && resultVisual && (
                <div className={`rounded-[12px] p-6 ${resultVisual.bg} space-y-2 shadow-sm`}>
                  <div className="flex items-center gap-3">
                    <resultVisual.icon className="w-7 h-7 shrink-0" />
                    <h2 className="text-lg font-extrabold tracking-tight">{resultVisual.title}</h2>
                  </div>
                  <p className="text-sm opacity-95">{lastResult.message}</p>
                  {lastResult.ticket && (
                    <div className="pt-2 border-t border-white/25 text-xs flex flex-wrap gap-4 font-mono">
                      <span>Réf : {lastResult.ticket.ref}</span>
                      <span>Titulaire : {lastResult.ticket.holderLabel}</span>
                      <span>
                        Consommé : {lastResult.ticket.personsUsed}/{lastResult.ticket.persons} pers.
                      </span>
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Scanner Input + Camera */}
            <section className="bg-white rounded-[12px] border border-[#E2E8DF] p-6 space-y-5">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <h2 className="text-base font-bold text-[#14281D]">
                    Validation billet (Caméra, Douchette USB ou Référence)
                  </h2>
                  <p className="text-xs text-[#5F7367] mt-0.5">
                    Le QR code contient uniquement un jeton opaque sécurisé, sans donnée personnelle.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={cameraActive ? stopCamera : startCamera}
                  className={`min-h-[42px] px-3.5 rounded-[10px] border text-xs font-semibold inline-flex items-center gap-2 cursor-pointer whitespace-nowrap ${
                    cameraActive
                      ? 'border-[#DC2626] text-[#DC2626] bg-red-50'
                      : 'border-[#0E5A33] text-[#0E5A33] hover:bg-[#E8F5E0]'
                  }`}
                >
                  {cameraActive ? <CameraOff className="w-4 h-4" /> : <Camera className="w-4 h-4" />}
                  <span>{cameraActive ? 'Couper caméra' : 'Activer caméra'}</span>
                </button>
              </div>

              {cameraActive && (
                <div className="rounded-[10px] overflow-hidden bg-black aspect-video max-h-64 flex items-center justify-center">
                  <video ref={videoRef} playsInline muted className="w-full h-full object-cover" />
                </div>
              )}

              <form onSubmit={handleScanSubmit} className="space-y-4">
                <div>
                  <label htmlFor="qr-scan-input" className="block text-xs font-semibold text-[#14281D] mb-1.5">
                    Scanner avec douchette USB ou saisir référence TKT- / jeton QR
                  </label>
                  <div className="flex flex-col sm:flex-row gap-2.5">
                    <input
                      ref={scanInputRef}
                      id="qr-scan-input"
                      type="text"
                      value={scanInput}
                      onChange={(e) => setScanInput(e.target.value)}
                      placeholder="Référence TKT-… ou scan du QR code"
                      className="flex-1 min-h-[46px] px-3.5 rounded-[10px] border border-[#E2E8DF] font-mono text-sm"
                    />
                    <button
                      type="submit"
                      className="min-h-[46px] px-5 rounded-[10px] bg-[#0E5A33] hover:bg-[#0A3F25] text-white text-sm font-semibold cursor-pointer whitespace-nowrap"
                    >
                      Contrôler
                    </button>
                  </div>
                </div>

                {/* Group Partial Admission selector when matched ticket has >1 remaining */}
                {matchedTicketPreview &&
                  matchedTicketPreview.status === 'valide' &&
                  matchedTicketPreview.persons - matchedTicketPreview.personsUsed > 1 && (
                    <div className="p-4 rounded-[10px] bg-[#E8F5E0]/70 border border-[#4CAF1F]/30 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="text-xs text-[#14281D]">
                        <strong>Billet de groupe détecté ({matchedTicketPreview.ref})</strong> :{' '}
                        {matchedTicketPreview.persons - matchedTicketPreview.personsUsed} personne(s)
                        restante(s) sur {matchedTicketPreview.persons}.
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <label htmlFor="admit-count" className="text-xs font-semibold text-[#14281D]">
                          Admettre :
                        </label>
                        <input
                          id="admit-count"
                          type="number"
                          min={1}
                          max={matchedTicketPreview.persons - matchedTicketPreview.personsUsed}
                          value={personsToAdmit}
                          onChange={(e) =>
                            setPersonsToAdmit(Math.max(1, parseInt(e.target.value || '1', 10)))
                          }
                          className="w-20 min-h-[38px] px-2.5 rounded-[8px] border border-[#E2E8DF] bg-white font-mono text-sm text-center"
                        />
                      </div>
                    </div>
                  )}
              </form>

              {/* Quick select for recent tickets in database */}
              {state.tickets.length > 0 && (
                <div className="pt-4 border-t border-[#E2E8DF]">
                  <div className="text-xs font-semibold text-[#5F7367] mb-2">
                    Sélection rapide des billets récents :
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {state.tickets.slice(0, 5).map((t) => (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => setScanInput(t.ref)}
                        className="px-3 py-1.5 rounded-[8px] border border-[#E2E8DF] hover:bg-[#F5F7F3] text-xs font-mono text-[#14281D] cursor-pointer"
                      >
                        {t.ref} ({t.personsUsed}/{t.persons})
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </section>
          </div>

          {/* Last 20 Scans History */}
          <section className="xl:col-span-5 bg-white rounded-[12px] border border-[#E2E8DF] p-6">
            <h2 className="text-base font-bold text-[#14281D] mb-1">Historique des 20 derniers scans</h2>
            <p className="text-xs text-[#5F7367] mb-4">Contrôles effectués sur ce poste</p>

            {scanHistory.length === 0 ? (
              <p className="text-sm text-[#5F7367] py-8 text-center">
                Aucun contrôle effectué sur cette session.
              </p>
            ) : (
              <div className="divide-y divide-[#E2E8DF] max-h-[460px] overflow-y-auto">
                {scanHistory.map((s) => (
                  <div key={s.id} className="py-3 flex items-start justify-between gap-3 text-xs">
                    <div className="min-w-0">
                      <div className="font-mono font-bold text-[#14281D]">
                        {s.ticketRef ?? s.input}
                      </div>
                      <div className="text-[#5F7367] mt-0.5">{s.message}</div>
                    </div>
                    <div className="text-right shrink-0">
                      <span
                        className={`font-semibold ${
                          s.code === 'OK'
                            ? 'text-[#16A34A]'
                            : s.code === 'PARTIAL_OK'
                            ? 'text-[#D97706]'
                            : 'text-[#DC2626]'
                        }`}
                      >
                        {s.code}
                      </span>
                      <div className="text-[#5F7367] tabular-nums mt-0.5">
                        {formatDateTime(s.scannedAt, tz)}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      )}

      {/* TICKETS REGISTRY TAB */}
      {activeTab === 'list' && (
        <div className="space-y-4">
          <div className="bg-white rounded-[12px] border border-[#E2E8DF] p-4 flex flex-col sm:flex-row gap-3">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-[#5F7367] absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="search"
                value={ticketQuery}
                onChange={(e) => setTicketQuery(e.target.value)}
                placeholder="Rechercher un billet par référence TKT-, titulaire ou prestation…"
                className="w-full min-h-[42px] pl-10 pr-3.5 rounded-[10px] border border-[#E2E8DF] text-sm"
              />
            </div>
            <select
              aria-label="Filtrer par statut de billet"
              value={ticketStatusFilter}
              onChange={(e) => setTicketStatusFilter(e.target.value)}
              className="min-h-[42px] px-3 rounded-[10px] border border-[#E2E8DF] text-sm bg-white"
            >
              <option value="all">Tous les statuts ({state.tickets.length})</option>
              <option value="valide">Valide</option>
              <option value="utilise">Utilisé</option>
              <option value="annule">Annulé</option>
              <option value="expire">Expiré</option>
            </select>
          </div>

          <div className="bg-white rounded-[12px] border border-[#E2E8DF] overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-[#E2E8DF] bg-[#F5F7F3]/70 text-xs font-semibold text-[#5F7367]">
                    <th className="py-3 px-4">Réf. billet</th>
                    <th className="py-3 px-4">Titulaire & prestation</th>
                    <th className="py-3 px-4">Date validité</th>
                    <th className="py-3 px-4 text-right">Admissions</th>
                    <th className="py-3 px-4 text-right">Impressions</th>
                    <th className="py-3 px-4">Statut</th>
                    <th className="py-3 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2E8DF] text-sm">
                  {filteredTickets.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="py-8 px-4 text-center text-sm text-[#5F7367]">
                        Aucun billet ne correspond à ces critères.
                      </td>
                    </tr>
                  ) : (
                    filteredTickets.map((t) => (
                      <tr key={t.id} className="hover:bg-[#F5F7F3]/60 transition-colors">
                        <td className="py-3.5 px-4 font-mono text-xs font-semibold text-[#0E5A33] whitespace-nowrap">
                          {t.ref}
                        </td>
                        <td className="py-3.5 px-4">
                          <div className="font-semibold text-[#14281D]">{t.holderLabel}</div>
                          <div className="text-xs text-[#5F7367]">{t.serviceName}</div>
                        </td>
                        <td className="py-3.5 px-4 text-xs font-mono tabular-nums text-[#14281D]">
                          {formatDateOnly(t.validDate, tz)}
                        </td>
                        <td className="py-3.5 px-4 text-right font-mono font-bold tabular-nums">
                          {t.personsUsed} / {t.persons}
                        </td>
                        <td className="py-3.5 px-4 text-right font-mono text-xs text-[#5F7367] tabular-nums">
                          {t.printCount}
                        </td>
                        <td className="py-3.5 px-4">
                          <TicketStatusLabel status={t.status} />
                        </td>
                        <td className="py-3.5 px-4 text-right">
                          <button
                            type="button"
                            onClick={() => setPreviewTicket(t)}
                            className="px-3 py-1.5 rounded-[8px] border border-[#E2E8DF] text-xs font-semibold text-[#14281D] hover:bg-[#F5F7F3] inline-flex items-center gap-1.5 cursor-pointer"
                          >
                            <QrCode className="w-3.5 h-3.5" />
                            <span>QR & Impression</span>
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ISSUE NEW TICKET MODAL */}
      <Modal
        open={issueModalOpen}
        onClose={() => setIssueModalOpen(false)}
        title="Émettre un nouveau billet QR"
        subtitle="Génère une référence unique TKT- et un jeton QR opaque non devinable."
        maxWidthClass="max-w-lg"
      >
        <form onSubmit={handleIssueSubmit} className="space-y-4">
          <div>
            <label htmlFor="tkt-holder" className="block text-xs font-semibold text-[#14281D] mb-1">
              Nom ou libellé du visiteur / groupe *
            </label>
            <input
              id="tkt-holder"
              type="text"
              required
              value={holderLabel}
              onChange={(e) => setHolderLabel(e.target.value)}
              placeholder="Nom du titulaire ou du groupe"
              className="w-full min-h-[42px] px-3 rounded-[10px] border border-[#E2E8DF] text-sm"
            />
          </div>

          <div>
            <label htmlFor="tkt-srv" className="block text-xs font-semibold text-[#14281D] mb-1">
              Prestation associée
            </label>
            <select
              id="tkt-srv"
              value={serviceId}
              onChange={(e) => setServiceId(e.target.value)}
              className="w-full min-h-[42px] px-3 rounded-[10px] border border-[#E2E8DF] text-sm bg-white"
            >
              {activeServices.length === 0 ? (
                <option value="">Entrée générale (aucune prestation configurée)</option>
              ) : (
                activeServices.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))
              )}
            </select>
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div>
              <label htmlFor="tkt-date" className="block text-xs font-semibold text-[#14281D] mb-1">
                Date validité *
              </label>
              <input
                id="tkt-date"
                type="date"
                required
                value={validDate}
                onChange={(e) => setValidDate(e.target.value)}
                className="w-full min-h-[42px] px-2.5 rounded-[10px] border border-[#E2E8DF] text-sm"
              />
            </div>
            <div>
              <label htmlFor="tkt-pers" className="block text-xs font-semibold text-[#14281D] mb-1">
                Personnes *
              </label>
              <input
                id="tkt-pers"
                type="number"
                min={1}
                value={persons}
                onChange={(e) => setPersons(Math.max(1, parseInt(e.target.value || '1', 10)))}
                className="w-full min-h-[42px] px-3 rounded-[10px] border border-[#E2E8DF] text-sm font-mono"
              />
            </div>
            <div>
              <label htmlFor="tkt-max" className="block text-xs font-semibold text-[#14281D] mb-1">
                Entrées max
              </label>
              <input
                id="tkt-max"
                type="number"
                min={1}
                max={10}
                value={maxEntries}
                onChange={(e) => setMaxEntries(Math.max(1, parseInt(e.target.value || '1', 10)))}
                className="w-full min-h-[42px] px-3 rounded-[10px] border border-[#E2E8DF] text-sm font-mono"
              />
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-3 border-t border-[#E2E8DF]">
            <button
              type="button"
              onClick={() => setIssueModalOpen(false)}
              className="min-h-[42px] px-4 rounded-[10px] border border-[#E2E8DF] text-sm font-semibold text-[#5F7367] cursor-pointer"
            >
              Annuler
            </button>
            <button
              type="submit"
              className="min-h-[42px] px-5 rounded-[10px] bg-[#0E5A33] text-white text-sm font-semibold cursor-pointer"
            >
              Émettre le billet
            </button>
          </div>
        </form>
      </Modal>

      {/* TICKET QR PREVIEW & PRINT MODAL */}
      <Modal
        open={Boolean(previewTicket)}
        onClose={() => setPreviewTicket(null)}
        title={previewTicket ? `Billet ${previewTicket.ref}` : ''}
        subtitle="Prêt pour impression A6 / ticket thermique 80 mm ou contrôle au scanner"
        maxWidthClass="max-w-md"
      >
        {previewTicket && (
          <div className="space-y-5">
            {/* Printable Ticket Card */}
            <div className="border border-[#E2E8DF] rounded-[12px] overflow-hidden bg-white">
              <div className="bg-[#0E5A33] text-white px-4 py-3 text-center">
                <div className="text-sm font-bold">{state.settings.parkName}</div>
                <div className="text-[11px] opacity-85">Billet d’accès officiel</div>
              </div>
              <div className="p-5 text-center space-y-3">
                <div className="font-mono text-lg font-extrabold text-[#14281D]">
                  {previewTicket.ref}
                </div>
                <div className="text-xs text-[#5F7367]">{previewTicket.serviceName}</div>
                {previewQrUrl && (
                  <img
                    src={previewQrUrl}
                    alt={`QR code du billet ${previewTicket.ref}`}
                    className="w-44 h-44 mx-auto border border-[#E2E8DF] rounded-[10px] p-1.5"
                  />
                )}
                <div className="grid grid-cols-2 gap-2 text-xs pt-2 border-t border-[#E2E8DF] text-left">
                  <div>
                    <span className="text-[#5F7367]">Date : </span>
                    <strong className="font-mono">{formatDateOnly(previewTicket.validDate, tz)}</strong>
                  </div>
                  <div className="text-right">
                    <span className="text-[#5F7367]">Personnes : </span>
                    <strong className="font-mono">
                      {previewTicket.personsUsed}/{previewTicket.persons}
                    </strong>
                  </div>
                </div>
                <div className="text-[11px] text-[#5F7367]">
                  Impressions tracées : {previewTicket.printCount}
                </div>
              </div>
            </div>

            {/* Print & PDF actions */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <button
                type="button"
                onClick={() => handleDownloadPdf(previewTicket, 'A6')}
                className="min-h-[42px] px-3 rounded-[10px] bg-[#0E5A33] hover:bg-[#0A3F25] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Download className="w-4 h-4" />
                <span>PDF A6</span>
              </button>
              <button
                type="button"
                onClick={() => handleDownloadPdf(previewTicket, '80mm')}
                className="min-h-[42px] px-3 rounded-[10px] border border-[#0E5A33] text-[#0E5A33] hover:bg-[#E8F5E0] text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Download className="w-4 h-4" />
                <span>PDF 80 mm</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  const rep = reprintTicket(previewTicket.id);
                  if (rep.data) setPreviewTicket(rep.data);
                  window.print();
                }}
                className="min-h-[42px] px-3 rounded-[10px] border border-[#E2E8DF] text-[#14281D] hover:bg-[#F5F7F3] text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Printer className="w-4 h-4" />
                <span>Imprimer</span>
              </button>
            </div>

            {/* Cancel ticket (Responsable / Admin) */}
            {PERMISSIONS.canCancelTicket(currentUser) && previewTicket.status !== 'annule' && (
              <div className="pt-3 border-t border-[#E2E8DF]">
                {!showCancelBox ? (
                  <button
                    type="button"
                    onClick={() => setShowCancelBox(true)}
                    className="text-xs font-semibold text-[#DC2626] inline-flex items-center gap-1.5 hover:underline cursor-pointer"
                  >
                    <Ban className="w-3.5 h-3.5" />
                    <span>Annuler ce billet (motif obligatoire)</span>
                  </button>
                ) : (
                  <div className="space-y-2">
                    <input
                      type="text"
                      value={cancelReason}
                      onChange={(e) => setCancelReason(e.target.value)}
                      placeholder="Motif d’annulation…"
                      className="w-full min-h-[40px] px-3 rounded-[8px] border border-red-300 text-sm"
                    />
                    <div className="flex justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setShowCancelBox(false)}
                        className="text-xs text-[#5F7367] px-3 py-1.5 cursor-pointer"
                      >
                        Fermer
                      </button>
                      <button
                        type="button"
                        onClick={handleCancelTicket}
                        className="px-3.5 py-1.5 rounded-[8px] bg-[#DC2626] text-white text-xs font-semibold cursor-pointer"
                      >
                        Confirmer l’annulation
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </Modal>
    </div>
  );
}
