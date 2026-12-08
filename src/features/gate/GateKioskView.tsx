import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Camera,
  CameraOff,
  CheckCircle2,
  AlertTriangle,
  XCircle,
  Maximize2,
  Minimize2,
  ArrowLeft,
  ScanLine,
  Users,
  WifiOff,
  ShieldCheck,
} from 'lucide-react';
import { toast } from 'sonner';
import { formatDateTime, getTodayYmd, getYmdFromIso } from '../../lib/format';
import { useParkStore } from '../../store/ParkStoreContext';
import type { Ticket, TicketValidationCode } from '../../types/ecopark';

function playGateTone(success: boolean) {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.type = success ? 'sine' : 'sawtooth';
    osc.frequency.setValueAtTime(success ? 960 : 210, ctx.currentTime);
    gain.gain.setValueAtTime(0.11, ctx.currentTime);
    osc.start();
    osc.stop(ctx.currentTime + (success ? 0.14 : 0.32));
  } catch {
    // ignore
  }
}

interface GateKioskViewProps {
  currentPath?: string;
  onExitKiosk: () => void;
}

export function GateKioskView({ currentPath, onExitKiosk }: GateKioskViewProps) {
  const { state, isOffline, currentPresentCount, scanHistory, validateTicket } = useParkStore();
  const tz = state.settings.timezone;
  const today = getTodayYmd(tz);

  const [scanInput, setScanInput] = useState('');
  const [personsToAdmit, setPersonsToAdmit] = useState<string>('');
  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);
  const [cameraActive, setCameraActive] = useState<boolean>(false);
  const [clock, setClock] = useState<string>(() =>
    new Date().toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit', second: '2-digit' })
  );
  const [lastResult, setLastResult] = useState<{
    code: TicketValidationCode;
    message: string;
    ticket?: Ticket;
    admitted?: number;
    remainingPersons?: number;
    at: string;
  } | null>(null);

  const inputRef = useRef<HTMLInputElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const scanIntervalRef = useRef<number | null>(null);

  useEffect(() => {
    const t = setInterval(() => {
      setClock(
        new Date().toLocaleTimeString('fr-FR', {
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit',
        })
      );
    }, 1000);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    inputRef.current?.focus();
    const onFsChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  const stopCamera = () => {
    if (scanIntervalRef.current) {
      window.clearInterval(scanIntervalRef.current);
      scanIntervalRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((tr) => tr.stop());
      streamRef.current = null;
    }
    setCameraActive(false);
  };

  useEffect(() => stopCamera, []);

  const todayStats = useMemo(() => {
    let entries = 0;
    let exits = 0;
    for (const m of state.movements) {
      if (getYmdFromIso(m.occurredAt, tz) !== today) continue;
      if (m.type === 'entree') entries += m.persons;
      if (m.type === 'sortie') exits += m.persons;
    }
    return { entries, exits };
  }, [state.movements, today, tz]);

  const occupancyPct = Math.min(
    100,
    Math.round((currentPresentCount / Math.max(1, state.settings.maxCapacity)) * 100)
  );
  const gaugeColor =
    occupancyPct >= 95 ? '#DC2626' : occupancyPct >= 80 ? '#D97706' : '#4CAF1F';

  const runScan = (rawValue: string) => {
    const clean = rawValue.trim();
    if (!clean) return;
    const parsedCount = personsToAdmit.trim() ? parseInt(personsToAdmit.trim(), 10) : undefined;
    const countToPass =
      parsedCount && Number.isFinite(parsedCount) && parsedCount > 0 ? parsedCount : undefined;
    const res = validateTicket(clean, countToPass);
    const ok = res.code === 'OK' || res.code === 'PARTIAL_OK';
    playGateTone(ok);
    if (typeof navigator !== 'undefined' && navigator.vibrate) {
      navigator.vibrate(ok ? 80 : [120, 60, 120]);
    }
    setLastResult({
      ...res,
      at: new Date().toISOString(),
    });
    setScanInput('');
    setPersonsToAdmit('');
    setTimeout(() => inputRef.current?.focus(), 40);
  };

  const startCamera = async () => {
    try {
      if (!navigator.mediaDevices?.getUserMedia) {
        toast.error('Caméra indisponible. Utilisez la douchette USB ou la saisie directe.');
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

      const DetectorCtor = (
        window as unknown as {
          BarcodeDetector?: new (opts: { formats: string[] }) => {
            detect: (el: HTMLVideoElement) => Promise<{ rawValue: string }[]>;
          };
        }
      ).BarcodeDetector;

      if (DetectorCtor) {
        const detector = new DetectorCtor({ formats: ['qr_code'] });
        let locked = false;
        scanIntervalRef.current = window.setInterval(async () => {
          if (locked || !videoRef.current || videoRef.current.readyState < 2) return;
          try {
            const codes = await detector.detect(videoRef.current);
            if (codes[0]?.rawValue) {
              locked = true;
              runScan(codes[0].rawValue);
              setTimeout(() => {
                locked = false;
              }, 1600);
            }
          } catch {
            // ignore transient frame errors
          }
        }, 350);
      }
    } catch {
      toast.error('Impossible d’activer la caméra (autorisation refusée).');
    }
  };

  const toggleFullscreen = async () => {
    try {
      if (!document.fullscreenElement) {
        await document.documentElement.requestFullscreen();
      } else {
        await document.exitFullscreen();
      }
    } catch {
      toast.info('Mode plein écran non pris en charge dans ce contexte.');
    }
  };

  const validSampleTicket = useMemo(
    () => state.tickets.find((t) => t.status === 'valide' && t.validDate === today),
    [state.tickets, today]
  );

  return (
    <div className="min-h-screen bg-[#071F13] text-white flex flex-col">
      {/* Compact top bar */}
      <header className="px-4 sm:px-6 py-3.5 border-b border-[#52E526]/20 flex items-center justify-between gap-3 eco-glass-dark">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-10 h-10 rounded-[10px] bg-white p-1 shrink-0 ring-1 ring-[#52E526]/45 shadow-[0_0_16px_-3px_rgba(82,229,38,0.5)]">
            <img
              src={state.settings.logoUrl}
              alt={state.settings.parkName}
              className="w-full h-full object-contain"
            />
          </div>
          <div className="truncate">
            <div className="text-sm sm:text-base font-extrabold tracking-tight truncate">
              {state.settings.parkName} — Poste Porte & Sécurité
            </div>
            <div className="text-xs text-[#E8F5E0]/75 flex items-center gap-2">
              <ShieldCheck className="w-3.5 h-3.5 text-[#4CAF1F]" />
              <span>Contrôle d’accès direct · Douchette USB & Caméra QR</span>
              {currentPath && (
                <span className="hidden md:inline font-mono text-[11px] text-[#52E526]/90">
                  · {currentPath}
                </span>
              )}
              {isOffline && (
                <span className="inline-flex items-center gap-1 text-amber-300 font-semibold">
                  <WifiOff className="w-3 h-3" /> Hors ligne (cache local actif)
                </span>
              )}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <span className="hidden sm:inline font-mono text-sm font-bold text-[#E8F5E0] tabular-nums px-2">
            {clock}
          </span>
          <button
            type="button"
            onClick={toggleFullscreen}
            className="min-h-[38px] px-3 rounded-[8px] border border-white/20 hover:bg-white/10 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
          >
            {isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
            <span className="hidden md:inline">{isFullscreen ? 'Quitter plein écran' : 'Plein écran'}</span>
          </button>
          <button
            type="button"
            onClick={() => {
              stopCamera();
              onExitKiosk();
            }}
            className="min-h-[38px] px-3 rounded-[8px] bg-white text-[#0A3F25] hover:bg-[#E8F5E0] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Tableau de bord</span>
          </button>
        </div>
      </header>

      {/* Main 2-column Gate Screen */}
      <main className="flex-1 max-w-6xl w-full mx-auto p-4 sm:p-6 grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch eco-page-enter">
        {/* LEFT: GIANT LIVE OCCUPANCY GAUGE */}
        <section className="lg:col-span-5 bg-[#0E2E1D]/85 backdrop-blur-xl border border-[#52E526]/22 hover:border-[#52E526]/55 hover:shadow-[0_0_28px_-6px_rgba(82,229,38,0.35)] transition-all duration-300 rounded-[18px] p-6 flex flex-col justify-between gap-6">
          <div>
            <div className="flex items-center justify-between text-xs font-semibold uppercase tracking-wider text-[#E8F5E0]/70">
              <span className="inline-flex items-center gap-1.5">
                <Users className="w-4 h-4 text-[#52E526]" />
                Affluence en direct
              </span>
              <span className="font-mono">{occupancyPct} %</span>
            </div>

            <div className="mt-6 flex items-baseline gap-3">
              <span className="text-7xl sm:text-8xl font-black font-mono tabular-nums tracking-tight leading-none drop-shadow-[0_0_20px_rgba(82,229,38,0.22)]">
                {currentPresentCount}
              </span>
              <span className="text-xl font-mono text-[#E8F5E0]/60 tabular-nums">
                / {state.settings.maxCapacity}
              </span>
            </div>
            <p className="text-xs text-[#E8F5E0]/70 mt-2">
              Visiteurs actuellement à l’intérieur du parc
            </p>

            {/* Progress bar */}
            <div className="mt-5 h-4 w-full rounded-full bg-white/10 overflow-hidden">
              <div
                className={`h-full transition-all duration-500 rounded-full ${occupancyPct < 80 ? 'eco-neon-bar' : ''}`}
                style={{ width: `${occupancyPct}%`, backgroundColor: occupancyPct >= 80 ? gaugeColor : undefined }}
              />
            </div>
            <div className="mt-2 flex items-center justify-between text-xs font-semibold">
              <span style={{ color: gaugeColor }}>
                {occupancyPct >= 95
                  ? 'Capacité critique atteinte'
                  : occupancyPct >= 80
                  ? 'Affluence élevée'
                  : 'Capacité nominale'}
              </span>
              <span className="font-mono text-[#E8F5E0]/80 tabular-nums">
                {Math.max(0, state.settings.maxCapacity - currentPresentCount)} places libres
              </span>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3 pt-4 border-t border-white/10">
            <div className="p-4 rounded-[12px] bg-white/[0.06] border border-white/10 hover:border-[#52E526]/40 transition-colors">
              <div className="text-xs text-[#E8F5E0]/70">Entrées du jour</div>
              <div className="text-3xl font-extrabold font-mono text-[#52E526] tabular-nums mt-1">
                +{todayStats.entries}
              </div>
            </div>
            <div className="p-4 rounded-[12px] bg-white/[0.06] border border-white/10 hover:border-white/25 transition-colors">
              <div className="text-xs text-[#E8F5E0]/70">Sorties du jour</div>
              <div className="text-3xl font-extrabold font-mono text-[#E8F5E0] tabular-nums mt-1">
                -{todayStats.exits}
              </div>
            </div>
          </div>
        </section>

        {/* RIGHT: ONE-GESTURE QR SCANNER */}
        <section className="lg:col-span-7 bg-[#0E2E1D]/85 backdrop-blur-xl border border-[#52E526]/22 hover:border-[#52E526]/55 hover:shadow-[0_0_28px_-6px_rgba(82,229,38,0.35)] transition-all duration-300 rounded-[18px] p-6 flex flex-col gap-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <ScanLine className="w-5 h-5 text-[#4CAF1F]" />
              <h2 className="text-base font-bold">Scanner QR en un geste</h2>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={cameraActive ? stopCamera : startCamera}
                className={`min-h-[40px] px-3.5 rounded-[10px] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer ${
                  cameraActive
                    ? 'bg-red-600 text-white'
                    : 'bg-white/10 hover:bg-white/20 text-white border border-white/15'
                }`}
              >
                {cameraActive ? <CameraOff className="w-4 h-4" /> : <Camera className="w-4 h-4" />}
                <span>{cameraActive ? 'Arrêter caméra' : 'Activer caméra'}</span>
              </button>
              {validSampleTicket && (
                <button
                  type="button"
                  onClick={() => runScan(validSampleTicket.qrToken)}
                  className="min-h-[40px] px-3 rounded-[10px] border border-[#4CAF1F]/50 text-[#E8F5E0] hover:bg-[#4CAF1F]/20 text-xs font-semibold cursor-pointer"
                >
                  Valider ({validSampleTicket.ref})
                </button>
              )}
            </div>
          </div>

          {/* Camera Preview */}
          {cameraActive && (
            <div className="relative rounded-[12px] overflow-hidden bg-black aspect-video max-h-56 border border-[#4CAF1F]/40">
              <video ref={videoRef} className="w-full h-full object-cover" muted playsInline />
              <div className="absolute inset-0 pointer-events-none flex items-center justify-center">
                <div className="w-40 h-40 border-2 border-[#4CAF1F] rounded-[12px]" />
              </div>
            </div>
          )}

          {/* USB / Manual Input */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              runScan(scanInput);
            }}
            className="flex flex-col sm:flex-row gap-3"
          >
            <input
              ref={inputRef}
              type="text"
              value={scanInput}
              onChange={(e) => setScanInput(e.target.value)}
              placeholder="Scannez un QR code ou tapez la référence TKT-…"
              autoComplete="off"
              className="flex-1 min-h-[54px] px-4 rounded-[12px] bg-white text-[#14281D] text-base font-mono placeholder:text-[#5F7367]"
            />
            <div className="flex items-center gap-2">
              <label htmlFor="gate-qty" className="text-xs text-[#E8F5E0]/80 whitespace-nowrap">
                Pers. :
              </label>
              <input
                id="gate-qty"
                type="number"
                min={1}
                max={100}
                value={personsToAdmit}
                placeholder="Auto"
                title="Laisser vide (Auto) pour admettre toutes les personnes restantes du billet, ou saisir un nombre pour une admission partielle."
                onChange={(e) => setPersonsToAdmit(e.target.value)}
                className="w-20 min-h-[54px] px-2 rounded-[12px] bg-white text-[#14281D] text-sm font-mono text-center placeholder:text-[#5F7367]"
              />
              <button
                type="submit"
                className="min-h-[54px] px-6 rounded-[12px] bg-[#4CAF1F] hover:bg-[#3f9818] text-white text-sm font-extrabold cursor-pointer whitespace-nowrap"
              >
                Valider
              </button>
            </div>
          </form>

          {/* High-contrast Result Banner */}
          {lastResult ? (
            <div
              role="status"
              aria-live="assertive"
              className={`p-5 rounded-[14px] border-2 flex items-start gap-4 ${
                lastResult.code === 'OK' || lastResult.code === 'PARTIAL_OK'
                  ? 'bg-[#16A34A]/20 border-[#4CAF1F] text-white'
                  : lastResult.code === 'ALREADY_USED' || lastResult.code === 'NOT_VALID_TODAY'
                  ? 'bg-amber-500/20 border-amber-400 text-amber-100'
                  : 'bg-red-600/25 border-red-400 text-red-100'
              }`}
            >
              {lastResult.code === 'OK' || lastResult.code === 'PARTIAL_OK' ? (
                <CheckCircle2 className="w-10 h-10 text-[#4CAF1F] shrink-0" />
              ) : lastResult.code === 'ALREADY_USED' || lastResult.code === 'NOT_VALID_TODAY' ? (
                <AlertTriangle className="w-10 h-10 text-amber-400 shrink-0" />
              ) : (
                <XCircle className="w-10 h-10 text-red-400 shrink-0" />
              )}
              <div className="flex-1 min-w-0">
                <div className="text-lg font-extrabold tracking-tight">
                  {lastResult.code === 'OK'
                    ? 'ACCÈS AUTORISÉ'
                    : lastResult.code === 'PARTIAL_OK'
                    ? 'ADMISSION PARTIELLE VALIDÉE'
                    : lastResult.code === 'ALREADY_USED'
                    ? 'BILLET DÉJÀ UTILISÉ — REFUSÉ'
                    : 'ACCÈS REFUSÉ'}
                </div>
                <p className="text-sm mt-0.5 opacity-95">{lastResult.message}</p>
                {lastResult.ticket && (
                  <div className="text-xs font-mono mt-2 opacity-80">
                    {lastResult.ticket.ref} · {lastResult.ticket.holderLabel} ·{' '}
                    {lastResult.ticket.serviceName}
                  </div>
                )}
              </div>
            </div>
          ) : (
            <div className="p-6 rounded-[14px] border border-dashed border-white/15 text-center text-sm text-[#E8F5E0]/60">
              En attente du prochain scan QR… Le curseur reste prêt pour une douchette USB.
            </div>
          )}

          {/* Last 6 gate scans */}
          <div className="mt-auto pt-3 border-t border-white/10">
            <div className="text-xs font-semibold text-[#E8F5E0]/70 mb-2">
              Derniers passages scannés
            </div>
            {scanHistory.length === 0 ? (
              <div className="text-xs text-[#E8F5E0]/45">Aucun scan enregistré sur cette session.</div>
            ) : (
              <div className="space-y-1.5 max-h-40 overflow-y-auto">
                {scanHistory.slice(0, 6).map((sc) => {
                  const ok = sc.code === 'OK' || sc.code === 'PARTIAL_OK';
                  return (
                    <div
                      key={sc.id}
                      className="px-3 py-2 rounded-[8px] bg-white/5 flex items-center justify-between gap-2 text-xs"
                    >
                      <div className="truncate">
                        <span className={`font-bold ${ok ? 'text-[#4CAF1F]' : 'text-red-400'}`}>
                          {ok ? 'OK' : sc.code}
                        </span>{' '}
                        <span className="font-mono text-[#E8F5E0]">{sc.ticketRef || sc.input}</span>{' '}
                        <span className="text-[#E8F5E0]/65">· {sc.message}</span>
                      </div>
                      <span className="font-mono text-[11px] text-[#E8F5E0]/55 shrink-0 tabular-nums">
                        {formatDateTime(sc.scannedAt, tz).slice(-5)}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </section>
      </main>
    </div>
  );
}
