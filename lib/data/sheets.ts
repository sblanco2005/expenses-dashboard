import { DASHBOARD_SHEET_ID, SHEET_TABS } from "./config";
import { ledgerFromWorkbook, tableFromValues } from "../finance/parse";
import type { DataSource, Ledger, RawWorkbook } from "./types";

type BatchGetResponse = {
  valueRanges?: { range?: string; values?: unknown[][] }[];
  error?: { message?: string };
};

const TAB_ORDER = [
  SHEET_TABS.chase,
  SHEET_TABS.wellsFargo,
  SHEET_TABS.gemini,
  SHEET_TABS.appleCard,
  SHEET_TABS.fidelity,
  SHEET_TABS.betterment,
  SHEET_TABS.empower,
  SHEET_TABS.vanguard,
  SHEET_TABS.syncLog,
] as const;

export async function fetchDashboardWorkbook(accessToken: string, sheetId = DASHBOARD_SHEET_ID): Promise<RawWorkbook> {
  const params = new URLSearchParams();
  for (const tab of TAB_ORDER) params.append("ranges", `'${tab}'`);
  params.set("valueRenderOption", "UNFORMATTED_VALUE");
  params.set("dateTimeRenderOption", "FORMATTED_STRING");
  const response = await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(sheetId)}/values:batchGet?${params}`,
    { headers: { Authorization: `Bearer ${accessToken}` }, cache: "no-store" },
  );
  const payload = await response.json() as BatchGetResponse;
  if (!response.ok) throw new Error(payload.error?.message ?? "The Dashboard sheet could not be read.");
  const ranges = payload.valueRanges ?? [];
  const byTab = (index: number) => tableFromValues(ranges[index]?.values ?? []);
  return {
    chase: byTab(0),
    wellsFargo: byTab(1),
    gemini: byTab(2),
    appleCard: byTab(3),
    fidelity: byTab(4),
    betterment: byTab(5),
    empower: byTab(6),
    vanguard: byTab(7),
    syncLog: byTab(8),
    holdings: await fetchHoldingsTab(accessToken, sheetId),
  };
}

async function fetchHoldingsTab(accessToken: string, sheetId: string): Promise<RawWorkbook["holdings"]> {
  const meta = await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(sheetId)}?fields=sheets.properties.title`,
    { headers: { Authorization: `Bearer ${accessToken}` }, cache: "no-store" },
  );
  const info = await meta.json() as { sheets?: { properties?: { title?: string } }[] };
  if (!meta.ok) return null;
  const present = (info.sheets ?? []).some((sheet) => sheet.properties?.title === SHEET_TABS.holdings);
  if (!present) return null;
  const response = await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(sheetId)}/values/${encodeURIComponent("'Holdings'")}?valueRenderOption=UNFORMATTED_VALUE&dateTimeRenderOption=FORMATTED_STRING`,
    { headers: { Authorization: `Bearer ${accessToken}` }, cache: "no-store" },
  );
  const payload = await response.json() as { values?: unknown[][] };
  if (!response.ok) return null;
  return tableFromValues(payload.values ?? []);
}

export async function fetchGoogleEmail(accessToken: string): Promise<string> {
  const response = await fetch("https://www.googleapis.com/oauth2/v2/userinfo", {
    headers: { Authorization: `Bearer ${accessToken}` },
    cache: "no-store",
  });
  const payload = await response.json() as { email?: string; error?: { message?: string } };
  if (!response.ok || !payload.email) throw new Error(payload.error?.message ?? "Google account email could not be read.");
  return payload.email;
}

export function sheetsSource(accessToken: string, sheetId = DASHBOARD_SHEET_ID): DataSource {
  return {
    id: "google-sheets",
    async load(): Promise<Ledger> {
      const workbook = await fetchDashboardWorkbook(accessToken, sheetId);
      return ledgerFromWorkbook(workbook, "live");
    },
  };
}
