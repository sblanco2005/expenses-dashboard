import type { Ledger } from "./types";

const DB_NAME = "santi-expense-monitor";
const STORE = "ledger";
const RECORD = "latest";

let memory: Ledger | null = null;

export function rememberLedger(ledger: Ledger): void {
  memory = ledger;
  void persistLedger(ledger);
}

export function cachedLedger(): Ledger | null {
  return memory;
}

function openDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === "undefined") return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const request = indexedDB.open(DB_NAME, 1);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE);
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function persistLedger(ledger: Ledger): Promise<void> {
  const db = await openDb();
  if (!db) return;
  try {
    await new Promise<void>((resolve) => {
      const tx = db.transaction(STORE, "readwrite");
      tx.objectStore(STORE).put(ledger, RECORD);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    // Cache is optional. The in-memory copy is enough for tab switches.
  } finally {
    db.close();
  }
}

export async function restoreLedger(): Promise<Ledger | null> {
  if (memory) return memory;
  const db = await openDb();
  if (!db) return null;
  try {
    const ledger = await new Promise<Ledger | null>((resolve) => {
      const tx = db.transaction(STORE, "readonly");
      const request = tx.objectStore(STORE).get(RECORD);
      request.onsuccess = () => resolve((request.result as Ledger | undefined) ?? null);
      request.onerror = () => resolve(null);
    });
    if (ledger?.cash && ledger?.investments) {
      memory = ledger;
      return ledger;
    }
    return null;
  } catch {
    return null;
  } finally {
    db.close();
  }
}
