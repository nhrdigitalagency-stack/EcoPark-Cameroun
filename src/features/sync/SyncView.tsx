import React, { useEffect, useState } from 'react';
import {
  Wifi,
  WifiOff,
  RefreshCw,
  CheckCircle2,
  Ban,
  ShieldAlert,
  HardDrive,
  CloudUpload,
  CloudDownload,
} from 'lucide-react';
import { toast } from 'sonner';
import { PWAInstallButton } from '../../components/ui/PWAInstallButton';
import { SyncStatusLabel } from '../../components/ui/StatusIndicator';
import type { ParkStateSnapshot } from '../../data/seed';
import { formatDateTime } from '../../lib/format';
import { idbGetStorageStats } from '../../lib/indexedDb';
import { PERMISSIONS } from '../../lib/permissions';
import { useParkStore } from '../../store/ParkStoreContext';

export function SyncView() {
  const {
    state,
    currentUser,
    isOffline,
    setSimulatedOffline,
    outbox,
    lastSyncAt,
    syncOutbox,
    retrySyncOp,
    forceSyncOp,
    abandonSyncOp,
    replaceStateFromCloud,
  } = useParkStore();

  const tz = state.settings.timezone;
  const [reasonInput, setReasonInput] = useState<Record<string, string>>({});
  const [idbStats, setIdbStats] = useState<{
    available: boolean;
    cachedTickets: number;
    queuedOps: number;
    lastSavedAt: string | null;
  }>({ available: false, cachedTickets: 0, queuedOps: 0, lastSavedAt: null });
  const [swReady, setSwReady] = useState(false);
  const [cloudBusy, setCloudBusy] = useState(false);

  useEffect(() => {
    idbGetStorageStats().then(setIdbStats).catch(() => undefined);
    if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
      navigator.serviceWorker
        .getRegistrations()
        .then((regs) => setSwReady(regs.length > 0))
        .catch(() => setSwReady(false));
    }
  }, [state.tickets.length, outbox.length, lastSyncAt]);

  const handleCloudPush = async () => {
    if (isOffline) {
      toast.error('Reconnectez-vous pour synchroniser vers Supabase.');
      return;
    }
    setCloudBusy(true);
    try {
      const resp = await fetch('/api/sync/supabase-push', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ snapshot: state }),
      });
      const json = (await resp.json()) as { ok?: boolean; message?: string };
      if (!resp.ok || !json.ok) {
        toast.info(json.message || 'Supabase en attente de configuration (Secrets).');
      } else {
        toast.success(json.message || 'Instantané envoyé vers Supabase.');
      }
    } catch {
      toast.error('Impossible de joindre le serveur de synchronisation.');
    } finally {
      setCloudBusy(false);
    }
  };

  const handleCloudPull = async () => {
    if (isOffline) {
      toast.error('Reconnectez-vous pour charger depuis Supabase.');
      return;
    }
    setCloudBusy(true);
    try {
      const resp = await fetch('/api/sync/supabase-pull');
      const json = (await resp.json()) as {
        ok?: boolean;
        message?: string;
        snapshot?: ParkStateSnapshot | null;
      };
      if (!resp.ok || !json.ok) {
        toast.info(json.message || 'Supabase en attente de configuration (Secrets).');
      } else if (!json.snapshot) {
        toast.info('Aucune sauvegarde cloud trouvée dans Supabase pour le moment.');
      } else {
        const res = replaceStateFromCloud(json.snapshot);
        if (res.ok) toast.success(res.message);
        else toast.error(res.message);
      }
    } catch {
      toast.error('Impossible de joindre le serveur de synchronisation.');
    } finally {
      setCloudBusy(false);
    }
  };

  const pendingCount = outbox.filter((o) => o.status === 'pending').length;
  const conflictCount = outbox.filter((o) => o.status === 'conflict').length;
  const doneCount = outbox.filter((o) => o.status === 'done').length;

  const handleManualSync = () => {
    if (isOffline) {
      toast.error('Impossible de synchroniser tant que le poste est hors ligne.');
      return;
    }
    const res = syncOutbox();
    toast.success(
      res.synced > 0
        ? `${res.synced} opération(s) synchronisée(s) sans doublon.`
        : 'Aucune opération en attente.'
    );
  };

  return (
    <div className="space-y-6">
      {/* Status Banner */}
      <section className="bg-white rounded-[12px] border border-[#E2E8DF] p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-5">
        <div className="space-y-1.5">
          <div className="flex items-center gap-2 text-sm font-bold text-[#14281D]">
            {isOffline ? (
              <>
                <WifiOff className="w-5 h-5 text-[#D97706]" />
                <span>Poste actuellement en mode hors ligne</span>
              </>
            ) : (
              <>
                <Wifi className="w-5 h-5 text-[#16A34A]" />
                <span>Connexion active — Synchronisation automatique prête</span>
              </>
            )}
          </div>
          <p className="text-xs text-[#5F7367]">
            Dernière synchronisation :{' '}
            <strong className="font-mono">{formatDateTime(lastSyncAt, tz)}</strong> · Chaque
            opération hors ligne reçoit un identifiant idempotent UUID et une référence temporaire TMP-.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => setSimulatedOffline(!isOffline)}
            className="min-h-[42px] px-4 rounded-[10px] border border-[#E2E8DF] hover:bg-[#F5F7F3] text-xs font-semibold text-[#14281D] cursor-pointer"
          >
            {isOffline ? 'Rétablir le réseau' : 'Simuler coupure réseau'}
          </button>
          <button
            type="button"
            disabled={isOffline}
            onClick={handleManualSync}
            className="min-h-[42px] px-4 rounded-[10px] bg-[#0E5A33] hover:bg-[#0A3F25] disabled:opacity-40 text-white text-xs font-semibold inline-flex items-center gap-2 cursor-pointer"
          >
            <RefreshCw className="w-4 h-4" />
            <span>Synchroniser maintenant</span>
          </button>
        </div>
      </section>

      {/* PWA, IndexedDB & Supabase Cloud Sync Strip */}
      <section className="bg-white rounded-[12px] border border-[#E2E8DF] p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-sm font-bold text-[#14281D]">
            <HardDrive className="w-4 h-4 text-[#0E5A33]" />
            <span>Mode PWA installable (Service Worker + IndexedDB)</span>
          </div>
          <p className="text-xs text-[#5F7367]">
            IndexedDB :{' '}
            <strong className="text-[#14281D]">
              {idbStats.available ? 'Actif' : 'Indisponible'}
            </strong>{' '}
            · <strong className="font-mono">{idbStats.cachedTickets}</strong> billets en cache QR ·{' '}
            Service Worker :{' '}
            <strong className="text-[#0E5A33]">{swReady ? 'Enregistré' : 'Prêt au démarrage'}</strong>
            {idbStats.lastSavedAt ? ` · Dernière écriture ${formatDateTime(idbStats.lastSavedAt, tz)}` : ''}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <PWAInstallButton />
          <button
            type="button"
            disabled={isOffline || cloudBusy}
            onClick={handleCloudPush}
            className="min-h-[40px] px-3.5 rounded-[10px] border border-[#0E5A33] text-[#0E5A33] hover:bg-[#E8F5E0] disabled:opacity-40 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <CloudUpload className="w-4 h-4" />
            <span>Envoyer vers Supabase</span>
          </button>
          <button
            type="button"
            disabled={isOffline || cloudBusy}
            onClick={handleCloudPull}
            className="min-h-[40px] px-3.5 rounded-[10px] border border-[#E2E8DF] hover:bg-[#F5F7F3] disabled:opacity-40 text-xs font-semibold text-[#14281D] inline-flex items-center gap-1.5 cursor-pointer"
          >
            <CloudDownload className="w-4 h-4" />
            <span>Charger depuis Supabase</span>
          </button>
        </div>
      </section>

      {/* Counters & Offline Matrix */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-5 grid grid-cols-3 gap-3">
          <div className="bg-white rounded-[12px] border border-[#E2E8DF] p-4">
            <div className="text-xs text-[#5F7367]">En attente</div>
            <div className="text-2xl font-bold font-mono tabular-nums text-[#D97706] mt-1">
              {pendingCount}
            </div>
          </div>
          <div className="bg-white rounded-[12px] border border-[#E2E8DF] p-4">
            <div className="text-xs text-[#5F7367]">Synchronisées</div>
            <div className="text-2xl font-bold font-mono tabular-nums text-[#16A34A] mt-1">
              {doneCount}
            </div>
          </div>
          <div className="bg-white rounded-[12px] border border-[#E2E8DF] p-4">
            <div className="text-xs text-[#5F7367]">Conflits</div>
            <div className="text-2xl font-bold font-mono tabular-nums text-[#DC2626] mt-1">
              {conflictCount}
            </div>
          </div>
        </div>

        <div className="lg:col-span-7 bg-white rounded-[12px] border border-[#E2E8DF] p-5 grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
          <div>
            <div className="font-bold text-[#16A34A] flex items-center gap-1.5 mb-1.5">
              <CheckCircle2 className="w-4 h-4" />
              <span>Autorisé hors ligne</span>
            </div>
            <p className="text-[#5F7367] leading-relaxed">
              Entrées, sorties, validation de billets QR (sur instantané du jour), paiements
              Espèces ou Mobile Money (avec référence), création de réservations.
            </p>
          </div>
          <div>
            <div className="font-bold text-[#DC2626] flex items-center gap-1.5 mb-1.5">
              <Ban className="w-4 h-4" />
              <span>Bloqué hors ligne (sécurité)</span>
            </div>
            <p className="text-[#5F7367] leading-relaxed">
              Remboursements, corrections de mouvements, modification des tarifs, gestion des
              utilisateurs, clôture de caisse, exports.
            </p>
          </div>
        </div>
      </div>

      {/* Outbox Operations Table */}
      <section className="bg-white rounded-[12px] border border-[#E2E8DF] overflow-hidden">
        <div className="px-5 py-4 border-b border-[#E2E8DF] flex items-center justify-between">
          <h2 className="text-base font-bold text-[#14281D]">File d’attente locale (Outbox)</h2>
          <span className="text-xs text-[#5F7367]">
            Instantané local : {state.services.length} tarifs · {state.tickets.length} billets ·{' '}
            {state.visits.filter((v) => v.status === 'en_cours').length} visites présentes
          </span>
        </div>

        {outbox.length === 0 ? (
          <div className="p-8 text-center text-sm text-[#5F7367]">
            Aucune opération dans la file hors ligne. Activez « Simuler coupure réseau » puis
            enregistrez une entrée ou un paiement pour tester la reprise sans doublons.
          </div>
        ) : (
          <div className="divide-y divide-[#E2E8DF]">
            {outbox.map((op) => (
              <div key={op.clientOpId} className="p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3 text-xs">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono font-bold text-[#0E5A33]">{op.tempRef}</span>
                    {op.serverRef && op.serverRef !== op.tempRef && (
                      <span className="font-mono text-[#16A34A]">→ {op.serverRef}</span>
                    )}
                    <span className="font-semibold text-[#14281D]">{op.summary}</span>
                  </div>
                  <div className="text-[#5F7367]">
                    {op.opType} · par {op.createdByName} · {formatDateTime(op.createdAt, tz)} · UUID{' '}
                    <span className="font-mono">{op.clientOpId.slice(0, 8)}</span>
                  </div>
                  {op.errorMessage && (
                    <div className="text-[#DC2626] font-medium">Conflit : {op.errorMessage}</div>
                  )}
                  {op.resolutionNote && (
                    <div className="text-[#0E5A33] font-medium">{op.resolutionNote}</div>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <SyncStatusLabel status={op.status} />
                  {(op.status === 'pending' || op.status === 'conflict') && (
                    <>
                      <input
                        type="text"
                        placeholder="Motif si forcer/abandonner"
                        value={reasonInput[op.clientOpId] ?? ''}
                        onChange={(e) =>
                          setReasonInput((prev) => ({ ...prev, [op.clientOpId]: e.target.value }))
                        }
                        className="min-h-[34px] px-2.5 rounded-[8px] border border-[#E2E8DF] text-xs"
                      />
                      <button
                        type="button"
                        disabled={isOffline}
                        onClick={() => {
                          const res = retrySyncOp(op.clientOpId);
                          if (!res.ok) toast.error(res.message);
                          else toast.success(res.message);
                        }}
                        className="px-2.5 py-1.5 rounded-[8px] border border-[#E2E8DF] hover:bg-[#F5F7F3] disabled:opacity-45 font-semibold cursor-pointer"
                      >
                        Réessayer
                      </button>
                      {PERMISSIONS.canForceSyncConflict(currentUser) && op.status === 'conflict' && (
                        <button
                          type="button"
                          onClick={() => {
                            const res = forceSyncOp(op.clientOpId, reasonInput[op.clientOpId] ?? '');
                            if (!res.ok) toast.error(res.message);
                            else toast.success(res.message);
                          }}
                          className="px-2.5 py-1.5 rounded-[8px] bg-[#D97706] text-white font-semibold inline-flex items-center gap-1 cursor-pointer"
                        >
                          <ShieldAlert className="w-3.5 h-3.5" />
                          <span>Forcer</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          const res = abandonSyncOp(op.clientOpId, reasonInput[op.clientOpId] ?? '');
                          if (!res.ok) toast.error(res.message);
                          else toast.success(res.message);
                        }}
                        className="px-2.5 py-1.5 rounded-[8px] border border-red-200 text-[#DC2626] font-semibold cursor-pointer"
                      >
                        Abandonner
                      </button>
                    </>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
