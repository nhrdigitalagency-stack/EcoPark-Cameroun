import React, { useEffect, useRef, useState } from 'react';
import {
  Settings,
  Tag,
  Plus,
  Edit3,
  History,
  ShieldCheck,
  RotateCcw,
  Download,
  Upload,
  Cloud,
  Database,
  HardDrive,
  Mail,
  CheckCircle2,
  AlertCircle,
  RefreshCw,
  CloudDownload,
} from 'lucide-react';
import { toast } from 'sonner';
import { Modal } from '../../components/ui/Modal';
import { StatusText } from '../../components/ui/StatusIndicator';
import { PAYMENT_METHOD_LABELS, SERVICE_CATEGORY_LABELS } from '../../lib/exports';
import { formatCurrency, formatDateTime } from '../../lib/format';
import { useParkStore } from '../../store/ParkStoreContext';
import type { PaymentMethod, ServiceCategory, ServiceItem } from '../../types/ecopark';

const ALL_METHODS: PaymentMethod[] = ['especes', 'mobile_money', 'carte', 'virement', 'autre'];
const ALL_CATEGORIES: ServiceCategory[] = [
  'entree',
  'visite_guidee',
  'loisir',
  'restauration',
  'hebergement',
  'espace',
  'evenement',
];

interface SettingsViewProps {
  routeSegments?: string[];
  onSubPathChange?: (segments: string[]) => void;
}

