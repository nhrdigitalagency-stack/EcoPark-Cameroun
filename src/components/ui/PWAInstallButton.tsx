import React, { useState } from 'react';
import { Download, Smartphone, X } from 'lucide-react';
import { usePWAInstall } from '../../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  compact?: boolean;
}

export function PWAInstallButton({ compact = false }: PWAInstallButtonProps) {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  if (isInstalled) return null;

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={install}
        className={`inline-flex items-center justify-center gap-1.5 rounded-[10px] border border-[#0E5A33] bg-[#E8F5E0] hover:bg-[#d8efc9] text-[#0E5A33] font-semibold transition-colors cursor-pointer whitespace-nowrap ${
          compact ? 'min-h-[40px] px-3 text-xs' : 'min-h-[42px] px-4 text-xs'
        }`}
      >
        <Download className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        <span>Installer l’app</span>
      </button>
    );
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setShowGuide(true)}
        title="Installer EcoPark sur cet appareil (mode hors ligne PWA)"
        className={`inline-flex items-center justify-center gap-1.5 rounded-[10px] border border-[#E2E8DF] bg-white hover:bg-[#F5F7F3] text-[#14281D] font-semibold transition-colors cursor-pointer whitespace-nowrap ${
          compact ? 'min-h-[40px] px-3 text-xs' : 'min-h-[42px] px-4 text-xs'
        }`}
      >
        <Smartphone className="w-3.5 h-3.5 text-[#0E5A33] shrink-0" aria-hidden="true" />
        <span className={compact ? 'hidden xl:inline' : ''}>Installer PWA</span>
      </button>

      {showGuide && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Installer l’application EcoPark"
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#14281D]/55 p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setShowGuide(false);
          }}
        >
          <div className="w-full max-w-md rounded-[12px] bg-white border border-[#E2E8DF] shadow-xl p-6 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-base font-bold text-[#14281D]">
                  Installer EcoPark Cameroun (PWA)
                </h3>
                <p className="text-xs text-[#5F7367] mt-0.5">
                  Accès hors ligne garanti sur tablettes et smartphones du parc.
                </p>
              </div>
              <button
                type="button"
                aria-label="Fermer"
                onClick={() => setShowGuide(false)}
                className="p-1.5 rounded-[8px] text-[#5F7367] hover:bg-[#F5F7F3] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {isIOS ? (
              <ol className="text-sm text-[#14281D] space-y-2 list-decimal pl-5">
                <li>
                  Appuyez sur le bouton <strong>Partager</strong> dans la barre de Safari.
                </li>
                <li>
                  Faites défiler et choisissez <strong>Sur l’écran d’accueil</strong>.
                </li>
                <li>
                  Validez en appuyant sur <strong>Ajouter</strong>.
                </li>
              </ol>
            ) : (
              <ol className="text-sm text-[#14281D] space-y-2 list-decimal pl-5">
                <li>
                  Ouvrez le menu du navigateur (Chrome, Edge ou Android) ou cliquez sur l’icône
                  d’installation dans la barre d’adresse.
                </li>
                <li>
                  Sélectionnez <strong>Installer l’application</strong> ou{' '}
                  <strong>Ajouter à l’écran d’accueil</strong>.
                </li>
                <li>
                  Les données hors ligne sont sauvegardées dans <strong>IndexedDB</strong> et
                  l’interface reste disponible sans Internet via le <strong>Service Worker</strong>.
                </li>
              </ol>
            )}

            <button
              type="button"
              onClick={() => setShowGuide(false)}
              className="w-full min-h-[42px] rounded-[10px] bg-[#0E5A33] hover:bg-[#0A3F25] text-white text-sm font-semibold cursor-pointer"
            >
              Compris
            </button>
          </div>
        </div>
      )}
    </>
  );
}
