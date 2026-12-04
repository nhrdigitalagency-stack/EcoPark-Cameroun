import React, { useEffect, useMemo, useState } from 'react';
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
} from 'recharts';
import { FileDown, FileSpreadsheet, FileText, Download, CloudUpload } from 'lucide-react';
import { toast } from 'sonner';
import {
  exportCompleteActivityPdf,
  exportReportToPdf,
  exportToCsv,
  exportToExcel,
  PAYMENT_METHOD_LABELS,
  SERVICE_CATEGORY_LABELS,
  VISIT_TYPE_LABELS,
} from '../../lib/exports';
import {
  formatCurrency,
  formatDateOnly,
  formatDateTime,
  getTodayYmd,
  getYmdFromIso,
} from '../../lib/format';
import { PERMISSIONS } from '../../lib/permissions';
import { useParkStore } from '../../store/ParkStoreContext';

type ReportTab = 'recettes' | 'prestations' | 'frequentation' | 'reservations' | 'journalier' | 'caisse';
const VALID_REPORT_TABS = new Set<ReportTab>([
  'recettes',
  'prestations',
  'frequentation',
  'reservations',
  'journalier',
  'caisse',
]);

interface ReportsViewProps {
  routeSegments?: string[];
  onSubPathChange?: (segments: string[]) => void;
}

