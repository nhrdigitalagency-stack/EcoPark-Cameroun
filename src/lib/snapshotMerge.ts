import type { ParkStateSnapshot } from '../data/seed';
import type {
  CashSession,
  Customer,
  LineItem,
  LodgeBooking,
  ParkNotification,
  Payment,
  Reservation,
  ServiceItem,
  SpaceBooking,
  StaffUser,
  Ticket,
  Visit,
} from '../types/ecopark';

const RESERVATION_RANK: Record<Reservation['status'], number> = {
  en_attente: 1,
  confirmee: 2,
  arrivee_enregistree: 3,
  terminee: 4,
  annulee: 4,
  non_honoree: 4,
};

const VISIT_RANK: Record<Visit['status'], number> = {
  en_cours: 1,
  terminee: 2,
  annulee: 2,
};

const TICKET_RANK: Record<Ticket['status'], number> = {
  valide: 1,
  utilise: 2,
  expire: 3,
  annule: 4,
};

const PAYMENT_RANK: Record<Payment['status'], number> = {
  en_attente_autorisation: 1,
  valide: 2,
  rejete: 2,
};

const SPACE_RANK: Record<SpaceBooking['status'], number> = {
  en_attente: 1,
  confirmee: 2,
  terminee: 3,
  annulee: 3,
};

const LODGE_RANK: Record<LodgeBooking['status'], number> = {
  en_attente: 1,
  confirmee: 2,
  en_sejour: 3,
  terminee: 4,
  annulee: 4,
};

export function stripUserSecrets(users: StaffUser[]): StaffUser[] {
  return users.map((u) => ({
    ...u,
    passwordHash: '',
  }));
}

export function sanitizeSnapshotForClient(snapshot: ParkStateSnapshot): ParkStateSnapshot {
  return {
    ...snapshot,
    users: stripUserSecrets(Array.isArray(snapshot.users) ? snapshot.users : []),
  };
}

function mergeById<T extends { id: string }>(
  baseList: T[],
  incomingList: T[],
  resolver: (a: T, b: T) => T
): T[] {
  const map = new Map<string, T>();
  for (const item of baseList) {
    if (item && item.id) map.set(item.id, item);
  }
  for (const item of incomingList) {
    if (!item || !item.id) continue;
    const existing = map.get(item.id);
    if (!existing) {
      map.set(item.id, item);
    } else {
      map.set(item.id, resolver(existing, item));
    }
  }
  return Array.from(map.values());
}

function newestIso(a?: string | null, b?: string | null): string | null {
  if (!a) return b ?? null;
  if (!b) return a;
  return a >= b ? a : b;
}

function mergeUsers(remote: StaffUser[], local: StaffUser[], preferLocalMetadata: boolean): StaffUser[] {
  return mergeById(remote, local, (r, l) => {
    const primary = preferLocalMetadata ? l : r;
    const secondary = preferLocalMetadata ? r : l;
    return {
      ...secondary,
      ...primary,
      passwordHash: '',
      lastSignInAt: newestIso(r.lastSignInAt, l.lastSignInAt),
    };
  }).map((u) => ({ ...u, passwordHash: '' }));
}

function mergeCustomers(remote: Customer[], local: Customer[]): Customer[] {
  return mergeById(remote, local, (r, l) => {
    const anonymizedAt = newestIso(r.anonymizedAt, l.anonymizedAt);
    const isAnon = Boolean(anonymizedAt);
    return {
      ...r,
      ...l,
      anonymizedAt,
      fullName: isAnon ? `Client anonymisé (${l.ref || r.ref})` : l.fullName || r.fullName,
      phone: isAnon ? '' : l.phone || r.phone,
      email: isAnon ? '' : l.email || r.email,
      organization: isAnon ? '' : l.organization || r.organization,
    };
  });
}

function mergeServices(remote: ServiceItem[], local: ServiceItem[], preferLocal: boolean): ServiceItem[] {
  return mergeById(remote, local, (r, l) => {
    if (l.updatedAt && r.updatedAt && l.updatedAt !== r.updatedAt) {
      return l.updatedAt > r.updatedAt ? { ...r, ...l } : { ...l, ...r };
    }
    return preferLocal ? { ...r, ...l } : { ...l, ...r };
  });
}

