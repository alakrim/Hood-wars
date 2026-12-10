/**
 * B8 · Campaign persistence (IndexedDB with automatic localStorage / in-memory fallback).
 * Zero external dependencies; safe across iOS Safari, Android Chrome, private browsing, and headless tests.
 */

import type { ArsenalState } from '../sim/strategic/arsenal';
import type { MorroState } from '../sim/strategic/types';

export const SAVE_VERSION = 1;
const DB_NAME = 'vulgo-campaigns';
const STORE_NAME = 'saves';
const LS_PREFIX = 'vulgo.save.';

export interface CampaignSave {
  version: number;
  slot: string;
  savedAt: number;
  morro: MorroState;
  arsenal: ArsenalState;
  /** Optional persistent HeroRoster from B3 (typed flexibly so B3 & B8 stay decoupled). */
  heroes?: Record<string, unknown>;
  /** C2: a Confronto the player went into live and hasn't finished. On load it is fought out without them. */
  liveConfronto?: string;
}

export interface SaveSummary {
  slot: string;
  savedAt: number;
  day: number;
  turn: number;
  tod: MorroState['tod'];
  bondeSectors: number;
  /** Every sector on the save's morro (12 on the Ladeira Torta, 33 on the Complexo). */
  totalSectors: number;
}

/** Minimal key-value store abstraction (injectable for deterministic unit tests). */
export interface KVStore {
  get(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<void>;
  del(key: string): Promise<void>;
  keys(): Promise<string[]>;
}

function openIdb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) db.createObjectStore(STORE_NAME);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('indexedDB open failed'));
  });
}

function createIdbStore(): KVStore {
  let dbPromise: Promise<IDBDatabase> | null = null;
  const getDb = () => (dbPromise ??= openIdb());

  const run = <T>(mode: IDBTransactionMode, fn: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> =>
    getDb().then(
      (db) =>
        new Promise<T>((resolve, reject) => {
          const tx = db.transaction(STORE_NAME, mode);
          const req = fn(tx.objectStore(STORE_NAME));
          req.onsuccess = () => resolve(req.result);
          req.onerror = () => reject(req.error ?? new Error('indexedDB op failed'));
        }),
    );

  return {
    async get(key) {
      const val = await run<unknown>('readonly', (s) => s.get(key));
      return typeof val === 'string' ? val : null;
    },
    async set(key, value) {
      await run('readwrite', (s) => s.put(value, key));
    },
    async del(key) {
      await run('readwrite', (s) => s.delete(key));
    },
    async keys() {
      const raw = await run<IDBValidKey[]>('readonly', (s) => s.getAllKeys());
      return raw.map((k) => String(k));
    },
  };
}

function createLocalStorageStore(): KVStore | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    const probe = '__vulgo_probe__';
    localStorage.setItem(probe, '1');
    localStorage.removeItem(probe);
    return {
      async get(key) {
        return localStorage.getItem(LS_PREFIX + key);
      },
      async set(key, value) {
        localStorage.setItem(LS_PREFIX + key, value);
      },
      async del(key) {
        localStorage.removeItem(LS_PREFIX + key);
      },
      async keys() {
        const out: string[] = [];
        for (let i = 0; i < localStorage.length; i++) {
          const k = localStorage.key(i);
          if (k && k.startsWith(LS_PREFIX)) out.push(k.slice(LS_PREFIX.length));
        }
        return out;
      },
    };
  } catch {
    return null;
  }
}

export function createMemoryStore(): KVStore {
  const map = new Map<string, string>();
  return {
    async get(key) {
      return map.get(key) ?? null;
    },
    async set(key, value) {
      map.set(key, value);
    },
    async del(key) {
      map.delete(key);
    },
    async keys() {
      return [...map.keys()];
    },
  };
}

let cachedDefaultStore: KVStore | null = null;

function defaultStore(): KVStore {
  if (cachedDefaultStore) return cachedDefaultStore;
  if (typeof indexedDB !== 'undefined') {
    const idb = createIdbStore();
    const fallback = createLocalStorageStore() ?? createMemoryStore();
    // Resilient proxy: falls back cleanly if browser blocks IDB in private mode.
    cachedDefaultStore = {
      get: (k) => idb.get(k).catch(() => fallback.get(k)),
      set: (k, v) => idb.set(k, v).catch(() => fallback.set(k, v)),
      del: (k) => idb.del(k).catch(() => fallback.del(k)),
      keys: () => idb.keys().catch(() => fallback.keys()),
    };
    return cachedDefaultStore;
  }
  cachedDefaultStore = createLocalStorageStore() ?? createMemoryStore();
  return cachedDefaultStore;
}

export function summarizeSave(save: CampaignSave): SaveSummary {
  const sectors = Object.values(save.morro.sectors);
  return {
    slot: save.slot,
    savedAt: save.savedAt,
    day: save.morro.day,
    turn: save.morro.turn,
    tod: save.morro.tod,
    bondeSectors: sectors.filter((s) => s.owner === 'bonde').length,
    totalSectors: sectors.length,
  };
}

export async function saveCampaign(
  slot: string,
  payload: Omit<CampaignSave, 'version' | 'slot' | 'savedAt'> & { savedAt?: number },
  store: KVStore = defaultStore(),
): Promise<CampaignSave> {
  const record: CampaignSave = {
    version: SAVE_VERSION,
    slot,
    savedAt: payload.savedAt ?? Date.now(),
    morro: payload.morro,
    arsenal: payload.arsenal,
    heroes: payload.heroes,
  };
  if (payload.liveConfronto) record.liveConfronto = payload.liveConfronto;
  await store.set(slot, JSON.stringify(record));
  return record;
}

/** Copy one slot onto another (manual save slots ⇄ the autosave). Returns false when the source is empty. */
export async function copyCampaignSave(from: string, to: string, store: KVStore = defaultStore()): Promise<boolean> {
  const save = await loadCampaign(from, store);
  if (!save) return false;
  await store.set(to, JSON.stringify({ ...save, slot: to }));
  return true;
}

export async function loadCampaign(slot: string, store: KVStore = defaultStore()): Promise<CampaignSave | null> {
  const raw = await store.get(slot);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<CampaignSave>;
    if (parsed.version !== SAVE_VERSION || !parsed.morro || !parsed.arsenal) return null;
    return parsed as CampaignSave;
  } catch {
    return null;
  }
}

export async function listCampaignSaves(store: KVStore = defaultStore()): Promise<SaveSummary[]> {
  const allKeys = await store.keys();
  const summaries: SaveSummary[] = [];
  for (const k of allKeys) {
    const save = await loadCampaign(k, store);
    if (save) summaries.push(summarizeSave(save));
  }
  return summaries.sort((a, b) => b.savedAt - a.savedAt);
}

export async function deleteCampaignSave(slot: string, store: KVStore = defaultStore()): Promise<void> {
  await store.del(slot);
}