export function ReportsView({ routeSegments, onSubPathChange }: ReportsViewProps = {}) {
  const {
    state,
    currentUser,
    isOffline,
    authFetch,
    currentPresentCount,
    getVisitPresentCount,
    getVisitFinancials,
    getReservationFinancials,
    recordAuditExport,
  } = useParkStore();

  const tz = state.settings.timezone;
  const currency = state.settings.currency;
  const today = getTodayYmd(tz);

  const seg0 = routeSegments?.[0] as ReportTab | undefined;
  const [tab, setTab] = useState<ReportTab>(() => {
    return seg0 && VALID_REPORT_TABS.has(seg0) ? seg0 : 'recettes';
  });

  useEffect(() => {
    if (seg0 && VALID_REPORT_TABS.has(seg0) && seg0 !== tab) {
      setTab(seg0);
    }
  }, [seg0]);



  const [dateFrom, setDateFrom] = useState(() => {
    const d = new Date(Date.now() - 30 * 86400 * 1000);
    return getYmdFromIso(d.toISOString(), tz);
  });
  const [dateTo, setDateTo] = useState(today);
  const [agentFilter, setAgentFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [serviceFilter, setServiceFilter] = useState('all');
  const [archivingR2, setArchivingR2] = useState(false);

  const canExportClients = PERMISSIONS.canExportClientData(currentUser);
  const activeTabExportAllowed =
    canExportClients || (tab !== 'frequentation' && tab !== 'reservations');

  const inRange = (ymd: string) => ymd >= dateFrom && ymd <= dateTo;

  const filteredPayments = useMemo(() => {
    return state.payments.filter((p) => {
      const ymd = getYmdFromIso(p.paidAt, tz);
      if (!inRange(ymd)) return false;
      if (agentFilter !== 'all' && p.agentId !== agentFilter) return false;
      if (tab === 'recettes' && statusFilter !== 'all' && p.status !== statusFilter) return false;
      return true;
    });
  }, [state.payments, dateFrom, dateTo, agentFilter, statusFilter, tab, tz]);

  const filteredVisits = useMemo(() => {
    return state.visits.filter((v) => {
      const ymd = getYmdFromIso(v.enteredAt, tz);
      if (!inRange(ymd)) return false;
      if (agentFilter !== 'all' && v.handledBy !== agentFilter) return false;
      if (tab === 'frequentation' && statusFilter !== 'all' && v.status !== statusFilter) return false;
      return true;
    });
  }, [state.visits, dateFrom, dateTo, agentFilter, statusFilter, tab, tz]);

  const filteredReservations = useMemo(() => {
    return state.reservations.filter((r) => {
      if (!inRange(r.reservationDate)) return false;
      if (agentFilter !== 'all' && r.createdBy !== agentFilter) return false;
      if (tab === 'reservations' && statusFilter !== 'all' && r.status !== statusFilter) return false;
      return true;
    });
  }, [state.reservations, dateFrom, dateTo, agentFilter, statusFilter, tab]);

  const filteredSessions = useMemo(() => {
    return state.cashSessions.filter((s) => {
      const ymd = getYmdFromIso(s.openedAt, tz);
      if (!inRange(ymd)) return false;
      if (agentFilter !== 'all' && s.agentId !== agentFilter) return false;
      if (tab === 'caisse' && statusFilter !== 'all' && s.status !== statusFilter) return false;
      return true;
    });
  }, [state.cashSessions, dateFrom, dateTo, agentFilter, statusFilter, tab, tz]);

  // Financial aggregates (Prévu / Encaissé / Acompte / Solde dû / Remboursé)
  const financialTotals = useMemo(() => {
    let expectedTotal = 0;
    for (const v of filteredVisits) expectedTotal += v.expectedAmount;
    for (const r of filteredReservations) {
      if (!r.linkedVisitId && !['annulee', 'non_honoree'].includes(r.status)) {
        expectedTotal += r.expectedAmount;
      }
    }

    let collected = 0;
    let deposits = 0;
    let refunded = 0;
    const byMethod: Record<string, number> = {
      especes: 0,
      mobile_money: 0,
      carte: 0,
      virement: 0,
    };

    for (const p of filteredPayments) {
      if (p.status !== 'valide') continue;
      if (p.kind === 'encaissement') {
        collected += p.amount;
        if (p.purpose === 'acompte') deposits += p.amount;
        if (p.method in byMethod) byMethod[p.method] += p.amount;
      } else {
        refunded += p.amount;
        if (p.method in byMethod) byMethod[p.method] -= p.amount;
      }
    }

    const netCollected = Math.max(0, collected - refunded);
    const balanceDue = Math.max(0, expectedTotal - netCollected);
    return { expectedTotal, netCollected, deposits, refunded, balanceDue, byMethod };
  }, [filteredVisits, filteredReservations, filteredPayments]);

  // Revenue breakdown by Prestation / Service (Section 3.8 of Cahier des charges)
  const prestationBreakdown = useMemo(() => {
    const map = new Map<
      string,
      {
        serviceId: string;
        code: string;
        name: string;
        category: string;
        quantity: number;
        dossiers: number;
        expectedAmount: number;
        collectedAmount: number;
      }
    >();

    const serviceById = new Map(state.services.map((s) => [s.id, s]));

    const addLine = (
      serviceId: string,
      serviceName: string,
      quantity: number,
      lineTotal: number,
      collectedRatio: number
    ) => {
      if (serviceFilter !== 'all' && serviceId !== serviceFilter) return;
      const catalog = serviceById.get(serviceId);
      const key = serviceId || serviceName;
      const existing = map.get(key) ?? {
        serviceId: key,
        code: catalog?.code ?? 'AUTRE',
        name: catalog?.name ?? serviceName,
        category: catalog ? SERVICE_CATEGORY_LABELS[catalog.category] : 'Prestation',
        quantity: 0,
        dossiers: 0,
        expectedAmount: 0,
        collectedAmount: 0,
      };
      existing.quantity += quantity;
      existing.dossiers += 1;
      existing.expectedAmount += lineTotal;
      existing.collectedAmount += Math.round(lineTotal * collectedRatio);
      map.set(key, existing);
    };

    for (const v of filteredVisits) {
      if (v.status === 'annulee') continue;
      const fin = getVisitFinancials(v.id);
      const ratio = fin.expected > 0 ? Math.min(1, fin.paidNet / fin.expected) : 0;
      for (const item of v.items) {
        addLine(item.serviceId, item.serviceName, item.quantity, item.lineTotal, ratio);
      }
    }

    for (const r of filteredReservations) {
      if (r.linkedVisitId || ['annulee', 'non_honoree'].includes(r.status)) continue;
      const fin = getReservationFinancials(r.id);
      const ratio = fin.expected > 0 ? Math.min(1, fin.paidNet / fin.expected) : 0;
      for (const item of r.items) {
        addLine(item.serviceId, item.serviceName, item.quantity, item.lineTotal, ratio);
      }
    }

    for (const p of filteredPayments) {
      if (p.status !== 'valide' || p.visitId || p.reservationId || !p.serviceId) continue;
      const sign = p.kind === 'encaissement' ? 1 : -1;
      const catalog = serviceById.get(p.serviceId);
      addLine(
        p.serviceId,
        catalog?.name ?? p.linkedLabel,
        sign > 0 ? 1 : 0,
        sign * p.amount,
        1
      );
    }

    return Array.from(map.values()).sort((a, b) => b.collectedAmount - a.collectedAmount);
  }, [
    state.services,
    filteredVisits,
    filteredReservations,
    filteredPayments,
    serviceFilter,
    getVisitFinancials,
    getReservationFinancials,
  ]);

  // Build reusable datasets for Visiteurs, Ventes, Réservations, Caisse, Synthèse
  const datasets = useMemo(() => {
    const ventes = {
      title: 'Rapport des ventes et recettes',
      headers: ['Référence', 'Reçu', 'Date', 'Objet', 'Type', 'Moyen', 'Agent', 'Statut', 'Montant'],
      rows: filteredPayments.map((p) => [
        p.ref,
        p.receiptRef,
        formatDateTime(p.paidAt, tz),
        p.linkedLabel,
        p.kind,
        PAYMENT_METHOD_LABELS[p.method] || p.method,
        p.agentName,
        p.status,
        `${p.kind === 'encaissement' ? '' : '-'}${formatCurrency(p.amount, p.currency)}`,
      ]),
    };

    const visiteurs = {
      title: 'Rapport d’activité visiteurs',
      headers: ['Réf. visite', 'Date entrée', 'Responsable', 'Type', 'Déclarés', 'Présents', 'Agent', 'Statut', 'Montant prévu'],
      rows: filteredVisits.map((v) => [
        v.ref,
        formatDateTime(v.enteredAt, tz),
        v.customerName,
        VISIT_TYPE_LABELS[v.visitType],
        v.personsDeclared,
        getVisitPresentCount(v.id),
        v.handledByName,
        v.status,
        formatCurrency(v.expectedAmount, currency),
      ]),
    };

    const reservations = {
      title: 'Rapport des réservations',
      headers: ['Réf.', 'Date', 'Créneau', 'Client', 'Pers.', 'Statut', 'Prévu', 'Encaissé net', 'Solde dû'],
      rows: filteredReservations.map((r) => {
        const fin = getReservationFinancials(r.id);
        return [
          r.ref,
          formatDateOnly(r.reservationDate, tz),
          r.timeSlot,
          r.customerName,
          r.persons,
          r.status,
          formatCurrency(fin.expected, currency),
          formatCurrency(fin.paidNet, currency),
          formatCurrency(fin.balanceDue, currency),
        ];
      }),
    };

    const caisse = {
      title: 'Rapport des clôtures de caisse et écarts',
      headers: ['Session', 'Caissier', 'Ouverture', 'Clôture', 'Fond initial', 'Théorique', 'Compté', 'Écart', 'Motif'],
      rows: filteredSessions.map((s) => [
        s.ref,
        s.agentName,
        formatDateTime(s.openedAt, tz),
        s.closedAt ? formatDateTime(s.closedAt, tz) : 'Ouverte',
        formatCurrency(s.openingFloat, currency),
        s.expectedCash !== null ? formatCurrency(s.expectedCash, currency) : '—',
        s.countedCash !== null ? formatCurrency(s.countedCash, currency) : '—',
        s.variance !== null ? formatCurrency(s.variance, currency) : '—',
        s.varianceReason || '—',
      ]),
    };

    const entries = state.movements
      .filter((m) => m.type === 'entree' && inRange(getYmdFromIso(m.occurredAt, tz)))
      .reduce((acc, m) => acc + m.persons, 0);
    const exits = state.movements
      .filter((m) => m.type === 'sortie' && inRange(getYmdFromIso(m.occurredAt, tz)))
      .reduce((acc, m) => acc + m.persons, 0);

    const journalier = {
      title: 'Synthèse d’activité sur la période',
      headers: ['Indicateur', 'Valeur'],
      rows: [
        ['Visiteurs présents actuellement', `${currentPresentCount} pers.`],
        ['Total entrées sur la période', `${entries} pers.`],
        ['Total sorties sur la période', `${exits} pers.`],
        ['Nombre de dossiers visites', `${filteredVisits.length}`],
        ['Nombre de réservations', `${filteredReservations.length}`],
        ['Montant prévu (visites & réservations)', formatCurrency(financialTotals.expectedTotal, currency)],
        ['Recettes encaissées nettes', formatCurrency(financialTotals.netCollected, currency)],
        ['Dont acomptes reçus', formatCurrency(financialTotals.deposits, currency)],
        ['Remboursements / annulations', formatCurrency(financialTotals.refunded, currency)],
        ['Solde encore dû', formatCurrency(financialTotals.balanceDue, currency)],
      ],
    };

    const prestations = {
      title: 'Recettes et volumes par prestation',
      headers: ['Code', 'Prestation', 'Catégorie', 'Qté vendue', 'Dossiers', 'Montant prévu', 'Encaissé net estimé', 'Solde dû'],
      rows: prestationBreakdown.map((item) => [
        item.code,
        item.name,
        item.category,
        item.quantity,
        item.dossiers,
        formatCurrency(item.expectedAmount, currency),
        formatCurrency(item.collectedAmount, currency),
        formatCurrency(Math.max(0, item.expectedAmount - item.collectedAmount), currency),
      ]),
    };

    return {
      recettes: ventes,
      prestations,
      frequentation: visiteurs,
      reservations,
      caisse,
      journalier,
    };
  }, [
    filteredPayments,
    filteredVisits,
    filteredReservations,
    filteredSessions,
    prestationBreakdown,
    state.movements,
    currentPresentCount,
    financialTotals,
    getVisitPresentCount,
    getReservationFinancials,
    tz,
    currency,
    dateFrom,
    dateTo,
  ]);

  const reportTable = datasets[tab];

  const chartData = useMemo(() => {
    if (tab === 'recettes' || tab === 'journalier') {
      return Object.entries(financialTotals.byMethod).map(([m, val]) => ({
        name: PAYMENT_METHOD_LABELS[m] || m,
        valeur: Math.max(0, val),
      }));
    }
    if (tab === 'prestations') {
      return prestationBreakdown.slice(0, 10).map((item) => ({
        name: item.name.length > 18 ? `${item.name.slice(0, 18)}…` : item.name,
        valeur: Math.max(0, item.collectedAmount),
      }));
    }
    if (tab === 'frequentation') {
      const counts = { individuel: 0, famille: 0, groupe: 0 };
      for (const v of filteredVisits) counts[v.visitType] += v.personsDeclared;
      return Object.entries(counts).map(([k, val]) => ({
        name: VISIT_TYPE_LABELS[k] || k,
        valeur: val,
      }));
    }
    if (tab === 'reservations') {
      const statusMap: Record<string, number> = {};
      for (const r of filteredReservations) {
        statusMap[r.status] = (statusMap[r.status] ?? 0) + 1;
      }
      return Object.entries(statusMap).map(([k, val]) => ({ name: k, valeur: val }));
    }
    return filteredSessions.map((s) => ({
      name: s.ref,
      valeur: s.countedCash ?? s.openingFloat,
    }));
  }, [tab, financialTotals.byMethod, prestationBreakdown, filteredVisits, filteredReservations, filteredSessions]);

  const filtersSummary = `${formatDateOnly(dateFrom, tz)} au ${formatDateOnly(dateTo, tz)} · Statut : ${
    statusFilter === 'all' ? 'Tous' : statusFilter
  } · Agent : ${
    agentFilter === 'all'
      ? 'Tous'
      : state.users.find((u) => u.id === agentFilter)?.fullName ?? agentFilter
  }`;

  const exportDataset = (targetTab: ReportTab, format: 'CSV' | 'XLSX' | 'PDF') => {
    if (isOffline) {
      toast.error('Les exports sont désactivés en mode hors ligne.');
      return;
    }
    if (
      (targetTab === 'frequentation' || targetTab === 'reservations') &&
      !PERMISSIONS.canExportClientData(currentUser)
    ) {
      toast.error('L’export de données nominatives clients est réservé aux administrateurs et responsables.');
      return;
    }

    const ds = datasets[targetTab];
    const filename = `ecopark-${targetTab}-${dateFrom}-${dateTo}`;

    if (format === 'CSV') {
      exportToCsv(filename, ds.headers, ds.rows);
    } else if (format === 'XLSX') {
      exportToExcel(filename, targetTab, ds.headers, ds.rows);
    } else {
      exportReportToPdf({
        filename,
        title: ds.title,
        subtitle: `Période du ${formatDateOnly(dateFrom, tz)} au ${formatDateOnly(dateTo, tz)}`,
        filtersSummary,
        authorName: currentUser?.fullName ?? 'Agent',
        settings: state.settings,
        kpis: [
          { label: 'Prévu', value: formatCurrency(financialTotals.expectedTotal, currency) },
          { label: 'Encaissé net', value: formatCurrency(financialTotals.netCollected, currency) },
          { label: 'Acomptes', value: formatCurrency(financialTotals.deposits, currency) },
          { label: 'Solde dû', value: formatCurrency(financialTotals.balanceDue, currency) },
        ],
        headers: ds.headers,
        rows: ds.rows,
      });
    }
    recordAuditExport(ds.title, format, filtersSummary);
    toast.success(`${ds.title} exporté en ${format} et journalisé.`);
  };

  const handleExportCompletePdf = () => {
    if (isOffline) {
      toast.error('Les exports sont désactivés en mode hors ligne.');
      return;
    }
    if (!PERMISSIONS.canExportClientData(currentUser)) {
      toast.error('Le rapport complet nominatif est réservé aux administrateurs et responsables.');
      return;
    }
    exportCompleteActivityPdf({
      filename: `ecopark-rapport-activite-complet-${dateFrom}-${dateTo}.pdf`,
      periodLabel: `${formatDateOnly(dateFrom, tz)} – ${formatDateOnly(dateTo, tz)}`,
      filtersSummary,
      authorName: currentUser?.fullName ?? 'Agent',
      settings: state.settings,
      kpis: [
        { label: 'Visites', value: `${filteredVisits.length} dossiers` },
        { label: 'Réservations', value: `${filteredReservations.length}` },
        { label: 'Encaissé net', value: formatCurrency(financialTotals.netCollected, currency) },
        { label: 'Solde dû', value: formatCurrency(financialTotals.balanceDue, currency) },
      ],
      sections: [
        {
          heading: 'Activité Visiteurs',
          headers: datasets.frequentation.headers,
          rows: datasets.frequentation.rows,
        },
        {
          heading: 'Ventes & Recettes',
          headers: datasets.recettes.headers,
          rows: datasets.recettes.rows,
        },
        {
          heading: 'Recettes par prestation',
          headers: datasets.prestations.headers,
          rows: datasets.prestations.rows,
        },
        {
          heading: 'Réservations',
          headers: datasets.reservations.headers,
          rows: datasets.reservations.rows,
        },
      ],
    });
    recordAuditExport('Rapport d’activité complet (Visiteurs + Ventes + Prestations + Réservations)', 'PDF', filtersSummary);
    toast.success('Rapport d’activité complet (PDF) téléchargé et journalisé.');
  };

  const handleArchiveReportToR2 = async () => {
    if (isOffline) {
      toast.error('L’archivage cloud R2 nécessite une connexion réseau.');
      return;
    }
    if (!activeTabExportAllowed) {
      toast.error('L’archivage des données nominatives clients est réservé aux administrateurs et responsables.');
      return;
    }
    setArchivingR2(true);
    try {
      const escapeCsv = (val: string | number) => {
        const str = String(val ?? '');
        if (str.includes(';') || str.includes('"') || str.includes('\n')) {
          return `"${str.replace(/"/g, '""')}"`;
        }
        return str;
      };
      const csvLines = [
        reportTable.headers.map(escapeCsv).join(';'),
        ...reportTable.rows.map((r) => r.map(escapeCsv).join(';')),
      ];
      const csvContent = `\uFEFF${csvLines.join('\n')}`;
      const contentBase64 = btoa(unescape(encodeURIComponent(csvContent)));
      const resp = await authFetch('/api/storage/archive', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          folder: 'reports',
          filename: `ecopark-${tab}-${dateFrom}-${dateTo}.csv`,
          contentBase64,
          contentType: 'text/csv;charset=utf-8',
        }),
      });
      const json = (await resp.json()) as { ok?: boolean; message?: string };
      if (!resp.ok || !json.ok) {
        toast.error(json.message || 'Échec de l’archivage du rapport sur Cloudflare R2.');
      } else {
        recordAuditExport(`${reportTable.title} (Archive R2)`, 'CSV', filtersSummary);
        toast.success(json.message || 'Rapport archivé sur Cloudflare R2 et journalisé.');
      }
    } catch {
      toast.error('Impossible de joindre le serveur d’archivage Cloudflare R2.');
    } finally {
      setArchivingR2(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Financial Distinction Strip (R5 & Section 15) */}
      <section className="grid grid-cols-2 lg:grid-cols-5 gap-3.5">
        <div className="bg-white rounded-[12px] border border-[#E2E8DF] p-4">
          <div className="text-xs text-[#5F7367]">Montant prévu</div>
          <div className="text-lg font-bold font-mono tabular-nums text-[#14281D] mt-1">
            {formatCurrency(financialTotals.expectedTotal, currency)}
          </div>
        </div>
        <div className="bg-white rounded-[12px] border border-[#E2E8DF] p-4">
          <div className="text-xs text-[#5F7367]">Encaissé net</div>
          <div className="text-lg font-bold font-mono tabular-nums text-[#0E5A33] mt-1">
            {formatCurrency(financialTotals.netCollected, currency)}
          </div>
        </div>
        <div className="bg-white rounded-[12px] border border-[#E2E8DF] p-4">
          <div className="text-xs text-[#5F7367]">Dont acomptes</div>
          <div className="text-lg font-bold font-mono tabular-nums text-[#1D4ED8] mt-1">
            {formatCurrency(financialTotals.deposits, currency)}
          </div>
        </div>
        <div className="bg-white rounded-[12px] border border-[#E2E8DF] p-4">
          <div className="text-xs text-[#5F7367]">Solde encore dû</div>
          <div className="text-lg font-bold font-mono tabular-nums text-[#D97706] mt-1">
            {formatCurrency(financialTotals.balanceDue, currency)}
          </div>
        </div>
        <div className="bg-white rounded-[12px] border border-[#E2E8DF] p-4 col-span-2 lg:col-span-1">
          <div className="text-xs text-[#5F7367]">Remboursé / Annulé</div>
          <div className="text-lg font-bold font-mono tabular-nums text-[#DC2626] mt-1">
            {formatCurrency(financialTotals.refunded, currency)}
          </div>
        </div>
      </section>

      {/* Direct Activity Export Hub (Visiteurs, Ventes, Réservations — PDF & CSV) */}
      <section className="bg-white rounded-[12px] border border-[#E2E8DF] p-5 space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-[#14281D]">
              Exportation des rapports d’activité (PDF & CSV)
            </h2>
            <p className="text-xs text-[#5F7367] mt-0.5">
              Les fichiers générés reprennent exactement les filtres de dates et d’agent sélectionnés ci-dessous.
            </p>
          </div>
          <button
            type="button"
            disabled={!canExportClients || isOffline}
            title={
              !canExportClients
                ? 'Réservé aux Administrateurs et Responsables (données nominatives clients)'
                : isOffline
                  ? 'Indisponible hors ligne'
                  : 'Télécharger le rapport complet au format PDF'
            }
            onClick={handleExportCompletePdf}
            className="min-h-[42px] px-4 rounded-[10px] bg-[#0E5A33] hover:bg-[#0A3F25] disabled:opacity-45 disabled:cursor-not-allowed text-white text-xs font-semibold inline-flex items-center justify-center gap-2 cursor-pointer whitespace-nowrap"
          >
            <Download className="w-4 h-4" />
            <span>
              {canExportClients
                ? 'Télécharger le rapport complet (PDF)'
                : 'Rapport complet PDF (Admin / Resp.)'}
            </span>
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5 pt-1">
          {(
            [
              {
                key: 'frequentation' as const,
                title: 'Visiteurs & entrées/sorties',
                meta: `${filteredVisits.length} visite(s) · ${filteredVisits.reduce((a, v) => a + v.personsDeclared, 0)} pers.`,
                requiresClientPerm: true,
              },
              {
                key: 'recettes' as const,
                title: 'Ventes & recettes caisse',
                meta: `${filteredPayments.length} opération(s) · ${formatCurrency(financialTotals.netCollected, currency)}`,
                requiresClientPerm: false,
              },
              {
                key: 'reservations' as const,
                title: 'Réservations',
                meta: `${filteredReservations.length} dossier(s) · ${filteredReservations.reduce((a, r) => a + r.persons, 0)} pers.`,
                requiresClientPerm: true,
              },
            ]
          ).map((card) => {
            const cardExportBlocked = (card.requiresClientPerm && !canExportClients) || isOffline;
            return (
              <div
                key={card.key}
                className="p-4 rounded-[10px] bg-[#F5F7F3] border border-[#E2E8DF] flex flex-col justify-between gap-3"
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <div className="text-sm font-bold text-[#14281D]">{card.title}</div>
                    {card.requiresClientPerm && !canExportClients && (
                      <span className="text-[10px] font-semibold text-[#B45309] bg-amber-50 border border-amber-200 px-1.5 py-0.5 rounded">
                        Admin / Resp.
                      </span>
                    )}
                  </div>
                  <div className="text-xs text-[#5F7367] mt-0.5 tabular-nums">{card.meta}</div>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={cardExportBlocked}
                    onClick={() => exportDataset(card.key, 'PDF')}
                    className="flex-1 min-h-[36px] px-3 rounded-[8px] bg-white border border-[#0E5A33] text-[#0E5A33] hover:bg-[#E8F5E0] disabled:opacity-45 disabled:cursor-not-allowed text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <FileText className="w-3.5 h-3.5" />
                    <span>PDF</span>
                  </button>
                  <button
                    type="button"
                    disabled={cardExportBlocked}
                    onClick={() => exportDataset(card.key, 'CSV')}
                    className="flex-1 min-h-[36px] px-3 rounded-[8px] bg-white border border-[#E2E8DF] text-[#14281D] hover:bg-white/70 disabled:opacity-45 disabled:cursor-not-allowed text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <FileDown className="w-3.5 h-3.5" />
                    <span>CSV</span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Report Selector, Filters & Active View Export */}
      <section className="bg-white rounded-[12px] border border-[#E2E8DF] p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1 p-1 rounded-[10px] bg-[#F5F7F3] border border-[#E2E8DF]">
            {(
              [
                ['recettes', 'Ventes & Recettes'],
                ['prestations', 'Par prestation'],
                ['frequentation', 'Visiteurs'],
                ['reservations', 'Réservations'],
                ['journalier', 'Synthèse'],
                ['caisse', 'Clôtures caisse'],
              ] as [ReportTab, string][]
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => {
                  setTab(id);
                  setStatusFilter('all');
                  onSubPathChange?.([id]);
                }}
                className={`min-h-[36px] px-3 rounded-[8px] text-xs font-semibold cursor-pointer ${
                  tab === id ? 'bg-white text-[#0E5A33] shadow-xs' : 'text-[#5F7367]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={!activeTabExportAllowed || isOffline}
              onClick={() => exportDataset(tab, 'CSV')}
              className="min-h-[38px] px-3 rounded-[10px] border border-[#E2E8DF] hover:bg-[#F5F7F3] disabled:opacity-45 disabled:cursor-not-allowed text-xs font-semibold text-[#14281D] inline-flex items-center gap-1.5 cursor-pointer"
            >
              <FileDown className="w-3.5 h-3.5" />
              <span>CSV</span>
            </button>
            <button
              type="button"
              disabled={!activeTabExportAllowed || isOffline}
              onClick={() => exportDataset(tab, 'XLSX')}
              className="min-h-[38px] px-3 rounded-[10px] border border-[#E2E8DF] hover:bg-[#F5F7F3] disabled:opacity-45 disabled:cursor-not-allowed text-xs font-semibold text-[#14281D] inline-flex items-center gap-1.5 cursor-pointer"
            >
              <FileSpreadsheet className="w-3.5 h-3.5 text-[#0E5A33]" />
              <span>Excel (.xlsx)</span>
            </button>
            <button
              type="button"
              disabled={!activeTabExportAllowed || isOffline}
              onClick={() => exportDataset(tab, 'PDF')}
              className="min-h-[38px] px-3.5 rounded-[10px] bg-[#0E5A33] hover:bg-[#0A3F25] disabled:opacity-45 disabled:cursor-not-allowed text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <FileText className="w-3.5 h-3.5" />
              <span>PDF (vue active)</span>
            </button>
            <button
              type="button"
              disabled={!activeTabExportAllowed || isOffline || archivingR2}
              onClick={() => void handleArchiveReportToR2()}
              className="min-h-[38px] px-3 rounded-[10px] border border-[#0E5A33] text-[#0E5A33] hover:bg-[#E8F5E0] disabled:opacity-45 disabled:cursor-not-allowed text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <CloudUpload className="w-3.5 h-3.5" />
              <span>{archivingR2 ? 'Archivage…' : 'Archiver R2'}</span>
            </button>
          </div>
        </div>
        {!activeTabExportAllowed && (
          <div className="p-3 rounded-[10px] bg-amber-50 border border-amber-200 text-xs text-[#92400E]">
            Consultation autorisée : l’exportation des fichiers nominatifs (Visiteurs / Réservations) est réservée aux Administrateurs et Responsables. Les exports financiers (Ventes & Recettes, Synthèse, Clôtures caisse) restent disponibles pour votre profil.
          </div>
        )}

        <div className="flex flex-wrap items-center gap-3 pt-2 border-t border-[#E2E8DF]">
          <div className="flex items-center gap-2 text-xs">
            <label htmlFor="rep-from" className="font-semibold text-[#5F7367]">
              Du
            </label>
            <input
              id="rep-from"
              type="date"
              value={dateFrom}
              onChange={(e) => setDateFrom(e.target.value)}
              className="min-h-[38px] px-2.5 rounded-[8px] border border-[#E2E8DF] text-xs"
            />
          </div>
          <div className="flex items-center gap-2 text-xs">
            <label htmlFor="rep-to" className="font-semibold text-[#5F7367]">
              Au
            </label>
            <input
              id="rep-to"
              type="date"
              value={dateTo}
              onChange={(e) => setDateTo(e.target.value)}
              className="min-h-[38px] px-2.5 rounded-[8px] border border-[#E2E8DF] text-xs"
            />
          </div>
          <select
            aria-label="Filtrer par agent"
            value={agentFilter}
            onChange={(e) => setAgentFilter(e.target.value)}
            className="min-h-[38px] px-3 rounded-[8px] border border-[#E2E8DF] text-xs bg-white"
          >
            <option value="all">Tous les agents</option>
            {state.users.map((u) => (
              <option key={u.id} value={u.id}>
                {u.fullName}
              </option>
            ))}
          </select>
          {tab === 'prestations' && (
            <select
              aria-label="Filtrer par prestation"
              value={serviceFilter}
              onChange={(e) => setServiceFilter(e.target.value)}
              className="min-h-[38px] px-3 rounded-[8px] border border-[#E2E8DF] text-xs bg-white"
            >
              <option value="all">Toutes les prestations</option>
              {state.services.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.code} — {s.name}
                </option>
              ))}
            </select>
          )}
          {tab !== 'journalier' && tab !== 'prestations' && (
            <select
              aria-label="Filtrer par statut"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="min-h-[38px] px-3 rounded-[8px] border border-[#E2E8DF] text-xs bg-white"
            >
              <option value="all">Tous les statuts</option>
              {tab === 'recettes' && (
                <>
                  <option value="valide">Validé</option>
                  <option value="en_attente_autorisation">En attente autorisation</option>
                  <option value="rejete">Rejeté</option>
                </>
              )}
              {tab === 'frequentation' && (
                <>
                  <option value="en_cours">Présent (en cours)</option>
                  <option value="terminee">Terminée</option>
                  <option value="annulee">Annulée</option>
                </>
              )}
              {tab === 'reservations' && (
                <>
                  <option value="en_attente">En attente</option>
                  <option value="confirmee">Confirmée</option>
                  <option value="arrivee_enregistree">Arrivée enregistrée</option>
                  <option value="terminee">Terminée</option>
                  <option value="annulee">Annulée</option>
                  <option value="non_honoree">Non honorée</option>
                </>
              )}
              {tab === 'caisse' && (
                <>
                  <option value="ouverte">Ouverte</option>
                  <option value="cloturee">Clôturée</option>
                </>
              )}
            </select>
          )}
        </div>
      </section>

      {/* Chart */}
      {chartData.length > 0 && (
        <section className="bg-white rounded-[12px] border border-[#E2E8DF] p-6">
          <h2 className="text-sm font-bold text-[#14281D] mb-4">
            Visualisation — {reportTable.title}
          </h2>
          <div className="h-56 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={chartData} margin={{ top: 4, right: 12, left: 0, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8DF" vertical={false} />
                <XAxis dataKey="name" tick={{ fontSize: 11, fill: '#5F7367' }} axisLine={false} tickLine={false} />
                <YAxis tick={{ fontSize: 11, fill: '#5F7367' }} axisLine={false} tickLine={false} />
                <Tooltip
                  formatter={(val: unknown) =>
                    tab === 'recettes' || tab === 'prestations' || tab === 'journalier' || tab === 'caisse'
                      ? formatCurrency(Number(val ?? 0), currency)
                      : String(val ?? 0)
                  }
                />
                <Bar dataKey="valeur" fill="#0E5A33" radius={[5, 5, 0, 0]} maxBarSize={42} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>
      )}

      {/* Exact Filtered Table (matches exports 1-to-1) */}
      <section className="bg-white rounded-[12px] border border-[#E2E8DF] overflow-hidden">
        <div className="px-5 py-3.5 border-b border-[#E2E8DF] flex items-center justify-between">
          <h2 className="text-sm font-bold text-[#14281D]">{reportTable.title}</h2>
          <span className="text-xs text-[#5F7367]">{reportTable.rows.length} ligne(s)</span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[#E2E8DF] bg-[#F5F7F3]/70 text-xs font-semibold text-[#5F7367]">
                {reportTable.headers.map((h) => (
                  <th key={h} className="py-3 px-4 whitespace-nowrap">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E2E8DF] text-xs">
              {reportTable.rows.map((row, idx) => (
                <tr key={idx} className="hover:bg-[#F5F7F3]/50">
                  {row.map((cell, cIdx) => (
                    <td key={cIdx} className="py-3 px-4 tabular-nums text-[#14281D]">
                      {cell}
                    </td>
                  ))}
                </tr>
              ))}
              {reportTable.rows.length === 0 && (
                <tr>
                  <td colSpan={reportTable.headers.length} className="py-8 text-center text-[#5F7367]">
                    Aucune donnée sur cette période.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
