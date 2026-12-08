import React, { useEffect, useRef, useState } from 'react';
import { OFFICIAL_LOGO_URL } from '../../data/seed';

interface LaunchSplashProps {
  onComplete: () => void;
  durationMs?: number;
}

interface LeafSpec {
  id: number;
  x: string;
  y: string;
  rotStart: string;
  rotMid: string;
  rotEnd: string;
  delay: string;
  size: number;
  color: string;
  accent: string;
}

// 18 botanical leaves positioned radially around the viewport edges that converge smoothly into the center
const LEAVES: LeafSpec[] = Array.from({ length: 18 }, (_, i) => {
  const angleDeg = (360 / 18) * i;
  const rad = (angleDeg * Math.PI) / 180;
  const radiusVw = i % 2 === 0 ? 44 : 34;
  const radiusVh = i % 2 === 0 ? 42 : 31;
  const x = `${Math.round(Math.cos(rad) * radiusVw)}vw`;
  const y = `${Math.round(Math.sin(rad) * radiusVh)}vh`;
  const palette = [
    { color: '#52E526', accent: '#A7F3D0' },
    { color: '#4CAF1F', accent: '#DCFCE7' },
    { color: '#16A34A', accent: '#86EFAC' },
    { color: '#22C55E', accent: '#BBF7D0' },
  ][i % 4];

  return {
    id: i,
    x,
    y,
    rotStart: `${Math.round(angleDeg - 135)}deg`,
    rotMid: `${Math.round(angleDeg - 45)}deg`,
    rotEnd: `${Math.round(angleDeg + 40)}deg`,
    delay: `${(i % 6) * 65}ms`,
    size: i % 3 === 0 ? 46 : i % 3 === 1 ? 38 : 30,
    color: palette.color,
    accent: palette.accent,
  };
});

