import { database } from "../../../lib/database";
import { viewerEmail } from "../../../lib/auth";
export { database };
export type GoogleCredential = { type: "service_account"; client_email: string; private_key: string; token_uri: string; project_id?: string };


function setting(name: string) { return process.env[name]?.trim() || null; }
function bytesToBase64(bytes: Uint8Array) { return Buffer.from(bytes).toString("base64"); }
export function requireOwner(request: Request) {
  const email = viewerEmail(request);
  if (!email) throw new Response("Authentication required", { status: 401 });
  return email;
}
export async function loadCredential(_userEmail: string) {
  const raw = setting("GOOGLE_SERVICE_ACCOUNT_JSON");
  return raw && setting("GOOGLE_SHEET_ID") ? validateCredential(JSON.parse(raw)) : null;
}
function base64Url(value: Uint8Array | string) { const bytes = typeof value === "string" ? new TextEncoder().encode(value) : value; return bytesToBase64(bytes).replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_"); }
function pemBytes(pem: string) { const body = pem.replace(/\\n/g, "\n").replace(/-----BEGIN PRIVATE KEY-----|-----END PRIVATE KEY-----|\s/g, ""); const binary = atob(body); return Uint8Array.from(binary, (character) => character.charCodeAt(0)); }
export async function googleAccessToken(credential: GoogleCredential) {
  const now = Math.floor(Date.now() / 1000);
  const header = base64Url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const claims = base64Url(JSON.stringify({ iss: credential.client_email, scope: "https://www.googleapis.com/auth/spreadsheets.readonly", aud: credential.token_uri, iat: now, exp: now + 3600 }));
  const unsigned = `${header}.${claims}`;
  const key = await crypto.subtle.importKey("pkcs8", pemBytes(credential.private_key), { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["sign"]);
  const signature = new Uint8Array(await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, new TextEncoder().encode(unsigned)));
  const response = await fetch(credential.token_uri, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: `${unsigned}.${base64Url(signature)}` }) });
  const result = await response.json() as { access_token?: string; error_description?: string };
  if (!response.ok || !result.access_token) throw new Error(result.error_description ?? "Google authorization failed");
  return result.access_token;
}
export function sheetId() { const id = setting("GOOGLE_SHEET_ID"); if (!id) throw new Error("Google Sheet ID is not configured"); return id; }
export async function readSheetValues(credential: GoogleCredential, range: string) {
  const token = await googleAccessToken(credential);
  const response = await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(sheetId())}/values/${encodeURIComponent(range)}`, { headers: { Authorization: `Bearer ${token}` }, cache: "no-store" });
  const result = await response.json() as { values?: unknown[][]; error?: { message?: string } };
  if (!response.ok) throw new Error(result.error?.message ?? "The requested expense tab could not be read");
  return result.values ?? [];
}
export function validateCredential(value: unknown): GoogleCredential {
  if (!value || typeof value !== "object") throw new Error("Choose a Google service-account JSON file");
  const item = value as Record<string, unknown>;
  if (item.type !== "service_account") throw new Error("This is not a service-account key");
  if (typeof item.client_email !== "string" || !item.client_email.endsWith(".gserviceaccount.com")) throw new Error("The service-account email is invalid");
  if (typeof item.private_key !== "string" || !item.private_key.includes("BEGIN PRIVATE KEY")) throw new Error("The private key is invalid");
  if (item.token_uri !== "https://oauth2.googleapis.com/token") throw new Error("The Google token endpoint is invalid");
  return { type: "service_account", client_email: item.client_email, private_key: item.private_key, token_uri: item.token_uri, project_id: typeof item.project_id === "string" ? item.project_id : undefined };
}
