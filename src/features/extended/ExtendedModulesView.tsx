import React, { useEffect, useMemo, useState } from 'react';
import {
  Building2,
  UtensilsCrossed,
  BedDouble,
  Plus,
  CalendarDays,
  CheckCircle2,
  XCircle,
  Users,
  ShoppingBag,
} from 'lucide-react';
import { toast } from 'sonner';
import { Modal } from '../../components/ui/Modal';
import { formatCurrency, formatDateOnly, getTodayYmd } from '../../lib/format';
import { PERMISSIONS } from '../../lib/permissions';
import { useParkStore } from '../../store/ParkStoreContext';
import type { LodgeBooking, SpaceBooking } from '../../types/ecopark';

const SPACE_PRESETS = [
  { name: 'Grande Paillote Panoramique', type: 'paillote' as const, defaultAmount: 75000 },
  { name: 'Paillote Famille Nord', type: 'paillote' as const, defaultAmount: 35000 },
  { name: 'Salle Éco-Conférence', type: 'salle' as const, defaultAmount: 150000 },
  { name: 'Jardin des Orchidées', type: 'jardin' as const, defaultAmount: 95000 },
  { name: 'Espace Anniversaire Enfants', type: 'anniversaire' as const, defaultAmount: 65000 },
];

const SPACE_SLOTS = [
  'Matin (08:00 – 12:30)',
  'Après-midi (13:00 – 18:00)',
  'Journée entière',
];

function addDaysYmd(baseYmd: string, offset: number): string {
  const dt = new Date(`${baseYmd}T12:00:00Z`);
  dt.setUTCDate(dt.getUTCDate() + offset);
  return dt.toISOString().slice(0, 10);
}

interface ExtendedModulesViewProps {
  routeSegments?: string[];
  onSubPathChange?: (segments: string[]) => void;
}