export function LaunchSplash({ onComplete, durationMs = 5000 }: LaunchSplashProps) {
  const [progress, setProgress] = useState(0);
  const [exiting, setExiting] = useState(false);
  const skipTimerRef = useRef<number | null>(null);

  useEffect(() => {
    const start = performance.now();
    let rafId = 0;
    let finished = false;
    let exitTriggered = false;

    const tick = (now: number) => {
      const elapsed = now - start;
      const ratio = Math.min(1, elapsed / durationMs);
      setProgress(Math.round(ratio * 100));

      if (elapsed >= durationMs - 420 && !exitTriggered) {
        exitTriggered = true;
        setExiting(true);
      }

      if (elapsed >= durationMs) {
        if (!finished) {
          finished = true;
          onComplete();
        }
        return;
      }
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(rafId);
      if (skipTimerRef.current !== null) {
        window.clearTimeout(skipTimerRef.current);
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [durationMs]);

  const handleSkip = () => {
    setExiting(true);
    if (skipTimerRef.current !== null) {
      window.clearTimeout(skipTimerRef.current);
    }
    skipTimerRef.current = window.setTimeout(onComplete, 220);
  };

  const statusLabel =
    progress < 30
      ? 'Rassemblement de l’écosystème EcoPark…'
      : progress < 68
      ? 'Initialisation de la billetterie QR & du mode hors ligne…'
      : progress < 94
      ? 'Synchronisation des services et de la caisse…'
      : 'Bienvenue sur EcoPark Cameroun';

  return (
    <div
      role="status"
      aria-live="polite"
      aria-label="Chargement d’EcoPark Cameroun"
      className={`fixed inset-0 z-[100] flex flex-col items-center justify-center overflow-hidden bg-gradient-to-br from-[#041B0F] via-[#093820] to-[#062415] text-white transition-all duration-500 ${
        exiting ? 'opacity-0 scale-[1.03] pointer-events-none' : 'opacity-100 scale-100'
      }`}
    >
      {/* Subtle radial botanical background depth */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_50%_48%,rgba(82,229,38,0.18)_0%,rgba(14,90,51,0.12)_35%,transparent_68%)]"
      />

      {/* Skip button (discreet, top-right) */}
      <button
        type="button"
        onClick={handleSkip}
        className="absolute top-5 right-5 z-20 min-h-[36px] px-3.5 rounded-[10px] bg-white/[0.08] hover:bg-white/[0.15] border border-white/15 hover:border-[#52E526]/50 backdrop-blur-md text-xs font-medium text-emerald-100 transition-all cursor-pointer"
      >
        Passer
      </button>

      {/* Center Stage: Converging Leaves + Neon Ring + Official Transparent Logo */}
      <div className="relative flex flex-col items-center justify-center px-6 w-full max-w-md">
        <div className="relative w-64 h-64 sm:w-72 sm:h-72 flex items-center justify-center">
          {/* Converging Botanical Leaves */}
          <div aria-hidden="true" className="pointer-events-none absolute inset-0 flex items-center justify-center">
            {LEAVES.map((leaf) => (
              <svg
                key={leaf.id}
                width={leaf.size}
                height={leaf.size}
                viewBox="0 0 48 48"
                fill="none"
                className="absolute eco-leaf-fly"
                style={
                  {
                    '--leaf-x': leaf.x,
                    '--leaf-y': leaf.y,
                    '--leaf-rot-start': leaf.rotStart,
                    '--leaf-rot-mid': leaf.rotMid,
                    '--leaf-rot-end': leaf.rotEnd,
                    '--leaf-delay': leaf.delay,
                    filter: 'drop-shadow(0 0 10px rgba(82, 229, 38, 0.55))',
                  } as React.CSSProperties
                }
              >
                <path
                  d="M24 3C33.5 11.5 39 20.5 39 29C39 37.5 32.3 44 24 44C15.7 44 9 37.5 9 29C9 20.5 14.5 11.5 24 3Z"
                  fill={leaf.color}
                />
                <path
                  d="M24 9V41"
                  stroke={leaf.accent}
                  strokeWidth="2"
                  strokeLinecap="round"
                  opacity="0.85"
                />
                <path
                  d="M24 21L31 15M24 29L16 22M24 34L32 27"
                  stroke={leaf.accent}
                  strokeWidth="1.4"
                  strokeLinecap="round"
                  opacity="0.6"
                />
              </svg>
            ))}
          </div>

          {/* Luminous Neon Shockwave Ring on Convergence */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute w-48 h-48 rounded-full border-2 border-[#52E526]/80 shadow-[0_0_40px_rgba(82,229,38,0.65)] eco-splash-ring"
          />

          {/* Soft Breathing Emerald Halo */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute w-56 h-56 rounded-full bg-[#52E526]/18 blur-3xl eco-splash-aura"
          />

          {/* Frosted Emerald-Glass Emblem Disc + Official Transparent Logo */}
          <div className="relative z-10 w-56 h-56 sm:w-64 sm:h-64 rounded-full bg-white/[0.94] backdrop-blur-xl border border-[#52E526]/45 shadow-[0_24px_60px_-16px_rgba(0,0,0,0.65),0_0_42px_-6px_rgba(82,229,38,0.48)] flex items-center justify-center p-5 eco-splash-logo">
            <img
              src={OFFICIAL_LOGO_URL}
              alt="Logo officiel EcoPark Cameroun"
              className="w-full h-full object-contain select-none"
            />
          </div>
        </div>

        {/* Brand Caption & 5-Second Neon Progress Bar */}
        <div className="mt-7 w-full text-center space-y-3 eco-page-enter">
          <div>
            <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight text-white">
              EcoPark Cameroun
            </h1>
            <p className="text-xs sm:text-sm text-emerald-200/80 mt-1">{statusLabel}</p>
          </div>

          <div className="pt-2 space-y-2">
            <div className="h-2 w-full rounded-full bg-white/12 border border-[#52E526]/25 overflow-hidden backdrop-blur-md">
              <div
                className="h-full rounded-full eco-neon-bar transition-[width] duration-75 ease-linear"
                style={{ width: `${progress}%` }}
              />
            </div>
            <div className="flex items-center justify-center text-[11px] font-mono text-emerald-200/75 tabular-nums">
              <span className="font-semibold text-[#65EC3B]">{progress} %</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
