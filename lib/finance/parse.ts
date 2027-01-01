import { parseEtTimestamp, parseSheetDate } from "./dates";
import { foldBlankMasks, institutionLabel, normalizeInstitution } from "./sources";
import type {
  CashSource,
  CashTransaction,
  HoldingSnapshot,
  InvestSource,
  InvestmentActivity,
  Ledger,
  RawWorkbook,
  SheetTable,
  SyncEntry,
} from "../data/types";

const CASH_HEADERS = [
  "provider_transaction_id",
  "posting_date",
  "transaction_date",
  "merchant_name",
  "description",
  "amount",
  "currency",
  "payment_channel",
  "category_primary",
  "category_detailed",
  "account_last4",
  "imported_at_et",
  "reconciliation_status",
];

const APPLE_HEADERS = [
  "Transaction Date",
  "Clearing Date",
  "Description",
  "Merchant",
  "Category",
  "Type",
  "Amount (USD)",
  "Purchased By",
];

const INVEST_18 = [
  "provider_transaction_id",
  "date",
  "transaction_datetime",
  "account_name",
  "account_last4",
  "account_type",
  "symbol",
  "description",
  "quantity",
  "price",
  "amount",
  "fees",
  "type",
  "subtype",
  "currency",
  "is_cash_equivalent",
  "imported_at_et",
  "reconciliation_status",
];

const VANGUARD_HEADERS = [
  "provider_transaction_id",
  "posting_date",
  "trade_date",
  "symbol",
  "description",
  "quantity",
  "price",
  "amount",
  "fees",
  "type",
  "subtype",
  "account_last4",
  "imported_at_et",
  "reconciliation_status",
];

const SYNC_HEADERS = [
  "run_at_et",
  "source",
  "account_last4",
  "provider_last_successful_update",
  "rows_examined",
  "rows_appended",
  "status",
  "notes",
];

function headerIndex(headers: string[], name: string): number {
  const needle = name.trim().toLowerCase();
  return headers.findIndex((header) => header.trim().toLowerCase() === needle);
}

function cell(row: unknown[], headers: string[], name: string): unknown {
  const index = headerIndex(headers, name);
  return index >= 0 ? row[index] : undefined;
}

function text(value: unknown): string {
  return String(value ?? "").trim();
}

function num(value: unknown): number {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  const cleaned = String(value ?? "").replace(/[$,]/g, "").trim();
  const parsed = Number(cleaned);
  return Number.isFinite(parsed) ? parsed : 0;
}

function last4(value: unknown): string | null {
  const digits = text(value).replace(/\D/g, "");
  return digits ? digits.slice(-4) : null;
}

function looksLikeStatus(value: string): boolean {
  return /imported|needs_review|reconciled|historical|provider_snapshot|success|failed|payment_excluded|transfer_excluded/i.test(value);
}

function looksLikeTimestamp(value: string): boolean {
  return /^\d{4}-\d{2}-\d{2}/.test(value);
}

export function tableFromValues(values: unknown[][]): SheetTable {
  const headers = (values[0] ?? []).map((value) => text(value));
  const rows = values.slice(1).filter((row) => row.some((value) => text(value)));
  return { headers, rows };
}

function requireHeaders(table: SheetTable, expected: string[], label: string) {
  const missing = expected.filter((name) => headerIndex(table.headers, name) < 0);
  if (missing.length) throw new Error(`${label} is missing columns: ${missing.join(", ")}`);
}

function repairShiftedInvestment(row: Record<string, unknown>): Record<string, unknown> {
  const status = text(row.reconciliation_status);
  const imported = text(row.imported_at_et);
  const cashEq = text(row.is_cash_equivalent);
  const mask = text(row.account_last4);
  if (!status && looksLikeStatus(imported)) {
    row.reconciliation_status = imported;
    row.imported_at_et = cashEq || mask;
    if (!cashEq && looksLikeTimestamp(mask)) row.account_last4 = "";
  } else if (!status && looksLikeStatus(cashEq) && looksLikeTimestamp(imported) === false && looksLikeTimestamp(mask)) {
    row.reconciliation_status = cashEq;
    row.imported_at_et = mask;
    row.account_last4 = "";
  }
  if (!text(row.account_last4) && looksLikeTimestamp(text(row.imported_at_et)) && looksLikeStatus(text(row.reconciliation_status))) {
    // Vanguard catch-up rows omitted account_last4, shifting imported_at into that column.
    if (!last4(row.account_last4) && looksLikeTimestamp(mask)) {
      row.imported_at_et = mask;
      row.account_last4 = "2405";
    }
  }
  return row;
}

