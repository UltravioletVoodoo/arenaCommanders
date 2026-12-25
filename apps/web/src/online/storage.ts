import type { MusterRoster } from '../muster/roster';
import type { OnlineRoomSave } from './room';

const DB_NAME = 'arena-commanders-online';
const STORE = 'rooms';
const DB_VERSION = 1;

export interface StoredOnlineRoom {
  readonly save: OnlineRoomSave;
  /** The uncommitted roster draft, so a refresh does not lose muster edits. */
  readonly draft?: MusterRoster;
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('Browser storage is unavailable'));
      return;
    }
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('Could not open browser storage'));
  });
}

async function withStore<T>(
  mode: IDBTransactionMode,
  operation: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  const db = await openDb();
  try {
    return await new Promise<T>((resolve, reject) => {
      const transaction = db.transaction(STORE, mode);
      const request = operation(transaction.objectStore(STORE));
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error ?? new Error('Browser storage request failed'));
      transaction.onerror = () => reject(transaction.error ?? new Error('Browser storage failed'));
    });
  } finally {
    db.close();
  }
}

/** Persist the seat key, signed log and unrevealed local choices in this browser. */
export async function saveOnlineRoom(entry: StoredOnlineRoom): Promise<boolean> {
  try {
    await withStore('readwrite', (store) => store.put(entry, entry.save.code));
    return true;
  } catch {
    return false;
  }
}

export async function loadOnlineRoom(code: string): Promise<StoredOnlineRoom | null> {
  try {
    const stored = await withStore<StoredOnlineRoom | undefined>('readonly', (store) => store.get(code));
    return stored ?? null;
  } catch {
    return null;
  }
}

export async function deleteOnlineRoom(code: string): Promise<void> {
  try {
    await withStore('readwrite', (store) => store.delete(code));
  } catch {
    // Storage is optional; the live room is already closed.
  }
}