export function SettingsView({ routeSegments, onSubPathChange }: SettingsViewProps = {}) {
  const {
    state,
    updateSettings,
    createService,
    updateService,
    anonymizeOldCustomers,
    restoreBackup,
    authFetch,
    syncWithCloudNow,
    resetLocalData,
  } = useParkStore();
  const backupInputRef = useRef<HTMLInputElement | null>(null);

  const tz = state.settings.timezone;
  const currency = state.settings.currency;

  const [tab, setTab] = useState<'park' | 'tarifs' | 'history' | 'integrations'>(() => {
    const seg0 = routeSegments?.[0];
    if (seg0 === 'tarifs') return 'tarifs';
    if (seg0 === 'historique-tarifs') return 'history';
    if (seg0 === 'integrations') return 'integrations';
    return 'park';
  });
  const [confirmReset, setConfirmReset] = useState(false);
  const [form, setForm] = useState(state.settings);
  const [cloudStatus, setCloudStatus] = useState<{
    supabaseConfigured: boolean;
    r2Configured: boolean;
    resendConfigured: boolean;
    r2Bucket: string;
    missingSecrets: string[];
  } | null>(null);
  const [cloudLoading, setCloudLoading] = useState(false);
  const [cloudActionBusy, setCloudActionBusy] = useState<null | 'push' | 'pull' | 'r2' | 'email'>(null);
  const [testEmailAddr, setTestEmailAddr] = useState(state.settings.email);

  useEffect(() => {
    setForm(state.settings);
    setTestEmailAddr((prev) => prev || state.settings.email);
  }, [state.settings]);

  const loadCloudStatus = async () => {
    setCloudLoading(true);
    try {
      const resp = await fetch('/api/integrations/status');
      if (resp.ok) {
        const data = await resp.json();
        setCloudStatus(data);
      }
    } catch {
      setCloudStatus(null);
    } finally {
      setCloudLoading(false);
    }
  };

  useEffect(() => {
    if (tab === 'integrations') {
      void loadCloudStatus();
    }
  }, [tab]);

  // Service modals
  const [newServiceOpen, setNewServiceOpen] = useState(
    () => routeSegments?.[1] === 'nouvelle-prestation'
  );
  const [editService, setEditService] = useState<ServiceItem | null>(() => {
    if (routeSegments?.[0] === 'tarifs' && routeSegments[1] && routeSegments[1] !== 'nouvelle-prestation') {
      return state.services.find((s) => s.code === routeSegments[1]) ?? null;
    }
    return null;
  });



  const [srvCode, setSrvCode] = useState('');
  const [srvName, setSrvName] = useState('');
  const [srvDesc, setSrvDesc] = useState('');
  const [srvCat, setSrvCat] = useState<ServiceCategory>('entree');
  const [srvPrice, setSrvPrice] = useState(2000);
  const [srvPresence, setSrvPresence] = useState(true);
  const [srvReqRes, setSrvReqRes] = useState(false);
  const [srvCapDay, setSrvCapDay] = useState<string>('');
  const [srvCapSlot, setSrvCapSlot] = useState<string>('');
  const [srvConditions, setSrvConditions] = useState('');
  const [srvActive, setSrvActive] = useState(true);
  const [priceReason, setPriceReason] = useState('');

  const toggleMethod = (m: PaymentMethod) => {
    setForm((prev) => ({
      ...prev,
      activePaymentMethods: prev.activePaymentMethods.includes(m)
        ? prev.activePaymentMethods.filter((x) => x !== m)
        : [...prev.activePaymentMethods, m],
    }));
  };

  const handleSaveSettings = (e: React.FormEvent) => {
    e.preventDefault();
    const res = updateSettings(form);
    if (!res.ok) toast.error(res.message);
    else toast.success(res.message);
  };

  const openCreateService = () => {
    setSrvCode('');
    setSrvName('');
    setSrvDesc('');
    setSrvCat('loisir');
    setSrvPrice(3000);
    setSrvPresence(false);
    setSrvReqRes(false);
    setSrvCapDay('');
    setSrvCapSlot('');
    setSrvConditions('');
    setNewServiceOpen(true);
  };

  const openEditService = (s: ServiceItem) => {
    setEditService(s);
    setSrvCode(s.code);
    setSrvName(s.name);
    setSrvDesc(s.description);
    setSrvCat(s.category);
    setSrvPrice(s.unitPrice);
    setSrvPresence(s.countsForPresence);
    setSrvReqRes(s.requiresReservation);
    setSrvCapDay(s.capacityPerDay ? String(s.capacityPerDay) : '');
    setSrvCapSlot(s.capacityPerSlot ? String(s.capacityPerSlot) : '');
    setSrvConditions(s.conditions);
    setSrvActive(s.isActive);
    setPriceReason('');
  };

  const handleCreateService = (e: React.FormEvent) => {
    e.preventDefault();
    const res = createService({
      code: srvCode,
      name: srvName,
      description: srvDesc,
      category: srvCat,
      unitPrice: srvPrice,
      countsForPresence: srvPresence,
      capacityPerDay: srvCapDay ? parseInt(srvCapDay, 10) : null,
      capacityPerSlot: srvCapSlot ? parseInt(srvCapSlot, 10) : null,
      requiresReservation: srvReqRes,
      conditions: srvConditions,
    });
    if (!res.ok) {
      toast.error(res.message);
      return;
    }
    toast.success(res.message);
    setNewServiceOpen(false);
  };

  const handleUpdateService = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editService) return;
    const res = updateService(
      editService.id,
      {
        name: srvName,
        description: srvDesc,
        category: srvCat,
        unitPrice: srvPrice,
        countsForPresence: srvPresence,
        capacityPerDay: srvCapDay ? parseInt(srvCapDay, 10) : null,
        capacityPerSlot: srvCapSlot ? parseInt(srvCapSlot, 10) : null,
        requiresReservation: srvReqRes,
        conditions: srvConditions,
        isActive: srvActive,
      },
      priceReason
    );
    if (!res.ok) {
      toast.error(res.message);
      return;
    }
    toast.success(res.message);
    setEditService(null);
  };

  return (
    <div className="space-y-5">
      {/* Sub-tabs */}
      <div className="bg-white rounded-[12px] border border-[#E2E8DF] p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1 p-1 rounded-[10px] bg-[#F5F7F3] border border-[#E2E8DF]">
          <button
            type="button"
            onClick={() => setTab('park')}
            className={`min-h-[38px] px-3.5 rounded-[8px] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer ${
              tab === 'park' ? 'bg-white text-[#0E5A33] shadow-xs' : 'text-[#5F7367]'
            }`}
          >
            <Settings className="w-4 h-4" />
            <span>Identité & règles</span>
          </button>
          <button
            type="button"
            onClick={() => setTab('tarifs')}
            className={`min-h-[38px] px-3.5 rounded-[8px] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer ${
              tab === 'tarifs' ? 'bg-white text-[#0E5A33] shadow-xs' : 'text-[#5F7367]'
            }`}
          >
            <Tag className="w-4 h-4" />
            <span>Tarifs & prestations ({state.services.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setTab('history')}
            className={`min-h-[38px] px-3.5 rounded-[8px] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer ${
              tab === 'history' ? 'bg-white text-[#0E5A33] shadow-xs' : 'text-[#5F7367]'
            }`}
          >
            <History className="w-4 h-4" />
            <span>Historique tarifs ({state.priceHistory.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setTab('integrations')}
            className={`min-h-[38px] px-3.5 rounded-[8px] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer ${
              tab === 'integrations' ? 'bg-white text-[#0E5A33] shadow-xs' : 'text-[#5F7367]'
            }`}
          >
            <Cloud className="w-4 h-4" />
            <span>Intégrations Cloud</span>
          </button>
        </div>

        {tab === 'tarifs' && (
          <button
            type="button"
            onClick={openCreateService}
            className="min-h-[40px] px-4 rounded-[10px] bg-[#0E5A33] hover:bg-[#0A3F25] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>Nouvelle prestation</span>
          </button>
        )}
      </div>

      {/* PARK SETTINGS TAB */}
      {tab === 'park' && (
        <form onSubmit={handleSaveSettings} className="space-y-5">
          <div className="bg-white rounded-[12px] border border-[#E2E8DF] p-6 space-y-5">
            <h2 className="text-base font-bold text-[#14281D]">Identité et coordonnées du parc</h2>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label htmlFor="st-name" className="block text-xs font-semibold text-[#14281D] mb-1">
                  Nom officiel du parc
                </label>
                <input
                  id="st-name"
                  type="text"
                  value={form.parkName}
                  onChange={(e) => setForm({ ...form, parkName: e.target.value })}
                  className="w-full min-h-[42px] px-3 rounded-[10px] border border-[#E2E8DF] text-sm"
                />
              </div>
              <div>
                <label htmlFor="st-hours" className="block text-xs font-semibold text-[#14281D] mb-1">
                  Horaires d’ouverture
                </label>
                <input
                  id="st-hours"
                  type="text"
                  value={form.openingHours}
                  onChange={(e) => setForm({ ...form, openingHours: e.target.value })}
                  className="w-full min-h-[42px] px-3 rounded-[10px] border border-[#E2E8DF] text-sm"
                />
              </div>
              <div className="md:col-span-2">
                <label htmlFor="st-addr" className="block text-xs font-semibold text-[#14281D] mb-1">
                  Adresse complète (affichée sur les reçus et rapports)
                </label>
                <input
                  id="st-addr"
                  type="text"
                  value={form.address}
                  onChange={(e) => setForm({ ...form, address: e.target.value })}
                  className="w-full min-h-[42px] px-3 rounded-[10px] border border-[#E2E8DF] text-sm"
                />
              </div>
              <div>
                <label htmlFor="st-phone" className="block text-xs font-semibold text-[#14281D] mb-1">
                  Téléphone
                </label>
                <input
                  id="st-phone"
                  type="text"
                  value={form.phone}
                  onChange={(e) => setForm({ ...form, phone: e.target.value })}
                  className="w-full min-h-[42px] px-3 rounded-[10px] border border-[#E2E8DF] text-sm"
                />
              </div>
              <div>
                <label htmlFor="st-email" className="block text-xs font-semibold text-[#14281D] mb-1">
                  E-mail de contact
                </label>
                <input
                  id="st-email"
                  type="email"
                  value={form.email}
                  onChange={(e) => setForm({ ...form, email: e.target.value })}
                  className="w-full min-h-[42px] px-3 rounded-[10px] border border-[#E2E8DF] text-sm"
                />
              </div>
            </div>
          </div>

          <div className="bg-white rounded-[12px] border border-[#E2E8DF] p-6 space-y-5">
            <h2 className="text-base font-bold text-[#14281D]">Capacité, devise, caisse et sécurité</h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div>
                <label htmlFor="st-cap" className="block text-xs font-semibold text-[#14281D] mb-1">
                  Capacité maximale (pers.)
                </label>
                <input
                  id="st-cap"
                  type="number"
                  min={10}
                  value={form.maxCapacity}
                  onChange={(e) => setForm({ ...form, maxCapacity: Math.max(10, parseInt(e.target.value || '100', 10)) })}
                  className="w-full min-h-[42px] px-3 rounded-[10px] border border-[#E2E8DF] font-mono text-sm"
                />
              </div>
              <div>
                <label htmlFor="st-cur" className="block text-xs font-semibold text-[#14281D] mb-1">
                  Devise affichée
                </label>
                <input
                  id="st-cur"
                  type="text"
                  value={form.currency}
                  onChange={(e) => setForm({ ...form, currency: e.target.value })}
                  className="w-full min-h-[42px] px-3 rounded-[10px] border border-[#E2E8DF] text-sm"
                />
              </div>
              <div>
                <label htmlFor="st-tz" className="block text-xs font-semibold text-[#14281D] mb-1">
                  Fuseau horaire
                </label>
                <input
                  id="st-tz"
                  type="text"
                  value={form.timezone}
                  onChange={(e) => setForm({ ...form, timezone: e.target.value })}
                  className="w-full min-h-[42px] px-3 rounded-[10px] border border-[#E2E8DF] font-mono text-sm"
                />
              </div>
              <div>
                <label htmlFor="st-var" className="block text-xs font-semibold text-[#14281D] mb-1">
                  Seuil alerte écart caisse ({form.currency})
                </label>
                <input
                  id="st-var"
                  type="number"
                  min={0}
                  value={form.cashVarianceThreshold}
                  onChange={(e) =>
                    setForm({ ...form, cashVarianceThreshold: Math.max(0, parseInt(e.target.value || '0', 10)) })
                  }
                  className="w-full min-h-[42px] px-3 rounded-[10px] border border-[#E2E8DF] font-mono text-sm"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor="st-timeout" className="block text-xs font-semibold text-[#14281D] mb-1">
                  Expiration session inactivité (minutes)
                </label>
                <input
                  id="st-timeout"
                  type="number"
                  min={5}
                  max={240}
                  value={form.sessionTimeoutMinutes}
                  onChange={(e) =>
                    setForm({ ...form, sessionTimeoutMinutes: Math.max(5, parseInt(e.target.value || '30', 10)) })
                  }
                  className="w-full min-h-[42px] px-3 rounded-[10px] border border-[#E2E8DF] font-mono text-sm"
                />
              </div>
              <div>
                <label htmlFor="st-ret" className="block text-xs font-semibold text-[#14281D] mb-1">
                  Conservation données clients (mois — règle R16)
                </label>
                <input
                  id="st-ret"
                  type="number"
                  min={1}
                  max={120}
                  value={form.dataRetentionMonths}
                  onChange={(e) =>
                    setForm({ ...form, dataRetentionMonths: Math.max(1, parseInt(e.target.value || '24', 10)) })
                  }
                  className="w-full min-h-[42px] px-3 rounded-[10px] border border-[#E2E8DF] font-mono text-sm"
                />
              </div>
            </div>

            <div>
              <span className="block text-xs font-semibold text-[#14281D] mb-2">
                Moyens de paiement actifs à la caisse
              </span>
              <div className="flex flex-wrap gap-2">
                {ALL_METHODS.map((m) => (
                  <label
                    key={m}
                    className="inline-flex items-center gap-2 px-3 py-2 rounded-[10px] border border-[#E2E8DF] text-xs font-medium cursor-pointer"
                  >
                    <input
                      type="checkbox"
                      checked={form.activePaymentMethods.includes(m)}
                      onChange={() => toggleMethod(m)}
                      className="w-4 h-4 accent-[#0E5A33]"
                    />
                    <span>{PAYMENT_METHOD_LABELS[m]}</span>
                  </label>
                ))}
              </div>
            </div>

            <label className="flex items-center gap-2.5 text-sm text-[#14281D] cursor-pointer">
              <input
                type="checkbox"
                checked={form.allowReentry}
                onChange={(e) => setForm({ ...form, allowReentry: e.target.checked })}
                className="w-4 h-4 accent-[#0E5A33]"
              />
              <span>Autoriser la réentrée le même jour après validation de sortie</span>
            </label>

            <div>
              <label htmlFor="st-footer" className="block text-xs font-semibold text-[#14281D] mb-1">
                Pied de reçu imprimé / PDF
              </label>
              <textarea
                id="st-footer"
                rows={2}
                value={form.receiptFooter}
                onChange={(e) => setForm({ ...form, receiptFooter: e.target.value })}
                className="w-full px-3 py-2 rounded-[10px] border border-[#E2E8DF] text-sm"
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-4 border-t border-[#E2E8DF]">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
                    const url = URL.createObjectURL(blob);
                    const a = document.createElement('a');
                    a.href = url;
                    a.download = `ecopark-sauvegarde-${new Date().toISOString().slice(0, 10)}.json`;
                    a.click();
                    URL.revokeObjectURL(url);
                    toast.success('Sauvegarde JSON téléchargée.');
                  }}
                  className="min-h-[40px] px-3.5 rounded-[10px] border border-[#0E5A33] text-[#0E5A33] hover:bg-[#E8F5E0] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Exporter sauvegarde</span>
                </button>
                <button
                  type="button"
                  onClick={() => backupInputRef.current?.click()}
                  className="min-h-[40px] px-3.5 rounded-[10px] border border-[#E2E8DF] hover:bg-[#F5F7F3] text-xs font-semibold text-[#14281D] inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span>Restaurer (.json)</span>
                </button>
                <input
                  ref={backupInputRef}
                  type="file"
                  accept="application/json,.json"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (!file) return;
                    const reader = new FileReader();
                    reader.onload = () => {
                      const res = restoreBackup(String(reader.result ?? ''));
                      if (!res.ok) toast.error(res.message);
                      else toast.success(res.message);
                    };
                    reader.readAsText(file);
                    e.target.value = '';
                  }}
                />
                <button
                  type="button"
                  onClick={() => {
                    const res = anonymizeOldCustomers();
                    toast.info(res.message);
                  }}
                  className="min-h-[40px] px-3.5 rounded-[10px] border border-[#E2E8DF] hover:bg-[#F5F7F3] text-xs font-semibold text-[#14281D] inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <ShieldCheck className="w-4 h-4 text-[#0E5A33]" />
                  <span>Anonymisation (R16)</span>
                </button>
                {confirmReset ? (
                  <div className="inline-flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={async () => {
                        setConfirmReset(false);
                        const res = await resetLocalData();
                        if (res.ok) toast.success(res.message);
                        else toast.error(res.message);
                      }}
                      className="min-h-[40px] px-3 rounded-[10px] bg-[#DC2626] hover:bg-red-700 text-xs font-semibold text-white inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>Confirmer la remise à zéro</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmReset(false)}
                      className="min-h-[40px] px-3 rounded-[10px] border border-[#E2E8DF] hover:bg-[#F5F7F3] text-xs font-semibold text-[#5F7367] cursor-pointer"
                    >
                      Annuler
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmReset(true)}
                    className="min-h-[40px] px-3.5 rounded-[10px] border border-red-200 hover:bg-red-50 text-xs font-semibold text-[#DC2626] inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>Réinitialiser la base (zéro donnée)</span>
                  </button>
                )}
              </div>
              <button
                type="submit"
                className="min-h-[44px] px-5 rounded-[10px] bg-[#0E5A33] hover:bg-[#0A3F25] text-white text-sm font-semibold cursor-pointer"
              >
                Enregistrer les paramètres
              </button>
            </div>
          </div>
        </form>
      )}

      {/* TARIFS & SERVICES TAB */}
      {tab === 'tarifs' && (
        <div className="bg-white rounded-[12px] border border-[#E2E8DF] overflow-hidden">
          <div className="px-5 py-3.5 border-b border-[#E2E8DF] bg-[#E8F5E0]/50 text-xs text-[#14281D]">
            Configurez ici les prestations et tarifs officiels d’EcoPark Cameroun. Toute
            modification de prix exige un motif et n’affecte jamais les visites ou réservations déjà enregistrées (règle R10).
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#E2E8DF] bg-[#F5F7F3]/70 text-xs font-semibold text-[#5F7367]">
                  <th className="py-3 px-4">Code</th>
                  <th className="py-3 px-4">Prestation</th>
                  <th className="py-3 px-4">Catégorie</th>
                  <th className="py-3 px-4 text-right">Tarif unitaire</th>
                  <th className="py-3 px-4">Capacité / Règles</th>
                  <th className="py-3 px-4">Statut</th>
                  <th className="py-3 px-4 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E8DF] text-sm">
                {state.services.map((s) => (
                  <tr key={s.id} className="hover:bg-[#F5F7F3]/50">
                    <td className="py-3.5 px-4 font-mono text-xs font-semibold text-[#0E5A33]">{s.code}</td>
                    <td className="py-3.5 px-4">
                      <div className="font-semibold text-[#14281D]">{s.name}</div>
                      <div className="text-xs text-[#5F7367]">{s.description}</div>
                    </td>
                    <td className="py-3.5 px-4 text-xs text-[#5F7367]">
                      {SERVICE_CATEGORY_LABELS[s.category]}
                    </td>
                    <td className="py-3.5 px-4 text-right font-mono font-bold tabular-nums text-[#14281D]">
                      {formatCurrency(s.unitPrice, currency)}
                    </td>
                    <td className="py-3.5 px-4 text-xs text-[#5F7367]">
                      {s.capacityPerDay ? `${s.capacityPerDay}/jour` : 'Illimitée'}
                      {s.capacityPerSlot ? ` · ${s.capacityPerSlot}/créneau` : ''}
                      {s.requiresReservation ? ' · Rés. obligatoire' : ''}
                    </td>
                    <td className="py-3.5 px-4">
                      <StatusText label={s.isActive ? 'Actif' : 'Inactif'} tone={s.isActive ? 'success' : 'neutral'} />
                    </td>
                    <td className="py-3.5 px-4 text-right">
                      <button
                        type="button"
                        onClick={() => openEditService(s)}
                        className="px-3 py-1.5 rounded-[8px] border border-[#E2E8DF] hover:bg-[#F5F7F3] text-xs font-semibold text-[#14281D] inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                        <span>Éditer</span>
                      </button>
                    </td>
                  </tr>
                ))}
                {state.services.length === 0 && (
                  <tr>
                    <td colSpan={7} className="py-10 text-center text-sm text-[#5F7367]">
                      <div>Aucune prestation tarifaire n’est encore configurée.</div>
                      <button
                        type="button"
                        onClick={openCreateService}
                        className="mt-3 min-h-[38px] px-4 rounded-[10px] bg-[#0E5A33] hover:bg-[#0A3F25] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <Plus className="w-4 h-4" />
                        <span>Créer la première prestation</span>
                      </button>
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* PRICE HISTORY TAB */}
      {tab === 'history' && (
        <div className="bg-white rounded-[12px] border border-[#E2E8DF] overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#E2E8DF] bg-[#F5F7F3]/70 text-xs font-semibold text-[#5F7367]">
                  <th className="py-3 px-4">Date</th>
                  <th className="py-3 px-4">Prestation</th>
                  <th className="py-3 px-4 text-right">Ancien tarif</th>
                  <th className="py-3 px-4 text-right">Nouveau tarif</th>
                  <th className="py-3 px-4">Motif</th>
                  <th className="py-3 px-4">Modifié par</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E8DF] text-xs">
                {state.priceHistory.map((h) => (
                  <tr key={h.id}>
                    <td className="py-3 px-4 tabular-nums text-[#5F7367]">{formatDateTime(h.changedAt, tz)}</td>
                    <td className="py-3 px-4 font-semibold text-[#14281D]">{h.serviceName}</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-[#5F7367]">
                      {formatCurrency(h.oldPrice, currency)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono font-bold tabular-nums text-[#0E5A33]">
                      {formatCurrency(h.newPrice, currency)}
                    </td>
                    <td className="py-3 px-4 text-[#14281D]">{h.reason}</td>
                    <td className="py-3 px-4 text-[#5F7367]">{h.changedByName}</td>
                  </tr>
                ))}
                {state.priceHistory.length === 0 && (
                  <tr>
                    <td colSpan={6} className="py-8 text-center text-sm text-[#5F7367]">
                      Aucune modification de tarif enregistrée pour le moment.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* CLOUD INTEGRATIONS TAB */}
      {tab === 'integrations' && (
        <div className="space-y-5">
          <div className="bg-white rounded-[12px] border border-[#E2E8DF] p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <h2 className="text-base font-bold text-[#14281D]">
                Connecteurs serveur sécurisés (Supabase, Cloudflare R2, Resend)
              </h2>
              <p className="text-xs text-[#5F7367] mt-0.5">
                Toutes les clés privées sont lues uniquement côté serveur via les variables d’environnement (Secrets) et ne sont jamais exposées dans le navigateur.
              </p>
            </div>
            <button
              type="button"
              disabled={cloudLoading}
              onClick={loadCloudStatus}
              className="min-h-[38px] px-3.5 rounded-[10px] border border-[#E2E8DF] hover:bg-[#F5F7F3] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${cloudLoading ? 'animate-spin' : ''}`} />
              <span>Actualiser l’état</span>
            </button>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            {/* Supabase card */}
            <div className="bg-white rounded-[12px] border border-[#E2E8DF] p-5 flex flex-col justify-between gap-4">
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2 font-bold text-sm text-[#14281D]">
                    <Database className="w-4 h-4 text-[#0E5A33]" />
                    <span>Supabase PostgreSQL</span>
                  </div>
                  {cloudStatus?.supabaseConfigured ? (
                    <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#16A34A]">
                      <CheckCircle2 className="w-3.5 h-3.5" /> Actif
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#D97706]">
                      <AlertCircle className="w-3.5 h-3.5" /> En attente Secrets
                    </span>
                  )}
                </div>
                <p className="text-xs text-[#5F7367] leading-relaxed">
                  Base de données cloud, synchronisation multi-postes et schéma SQL prêt dans{' '}
                  <code className="font-mono text-[#14281D]">supabase/schema.sql</code>.
                </p>
                <div className="text-[11px] font-mono text-[#5F7367] bg-[#F5F7F3] p-2.5 rounded-[8px] space-y-0.5">
                  <div>SUPABASE_URL</div>
                  <div>SUPABASE_SECRET_KEY</div>
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <button
                  type="button"
                  disabled={cloudActionBusy !== null}
                  onClick={async () => {
                    setCloudActionBusy('push');
                    try {
                      const res = await syncWithCloudNow('merge');
                      if (res.ok) toast.success(res.message);
                      else toast.error(res.message);
                    } finally {
                      setCloudActionBusy(null);
                    }
                  }}
                  className="w-full min-h-[40px] px-3 rounded-[10px] border border-[#0E5A33] text-[#0E5A33] hover:bg-[#E8F5E0] disabled:opacity-45 text-xs font-semibold cursor-pointer"
                >
                  {cloudActionBusy === 'push' ? 'Fusion…' : 'Synchroniser (fusion)'}
                </button>
                <button
                  type="button"
                  disabled={cloudActionBusy !== null}
                  onClick={async () => {
                    setCloudActionBusy('pull');
                    try {
                      const res = await syncWithCloudNow('pull');
                      if (res.ok) toast.success(res.message);
                      else toast.error(res.message);
                    } finally {
                      setCloudActionBusy(null);
                    }
                  }}
                  className="w-full min-h-[40px] px-3 rounded-[10px] border border-[#E2E8DF] text-[#14281D] hover:bg-[#F5F7F3] disabled:opacity-45 text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <CloudDownload className="w-3.5 h-3.5" />
                  <span>{cloudActionBusy === 'pull' ? 'Chargement…' : 'Charger'}</span>
                </button>
              </div>
            </div>

            {/* Cloudflare R2 card */}
            <div className="bg-white rounded-[12px] border border-[#E2E8DF] p-5 flex flex-col justify-between gap-4">
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2 font-bold text-sm text-[#14281D]">
                    <HardDrive className="w-4 h-4 text-[#0E5A33]" />
                    <span>Cloudflare R2</span>
                  </div>
                  {cloudStatus?.r2Configured ? (
                    <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#16A34A]">
                      <CheckCircle2 className="w-3.5 h-3.5" /> Actif
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#D97706]">
                      <AlertCircle className="w-3.5 h-3.5" /> En attente clés S3
                    </span>
                  )}
                </div>
                <p className="text-xs text-[#5F7367] leading-relaxed">
                  Archivage sécurisé des sauvegardes JSON, reçus PDF et rapports dans le bucket{' '}
                  <strong className="font-mono text-[#14281D]">
                    {cloudStatus?.r2Bucket || 'ecopark-cameroun'}
                  </strong>{' '}
                  (liens signés 5 min).
                </p>
                <div className="text-[11px] font-mono text-[#5F7367] bg-[#F5F7F3] p-2.5 rounded-[8px] space-y-0.5">
                  <div>R2_ENDPOINT / R2_BUCKET</div>
                  <div>R2_ACCESS_KEY_ID / R2_SECRET_ACCESS_KEY</div>
                </div>
              </div>
              <button
                type="button"
                disabled={cloudActionBusy !== null}
                onClick={async () => {
                  setCloudActionBusy('r2');
                  try {
                    const contentBase64 = btoa(
                      unescape(encodeURIComponent(JSON.stringify(state, null, 2)))
                    );
                    const resp = await authFetch('/api/storage/archive', {
                      method: 'POST',
                      headers: { 'Content-Type': 'application/json' },
                      body: JSON.stringify({
                        folder: 'backups',
                        filename: `ecopark-backup-${new Date().toISOString().slice(0, 10)}.json`,
                        contentBase64,
                        contentType: 'application/json',
                      }),
                    });
                    const json = (await resp.json()) as { ok?: boolean; message?: string };
                    if (resp.ok && json.ok) toast.success(json.message || 'Archive envoyée sur R2.');
                    else toast.error(json.message || 'Configurez les clés S3 R2 dans les Secrets.');
                  } catch {
                    toast.error('Impossible de joindre le service Cloudflare R2.');
                  } finally {
                    setCloudActionBusy(null);
                  }
                }}
                className="w-full min-h-[40px] rounded-[10px] border border-[#0E5A33] text-[#0E5A33] hover:bg-[#E8F5E0] disabled:opacity-45 text-xs font-semibold cursor-pointer"
              >
                {cloudActionBusy === 'r2' ? 'Archivage en cours…' : 'Archiver sauvegarde sur R2'}
              </button>
            </div>

            {/* Resend card */}
            <div className="bg-white rounded-[12px] border border-[#E2E8DF] p-5 flex flex-col justify-between gap-4">
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2 font-bold text-sm text-[#14281D]">
                    <Mail className="w-4 h-4 text-[#0E5A33]" />
                    <span>Resend (E-mails & QR)</span>
                  </div>
                  {cloudStatus?.resendConfigured ? (
                    <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#16A34A]">
                      <CheckCircle2 className="w-3.5 h-3.5" /> Actif
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#D97706]">
                      <AlertCircle className="w-3.5 h-3.5" /> En attente clé API
                    </span>
                  )}
                </div>
                <p className="text-xs text-[#5F7367] leading-relaxed">
                  Envoi automatique des confirmations de réservation en ligne avec billet QR PNG en pièce jointe.
                </p>
                <div className="text-[11px] font-mono text-[#5F7367] bg-[#F5F7F3] p-2.5 rounded-[8px] space-y-0.5">
                  <div>RESEND_API_KEY</div>
                  <div>RESEND_FROM_EMAIL</div>
                </div>
                <input
                  type="email"
                  value={testEmailAddr}
                  onChange={(e) => setTestEmailAddr(e.target.value)}
                  placeholder="Adresse e-mail du destinataire"
                  className="w-full min-h-[36px] px-3 rounded-[8px] border border-[#E2E8DF] text-xs"
                />
              </div>
              <button
                type="button"
                disabled={cloudActionBusy !== null}
                onClick={async () => {
                  const target = testEmailAddr.trim();
                  if (!target || !target.includes('@')) {
                    toast.error('Veuillez saisir une adresse e-mail valide pour le test.');
                    return;
                  }
                  setCloudActionBusy('email');
                  try {
                    const resp = await authFetch('/api/emails/send-ticket', {
                      method: 'POST',
                      headers: { 'Content-Type': 'application/json' },
                      body: JSON.stringify({
                        to: target,
                        customerName: 'Direction EcoPark',
                        reservationRef: 'VERIF-EMAIL',
                        ticketRef: 'VERIF-TKT',
                        validDate: new Date().toISOString().slice(0, 10),
                        timeSlot: 'Matin (08:00 – 12:00)',
                        persons: 1,
                        expectedAmountFormatted: formatCurrency(0, currency),
                        depositPaidFormatted: formatCurrency(0, currency),
                        parkName: state.settings.parkName,
                      }),
                    });
                    const json = (await resp.json()) as { ok?: boolean; message?: string };
                    if (resp.ok && json.ok) toast.success(json.message || 'E-mail de test envoyé.');
                    else toast.error(json.message || 'Ajoutez RESEND_API_KEY dans les Secrets.');
                  } catch {
                    toast.error('Impossible de joindre le service d’envoi Resend.');
                  } finally {
                    setCloudActionBusy(null);
                  }
                }}
                className="w-full min-h-[40px] rounded-[10px] border border-[#0E5A33] text-[#0E5A33] hover:bg-[#E8F5E0] disabled:opacity-45 text-xs font-semibold cursor-pointer"
              >
                {cloudActionBusy === 'email' ? 'Envoi en cours…' : 'Envoyer un e-mail test'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* CREATE / EDIT SERVICE MODAL */}
      <Modal
        open={newServiceOpen || Boolean(editService)}
        onClose={() => {
          setNewServiceOpen(false);
          setEditService(null);
        }}
        title={editService ? `Modifier ${editService.code}` : 'Nouvelle prestation / tarif'}
        maxWidthClass="max-w-lg"
      >
        <form onSubmit={editService ? handleUpdateService : handleCreateService} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label htmlFor="s-code" className="block text-xs font-semibold text-[#14281D] mb-1">
                Code *
              </label>
              <input
                id="s-code"
                type="text"
                required
                disabled={Boolean(editService)}
                value={srvCode}
                onChange={(e) => setSrvCode(e.target.value)}
                placeholder="Code prestation"
                className="w-full min-h-[40px] px-3 rounded-[10px] border border-[#E2E8DF] font-mono text-sm disabled:bg-[#F5F7F3]"
              />
            </div>
            <div className="sm:col-span-2">
              <label htmlFor="s-name" className="block text-xs font-semibold text-[#14281D] mb-1">
                Libellé *
              </label>
              <input
                id="s-name"
                type="text"
                required
                value={srvName}
                onChange={(e) => setSrvName(e.target.value)}
                className="w-full min-h-[40px] px-3 rounded-[10px] border border-[#E2E8DF] text-sm"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label htmlFor="s-cat" className="block text-xs font-semibold text-[#14281D] mb-1">
                Catégorie
              </label>
              <select
                id="s-cat"
                value={srvCat}
                onChange={(e) => setSrvCat(e.target.value as ServiceCategory)}
                className="w-full min-h-[40px] px-2.5 rounded-[10px] border border-[#E2E8DF] text-sm bg-white"
              >
                {ALL_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {SERVICE_CATEGORY_LABELS[c]}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="s-price" className="block text-xs font-semibold text-[#14281D] mb-1">
                Tarif ({currency}) *
              </label>
              <input
                id="s-price"
                type="number"
                min={0}
                required
                value={srvPrice}
                onChange={(e) => setSrvPrice(Math.max(0, parseInt(e.target.value || '0', 10)))}
                className="w-full min-h-[40px] px-3 rounded-[10px] border border-[#E2E8DF] font-mono text-sm"
              />
            </div>
            <div>
              <label htmlFor="s-cap" className="block text-xs font-semibold text-[#14281D] mb-1">
                Capacité / jour
              </label>
              <input
                id="s-cap"
                type="number"
                min={1}
                value={srvCapDay}
                onChange={(e) => setSrvCapDay(e.target.value)}
                placeholder="Illimitée"
                className="w-full min-h-[40px] px-3 rounded-[10px] border border-[#E2E8DF] font-mono text-sm"
              />
            </div>
          </div>

          {editService && srvPrice !== editService.unitPrice && (
            <div className="p-3 rounded-[10px] bg-amber-50 border border-amber-200">
              <label htmlFor="s-reason" className="block text-xs font-semibold text-[#B45309] mb-1">
                Motif obligatoire du changement de tarif (règle R10) *
              </label>
              <input
                id="s-reason"
                type="text"
                required
                value={priceReason}
                onChange={(e) => setPriceReason(e.target.value)}
                placeholder="Motif de la modification tarifaire"
                className="w-full min-h-[38px] px-3 rounded-[8px] border border-amber-300 bg-white text-sm"
              />
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="s-cap-slot" className="block text-xs font-semibold text-[#14281D] mb-1">
                Capacité / créneau (optionnel)
              </label>
              <input
                id="s-cap-slot"
                type="number"
                min={1}
                value={srvCapSlot}
                onChange={(e) => setSrvCapSlot(e.target.value)}
                placeholder="Illimitée"
                className="w-full min-h-[40px] px-3 rounded-[10px] border border-[#E2E8DF] font-mono text-sm"
              />
            </div>
            <div>
              <label htmlFor="s-cond" className="block text-xs font-semibold text-[#14281D] mb-1">
                Conditions / validité (optionnel)
              </label>
              <input
                id="s-cond"
                type="text"
                value={srvConditions}
                onChange={(e) => setSrvConditions(e.target.value)}
                placeholder="Conditions d’application"
                className="w-full min-h-[40px] px-3 rounded-[10px] border border-[#E2E8DF] text-sm"
              />
            </div>
          </div>

          <div>
            <label htmlFor="s-desc" className="block text-xs font-semibold text-[#14281D] mb-1">
              Description
            </label>
            <textarea
              id="s-desc"
              rows={2}
              value={srvDesc}
              onChange={(e) => setSrvDesc(e.target.value)}
              className="w-full px-3 py-2 rounded-[10px] border border-[#E2E8DF] text-sm"
            />
          </div>

          <div className="flex flex-wrap gap-4 text-xs">
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={srvPresence}
                onChange={(e) => setSrvPresence(e.target.checked)}
                className="w-4 h-4 accent-[#0E5A33]"
              />
              <span>Compte dans la présence parc</span>
            </label>
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={srvReqRes}
                onChange={(e) => setSrvReqRes(e.target.checked)}
                className="w-4 h-4 accent-[#0E5A33]"
              />
              <span>Réservation obligatoire</span>
            </label>
            {editService && (
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={srvActive}
                  onChange={(e) => setSrvActive(e.target.checked)}
                  className="w-4 h-4 accent-[#0E5A33]"
                />
                <span>Prestation active</span>
              </label>
            )}
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => {
                setNewServiceOpen(false);
                setEditService(null);
              }}
              className="min-h-[40px] px-4 rounded-[10px] border border-[#E2E8DF] text-xs font-semibold text-[#5F7367] cursor-pointer"
            >
              Annuler
            </button>
            <button
              type="submit"
              className="min-h-[40px] px-5 rounded-[10px] bg-[#0E5A33] text-white text-xs font-semibold cursor-pointer"
            >
              {editService ? 'Enregistrer' : 'Ajouter la prestation'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