function rowMap(table: SheetTable, row: unknown[]): Record<string, unknown> {
  const mapped: Record<string, unknown> = {};
  table.headers.forEach((header, index) => {
    if (header) mapped[header] = row[index];
  });
  return mapped;
}

export function parseCashTable(table: SheetTable, source: CashSource, accountName: string): CashTransaction[] {
  requireHeaders(table, CASH_HEADERS, accountName);
  const out: CashTransaction[] = [];
  for (const row of table.rows) {
    const id = text(cell(row, table.headers, "provider_transaction_id"));
    if (!id) continue;
    const date = parseSheetDate(cell(row, table.headers, "transaction_date"))
      ?? parseSheetDate(cell(row, table.headers, "posting_date"));
    if (!date) continue;
    const merchant = text(cell(row, table.headers, "merchant_name"));
    const description = text(cell(row, table.headers, "description")) || merchant || `${accountName} transaction`;
    out.push({
      id,
      source,
      accountName: institutionLabel(accountName),
      accountMask: last4(cell(row, table.headers, "account_last4")),
      date,
      postingDate: parseSheetDate(cell(row, table.headers, "posting_date")),
      merchant: merchant || description,
      description,
      amount: num(cell(row, table.headers, "amount")),
      currency: text(cell(row, table.headers, "currency")) || "USD",
      paymentChannel: text(cell(row, table.headers, "payment_channel")) || null,
      categoryPrimary: text(cell(row, table.headers, "category_primary")).toUpperCase() || "OTHER",
      categoryDetailed: text(cell(row, table.headers, "category_detailed")).toUpperCase(),
      importedAt: parseEtTimestamp(cell(row, table.headers, "imported_at_et")),
      reconciliationStatus: text(cell(row, table.headers, "reconciliation_status")),
      purchasedBy: null,
      appleType: null,
    });
  }
  return out;
}

function appleCategory(category: string, type: string): { primary: string; detailed: string } {
  const kind = type.toUpperCase();
  if (kind.includes("PAYMENT")) return { primary: "TRANSFERS", detailed: "TRANSFERS_CREDIT_CARD_PAYMENT" };
  const primary = category.toUpperCase().replace(/[^A-Z0-9]+/g, "_").replace(/^_|_$/g, "") || "OTHER";
  const aliases: Record<string, string> = {
    RESTAURANTS: "DINING_DRINKS",
    RESTAURANT: "DINING_DRINKS",
    GROCERY: "GROCERIES",
    GAS: "TRANSPORTATION",
    UTILITIES: "BILLS_UTILITIES",
    CREDIT: "OTHER",
    DEBIT: "OTHER",
    PAYMENT: "TRANSFERS",
  };
  return { primary: aliases[primary] ?? primary, detailed: primary };
}

export async function parseAppleCard(table: SheetTable): Promise<CashTransaction[]> {
  requireHeaders(table, APPLE_HEADERS, "AppleCard");
  const occurrences = new Map<string, number>();
  const out: CashTransaction[] = [];
  for (const row of table.rows) {
    const transactionDate = parseSheetDate(cell(row, table.headers, "Transaction Date"));
    const clearingDate = parseSheetDate(cell(row, table.headers, "Clearing Date"));
    const amount = num(cell(row, table.headers, "Amount (USD)"));
    if (!transactionDate || !Number.isFinite(amount)) continue;
    const description = text(cell(row, table.headers, "Description")) || "Apple Card transaction";
    const merchant = text(cell(row, table.headers, "Merchant")) || description;
    const category = text(cell(row, table.headers, "Category"));
    const type = text(cell(row, table.headers, "Type"));
    const purchasedBy = text(cell(row, table.headers, "Purchased By")) || null;
    const fingerprint = [transactionDate, clearingDate, description, merchant, category, type, amount, purchasedBy].join("\u001f");
    const occurrence = (occurrences.get(fingerprint) ?? 0) + 1;
    occurrences.set(fingerprint, occurrence);
    const digest = await sha256(`${fingerprint}\u001f${occurrence}`);
    const mapped = appleCategory(category, type);
    out.push({
      id: `apple-card-${digest}`,
      source: "apple-card",
      accountName: "Apple Card",
      accountMask: null,
      date: clearingDate ?? transactionDate,
      postingDate: clearingDate,
      merchant,
      description,
      amount,
      currency: "USD",
      paymentChannel: null,
      categoryPrimary: mapped.primary,
      categoryDetailed: mapped.detailed,
      importedAt: null,
      reconciliationStatus: "imported",
      purchasedBy,
      appleType: type || null,
    });
  }
  return out;
}

