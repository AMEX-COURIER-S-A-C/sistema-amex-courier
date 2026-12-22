/**
 * IndexedDB Persistence for DNI Matrix Express
 * Allows storing hundreds of high-res photos without localStorage limits.
 */

export interface DniSlotData {
  id: number;
  anverso?: string | null;
  reverso?: string | null;
  hasAnverso?: boolean;
  hasReverso?: boolean;
  anversoKey?: string | null;
  reversoKey?: string | null;
  label?: string;
  dni?: string;
  clienteId?: string;
  paqueteId?: string;
  anversoRotation?: number;
  reversoRotation?: number;
  updatedAt?: number;
}

function needsImagePreservation(slot: DniSlotData): boolean {
  return Boolean(
    (slot.hasAnverso && slot.anverso === undefined) ||
      (slot.hasReverso && slot.reverso === undefined)
  );
}

function mergeSlotWithExistingImages(
  incoming: DniSlotData,
  existing?: DniSlotData | null,
  timestamp = Date.now()
): DniSlotData {
  const anverso =
    incoming.anverso === undefined && incoming.hasAnverso && existing?.anverso
      ? existing.anverso
      : (incoming.anverso ?? null);
  const reverso =
    incoming.reverso === undefined && incoming.hasReverso && existing?.reverso
      ? existing.reverso
      : (incoming.reverso ?? null);
  const anversoKey =
    incoming.anverso === undefined && incoming.hasAnverso && existing?.anversoKey
      ? existing.anversoKey
      : (incoming.anversoKey ?? null);
  const reversoKey =
    incoming.reverso === undefined && incoming.hasReverso && existing?.reversoKey
      ? existing.reversoKey
      : (incoming.reversoKey ?? null);

  return {
    ...incoming,
    anverso,
    reverso,
    anversoKey,
    reversoKey,
    hasAnverso: Boolean(anverso),
    hasReverso: Boolean(reverso),
    updatedAt: incoming.updatedAt || timestamp,
  };
}

export interface DniLocalStorageStats {
  usageBytes: number | null;
  quotaBytes: number | null;
  persisted: boolean;
}

const DB_NAME = 'DniMatrixExpressDB';
const DB_VERSION = 1;
const STORE_SLOTS = 'slots';
const STORE_SETTINGS = 'settings';

class DniMatrixDB {
  private dbInstance: IDBDatabase | null = null;
  private persistenceRequested = false;

  async requestPersistentStorage(): Promise<boolean> {
    if (typeof navigator === 'undefined' || !navigator.storage) {
      return false;
    }
    try {
      const alreadyPersisted =
        typeof navigator.storage.persisted === 'function'
          ? await navigator.storage.persisted()
          : false;
      if (alreadyPersisted) return true;
      if (typeof navigator.storage.persist === 'function') {
        return await navigator.storage.persist();
      }
      return false;
    } catch {
      return false;
    }
  }

