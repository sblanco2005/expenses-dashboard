import { ledgerFromWorkbook, tableFromValues } from "../finance/parse";
import type { Ledger, RawWorkbook, SheetTable } from "./types";

const CASH_HEADER = [
  "provider_transaction_id", "posting_date", "transaction_date", "merchant_name", "description", "amount", "currency",
  "payment_channel", "category_primary", "category_detailed", "account_last4", "imported_at_et", "reconciliation_status",
];
const APPLE_HEADER = ["Transaction Date", "Clearing Date", "Description", "Merchant", "Category", "Type", "Amount (USD)", "Purchased By"];
const INVEST_HEADER = [
  "provider_transaction_id", "date", "transaction_datetime", "account_name", "account_last4", "account_type", "symbol",
  "description", "quantity", "price", "amount", "fees", "type", "subtype", "currency", "is_cash_equivalent", "imported_at_et", "reconciliation_status",
];
const VANGUARD_HEADER = [
  "provider_transaction_id", "posting_date", "trade_date", "symbol", "description", "quantity", "price", "amount", "fees",
  "type", "subtype", "account_last4", "imported_at_et", "reconciliation_status",
];
const SYNC_HEADER = ["run_at_et", "source", "account_last4", "provider_last_successful_update", "rows_examined", "rows_appended", "status", "notes"];
const HOLDINGS_HEADER = ["snapshot_date", "institution", "account_last4", "account_name", "symbol", "description", "quantity", "price", "value"];

const CATEGORIES = [
  ["DINING_DRINKS", "DINING_DRINKS_RESTAURANTS"],
  ["GROCERIES", "GROCERIES_GROCERIES"],
  ["SHOPPING", "SHOPPING_ONLINE"],
  ["TRANSPORTATION", "TRANSPORTATION_GAS"],
  ["HEALTH_WELLNESS", "HEALTH_WELLNESS_PHARMACY"],
  ["BILLS_UTILITIES", "BILLS_UTILITIES_GAS_ELECTRICITY"],
  ["ENTERTAINMENT", "ENTERTAINMENT_TV_MOVIES"],
  ["HOUSING", "HOUSING_RENT"],
  ["TRAVEL", "TRAVEL_LODGING"],
  ["FINANCIAL", "FINANCIAL_FEES"],
  ["OTHER", "OTHER_OTHER"],
] as const;

const MERCHANTS = [
  "Greenmarket",
  "Harbor Noodles (Downtown)",
  "NORTHSTAR COFFEE #1842 (TERMINAL B, NEWARK LIBERTY INTERNATIONAL AIRPORT, NJ)",
  "City Power & Light",
  "Internal Revenue Service (US Treasury)",
  "Cedar Market",
  "Lumen Stream",
  "Orbit Music",
  "Trail Shop",
  "Corner Bakery",
];

function table(headers: string[], rows: unknown[][]): SheetTable {
  return tableFromValues([headers, ...rows]);
}

