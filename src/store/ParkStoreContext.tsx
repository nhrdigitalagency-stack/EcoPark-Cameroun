import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { createInitialSeedState, type ParkStateSnapshot } from '../data/seed';
import {
  formatCurrency,
  formatRef,
  formatTempRef,
  generateOpaqueQrToken,
  generateUuid,
  getTodayYmd,
  getYmdFromIso,
} from '../lib/format';
import {
  idbLoadOutbox,
  idbLoadState,
  idbSaveOutbox,
  idbSaveScans,
  idbSaveState,
} from '../lib/indexedDb';
import { PERMISSIONS } from '../lib/permissions';
import { mergeParkSnapshots, sanitizeSnapshotForClient } from '../lib/snapshotMerge';
import type {
  ActionResult,
  AppRole,
  AuditLog,
  CashSession,
  DiscountType,
  LineItem,
  LodgeBooking,
  ParkNotification,
  ParkSettings,
  Payment,
  PaymentMethod,
  PaymentPurpose,
  Reservation,
  ReservationStatus,
  ScanRecord,
  ServiceCategory,
  ServiceItem,
  SpaceBooking,
  StaffUser,
  SyncOperation,
  Ticket,
  TicketValidationCode,
  Visit,
  VisitMovement,
  VisitType,
} from '../types/ecopark';

const STORAGE_KEY = 'ecopark_cm_state_v5_prod';
const OUTBOX_KEY = 'ecopark_cm_outbox_v5_prod';
const SCANS_KEY = 'ecopark_cm_scans_v5_prod';
const CHANNEL_NAME = 'ecopark_cm_realtime_v5_prod';
const SESSION_AUTH_KEY = 'ecopark_cm_session_v1';

export interface EntityFinancials {
  expected: number;
  paidNet: number;
  deposits: number;
  refunded: number;
  balanceDue: number;
}

export interface RegisterEntryInput {
  customerName: string;
  customerPhone: string;
  customerEmail?: string;
  customerOrganization?: string;
  visitType: VisitType;
  persons: number;
  items: LineItem[];
  notes?: string;
  issueTicketImmediately?: boolean;
  capacityOverrideReason?: string;
  reservationId?: string | null;
  discountType?: DiscountType;
  discountPercent?: number;
  discountAmount?: number;
  discountReason?: string;
}

export interface CreateReservationInput {
  customerName: string;
  customerPhone: string;
  customerEmail?: string;
  customerOrganization?: string;
  reservationDate: string;
  timeSlot: string;
  persons: number;
  items: LineItem[];
  depositExpected: number;
  notes?: string;
  discountType?: DiscountType;
  discountPercent?: number;
  discountAmount?: number;
  discountReason?: string;
}

export interface PublicBookingInput {
  customerName: string;
  customerPhone: string;
  customerEmail: string;
  reservationDate: string;
  timeSlot: string;
  persons: number;
  infantsUnder3: number;
  items: LineItem[];
  depositPaid: number;
  paymentMethod: PaymentMethod;
  providerReference?: string;
  notes?: string;
}

export interface CreateSpaceBookingInput {
  spaceName: string;
  spaceType: SpaceBooking['spaceType'];
  eventTitle: string;
  customerName: string;
  customerPhone: string;
  date: string;
  timeSlot: string;
  guests: number;
  amount: number;
  notes?: string;
}

export interface CreateLodgeBookingInput {
  lodgeId: string;
  guestName: string;
  guestPhone: string;
  checkIn: string;
  checkOut: string;
  guests: number;
  notes?: string;
}

export interface CreateLodgeUnitInput {
  name: string;
  capacity: number;
  nightlyRate: number;
  amenities: string;
}

export interface RecordPaymentInput {
  targetType: 'visit' | 'reservation' | 'service';
  targetId: string;
  purpose: PaymentPurpose;
  method: PaymentMethod;
  amount: number;
  providerReference?: string;
  notes?: string;
}

function resolveDiscount(
  subtotal: number,
  discountType?: DiscountType,
  discountPercent?: number,
  discountFixed?: number,
  discountReason?: string
): {
  ok: boolean;
  message?: string;
  discountType: DiscountType;
  discountPercent: number;
  discountAmount: number;
  discountReason: string;
  expectedAmount: number;
} {
  const type: DiscountType = discountType ?? 'aucune';
  if (type === 'aucune') {
    return {
      ok: true,
      discountType: 'aucune',
      discountPercent: 0,
      discountAmount: 0,
      discountReason: '',
      expectedAmount: subtotal,
    };
  }
  const cleanReason = (discountReason ?? '').trim();
  if (cleanReason.length < 4) {
    return {
      ok: false,
      message: 'Un motif explicite (min. 4 caractères) est obligatoire pour toute remise ou gratuité.',
      discountType: type,
      discountPercent: 0,
      discountAmount: 0,
      discountReason: '',
      expectedAmount: subtotal,
    };
  }
  let pct = 0;
  let amount = 0;
  if (type === 'gratuite_enfant' || type === 'invite_direction') {
    pct = 100;
    amount = subtotal;
  } else if (type === 'pourcentage' || type === 'partenaire') {
    pct = Math.max(0, Math.min(100, Math.round(discountPercent ?? 0)));
    amount = Math.round((subtotal * pct) / 100);
  } else if (type === 'montant_fixe') {
    amount = Math.max(0, Math.min(subtotal, Math.round(discountFixed ?? 0)));
    pct = subtotal > 0 ? Math.round((amount / subtotal) * 100) : 0;
  }
  return {
    ok: true,
    discountType: type,
    discountPercent: pct,
    discountAmount: amount,
    discountReason: cleanReason,
    expectedAmount: Math.max(0, subtotal - amount),
  };
}

interface ParkStoreContextValue {
  state: ParkStateSnapshot;
  currentUser: StaffUser | null;
  isOffline: boolean;
  setSimulatedOffline: (offline: boolean) => void;
  outbox: SyncOperation[];
  lastSyncAt: string | null;
  scanHistory: ScanRecord[];
  // Derived live metrics
  currentPresentCount: number;
  getVisitPresentCount: (visitId: string) => number;
  getVisitFinancials: (visitId: string) => EntityFinancials;
  getReservationFinancials: (reservationId: string) => EntityFinancials;
  getCashSessionSummary: (sessionId: string) => {
    cashIn: number;
    cashRefunds: number;
    mobileMoneyIn: number;
    cardIn: number;
    transferIn: number;
    otherIn: number;
    totalNet: number;
    expectedCash: number;
    operationsCount: number;
  };
  activeUserCashSession: CashSession | null;
  unreadNotificationsCount: number;
  userNotifications: ParkNotification[];
  // Auth & Security (Server-verified scrypt + sessionStorage/HttpOnly cookie session)
  authToken: string | null;
  isRestoringSession: boolean;
  needsAdminBootstrap: boolean;
  authStatusChecked: boolean;
  cloudSyncStatus: 'idle' | 'syncing' | 'synced' | 'offline' | 'error';
  cloudRevision: number;
  lastCloudSyncAt: string | null;
  authFetch: (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;
  bootstrapAdmin: (password: string, fullName?: string) => Promise<ActionResult<StaffUser>>;
  login: (identifier: string, password: string) => Promise<ActionResult<StaffUser>>;
  logout: () => void;
  requestPasswordReset: (email: string) => ActionResult;
  updateOwnProfile: (fullName: string, phone: string, newPassword?: string) => Promise<ActionResult>;
  // Visitors & Movements
  registerEntry: (input: RegisterEntryInput) => ActionResult<{ visit: Visit; ticket?: Ticket }>;
  registerExit: (visitId: string, persons: number) => ActionResult;
  correctMovement: (visitId: string, delta: number, reason: string) => ActionResult;
  // Reservations
  createReservation: (input: CreateReservationInput) => ActionResult<Reservation>;
  transitionReservationStatus: (
    reservationId: string,
    nextStatus: ReservationStatus,
    reason?: string
  ) => ActionResult;
  convertReservationToVisit: (
    reservationId: string,
    personsArrived: number,
    capacityOverrideReason?: string
  ) => ActionResult<Visit>;
  // Tickets
  issueTicket: (params: {
    visitId?: string | null;
    reservationId?: string | null;
    serviceId?: string | null;
    holderLabel: string;
    validDate: string;
    persons: number;
    maxEntries?: number;
  }) => ActionResult<Ticket>;
  reprintTicket: (ticketId: string) => ActionResult<Ticket>;
  cancelTicket: (ticketId: string, reason: string) => ActionResult;
  validateTicket: (
    input: string,
    personsToAdmit?: number
  ) => {
    code: TicketValidationCode;
    message: string;
    ticket?: Ticket;
    visitId?: string | null;
    remainingPersons?: number;
    admitted?: number;
  };
  // Cashier & Payments
  openCashSession: (openingFloat: number) => ActionResult<CashSession>;
  closeCashSession: (
    sessionId: string,
    countedCash: number,
    varianceReason: string
  ) => ActionResult<CashSession>;
  recordPayment: (input: RecordPaymentInput) => ActionResult<Payment>;
  requestRefund: (paymentId: string, amount: number, reason: string) => ActionResult<Payment>;
  approveRefund: (refundPaymentId: string) => ActionResult;
  rejectRefund: (refundPaymentId: string, reason: string) => ActionResult;
  cancelPayment: (paymentId: string, reason: string) => ActionResult;
  // Users
  createStaffUser: (input: {
    fullName: string;
    username: string;
    email: string;
    phone: string;
    password: string;
    roles: AppRole[];
  }) => Promise<ActionResult<StaffUser>>;
  updateStaffUser: (
    userId: string,
    updates: { fullName: string; phone: string; roles: AppRole[]; isActive: boolean }
  ) => ActionResult;
  resetStaffPassword: (userId: string, newPassword: string) => Promise<ActionResult>;
  // Settings & Services
  updateSettings: (updates: Partial<ParkSettings>) => ActionResult;
  createService: (input: {
    code: string;
    name: string;
    description: string;
    category: ServiceCategory;
    unitPrice: number;
    countsForPresence: boolean;
    capacityPerDay: number | null;
    capacityPerSlot: number | null;
    requiresReservation: boolean;
    conditions: string;
  }) => ActionResult<ServiceItem>;
  updateService: (
    serviceId: string,
    updates: Partial<ServiceItem>,
    priceChangeReason?: string
  ) => ActionResult;
  anonymizeOldCustomers: () => ActionResult<{ count: number }>;
  restoreBackup: (rawJson: string) => ActionResult;
  // Notifications & Audit
  markNotificationRead: (id: string) => void;
  markAllNotificationsRead: () => void;
  recordAuditExport: (reportName: string, format: string, filters: string) => void;
  // Public booking & Phase 5 modules
  submitPublicBooking: (
    input: PublicBookingInput
  ) => ActionResult<{ reservation: Reservation; ticket: Ticket; payment?: Payment }>;
  addConsumptionToVisit: (visitId: string, item: LineItem) => ActionResult;
  createSpaceBooking: (input: CreateSpaceBookingInput) => ActionResult<SpaceBooking>;
  updateSpaceBookingStatus: (
    bookingId: string,
    status: SpaceBooking['status']
  ) => ActionResult;
  createLodgeUnit: (input: CreateLodgeUnitInput) => ActionResult<import('../types/ecopark').LodgeUnit>;
  createLodgeBooking: (input: CreateLodgeBookingInput) => ActionResult<LodgeBooking>;
  updateLodgeBookingStatus: (
    bookingId: string,
    status: LodgeBooking['status']
  ) => ActionResult;
  replaceStateFromCloud: (snapshot: ParkStateSnapshot) => ActionResult;
  syncWithCloudNow: (mode?: 'merge' | 'pull') => Promise<ActionResult>;
  // Sync
  syncOutbox: () => { synced: number; conflicts: number };
  retrySyncOp: (clientOpId: string) => ActionResult;
  forceSyncOp: (clientOpId: string, reason: string) => ActionResult;
  abandonSyncOp: (clientOpId: string, reason: string) => ActionResult;
  resetLocalData: () => Promise<ActionResult>;
}

const ParkStoreContext = createContext<ParkStoreContextValue | null>(null);

function normalizeSnapshot(parsed: ParkStateSnapshot): ParkStateSnapshot {
  const seed = createInitialSeedState();
  const legacyLogo = '/assets/aistudio/photo_2026-11-27_11-35-28_613694f5.jpg';
  const mergedSettings = {
    ...seed.settings,
    ...(parsed.settings ?? {}),
  };
  if (!mergedSettings.logoUrl || mergedSettings.logoUrl === legacyLogo) {
    mergedSettings.logoUrl = seed.settings.logoUrl;
  }
  return sanitizeSnapshotForClient({
    ...seed,
    ...parsed,
    version: 5,
    syncRevision: parsed.syncRevision ?? 0,
    updatedAt: parsed.updatedAt ?? new Date().toISOString(),
    settings: mergedSettings,
    counters: { ...seed.counters, ...(parsed.counters ?? {}) },
    spaceBookings: Array.isArray(parsed.spaceBookings) ? parsed.spaceBookings : [],
    lodges: Array.isArray(parsed.lodges) ? parsed.lodges : [],
    lodgeBookings: Array.isArray(parsed.lodgeBookings) ? parsed.lodgeBookings : [],
  });
}

function loadPersistedState(): ParkStateSnapshot {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as ParkStateSnapshot;
      if (parsed && (parsed.version ?? 0) >= 5 && parsed.settings && Array.isArray(parsed.users)) {
        return normalizeSnapshot(parsed);
      }
    }
  } catch {
    // Fallback to clean production state
  }
  return createInitialSeedState();
}

function loadOutbox(): SyncOperation[] {
  try {
    const raw = localStorage.getItem(OUTBOX_KEY);
    if (raw) return JSON.parse(raw) as SyncOperation[];
  } catch {
    // ignore
  }
  return [];
}

function loadScans(): ScanRecord[] {
  try {
    const raw = localStorage.getItem(SCANS_KEY);
    if (raw) return JSON.parse(raw) as ScanRecord[];
  } catch {
    // ignore
  }
  return [];
}

interface StoredSessionAuth {
  userId: string;
  token: string;
}

