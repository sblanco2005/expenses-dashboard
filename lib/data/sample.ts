import { ledgerFromWorkbook, tableFromValues } from "../finance/parse";
import type { DataSource, Ledger, RawWorkbook, SheetTable } from "./types";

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

function table(headers: string[], rows: unknown[][]): SheetTable {
  return tableFromValues([headers, ...rows]);
}

function cashRow(
  id: string,
  date: string,
  merchant: string,
  amount: number,
  category: string,
  detailed: string,
  last4: string,
  status = "imported",
): unknown[] {
  return [id, date, date, merchant, merchant, amount, "USD", "online", category, detailed, last4, "2027-01-01 08:00:00 ET", status];
}

/** Entirely fictional household used for demos, screenshots, and local preview. */
export function sampleWorkbook(): RawWorkbook {
  const chase: unknown[][] = [];
  const gemini: unknown[][] = [];
  const wells: unknown[][] = [];
  const apple: unknown[][] = [];

  const months = ["2025-01", "2025-02", "2025-03", "2025-04", "2025-05", "2025-06", "2025-07", "2025-08", "2025-09", "2025-10", "2025-11", "2025-12", "2026-01", "2026-02", "2026-03", "2026-04", "2026-05", "2026-06", "2026-07", "2026-08", "2026-09", "2026-10", "2026-11", "2026-12", "2027-01"];
  months.forEach((month, monthIndex) => {
    const day = (n: number) => `${month}-${String(Math.min(n, month === "2027-01" ? 1 : 28)).padStart(2, "0")}`;
    chase.push(cashRow(`chase-groc-${month}`, day(4), "Greenmarket", 86 + monthIndex, "GROCERIES", "GROCERIES_GROCERIES", "4412"));
    chase.push(cashRow(`chase-dine-${month}`, day(9), "Harbor Noodles", 42.5, "DINING_DRINKS", "DINING_DRINKS_RESTAURANTS", "4412"));
    chase.push(cashRow(`chase-coffee-${month}`, day(11), "Northstar Coffee", 6.4, "DINING_DRINKS", "DINING_DRINKS_COFFEE", "4412"));
    chase.push(cashRow(`chase-pay-${month}`, day(18), "Payment Thank You", -640 - monthIndex * 3, "TRANSFERS", "TRANSFERS_CREDIT_CARD_PAYMENT", "4412", "imported; payment_excluded_from_expenses"));
    gemini.push(cashRow(`gem-stream-${month}`, day(2), "Lumen Stream", 18.99, "ENTERTAINMENT", "ENTERTAINMENT_TV_MOVIES", "7781"));
    gemini.push(cashRow(`gem-music-${month}`, day(3), "Orbit Music", 12.99, "ENTERTAINMENT", "ENTERTAINMENT_MUSIC_AUDIO", "7781"));
    gemini.push(cashRow(`gem-shop-${month}`, day(14), "Cedar Market", 54.2, "SHOPPING", "SHOPPING_ONLINE", "7781"));
    gemini.push(cashRow(`gem-pay-${month}`, day(20), "Card payment", -210, "TRANSFERS", "TRANSFERS_CREDIT_CARD_PAYMENT", "7781", "imported; payment_excluded_from_expenses"));
    wells.push(cashRow(`wf-pay-${month}`, day(1), "Northwind Payroll", -5200, "INCOME", "INCOME_SALARY", "2208"));
    wells.push(cashRow(`wf-mort-${month}`, day(1), "Harbor Mortgage", 1840, "HOUSING", "HOUSING_MORTGAGE", "2208"));
    wells.push(cashRow(`wf-util-${month}`, day(6), "City Power", 128 + (monthIndex % 3) * 7, "BILLS_UTILITIES", "BILLS_UTILITIES_GAS_ELECTRICITY", "2208"));
    wells.push(cashRow(`wf-chase-${month}`, day(18), "Chase Credit Card Payment", 640 + monthIndex * 3, "TRANSFERS", "TRANSFERS_CREDIT_CARD_PAYMENT", "2208", "imported; transfer_excluded_from_income_and_expenses"));
    wells.push(cashRow(`wf-gem-${month}`, day(20), "Gemini Card Payment", 210, "TRANSFERS", "TRANSFERS_CREDIT_CARD_PAYMENT", "2208"));
    wells.push(cashRow(`wf-apple-${month}`, day(22), "Apple Card Payment", 190, "TRANSFERS", "TRANSFERS_CREDIT_CARD_PAYMENT", "2208"));
    wells.push(cashRow(`wf-target-${month}`, day(16), "Target Card", 74.25, "TRANSFERS", "TRANSFERS_CREDIT_CARD_PAYMENT", "2208"));
    apple.push([day(8), day(9), "CORNER BAKERY", "Corner Bakery", "Restaurants", "Purchase", 11.4, "Alex Rivera"]);
    apple.push([day(22), day(22), "ACH DEPOSIT INTERNET TRANSFER", "Apple Card Payment", "Payment", "Payment", -190, "Alex Rivera"]);
  });

  chase.push(cashRow("chase-dup", "2026-06-04", "Greenmarket", 86, "GROCERIES", "GROCERIES_GROCERIES", "4412"));
  chase.push(cashRow("chase-dup", "2026-06-04", "Greenmarket", 86, "GROCERIES", "GROCERIES_GROCERIES", "4412"));
  chase.push(cashRow("chase-refund", "2026-08-12", "Cedar Market", -24.5, "SHOPPING", "SHOPPING_ONLINE", "4412"));
  gemini.push(cashRow("gem-credit", "2026-11-17", "Harbor Club", -40, "OTHER", "OTHER_OTHER", "7781", "needs_review"));
  wells.push(cashRow("wf-div", "2026-10-07", "Northwind Dividend", -86.2, "INCOME", "INCOME_DIVIDENDS", "2208"));
  wells.push(cashRow("wf-zelle", "2026-09-10", "Zelle to Cleaning Co", 160, "HOUSING", "HOUSING_CLEANING", "2208"));
  apple.push(["2026-07-02", "2026-07-03", "SHOE RETURN", "Trail Shop", "Credit", "Credit", -48, "Alex Rivera"]);

  const fidelity = [
    ["fid-pos-1", "2026-08-27", "", "Sample 401k", "1001", "401k", "IDX500", "Opening position", 100, 40, 4000, 0, "position", "opening_position", "USD", false, "2026-08-27 08:40:00 ET", "provider_snapshot"],
    ["fid-div-1", "2026-09-28", "", "Sample 401k", "1001", "401k", "BOND1", "Bond dividend", 2, 0, -36.5, 0, "cash", "dividend", "USD", false, "2027-01-01 08:00:00 ET", "imported"],
    ["fid-fee-1", "2026-12-29", "", "Sample 401k", "1001", "401k", "IDX500", "Fund fee", -0.2, 0, 8.4, 0, "fee", "fee", "USD", false, "2027-01-01 08:00:00 ET", "needs_review"],
    ["fid-contrib-1", "2026-12-15", "", "Sample 401k", "1001", "401k", "IDX500", "Contribution", 5, 42, 210, 0, "buy", "contribution", "USD", false, "2027-01-01 08:00:00 ET", "imported"],
  ];
  const betterment = [
    ["bet-pos-1", "2026-08-26", "", "Sample Brokerage", "2002", "brokerage", "VTI", "Opening position", 20, 250, 5000, 0, "position", "opening_position", "USD", false, "2026-08-26 17:36:45 ET", "reconciled_to_statement"],
    ["bet-div-1", "2026-07-02", "", "Sample Brokerage", "2002", "brokerage", "VTI", "Dividend Payment", "", "", 42.1, 0, "dividend", "dividend", "USD", false, "2026-08-26 17:36:45 ET", "imported"],
    ["bet-fee-1", "2026-07-01", "", "Sample Brokerage", "2002", "brokerage", "CUR:USD", "Advisory Fee", "", "", -12.4, 0, "fee", "advisory fee", "USD", true, "2026-08-26 17:36:45 ET", "imported"],
    ["bet-buy-1", "2026-06-08", "", "Sample Brokerage", "2002", "brokerage", "VTI", "Trade Activity", 1, 240, 240, 0, "trade", "trade activity", "USD", false, "2026-08-26 17:36:45 ET", "imported"],
  ];
  const empower = [
    ["emp-pos-1", "2026-08-26", "", "Sample Workplace Plan", "", "401k", "LIFE2040", "Opening position", 800, 20, 16000, 0, "position", "opening_position", "USD", false, "2026-08-26 17:47:14 ET", "reconciled_to_statement"],
    ["emp-con-1", "2026-12-12", "", "Sample Workplace Plan", "3003", "401k", "LIFE2040", "Contribution", 10, 21, 210, 0, "buy", "contribution", "USD", false, "2027-01-01 08:00:00 ET", "imported"],
    ["emp-con-2", "2027-01-01", "", "Sample Workplace Plan", "3003", "401k", "LIFE2040", "Contribution", 11, 21, 231, 0, "buy", "contribution", "USD", false, "2027-01-01 08:00:00 ET", "imported"],
  ];
  const vanguard = [
    ["van-buy-1", "2026-02-04", "2026-02-03", "SPY", "Buy", 3, 500, 1500, 0, "buy", "buy", "4004", "2026-08-26 historical import", "historical_import"],
    ["van-sell-1", "2026-02-12", "2026-02-11", "GLD", "Sell", -2, 200, -400, 0, "sell", "sell", "4004", "2026-08-26 historical import", "historical_import"],
    ["van-div-1", "2026-12-31", "2026-12-31", "SPY", "Dividend", 0, 0, -18.4, 0, "cash", "dividend", "4004", "2027-01-01 08:00:00 ET", "imported"],
    ["van-sweep-1", "2026-12-31", "2026-12-31", "VMFXX", "Sweep in", 0, 1, 18.4, 0, "cash", "withdrawal", "", "2027-01-01 08:00:00 ET", "needs_review"],
  ];
  const sync = [
    ["2027-01-01 08:10:00 ET", "Chase", "4412", "2027-01-01 07:40:00 ET", 12, 4, "success", "Sample sync"],
    ["2027-01-01 08:10:00 ET", "Wells Fargo", "2208", "2027-01-01 07:28:00 ET", 18, 6, "success", "Sample sync"],
    ["2027-01-01 08:10:00 ET", "Gemini", "7781", "2027-01-01 07:55:00 ET", 9, 3, "needs_review", "Sample dispute credit waiting on review; [object Object],[object Object] already present"],
    ["2027-01-01 08:12:00 ET", "AppleCard", "", "unknown", 20, 5, "success", "Sample Apple Card tab already on the sheet"],
    ["2027-01-01 08:10:00 ET", "Vanguard", "4004", "2027-01-01 07:12:00 ET", 8, 2, "needs_review", "Sample sweep classification"],
    ["2027-01-01 08:10:00 ET", "Fidelity", "1001", "2026-12-31 09:06:00 ET", 6, 2, "needs_review", "Sample fee rows"],
    ["2027-01-01 08:10:00 ET", "Betterment", "2002", "2027-01-01 02:11:00 ET", 5, 1, "success", "Sample sync"],
    ["2027-01-01 08:10:00 ET", "Empower", "3003", "2027-01-01 03:31:00 ET", 3, 1, "success", "Sample sync"],
    ["2026-10-09 12:15:00 ET", "Betterment", "2002", "unknown", 0, 0, "failed", "Older failed run kept for history"],
    ["2026-10-09 12:00:00 ET", "WellsFargo", "2208", "unknown", 0, 0, "failed", "Stale spelling of the same Wells Fargo account"],
    ["2026-08-26 17:47:14 ET", "Empower", "", "unknown", 1, 1, "needs_review", "Sample statement valuation with no last4"],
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
    holdings: table(
      ["snapshot_date", "institution", "account_last4", "account_name", "symbol", "description", "quantity", "price", "value"],
      [
        ["2026-12-31", "fidelity", "1001", "Sample 401k", "IDX500", "Sample index fund", 110, 42, 4620],
        ["2026-12-31", "Betterment", "2002", "Sample Brokerage", "VTI", "Sample total market", 22, 255, 5610],
        ["2026-08-26", "Empower", "3003", "Sample Workplace Plan", "LIFE2040", "Older snapshot", 800, 20, 16000],
        ["2026-12-31", "Empower", "3003", "Sample Workplace Plan", "LIFE2040", "Sample target fund", 840, 21, 17640],
      ],
    ),
  };
}

export async function loadSampleLedger(): Promise<Ledger> {
  return ledgerFromWorkbook(sampleWorkbook(), "sample");
}

export const sampleSource: DataSource = {
  id: "sample",
  load: loadSampleLedger,
};
