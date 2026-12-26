import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  deleteOnlineRoom,
  loadOnlineRoom,
  saveOnlineRoom,
  type StoredOnlineRoom,
} from '../src/online/storage';

interface FakeControls {
  openError?: boolean;
  requestError?: boolean;
  requestErrorObject?: boolean;
  transactionError?: boolean;
  forceUpgrade?: boolean;
}

class FakeRequest<T> {
  result?: T;
  error?: unknown;
  onsuccess?: () => void;
  onerror?: () => void;
  onupgradeneeded?: () => void;
}

function installFakeIndexedDB(controls: FakeControls = {}) {
  const stores = new Map<string, Map<string, unknown>>();
  let opened = 0;

  const makeRequest = <T>(run: () => T, onError?: () => void) => {
    const request = new FakeRequest<T>();
    queueMicrotask(() => {
      if (controls.requestError) {
        request.error = controls.requestErrorObject === false ? undefined : new Error('request failed');
        request.onerror?.();
        onError?.();
        return;
      }
      request.result = run();
      request.onsuccess?.();
    });
    return request;
  };

  const db = (name: string) => {
    const data = stores.get(name) ?? new Map<string, unknown>();
    stores.set(name, data);
    return {
      close: vi.fn(),
      objectStoreNames: { contains: (storeName: string) => data.has(`store:${storeName}`) },
      createObjectStore: (storeName: string) => {
        data.set(`store:${storeName}`, new Map<string, unknown>());
      },
      transaction: (storeName: string) => {
        const tx: {
          error?: unknown;
          onerror?: () => void;
          objectStore: (name: string) => unknown;
        } = {
          error: new Error('transaction failed'),
          objectStore: (name: string) => {
            const store = data.get(`store:${name}`) as Map<string, unknown>;
            return {
              put: (value: unknown, key: string) =>
                makeRequest(() => {
                  store.set(key, value);
                  return key;
                }),
              get: (key: string) => makeRequest(() => store.get(key)),
              delete: (key: string) =>
                makeRequest(() => {
                  store.delete(key);
                  return undefined;
                }),
            };
          },
        };
        if (controls.transactionError) {
          queueMicrotask(() => tx.onerror?.());
        }
        return tx;
      },
    };
  };

  return {
    open: (name: string) => {
      const request = new FakeRequest<ReturnType<typeof db>>();
      opened += 1;
      queueMicrotask(() => {
        if (controls.openError) {
          request.error = new Error('open failed');
          request.onerror?.();
          return;
        }
        request.result = db(name);
        if (opened === 1 || controls.forceUpgrade) request.onupgradeneeded?.();
        request.onsuccess?.();
      });
      return request;
    },
  };
}

const entry: StoredOnlineRoom = {
  save: {
    code: 'ABCDE-FGHJK-MNPQR-STVWX',
    role: 'host',
  } as unknown as StoredOnlineRoom['save'],
  draft: { soldiers: [] },
};

describe('online IndexedDB storage', () => {
  let original: unknown;

  beforeEach(() => {
    original = (globalThis as { indexedDB?: unknown }).indexedDB;
  });

  afterEach(() => {
    vi.stubGlobal('indexedDB', original);
  });

  it('saves, loads and deletes a room entry', async () => {
    vi.stubGlobal('indexedDB', installFakeIndexedDB());
    expect(await saveOnlineRoom(entry)).toBe(true);
    expect(await loadOnlineRoom(entry.save.code)).toEqual(entry);
    expect(await loadOnlineRoom('missing')).toBeNull();
    await deleteOnlineRoom(entry.save.code);
    expect(await loadOnlineRoom(entry.save.code)).toBeNull();
    // Opening the existing store again skips creation.
    expect(await saveOnlineRoom(entry)).toBe(true);
  });

  it('handles browsers without IndexedDB', async () => {
    vi.stubGlobal('indexedDB', undefined);
    expect(await saveOnlineRoom(entry)).toBe(false);
    expect(await loadOnlineRoom(entry.save.code)).toBeNull();
    await expect(deleteOnlineRoom(entry.save.code)).resolves.toBeUndefined();
  });

  it('returns failure results when opening the database fails', async () => {
    vi.stubGlobal('indexedDB', installFakeIndexedDB({ openError: true }));
    expect(await saveOnlineRoom(entry)).toBe(false);
    expect(await loadOnlineRoom(entry.save.code)).toBeNull();
    await expect(deleteOnlineRoom(entry.save.code)).resolves.toBeUndefined();
  });

  it('returns failure results when a request fails with or without an error object', async () => {
    vi.stubGlobal('indexedDB', installFakeIndexedDB({ requestError: true }));
    expect(await saveOnlineRoom(entry)).toBe(false);
    expect(await loadOnlineRoom(entry.save.code)).toBeNull();
    await expect(deleteOnlineRoom(entry.save.code)).resolves.toBeUndefined();

    vi.stubGlobal('indexedDB', installFakeIndexedDB({ requestError: true, requestErrorObject: false }));
    expect(await saveOnlineRoom(entry)).toBe(false);
    expect(await loadOnlineRoom(entry.save.code)).toBeNull();
  });

  it('reports transaction failures and ignores failures while deleting', async () => {
    vi.stubGlobal('indexedDB', installFakeIndexedDB({ transactionError: true }));
    expect(await saveOnlineRoom(entry)).toBe(false);
    expect(await loadOnlineRoom(entry.save.code)).toBeNull();
    await expect(deleteOnlineRoom(entry.save.code)).resolves.toBeUndefined();
  });

  it('handles an upgrade callback even when the store already exists', async () => {
    vi.stubGlobal('indexedDB', installFakeIndexedDB({ forceUpgrade: true }));
    expect(await saveOnlineRoom(entry)).toBe(true);
    expect(await loadOnlineRoom(entry.save.code)).toEqual(entry);
  });
});