export function ExtendedModulesView({
  routeSegments,
  onSubPathChange,
}: ExtendedModulesViewProps = {}) {
  const {
    state,
    currentUser,
    getVisitFinancials,
    addConsumptionToVisit,
    createSpaceBooking,
    updateSpaceBookingStatus,
    createLodgeUnit,
    createLodgeBooking,
    updateLodgeBookingStatus,
  } = useParkStore();

  const currency = state.settings.currency;
  const tz = state.settings.timezone;
  const today = getTodayYmd(tz);

  const [activeTab, setActiveTab] = useState<'spaces' | 'restaurant' | 'lodges'>(() => {
    const seg0 = routeSegments?.[0];
    if (seg0 === 'restauration') return 'restaurant';
    if (seg0 === 'hebergements' || seg0 === 'nouveau-sejour' || seg0 === 'nouveau-lodge') return 'lodges';
    return 'spaces';
  });

  // --- SPACES STATE ---
  const [spaceModalOpen, setSpaceModalOpen] = useState(
    () => routeSegments?.[0] === 'nouvel-espace' || routeSegments?.[1] === 'nouvel-espace'
  );
  const [spaceName, setSpaceName] = useState(SPACE_PRESETS[0].name);
  const [spaceType, setSpaceType] = useState<SpaceBooking['spaceType']>('paillote');
  const [eventTitle, setEventTitle] = useState('');
  const [spaceCustomer, setSpaceCustomer] = useState('');
  const [spacePhone, setSpacePhone] = useState('');
  const [spaceDate, setSpaceDate] = useState(today);
  const [spaceSlot, setSpaceSlot] = useState(SPACE_SLOTS[0]);
  const [spaceGuests, setSpaceGuests] = useState(20);
  const [spaceAmount, setSpaceAmount] = useState(75000);
  const [spaceNotes, setSpaceNotes] = useState('');

  // --- RESTAURANT TAB STATE ---
  const activeVisits = useMemo(
    () => state.visits.filter((v) => v.status === 'en_cours'),
    [state.visits]
  );
  const [selectedVisitId, setSelectedVisitId] = useState<string>(() => activeVisits[0]?.id ?? '');
  const selectedVisit = useMemo(
    () => activeVisits.find((v) => v.id === selectedVisitId) ?? activeVisits[0] ?? null,
    [activeVisits, selectedVisitId]
  );
  const restaurantCatalog = useMemo(() => {
    const resto = state.services.filter((s) => s.isActive && s.category === 'restauration');
    return resto.length > 0 ? resto : state.services.filter((s) => s.isActive);
  }, [state.services]);
  const [itemQtyMap, setItemQtyMap] = useState<Record<string, number>>({});

  // --- LODGES STATE ---
  const [lodgeModalOpen, setLodgeModalOpen] = useState(
    () => routeSegments?.[0] === 'nouveau-sejour' || routeSegments?.[1] === 'nouveau-sejour'
  );
  const [newUnitModalOpen, setNewUnitModalOpen] = useState(
    () => routeSegments?.[0] === 'nouveau-lodge' || routeSegments?.[1] === 'nouveau-lodge'
  );
  const [unitName, setUnitName] = useState('');
  const [unitCapacity, setUnitCapacity] = useState(2);
  const [unitRate, setUnitRate] = useState(35000);
  const [unitAmenities, setUnitAmenities] = useState('');
  const [lodgeId, setLodgeId] = useState(state.lodges[0]?.id ?? '');
  const [guestName, setGuestName] = useState('');
  const [guestPhone, setGuestPhone] = useState('');
  const [checkIn, setCheckIn] = useState(today);
  const [checkOut, setCheckOut] = useState(() => addDaysYmd(today, 2));
  const [lodgeGuests, setLodgeGuests] = useState(2);
  const [lodgeNotes, setLodgeNotes] = useState('');



  useEffect(() => {
    if (state.lodges.length === 0) {
      if (lodgeId !== '') setLodgeId('');
      return;
    }
    if (!state.lodges.some((l) => l.id === lodgeId)) {
      setLodgeId(state.lodges[0].id);
    }
  }, [state.lodges, lodgeId]);

  const handleCreateUnit = (e: React.FormEvent) => {
    e.preventDefault();
    const res = createLodgeUnit({
      name: unitName,
      capacity: unitCapacity,
      nightlyRate: unitRate,
      amenities: unitAmenities,
    });
    if (!res.ok || !res.data) {
      toast.error(res.message);
      return;
    }
    toast.success(res.message);
    setLodgeId(res.data.id);
    setNewUnitModalOpen(false);
    setUnitName('');
    setUnitCapacity(2);
    setUnitRate(35000);
    setUnitAmenities('');
  };

  const rollingDays = useMemo(
    () => Array.from({ length: 14 }, (_, idx) => addDaysYmd(today, idx)),
    [today]
  );

  const handleSpaceSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const res = createSpaceBooking({
      spaceName,
      spaceType,
      eventTitle,
      customerName: spaceCustomer,
      customerPhone: spacePhone,
      date: spaceDate,
      timeSlot: spaceSlot,
      guests: spaceGuests,
      amount: spaceAmount,
      notes: spaceNotes,
    });
    if (!res.ok) {
      toast.error(res.message);
      return;
    }
    toast.success(res.message);
    setSpaceModalOpen(false);
    setEventTitle('');
    setSpaceCustomer('');
    setSpacePhone('');
    setSpaceNotes('');
  };

  const handleAddConsumption = (serviceId: string) => {
    if (!selectedVisit) {
      toast.error('Sélectionnez une visite en cours.');
      return;
    }
    const srv = restaurantCatalog.find((s) => s.id === serviceId);
    if (!srv) return;
    const qty = Math.max(1, itemQtyMap[serviceId] ?? 1);
    const res = addConsumptionToVisit(selectedVisit.id, {
      serviceId: srv.id,
      serviceName: srv.name,
      quantity: qty,
      unitPrice: srv.unitPrice,
      lineTotal: srv.unitPrice * qty,
    });
    if (!res.ok) {
      toast.error(res.message);
      return;
    }
    toast.success(res.message);
    setItemQtyMap((prev) => ({ ...prev, [serviceId]: 1 }));
  };

  const handleLodgeSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const res = createLodgeBooking({
      lodgeId,
      guestName,
      guestPhone,
      checkIn,
      checkOut,
      guests: lodgeGuests,
      notes: lodgeNotes,
    });
    if (!res.ok) {
      toast.error(res.message);
      return;
    }
    toast.success(res.message);
    setLodgeModalOpen(false);
    setGuestName('');
    setGuestPhone('');
    setLodgeNotes('');
  };

  const getLodgeCellBooking = (unitId: string, ymd: string): LodgeBooking | undefined => {
    return state.lodgeBookings.find(
      (b) =>
        b.lodgeId === unitId &&
        b.status !== 'annulee' &&
        ymd >= b.checkIn &&
        ymd < b.checkOut
    );
  };

  const openQuickLodgeBook = (unitId: string, ymd: string) => {
    setLodgeId(unitId);
    setCheckIn(ymd);
    setCheckOut(addDaysYmd(ymd, 1));
    setLodgeModalOpen(true);
  };

  return (
    <div className="space-y-5">
      {/* Tab switcher */}
      <div className="bg-white rounded-[12px] border border-[#E2E8DF] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-1 p-1 rounded-[10px] bg-[#F5F7F3] border border-[#E2E8DF]">
          {[
            { id: 'spaces' as const, label: 'Espaces & Événements', icon: Building2 },
            { id: 'restaurant' as const, label: 'Restauration sur visite', icon: UtensilsCrossed },
            { id: 'lodges' as const, label: 'Hébergements & Lodges', icon: BedDouble },
          ].map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`min-h-[40px] px-3.5 rounded-[8px] text-xs font-semibold inline-flex items-center gap-2 cursor-pointer transition-colors ${
                  active ? 'bg-white text-[#0E5A33] shadow-xs' : 'text-[#5F7367] hover:text-[#14281D]'
                }`}
              >
                <Icon className="w-4 h-4" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        {activeTab === 'spaces' && (
          <button
            type="button"
            onClick={() => setSpaceModalOpen(true)}
            className="min-h-[42px] px-4 rounded-[10px] bg-[#0E5A33] hover:bg-[#0A3F25] text-white text-xs font-semibold inline-flex items-center gap-2 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>Réserver un espace</span>
          </button>
        )}

        {activeTab === 'lodges' && (
          <button
            type="button"
            disabled={state.lodges.length === 0}
            onClick={() => setLodgeModalOpen(true)}
            title={
              state.lodges.length === 0
                ? 'Ajoutez d’abord un hébergement pour pouvoir enregistrer un séjour.'
                : 'Réserver un lodge'
            }
            className="min-h-[42px] px-4 rounded-[10px] bg-[#0E5A33] hover:bg-[#0A3F25] disabled:opacity-45 text-white text-xs font-semibold inline-flex items-center gap-2 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>Réserver un lodge</span>
          </button>
        )}
      </div>

      {/* TAB 1: SPACES & EVENTS */}
      {activeTab === 'spaces' && (
        <div className="bg-white rounded-[12px] border border-[#E2E8DF] overflow-hidden">
          <div className="px-5 py-4 border-b border-[#E2E8DF] flex items-center justify-between">
            <div>
              <h2 className="text-sm font-bold text-[#14281D]">
                Planning des espaces privatisables (Salles, Paillotes, Anniversaires)
              </h2>
              <p className="text-xs text-[#5F7367]">
                Blocage automatique des doubles réservations sur un même espace et créneau.
              </p>
            </div>
            <span className="text-xs font-mono text-[#5F7367]">
              {state.spaceBookings.length} dossier(s)
            </span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#E2E8DF] bg-[#F5F7F3]/70 text-xs font-semibold text-[#5F7367]">
                  <th className="py-3 px-4">Réf.</th>
                  <th className="py-3 px-4">Espace & événement</th>
                  <th className="py-3 px-4">Date & créneau</th>
                  <th className="py-3 px-4">Organisateur</th>
                  <th className="py-3 px-4 text-right">Invités</th>
                  <th className="py-3 px-4 text-right">Montant</th>
                  <th className="py-3 px-4">Statut</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E8DF] text-sm">
                {state.spaceBookings.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="py-8 px-4 text-center text-xs text-[#5F7367]">
                      Aucune réservation d’espace enregistrée. Cliquez sur <strong>Réserver un espace</strong> pour planifier une paillote, salle ou événement.
                    </td>
                  </tr>
                ) : (
                  state.spaceBookings.map((b) => (
                    <tr key={b.id} className="hover:bg-[#F5F7F3]/50">
                      <td className="py-3 px-4 font-mono text-xs font-semibold text-[#0E5A33] whitespace-nowrap">
                        {b.ref}
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-semibold text-[#14281D]">{b.spaceName}</div>
                        <div className="text-xs text-[#5F7367]">{b.eventTitle}</div>
                      </td>
                      <td className="py-3 px-4 text-xs">
                        <div className="font-semibold text-[#14281D] tabular-nums">
                          {formatDateOnly(b.date, tz)}
                        </div>
                        <div className="text-[#5F7367]">{b.timeSlot}</div>
                      </td>
                      <td className="py-3 px-4 text-xs">
                        <div className="font-semibold text-[#14281D]">{b.customerName}</div>
                        <div className="text-[#5F7367]">{b.customerPhone}</div>
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums">{b.guests}</td>
                      <td className="py-3 px-4 text-right font-mono font-semibold tabular-nums">
                        {formatCurrency(b.amount, currency)}
                      </td>
                      <td className="py-3 px-4 text-xs font-semibold">
                        <span
                          className={
                            b.status === 'confirmee'
                              ? 'text-[#0E5A33]'
                              : b.status === 'terminee'
                              ? 'text-[#5F7367]'
                              : b.status === 'annulee'
                              ? 'text-[#DC2626]'
                              : 'text-[#D97706]'
                          }
                        >
                          {b.status === 'confirmee'
                            ? 'Confirmée'
                            : b.status === 'terminee'
                            ? 'Terminée'
                            : b.status === 'annulee'
                            ? 'Annulée'
                            : 'En attente'}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          {b.status === 'en_attente' && (
                            <button
                              type="button"
                              onClick={() => {
                                const r = updateSpaceBookingStatus(b.id, 'confirmee');
                                if (r.ok) toast.success(r.message);
                                else toast.error(r.message);
                              }}
                              className="px-2.5 py-1 rounded-[8px] bg-[#1D4ED8] text-white text-xs font-semibold cursor-pointer"
                            >
                              Confirmer
                            </button>
                          )}
                          {b.status === 'confirmee' && (
                            <button
                              type="button"
                              onClick={() => {
                                const r = updateSpaceBookingStatus(b.id, 'terminee');
                                if (r.ok) toast.success(r.message);
                                else toast.error(r.message);
                              }}
                              className="px-2.5 py-1 rounded-[8px] border border-[#0E5A33] text-[#0E5A33] text-xs font-semibold hover:bg-[#E8F5E0] cursor-pointer"
                            >
                              Clôturer
                            </button>
                          )}
                          {b.status !== 'annulee' && b.status !== 'terminee' && (
                            <button
                              type="button"
                              onClick={() => {
                                const r = updateSpaceBookingStatus(b.id, 'annulee');
                                if (r.ok) toast.success(r.message);
                                else toast.error(r.message);
                              }}
                              className="px-2.5 py-1 rounded-[8px] border border-red-200 text-[#DC2626] text-xs font-semibold hover:bg-red-50 cursor-pointer"
                            >
                              Annuler
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 2: RESTAURANT TAB ON ACTIVE VISIT */}
      {activeTab === 'restaurant' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Left: Select active visit + its running bill */}
          <div className="lg:col-span-5 bg-white rounded-[12px] border border-[#E2E8DF] p-5 space-y-4">
            <div>
              <h2 className="text-sm font-bold text-[#14281D]">
                Fiche consommations rattachée à une visite en cours
              </h2>
              <p className="text-xs text-[#5F7367] mt-0.5">
                Chaque consommation ajoutée met immédiatement à jour le solde dû de la visite en Caisse.
              </p>
            </div>

            {activeVisits.length === 0 ? (
              <div className="p-4 rounded-[10px] bg-[#F5F7F3] text-xs text-[#5F7367]">
                Aucune visite en cours actuellement dans le parc. Enregistrez d’abord une entrée dans le module Visiteurs.
              </div>
            ) : (
              <>
                <div>
                  <label htmlFor="resto-visit" className="block text-xs font-semibold text-[#14281D] mb-1">
                    Visite active ({activeVisits.length})
                  </label>
                  <select
                    id="resto-visit"
                    value={selectedVisit?.id ?? ''}
                    onChange={(e) => setSelectedVisitId(e.target.value)}
                    className="w-full min-h-[42px] px-3 rounded-[10px] border border-[#E2E8DF] bg-white text-sm"
                  >
                    {activeVisits.map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.ref} — {v.customerName} ({v.personsDeclared} pers.)
                      </option>
                    ))}
                  </select>
                </div>

                {selectedVisit && (() => {
                  const fin = getVisitFinancials(selectedVisit.id);
                  return (
                    <div className="space-y-3">
                      <div className="grid grid-cols-3 gap-2">
                        <div className="p-2.5 rounded-[8px] bg-[#F5F7F3]">
                          <div className="text-[11px] text-[#5F7367]">Total fiche</div>
                          <div className="text-sm font-mono font-bold text-[#14281D] tabular-nums">
                            {formatCurrency(fin.expected, currency)}
                          </div>
                        </div>
                        <div className="p-2.5 rounded-[8px] bg-[#F5F7F3]">
                          <div className="text-[11px] text-[#5F7367]">Encaissé</div>
                          <div className="text-sm font-mono font-bold text-[#16A34A] tabular-nums">
                            {formatCurrency(fin.paidNet, currency)}
                          </div>
                        </div>
                        <div className="p-2.5 rounded-[8px] bg-[#F5F7F3]">
                          <div className="text-[11px] text-[#5F7367]">Solde dû</div>
                          <div className="text-sm font-mono font-bold text-[#D97706] tabular-nums">
                            {formatCurrency(fin.balanceDue, currency)}
                          </div>
                        </div>
                      </div>

                      <div className="border border-[#E2E8DF] rounded-[10px] divide-y divide-[#E2E8DF] max-h-64 overflow-y-auto">
                        {selectedVisit.items.map((it, idx) => (
                          <div key={idx} className="px-3 py-2 flex items-center justify-between text-xs">
                            <span className="text-[#14281D]">
                              <strong>{it.quantity} ×</strong> {it.serviceName}
                            </span>
                            <span className="font-mono font-semibold tabular-nums">
                              {formatCurrency(it.lineTotal, currency)}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  );
                })()}
              </>
            )}
          </div>

          {/* Right: Quick add restaurant items */}
          <div className="lg:col-span-7 bg-white rounded-[12px] border border-[#E2E8DF] p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-[#14281D]">Carte Restauration & Bar</h3>
              <span className="text-xs text-[#5F7367]">Ajout direct sur la fiche sélectionnée</span>
            </div>

            {restaurantCatalog.length === 0 ? (
              <div className="p-6 rounded-[10px] bg-[#F5F7F3] text-xs text-[#5F7367] text-center">
                Aucun article de restauration ou prestation active configuré. Ajoutez vos articles dans <strong>Paramètres & Tarifs</strong> (catégorie Restauration).
              </div>
            ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {restaurantCatalog.map((srv) => {
                const qty = itemQtyMap[srv.id] ?? 1;
                return (
                  <div
                    key={srv.id}
                    className="p-3.5 rounded-[10px] border border-[#E2E8DF] flex flex-col justify-between gap-3"
                  >
                    <div>
                      <div className="font-semibold text-sm text-[#14281D]">{srv.name}</div>
                      <div className="text-xs text-[#5F7367] mt-0.5">{srv.description}</div>
                      <div className="font-mono text-sm font-bold text-[#0E5A33] mt-1.5 tabular-nums">
                        {formatCurrency(srv.unitPrice, currency)}
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <input
                        type="number"
                        min={1}
                        max={50}
                        aria-label={`Quantité ${srv.name}`}
                        value={qty}
                        onChange={(e) =>
                          setItemQtyMap((prev) => ({
                            ...prev,
                            [srv.id]: Math.max(1, parseInt(e.target.value || '1', 10)),
                          }))
                        }
                        className="w-16 min-h-[38px] px-2 rounded-[8px] border border-[#E2E8DF] text-xs font-mono text-center"
                      />
                      <button
                        type="button"
                        disabled={!selectedVisit}
                        onClick={() => handleAddConsumption(srv.id)}
                        className="flex-1 min-h-[38px] px-3 rounded-[8px] bg-[#0E5A33] hover:bg-[#0A3F25] disabled:opacity-40 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        <ShoppingBag className="w-3.5 h-3.5" />
                        <span>Ajouter</span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 3: LODGES & 14-DAY AVAILABILITY MATRIX */}
      {activeTab === 'lodges' && (
        <div className="space-y-5">
          <div className="bg-white rounded-[12px] border border-[#E2E8DF] overflow-hidden">
            <div className="px-5 py-4 border-b border-[#E2E8DF] flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-bold text-[#14281D]">
                  Calendrier de disponibilité des hébergements & lodges (14 jours glissants)
                </h2>
                <p className="text-xs text-[#5F7367]">
                  Cliquez sur une case libre pour ouvrir une réservation. Tout chevauchement de nuitée est bloqué.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-3 text-[11px] font-medium">
                {PERMISSIONS.canManageSettingsAndPrices(currentUser) && (
                  <button
                    type="button"
                    onClick={() => setNewUnitModalOpen(true)}
                    className="min-h-[34px] px-3 rounded-[8px] border border-[#0E5A33] text-[#0E5A33] hover:bg-[#E8F5E0] text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Ajouter un hébergement</span>
                  </button>
                )}
                <span className="inline-flex items-center gap-1 text-[#5F7367]">
                  <span className="w-2.5 h-2.5 rounded-xs bg-[#F5F7F3] border border-[#E2E8DF]" /> Libre
                </span>
                <span className="inline-flex items-center gap-1 text-[#0E5A33]">
                  <span className="w-2.5 h-2.5 rounded-xs bg-[#0E5A33]" /> En séjour
                </span>
                <span className="inline-flex items-center gap-1 text-[#1D4ED8]">
                  <span className="w-2.5 h-2.5 rounded-xs bg-[#1D4ED8]" /> Confirmée
                </span>
              </div>
            </div>

            {state.lodges.length === 0 ? (
              <div className="p-8 text-center text-sm text-[#5F7367]">
                {PERMISSIONS.canManageSettingsAndPrices(currentUser) ? (
                  <>
                    Aucun hébergement ou lodge configuré pour le moment. Cliquez sur{' '}
                    <strong>Ajouter un hébergement</strong> pour créer vos unités (lodges, bungalows, pavillons).
                  </>
                ) : (
                  <>
                    Aucun hébergement ou lodge configuré pour le moment. Demandez à un administrateur d’ajouter vos unités dans cet onglet.
                  </>
                )}
              </div>
            ) : (
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-xs">
                <thead>
                  <tr className="border-b border-[#E2E8DF] bg-[#F5F7F3]/70">
                    <th className="py-2.5 px-4 text-left font-semibold text-[#14281D] min-w-[210px] sticky left-0 bg-[#F5F7F3]">
                      Hébergement
                    </th>
                    {rollingDays.map((ymd) => (
                      <th
                        key={ymd}
                        className={`py-2 px-1.5 text-center font-mono min-w-[54px] ${
                          ymd === today ? 'bg-[#E8F5E0] text-[#0E5A33] font-bold' : 'text-[#5F7367]'
                        }`}
                      >
                        <div>{ymd.slice(8, 10)}/{ymd.slice(5, 7)}</div>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2E8DF]">
                  {state.lodges.map((unit) => (
                    <tr key={unit.id}>
                      <td className="py-3 px-4 bg-white sticky left-0 border-r border-[#E2E8DF]">
                        <div className="font-bold text-[#14281D]">{unit.name}</div>
                        <div className="text-[11px] text-[#5F7367] flex items-center gap-2 mt-0.5">
                          <span className="inline-flex items-center gap-0.5">
                            <Users className="w-3 h-3" /> {unit.capacity} pers.
                          </span>
                          <span className="font-mono font-semibold text-[#0E5A33]">
                            {formatCurrency(unit.nightlyRate, currency)}/nuit
                          </span>
                        </div>
                      </td>
                      {rollingDays.map((ymd) => {
                        const booking = getLodgeCellBooking(unit.id, ymd);
                        if (booking) {
                          const bg =
                            booking.status === 'en_sejour'
                              ? 'bg-[#0E5A33] text-white'
                              : 'bg-[#1D4ED8] text-white';
                          return (
                            <td key={ymd} className="p-1 text-center">
                              <div
                                title={`${booking.ref} — ${booking.guestName} (${booking.checkIn} → ${booking.checkOut})`}
                                className={`${bg} rounded-[6px] py-2 px-1 text-[10px] font-semibold truncate`}
                              >
                                {booking.guestName.split(' ')[0]}
                              </div>
                            </td>
                          );
                        }
                        return (
                          <td key={ymd} className="p-1 text-center">
                            <button
                              type="button"
                              onClick={() => openQuickLodgeBook(unit.id, ymd)}
                              title={`Réserver ${unit.name} à partir du ${ymd}`}
                              className="w-full py-2 rounded-[6px] bg-[#F5F7F3] hover:bg-[#E8F5E0] text-[#5F7367] hover:text-[#0E5A33] text-[10px] font-medium cursor-pointer transition-colors"
                            >
                              Libre
                            </button>
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            )}
          </div>

          {/* Lodge Bookings List */}
          <div className="bg-white rounded-[12px] border border-[#E2E8DF] overflow-hidden">
            <div className="px-5 py-3.5 border-b border-[#E2E8DF] text-sm font-bold text-[#14281D]">
              Séjours enregistrés ({state.lodgeBookings.length})
            </div>
            <div className="divide-y divide-[#E2E8DF]">
              {state.lodgeBookings.length === 0 ? (
                <div className="p-6 text-center text-xs text-[#5F7367]">
                  Aucun séjour enregistré pour le moment.
                </div>
              ) : (
                state.lodgeBookings.map((b) => (
                  <div
                    key={b.id}
                    className="px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
                  >
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-mono font-bold text-[#0E5A33]">{b.ref}</span>
                        <span className="font-bold text-[#14281D]">{b.lodgeName}</span>
                        <span className="text-[#5F7367]">· {b.guestName} ({b.guests} pers.)</span>
                      </div>
                      <div className="text-[#5F7367] mt-0.5 flex items-center gap-2">
                        <CalendarDays className="w-3.5 h-3.5 text-[#0E5A33]" />
                        <span className="tabular-nums">
                          Du {formatDateOnly(b.checkIn, tz)} au {formatDateOnly(b.checkOut, tz)}
                        </span>
                        <span>·</span>
                        <span className="font-mono font-bold text-[#14281D]">
                          {formatCurrency(b.totalAmount, currency)}
                        </span>
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      {b.status === 'confirmee' && (
                        <button
                          type="button"
                          onClick={() => {
                            const r = updateLodgeBookingStatus(b.id, 'en_sejour');
                            if (r.ok) toast.success(r.message);
                            else toast.error(r.message);
                          }}
                          className="px-3 py-1.5 rounded-[8px] bg-[#0E5A33] text-white font-semibold inline-flex items-center gap-1 cursor-pointer"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>Check-in</span>
                        </button>
                      )}
                      {b.status === 'en_sejour' && (
                        <button
                          type="button"
                          onClick={() => {
                            const r = updateLodgeBookingStatus(b.id, 'terminee');
                            if (r.ok) toast.success(r.message);
                            else toast.error(r.message);
                          }}
                          className="px-3 py-1.5 rounded-[8px] border border-[#0E5A33] text-[#0E5A33] font-semibold cursor-pointer"
                        >
                          Check-out
                        </button>
                      )}
                      {(b.status === 'confirmee' || b.status === 'en_attente') && (
                        <button
                          type="button"
                          onClick={() => {
                            const r = updateLodgeBookingStatus(b.id, 'annulee');
                            if (r.ok) toast.success(r.message);
                            else toast.error(r.message);
                          }}
                          className="px-3 py-1.5 rounded-[8px] border border-red-200 text-[#DC2626] font-semibold inline-flex items-center gap-1 cursor-pointer"
                        >
                          <XCircle className="w-3.5 h-3.5" />
                          <span>Annuler</span>
                        </button>
                      )}
                      {(b.status === 'terminee' || b.status === 'annulee') && (
                        <span className="text-[#5F7367] font-semibold capitalize">{b.status}</span>
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* MODAL: NEW SPACE BOOKING */}
      <Modal
        open={spaceModalOpen}
        onClose={() => setSpaceModalOpen(false)}
        title="Réserver un espace ou événement"
        subtitle="Vérifie automatiquement l’absence de conflit sur la date et le créneau choisis."
      >
        <form onSubmit={handleSpaceSubmit} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="sp-name" className="block text-xs font-semibold text-[#14281D] mb-1">
                Espace *
              </label>
              <select
                id="sp-name"
                value={spaceName}
                onChange={(e) => {
                  const preset = SPACE_PRESETS.find((p) => p.name === e.target.value);
                  setSpaceName(e.target.value);
                  if (preset) {
                    setSpaceType(preset.type);
                    setSpaceAmount(preset.defaultAmount);
                  }
                }}
                className="w-full min-h-[42px] px-3 rounded-[10px] border border-[#E2E8DF] bg-white text-sm"
              >
                {SPACE_PRESETS.map((p) => (
                  <option key={p.name} value={p.name}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="sp-title" className="block text-xs font-semibold text-[#14281D] mb-1">
                Intitulé de l’événement *
              </label>
              <input
                id="sp-title"
                type="text"
                required
                value={eventTitle}
                onChange={(e) => setEventTitle(e.target.value)}
                placeholder="Intitulé de l’événement"
                className="w-full min-h-[42px] px-3 rounded-[10px] border border-[#E2E8DF] text-sm"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="sp-date" className="block text-xs font-semibold text-[#14281D] mb-1">
                Date *
              </label>
              <input
                id="sp-date"
                type="date"
                required
                value={spaceDate}
                onChange={(e) => setSpaceDate(e.target.value)}
                className="w-full min-h-[42px] px-3 rounded-[10px] border border-[#E2E8DF] text-sm"
              />
            </div>
            <div>
              <label htmlFor="sp-slot" className="block text-xs font-semibold text-[#14281D] mb-1">
                Créneau *
              </label>
              <select
                id="sp-slot"
                value={spaceSlot}
                onChange={(e) => setSpaceSlot(e.target.value)}
                className="w-full min-h-[42px] px-3 rounded-[10px] border border-[#E2E8DF] bg-white text-sm"
              >
                {SPACE_SLOTS.map((sl) => (
                  <option key={sl} value={sl}>
                    {sl}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="sp-client" className="block text-xs font-semibold text-[#14281D] mb-1">
                Client / Organisateur *
              </label>
              <input
                id="sp-client"
                type="text"
                required
                value={spaceCustomer}
                onChange={(e) => setSpaceCustomer(e.target.value)}
                className="w-full min-h-[42px] px-3 rounded-[10px] border border-[#E2E8DF] text-sm"
              />
            </div>
            <div>
              <label htmlFor="sp-phone" className="block text-xs font-semibold text-[#14281D] mb-1">
                Téléphone
              </label>
              <input
                id="sp-phone"
                type="tel"
                value={spacePhone}
                onChange={(e) => setSpacePhone(e.target.value)}
                placeholder="+237 6XX XX XX XX"
                className="w-full min-h-[42px] px-3 rounded-[10px] border border-[#E2E8DF] text-sm"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div>
              <label htmlFor="sp-guests" className="block text-xs font-semibold text-[#14281D] mb-1">
                Nombre d’invités
              </label>
              <input
                id="sp-guests"
                type="number"
                min={1}
                value={spaceGuests}
                onChange={(e) => setSpaceGuests(Math.max(1, parseInt(e.target.value || '1', 10)))}
                className="w-full min-h-[42px] px-3 rounded-[10px] border border-[#E2E8DF] text-sm font-mono"
              />
            </div>
            <div>
              <label htmlFor="sp-amount" className="block text-xs font-semibold text-[#14281D] mb-1">
                Tarif forfaitaire ({currency})
              </label>
              <input
                id="sp-amount"
                type="number"
                min={0}
                step={5000}
                value={spaceAmount}
                onChange={(e) => setSpaceAmount(Math.max(0, parseInt(e.target.value || '0', 10)))}
                className="w-full min-h-[42px] px-3 rounded-[10px] border border-[#E2E8DF] text-sm font-mono"
              />
            </div>
          </div>

          <div>
            <label htmlFor="sp-notes" className="block text-xs font-semibold text-[#14281D] mb-1">
              Notes / besoins techniques (optionnel)
            </label>
            <input
              id="sp-notes"
              type="text"
              value={spaceNotes}
              onChange={(e) => setSpaceNotes(e.target.value)}
              placeholder="Besoins particuliers (optionnel)"
              className="w-full min-h-[42px] px-3 rounded-[10px] border border-[#E2E8DF] text-sm"
            />
          </div>

          <div className="flex justify-end gap-2 pt-3 border-t border-[#E2E8DF]">
            <button
              type="button"
              onClick={() => setSpaceModalOpen(false)}
              className="min-h-[40px] px-4 rounded-[10px] border border-[#E2E8DF] text-xs font-semibold text-[#5F7367] cursor-pointer"
            >
              Annuler
            </button>
            <button
              type="submit"
              className="min-h-[40px] px-5 rounded-[10px] bg-[#0E5A33] hover:bg-[#0A3F25] text-white text-xs font-semibold cursor-pointer"
            >
              Enregistrer l’espace
            </button>
          </div>
        </form>
      </Modal>

      {/* MODAL: NEW LODGE BOOKING */}
      <Modal
        open={lodgeModalOpen}
        onClose={() => setLodgeModalOpen(false)}
        title="Nouvelle réservation d’hébergement / lodge"
        subtitle="Contrôle automatique de disponibilité nuitée par nuitée."
      >
        <form onSubmit={handleLodgeSubmit} className="space-y-4">
          <div>
            <label htmlFor="lg-unit" className="block text-xs font-semibold text-[#14281D] mb-1">
              Hébergement *
            </label>
            <select
              id="lg-unit"
              value={lodgeId}
              onChange={(e) => setLodgeId(e.target.value)}
              className="w-full min-h-[42px] px-3 rounded-[10px] border border-[#E2E8DF] bg-white text-sm"
            >
              {state.lodges.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.name} (max {l.capacity} pers. — {formatCurrency(l.nightlyRate, currency)}/nuit)
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="lg-in" className="block text-xs font-semibold text-[#14281D] mb-1">
                Arrivée (Check-in) *
              </label>
              <input
                id="lg-in"
                type="date"
                required
                value={checkIn}
                onChange={(e) => setCheckIn(e.target.value)}
                className="w-full min-h-[42px] px-3 rounded-[10px] border border-[#E2E8DF] text-sm"
              />
            </div>
            <div>
              <label htmlFor="lg-out" className="block text-xs font-semibold text-[#14281D] mb-1">
                Départ (Check-out) *
              </label>
              <input
                id="lg-out"
                type="date"
                required
                value={checkOut}
                onChange={(e) => setCheckOut(e.target.value)}
                className="w-full min-h-[42px] px-3 rounded-[10px] border border-[#E2E8DF] text-sm"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="lg-guest" className="block text-xs font-semibold text-[#14281D] mb-1">
                Nom du client *
              </label>
              <input
                id="lg-guest"
                type="text"
                required
                value={guestName}
                onChange={(e) => setGuestName(e.target.value)}
                className="w-full min-h-[42px] px-3 rounded-[10px] border border-[#E2E8DF] text-sm"
              />
            </div>
            <div>
              <label htmlFor="lg-phone" className="block text-xs font-semibold text-[#14281D] mb-1">
                Téléphone
              </label>
              <input
                id="lg-phone"
                type="tel"
                value={guestPhone}
                onChange={(e) => setGuestPhone(e.target.value)}
                placeholder="+237 6XX XX XX XX"
                className="w-full min-h-[42px] px-3 rounded-[10px] border border-[#E2E8DF] text-sm"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="lg-pers" className="block text-xs font-semibold text-[#14281D] mb-1">
                Nombre d’occupants
              </label>
              <input
                id="lg-pers"
                type="number"
                min={1}
                max={10}
                value={lodgeGuests}
                onChange={(e) => setLodgeGuests(Math.max(1, parseInt(e.target.value || '1', 10)))}
                className="w-full min-h-[42px] px-3 rounded-[10px] border border-[#E2E8DF] text-sm font-mono"
              />
            </div>
            <div>
              <label htmlFor="lg-notes" className="block text-xs font-semibold text-[#14281D] mb-1">
                Remarques
              </label>
              <input
                id="lg-notes"
                type="text"
                value={lodgeNotes}
                onChange={(e) => setLodgeNotes(e.target.value)}
                placeholder="Demandes particulières (optionnel)"
                className="w-full min-h-[42px] px-3 rounded-[10px] border border-[#E2E8DF] text-sm"
              />
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-3 border-t border-[#E2E8DF]">
            <button
              type="button"
              onClick={() => setLodgeModalOpen(false)}
              className="min-h-[40px] px-4 rounded-[10px] border border-[#E2E8DF] text-xs font-semibold text-[#5F7367] cursor-pointer"
            >
              Annuler
            </button>
            <button
              type="submit"
              className="min-h-[40px] px-5 rounded-[10px] bg-[#0E5A33] hover:bg-[#0A3F25] text-white text-xs font-semibold cursor-pointer"
            >
              Confirmer le séjour
            </button>
          </div>
        </form>
      </Modal>

      {/* MODAL: AJOUTER UN HÉBERGEMENT / LODGE */}
      <Modal
        open={newUnitModalOpen}
        onClose={() => setNewUnitModalOpen(false)}
        title="Nouvel hébergement / lodge"
        subtitle="Ajoutez une unité d’hébergement au calendrier de disponibilité EcoPark"
        maxWidthClass="max-w-lg"
      >
        <form onSubmit={handleCreateUnit} className="space-y-4">
          <div>
            <label htmlFor="unit-name" className="block text-xs font-semibold text-[#14281D] mb-1">
              Nom de l’hébergement *
            </label>
            <input
              id="unit-name"
              type="text"
              required
              value={unitName}
              onChange={(e) => setUnitName(e.target.value)}
              placeholder="Nom de l’hébergement"
              className="w-full min-h-[42px] px-3 rounded-[10px] border border-[#E2E8DF] text-sm"
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="unit-cap" className="block text-xs font-semibold text-[#14281D] mb-1">
                Capacité max (pers.) *
              </label>
              <input
                id="unit-cap"
                type="number"
                min={1}
                max={20}
                required
                value={unitCapacity}
                onChange={(e) => setUnitCapacity(Math.max(1, parseInt(e.target.value || '1', 10)))}
                className="w-full min-h-[42px] px-3 rounded-[10px] border border-[#E2E8DF] text-sm font-mono"
              />
            </div>
            <div>
              <label htmlFor="unit-rate" className="block text-xs font-semibold text-[#14281D] mb-1">
                Tarif par nuit ({currency}) *
              </label>
              <input
                id="unit-rate"
                type="number"
                min={0}
                step={500}
                required
                value={unitRate}
                onChange={(e) => setUnitRate(Math.max(0, parseInt(e.target.value || '0', 10)))}
                className="w-full min-h-[42px] px-3 rounded-[10px] border border-[#E2E8DF] text-sm font-mono"
              />
            </div>
          </div>
          <div>
            <label htmlFor="unit-amen" className="block text-xs font-semibold text-[#14281D] mb-1">
              Équipements / description
            </label>
            <input
              id="unit-amen"
              type="text"
              value={unitAmenities}
              onChange={(e) => setUnitAmenities(e.target.value)}
              placeholder="Équipements inclus"
              className="w-full min-h-[42px] px-3 rounded-[10px] border border-[#E2E8DF] text-sm"
            />
          </div>
          <div className="flex justify-end gap-2 pt-3 border-t border-[#E2E8DF]">
            <button
              type="button"
              onClick={() => setNewUnitModalOpen(false)}
              className="min-h-[40px] px-4 rounded-[10px] border border-[#E2E8DF] text-xs font-semibold text-[#5F7367] cursor-pointer"
            >
              Annuler
            </button>
            <button
              type="submit"
              className="min-h-[40px] px-5 rounded-[10px] bg-[#0E5A33] hover:bg-[#0A3F25] text-white text-xs font-semibold cursor-pointer"
            >
              Enregistrer l’hébergement
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