function mergeLineItems(remoteItems: LineItem[], localItems: LineItem[]): LineItem[] {
  const map = new Map<string, LineItem>();
  for (const item of remoteItems) {
    if (item && item.serviceId) map.set(item.serviceId, item);
  }
  for (const item of localItems) {
    if (!item || !item.serviceId) continue;
    const existing = map.get(item.serviceId);
    if (!existing) {
      map.set(item.serviceId, item);
    } else {
      map.set(item.serviceId, item.quantity >= existing.quantity ? item : existing);
    }
  }
  return Array.from(map.values());
}

function mergeVisits(remote: Visit[], local: Visit[]): Visit[] {
  return mergeById(remote, local, (r, l) => {
    const rRank = VISIT_RANK[r.status] ?? 1;
    const lRank = VISIT_RANK[l.status] ?? 1;
    const winner = lRank >= rRank ? l : r;
    const mergedItems = mergeLineItems(r.items ?? [], l.items ?? []);
    const subtotalAmount = mergedItems.reduce((sum, it) => sum + it.lineTotal, 0);
    const expectedAmount =
      mergedItems.length > Math.max(r.items?.length ?? 0, l.items?.length ?? 0)
        ? Math.max(0, subtotalAmount - (winner.discountAmount ?? 0))
        : Math.max(r.expectedAmount, l.expectedAmount);

    return {
      ...r,
      ...winner,
      items: mergedItems,
      subtotalAmount: Math.max(subtotalAmount, winner.subtotalAmount ?? 0),
      expectedAmount,
      exitedAt: newestIso(r.exitedAt, l.exitedAt),
      notes: l.notes && l.notes.length >= (r.notes?.length ?? 0) ? l.notes : r.notes,
    };
  }).sort((a, b) => (b.enteredAt || '').localeCompare(a.enteredAt || ''));
}

function mergeReservations(remote: Reservation[], local: Reservation[]): Reservation[] {
  return mergeById(remote, local, (r, l) => {
    const rRank = RESERVATION_RANK[r.status] ?? 1;
    const lRank = RESERVATION_RANK[l.status] ?? 1;
    const winner = lRank >= rRank ? l : r;
    return {
      ...r,
      ...winner,
      linkedVisitId: l.linkedVisitId || r.linkedVisitId || undefined,
      cancelReason: winner.cancelReason || l.cancelReason || r.cancelReason,
      updatedAt: newestIso(r.updatedAt, l.updatedAt) ?? winner.updatedAt,
    };
  }).sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
}

function mergeTickets(remote: Ticket[], local: Ticket[]): Ticket[] {
  return mergeById(remote, local, (r, l) => {
    const personsUsed = Math.max(r.personsUsed ?? 0, l.personsUsed ?? 0);
    const entriesUsed = Math.max(r.entriesUsed ?? 0, l.entriesUsed ?? 0);
    const printCount = Math.max(r.printCount ?? 1, l.printCount ?? 1);
    const rRank = TICKET_RANK[r.status] ?? 1;
    const lRank = TICKET_RANK[l.status] ?? 1;
    let status: Ticket['status'] = lRank >= rRank ? l.status : r.status;
    const maxPersons = Math.max(r.persons ?? 1, l.persons ?? 1);
    if (status !== 'annule' && status !== 'expire') {
      if (personsUsed >= maxPersons) status = 'utilise';
    }
    return {
      ...r,
      ...l,
      personsUsed,
      entriesUsed,
      printCount,
      status,
      visitId: l.visitId || r.visitId || null,
      reservationId: l.reservationId || r.reservationId || null,
      cancelledAt: newestIso(r.cancelledAt, l.cancelledAt) ?? undefined,
      cancelledBy: l.cancelledBy || r.cancelledBy || undefined,
      cancelReason: l.cancelReason || r.cancelReason || undefined,
    };
  }).sort((a, b) => (b.issuedAt || '').localeCompare(a.issuedAt || ''));
}

function mergePayments(remote: Payment[], local: Payment[]): Payment[] {
  return mergeById(remote, local, (r, l) => {
    const rRank = PAYMENT_RANK[r.status] ?? 1;
    const lRank = PAYMENT_RANK[l.status] ?? 1;
    const winner = lRank >= rRank ? l : r;
    return {
      ...r,
      ...winner,
      approvedBy: l.approvedBy || r.approvedBy || null,
      approvedByName: l.approvedByName || r.approvedByName || null,
      approvedAt: newestIso(r.approvedAt, l.approvedAt),
      reason: winner.reason || l.reason || r.reason || '',
    };
  }).sort((a, b) => (b.paidAt || '').localeCompare(a.paidAt || ''));
}

