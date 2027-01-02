/** Client-side reviewed flags. Swap this module later for a sheet or database store. */
export const REVIEWED_STORAGE_KEY = "santi.reviewedTransactionIds";

export type ReviewedStore = {
  read(): string[];
  write(ids: string[]): void;
};

function memoryStore(initial: string[] = []): ReviewedStore {
  let ids = [...initial];
  return {
    read: () => [...ids],
    write: (next) => {
      ids = [...new Set(next)];
    },
  };
}

export function createReviewedStore(storage?: Pick<Storage, "getItem" | "setItem"> | null): ReviewedStore {
  if (!storage) return memoryStore();
  return {
    read() {
      try {
        const raw = storage.getItem(REVIEWED_STORAGE_KEY);
        const parsed = raw ? JSON.parse(raw) : [];
        return Array.isArray(parsed) ? parsed.filter((id) => typeof id === "string") : [];
      } catch {
        return [];
      }
    },
    write(ids) {
      try {
        storage.setItem(REVIEWED_STORAGE_KEY, JSON.stringify([...new Set(ids)]));
      } catch {
        // Keep going when the browser blocks storage. Callers still receive the next id list from memory if we tracked it.
      }
    },
  };
}

export function browserReviewedStore(): ReviewedStore {
  if (typeof window === "undefined") return memoryStore();
  let memory: string[] | null = null;
  const disk = createReviewedStore({
    getItem: (key) => {
      try { return window.localStorage.getItem(key); } catch { return null; }
    },
    setItem: (key, value) => {
      try { window.localStorage.setItem(key, value); } catch { /* The in-memory list still updates. */ }
    },
  });
  return {
    read() {
      if (!memory) memory = disk.read();
      return [...memory];
    },
    write(ids) {
      memory = [...new Set(ids)];
      disk.write(memory);
    },
  };
}

export function markReviewed(store: ReviewedStore, ids: string[]): string[] {
  const next = [...new Set([...store.read(), ...ids.filter(Boolean)])];
  store.write(next);
  return next;
}

export function unmarkReviewed(store: ReviewedStore, ids: string[]): string[] {
  const drop = new Set(ids);
  const next = store.read().filter((id) => !drop.has(id));
  store.write(next);
  return next;
}

export function isReviewed(reviewed: Iterable<string>, id: string): boolean {
  return new Set(reviewed).has(id);
}

export function reviewKey(row: { id: string }): string {
  return row.id;
}