  async open(): Promise<IDBDatabase> {
    if (typeof window === 'undefined') {
      throw new Error('IndexedDB is only available in the browser.');
    }
    if (this.dbInstance) return this.dbInstance;

    if (!this.persistenceRequested) {
      this.persistenceRequested = true;
      void this.requestPersistentStorage();
    }

    return new Promise((resolve, reject) => {
      const request = indexedDB.open(DB_NAME, DB_VERSION);

      request.onupgradeneeded = (e) => {
        const db = (e.target as IDBOpenDBRequest).result;
        if (!db.objectStoreNames.contains(STORE_SLOTS)) {
          db.createObjectStore(STORE_SLOTS, { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains(STORE_SETTINGS)) {
          db.createObjectStore(STORE_SETTINGS, { keyPath: 'key' });
        }
      };

      request.onsuccess = (e) => {
        this.dbInstance = (e.target as IDBOpenDBRequest).result;
        resolve(this.dbInstance);
      };

      request.onerror = () => reject(request.error);
    });
  }

  async saveSlot(slot: DniSlotData): Promise<boolean> {
    try {
      const db = await this.open();
      return new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_SLOTS, 'readwrite');
        const store = tx.objectStore(STORE_SLOTS);
        const now = Date.now();
        if (needsImagePreservation(slot)) {
          const getReq = store.get(slot.id);
          getReq.onsuccess = () => {
            const existing = (getReq.result as DniSlotData | undefined) || null;
            store.put(mergeSlotWithExistingImages(slot, existing, now));
          };
          getReq.onerror = () => reject(getReq.error);
        } else {
          store.put(mergeSlotWithExistingImages(slot, null, now));
        }
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => reject(tx.error);
        tx.onabort = () => reject(tx.error || new Error('IndexedDB transaction aborted'));
      });
    } catch (e) {
      console.error('Error saving slot to IndexedDB:', e);
      return false;
    }
  }

  /**
   * Guarda múltiples cupos dentro de una sola transacción IndexedDB (mucho más rápido
   * que ejecutar N transacciones individuales) preservando imágenes evictadas de RAM.
   */
  async saveSlotsBatch(slots: DniSlotData[]): Promise<boolean> {
    if (slots.length === 0) return true;
    try {
      const db = await this.open();
      return new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_SLOTS, 'readwrite');
        const store = tx.objectStore(STORE_SLOTS);
        const now = Date.now();
        for (const slot of slots) {
          if (needsImagePreservation(slot)) {
            const getReq = store.get(slot.id);
            getReq.onsuccess = () => {
              const existing = (getReq.result as DniSlotData | undefined) || null;
              store.put(mergeSlotWithExistingImages(slot, existing, now));
            };
          } else {
            store.put(mergeSlotWithExistingImages(slot, null, now));
          }
        }
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => reject(tx.error);
        tx.onabort = () => reject(tx.error || new Error('IndexedDB batch transaction aborted'));
      });
    } catch (e) {
      console.error('Error saving slots batch to IndexedDB:', e);
      return false;
    }
  }

  /**
   * Reemplaza atómicamente todos los cupos del lote dentro de una única transacción.
   * Si ocurre un error a mitad del proceso, IndexedDB revierte automáticamente sin perder datos.
   */
  async replaceAllSlots(slots: DniSlotData[]): Promise<boolean> {
    try {
      const db = await this.open();
      return new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_SLOTS, 'readwrite');
        const store = tx.objectStore(STORE_SLOTS);
        store.clear();
        const now = Date.now();
        for (const slot of slots) {
          store.put({ ...slot, updatedAt: slot.updatedAt || now });
        }
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => reject(tx.error);
        tx.onabort = () => reject(tx.error || new Error('IndexedDB replace transaction aborted'));
      });
    } catch (e) {
      console.error('Error replacing slots in IndexedDB:', e);
      return false;
    }
  }

  async getStorageStats(): Promise<DniLocalStorageStats> {
    if (typeof navigator === 'undefined' || !navigator.storage) {
      return { usageBytes: null, quotaBytes: null, persisted: false };
    }
    try {
      const [estimate, persisted] = await Promise.all([
        typeof navigator.storage.estimate === 'function'
          ? navigator.storage.estimate()
          : Promise.resolve(null),
        typeof navigator.storage.persisted === 'function'
          ? navigator.storage.persisted()
          : Promise.resolve(false),
      ]);
      return {
        usageBytes: typeof estimate?.usage === 'number' ? estimate.usage : null,
        quotaBytes: typeof estimate?.quota === 'number' ? estimate.quota : null,
        persisted: Boolean(persisted),
      };
    } catch {
      return { usageBytes: null, quotaBytes: null, persisted: false };
    }
  }

  async loadSlot(id: number): Promise<DniSlotData | null> {
    try {
      const db = await this.open();
      return new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_SLOTS, 'readonly');
        const store = tx.objectStore(STORE_SLOTS);
        const req = store.get(id);
        req.onsuccess = () => resolve((req.result as DniSlotData | undefined) || null);
        req.onerror = () => reject(req.error);
      });
    } catch (e) {
      console.error('Error loading single slot from IndexedDB:', e);
      return null;
    }
  }

  async loadAllSlots(): Promise<DniSlotData[]> {
    try {
      const db = await this.open();
      return new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_SLOTS, 'readonly');
        const store = tx.objectStore(STORE_SLOTS);
        const req = store.getAll();
        req.onsuccess = () => resolve((req.result as DniSlotData[]) || []);
        req.onerror = () => reject(req.error);
      });
    } catch (e) {
      console.error('Error loading slots from IndexedDB:', e);
      return [];
    }
  }

  async clearAllSlots(): Promise<boolean> {
    try {
      const db = await this.open();
      return new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_SLOTS, 'readwrite');
        const store = tx.objectStore(STORE_SLOTS);
        const req = store.clear();
        req.onsuccess = () => resolve(true);
        req.onerror = () => reject(req.error);
      });
    } catch (e) {
      console.error('Error clearing slots in IndexedDB:', e);
      return false;
    }
  }

  async deleteSlot(id: number): Promise<boolean> {
    try {
      const db = await this.open();
      return new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_SLOTS, 'readwrite');
        const store = tx.objectStore(STORE_SLOTS);
        const req = store.delete(id);
        req.onsuccess = () => resolve(true);
        req.onerror = () => reject(req.error);
      });
    } catch (e) {
      console.error('Error deleting slot in IndexedDB:', e);
      return false;
    }
  }

  async saveSetting(key: string, val: unknown): Promise<boolean> {
    try {
      const db = await this.open();
      return new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_SETTINGS, 'readwrite');
        const store = tx.objectStore(STORE_SETTINGS);
        const req = store.put({ key, val });
        req.onsuccess = () => resolve(true);
        req.onerror = () => reject(req.error);
      });
    } catch (e) {
      console.error('Error saving setting:', e);
      return false;
    }
  }

  async getSetting<T>(key: string, defaultValue: T): Promise<T> {
    try {
      const db = await this.open();
      return new Promise((resolve) => {
        const tx = db.transaction(STORE_SETTINGS, 'readonly');
        const store = tx.objectStore(STORE_SETTINGS);
        const req = store.get(key);
        req.onsuccess = () => {
          if (req.result && req.result.val !== undefined) {
            resolve(req.result.val as T);
          } else {
            resolve(defaultValue);
          }
        };
        req.onerror = () => resolve(defaultValue);
      });
    } catch {
      return defaultValue;
    }
  }
}

export const dniDb = new DniMatrixDB();
