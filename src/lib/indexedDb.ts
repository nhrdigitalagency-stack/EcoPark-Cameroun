import { openDB, type IDBPDatabase } from 'idb';
import type { ParkStateSnapshot } from '../data/seed';
import type { ScanRecord, SyncOperation, Ticket } from '../types/ecopark';

const DB_NAME = 'ecopark_cm_offline_db';
const DB_VERSION = 1;

interface EcoParkOfflineDB {
  kv: {
    key: string;
    value: {
      key: string;
      data: unknown;
      updatedAt: string;
    };
  };
  outbox: {
    key: string;
    value: SyncOperation;
  };
  tickets_cache: {
    key: string;
    value: Ticket;
  };
  scans: {
    key: string;
    value: ScanRecord;
  };
}

let dbPromise: Promise<IDBPDatabase<EcoParkOfflineDB>> | null = null;

function getDb(): Promise<IDBPDatabase<EcoParkOfflineDB>> | null {
  if (typeof indexedDB === 'undefined') return null;
  if (!dbPromise) {
    dbPromise = openDB<EcoParkOfflineDB>(DB_NAME, DB_VERSION, {
      upgrade(db) {
        if (!db.objectStoreNames.contains('kv')) {
          db.createObjectStore('kv', { keyPath: 'key' });
        }
        if (!db.objectStoreNames.contains('outbox')) {
          db.createObjectStore('outbox', { keyPath: 'clientOpId' });
        }
        if (!db.objectStoreNames.contains('tickets_cache')) {
          db.createObjectStore('tickets_cache', { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains('scans')) {
          db.createObjectStore('scans', { keyPath: 'id' });
        }
      },
    });
  }
  return dbPromise;
}

export async function idbSaveState(snapshot: ParkStateSnapshot): Promise<void> {
  try {
    const db = await getDb();
    if (!db) return;
    await db.put('kv', {
      key: 'park_state_v3',
      data: snapshot,
      updatedAt: new Date().toISOString(),
    });
    // Also index today's tickets into dedicated tickets_cache store for rapid offline QR control
    const tx = db.transaction('tickets_cache', 'readwrite');
    await tx.store.clear();
    for (const ticket of snapshot.tickets) {
      await tx.store.put(ticket);
    }
    await tx.done;
  } catch {
    // Graceful fallback if IndexedDB is blocked in private mode
  }
}

export async function idbLoadState(): Promise<ParkStateSnapshot | null> {
  try {
    const db = await getDb();
    if (!db) return null;
    const rec = await db.get('kv', 'park_state_v3');
    if (rec && rec.data) {
      return rec.data as ParkStateSnapshot;
    }
    return null;
  } catch {
    return null;
  }
}

export async function idbSaveOutbox(ops: SyncOperation[]): Promise<void> {
  try {
    const db = await getDb();
    if (!db) return;
    const tx = db.transaction('outbox', 'readwrite');
    await tx.store.clear();
    for (const op of ops) {
      await tx.store.put(op);
    }
    await tx.done;
  } catch {
    // ignore
  }
}

export async function idbLoadOutbox(): Promise<SyncOperation[] | null> {
  try {
    const db = await getDb();
    if (!db) return null;
    const items = await db.getAll('outbox');
    return items.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  } catch {
    return null;
  }
}

export async function idbSaveScans(scans: ScanRecord[]): Promise<void> {
  try {
    const db = await getDb();
    if (!db) return;
    const tx = db.transaction('scans', 'readwrite');
    await tx.store.clear();
    for (const scan of scans) {
      await tx.store.put(scan);
    }
    await tx.done;
  } catch {
    // ignore
  }
}

export async function idbGetStorageStats(): Promise<{
  available: boolean;
  cachedTickets: number;
  queuedOps: number;
  lastSavedAt: string | null;
}> {
  try {
    const db = await getDb();
    if (!db) return { available: false, cachedTickets: 0, queuedOps: 0, lastSavedAt: null };
    const [ticketsCount, outboxCount, kvRec] = await Promise.all([
      db.count('tickets_cache'),
      db.count('outbox'),
      db.get('kv', 'park_state_v3'),
    ]);
    return {
      available: true,
      cachedTickets: ticketsCount,
      queuedOps: outboxCount,
      lastSavedAt: kvRec?.updatedAt ?? null,
    };
  } catch {
    return { available: false, cachedTickets: 0, queuedOps: 0, lastSavedAt: null };
  }
}
