/**
 * IndexedDB persistence for recent FileSystemDirectoryHandle entries.
 * All operations fail gracefully if IndexedDB is unavailable.
 */

const DB_NAME = 'local-explorer-db';
const DB_VERSION = 1;
const STORE_RECENT = 'recentFolders';
const MAX_RECENT = 6;

function openDb() {
  return new Promise((resolve, reject) => {
    if (!('indexedDB' in window)) {
      reject(new Error('IndexedDB is not supported in this browser.'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_RECENT)) {
        db.createObjectStore(STORE_RECENT, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Failed to open IndexedDB.'));
  });
}

export async function getRecentHandles() {
  try {
    const db = await openDb();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_RECENT, 'readonly');
      const store = tx.objectStore(STORE_RECENT);
      const req = store.getAll();
      req.onsuccess = () => {
        const list = (req.result || []).sort((a, b) => (b.lastOpened || 0) - (a.lastOpened || 0));
        resolve(list);
      };
      req.onerror = () => reject(req.error);
    });
  } catch {
    return [];
  }
}

export async function saveRecentHandle(handle) {
  if (!handle) return;
  try {
    const existing = await getRecentHandles();
    let matchedId = null;
    for (const item of existing) {
      try {
        if (item.handle && await item.handle.isSameEntry(handle)) {
          matchedId = item.id;
          break;
        }
      } catch {
        // Ignore stale or incomparable handle
      }
    }

    const record = {
      id: matchedId || `dir_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
      name: handle.name,
      handle,
      lastOpened: Date.now()
    };

    const db = await openDb();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_RECENT, 'readwrite');
      const store = tx.objectStore(STORE_RECENT);
      store.put(record);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });

    // Prune older entries beyond MAX_RECENT
    const updated = await getRecentHandles();
    if (updated.length > MAX_RECENT) {
      const toDelete = updated.slice(MAX_RECENT);
      const dbPrune = await openDb();
      await new Promise((resolve) => {
        const tx = dbPrune.transaction(STORE_RECENT, 'readwrite');
        const store = tx.objectStore(STORE_RECENT);
        for (const item of toDelete) {
          store.delete(item.id);
        }
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      });
    }
  } catch {
    // Non-critical if IndexedDB cannot store handles
  }
}

export async function removeRecentHandle(id) {
  try {
    const db = await openDb();
    await new Promise((resolve) => {
      const tx = db.transaction(STORE_RECENT, 'readwrite');
      tx.objectStore(STORE_RECENT).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    // Ignore
  }
}

export async function clearRecentHandles() {
  try {
    const db = await openDb();
    await new Promise((resolve) => {
      const tx = db.transaction(STORE_RECENT, 'readwrite');
      tx.objectStore(STORE_RECENT).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    // Ignore
  }
}