function mergeCashSessions(remote: CashSession[], local: CashSession[]): CashSession[] {
  return mergeById(remote, local, (r, l) => {
    if (r.status === 'cloturee' && l.status !== 'cloturee') return r;
    if (l.status === 'cloturee' && r.status !== 'cloturee') return l;
    return l.closedAt && (!r.closedAt || l.closedAt >= r.closedAt) ? l : r;
  }).sort((a, b) => (b.openedAt || '').localeCompare(a.openedAt || ''));
}

function mergeNotifications(remote: ParkNotification[], local: ParkNotification[]): ParkNotification[] {
  return mergeById(remote, local, (r, l) => ({
    ...r,
    ...l,
    isRead: Boolean(r.isRead || l.isRead),
  })).sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
}

/**
 * Deterministic multi-device merge between authoritative remote snapshot and a client snapshot.
 * Preserves append-only logs/movements, enforces monotonic ticket usage (R8) and counters,
 * and never reverts financial approvals, cash session closures, or anonymizations.
 */
export function mergeParkSnapshots(
  remote: ParkStateSnapshot | null,
  local: ParkStateSnapshot
): ParkStateSnapshot {
  if (!remote) {
    return sanitizeSnapshotForClient({
      ...local,
      syncRevision: (local.syncRevision ?? 0) + 1,
      updatedAt: new Date().toISOString(),
    });
  }

  const localNewer = (local.updatedAt ?? '') >= (remote.updatedAt ?? '');

  const mergedCounters: Record<string, number> = { ...(remote.counters ?? {}) };
  for (const [k, v] of Object.entries(local.counters ?? {})) {
    mergedCounters[k] = Math.max(mergedCounters[k] ?? 0, Number(v) || 0);
  }

  const movements = mergeById(remote.movements ?? [], local.movements ?? [], (r, _l) => r).sort(
    (a, b) => (b.occurredAt || '').localeCompare(a.occurredAt || '')
  );

  const auditLogs = mergeById(remote.auditLogs ?? [], local.auditLogs ?? [], (r, _l) => r)
    .sort((a, b) => (b.at || '').localeCompare(a.at || ''))
    .slice(0, 1500);

  const priceHistory = mergeById(remote.priceHistory ?? [], local.priceHistory ?? [], (r, _l) => r).sort(
    (a, b) => (b.changedAt || '').localeCompare(a.changedAt || '')
  );

  const spaceBookings = mergeById(remote.spaceBookings ?? [], local.spaceBookings ?? [], (r, l) =>
    (SPACE_RANK[l.status] ?? 1) >= (SPACE_RANK[r.status] ?? 1) ? l : r
  ).sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));

  const lodges = mergeById(remote.lodges ?? [], local.lodges ?? [], (r, l) =>
    localNewer ? { ...r, ...l } : { ...l, ...r }
  );

  const lodgeBookings = mergeById(remote.lodgeBookings ?? [], local.lodgeBookings ?? [], (r, l) =>
    (LODGE_RANK[l.status] ?? 1) >= (LODGE_RANK[r.status] ?? 1) ? l : r
  ).sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));

  const nextRevision = Math.max(remote.syncRevision ?? 0, local.syncRevision ?? 0) + 1;

  return {
    version: 5,
    syncRevision: nextRevision,
    updatedAt: new Date().toISOString(),
    settings: localNewer
      ? { ...remote.settings, ...local.settings }
      : { ...local.settings, ...remote.settings },
    users: mergeUsers(remote.users ?? [], local.users ?? [], localNewer),
    customers: mergeCustomers(remote.customers ?? [], local.customers ?? []),
    services: mergeServices(remote.services ?? [], local.services ?? [], localNewer),
    priceHistory,
    reservations: mergeReservations(remote.reservations ?? [], local.reservations ?? []),
    visits: mergeVisits(remote.visits ?? [], local.visits ?? []),
    movements,
    tickets: mergeTickets(remote.tickets ?? [], local.tickets ?? []),
    payments: mergePayments(remote.payments ?? [], local.payments ?? []),
    cashSessions: mergeCashSessions(remote.cashSessions ?? [], local.cashSessions ?? []),
    auditLogs,
    notifications: mergeNotifications(remote.notifications ?? [], local.notifications ?? []),
    spaceBookings,
    lodges,
    lodgeBookings,
    counters: mergedCounters,
  };
}
