/** Browser storage that never throws. Safari private mode and quota errors fall back to memory. */

export function readStorage(kind: "local" | "session", key: string): string | null {
  try {
    const storage = kind === "local" ? window.localStorage : window.sessionStorage;
    return storage.getItem(key);
  } catch {
    return null;
  }
}

export function writeStorage(kind: "local" | "session", key: string, value: string): boolean {
  try {
    const storage = kind === "local" ? window.localStorage : window.sessionStorage;
    storage.setItem(key, value);
    return true;
  } catch {
    return false;
  }
}

export function removeStorage(kind: "local" | "session", key: string): void {
  try {
    const storage = kind === "local" ? window.localStorage : window.sessionStorage;
    storage.removeItem(key);
  } catch {
    // Ignore blocked storage. The in-memory copy still updates.
  }
}
