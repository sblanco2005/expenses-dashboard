import { ALLOWED_EMAIL_STORAGE_KEY, CLIENT_ID_STORAGE_KEY, GOOGLE_SCOPES, TOKEN_STORAGE_KEY } from "./data/config";
import { readStorage, removeStorage, writeStorage } from "./data/storage";

type TokenResponse = { access_token?: string; expires_in?: number; error?: string };
type TokenClient = { requestAccessToken: (opts?: { prompt?: string }) => void };

declare global {
  interface Window {
    google?: {
      accounts: {
        oauth2: {
          initTokenClient: (config: {
            client_id: string;
            scope: string;
            callback: (response: TokenResponse) => void;
          }) => TokenClient;
          revoke: (token: string, done?: () => void) => void;
        };
      };
    };
  }
}

export type StoredToken = { accessToken: string; expiresAt: number; email: string };

export function readClientId(): string {
  if (typeof window === "undefined") return process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID ?? "";
  return readStorage("local", CLIENT_ID_STORAGE_KEY) || process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID || "";
}

export function saveClientId(value: string) {
  writeStorage("local", CLIENT_ID_STORAGE_KEY, value.trim());
}

export function readAllowedEmail(): string {
  if (typeof window === "undefined") return process.env.NEXT_PUBLIC_ALLOWED_GOOGLE_EMAIL ?? "";
  return readStorage("local", ALLOWED_EMAIL_STORAGE_KEY) || process.env.NEXT_PUBLIC_ALLOWED_GOOGLE_EMAIL || "";
}

export function saveAllowedEmail(value: string) {
  writeStorage("local", ALLOWED_EMAIL_STORAGE_KEY, value.trim().toLowerCase());
}

export function readStoredToken(): StoredToken | null {
  try {
    const raw = readStorage("session", TOKEN_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as StoredToken;
    if (!parsed.accessToken || parsed.expiresAt < Date.now() + 15_000) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function storeToken(token: StoredToken) {
  writeStorage("session", TOKEN_STORAGE_KEY, JSON.stringify(token));
}

export function clearToken() {
  removeStorage("session", TOKEN_STORAGE_KEY);
}

export function loadGis(): Promise<void> {
  if (window.google?.accounts.oauth2) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const existing = document.querySelector("script[data-gis]");
    if (existing) {
      existing.addEventListener("load", () => resolve());
      existing.addEventListener("error", () => reject(new Error("Google Identity Services failed to load.")));
      return;
    }
    const script = document.createElement("script");
    script.src = "https://accounts.google.com/gsi/client";
    script.async = true;
    script.dataset.gis = "true";
    script.onload = () => resolve();
    script.onerror = () => reject(new Error("Google Identity Services failed to load."));
    document.head.appendChild(script);
  });
}

export async function requestGoogleToken(clientId: string): Promise<string> {
  await loadGis();
  if (!window.google?.accounts.oauth2) throw new Error("Google Identity Services is unavailable.");
  return new Promise((resolve, reject) => {
    const client = window.google!.accounts.oauth2.initTokenClient({
      client_id: clientId,
      scope: GOOGLE_SCOPES,
      callback: (response) => {
        if (response.error || !response.access_token) reject(new Error(response.error ?? "Google sign-in was cancelled."));
        else resolve(response.access_token);
      },
    });
    client.requestAccessToken({ prompt: "select_account" });
  });
}

export function signOutGoogle(token: string | null) {
  if (token && window.google?.accounts.oauth2) window.google.accounts.oauth2.revoke(token);
  clearToken();
}