async function sha256(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

function parseInvestmentTable(table: SheetTable, source: InvestSource, fallbackAccount: string): InvestmentActivity[] {
  const expected = source === "vanguard" ? VANGUARD_HEADERS : INVEST_18;
  requireHeaders(table, expected.filter((name) => name !== "is_cash_equivalent" && name !== "account_last4"), fallbackAccount);
  const out: InvestmentActivity[] = [];
  for (const raw of table.rows) {
    const mapped = repairShiftedInvestment(rowMap(table, raw));
    const id = text(mapped.provider_transaction_id);
    if (!id) continue;
    const date = parseSheetDate(mapped.trade_date) ?? parseSheetDate(mapped.date) ?? parseSheetDate(mapped.posting_date);
    if (!date) continue;
    out.push({
      id,
      source,
      accountName: institutionLabel(text(mapped.account_name) || fallbackAccount),
      accountMask: last4(mapped.account_last4),
      accountType: text(mapped.account_type) || null,
      date,
      symbol: text(mapped.symbol),
      description: text(mapped.description) || text(mapped.subtype) || text(mapped.type),
      quantity: mapped.quantity === "" || mapped.quantity === undefined ? null : num(mapped.quantity),
      price: mapped.price === "" || mapped.price === undefined ? null : num(mapped.price),
      amount: num(mapped.amount),
      fees: num(mapped.fees),
      type: text(mapped.type).toLowerCase(),
      subtype: text(mapped.subtype).toLowerCase(),
      importedAt: parseEtTimestamp(mapped.imported_at_et),
      reconciliationStatus: text(mapped.reconciliation_status),
    });
  }
  return out;
}

const HOLDINGS_HEADERS = ["snapshot_date", "institution", "account_last4", "account_name", "symbol", "description", "quantity", "price", "value"];

export function parseHoldings(table: SheetTable | null | undefined): HoldingSnapshot[] {
  if (!table || HOLDINGS_HEADERS.some((name) => headerIndex(table.headers, name) < 0)) return [];
  return table.rows.flatMap((row) => {
    const snapshotDate = parseSheetDate(cell(row, table.headers, "snapshot_date"));
    const institution = institutionLabel(text(cell(row, table.headers, "institution")));
    if (!snapshotDate || !institution) return [];
    return [{
      snapshotDate,
      institution,
      accountMask: last4(cell(row, table.headers, "account_last4")),
      accountName: text(cell(row, table.headers, "account_name")) || institution,
      symbol: text(cell(row, table.headers, "symbol")),
      description: text(cell(row, table.headers, "description")),
      quantity: cell(row, table.headers, "quantity") === "" || cell(row, table.headers, "quantity") === undefined ? null : num(cell(row, table.headers, "quantity")),
      price: cell(row, table.headers, "price") === "" || cell(row, table.headers, "price") === undefined ? null : num(cell(row, table.headers, "price")),
      value: num(cell(row, table.headers, "value")),
    }];
  });
}

export function latestHoldingsByInstitution(rows: HoldingSnapshot[]): { institution: string; snapshotDate: string; value: number; positions: number }[] {
  const latest = new Map<string, string>();
  for (const row of rows) {
    const current = latest.get(row.institution);
    if (!current || row.snapshotDate > current) latest.set(row.institution, row.snapshotDate);
  }
  return [...latest.entries()].map(([institution, snapshotDate]) => {
    const slice = rows.filter((row) => row.institution === institution && row.snapshotDate === snapshotDate);
    return {
      institution,
      snapshotDate,
      value: slice.reduce((sum, row) => sum + row.value, 0),
      positions: slice.length,
    };
  }).sort((a, b) => a.institution.localeCompare(b.institution));
}

export function parseSyncLog(table: SheetTable): SyncEntry[] {
  requireHeaders(table, SYNC_HEADERS, "Sync log");
  return table.rows.flatMap((row) => {
    const runAt = text(cell(row, table.headers, "run_at_et"));
    const source = text(cell(row, table.headers, "source"));
    if (!runAt || !source) return [];
    return [{
      runAt,
      source: institutionLabel(source),
      accountMask: last4(cell(row, table.headers, "account_last4")),
      providerUpdatedAt: text(cell(row, table.headers, "provider_last_successful_update")) || null,
      rowsExamined: num(cell(row, table.headers, "rows_examined")),
      rowsAppended: num(cell(row, table.headers, "rows_appended")),
      status: text(cell(row, table.headers, "status")) || "unknown",
      notes: text(cell(row, table.headers, "notes")),
    }];
  });
}

export function dedupeKey(row: { id: string; source?: string }): string {
  const source = normalizeInstitution(row.source) ?? row.source ?? "";
  return source ? `${source}:${row.id}` : row.id;
}

export function dedupeById<T extends { id: string; source?: string }>(rows: T[]): { rows: T[]; dropped: number } {
  const seen = new Map<string, T>();
  for (const row of rows) {
    const key = dedupeKey(row);
    if (!seen.has(key)) seen.set(key, row);
  }
  return { rows: [...seen.values()], dropped: rows.length - seen.size };
}

export async function ledgerFromWorkbook(workbook: RawWorkbook, mode: "live" | "sample"): Promise<Ledger> {
  const cashRaw = [
    ...parseCashTable(workbook.chase, "chase", "Chase"),
    ...parseCashTable(workbook.wellsFargo, "wells-fargo", "Wells Fargo"),
    ...parseCashTable(workbook.gemini, "gemini", "Gemini"),
    ...(await parseAppleCard(workbook.appleCard)),
  ];
  const investRaw = [
    ...parseInvestmentTable(workbook.fidelity, "fidelity", "Fidelity"),
    ...parseInvestmentTable(workbook.betterment, "betterment", "Betterment"),
    ...parseInvestmentTable(workbook.empower, "empower", "Empower"),
    ...parseInvestmentTable(workbook.vanguard, "vanguard", "Vanguard"),
  ];
  const cash = dedupeById(cashRaw);
  const investments = dedupeById(investRaw);
  const syncRaw = parseSyncLog(workbook.syncLog);
  const catalog = [
    ...cash.rows.map((row) => ({ institution: row.source, mask: row.accountMask, at: row.date })),
    ...investments.rows.map((row) => ({ institution: row.source, mask: row.accountMask, at: row.date })),
    ...syncRaw.map((entry) => ({ institution: entry.source, mask: entry.accountMask, at: entry.runAt })),
  ];
  const foldedCatalog = foldBlankMasks(catalog);
  let cursor = 0;
  const nextMask = (mask: string | null) => foldedCatalog[cursor++]?.mask ?? mask;
  const cashRows = cash.rows.map((row) => ({ ...row, accountMask: nextMask(row.accountMask), accountName: institutionLabel(row.source) }));
  const investmentRows = investments.rows.map((row) => ({ ...row, accountMask: nextMask(row.accountMask), accountName: institutionLabel(row.source) }));
  const syncLog = syncRaw.map((entry) => ({
    ...entry,
    source: institutionLabel(entry.source),
    accountMask: nextMask(entry.accountMask),
  }));
  return {
    cash: cashRows.sort((a, b) => b.date.localeCompare(a.date) || a.id.localeCompare(b.id)),
    investments: investmentRows.sort((a, b) => b.date.localeCompare(a.date) || a.id.localeCompare(b.id)),
    syncLog,
    holdings: parseHoldings(workbook.holdings),
    loadedAt: new Date().toISOString(),
    mode,
    duplicatesDropped: cash.dropped + investments.dropped,
  };
}