function isoDate(index: number, startYear = 2024): string {
  const day = (index % 27) + 1;
  const month = (Math.floor(index / 27) % 12) + 1;
  const year = startYear + Math.floor(index / (27 * 12));
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

function excelSerial(iso: string): number {
  const utc = Date.parse(`${iso}T00:00:00Z`);
  return Math.round((utc - Date.UTC(1899, 11, 30)) / 86_400_000);
}

function cashRow(id: string, index: number, merchant: string, amount: number, category: string, detailed: string, last4: string, status: string, serialDate = false): unknown[] {
  const date = isoDate(index);
  return [
    id,
    `${date}T17:56:02Z`,
    serialDate ? excelSerial(date) : date,
    merchant,
    `${merchant} purchase`,
    amount,
    "USD",
    index % 2 ? "online" : "in store",
    category,
    detailed,
    last4,
    "2026-08-22 12:09:11 ET",
    status,
  ];
}

/** Production-scale fictional workbook. Same column shapes as the live Dashboard sheet. */
export function scaleWorkbook(): RawWorkbook {
  const chase: unknown[][] = [];
  const wells: unknown[][] = [];
  const gemini: unknown[][] = [];
  const apple: unknown[][] = [];

  for (let i = 0; i < 1443; i += 1) {
    const [category, detailed] = CATEGORIES[i % CATEGORIES.length];
    const merchant = MERCHANTS[i % MERCHANTS.length];
    const refund = i % 41 === 0;
    const review = i % 180 === 0;
    const row = cashRow(
      `chase-${i}`,
      i,
      merchant,
      refund ? -12.4 : 8 + (i % 90),
      category,
      detailed,
      "2594",
      review ? "needs_review" : i % 17 === 0 ? "" : "imported",
      true,
    );
    if (i % 17 === 0) row.pop();
    chase.push(row);
  }
  chase.push(cashRow("chase-dup", 10, "Greenmarket", 18, "GROCERIES", "GROCERIES_GROCERIES", "2594", "imported", true));
  chase.push(cashRow("chase-dup", 10, "Greenmarket", 18, "GROCERIES", "GROCERIES_GROCERIES", "2594", "imported", true));

  for (let i = 0; i < 1495; i += 1) {
    const income = i % 18 === 0;
    const transfer = i % 11 === 0;
    const target = i % 29 === 0;
    const merchant = income
      ? "Northwind Payroll"
      : transfer
        ? "Chase Credit Card Payment"
        : target
          ? "Target Card"
          : `SQ *${MERCHANTS[i % MERCHANTS.length]} (STORE ${1000 + (i % 80)}, JERSEY CITY NJ)`;
    const amount = income ? -4200 : transfer || target ? 210 + (i % 40) : 15 + (i % 70);
    const category = income ? "INCOME" : transfer || target ? "TRANSFERS" : CATEGORIES[i % CATEGORIES.length][0];
    const detailed = income ? "INCOME_SALARY" : transfer || target ? "TRANSFERS_CREDIT_CARD_PAYMENT" : CATEGORIES[i % CATEGORIES.length][1];
    wells.push(cashRow(
      `wf-${i}`,
      i + 3,
      merchant,
      amount,
      category,
      detailed,
      i % 23 === 0 ? "" : "5104",
      i % 200 === 0 ? "needs_review" : transfer ? "imported; transfer_excluded_from_income_and_expenses" : "imported",
    ));
  }

  for (let i = 0; i < 1025; i += 1) {
    const [category, detailed] = CATEGORIES[i % CATEGORIES.length];
    gemini.push(cashRow(
      `gem-${i}`,
      i + 7,
      MERCHANTS[(i + 2) % MERCHANTS.length],
      i % 37 === 0 ? -22 : 11 + (i % 50),
      category,
      detailed,
      "0453",
      i % 160 === 0 ? "needs_review" : "imported",
    ));
  }
  gemini.push(cashRow("gem-credit", 40, "Harbor Club (Member Credit)", -40, "OTHER", "OTHER_OTHER", "0453", "needs_review"));

  for (let i = 0; i < 721; i += 1) {
    const date = isoDate(i + 2);
    const payment = i % 16 === 0;
    apple.push([
      excelSerial(date),
      excelSerial(date),
      payment ? "ACH DEPOSIT INTERNET TRANSFER" : `SQ *${MERCHANTS[i % MERCHANTS.length]} LONG BEACH BLVD LONG BEACH TOWNSHIP NJ USA`,
      payment ? "Apple Card Payment" : MERCHANTS[i % MERCHANTS.length],
      payment ? "Payment" : "Restaurants",
      payment ? "Payment" : i % 33 === 0 ? "Credit" : "Purchase",
      payment ? -190 : i % 33 === 0 ? -18.2 : 9 + (i % 40),
      "Alex Rivera",
    ]);
  }

  const fidelity: unknown[][] = [];
  const betterment: unknown[][] = [];
  const empower: unknown[][] = [];
  const vanguard: unknown[][] = [];

  for (let i = 0; i < 110; i += 1) {
    const date = isoDate(i, 2026);
    fidelity.push([
      `fid-${i}`, date, `${date}T00:00:00-04:00`, "Sample 401k", i % 19 === 0 ? "" : "4709", "401k", "IDX500",
      i % 5 === 0 ? "Fund fee" : "Contribution", 1, 40, i % 5 === 0 ? 8.4 : -210, 0,
      i % 5 === 0 ? "fee" : "buy", i % 5 === 0 ? "fee" : "contribution", "USD", false, "2027-01-01 08:00:00 ET",
      i % 2 === 0 ? "needs_review" : "imported",
    ]);
  }

  for (let i = 0; i < 1089; i += 1) {
    const date = isoDate(i, 2025);
    betterment.push([
      `bet-${i}`, date, `${date}T00:00:00-04:00`, "Retirement - Joint Automated Investing", "0655", "brokerage", "VTI",
      i % 7 === 0 ? "Dividend Payment" : "Trade Activity", 1, 240, i % 7 === 0 ? -12.1 : 240, 0,
      i % 7 === 0 ? "dividend" : "trade", i % 7 === 0 ? "dividend" : "trade activity", "USD", false, "2026-08-26 17:36:45 ET",
      i % 220 === 0 ? "needs_review" : "imported",
    ]);
  }
  betterment.push([
    "bet-dup", "2026-06-08", "2026-06-08T00:00:00-04:00", "Retirement - Joint Automated Investing", "0655", "brokerage", "VTI",
    "Trade Activity", 1, 240, 240, 0, "trade", "trade activity", "USD", false, "2026-08-26 17:36:45 ET", "imported",
  ]);
  betterment.push([
    "bet-dup", "2026-06-08", "2026-06-08T00:00:00-04:00", "Retirement - Joint Automated Investing", "0655", "brokerage", "VTI",
    "Trade Activity", 1, 240, 240, 0, "trade", "trade activity", "USD", false, "2026-08-26 17:36:45 ET", "imported",
  ]);

  for (let i = 0; i < 30; i += 1) {
    const date = isoDate(i, 2026);
    empower.push([
      `emp-${i}`, date, `${date}T00:00:00-04:00`, "Empower 401(k)", i < 8 ? "" : "1201", "401k", "LIFE2040",
      "Contribution", 10, 21, -210, 0, "buy", "contribution", "USD", false, "2027-01-01 08:00:00 ET", "imported",
    ]);
  }

  for (let i = 0; i < 2534; i += 1) {
    const date = isoDate(i, 2008);
    vanguard.push([
      `van-${i}`, date, date, i % 2 ? "SPY" : "GLD", i % 9 === 0 ? "Dividend" : i % 4 === 0 ? "Sell" : "Buy",
      1, 100, i % 4 === 0 ? -100 : 100, 0, i % 9 === 0 ? "cash" : i % 4 === 0 ? "sell" : "buy",
      i % 9 === 0 ? "dividend" : i % 4 === 0 ? "sell" : "buy", i % 31 === 0 ? "" : "2405",
      "2026-08-26 historical import", i % 40 === 0 ? "needs_review" : "historical_import",
    ]);
  }

  const sync = [
    ["2027-01-01 08:10:00 ET", "Chase", "2594", "2027-01-01 07:40:00 ET", 1443, 12, "success", "Scale fixture sync"],
    ["2027-01-01 08:10:00 ET", "WellsFargo", "5104", "2027-01-01 07:28:00 ET", 1495, 8, "success", "Scale fixture sync"],
    ["2026-10-09 12:00:00 ET", "Wells Fargo", "5104", "unknown", 0, 0, "failed", "Stale failed run"],
    ["2027-01-01 08:10:00 ET", "Gemini", "0453", "2027-01-01 07:55:00 ET", 1025, 3, "needs_review", "Overlap rows; [object Object],[object Object],[object Object] already present"],
    ["2027-01-01 08:12:00 ET", "AppleCard", "", "unknown", 721, 5, "success", "Apple Card tab"],
    ["2027-01-01 08:10:00 ET", "Vanguard", "2405", "2027-01-01 07:12:00 ET", 2534, 2, "needs_review", "Scale sweep classification"],
    ["2027-01-01 08:10:00 ET", "Fidelity", "4709", "2026-12-31 09:06:00 ET", 110, 2, "needs_review", "Scale fee rows"],
    ["2027-01-01 08:10:00 ET", "Betterment", "0655", "2027-01-01 02:11:00 ET", 1089, 1, "success", "Scale fixture sync"],
    ["2026-08-26 17:47:14 ET", "Empower", "", "unknown", 1, 1, "needs_review", "Statement valuation with no last4"],
    ["2027-01-01 08:10:00 ET", "Empower", "1201", "2027-01-01 03:31:00 ET", 30, 1, "success", "Scale fixture sync"],
  ];

  return {
    chase: table(CASH_HEADER, chase),
    wellsFargo: table(CASH_HEADER, wells),
    gemini: table(CASH_HEADER, gemini),
    appleCard: table(APPLE_HEADER, apple),
    fidelity: table(INVEST_HEADER, fidelity),
    betterment: table(INVEST_HEADER, betterment),
    empower: table(INVEST_HEADER, empower),
    vanguard: table(VANGUARD_HEADER, vanguard),
    syncLog: table(SYNC_HEADER, sync),
    holdings: table(HOLDINGS_HEADER, [
      ["2026-12-31", "fidelity", "4709", "Sample 401k, Inc. Profit Sharing Plan", "IDX500", "Sample index fund", 110, 42, 4620],
      ["2026-12-31", "Betterment", "0655", "Retirement - Joint Automated Investing", "VTI", "Sample total market", 22, 255, 5610],
      ["2026-08-26", "Empower", "", "Empower 401(k)", "LIFE2040", "Older snapshot", 800, 20, 16000],
      ["2026-12-31", "Empower", "1201", "Empower 401(k)", "LIFE2040", "Sample target fund", 840, 21, 17640],
    ]),
  };
}

export async function loadScaleLedger(): Promise<Ledger> {
  return ledgerFromWorkbook(scaleWorkbook(), "sample");
}