function loadSessionAuth(): StoredSessionAuth | null {
  try {
    if (typeof window === 'undefined' || !window.sessionStorage) return null;
    const raw = window.sessionStorage.getItem(SESSION_AUTH_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredSessionAuth>;
    if (typeof parsed.userId === 'string' && parsed.userId && typeof parsed.token === 'string' && parsed.token) {
      return { userId: parsed.userId, token: parsed.token };
    }
  } catch {
    // ignore
  }
  return null;
}

function saveSessionAuth(userId: string, token: string): void {
  try {
    if (typeof window !== 'undefined' && window.sessionStorage) {
      window.sessionStorage.setItem(SESSION_AUTH_KEY, JSON.stringify({ userId, token }));
    }
  } catch {
    // ignore
  }
}

function clearSessionAuth(): void {
  try {
    if (typeof window !== 'undefined' && window.sessionStorage) {
      window.sessionStorage.removeItem(SESSION_AUTH_KEY);
    }
  } catch {
    // ignore
  }
}

export function ParkStoreProvider({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<ParkStateSnapshot>(loadPersistedState);
  const [outbox, setOutbox] = useState<SyncOperation[]>(loadOutbox);
  const [scanHistory, setScanHistory] = useState<ScanRecord[]>(loadScans);
  const [lastSyncAt, setLastSyncAt] = useState<string | null>(() => new Date().toISOString());
  const [browserOffline, setBrowserOffline] = useState<boolean>(
    typeof navigator !== 'undefined' ? !navigator.onLine : false
  );
  const [simulatedOffline, setSimulatedOffline] = useState<boolean>(false);

  // Restore session across page reloads from sessionStorage (verified with /api/auth/me + HttpOnly cookie)
  const [initialSession] = useState<StoredSessionAuth | null>(() => loadSessionAuth());
  const [currentUserId, setCurrentUserId] = useState<string | null>(() => initialSession?.userId ?? null);
  const [authToken, setAuthToken] = useState<string | null>(() => initialSession?.token ?? null);
  const authTokenRef = useRef<string | null>(initialSession?.token ?? null);
  const [isRestoringSession, setIsRestoringSession] = useState<boolean>(() => !initialSession);
  const [needsAdminBootstrap, setNeedsAdminBootstrap] = useState<boolean>(false);
  const [authStatusChecked, setAuthStatusChecked] = useState<boolean>(false);
  const [cloudSyncStatus, setCloudSyncStatus] = useState<'idle' | 'syncing' | 'synced' | 'offline' | 'error'>('idle');
  const [cloudRevision, setCloudRevision] = useState<number>(() => state.syncRevision ?? 0);
  const [lastCloudSyncAt, setLastCloudSyncAt] = useState<string | null>(null);

  const stateRef = useRef<ParkStateSnapshot>(state);
  const suppressCloudPushRef = useRef<boolean>(true);
  const cloudSyncInFlightRef = useRef<boolean>(false);
  const tabIdRef = useRef<string>(generateUuid());
  const skipBroadcastRef = useRef<boolean>(false);
  const lastSyncedJsonRef = useRef<string>('');

  useEffect(() => {
    stateRef.current = state;
  }, [state]);

  useEffect(() => {
    authTokenRef.current = authToken;
  }, [authToken]);

  const isOffline = browserOffline || simulatedOffline;

  const currentUser = useMemo(
    () => state.users.find((u) => u.id === currentUserId && u.isActive) ?? null,
    [state.users, currentUserId]
  );

  // Check whether first-run Super Admin password setup is required on server
  useEffect(() => {
    let active = true;
    fetch('/api/auth/status', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { needsAdminBootstrap?: boolean } | null) => {
        if (active && data) {
          setNeedsAdminBootstrap(Boolean(data.needsAdminBootstrap));
        }
      })
      .catch(() => {
        // Offline at boot: standard login state
      })
      .finally(() => {
        if (active) setAuthStatusChecked(true);
      });
    return () => {
      active = false;
    };
  }, []);

  // Validate or restore active session on boot/reload via /api/auth/me (Bearer or HttpOnly cookie)
  useEffect(() => {
    let active = true;
    const existingToken = authTokenRef.current;
    const headers: Record<string, string> = {};
    if (existingToken) {
      headers.Authorization = `Bearer ${existingToken}`;
    }

    fetch('/api/auth/me', {
      cache: 'no-store',
      credentials: 'same-origin',
      headers,
    })
      .then(async (resp) => {
        if (!active) return;
        if (resp.status === 401) {
          clearSessionAuth();
          authTokenRef.current = null;
          setAuthToken(null);
          setCurrentUserId(null);
          return;
        }
        if (!resp.ok) return;
        const data = (await resp.json().catch(() => null)) as {
          ok?: boolean;
          token?: string;
          user?: StaffUser;
        } | null;
        if (!active || !data?.ok || !data.user || !data.user.isActive) return;

        const restoredUser = { ...data.user, passwordHash: '' };
        const effectiveToken = data.token || existingToken || '';
        if (effectiveToken) {
          authTokenRef.current = effectiveToken;
          setAuthToken(effectiveToken);
          saveSessionAuth(restoredUser.id, effectiveToken);
        }
        setState((prev) => {
          const exists = prev.users.some((u) => u.id === restoredUser.id);
          const users = exists
            ? prev.users.map((u) => (u.id === restoredUser.id ? { ...u, ...restoredUser, passwordHash: '' } : u))
            : [...prev.users, restoredUser];
          return { ...prev, users };
        });
        setCurrentUserId(restoredUser.id);
      })
      .catch(() => {
        // Offline or network error: keep sessionStorage session intact for offline PWA usage
      })
      .finally(() => {
        if (active) setIsRestoringSession(false);
      });

    return () => {
      active = false;
    };
  }, []);

  const authFetch = useCallback(async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const headers = new Headers(init?.headers ?? {});
    if (authTokenRef.current && !headers.has('Authorization')) {
      headers.set('Authorization', `Bearer ${authTokenRef.current}`);
    }
    return fetch(input, {
      ...init,
      credentials: init?.credentials ?? 'same-origin',
      headers,
    });
  }, []);

  // Hydrate from IndexedDB on initial mount only if version >= 5
  useEffect(() => {
    let active = true;
    (async () => {
      const hasLocal = Boolean(localStorage.getItem(STORAGE_KEY));
      if (!hasLocal) {
        const fromIdb = await idbLoadState();
        if (
          active &&
          fromIdb &&
          (fromIdb.version ?? 0) >= 5 &&
          fromIdb.settings &&
          Array.isArray(fromIdb.users)
        ) {
          suppressCloudPushRef.current = true;
          setState(normalizeSnapshot(fromIdb));
        }
      }
      const idbOutbox = await idbLoadOutbox();
      if (active && idbOutbox && idbOutbox.length > 0 && outbox.length === 0) {
        setOutbox(idbOutbox);
      }
    })();
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Persist sanitized state to localStorage + IndexedDB & broadcast to other tabs
  useEffect(() => {
    const clean = sanitizeSnapshotForClient(state);
    const shouldSkipBroadcast = skipBroadcastRef.current;
    skipBroadcastRef.current = false;

    try {
      const serialized = JSON.stringify(clean);
      if (serialized === lastSyncedJsonRef.current) {
        return;
      }
      lastSyncedJsonRef.current = serialized;
      localStorage.setItem(STORAGE_KEY, serialized);
      if (!shouldSkipBroadcast && typeof BroadcastChannel !== 'undefined') {
        const ch = new BroadcastChannel(CHANNEL_NAME);
        ch.postMessage({ type: 'STATE_SYNC', senderId: tabIdRef.current, state: clean });
        ch.close();
      }
    } catch {
      // ignore storage quota errors
    }
    void idbSaveState(clean);
  }, [state]);

  useEffect(() => {
    try {
      localStorage.setItem(OUTBOX_KEY, JSON.stringify(outbox));
    } catch {
      // ignore
    }
    void idbSaveOutbox(outbox);
  }, [outbox]);

  useEffect(() => {
    try {
      localStorage.setItem(SCANS_KEY, JSON.stringify(scanHistory));
    } catch {
      // ignore
    }
    void idbSaveScans(scanHistory);
  }, [scanHistory]);

  // Listen for cross-tab realtime updates & network status
  useEffect(() => {
    const handleOnline = () => setBrowserOffline(false);
    const handleOffline = () => setBrowserOffline(true);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    let ch: BroadcastChannel | null = null;
    if (typeof BroadcastChannel !== 'undefined') {
      ch = new BroadcastChannel(CHANNEL_NAME);
      ch.onmessage = (evt) => {
        if (evt.data?.type === 'STATE_SYNC' && evt.data.state) {
          if (evt.data.senderId === tabIdRef.current) return;
          const incoming = normalizeSnapshot(evt.data.state as ParkStateSnapshot);
          try {
            const serialized = JSON.stringify(incoming);
            if (serialized === lastSyncedJsonRef.current) return;
          } catch {
            // proceed with normalized snapshot if stringify fails
          }
          skipBroadcastRef.current = true;
          suppressCloudPushRef.current = true;
          setState(incoming);
        }
      };
    }

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      if (ch) ch.close();
    };
  }, []);

  // Helper: present count for a visit (R2: SUM(deltaPresent))
  const getVisitPresentCount = useCallback(
    (visitId: string): number => {
      return state.movements
        .filter((m) => m.visitId === visitId)
        .reduce((acc, m) => acc + m.deltaPresent, 0);
    },
    [state.movements]
  );

  // Global present visitors (in persons, never dossiers)
  const currentPresentCount = useMemo(() => {
    const total = state.movements.reduce((acc, m) => acc + m.deltaPresent, 0);
    return Math.max(0, total);
  }, [state.movements]);

  // Financials helper (R5: expected vs net paid vs deposits vs refunded vs balanceDue)
  const computeFinancials = useCallback(
    (expected: number, matchingPayments: Payment[]): EntityFinancials => {
      let collected = 0;
      let deposits = 0;
      let refunded = 0;

      for (const p of matchingPayments) {
        if (p.status !== 'valide') continue;
        if (p.kind === 'encaissement') {
          collected += p.amount;
          if (p.purpose === 'acompte') deposits += p.amount;
        } else if (p.kind === 'remboursement' || p.kind === 'annulation') {
          refunded += p.amount;
        }
      }

      const paidNet = Math.max(0, collected - refunded);
      const balanceDue = Math.max(0, expected - paidNet);
      return { expected, paidNet, deposits, refunded, balanceDue };
    },
    []
  );

  const getVisitFinancials = useCallback(
    (visitId: string): EntityFinancials => {
      const visit = state.visits.find((v) => v.id === visitId);
      if (!visit) return { expected: 0, paidNet: 0, deposits: 0, refunded: 0, balanceDue: 0 };
      const linked = state.payments.filter(
        (p) => p.visitId === visitId || (visit.reservationId && p.reservationId === visit.reservationId)
      );
      return computeFinancials(visit.expectedAmount, linked);
    },
    [state.visits, state.payments, computeFinancials]
  );

  const getReservationFinancials = useCallback(
    (reservationId: string): EntityFinancials => {
      const res = state.reservations.find((r) => r.id === reservationId);
      if (!res) return { expected: 0, paidNet: 0, deposits: 0, refunded: 0, balanceDue: 0 };
      const linked = state.payments.filter(
        (p) => p.reservationId === reservationId || (res.linkedVisitId && p.visitId === res.linkedVisitId)
      );
      return computeFinancials(res.expectedAmount, linked);
    },
    [state.reservations, state.payments, computeFinancials]
  );

  const getCashSessionSummary = useCallback(
    (sessionId: string) => {
      const session = state.cashSessions.find((s) => s.id === sessionId);
      const ops = state.payments.filter((p) => p.cashSessionId === sessionId && p.status === 'valide');
      let cashIn = 0;
      let cashRefunds = 0;
      let mobileMoneyIn = 0;
      let cardIn = 0;
      let transferIn = 0;
      let otherIn = 0;

      for (const p of ops) {
        const sign = p.kind === 'encaissement' ? 1 : -1;
        if (p.method === 'especes') {
          if (sign > 0) cashIn += p.amount;
          else cashRefunds += p.amount;
        } else if (p.method === 'mobile_money') {
          mobileMoneyIn += sign * p.amount;
        } else if (p.method === 'carte') {
          cardIn += sign * p.amount;
        } else if (p.method === 'virement') {
          transferIn += sign * p.amount;
        } else {
          otherIn += sign * p.amount;
        }
      }

      const expectedCash = (session?.openingFloat ?? 0) + cashIn - cashRefunds;
      const totalNet = cashIn - cashRefunds + mobileMoneyIn + cardIn + transferIn + otherIn;

      return {
        cashIn,
        cashRefunds,
        mobileMoneyIn,
        cardIn,
        transferIn,
        otherIn,
        totalNet,
        expectedCash,
        operationsCount: ops.length,
      };
    },
    [state.cashSessions, state.payments]
  );

  const activeUserCashSession = useMemo(() => {
    if (!currentUser) return null;
    return (
      state.cashSessions.find((s) => s.agentId === currentUser.id && s.status === 'ouverte') ?? null
    );
  }, [state.cashSessions, currentUser]);

  const userNotifications = useMemo(() => {
    if (!currentUser) return [];
    return state.notifications.filter((n) =>
      n.targetRoles.some((role) => currentUser.roles.includes(role))
    );
  }, [state.notifications, currentUser]);

  const unreadNotificationsCount = useMemo(
    () => userNotifications.filter((n) => !n.isRead).length,
    [userNotifications]
  );

  const appendAudit = (
    draft: ParkStateSnapshot,
    user: StaffUser | null,
    action: string,
    entityType: string,
    entityId: string,
    result: 'succes' | 'refuse' | 'erreur',
    details: string,
    reason = ''
  ): AuditLog => {
    const entry: AuditLog = {
      id: generateUuid(),
      at: new Date().toISOString(),
      userId: user?.id ?? 'system',
      userName: user?.fullName ?? 'Système',
      action,
      entityType,
      entityId,
      reason,
      result,
      details,
    };
    draft.auditLogs = [entry, ...draft.auditLogs];
    return entry;
  };

  const pushNotification = (
    draft: ParkStateSnapshot,
    targetRoles: AppRole[],
    type: ParkNotification['type'],
    title: string,
    body: string,
    entityType: string,
    entityId: string
  ) => {
    const notif: ParkNotification = {
      id: generateUuid(),
      targetRoles,
      type,
      title,
      body,
      entityType,
      entityId,
      isRead: false,
      createdAt: new Date().toISOString(),
    };
    draft.notifications = [notif, ...draft.notifications];
  };

  const nextCounterRef = (draft: ParkStateSnapshot, prefix: string): string => {
    const next = (draft.counters[prefix] ?? 0) + 1;
    draft.counters = { ...draft.counters, [prefix]: next };
    return formatRef(prefix, next);
  };

  // --- AUTH (Server-side scrypt verification + in-memory Bearer token) ---
  const bootstrapAdmin = useCallback(
    async (password: string, fullName?: string): Promise<ActionResult<StaffUser>> => {
      if (isOffline) {
        return { ok: false, message: 'Une connexion réseau est requise pour activer le Super Administrateur.' };
      }
      if (password.length < 10) {
        return { ok: false, message: 'Le mot de passe doit contenir au moins 10 caractères.' };
      }
      try {
        const resp = await fetch('/api/auth/bootstrap', {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ password, fullName }),
        });
        const json = (await resp.json()) as {
          ok?: boolean;
          message?: string;
          token?: string;
          user?: StaffUser;
          snapshot?: ParkStateSnapshot | null;
        };
        if (!resp.ok || !json.ok || !json.token || !json.user) {
          return { ok: false, message: json.message || 'Activation impossible.' };
        }

        const adminUser = json.user;
        authTokenRef.current = json.token;
        setAuthToken(json.token);
        saveSessionAuth(adminUser.id, json.token);
        setNeedsAdminBootstrap(false);

        const now = new Date().toISOString();
        setState((prev) => {
          const base = json.snapshot
            ? normalizeSnapshot(mergeParkSnapshots(normalizeSnapshot(json.snapshot), prev))
            : prev;
          const exists = base.users.some((u) => u.id === adminUser.id);
          const users = exists
            ? base.users.map((u) => (u.id === adminUser.id ? { ...u, ...adminUser, passwordHash: '' } : u))
            : [...base.users, { ...adminUser, passwordHash: '' }];
          const next: ParkStateSnapshot = {
            ...base,
            updatedAt: now,
            users,
            auditLogs: [...base.auditLogs],
          };
          appendAudit(
            next,
            adminUser,
            'ADMIN_BOOTSTRAP',
            'auth',
            adminUser.id,
            'succes',
            'Activation initiale du Super Administrateur avec hachage serveur (scrypt)'
          );
          return next;
        });

        setCurrentUserId(adminUser.id);
        return { ok: true, message: json.message || 'Super Administrateur activé.', data: adminUser };
      } catch {
        return { ok: false, message: 'Serveur d’authentification inaccessible.' };
      }
    },
    [isOffline]
  );

  const login = useCallback(
    async (identifier: string, password: string): Promise<ActionResult<StaffUser>> => {
      const normalized = identifier.trim().toLowerCase();
      if (!normalized || !password) {
        return { ok: false, message: 'Identifiant et mot de passe obligatoires.' };
      }
      if (isOffline) {
        return {
          ok: false,
          code: 'OFFLINE_AUTH',
          message:
            'Connexion initiale requise en ligne pour vérifier le mot de passe sur le serveur sécurisé.',
        };
      }
      let resp: Response;
      let rawText = '';
      try {
        const doLoginFetch = async () => {
          const controller = new AbortController();
          const timer = window.setTimeout(() => controller.abort(), 10000);
          try {
            return await fetch('/api/auth/login', {
              method: 'POST',
              cache: 'no-store',
              credentials: 'same-origin',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ identifier: normalized, password }),
              signal: controller.signal,
            });
          } finally {
            window.clearTimeout(timer);
          }
        };

        try {
          resp = await doLoginFetch();
        } catch {
          await new Promise((r) => setTimeout(r, 350));
          resp = await doLoginFetch();
        }
        rawText = await resp.text();
      } catch (err) {
        const isAbort = err instanceof Error && err.name === 'AbortError';
        return {
          ok: false,
          code: 'SERVER_UNREACHABLE',
          message: isAbort
            ? 'Le serveur d’authentification met trop de temps à répondre. Réessayez.'
            : 'Serveur d’authentification temporairement indisponible. Rechargez la page puis réessayez.',
        };
      }

      let json: {
        ok?: boolean;
        message?: string;
        token?: string;
        user?: StaffUser;
        snapshot?: ParkStateSnapshot | null;
      };
      try {
        json = rawText ? (JSON.parse(rawText) as typeof json) : {};
      } catch {
        return {
          ok: false,
          code: 'SERVER_INVALID_RESPONSE',
          message: `Réponse invalide du serveur d’authentification (HTTP ${resp.status}).`,
        };
      }

      if (!resp.ok || !json.ok || !json.token || !json.user) {
        setState((prev) => {
          const next = { ...prev, auditLogs: [...prev.auditLogs] };
          const foundLocal = prev.users.find(
            (u) => u.email.toLowerCase() === normalized || u.username.toLowerCase() === normalized
          );
          appendAudit(
            next,
            foundLocal ?? null,
            'LOGIN_FAILED',
            'auth',
            normalized,
            'refuse',
            json.message || 'Identifiant ou mot de passe incorrect'
          );
          return next;
        });
        return {
          ok: false,
          code: 'INVALID_CREDENTIALS',
          message: json.message || 'Identifiant ou mot de passe incorrect.',
        };
      }

      const authedUser = json.user;
      authTokenRef.current = json.token;
      setAuthToken(json.token);
      saveSessionAuth(authedUser.id, json.token);
      setNeedsAdminBootstrap(false);

      const now = new Date().toISOString();
      setState((prev) => {
        const mergedBase = json.snapshot
          ? normalizeSnapshot(mergeParkSnapshots(normalizeSnapshot(json.snapshot), prev))
          : prev;
        const exists = mergedBase.users.some((u) => u.id === authedUser.id);
        const users = exists
          ? mergedBase.users.map((u) =>
              u.id === authedUser.id ? { ...u, ...authedUser, passwordHash: '', lastSignInAt: now } : u
            )
          : [...mergedBase.users, { ...authedUser, passwordHash: '', lastSignInAt: now }];
        const next: ParkStateSnapshot = {
          ...mergedBase,
          updatedAt: now,
          users,
          auditLogs: [...mergedBase.auditLogs],
        };
        appendAudit(next, authedUser, 'LOGIN', 'auth', authedUser.id, 'succes', `Connexion sécurisée de ${authedUser.fullName}`);
        return next;
      });

      if (json.snapshot?.syncRevision) {
        setCloudRevision(json.snapshot.syncRevision);
      }
      setLastCloudSyncAt(now);
      setCloudSyncStatus('synced');
      setCurrentUserId(authedUser.id);
      return { ok: true, message: `Bienvenue, ${authedUser.fullName}.`, data: authedUser };
    },
    [isOffline]
  );

  const logout = useCallback(() => {
    const activeToken = authTokenRef.current;
    void fetch('/api/auth/logout', {
      method: 'POST',
      credentials: 'same-origin',
      headers: activeToken ? { Authorization: `Bearer ${activeToken}` } : {},
    }).catch(() => undefined);
    clearSessionAuth();
    if (currentUser) {
      setState((prev) => {
        const next = { ...prev, auditLogs: [...prev.auditLogs] };
        appendAudit(
          next,
          currentUser,
          'LOGOUT',
          'auth',
          currentUser.id,
          'succes',
          `Déconnexion de ${currentUser.fullName}`
        );
        return next;
      });
    }
    authTokenRef.current = null;
    setAuthToken(null);
    setCurrentUserId(null);
    setCloudSyncStatus('idle');
  }, [currentUser]);

  const requestPasswordReset = useCallback(
    (email: string): ActionResult => {
      const cleaned = email.trim().toLowerCase();
      if (!cleaned || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleaned)) {
        return { ok: false, message: 'Veuillez saisir une adresse e-mail professionnelle valide.' };
      }
      const matched = state.users.find(
        (u) => u.email.toLowerCase() === cleaned || u.username.toLowerCase() === cleaned
      );
      setState((prev) => {
        const next: ParkStateSnapshot = {
          ...prev,
          notifications: [...prev.notifications],
          auditLogs: [...prev.auditLogs],
        };
        pushNotification(
          next,
          ['admin'],
          'systeme',
          `Demande de réinitialisation de mot de passe`,
          matched
            ? `L’utilisateur ${matched.fullName} (${matched.email}) a demandé une réinitialisation de son mot de passe depuis l’écran de connexion.`
            : `Demande de réinitialisation soumise pour l’adresse « ${cleaned} » (compte non trouvé ou inactif).`,
          'user',
          matched?.id ?? cleaned
        );
        appendAudit(
          next,
          matched ?? null,
          'PASSWORD_RESET_REQUEST',
          'auth',
          matched?.id ?? cleaned,
          'succes',
          `Demande de réinitialisation soumise pour ${cleaned}`
        );
        return next;
      });
      return {
        ok: true,
        message:
          'Demande transmise à l’administrateur EcoPark Cameroun. Vous serez recontacté avec un mot de passe temporaire.',
      };
    },
    [state.users]
  );

  const updateOwnProfile = useCallback(
    async (fullName: string, phone: string, newPassword?: string): Promise<ActionResult> => {
      if (!currentUser) return { ok: false, message: 'Session expirée.' };
      if (!fullName.trim()) return { ok: false, message: 'Le nom complet est obligatoire.' };
      if (newPassword) {
        if (isOffline) {
          return { ok: false, message: 'Le changement de mot de passe nécessite une connexion réseau.' };
        }
        if (newPassword.length < 10) {
          return {
            ok: false,
            message: 'Le mot de passe doit contenir au moins 10 caractères (règle de sécurité).',
          };
        }
        try {
          const resp = await authFetch('/api/auth/set-password', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              userId: currentUser.id,
              username: currentUser.username,
              email: currentUser.email,
              newPassword,
            }),
          });
          const json = (await resp.json()) as { ok?: boolean; message?: string };
          if (!resp.ok || !json.ok) {
            return { ok: false, message: json.message || 'Échec du hachage serveur du mot de passe.' };
          }
        } catch {
          return { ok: false, message: 'Impossible de joindre le serveur pour mettre à jour le mot de passe.' };
        }
      }

      setState((prev) => {
        const next: ParkStateSnapshot = {
          ...prev,
          updatedAt: new Date().toISOString(),
          users: prev.users.map((u) =>
            u.id === currentUser.id
              ? {
                  ...u,
                  fullName: fullName.trim(),
                  phone: phone.trim(),
                  passwordHash: '',
                }
              : u
          ),
          auditLogs: [...prev.auditLogs],
        };
        appendAudit(
          next,
          currentUser,
          'UPDATE_PROFILE',
          'user',
          currentUser.id,
          'succes',
          newPassword ? 'Profil et mot de passe (scrypt serveur) mis à jour' : 'Profil mis à jour'
        );
        return next;
      });
      return { ok: true, message: newPassword ? 'Profil et mot de passe sécurisé enregistrés.' : 'Profil enregistré.' };
    },
    [currentUser, isOffline, authFetch]
  );

  // --- VISITORS & MOVEMENTS (R2, R3) ---
  const registerEntry = useCallback(
    (input: RegisterEntryInput): ActionResult<{ visit: Visit; ticket?: Ticket }> => {
      if (!currentUser || !PERMISSIONS.canRegisterEntry(currentUser)) {
        return { ok: false, code: 'FORBIDDEN', message: 'Vous n’avez pas le droit d’enregistrer une entrée.' };
      }
      if (!input.customerName.trim()) {
        return { ok: false, code: 'VALIDATION', message: 'Le nom du responsable est obligatoire.' };
      }
      if (input.persons <= 0 || !Number.isInteger(input.persons)) {
        return { ok: false, code: 'VALIDATION', message: 'Le nombre de personnes doit être un entier positif.' };
      }

      // Capacity check (R3)
      const projected = currentPresentCount + input.persons;
      const exceedsCapacity = projected > state.settings.maxCapacity;
      if (exceedsCapacity) {
        if (!PERMISSIONS.canOverrideCapacity(currentUser) || !input.capacityOverrideReason?.trim()) {
          return {
            ok: false,
            code: 'CAPACITY_EXCEEDED',
            message: `Capacité maximale dépassée (${projected}/${state.settings.maxCapacity} pers.). Une dérogation motivée d’un responsable ou administrateur est requise.`,
          };
        }
      }

      const clientOpId = generateUuid();
      const now = new Date().toISOString();
      const subtotalAmount = input.items.reduce((sum, item) => sum + item.lineTotal, 0);
      const disc = resolveDiscount(
        subtotalAmount,
        input.discountType,
        input.discountPercent,
        input.discountAmount,
        input.discountReason
      );
      if (!disc.ok) {
        return { ok: false, code: 'DISCOUNT_REASON_REQUIRED', message: disc.message! };
      }
      const expectedAmount = disc.expectedAmount;
      const visitId = generateUuid();
      let createdVisit!: Visit;
      let createdTicket: Ticket | undefined;

      setState((prev) => {
        const next: ParkStateSnapshot = {
          ...prev,
          counters: { ...prev.counters },
          customers: [...prev.customers],
          visits: [...prev.visits],
          movements: [...prev.movements],
          tickets: [...prev.tickets],
          auditLogs: [...prev.auditLogs],
          notifications: [...prev.notifications],
        };

        // Match or create customer
        let customer = next.customers.find(
          (c) =>
            input.customerPhone.trim() &&
            c.phone.replace(/\s/g, '') === input.customerPhone.replace(/\s/g, '')
        );
        if (!customer) {
          customer = {
            id: generateUuid(),
            ref: nextCounterRef(next, 'CLI'),
            fullName: input.customerName.trim(),
            phone: input.customerPhone.trim(),
            email: input.customerEmail?.trim() ?? '',
            organization: input.customerOrganization?.trim() ?? '',
            anonymizedAt: null,
            createdAt: now,
            createdBy: currentUser.id,
          };
          next.customers.unshift(customer);
        }

        const visitRef = isOffline ? formatTempRef() : nextCounterRef(next, 'VIS');

        createdVisit = {
          id: visitId,
          ref: visitRef,
          customerId: customer.id,
          customerName: input.customerName.trim(),
          customerPhone: input.customerPhone.trim(),
          reservationId: input.reservationId ?? null,
          visitType: input.visitType,
          personsDeclared: input.persons,
          status: 'en_cours',
          items: input.items,
          subtotalAmount,
          discountType: disc.discountType,
          discountPercent: disc.discountPercent,
          discountAmount: disc.discountAmount,
          discountReason: disc.discountReason,
          expectedAmount,
          enteredAt: now,
          exitedAt: null,
          handledBy: currentUser.id,
          handledByName: currentUser.fullName,
          notes: input.notes?.trim() ?? '',
          clientOpId,
          isTemporary: isOffline,
        };
        next.visits.unshift(createdVisit);

        const movement: VisitMovement = {
          id: generateUuid(),
          visitId,
          type: 'entree',
          persons: input.persons,
          deltaPresent: input.persons,
          occurredAt: now,
          agentId: currentUser.id,
          agentName: currentUser.fullName,
          reason: input.capacityOverrideReason?.trim() || undefined,
          clientOpId,
        };
        next.movements.unshift(movement);

        if (input.issueTicketImmediately) {
          const primaryService = input.items[0];
          createdTicket = {
            id: generateUuid(),
            ref: isOffline ? formatTempRef() : nextCounterRef(next, 'TKT'),
            qrToken: generateOpaqueQrToken(),
            visitId,
            reservationId: input.reservationId ?? null,
            serviceId: primaryService?.serviceId ?? null,
            serviceName: primaryService?.serviceName ?? 'Entrée parc',
            holderLabel: createdVisit.customerName,
            validDate: getTodayYmd(next.settings.timezone),
            persons: input.persons,
            personsUsed: input.persons,
            maxEntries: 1,
            entriesUsed: 1,
            status: 'utilise',
            issuedBy: currentUser.id,
            issuedByName: currentUser.fullName,
            issuedAt: now,
            printCount: 0,
          };
          next.tickets.unshift(createdTicket);
        }

        if (projected >= Math.round(next.settings.maxCapacity * 0.9)) {
          pushNotification(
            next,
            ['admin', 'responsable'],
            'capacite_atteinte',
            exceedsCapacity ? 'Capacité maximale dépassée (dérogation)' : 'Capacité proche du maximum',
            `${projected} / ${next.settings.maxCapacity} personnes présentes suite à l’entrée ${visitRef}.`,
            'visit',
            visitRef
          );
        }

        const discountDetail =
          disc.discountType !== 'aucune'
            ? ` | Remise/Gratuité (${disc.discountType}, -${formatCurrency(disc.discountAmount, next.settings.currency)})`
            : '';

        appendAudit(
          next,
          currentUser,
          exceedsCapacity ? 'REGISTER_ENTRY_OVERRIDE' : 'REGISTER_ENTRY',
          'visit',
          visitRef,
          'succes',
          `Entrée ${input.visitType} (${input.persons} pers.) — ${createdVisit.customerName}${discountDetail}`,
          [input.capacityOverrideReason ?? '', disc.discountReason].filter(Boolean).join(' ; ')
        );

        return next;
      });

      if (isOffline) {
        setOutbox((prev) => [
          {
            clientOpId,
            tempRef: createdVisit.ref,
            opType: 'REGISTER_ENTRY',
            summary: `Entrée ${createdVisit.customerName} (${input.persons} pers.)`,
            payload: { visitId, persons: input.persons, customerName: createdVisit.customerName },
            createdAt: now,
            createdBy: currentUser.id,
            createdByName: currentUser.fullName,
            status: 'pending',
            attempts: 0,
          },
          ...prev,
        ]);
      }

      return {
        ok: true,
        message: isOffline
          ? `Entrée enregistrée hors ligne (${createdVisit.ref}) — en attente de synchronisation.`
          : `Entrée ${createdVisit.ref} enregistrée (${input.persons} pers.).`,
        data: { visit: createdVisit, ticket: createdTicket },
      };
    },
    [currentUser, currentPresentCount, state.settings.maxCapacity, isOffline]
  );

  const registerExit = useCallback(
    (visitId: string, persons: number): ActionResult => {
      if (!currentUser || !PERMISSIONS.canRegisterExit(currentUser)) {
        return { ok: false, code: 'FORBIDDEN', message: 'Droits insuffisants pour enregistrer une sortie.' };
      }
      const visit = state.visits.find((v) => v.id === visitId);
      if (!visit) {
        return { ok: false, code: 'NOT_FOUND', message: 'Visite introuvable.' };
      }
      const presentForVisit = getVisitPresentCount(visitId);
      if (persons <= 0 || !Number.isInteger(persons)) {
        return { ok: false, code: 'VALIDATION', message: 'Nombre de personnes invalide.' };
      }
      if (persons > presentForVisit) {
        setState((prev) => {
          const next = { ...prev };
          appendAudit(
            next,
            currentUser,
            'REGISTER_EXIT',
            'visit',
            visit.ref,
            'refuse',
            `Tentative de sortie de ${persons} pers. alors que seulement ${presentForVisit} présente(s)`
          );
          return next;
        });
        return {
          ok: false,
          code: 'EXIT_EXCEEDS_PRESENT',
          message:
            presentForVisit === 0
              ? 'Sortie déjà validée pour cette visite (double sortie bloquée).'
              : `Impossible de sortir ${persons} pers. : seulement ${presentForVisit} personne(s) présente(s).`,
        };
      }

      const clientOpId = generateUuid();
      const now = new Date().toISOString();
      const remainingAfter = presentForVisit - persons;

      setState((prev) => {
        const next: ParkStateSnapshot = {
          ...prev,
          visits: prev.visits.map((v) =>
            v.id === visitId
              ? {
                  ...v,
                  status: remainingAfter === 0 ? 'terminee' : 'en_cours',
                  exitedAt: remainingAfter === 0 ? now : v.exitedAt,
                }
              : v
          ),
          movements: [
            {
              id: generateUuid(),
              visitId,
              type: 'sortie',
              persons,
              deltaPresent: -persons,
              occurredAt: now,
              agentId: currentUser.id,
              agentName: currentUser.fullName,
              clientOpId,
            },
            ...prev.movements,
          ],
          auditLogs: [...prev.auditLogs],
        };
        appendAudit(
          next,
          currentUser,
          'REGISTER_EXIT',
          'visit',
          visit.ref,
          'succes',
          `Sortie de ${persons} pers. (restants : ${remainingAfter})`
        );
        return next;
      });

      if (isOffline) {
        setOutbox((prev) => [
          {
            clientOpId,
            tempRef: visit.ref,
            opType: 'REGISTER_EXIT',
            summary: `Sortie ${visit.customerName} (${persons} pers.)`,
            payload: { visitId, persons },
            createdAt: now,
            createdBy: currentUser.id,
            createdByName: currentUser.fullName,
            status: 'pending',
            attempts: 0,
          },
          ...prev,
        ]);
      }

      return {
        ok: true,
        message:
          remainingAfter === 0
            ? `Sortie complète enregistrée pour ${visit.ref}.`
            : `Sortie partielle (${persons} pers.) enregistrée. ${remainingAfter} pers. encore présente(s).`,
      };
    },
    [currentUser, state.visits, getVisitPresentCount, isOffline]
  );

  const correctMovement = useCallback(
    (visitId: string, delta: number, reason: string): ActionResult => {
      if (isOffline) {
        return {
          ok: false,
          code: 'OFFLINE_FORBIDDEN',
          message: 'Les corrections de mouvements sont interdites en mode hors ligne.',
        };
      }
      if (!currentUser || !PERMISSIONS.canCorrectMovement(currentUser)) {
        return {
          ok: false,
          code: 'FORBIDDEN',
          message: 'Seul un responsable ou administrateur peut effectuer une correction.',
        };
      }
      if (!delta || !Number.isInteger(delta)) {
        return { ok: false, code: 'VALIDATION', message: 'La correction doit être un entier non nul.' };
      }
      if (!reason.trim() || reason.trim().length < 5) {
        return { ok: false, code: 'REASON_REQUIRED', message: 'Un motif détaillé est obligatoire.' };
      }
      const visit = state.visits.find((v) => v.id === visitId);
      if (!visit) return { ok: false, code: 'NOT_FOUND', message: 'Visite introuvable.' };

      const currentPresent = getVisitPresentCount(visitId);
      if (currentPresent + delta < 0) {
        return {
          ok: false,
          code: 'INVALID_DELTA',
          message: `La correction rendrait le nombre de présents négatif (actuel : ${currentPresent}).`,
        };
      }
      if (delta > 0 && visit.status === 'terminee' && !state.settings.allowReentry) {
        // Responsable correction can still rectify a mistaken exit, log clearly
      }

      const now = new Date().toISOString();
      const after = currentPresent + delta;

      setState((prev) => {
        const next: ParkStateSnapshot = {
          ...prev,
          visits: prev.visits.map((v) =>
            v.id === visitId
              ? { ...v, status: after === 0 ? 'terminee' : 'en_cours', exitedAt: after === 0 ? now : null }
              : v
          ),
          movements: [
            {
              id: generateUuid(),
              visitId,
              type: 'correction',
              persons: delta,
              deltaPresent: delta,
              occurredAt: now,
              agentId: currentUser.id,
              agentName: currentUser.fullName,
              reason: reason.trim(),
            },
            ...prev.movements,
          ],
          auditLogs: [...prev.auditLogs],
        };
        appendAudit(
          next,
          currentUser,
          'CORRECT_MOVEMENT',
          'visit',
          visit.ref,
          'succes',
          `Correction ${delta > 0 ? `+${delta}` : delta} pers. (présents : ${currentPresent} → ${after})`,
          reason.trim()
        );
        return next;
      });

      return { ok: true, message: `Correction appliquée (${delta > 0 ? `+${delta}` : delta} pers.).` };
    },
    [currentUser, state.visits, state.settings.allowReentry, getVisitPresentCount, isOffline]
  );

  // --- RESERVATIONS (R4, R5, R9) ---
  const createReservation = useCallback(
    (input: CreateReservationInput): ActionResult<Reservation> => {
      if (!currentUser || !PERMISSIONS.canManageReservations(currentUser)) {
        return { ok: false, code: 'FORBIDDEN', message: 'Droits insuffisants pour créer une réservation.' };
      }
      if (!input.customerName.trim()) {
        return { ok: false, message: 'Le nom du client/responsable est obligatoire.' };
      }
      if (input.persons <= 0) {
        return { ok: false, message: 'Le nombre de personnes doit être supérieur à 0.' };
      }

      // Check park daily reservation capacity
      const bookedForDay = state.reservations
        .filter(
          (r) =>
            r.reservationDate === input.reservationDate &&
            !['annulee', 'non_honoree'].includes(r.status)
        )
        .reduce((sum, r) => sum + r.persons, 0);

      if (bookedForDay + input.persons > state.settings.maxCapacity) {
        return {
          ok: false,
          code: 'CAPACITY_EXCEEDED',
          message: `Capacité journalière dépassée pour le ${input.reservationDate} (${bookedForDay + input.persons}/${state.settings.maxCapacity} pers.).`,
        };
      }

      const clientOpId = generateUuid();
      const now = new Date().toISOString();
      const subtotalAmount = input.items.reduce((sum, i) => sum + i.lineTotal, 0);
      const disc = resolveDiscount(
        subtotalAmount,
        input.discountType,
        input.discountPercent,
        input.discountAmount,
        input.discountReason
      );
      if (!disc.ok) {
        return { ok: false, code: 'DISCOUNT_REASON_REQUIRED', message: disc.message! };
      }
      const expectedAmount = disc.expectedAmount;
      let created!: Reservation;

      setState((prev) => {
        const next: ParkStateSnapshot = {
          ...prev,
          counters: { ...prev.counters },
          customers: [...prev.customers],
          reservations: [...prev.reservations],
          auditLogs: [...prev.auditLogs],
        };

        let customer = next.customers.find(
          (c) =>
            input.customerPhone.trim() &&
            c.phone.replace(/\s/g, '') === input.customerPhone.replace(/\s/g, '')
        );
        if (!customer) {
          customer = {
            id: generateUuid(),
            ref: nextCounterRef(next, 'CLI'),
            fullName: input.customerName.trim(),
            phone: input.customerPhone.trim(),
            email: input.customerEmail?.trim() ?? '',
            organization: input.customerOrganization?.trim() ?? '',
            anonymizedAt: null,
            createdAt: now,
            createdBy: currentUser.id,
          };
          next.customers.unshift(customer);
        }

        const ref = isOffline ? formatTempRef() : nextCounterRef(next, 'RES');
        created = {
          id: generateUuid(),
          ref,
          customerId: customer.id,
          customerName: input.customerName.trim(),
          customerPhone: input.customerPhone.trim(),
          customerEmail: input.customerEmail?.trim() ?? '',
          reservationDate: input.reservationDate,
          timeSlot: input.timeSlot,
          persons: input.persons,
          status: 'en_attente',
          source: 'accueil',
          items: input.items,
          subtotalAmount,
          discountType: disc.discountType,
          discountPercent: disc.discountPercent,
          discountAmount: disc.discountAmount,
          discountReason: disc.discountReason,
          expectedAmount,
          depositExpected: Math.max(0, Math.min(expectedAmount, input.depositExpected)),
          notes: input.notes?.trim() ?? '',
          createdBy: currentUser.id,
          createdByName: currentUser.fullName,
          createdAt: now,
          updatedAt: now,
        };
        next.reservations.unshift(created);
        const discountDetail =
          disc.discountType !== 'aucune'
            ? ` | Remise/Gratuité (${disc.discountType}, -${formatCurrency(disc.discountAmount, next.settings.currency)})`
            : '';
        appendAudit(
          next,
          currentUser,
          'CREATE_RESERVATION',
          'reservation',
          ref,
          'succes',
          `Réservation ${created.customerName} le ${input.reservationDate} (${input.persons} pers., prévu ${formatCurrency(expectedAmount, next.settings.currency)})${discountDetail}`,
          disc.discountReason
        );
        return next;
      });

      if (isOffline) {
        setOutbox((prev) => [
          {
            clientOpId,
            tempRef: created.ref,
            opType: 'CREATE_RESERVATION',
            summary: `Réservation ${created.customerName} (${input.persons} pers.)`,
            payload: { reservationId: created.id, reservationDate: input.reservationDate },
            createdAt: now,
            createdBy: currentUser.id,
            createdByName: currentUser.fullName,
            status: 'pending',
            attempts: 0,
          },
          ...prev,
        ]);
      }

      return { ok: true, message: `Réservation ${created.ref} créée.`, data: created };
    },
    [currentUser, state.reservations, state.settings.maxCapacity, isOffline]
  );

  const transitionReservationStatus = useCallback(
    (reservationId: string, nextStatus: ReservationStatus, reason = ''): ActionResult => {
      if (!currentUser || !PERMISSIONS.canManageReservations(currentUser)) {
        return { ok: false, code: 'FORBIDDEN', message: 'Droits insuffisants.' };
      }
      const res = state.reservations.find((r) => r.id === reservationId);
      if (!res) return { ok: false, message: 'Réservation introuvable.' };

      // R9 strict state transitions
      const allowed: Record<ReservationStatus, ReservationStatus[]> = {
        en_attente: ['confirmee', 'annulee'],
        confirmee: ['arrivee_enregistree', 'annulee', 'non_honoree'],
        arrivee_enregistree: ['terminee'],
        terminee: [],
        annulee: [],
        non_honoree: [],
      };
      if (!allowed[res.status].includes(nextStatus)) {
        return {
          ok: false,
          code: 'INVALID_TRANSITION',
          message: `Transition non autorisée : ${res.status} → ${nextStatus}.`,
        };
      }
      if ((nextStatus === 'annulee' || nextStatus === 'non_honoree') && reason.trim().length < 4) {
        return {
          ok: false,
          code: 'REASON_REQUIRED',
          message: 'Un motif est obligatoire pour annuler ou marquer non honorée.',
        };
      }

      const now = new Date().toISOString();
      setState((prev) => {
        const next: ParkStateSnapshot = {
          ...prev,
          reservations: prev.reservations.map((r) =>
            r.id === reservationId
              ? { ...r, status: nextStatus, cancelReason: reason.trim() || r.cancelReason, updatedAt: now }
              : r
          ),
          auditLogs: [...prev.auditLogs],
        };
        appendAudit(
          next,
          currentUser,
          'TRANSITION_RESERVATION',
          'reservation',
          res.ref,
          'succes',
          `Statut modifié : ${res.status} → ${nextStatus}`,
          reason.trim()
        );
        return next;
      });
      return { ok: true, message: `Réservation ${res.ref} mise à jour.` };
    },
    [currentUser, state.reservations]
  );

  const convertReservationToVisit = useCallback(
    (reservationId: string, personsArrived: number, capacityOverrideReason?: string): ActionResult<Visit> => {
      if (!currentUser || !PERMISSIONS.canRegisterEntry(currentUser)) {
        return { ok: false, code: 'FORBIDDEN', message: 'Droits insuffisants.' };
      }
      const res = state.reservations.find((r) => r.id === reservationId);
      if (!res) return { ok: false, message: 'Réservation introuvable.' };
      if (res.status !== 'confirmee' && res.status !== 'en_attente') {
        return {
          ok: false,
          code: 'INVALID_STATE',
          message: 'Seule une réservation confirmée (ou en attente) peut être convertie en visite.',
        };
      }

      const projected = currentPresentCount + personsArrived;
      if (projected > state.settings.maxCapacity) {
        if (!PERMISSIONS.canOverrideCapacity(currentUser) || !capacityOverrideReason?.trim()) {
          return {
            ok: false,
            code: 'CAPACITY_EXCEEDED',
            message: `Capacité maximale dépassée (${projected}/${state.settings.maxCapacity}). Dérogation motivée requise.`,
          };
        }
      }

      const now = new Date().toISOString();
      const visitId = generateUuid();
      let createdVisit!: Visit;

      setState((prev) => {
        const next: ParkStateSnapshot = {
          ...prev,
          counters: { ...prev.counters },
          visits: [...prev.visits],
          movements: [...prev.movements],
          reservations: [...prev.reservations],
          payments: [...prev.payments],
          auditLogs: [...prev.auditLogs],
        };

        const visitRef = nextCounterRef(next, 'VIS');
        createdVisit = {
          id: visitId,
          ref: visitRef,
          customerId: res.customerId,
          customerName: res.customerName,
          customerPhone: res.customerPhone,
          reservationId: res.id,
          visitType: personsArrived >= 8 ? 'groupe' : personsArrived >= 3 ? 'famille' : 'individuel',
          personsDeclared: personsArrived,
          status: 'en_cours',
          items: res.items,
          subtotalAmount: res.subtotalAmount ?? res.expectedAmount,
          discountType: res.discountType ?? 'aucune',
          discountPercent: res.discountPercent ?? 0,
          discountAmount: res.discountAmount ?? 0,
          discountReason: res.discountReason ?? '',
          expectedAmount: res.expectedAmount,
          enteredAt: now,
          exitedAt: null,
          handledBy: currentUser.id,
          handledByName: currentUser.fullName,
          notes: `Convertie depuis ${res.ref}. ${res.notes}`.trim(),
        };
        next.visits.unshift(createdVisit);

        next.movements.unshift({
          id: generateUuid(),
          visitId,
          type: 'entree',
          persons: personsArrived,
          deltaPresent: personsArrived,
          occurredAt: now,
          agentId: currentUser.id,
          agentName: currentUser.fullName,
          reason: capacityOverrideReason?.trim() || undefined,
        });

        next.reservations = next.reservations.map((r) =>
          r.id === reservationId
            ? { ...r, status: 'arrivee_enregistree', linkedVisitId: visitId, updatedAt: now }
            : r
        );

        // Attach existing reservation payments to this visit (R4)
        next.payments = next.payments.map((p) =>
          p.reservationId === reservationId && !p.visitId ? { ...p, visitId } : p
        );

        appendAudit(
          next,
          currentUser,
          'CONVERT_RESERVATION',
          'reservation',
          res.ref,
          'succes',
          `Convertie en visite ${visitRef} (${personsArrived} pers.) sans ressaisie`,
          capacityOverrideReason ?? ''
        );

        return next;
      });

      return { ok: true, message: `Réservation ${res.ref} convertie en visite ${createdVisit.ref}.`, data: createdVisit };
    },
    [currentUser, state.reservations, currentPresentCount, state.settings.maxCapacity]
  );

  // --- TICKETS & QR (R11) ---
  const issueTicket = useCallback(
    (params: {
      visitId?: string | null;
      reservationId?: string | null;
      serviceId?: string | null;
      holderLabel: string;
      validDate: string;
      persons: number;
      maxEntries?: number;
    }): ActionResult<Ticket> => {
      if (!currentUser || !PERMISSIONS.canIssueTicket(currentUser)) {
        return { ok: false, code: 'FORBIDDEN', message: 'Droits insuffisants pour émettre un billet.' };
      }
      const service = state.services.find((s) => s.id === params.serviceId);
      const now = new Date().toISOString();
      let created!: Ticket;

      setState((prev) => {
        const next: ParkStateSnapshot = {
          ...prev,
          counters: { ...prev.counters },
          tickets: [...prev.tickets],
          auditLogs: [...prev.auditLogs],
        };
        const ref = nextCounterRef(next, 'TKT');
        created = {
          id: generateUuid(),
          ref,
          qrToken: generateOpaqueQrToken(),
          visitId: params.visitId ?? null,
          reservationId: params.reservationId ?? null,
          serviceId: params.serviceId ?? null,
          serviceName: service?.name ?? 'Entrée Parc',
          holderLabel: params.holderLabel.trim() || 'Visiteur EcoPark',
          validDate: params.validDate,
          persons: Math.max(1, params.persons),
          personsUsed: 0,
          maxEntries: Math.max(1, params.maxEntries ?? 1),
          entriesUsed: 0,
          status: 'valide',
          issuedBy: currentUser.id,
          issuedByName: currentUser.fullName,
          issuedAt: now,
          printCount: 0,
        };
        next.tickets.unshift(created);
        appendAudit(
          next,
          currentUser,
          'ISSUE_TICKET',
          'ticket',
          ref,
          'succes',
          `Billet émis (${created.persons} pers., valable le ${created.validDate})`
        );
        return next;
      });

      return { ok: true, message: `Billet ${created.ref} émis.`, data: created };
    },
    [currentUser, state.services]
  );

  const reprintTicket = useCallback(
    (ticketId: string): ActionResult<Ticket> => {
      if (
        !currentUser ||
        (!PERMISSIONS.canIssueTicket(currentUser) && !PERMISSIONS.canValidateTicket(currentUser))
      ) {
        return { ok: false, message: 'Droits insuffisants pour réimprimer.' };
      }
      const ticket = state.tickets.find((t) => t.id === ticketId);
      if (!ticket) return { ok: false, message: 'Billet introuvable.' };

      const updated: Ticket = { ...ticket, printCount: ticket.printCount + 1 };
      setState((prev) => {
        const next: ParkStateSnapshot = {
          ...prev,
          tickets: prev.tickets.map((t) => (t.id === ticketId ? updated : t)),
          auditLogs: [...prev.auditLogs],
        };
        appendAudit(
          next,
          currentUser,
          'REPRINT_TICKET',
          'ticket',
          ticket.ref,
          'succes',
          `Impression #${updated.printCount}`
        );
        return next;
      });
      return { ok: true, message: `Impression #${updated.printCount} journalisée.`, data: updated };
    },
    [currentUser, state.tickets]
  );

  const cancelTicket = useCallback(
    (ticketId: string, reason: string): ActionResult => {
      if (isOffline) {
        return { ok: false, message: 'Annulation de billet indisponible hors ligne.' };
      }
      if (!currentUser || !PERMISSIONS.canCancelTicket(currentUser)) {
        return { ok: false, message: 'Seul un responsable ou administrateur peut annuler un billet.' };
      }
      if (reason.trim().length < 4) {
        return { ok: false, message: 'Un motif est obligatoire pour annuler un billet.' };
      }
      const ticket = state.tickets.find((t) => t.id === ticketId);
      if (!ticket) return { ok: false, message: 'Billet introuvable.' };

      const now = new Date().toISOString();
      setState((prev) => {
        const next: ParkStateSnapshot = {
          ...prev,
          tickets: prev.tickets.map((t) =>
            t.id === ticketId
              ? {
                  ...t,
                  status: 'annule',
                  cancelledBy: currentUser.id,
                  cancelledAt: now,
                  cancelReason: reason.trim(),
                }
              : t
          ),
          auditLogs: [...prev.auditLogs],
        };
        appendAudit(
          next,
          currentUser,
          'CANCEL_TICKET',
          'ticket',
          ticket.ref,
          'succes',
          `Billet annulé`,
          reason.trim()
        );
        return next;
      });
      return { ok: true, message: `Billet ${ticket.ref} annulé.` };
    },
    [currentUser, state.tickets, isOffline]
  );

  const validateTicket = useCallback(
    (input: string, personsToAdmit?: number) => {
      const cleaned = input.trim();
      const now = new Date().toISOString();
      const today = getTodayYmd(state.settings.timezone);
      const agentName = currentUser?.fullName ?? 'Agent';

      const recordScan = (
        code: TicketValidationCode,
        message: string,
        ticket?: Ticket,
        admitted = 0,
        visitId: string | null = null
      ) => {
        const rec: ScanRecord = {
          id: generateUuid(),
          scannedAt: now,
          input: cleaned,
          ticketRef: ticket?.ref ?? null,
          code,
          message,
          personsAdmitted: admitted,
          visitId,
          agentName,
        };
        setScanHistory((prev) => [rec, ...prev].slice(0, 20));
      };

      const ticket = state.tickets.find(
        (t) =>
          t.qrToken === cleaned ||
          t.ref.toLowerCase() === cleaned.toLowerCase()
      );

      if (!ticket) {
        recordScan('UNKNOWN', 'Billet inconnu ou QR code non reconnu.');
        return { code: 'UNKNOWN' as const, message: 'Billet inconnu ou QR code non reconnu.' };
      }

      if (ticket.status === 'annule') {
        recordScan('CANCELLED', `Billet ${ticket.ref} annulé (${ticket.cancelReason || 'sans motif'}).`, ticket);
        return {
          code: 'CANCELLED' as const,
          message: `Billet ${ticket.ref} annulé.`,
          ticket,
        };
      }

      if (ticket.status === 'expire' || ticket.validDate < today) {
        recordScan('EXPIRED', `Billet ${ticket.ref} expiré (valable le ${ticket.validDate}).`, ticket);
        return {
          code: 'EXPIRED' as const,
          message: `Billet ${ticket.ref} expiré (date : ${ticket.validDate}).`,
          ticket,
        };
      }

      if (ticket.validDate > today) {
        recordScan('NOT_VALID_TODAY', `Billet ${ticket.ref} valable uniquement le ${ticket.validDate}.`, ticket);
        return {
          code: 'NOT_VALID_TODAY' as const,
          message: `Billet non valable aujourd’hui (prévu pour le ${ticket.validDate}).`,
          ticket,
        };
      }

      const remaining = ticket.persons - ticket.personsUsed;
      if (ticket.status === 'utilise' || remaining <= 0) {
        // Trigger real-time alert for managers (R11)
        setState((prev) => {
          const next: ParkStateSnapshot = {
            ...prev,
            notifications: [...prev.notifications],
            auditLogs: [...prev.auditLogs],
          };
          pushNotification(
            next,
            ['admin', 'responsable'],
            'billet_deja_utilise',
            `Alerte : tentative sur billet déjà utilisé (${ticket.ref})`,
            `Le billet ${ticket.ref} (${ticket.holderLabel}) a déjà été entièrement consommé (${ticket.personsUsed}/${ticket.persons} pers.). Scanné par ${agentName}.`,
            'ticket',
            ticket.ref
          );
          appendAudit(
            next,
            currentUser,
            'VALIDATE_TICKET',
            'ticket',
            ticket.ref,
            'refuse',
            'Tentative de validation sur billet déjà utilisé'
          );
          return next;
        });
        recordScan('ALREADY_USED', `Billet ${ticket.ref} déjà entièrement utilisé !`, ticket);
        return {
          code: 'ALREADY_USED' as const,
          message: `ALERTE : le billet ${ticket.ref} a déjà été utilisé (${ticket.personsUsed}/${ticket.persons} pers.).`,
          ticket,
        };
      }

      const admitCount = Math.min(remaining, Math.max(1, personsToAdmit ?? remaining));
      const newUsed = ticket.personsUsed + admitCount;
      const fullyConsumed = newUsed >= ticket.persons;
      const code: TicketValidationCode = fullyConsumed ? 'OK' : 'PARTIAL_OK';
      const clientOpId = generateUuid();

      let linkedVisitId = ticket.visitId;

      setState((prev) => {
        const next: ParkStateSnapshot = {
          ...prev,
          counters: { ...prev.counters },
          tickets: [...prev.tickets],
          visits: [...prev.visits],
          movements: [...prev.movements],
          reservations: [...prev.reservations],
          auditLogs: [...prev.auditLogs],
        };

        // Ensure visit exists & add movement so present count updates live
        if (!linkedVisitId) {
          const visitId = generateUuid();
          const visitRef = isOffline ? formatTempRef() : nextCounterRef(next, 'VIS');
          linkedVisitId = visitId;
          const srv = next.services.find((s) => s.id === ticket.serviceId);
          const item: LineItem = {
            serviceId: srv?.id ?? ticket.serviceId ?? 'entree-generale',
            serviceName: ticket.serviceName,
            quantity: ticket.persons,
            unitPrice: srv?.unitPrice ?? 0,
            lineTotal: (srv?.unitPrice ?? 0) * ticket.persons,
          };

          next.visits.unshift({
            id: visitId,
            ref: visitRef,
            customerId: null,
            customerName: ticket.holderLabel,
            customerPhone: '',
            reservationId: ticket.reservationId,
            visitType: ticket.persons >= 8 ? 'groupe' : ticket.persons >= 3 ? 'famille' : 'individuel',
            personsDeclared: ticket.persons,
            status: 'en_cours',
            items: [item],
            expectedAmount: item.lineTotal,
            enteredAt: now,
            exitedAt: null,
            handledBy: currentUser?.id ?? 'system',
            handledByName: agentName,
            notes: `Créée automatiquement par validation du billet ${ticket.ref}.`,
            clientOpId,
            isTemporary: isOffline,
          });

          if (ticket.reservationId) {
            next.reservations = next.reservations.map((r) =>
              r.id === ticket.reservationId
                ? { ...r, status: 'arrivee_enregistree', linkedVisitId: visitId, updatedAt: now }
                : r
            );
          }
        }

        next.movements.unshift({
          id: generateUuid(),
          visitId: linkedVisitId,
          type: 'entree',
          persons: admitCount,
          deltaPresent: admitCount,
          occurredAt: now,
          agentId: currentUser?.id ?? 'system',
          agentName,
          ticketId: ticket.id,
          clientOpId,
        });

        next.tickets = next.tickets.map((t) =>
          t.id === ticket.id
            ? {
                ...t,
                visitId: linkedVisitId,
                personsUsed: newUsed,
                entriesUsed: t.entriesUsed + 1,
                status: fullyConsumed ? 'utilise' : 'valide',
              }
            : t
        );

        appendAudit(
          next,
          currentUser,
          'VALIDATE_TICKET',
          'ticket',
          ticket.ref,
          'succes',
          `Admission de ${admitCount} pers. (${newUsed}/${ticket.persons}) — code ${code}`
        );

        return next;
      });

      if (isOffline) {
        setOutbox((prev) => [
          {
            clientOpId,
            tempRef: ticket.ref,
            opType: 'VALIDATE_TICKET',
            summary: `Validation billet ${ticket.ref} (${admitCount} pers.)`,
            payload: { ticketId: ticket.id, persons: admitCount },
            createdAt: now,
            createdBy: currentUser?.id ?? 'system',
            createdByName: agentName,
            status: 'pending',
            attempts: 0,
          },
          ...prev,
        ]);
      }

      const msg =
        code === 'OK'
          ? `Billet ${ticket.ref} validé — ${admitCount} personne(s) admise(s).`
          : `Admission partielle (${admitCount} pers.). Il reste ${ticket.persons - newUsed} personne(s) à admettre sur ${ticket.ref}.`;

      recordScan(code, msg, ticket, admitCount, linkedVisitId);

      const nextStatus: Ticket['status'] = fullyConsumed ? 'utilise' : 'valide';
      return {
        code,
        message: msg,
        ticket: { ...ticket, personsUsed: newUsed, status: nextStatus },
        visitId: linkedVisitId,
        remainingPersons: ticket.persons - newUsed,
        admitted: admitCount,
      };
    },
    [state.tickets, state.settings.timezone, currentUser, isOffline]
  );

  // --- CASHIER & PAYMENTS (R5, R6, R7, R8, R12) ---
  const openCashSession = useCallback(
    (openingFloat: number): ActionResult<CashSession> => {
      if (!currentUser || !PERMISSIONS.canOperateCash(currentUser)) {
        return { ok: false, code: 'FORBIDDEN', message: 'Seul un caissier ou administrateur peut ouvrir une caisse.' };
      }
      if (openingFloat < 0 || Number.isNaN(openingFloat)) {
        return { ok: false, message: 'Le fond de caisse doit être supérieur ou égal à 0.' };
      }
      if (activeUserCashSession) {
        return {
          ok: false,
          code: 'SESSION_ALREADY_OPEN',
          message: `Vous avez déjà une session ouverte (${activeUserCashSession.ref}).`,
        };
      }

      const now = new Date().toISOString();
      let created!: CashSession;

      setState((prev) => {
        const next: ParkStateSnapshot = {
          ...prev,
          counters: { ...prev.counters },
          cashSessions: [...prev.cashSessions],
          auditLogs: [...prev.auditLogs],
        };
        const ref = nextCounterRef(next, 'CAI');
        created = {
          id: generateUuid(),
          ref,
          agentId: currentUser.id,
          agentName: currentUser.fullName,
          openedAt: now,
          openingFloat,
          closedAt: null,
          expectedCash: null,
          countedCash: null,
          variance: null,
          varianceReason: '',
          status: 'ouverte',
          approvedBy: null,
        };
        next.cashSessions.unshift(created);
        appendAudit(
          next,
          currentUser,
          'OPEN_CASH_SESSION',
          'cash_session',
          ref,
          'succes',
          `Ouverture de caisse avec fond de ${formatCurrency(openingFloat, next.settings.currency)}`
        );
        return next;
      });

      return { ok: true, message: `Session de caisse ${created.ref} ouverte.`, data: created };
    },
    [currentUser, activeUserCashSession]
  );

  const closeCashSession = useCallback(
    (sessionId: string, countedCash: number, varianceReason: string): ActionResult<CashSession> => {
      if (isOffline) {
        return {
          ok: false,
          code: 'OFFLINE_FORBIDDEN',
          message: 'La clôture de caisse est interdite en mode hors ligne.',
        };
      }
      if (!currentUser || !PERMISSIONS.canOperateCash(currentUser)) {
        return { ok: false, code: 'FORBIDDEN', message: 'Droits insuffisants.' };
      }
      const session = state.cashSessions.find((s) => s.id === sessionId);
      if (!session || session.status !== 'ouverte') {
        return { ok: false, message: 'Session introuvable ou déjà clôturée.' };
      }
      if (session.agentId !== currentUser.id && !currentUser.roles.includes('admin')) {
        return { ok: false, message: 'Vous ne pouvez clôturer que votre propre session.' };
      }

      const summary = getCashSessionSummary(sessionId);
      const variance = countedCash - summary.expectedCash;
      const exceedsThreshold = Math.abs(variance) > state.settings.cashVarianceThreshold;

      if (exceedsThreshold && varianceReason.trim().length < 5) {
        return {
          ok: false,
          code: 'VARIANCE_REASON_REQUIRED',
          message: `Écart de ${formatCurrency(variance, state.settings.currency)} supérieur au seuil (${formatCurrency(state.settings.cashVarianceThreshold, state.settings.currency)}). Un motif détaillé est obligatoire.`,
        };
      }

      const now = new Date().toISOString();
      const closed: CashSession = {
        ...session,
        closedAt: now,
        expectedCash: summary.expectedCash,
        countedCash,
        variance,
        varianceReason: varianceReason.trim(),
        status: 'cloturee',
      };

      setState((prev) => {
        const next: ParkStateSnapshot = {
          ...prev,
          cashSessions: prev.cashSessions.map((s) => (s.id === sessionId ? closed : s)),
          notifications: [...prev.notifications],
          auditLogs: [...prev.auditLogs],
        };
        if (exceedsThreshold) {
          pushNotification(
            next,
            ['admin', 'responsable'],
            'ecart_caisse',
            `Écart de caisse signalé (${session.ref})`,
            `Agent ${session.agentName} : écart de ${formatCurrency(variance, next.settings.currency)}. Motif : ${varianceReason.trim()}`,
            'cash_session',
            session.ref
          );
        }
        appendAudit(
          next,
          currentUser,
          'CLOSE_CASH_SESSION',
          'cash_session',
          session.ref,
          'succes',
          `Clôture : théorique ${formatCurrency(summary.expectedCash, next.settings.currency)}, compté ${formatCurrency(countedCash, next.settings.currency)}, écart ${formatCurrency(variance, next.settings.currency)}`,
          varianceReason.trim()
        );
        return next;
      });

      return { ok: true, message: `Caisse ${session.ref} clôturée.`, data: closed };
    },
    [currentUser, state.cashSessions, state.settings.cashVarianceThreshold, state.settings.currency, getCashSessionSummary, isOffline]
  );

  const recordPayment = useCallback(
    (input: RecordPaymentInput): ActionResult<Payment> => {
      if (!currentUser || !PERMISSIONS.canOperateCash(currentUser)) {
        return { ok: false, code: 'FORBIDDEN', message: 'Droits insuffisants pour encaisser.' };
      }
      if (!activeUserCashSession) {
        return {
          ok: false,
          code: 'CASH_SESSION_REQUIRED',
          message: 'Vous devez ouvrir une session de caisse avant d’enregistrer un paiement.',
        };
      }
      if (input.amount <= 0 || Number.isNaN(input.amount)) {
        return { ok: false, code: 'VALIDATION', message: 'Le montant doit être strictement positif.' };
      }
      if (isOffline && !['especes', 'mobile_money'].includes(input.method)) {
        return {
          ok: false,
          code: 'OFFLINE_METHOD',
          message: 'Hors ligne, seuls les paiements Espèces et Mobile Money (avec référence) sont autorisés.',
        };
      }
      if (['mobile_money', 'carte', 'virement'].includes(input.method) && !input.providerReference?.trim()) {
        return {
          ok: false,
          code: 'PROVIDER_REF_REQUIRED',
          message: 'Le numéro de transaction opérateur / TPE est obligatoire pour ce moyen de paiement.',
        };
      }

      let linkedLabel = '';
      let visitId: string | null = null;
      let reservationId: string | null = null;
      let serviceId: string | null = null;

      if (input.targetType === 'visit') {
        const v = state.visits.find((x) => x.id === input.targetId);
        if (!v) return { ok: false, message: 'Visite introuvable.' };
        const fin = getVisitFinancials(v.id);
        if (fin.expected > 0 && input.amount > fin.balanceDue) {
          return {
            ok: false,
            code: 'OVERPAYMENT',
            message: `Sur-paiement bloqué : le solde dû pour ${v.ref} est de ${formatCurrency(fin.balanceDue, state.settings.currency)}.`,
          };
        }
        visitId = v.id;
        reservationId = v.reservationId;
        linkedLabel = `${v.ref} · ${v.customerName}`;
      } else if (input.targetType === 'reservation') {
        const r = state.reservations.find((x) => x.id === input.targetId);
        if (!r) return { ok: false, message: 'Réservation introuvable.' };
        const fin = getReservationFinancials(r.id);
        if (fin.expected > 0 && input.amount > fin.balanceDue) {
          return {
            ok: false,
            code: 'OVERPAYMENT',
            message: `Sur-paiement bloqué : le solde dû pour ${r.ref} est de ${formatCurrency(fin.balanceDue, state.settings.currency)}.`,
          };
        }
        reservationId = r.id;
        visitId = r.linkedVisitId ?? null;
        linkedLabel = `${r.ref} · ${r.customerName}`;
      } else {
        const s = state.services.find((x) => x.id === input.targetId);
        if (!s) return { ok: false, message: 'Prestation introuvable.' };
        serviceId = s.id;
        linkedLabel = `${s.code} · ${s.name}`;
      }

      const clientOpId = generateUuid();
      const now = new Date().toISOString();
      let created!: Payment;

      setState((prev) => {
        const next: ParkStateSnapshot = {
          ...prev,
          counters: { ...prev.counters },
          payments: [...prev.payments],
          auditLogs: [...prev.auditLogs],
        };
        const ref = isOffline ? formatTempRef() : nextCounterRef(next, 'PAY');
        const receiptRef = isOffline ? formatTempRef() : nextCounterRef(next, 'REC');
        created = {
          id: generateUuid(),
          ref,
          receiptRef,
          reservationId,
          visitId,
          serviceId,
          linkedLabel,
          cashSessionId: activeUserCashSession.id,
          kind: 'encaissement',
          purpose: input.purpose,
          method: input.method,
          amount: Math.round(input.amount),
          currency: next.settings.currency,
          providerReference: input.providerReference?.trim() ?? '',
          status: 'valide',
          reversesPaymentId: null,
          reason: input.notes?.trim() ?? '',
          agentId: currentUser.id,
          agentName: currentUser.fullName,
          requestedBy: null,
          requestedByName: null,
          approvedBy: null,
          approvedByName: null,
          approvedAt: null,
          paidAt: now,
          clientOpId,
          isTemporary: isOffline,
        };
        next.payments.unshift(created);
        appendAudit(
          next,
          currentUser,
          'RECORD_PAYMENT',
          'payment',
          ref,
          'succes',
          `Encaissement ${formatCurrency(created.amount, created.currency)} (${input.method}) — ${linkedLabel} — Reçu ${receiptRef}`
        );
        return next;
      });

      if (isOffline) {
        setOutbox((prev) => [
          {
            clientOpId,
            tempRef: created.ref,
            opType: 'RECORD_PAYMENT',
            summary: `Paiement ${formatCurrency(created.amount, created.currency)} (${linkedLabel})`,
            payload: { paymentId: created.id, amount: created.amount },
            createdAt: now,
            createdBy: currentUser.id,
            createdByName: currentUser.fullName,
            status: 'pending',
            attempts: 0,
          },
          ...prev,
        ]);
      }

      return { ok: true, message: `Paiement ${created.ref} encaissé (Reçu ${created.receiptRef}).`, data: created };
    },
    [
      currentUser,
      activeUserCashSession,
      state.visits,
      state.reservations,
      state.services,
      state.settings.currency,
      getVisitFinancials,
      getReservationFinancials,
      isOffline,
    ]
  );

  const requestRefund = useCallback(
    (paymentId: string, amount: number, reason: string): ActionResult<Payment> => {
      if (isOffline) {
        return { ok: false, message: 'Les remboursements sont interdits hors ligne.' };
      }
      if (!currentUser || !PERMISSIONS.canRequestRefund(currentUser)) {
        return { ok: false, message: 'Droits insuffisants.' };
      }
      if (reason.trim().length < 5) {
        return { ok: false, message: 'Un motif détaillé est obligatoire.' };
      }
      const orig = state.payments.find((p) => p.id === paymentId && p.kind === 'encaissement' && p.status === 'valide');
      if (!orig) return { ok: false, message: 'Paiement d’origine introuvable ou non remboursable.' };
      if (amount <= 0 || amount > orig.amount) {
        return {
          ok: false,
          message: `Montant de remboursement invalide (max ${formatCurrency(orig.amount, orig.currency)}).`,
        };
      }

      const now = new Date().toISOString();
      let created!: Payment;

      setState((prev) => {
        const next: ParkStateSnapshot = {
          ...prev,
          counters: { ...prev.counters },
          payments: [...prev.payments],
          notifications: [...prev.notifications],
          auditLogs: [...prev.auditLogs],
        };
        const ref = nextCounterRef(next, 'PAY');
        const receiptRef = nextCounterRef(next, 'REC');
        created = {
          id: generateUuid(),
          ref,
          receiptRef,
          reservationId: orig.reservationId,
          visitId: orig.visitId,
          serviceId: orig.serviceId,
          linkedLabel: `Remboursement ${orig.ref} · ${orig.linkedLabel}`,
          cashSessionId: activeUserCashSession?.id ?? orig.cashSessionId,
          kind: 'remboursement',
          purpose: 'autre',
          method: orig.method,
          amount: Math.round(amount),
          currency: orig.currency,
          providerReference: '',
          status: 'en_attente_autorisation',
          reversesPaymentId: orig.id,
          reason: reason.trim(),
          agentId: currentUser.id,
          agentName: currentUser.fullName,
          requestedBy: currentUser.id,
          requestedByName: currentUser.fullName,
          approvedBy: null,
          approvedByName: null,
          approvedAt: null,
          paidAt: now,
        };
        next.payments.unshift(created);
        pushNotification(
          next,
          ['responsable', 'admin'],
          'remboursement_en_attente',
          `Demande de remboursement à autoriser (${ref})`,
          `${currentUser.fullName} demande le remboursement de ${formatCurrency(amount, orig.currency)} sur ${orig.ref}. Motif : ${reason.trim()}`,
          'payment',
          ref
        );
        appendAudit(
          next,
          currentUser,
          'REQUEST_REFUND',
          'payment',
          ref,
          'succes',
          `Demande de remboursement ${formatCurrency(amount, orig.currency)} sur ${orig.ref}`,
          reason.trim()
        );
        return next;
      });

      return { ok: true, message: `Demande de remboursement ${created.ref} envoyée pour autorisation.`, data: created };
    },
    [currentUser, state.payments, activeUserCashSession, isOffline]
  );

  const approveRefund = useCallback(
    (refundPaymentId: string): ActionResult => {
      if (isOffline) return { ok: false, message: 'Action interdite hors ligne.' };
      if (!currentUser || !PERMISSIONS.canApproveRefund(currentUser)) {
        return { ok: false, message: 'Seul un responsable ou administrateur peut autoriser un remboursement.' };
      }
      const refund = state.payments.find(
        (p) => p.id === refundPaymentId && p.status === 'en_attente_autorisation'
      );
      if (!refund) return { ok: false, message: 'Demande introuvable ou déjà traitée.' };
      if (refund.requestedBy === currentUser.id) {
        return {
          ok: false,
          code: 'SELF_APPROVAL_FORBIDDEN',
          message: 'Auto-approbation interdite (règle R7) : un autre responsable ou administrateur doit valider cette demande.',
        };
      }

      const now = new Date().toISOString();
      setState((prev) => {
        const next: ParkStateSnapshot = {
          ...prev,
          payments: prev.payments.map((p) =>
            p.id === refundPaymentId
              ? {
                  ...p,
                  status: 'valide',
                  approvedBy: currentUser.id,
                  approvedByName: currentUser.fullName,
                  approvedAt: now,
                }
              : p
          ),
          auditLogs: [...prev.auditLogs],
        };
        appendAudit(
          next,
          currentUser,
          'APPROVE_REFUND',
          'payment',
          refund.ref,
          'succes',
          `Remboursement autorisé (${formatCurrency(refund.amount, refund.currency)})`,
          refund.reason
        );
        return next;
      });

      return { ok: true, message: `Remboursement ${refund.ref} approuvé.` };
    },
    [currentUser, state.payments, isOffline]
  );

  const rejectRefund = useCallback(
    (refundPaymentId: string, reason: string): ActionResult => {
      if (isOffline) return { ok: false, message: 'Action interdite hors ligne.' };
      if (!currentUser || !PERMISSIONS.canApproveRefund(currentUser)) {
        return { ok: false, message: 'Droits insuffisants.' };
      }
      if (reason.trim().length < 4) {
        return { ok: false, message: 'Un motif de refus est obligatoire.' };
      }
      const refund = state.payments.find(
        (p) => p.id === refundPaymentId && p.status === 'en_attente_autorisation'
      );
      if (!refund) return { ok: false, message: 'Demande introuvable.' };

      const now = new Date().toISOString();
      setState((prev) => {
        const next: ParkStateSnapshot = {
          ...prev,
          payments: prev.payments.map((p) =>
            p.id === refundPaymentId
              ? {
                  ...p,
                  status: 'rejete',
                  approvedBy: currentUser.id,
                  approvedByName: currentUser.fullName,
                  approvedAt: now,
                  reason: `${p.reason} | Refus : ${reason.trim()}`,
                }
              : p
          ),
          auditLogs: [...prev.auditLogs],
        };
        appendAudit(
          next,
          currentUser,
          'REJECT_REFUND',
          'payment',
          refund.ref,
          'succes',
          `Remboursement refusé`,
          reason.trim()
        );
        return next;
      });
      return { ok: true, message: `Demande ${refund.ref} refusée.` };
    },
    [currentUser, state.payments, isOffline]
  );

  const cancelPayment = useCallback(
    (paymentId: string, reason: string): ActionResult => {
      if (isOffline) return { ok: false, message: 'Action interdite hors ligne.' };
      if (!currentUser || !PERMISSIONS.canApproveRefund(currentUser)) {
        return {
          ok: false,
          message: 'Seul un responsable ou administrateur peut annuler une opération financière.',
        };
      }
      if (reason.trim().length < 5) {
        return { ok: false, message: 'Un motif détaillé est obligatoire.' };
      }
      const orig = state.payments.find((p) => p.id === paymentId && p.kind === 'encaissement' && p.status === 'valide');
      if (!orig) return { ok: false, message: 'Paiement introuvable.' };

      const alreadyReversed = state.payments.some(
        (p) => p.reversesPaymentId === orig.id && p.kind === 'annulation' && p.status === 'valide'
      );
      if (alreadyReversed) {
        return { ok: false, message: 'Ce paiement a déjà fait l’objet d’une annulation.' };
      }

      const now = new Date().toISOString();
      setState((prev) => {
        const next: ParkStateSnapshot = {
          ...prev,
          counters: { ...prev.counters },
          payments: [...prev.payments],
          auditLogs: [...prev.auditLogs],
        };
        const ref = nextCounterRef(next, 'PAY');
        const receiptRef = nextCounterRef(next, 'REC');
        next.payments.unshift({
          id: generateUuid(),
          ref,
          receiptRef,
          reservationId: orig.reservationId,
          visitId: orig.visitId,
          serviceId: orig.serviceId,
          linkedLabel: `Annulation ${orig.ref} · ${orig.linkedLabel}`,
          cashSessionId: orig.cashSessionId,
          kind: 'annulation',
          purpose: 'autre',
          method: orig.method,
          amount: orig.amount,
          currency: orig.currency,
          providerReference: orig.providerReference,
          status: 'valide',
          reversesPaymentId: orig.id,
          reason: reason.trim(),
          agentId: currentUser.id,
          agentName: currentUser.fullName,
          requestedBy: currentUser.id,
          requestedByName: currentUser.fullName,
          approvedBy: currentUser.id,
          approvedByName: currentUser.fullName,
          approvedAt: now,
          paidAt: now,
        });
        appendAudit(
          next,
          currentUser,
          'CANCEL_PAYMENT',
          'payment',
          ref,
          'succes',
          `Écriture d’annulation compensatoire de ${orig.ref} (${formatCurrency(orig.amount, orig.currency)})`,
          reason.trim()
        );
        return next;
      });

      return { ok: true, message: `Écriture d’annulation générée pour ${orig.ref} (historique préservé).` };
    },
    [currentUser, state.payments, isOffline]
  );

  // --- USERS ---
  const createStaffUser = useCallback(
    async (input: {
      fullName: string;
      username: string;
      email: string;
      phone: string;
      password: string;
      roles: AppRole[];
    }): Promise<ActionResult<StaffUser>> => {
      if (isOffline) return { ok: false, message: 'Gestion des utilisateurs interdite hors ligne.' };
      if (!currentUser || !PERMISSIONS.canManageUsers(currentUser)) {
        return { ok: false, message: 'Réservé aux administrateurs.' };
      }
      if (!input.fullName.trim() || !input.email.trim() || !input.username.trim()) {
        return { ok: false, message: 'Nom, identifiant et e-mail sont obligatoires.' };
      }
      if (input.password.length < 10) {
        return { ok: false, message: 'Le mot de passe initial doit contenir au moins 10 caractères.' };
      }
      if (input.roles.length === 0) {
        return { ok: false, message: 'Sélectionnez au moins un rôle.' };
      }
      const duplicate = state.users.some(
        (u) =>
          u.email.toLowerCase() === input.email.trim().toLowerCase() ||
          u.username.toLowerCase() === input.username.trim().toLowerCase()
      );
      if (duplicate) {
        return { ok: false, message: 'Cet e-mail ou identifiant est déjà utilisé.' };
      }

      const newUserId = generateUuid();
      const cleanedUsername = input.username.trim().toLowerCase();
      const cleanedEmail = input.email.trim().toLowerCase();

      try {
        const resp = await authFetch('/api/auth/set-password', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            userId: newUserId,
            username: cleanedUsername,
            email: cleanedEmail,
            newPassword: input.password,
          }),
        });
        const json = (await resp.json()) as { ok?: boolean; message?: string };
        if (!resp.ok || !json.ok) {
          return { ok: false, message: json.message || 'Échec de l’enregistrement sécurisé du mot de passe.' };
        }
      } catch {
        return { ok: false, message: 'Serveur d’authentification inaccessible pour créer ce compte.' };
      }

      const created: StaffUser = {
        id: newUserId,
        fullName: input.fullName.trim(),
        username: cleanedUsername,
        email: cleanedEmail,
        phone: input.phone.trim(),
        passwordHash: '',
        roles: input.roles,
        isActive: true,
        createdAt: new Date().toISOString(),
        lastSignInAt: null,
      };

      setState((prev) => {
        const next: ParkStateSnapshot = {
          ...prev,
          updatedAt: new Date().toISOString(),
          users: [...prev.users, created],
          auditLogs: [...prev.auditLogs],
        };
        appendAudit(
          next,
          currentUser,
          'CREATE_USER',
          'user',
          created.id,
          'succes',
          `Création compte ${created.fullName} (${created.roles.join(', ')}) — mot de passe haché côté serveur`
        );
        return next;
      });

      return { ok: true, message: `Compte ${created.fullName} créé (mot de passe chiffré côté serveur).`, data: created };
    },
    [currentUser, state.users, isOffline, authFetch]
  );

  const updateStaffUser = useCallback(
    (
      userId: string,
      updates: { fullName: string; phone: string; roles: AppRole[]; isActive: boolean }
    ): ActionResult => {
      if (isOffline) return { ok: false, message: 'Modification des utilisateurs interdite hors ligne.' };
      if (!currentUser || !PERMISSIONS.canManageUsers(currentUser)) {
        return { ok: false, message: 'Réservé aux administrateurs.' };
      }
      const target = state.users.find((u) => u.id === userId);
      if (!target) return { ok: false, message: 'Utilisateur introuvable.' };
      if (updates.roles.length === 0) return { ok: false, message: 'Au moins un rôle requis.' };

      // Self deactivation protection
      if (userId === currentUser.id && !updates.isActive) {
        return { ok: false, message: 'Vous ne pouvez pas désactiver votre propre compte.' };
      }

      // Last admin protection
      const activeAdminsAfter = state.users.filter((u) => {
        const roles = u.id === userId ? updates.roles : u.roles;
        const active = u.id === userId ? updates.isActive : u.isActive;
        return active && roles.includes('admin');
      });
      if (activeAdminsAfter.length === 0) {
        return {
          ok: false,
          message: 'Impossible de retirer le dernier administrateur actif du système.',
        };
      }

      setState((prev) => {
        const next: ParkStateSnapshot = {
          ...prev,
          users: prev.users.map((u) =>
            u.id === userId
              ? {
                  ...u,
                  fullName: updates.fullName.trim(),
                  phone: updates.phone.trim(),
                  roles: updates.roles,
                  isActive: updates.isActive,
                }
              : u
          ),
          auditLogs: [...prev.auditLogs],
        };
        appendAudit(
          next,
          currentUser,
          'UPDATE_USER',
          'user',
          userId,
          'succes',
          `Mise à jour ${updates.fullName} — rôles [${updates.roles.join(', ')}] — ${updates.isActive ? 'Actif' : 'Désactivé'}`
        );
        return next;
      });
      return { ok: true, message: 'Compte mis à jour.' };
    },
    [currentUser, state.users, isOffline]
  );

  const resetStaffPassword = useCallback(
    async (userId: string, newPassword: string): Promise<ActionResult> => {
      if (isOffline) return { ok: false, message: 'Réinitialisation interdite hors ligne.' };
      if (!currentUser || !PERMISSIONS.canManageUsers(currentUser)) {
        return { ok: false, message: 'Réservé aux administrateurs.' };
      }
      if (newPassword.length < 10) {
        return { ok: false, message: 'Le nouveau mot de passe doit contenir au moins 10 caractères.' };
      }
      const target = state.users.find((u) => u.id === userId);
      if (!target) return { ok: false, message: 'Utilisateur introuvable.' };

      try {
        const resp = await authFetch('/api/auth/set-password', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            userId: target.id,
            username: target.username,
            email: target.email,
            newPassword,
          }),
        });
        const json = (await resp.json()) as { ok?: boolean; message?: string };
        if (!resp.ok || !json.ok) {
          return { ok: false, message: json.message || 'Échec de la réinitialisation côté serveur.' };
        }
      } catch {
        return { ok: false, message: 'Serveur d’authentification inaccessible.' };
      }

      setState((prev) => {
        const next: ParkStateSnapshot = {
          ...prev,
          updatedAt: new Date().toISOString(),
          users: prev.users.map((u) => (u.id === userId ? { ...u, passwordHash: '' } : u)),
          auditLogs: [...prev.auditLogs],
        };
        appendAudit(
          next,
          currentUser,
          'RESET_USER_PASSWORD',
          'user',
          userId,
          'succes',
          `Mot de passe réinitialisé (scrypt serveur) pour ${target.fullName}`
        );
        return next;
      });
      return { ok: true, message: `Mot de passe de ${target.fullName} réinitialisé côté serveur.` };
    },
    [currentUser, state.users, isOffline, authFetch]
  );

  // --- SETTINGS & SERVICES (R10, R16) ---
  const updateSettings = useCallback(
    (updates: Partial<ParkSettings>): ActionResult => {
      if (isOffline) return { ok: false, message: 'Modification des paramètres interdite hors ligne.' };
      if (!currentUser || !PERMISSIONS.canManageSettingsAndPrices(currentUser)) {
        return { ok: false, message: 'Réservé aux administrateurs.' };
      }
      setState((prev) => {
        const next: ParkStateSnapshot = {
          ...prev,
          settings: { ...prev.settings, ...updates },
          auditLogs: [...prev.auditLogs],
        };
        appendAudit(
          next,
          currentUser,
          'UPDATE_SETTINGS',
          'settings',
          'park_settings',
          'succes',
          'Paramètres du parc mis à jour'
        );
        return next;
      });
      return { ok: true, message: 'Paramètres du parc enregistrés.' };
    },
    [currentUser, isOffline]
  );

  const createService = useCallback(
    (input: {
      code: string;
      name: string;
      description: string;
      category: ServiceCategory;
      unitPrice: number;
      countsForPresence: boolean;
      capacityPerDay: number | null;
      capacityPerSlot: number | null;
      requiresReservation: boolean;
      conditions: string;
    }): ActionResult<ServiceItem> => {
      if (isOffline) return { ok: false, message: 'Modification des tarifs interdite hors ligne.' };
      if (!currentUser || !PERMISSIONS.canManageSettingsAndPrices(currentUser)) {
        return { ok: false, message: 'Réservé aux administrateurs.' };
      }
      if (!input.code.trim() || !input.name.trim()) {
        return { ok: false, message: 'Code et libellé obligatoires.' };
      }
      if (input.unitPrice < 0) return { ok: false, message: 'Le tarif ne peut pas être négatif.' };

      const created: ServiceItem = {
        id: generateUuid(),
        code: input.code.trim().toUpperCase(),
        name: input.name.trim(),
        description: input.description.trim(),
        category: input.category,
        unitPrice: Math.round(input.unitPrice),
        countsForPresence: input.countsForPresence,
        capacityPerDay: input.capacityPerDay,
        capacityPerSlot: input.capacityPerSlot,
        requiresReservation: input.requiresReservation,
        conditions: input.conditions.trim(),
        isActive: true,
        updatedAt: new Date().toISOString(),
      };

      setState((prev) => {
        const next: ParkStateSnapshot = {
          ...prev,
          services: [...prev.services, created],
          auditLogs: [...prev.auditLogs],
        };
        appendAudit(
          next,
          currentUser,
          'CREATE_SERVICE',
          'service',
          created.code,
          'succes',
          `Nouvelle prestation ${created.name} (${formatCurrency(created.unitPrice, next.settings.currency)})`
        );
        return next;
      });

      return { ok: true, message: `Prestation ${created.name} ajoutée.`, data: created };
    },
    [currentUser, isOffline]
  );

  const updateService = useCallback(
    (serviceId: string, updates: Partial<ServiceItem>, priceChangeReason = ''): ActionResult => {
      if (isOffline) return { ok: false, message: 'Modification des tarifs interdite hors ligne.' };
      if (!currentUser || !PERMISSIONS.canManageSettingsAndPrices(currentUser)) {
        return { ok: false, message: 'Réservé aux administrateurs.' };
      }
      const existing = state.services.find((s) => s.id === serviceId);
      if (!existing) return { ok: false, message: 'Prestation introuvable.' };

      const priceChanged =
        typeof updates.unitPrice === 'number' && Math.round(updates.unitPrice) !== existing.unitPrice;
      if (priceChanged && priceChangeReason.trim().length < 4) {
        return {
          ok: false,
          code: 'REASON_REQUIRED',
          message: 'Un motif est obligatoire pour toute modification de tarif (règle R10).',
        };
      }

      const now = new Date().toISOString();
      setState((prev) => {
        const next: ParkStateSnapshot = {
          ...prev,
          services: prev.services.map((s) =>
            s.id === serviceId
              ? {
                  ...s,
                  ...updates,
                  unitPrice:
                    typeof updates.unitPrice === 'number' ? Math.round(updates.unitPrice) : s.unitPrice,
                  updatedAt: now,
                }
              : s
          ),
          priceHistory: [...prev.priceHistory],
          auditLogs: [...prev.auditLogs],
        };

        if (priceChanged && typeof updates.unitPrice === 'number') {
          next.priceHistory.unshift({
            id: generateUuid(),
            serviceId,
            serviceName: updates.name ?? existing.name,
            oldPrice: existing.unitPrice,
            newPrice: Math.round(updates.unitPrice),
            changedBy: currentUser.id,
            changedByName: currentUser.fullName,
            reason: priceChangeReason.trim(),
            changedAt: now,
          });
        }

        appendAudit(
          next,
          currentUser,
          'UPDATE_SERVICE',
          'service',
          existing.code,
          'succes',
          priceChanged
            ? `Tarif modifié : ${formatCurrency(existing.unitPrice, next.settings.currency)} → ${formatCurrency(updates.unitPrice ?? existing.unitPrice, next.settings.currency)}`
            : `Prestation ${existing.name} mise à jour`,
          priceChangeReason.trim()
        );
        return next;
      });

      return { ok: true, message: 'Prestation mise à jour (les dossiers existants conservent leur tarif initial).' };
    },
    [currentUser, state.services, isOffline]
  );

  const anonymizeOldCustomers = useCallback((): ActionResult<{ count: number }> => {
    if (!currentUser || !PERMISSIONS.canManageSettingsAndPrices(currentUser)) {
      return { ok: false, message: 'Réservé aux administrateurs.' };
    }
    const cutoff = Date.now() - state.settings.dataRetentionMonths * 30 * 86400 * 1000;
    let count = 0;
    const now = new Date().toISOString();

    setState((prev) => {
      const next: ParkStateSnapshot = {
        ...prev,
        customers: prev.customers.map((c) => {
          if (!c.anonymizedAt && new Date(c.createdAt).getTime() < cutoff) {
            count++;
            return {
              ...c,
              fullName: `Client anonymisé (${c.ref})`,
              phone: '',
              email: '',
              organization: '',
              anonymizedAt: now,
            };
          }
          return c;
        }),
        auditLogs: [...prev.auditLogs],
      };
      appendAudit(
        next,
        currentUser,
        'ANONYMIZE_CUSTOMERS',
        'customer',
        'batch',
        'succes',
        `Anonymisation RGPD/conservation (> ${prev.settings.dataRetentionMonths} mois) : ${count} dossier(s) traité(s)`
      );
      return next;
    });

    return {
      ok: true,
      message:
        count > 0
          ? `${count} fiche(s) client inactive(s) anonymisée(s).`
          : `Aucune fiche client ne dépasse ${state.settings.dataRetentionMonths} mois d’inactivité.`,
      data: { count },
    };
  }, [currentUser, state.settings.dataRetentionMonths]);

  // --- NOTIFICATIONS & AUDIT ---
  const markNotificationRead = useCallback((id: string) => {
    setState((prev) => ({
      ...prev,
      notifications: prev.notifications.map((n) => (n.id === id ? { ...n, isRead: true } : n)),
    }));
  }, []);

  const markAllNotificationsRead = useCallback(() => {
    if (!currentUser) return;
    setState((prev) => ({
      ...prev,
      notifications: prev.notifications.map((n) =>
        n.targetRoles.some((r) => currentUser.roles.includes(r)) ? { ...n, isRead: true } : n
      ),
    }));
  }, [currentUser]);

  const recordAuditExport = useCallback(
    (reportName: string, format: string, filters: string) => {
      setState((prev) => {
        const next = { ...prev, auditLogs: [...prev.auditLogs] };
        appendAudit(
          next,
          currentUser,
          'EXPORT_REPORT',
          'report',
          reportName,
          'succes',
          `Export ${format} — Filtres : ${filters}`
        );
        return next;
      });
    },
    [currentUser]
  );

  // --- OFFLINE SYNC ENGINE (R14) ---
  const syncOutbox = useCallback(() => {
    if (isOffline) return { synced: 0, conflicts: 0 };
    const pending = outbox.filter((o) => o.status === 'pending');
    if (pending.length === 0) {
      setLastSyncAt(new Date().toISOString());
      return { synced: 0, conflicts: 0 };
    }

    let synced = 0;
    const conflicts = 0;
    const now = new Date().toISOString();

    const prev = stateRef.current;
    const next: ParkStateSnapshot = {
      ...prev,
      counters: { ...prev.counters },
      visits: [...prev.visits],
      reservations: [...prev.reservations],
      payments: [...prev.payments],
      auditLogs: [...prev.auditLogs],
    };

    const updatedOps = outbox.map((op) => {
      if (op.status !== 'pending') return op;

      let serverRef = op.tempRef;
      if (op.opType === 'REGISTER_ENTRY' && op.tempRef.startsWith('TMP-')) {
        serverRef = nextCounterRef(next, 'VIS');
        next.visits = next.visits.map((v) =>
          v.clientOpId === op.clientOpId ? { ...v, ref: serverRef, isTemporary: false } : v
        );
      } else if (op.opType === 'CREATE_RESERVATION' && op.tempRef.startsWith('TMP-')) {
        serverRef = nextCounterRef(next, 'RES');
        next.reservations = next.reservations.map((r) =>
          r.ref === op.tempRef ? { ...r, ref: serverRef } : r
        );
      } else if (op.opType === 'RECORD_PAYMENT' && op.tempRef.startsWith('TMP-')) {
        serverRef = nextCounterRef(next, 'PAY');
        const recRef = nextCounterRef(next, 'REC');
        next.payments = next.payments.map((p) =>
          p.clientOpId === op.clientOpId
            ? { ...p, ref: serverRef, receiptRef: recRef, isTemporary: false }
            : p
        );
      }

      synced++;
      return {
        ...op,
        status: 'done' as const,
        serverRef,
        attempts: op.attempts + 1,
      };
    });

    appendAudit(
      next,
      currentUser,
      'SYNC_BATCH',
      'sync',
      `batch-${now.slice(11, 19)}`,
      'succes',
      `Synchronisation de ${synced} opération(s) hors ligne (${conflicts} conflit)`
    );

    setState(next);
    setOutbox(updatedOps);
    setLastSyncAt(now);
    return { synced, conflicts };
  }, [isOffline, outbox, currentUser]);

  const retrySyncOp = useCallback(
    (clientOpId: string): ActionResult => {
      if (isOffline) return { ok: false, message: 'Reconnectez-vous avant de synchroniser.' };
      const existing = outbox.find((o) => o.clientOpId === clientOpId);
      if (!existing) return { ok: false, message: 'Opération introuvable dans la file.' };
      setOutbox((prev) =>
        prev.map((o) =>
          o.clientOpId === clientOpId
            ? { ...o, status: 'pending', errorCode: undefined, errorMessage: undefined }
            : o
        )
      );
      return { ok: true, message: 'Opération remise en file — synchronisation automatique en cours.' };
    },
    [isOffline, outbox]
  );

  const forceSyncOp = useCallback(
    (clientOpId: string, reason: string): ActionResult => {
      if (!currentUser || !PERMISSIONS.canForceSyncConflict(currentUser)) {
        return { ok: false, message: 'Seul un responsable ou administrateur peut forcer un conflit.' };
      }
      if (reason.trim().length < 4) {
        return { ok: false, message: 'Motif obligatoire pour forcer la résolution.' };
      }
      setOutbox((prev) =>
        prev.map((o) =>
          o.clientOpId === clientOpId
            ? { ...o, status: 'done', resolutionNote: `Forcé par ${currentUser.fullName} : ${reason.trim()}` }
            : o
        )
      );
      setState((prev) => {
        const next = { ...prev, auditLogs: [...prev.auditLogs] };
        appendAudit(
          next,
          currentUser,
          'FORCE_SYNC_CONFLICT',
          'sync',
          clientOpId,
          'succes',
          'Conflit résolu en mode forcé',
          reason.trim()
        );
        return next;
      });
      return { ok: true, message: 'Conflit résolu et journalisé.' };
    },
    [currentUser]
  );

  const abandonSyncOp = useCallback(
    (clientOpId: string, reason: string): ActionResult => {
      if (reason.trim().length < 4) {
        return { ok: false, message: 'Motif obligatoire pour abandonner une opération.' };
      }
      setOutbox((prev) =>
        prev.map((o) =>
          o.clientOpId === clientOpId
            ? { ...o, status: 'abandoned', resolutionNote: `Abandonné : ${reason.trim()}` }
            : o
        )
      );
      setState((prev) => {
        const next = { ...prev, auditLogs: [...prev.auditLogs] };
        appendAudit(
          next,
          currentUser,
          'ABANDON_SYNC_OP',
          'sync',
          clientOpId,
          'succes',
          'Opération hors ligne abandonnée',
          reason.trim()
        );
        return next;
      });
      return { ok: true, message: 'Opération abandonnée et tracée dans le journal d’audit.' };
    },
    [currentUser]
  );

  const restoreBackup = useCallback(
    (rawJson: string): ActionResult => {
      if (isOffline) return { ok: false, message: 'Restauration interdite hors ligne.' };
      if (!currentUser || !PERMISSIONS.canManageSettingsAndPrices(currentUser)) {
        return { ok: false, message: 'Réservé aux administrateurs.' };
      }
      try {
        const parsed = JSON.parse(rawJson) as ParkStateSnapshot;
        if (
          !parsed ||
          !parsed.settings ||
          !Array.isArray(parsed.users) ||
          !Array.isArray(parsed.visits) ||
          !Array.isArray(parsed.payments)
        ) {
          return { ok: false, message: 'Fichier de sauvegarde invalide ou incomplet.' };
        }
        const restored: ParkStateSnapshot = {
          ...parsed,
          auditLogs: [...(parsed.auditLogs ?? [])],
        };
        appendAudit(
          restored,
          currentUser,
          'RESTORE_BACKUP',
          'system',
          'backup_json',
          'succes',
          `Sauvegarde restaurée (${restored.visits.length} visites, ${restored.payments.length} paiements)`
        );
        setState(restored);
        localStorage.setItem(STORAGE_KEY, JSON.stringify(restored));
        return {
          ok: true,
          message: `Sauvegarde restaurée (${restored.visits.length} visites, ${restored.payments.length} paiements).`,
        };
      } catch {
        return { ok: false, message: 'Impossible de lire ce fichier JSON.' };
      }
    },
    [currentUser, isOffline]
  );

  const resetLocalData = useCallback(async (): Promise<ActionResult> => {
    const fresh = createInitialSeedState();
    suppressCloudPushRef.current = true;
    setState(fresh);
    setOutbox([]);
    setScanHistory([]);
    setLastSyncAt(new Date().toISOString());
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(fresh));
      localStorage.removeItem(OUTBOX_KEY);
      localStorage.removeItem(SCANS_KEY);
    } catch {
      // ignore
    }
    if (authTokenRef.current && !isOffline) {
      try {
        const resp = await authFetch('/api/sync/supabase-push', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            snapshot: fresh,
            updatedBy: currentUser?.fullName ?? 'Super Administrateur',
          }),
        });
        if (resp.ok) {
          setLastCloudSyncAt(new Date().toISOString());
          return {
            ok: true,
            message: 'Base locale et cloud Supabase réinitialisées à zéro (compte Super Administrateur conservé).',
          };
        }
      } catch {
        // Local reset already succeeded
      }
    }
    return {
      ok: true,
      message: 'Base locale réinitialisée à zéro (compte Super Administrateur conservé).',
    };
  }, [authFetch, currentUser?.fullName, isOffline]);

  // --- PUBLIC ONLINE BOOKING (Section 3.4 — works without staff login) ---
  const submitPublicBooking = useCallback(
    (
      input: PublicBookingInput
    ): ActionResult<{ reservation: Reservation; ticket: Ticket; payment?: Payment }> => {
      if (!input.customerName.trim() || !input.customerPhone.trim()) {
        return { ok: false, message: 'Votre nom complet et téléphone sont obligatoires.' };
      }
      if (!input.customerEmail.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(input.customerEmail.trim())) {
        return { ok: false, message: 'Veuillez saisir une adresse e-mail valide pour recevoir votre billet QR.' };
      }
      if (input.persons <= 0 || !Number.isInteger(input.persons)) {
        return { ok: false, message: 'Le nombre de visiteurs doit être au moins 1.' };
      }
      if (!input.reservationDate) {
        return { ok: false, message: 'Veuillez choisir une date de visite.' };
      }
      if (input.items.length === 0) {
        return { ok: false, message: 'Sélectionnez au moins un billet ou une prestation.' };
      }

      const totalPeople = input.persons + Math.max(0, input.infantsUnder3 || 0);
      const bookedForDay = state.reservations
        .filter(
          (r) =>
            r.reservationDate === input.reservationDate &&
            !['annulee', 'non_honoree'].includes(r.status)
        )
        .reduce((sum, r) => sum + r.persons, 0);

      if (bookedForDay + totalPeople > state.settings.maxCapacity) {
        return {
          ok: false,
          code: 'CAPACITY_EXCEEDED',
          message: `Capacité atteinte pour le ${input.reservationDate}. Choisissez une autre date ou contactez le parc.`,
        };
      }

      const now = new Date().toISOString();
      const subtotalAmount = input.items.reduce((sum, item) => sum + item.lineTotal, 0);
      const depositPaid = Math.max(0, Math.min(subtotalAmount, Math.round(input.depositPaid || 0)));
      let createdReservation!: Reservation;
      let createdTicket!: Ticket;
      let createdPayment: Payment | undefined;

      setState((prev) => {
        const next: ParkStateSnapshot = {
          ...prev,
          counters: { ...prev.counters },
          customers: [...prev.customers],
          reservations: [...prev.reservations],
          tickets: [...prev.tickets],
          payments: [...prev.payments],
          notifications: [...prev.notifications],
          auditLogs: [...prev.auditLogs],
        };

        let customer = next.customers.find(
          (c) => c.phone.replace(/\s/g, '') === input.customerPhone.replace(/\s/g, '')
        );
        if (!customer) {
          customer = {
            id: generateUuid(),
            ref: nextCounterRef(next, 'CLI'),
            fullName: input.customerName.trim(),
            phone: input.customerPhone.trim(),
            email: input.customerEmail.trim(),
            organization: '',
            anonymizedAt: null,
            createdAt: now,
            createdBy: 'public_portal',
          };
          next.customers.unshift(customer);
        }

        const resRef = nextCounterRef(next, 'RES');
        const notesParts = [
          input.infantsUnder3 > 0
            ? `Inclut ${input.infantsUnder3} enfant(s) < 3 ans (gratuité appliquée)`
            : '',
          input.notes?.trim() ?? '',
        ].filter(Boolean);

        createdReservation = {
          id: generateUuid(),
          ref: resRef,
          customerId: customer.id,
          customerName: input.customerName.trim(),
          customerPhone: input.customerPhone.trim(),
          customerEmail: input.customerEmail.trim(),
          reservationDate: input.reservationDate,
          timeSlot: input.timeSlot,
          persons: totalPeople,
          status: depositPaid > 0 ? 'confirmee' : 'en_attente',
          source: 'en_ligne',
          items: input.items,
          subtotalAmount,
          discountType: input.infantsUnder3 > 0 ? 'gratuite_enfant' : 'aucune',
          discountPercent: 0,
          discountAmount: 0,
          discountReason:
            input.infantsUnder3 > 0 ? `${input.infantsUnder3} enfant(s) de moins de 3 ans gratuit(s)` : '',
          expectedAmount: subtotalAmount,
          depositExpected: Math.round(subtotalAmount * 0.3),
          notes: notesParts.join(' — '),
          createdBy: 'public_portal',
          createdByName: 'Portail en ligne',
          createdAt: now,
          updatedAt: now,
        };
        next.reservations.unshift(createdReservation);

        const tktRef = nextCounterRef(next, 'TKT');
        const primaryService = input.items[0];
        createdTicket = {
          id: generateUuid(),
          ref: tktRef,
          qrToken: generateOpaqueQrToken(),
          visitId: null,
          reservationId: createdReservation.id,
          serviceId: primaryService?.serviceId ?? null,
          serviceName:
            input.items.length > 1
              ? `${primaryService.serviceName} (+${input.items.length - 1})`
              : primaryService.serviceName,
          holderLabel: createdReservation.customerName,
          validDate: input.reservationDate,
          persons: totalPeople,
          personsUsed: 0,
          maxEntries: 1,
          entriesUsed: 0,
          status: 'valide',
          issuedBy: 'public_portal',
          issuedByName: 'Portail en ligne',
          issuedAt: now,
          printCount: 0,
        };
        next.tickets.unshift(createdTicket);

        if (depositPaid > 0) {
          const payRef = nextCounterRef(next, 'PAY');
          const recRef = nextCounterRef(next, 'REC');
          createdPayment = {
            id: generateUuid(),
            ref: payRef,
            receiptRef: recRef,
            reservationId: createdReservation.id,
            visitId: null,
            serviceId: null,
            linkedLabel: `${resRef} — ${createdReservation.customerName}`,
            cashSessionId: null,
            kind: 'encaissement',
            purpose: depositPaid >= subtotalAmount ? 'paiement_complet' : 'acompte',
            method: input.paymentMethod,
            amount: depositPaid,
            currency: next.settings.currency,
            providerReference: input.providerReference?.trim() || `WEB-${Date.now().toString().slice(-6)}`,
            status: 'valide',
            reversesPaymentId: null,
            reason: 'Paiement en ligne (portail public)',
            agentId: 'public_portal',
            agentName: 'Portail en ligne',
            requestedBy: null,
            requestedByName: null,
            approvedBy: null,
            approvedByName: null,
            approvedAt: null,
            paidAt: now,
          };
          next.payments.unshift(createdPayment);
        }

        pushNotification(
          next,
          ['reception', 'responsable', 'admin'],
          'reservation_a_traiter',
          `Nouvelle réservation en ligne (${resRef})`,
          `${createdReservation.customerName} — ${totalPeople} pers. le ${input.reservationDate} (${input.timeSlot}). Billet ${tktRef} généré.`,
          'reservation',
          resRef
        );

        appendAudit(
          next,
          null,
          'PUBLIC_ONLINE_BOOKING',
          'reservation',
          resRef,
          'succes',
          `Réservation publique ${resRef} + billet ${tktRef} (${totalPeople} pers., acompte ${formatCurrency(depositPaid, next.settings.currency)})`
        );

        return next;
      });

      return {
        ok: true,
        message: `Réservation ${createdReservation.ref} confirmée. Billet ${createdTicket.ref} prêt.`,
        data: { reservation: createdReservation, ticket: createdTicket, payment: createdPayment },
      };
    },
    [state.reservations, state.settings.maxCapacity]
  );

  // --- PHASE 5: RESTAURANT CONSUMPTION ATTACHED TO ACTIVE VISIT ---
  const addConsumptionToVisit = useCallback(
    (visitId: string, item: LineItem): ActionResult => {
      if (!currentUser || !PERMISSIONS.canAccessExtendedModules(currentUser)) {
        return { ok: false, message: 'Droits insuffisants pour ajouter une consommation.' };
      }
      const visit = state.visits.find((v) => v.id === visitId);
      if (!visit) return { ok: false, message: 'Visite introuvable.' };
      if (visit.status !== 'en_cours') {
        return { ok: false, message: 'Impossible d’ajouter une consommation à une visite clôturée.' };
      }
      if (item.quantity <= 0 || item.lineTotal < 0) {
        return { ok: false, message: 'Quantité ou montant invalide.' };
      }

      setState((prev) => {
        const next: ParkStateSnapshot = {
          ...prev,
          visits: prev.visits.map((v) => {
            if (v.id !== visitId) return v;
            const updatedItems = [...v.items, item];
            const newSubtotal = (v.subtotalAmount ?? v.expectedAmount) + item.lineTotal;
            const newExpected = Math.max(0, v.expectedAmount + item.lineTotal);
            return {
              ...v,
              items: updatedItems,
              subtotalAmount: newSubtotal,
              expectedAmount: newExpected,
            };
          }),
          auditLogs: [...prev.auditLogs],
        };
        appendAudit(
          next,
          currentUser,
          'ADD_VISIT_CONSUMPTION',
          'visit',
          visit.ref,
          'succes',
          `Consommation ajoutée : ${item.quantity} × ${item.serviceName} (+${formatCurrency(item.lineTotal, next.settings.currency)})`
        );
        return next;
      });

      return {
        ok: true,
        message: `${item.quantity} × ${item.serviceName} ajouté(s) à la fiche ${visit.ref}.`,
      };
    },
    [currentUser, state.visits]
  );

  // --- PHASE 5: SPACES & EVENTS BOOKINGS ---
  const createSpaceBooking = useCallback(
    (input: CreateSpaceBookingInput): ActionResult<SpaceBooking> => {
      if (!currentUser || !PERMISSIONS.canAccessExtendedModules(currentUser)) {
        return { ok: false, message: 'Droits insuffisants pour réserver un espace.' };
      }
      if (!input.spaceName.trim() || !input.eventTitle.trim() || !input.customerName.trim()) {
        return { ok: false, message: 'Espace, intitulé d’événement et client sont obligatoires.' };
      }
      const conflict = state.spaceBookings.find(
        (b) =>
          b.status !== 'annulee' &&
          b.date === input.date &&
          b.spaceName.toLowerCase() === input.spaceName.trim().toLowerCase() &&
          (b.timeSlot === input.timeSlot ||
            b.timeSlot === 'Journée entière' ||
            input.timeSlot === 'Journée entière')
      );
      if (conflict) {
        return {
          ok: false,
          code: 'SLOT_CONFLICT',
          message: `L’espace "${input.spaceName}" est déjà réservé le ${input.date} (${conflict.timeSlot} — ${conflict.ref}).`,
        };
      }

      const now = new Date().toISOString();
      let created!: SpaceBooking;
      setState((prev) => {
        const next: ParkStateSnapshot = {
          ...prev,
          counters: { ...prev.counters },
          spaceBookings: [...prev.spaceBookings],
          auditLogs: [...prev.auditLogs],
        };
        const ref = nextCounterRef(next, 'ESP');
        created = {
          id: generateUuid(),
          ref,
          spaceName: input.spaceName.trim(),
          spaceType: input.spaceType,
          eventTitle: input.eventTitle.trim(),
          customerName: input.customerName.trim(),
          customerPhone: input.customerPhone.trim(),
          date: input.date,
          timeSlot: input.timeSlot,
          guests: Math.max(1, input.guests),
          amount: Math.max(0, input.amount),
          status: 'confirmee',
          notes: input.notes?.trim() ?? '',
          createdBy: currentUser.fullName,
          createdAt: now,
        };
        next.spaceBookings.unshift(created);
        appendAudit(
          next,
          currentUser,
          'CREATE_SPACE_BOOKING',
          'space_booking',
          ref,
          'succes',
          `Espace ${created.spaceName} réservé le ${created.date} (${created.timeSlot}) pour ${created.eventTitle}`
        );
        return next;
      });
      return { ok: true, message: `Réservation espace ${created.ref} enregistrée.`, data: created };
    },
    [currentUser, state.spaceBookings]
  );

  const updateSpaceBookingStatus = useCallback(
    (bookingId: string, status: SpaceBooking['status']): ActionResult => {
      if (!currentUser || !PERMISSIONS.canAccessExtendedModules(currentUser)) {
        return { ok: false, message: 'Droits insuffisants.' };
      }
      const existing = state.spaceBookings.find((b) => b.id === bookingId);
      if (!existing) return { ok: false, message: 'Réservation espace introuvable.' };
      setState((prev) => {
        const next: ParkStateSnapshot = {
          ...prev,
          spaceBookings: prev.spaceBookings.map((b) => (b.id === bookingId ? { ...b, status } : b)),
          auditLogs: [...prev.auditLogs],
        };
        appendAudit(
          next,
          currentUser,
          'UPDATE_SPACE_BOOKING',
          'space_booking',
          existing.ref,
          'succes',
          `Statut espace modifié : ${existing.status} → ${status}`
        );
        return next;
      });
      return { ok: true, message: `Statut de ${existing.ref} mis à jour.` };
    },
    [currentUser, state.spaceBookings]
  );

  // --- PHASE 5: LODGE / ACCOMMODATION UNITS & BOOKINGS ---
  const createLodgeUnit = useCallback(
    (input: CreateLodgeUnitInput): ActionResult<import('../types/ecopark').LodgeUnit> => {
      if (!currentUser || !PERMISSIONS.canManageSettingsAndPrices(currentUser)) {
        return { ok: false, message: 'Seul un administrateur peut ajouter un hébergement.' };
      }
      if (!input.name.trim()) {
        return { ok: false, message: 'Le nom de l’hébergement est obligatoire.' };
      }
      if (input.capacity <= 0 || input.nightlyRate < 0) {
        return { ok: false, message: 'Capacité et tarif par nuit doivent être valides.' };
      }
      const codeNum = String(state.lodges.length + 1).padStart(2, '0');
      const unit: import('../types/ecopark').LodgeUnit = {
        id: `lodge-${generateUuid().slice(0, 8)}`,
        code: `LDG-${codeNum}`,
        name: input.name.trim(),
        capacity: Math.round(input.capacity),
        nightlyRate: Math.round(input.nightlyRate),
        amenities: input.amenities.trim(),
        isActive: true,
      };
      setState((prev) => {
        const next: ParkStateSnapshot = {
          ...prev,
          lodges: [...prev.lodges, unit],
          auditLogs: [...prev.auditLogs],
        };
        appendAudit(
          next,
          currentUser,
          'CREATE_LODGE_UNIT',
          'lodge',
          unit.code,
          'succes',
          `Ajout hébergement « ${unit.name} » (${unit.capacity} pers., ${unit.nightlyRate} FCFA/nuit)`
        );
        return next;
      });
      return { ok: true, message: `Hébergement « ${unit.name} » ajouté.`, data: unit };
    },
    [currentUser, state.lodges.length]
  );

  const createLodgeBooking = useCallback(
    (input: CreateLodgeBookingInput): ActionResult<LodgeBooking> => {
      if (!currentUser || !PERMISSIONS.canAccessExtendedModules(currentUser)) {
        return { ok: false, message: 'Droits insuffisants pour réserver un hébergement.' };
      }
      const lodge = state.lodges.find((l) => l.id === input.lodgeId && l.isActive);
      if (!lodge) return { ok: false, message: 'Hébergement introuvable.' };
      if (!input.guestName.trim()) return { ok: false, message: 'Le nom du client est obligatoire.' };
      if (!input.checkIn || !input.checkOut || input.checkOut <= input.checkIn) {
        return { ok: false, message: 'La date de départ doit être postérieure à la date d’arrivée.' };
      }
      if (input.guests <= 0 || input.guests > lodge.capacity) {
        return {
          ok: false,
          message: `Capacité maximale pour ${lodge.name} : ${lodge.capacity} personne(s).`,
        };
      }

      const overlap = state.lodgeBookings.find(
        (b) =>
          b.lodgeId === lodge.id &&
          b.status !== 'annulee' &&
          b.checkIn < input.checkOut &&
          b.checkOut > input.checkIn
      );
      if (overlap) {
        return {
          ok: false,
          code: 'LODGE_OVERBOOKED',
          message: `${lodge.name} est déjà occupé sur cette période (${overlap.checkIn} → ${overlap.checkOut}, réf. ${overlap.ref}).`,
        };
      }

      const nights = Math.max(
        1,
        Math.round(
          (new Date(`${input.checkOut}T12:00:00Z`).getTime() -
            new Date(`${input.checkIn}T12:00:00Z`).getTime()) /
            (24 * 3600 * 1000)
        )
      );
      const totalAmount = nights * lodge.nightlyRate;
      const now = new Date().toISOString();
      let created!: LodgeBooking;

      setState((prev) => {
        const next: ParkStateSnapshot = {
          ...prev,
          counters: { ...prev.counters },
          lodgeBookings: [...prev.lodgeBookings],
          auditLogs: [...prev.auditLogs],
        };
        const ref = nextCounterRef(next, 'HEB');
        created = {
          id: generateUuid(),
          ref,
          lodgeId: lodge.id,
          lodgeName: lodge.name,
          guestName: input.guestName.trim(),
          guestPhone: input.guestPhone.trim(),
          checkIn: input.checkIn,
          checkOut: input.checkOut,
          guests: input.guests,
          totalAmount,
          status: 'confirmee',
          notes: input.notes?.trim() ?? '',
          createdBy: currentUser.fullName,
          createdAt: now,
        };
        next.lodgeBookings.unshift(created);
        appendAudit(
          next,
          currentUser,
          'CREATE_LODGE_BOOKING',
          'lodge_booking',
          ref,
          'succes',
          `${lodge.name} réservé (${input.checkIn} → ${input.checkOut}, ${nights} nuit(s)) — ${created.guestName}`
        );
        return next;
      });
      return { ok: true, message: `Séjour ${created.ref} enregistré (${nights} nuit(s)).`, data: created };
    },
    [currentUser, state.lodges, state.lodgeBookings]
  );

  const updateLodgeBookingStatus = useCallback(
    (bookingId: string, status: LodgeBooking['status']): ActionResult => {
      if (!currentUser || !PERMISSIONS.canAccessExtendedModules(currentUser)) {
        return { ok: false, message: 'Droits insuffisants.' };
      }
      const existing = state.lodgeBookings.find((b) => b.id === bookingId);
      if (!existing) return { ok: false, message: 'Séjour introuvable.' };
      setState((prev) => {
        const next: ParkStateSnapshot = {
          ...prev,
          lodgeBookings: prev.lodgeBookings.map((b) => (b.id === bookingId ? { ...b, status } : b)),
          auditLogs: [...prev.auditLogs],
        };
        appendAudit(
          next,
          currentUser,
          'UPDATE_LODGE_BOOKING',
          'lodge_booking',
          existing.ref,
          'succes',
          `Statut hébergement modifié : ${existing.status} → ${status}`
        );
        return next;
      });
      return { ok: true, message: `Statut du séjour ${existing.ref} mis à jour.` };
    },
    [currentUser, state.lodgeBookings]
  );

  const replaceStateFromCloud = useCallback(
    (snapshot: ParkStateSnapshot): ActionResult => {
      if (!snapshot || !snapshot.settings || !Array.isArray(snapshot.users)) {
        return { ok: false, message: 'Données cloud invalides.' };
      }
      const normalized = normalizeSnapshot(snapshot);
      suppressCloudPushRef.current = true;
      setState(normalized);
      setCloudRevision(normalized.syncRevision ?? 0);
      const now = new Date().toISOString();
      setLastSyncAt(now);
      setLastCloudSyncAt(now);
      setCloudSyncStatus('synced');
      return { ok: true, message: 'État synchronisé depuis Supabase.' };
    },
    []
  );

  // Deterministic multi-device cloud merge sync (authenticated Bearer)
  const syncWithCloudNow = useCallback(
    async (mode: 'merge' | 'pull' = 'merge'): Promise<ActionResult> => {
      if (isOffline) {
        setCloudSyncStatus('offline');
        return { ok: false, message: 'Poste hors ligne : synchronisation Supabase en attente.' };
      }
      if (!authTokenRef.current) {
        return { ok: false, message: 'Session non authentifiée.' };
      }
      if (cloudSyncInFlightRef.current) {
        return { ok: true, message: 'Synchronisation déjà en cours.' };
      }

      cloudSyncInFlightRef.current = true;
      setCloudSyncStatus('syncing');
      try {
        if (mode === 'pull') {
          const resp = await authFetch('/api/sync/supabase-pull');
          const json = (await resp.json()) as {
            ok?: boolean;
            message?: string;
            snapshot?: ParkStateSnapshot | null;
            syncRevision?: number;
          };
          if (!resp.ok || !json.ok) {
            setCloudSyncStatus('error');
            return { ok: false, message: json.message || 'Impossible de lire depuis Supabase.' };
          }
          if (!json.snapshot) {
            setCloudSyncStatus('synced');
            return { ok: true, message: 'Aucune sauvegarde cloud trouvée dans Supabase.' };
          }
          const merged = normalizeSnapshot(mergeParkSnapshots(normalizeSnapshot(json.snapshot), stateRef.current));
          suppressCloudPushRef.current = true;
          setState(merged);
          setCloudRevision(json.syncRevision ?? merged.syncRevision ?? 0);
          const now = new Date().toISOString();
          setLastSyncAt(now);
          setLastCloudSyncAt(now);
          setCloudSyncStatus('synced');
          return { ok: true, message: 'Données fusionnées depuis Supabase.' };
        }

        const resp = await authFetch('/api/sync/supabase-merge', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ snapshot: sanitizeSnapshotForClient(stateRef.current) }),
        });
        const json = (await resp.json()) as {
          ok?: boolean;
          message?: string;
          snapshot?: ParkStateSnapshot;
          syncRevision?: number;
        };
        if (!resp.ok || !json.ok || !json.snapshot) {
          setCloudSyncStatus('error');
          return { ok: false, message: json.message || 'Échec de la synchronisation Supabase.' };
        }
        const merged = normalizeSnapshot(json.snapshot);
        suppressCloudPushRef.current = true;
        setState(merged);
        setCloudRevision(json.syncRevision ?? merged.syncRevision ?? 0);
        const now = new Date().toISOString();
        setLastSyncAt(now);
        setLastCloudSyncAt(now);
        setCloudSyncStatus('synced');
        return {
          ok: true,
          message: json.message || `Synchronisation multi-postes réussie (rév. #${merged.syncRevision ?? 1}).`,
        };
      } catch {
        setCloudSyncStatus('error');
        return { ok: false, message: 'Serveur de synchronisation Supabase inaccessible.' };
      } finally {
        cloudSyncInFlightRef.current = false;
      }
    },
    [isOffline, authFetch]
  );

  // Auto-sync offline outbox when returning online
  useEffect(() => {
    if (!isOffline && outbox.some((o) => o.status === 'pending')) {
      const timer = setTimeout(() => {
        syncOutbox();
      }, 600);
      return () => clearTimeout(timer);
    }
  }, [isOffline, outbox, syncOutbox]);

  // Automatic debounced multi-device merge push on local mutations
  useEffect(() => {
    if (isOffline) {
      setCloudSyncStatus('offline');
      return;
    }
    if (!authToken || !currentUserId) return;
    if (suppressCloudPushRef.current) {
      suppressCloudPushRef.current = false;
      return;
    }
    const timer = setTimeout(() => {
      void syncWithCloudNow('merge');
    }, 1500);
    return () => clearTimeout(timer);
  }, [state, isOffline, authToken, currentUserId, syncWithCloudNow]);

  // Automatic background multi-device sync every 12 seconds when tab is visible
  useEffect(() => {
    if (isOffline || !authToken || !currentUserId) return;
    const interval = setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
        void syncWithCloudNow('merge');
      }
    }, 12000);
    return () => clearInterval(interval);
  }, [isOffline, authToken, currentUserId, syncWithCloudNow]);

  // Helper unused import guard for getYmdFromIso
  void getYmdFromIso;

  const value: ParkStoreContextValue = {
    state,
    currentUser,
    isOffline,
    setSimulatedOffline,
    outbox,
    lastSyncAt,
    scanHistory,
    currentPresentCount,
    getVisitPresentCount,
    getVisitFinancials,
    getReservationFinancials,
    getCashSessionSummary,
    activeUserCashSession,
    unreadNotificationsCount,
    userNotifications,
    authToken,
    isRestoringSession,
    needsAdminBootstrap,
    authStatusChecked,
    cloudSyncStatus,
    cloudRevision,
    lastCloudSyncAt,
    authFetch,
    bootstrapAdmin,
    login,
    logout,
    requestPasswordReset,
    updateOwnProfile,
    registerEntry,
    registerExit,
    correctMovement,
    createReservation,
    transitionReservationStatus,
    convertReservationToVisit,
    issueTicket,
    reprintTicket,
    cancelTicket,
    validateTicket,
    openCashSession,
    closeCashSession,
    recordPayment,
    requestRefund,
    approveRefund,
    rejectRefund,
    cancelPayment,
    createStaffUser,
    updateStaffUser,
    resetStaffPassword,
    updateSettings,
    createService,
    updateService,
    anonymizeOldCustomers,
    restoreBackup,
    markNotificationRead,
    markAllNotificationsRead,
    recordAuditExport,
    submitPublicBooking,
    addConsumptionToVisit,
    createSpaceBooking,
    updateSpaceBookingStatus,
    createLodgeUnit,
    createLodgeBooking,
    updateLodgeBookingStatus,
    replaceStateFromCloud,
    syncWithCloudNow,
    syncOutbox,
    retrySyncOp,
    forceSyncOp,
    abandonSyncOp,
    resetLocalData,
  };

  return <ParkStoreContext.Provider value={value}>{children}</ParkStoreContext.Provider>;
}

export function useParkStore(): ParkStoreContextValue {
  const ctx = useContext(ParkStoreContext);
  if (!ctx) {
    throw new Error('useParkStore must be used within ParkStoreProvider');
  }
  return ctx;
}
