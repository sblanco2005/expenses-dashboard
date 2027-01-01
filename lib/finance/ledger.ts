import { inRange, monthKey, type DateRange } from "./dates";
import { classifyAll, merchantKey, needsReview, prettyCategory, type ClassifiedCash } from "./classify";
import type { CashSource, InvestmentActivity, Ledger, SourceId, SyncEntry } from "../data/types";

export type SourceFilter = "all" | CashSource;

export type Totals = {
  spent: number;
  income: number;
  net: number;
  savingsRate: number | null;
  refunds: number;
  transfers: number;
  transactionCount: number;
  estimatedSpend: number;
  reviewCount: number;
};

export type NamedAmount = { name: string; amount: number; count: number; category?: string };

export type MonthPoint = { month: string; expenses: number; income: number };

export type DayPoint = { date: string; expenses: number };

export type RecurringItem = {
  merchant: string;
  category: string;
  account: string;
  monthly: number;
  months: number;
  lastDate: string;
  kind: "subscription" | "bill" | "other";
};

export type AlertItem = {
  id: string;
  date: string;
  merchant: string;
  amount: number;
  reason: string;
  source: string;
};

export type AccountSlice = {
  id: string;
  name: string;
  mask: string | null;
  spent: number;
  income: number;
  count: number;
};

export type InvestSummary = {
  source: string;
  dividends: number;
  contributions: number;
  buys: number;
  sells: number;
  fees: number;
  transfers: number;
  reviewCount: number;
  latestDate: string | null;
};

export type Freshness = {
  source: string;
  lastRun: string | null;
  providerUpdatedAt: string | null;
  status: string;
  rowsAppended: number;
  notes: string;
};

const CARD_SOURCES = new Set(["chase", "gemini", "apple-card"]);

export function filterCash(rows: ClassifiedCash[], range: DateRange, source: SourceFilter): ClassifiedCash[] {
  return rows.filter((row) => inRange(row.date, range.start, range.end) && (source === "all" || row.source === source));
}

export function summarize(rows: ClassifiedCash[], incomeRows: ClassifiedCash[]): Totals {
  let spent = 0;
  let refunds = 0;
  let transfers = 0;
  let estimatedSpend = 0;
  let reviewCount = 0;
  let transactionCount = 0;
  for (const row of rows) {
    if (needsReview(row.reconciliationStatus)) reviewCount += 1;
    if (row.kind === "transfer") transfers += Math.abs(row.amount);
    if (row.kind === "spend" || row.kind === "refund") {
      spent += row.spendAmount;
      transactionCount += 1;
      if (row.kind === "refund") refunds += Math.abs(row.amount);
      if (row.estimated) estimatedSpend += row.spendAmount;
    }
  }
  const income = incomeRows.reduce((sum, row) => sum + row.incomeAmount, 0);
  const net = income - spent;
  return {
    spent,
    income,
    net,
    savingsRate: income > 0 ? net / income : null,
    refunds,
    transfers,
    transactionCount,
    estimatedSpend,
    reviewCount,
  };
}

export function incomeBaseline(all: ClassifiedCash[], range: DateRange): ClassifiedCash[] {
  return all.filter((row) => row.kind === "income" && inRange(row.date, range.start, range.end));
}

export function categoryBreakdown(rows: ClassifiedCash[]): NamedAmount[] {
  const map = new Map<string, NamedAmount>();
  for (const row of rows) {
    if (row.kind !== "spend" && row.kind !== "refund") continue;
    const current = map.get(row.category) ?? { name: row.category, amount: 0, count: 0 };
    current.amount += row.spendAmount;
    current.count += 1;
    map.set(row.category, current);
  }
  return [...map.values()].filter((row) => Math.abs(row.amount) > 0.004).sort((a, b) => b.amount - a.amount);
}

export function merchantBreakdown(rows: ClassifiedCash[], category?: string | null): NamedAmount[] {
  const map = new Map<string, NamedAmount>();
  for (const row of rows) {
    if (row.kind !== "spend" && row.kind !== "refund") continue;
    if (category && row.category !== category) continue;
    const key = merchantKey(row.merchant);
    const current = map.get(key) ?? { name: row.merchant, amount: 0, count: 0, category: row.category };
    current.amount += row.spendAmount;
    current.count += 1;
    map.set(key, current);
  }
  return [...map.values()].sort((a, b) => b.amount - a.amount);
}

export function monthlyTrend(rows: ClassifiedCash[], incomeRows: ClassifiedCash[]): MonthPoint[] {
  const map = new Map<string, MonthPoint>();
  for (const row of rows) {
    if (row.kind !== "spend" && row.kind !== "refund") continue;
    const month = monthKey(row.date);
    const point = map.get(month) ?? { month, expenses: 0, income: 0 };
    point.expenses += row.spendAmount;
    map.set(month, point);
  }
  for (const row of incomeRows) {
    const month = monthKey(row.date);
    const point = map.get(month) ?? { month, expenses: 0, income: 0 };
    point.income += row.incomeAmount;
    map.set(month, point);
  }
  return [...map.values()].sort((a, b) => a.month.localeCompare(b.month));
}

export function dailySpend(rows: ClassifiedCash[]): DayPoint[] {
  const map = new Map<string, number>();
  for (const row of rows) {
    if (row.kind !== "spend" && row.kind !== "refund") continue;
    map.set(row.date, (map.get(row.date) ?? 0) + row.spendAmount);
  }
  return [...map].map(([date, expenses]) => ({ date, expenses })).sort((a, b) => a.date.localeCompare(b.date));
}

export function accountSlices(rows: ClassifiedCash[], incomeRows: ClassifiedCash[]): AccountSlice[] {
  const map = new Map<string, AccountSlice>();
  for (const row of rows) {
    const id = `${row.source}:${row.accountMask ?? "card"}`;
    const current = map.get(id) ?? {
      id,
      name: row.accountMask ? `${row.accountName} ••${row.accountMask}` : row.accountName,
      mask: row.accountMask,
      spent: 0,
      income: 0,
      count: 0,
    };
    if (row.kind === "spend" || row.kind === "refund") {
      current.spent += row.spendAmount;
      current.count += 1;
    }
    map.set(id, current);
  }
  for (const row of incomeRows) {
    const id = `${row.source}:${row.accountMask ?? "card"}`;
    const current = map.get(id) ?? {
      id,
      name: row.accountMask ? `${row.accountName} ••${row.accountMask}` : row.accountName,
      mask: row.accountMask,
      spent: 0,
      income: 0,
      count: 0,
    };
    current.income += row.incomeAmount;
    map.set(id, current);
  }
  return [...map.values()].sort((a, b) => b.spent - a.spent);
}

const SUBSCRIPTION = /subscription|stream|spotify|netflix|hulu|disney|youtube|apple\.com\/bill|apple services|google|chatgpt|openai|anthropic|claude|audible|gym|fitness|club|membership|software|internet|xfinity|icloud/;
const BILL = /utility|utilities|electric|gas|water|sewer|pseg|telecom|phone|mobile|internet|insurance|mortgage|rent|loan|property|tax|comcast|verizon|vw credit|car payment/;

export function detectRecurring(rows: ClassifiedCash[]): RecurringItem[] {
  const groups = new Map<string, { merchant: string; category: string; account: string; months: Map<string, number>; lastDate: string }>();
  for (const row of rows) {
    if (row.kind !== "spend" || row.spendAmount <= 0) continue;
    const key = merchantKey(row.merchant);
    const group = groups.get(key) ?? {
      merchant: row.merchant,
      category: row.category,
      account: row.accountMask ? `${row.accountName} ••${row.accountMask}` : row.accountName,
      months: new Map<string, number>(),
      lastDate: row.date,
    };
    const month = monthKey(row.date);
    group.months.set(month, (group.months.get(month) ?? 0) + row.spendAmount);
    if (row.date > group.lastDate) group.lastDate = row.date;
    groups.set(key, group);
  }
  return [...groups.values()]
    .filter((group) => group.months.size >= 2)
    .map((group) => {
      const values = [...group.months.values()];
      const monthly = values.reduce((sum, value) => sum + value, 0) / values.length;
      const haystack = `${group.merchant} ${group.category}`.toLowerCase();
      const kind: RecurringItem["kind"] = SUBSCRIPTION.test(haystack) ? "subscription" : BILL.test(haystack) ? "bill" : "other";
      return { merchant: group.merchant, category: prettyCategory(group.category), account: group.account, monthly, months: group.months.size, lastDate: group.lastDate, kind };
    })
    .filter((item) => item.kind !== "other")
    .sort((a, b) => b.monthly - a.monthly);
}

export function detectAlerts(periodRows: ClassifiedCash[], history: ClassifiedCash[]): AlertItem[] {
  const spendHistory = history.filter((row) => row.kind === "spend" && row.spendAmount > 0);
  const amounts = spendHistory.map((row) => row.spendAmount).sort((a, b) => a - b);
  const p95 = amounts.length ? amounts[Math.min(amounts.length - 1, Math.floor(amounts.length * 0.95))] : 250;
  const merchantAvg = new Map<string, { sum: number; count: number }>();
  for (const row of spendHistory) {
    const key = merchantKey(row.merchant);
    const current = merchantAvg.get(key) ?? { sum: 0, count: 0 };
    current.sum += row.spendAmount;
    current.count += 1;
    merchantAvg.set(key, current);
  }
  const recurringKeys = new Set(detectRecurring(history).map((item) => merchantKey(item.merchant)));
  const best = new Map<string, AlertItem>();
  for (const row of periodRows) {
    if (row.kind !== "spend" || row.spendAmount <= 0) continue;
    const key = merchantKey(row.merchant);
    const stats = merchantAvg.get(key);
    const avg = stats && stats.count >= 3 ? stats.sum / stats.count : null;
    let reason: string | null = null;
    if (!recurringKeys.has(key) && row.spendAmount >= Math.max(400, p95)) reason = "Large transaction";
    else if (avg && row.spendAmount >= avg * 2.4 && row.spendAmount >= 75) reason = "Unusually high for this merchant";
    if (!reason) continue;
    const current = best.get(key);
    if (!current || row.spendAmount > current.amount) {
      best.set(key, { id: row.id, date: row.date, merchant: row.merchant, amount: row.spendAmount, reason, source: row.accountName });
    }
  }
  return [...best.values()].sort((a, b) => b.amount - a.amount).slice(0, 12);
}

function absAmount(value: number): number {
  return Math.abs(value);
}

export function investmentSummaries(rows: InvestmentActivity[], range: DateRange): InvestSummary[] {
  const sources = ["fidelity", "betterment", "empower", "vanguard"] as const;
  return sources.map((source) => {
    const slice = rows.filter((row) => row.source === source && inRange(row.date, range.start, range.end) && row.type !== "position");
    const summary: InvestSummary = {
      source,
      dividends: 0,
      contributions: 0,
      buys: 0,
      sells: 0,
      fees: 0,
      transfers: 0,
      reviewCount: 0,
      latestDate: slice[0]?.date ?? null,
    };
    for (const row of slice) {
      if (needsReview(row.reconciliationStatus)) summary.reviewCount += 1;
      const subtype = `${row.type} ${row.subtype} ${row.description}`.toLowerCase();
      if (subtype.includes("dividend")) summary.dividends += absAmount(row.amount);
      else if (subtype.includes("contribution")) summary.contributions += absAmount(row.amount);
      else if (row.type === "fee" || subtype.includes("fee")) summary.fees += absAmount(row.amount);
      else if (row.type === "sell" || subtype.includes("sell")) summary.sells += absAmount(row.amount);
      else if (row.type === "buy" || subtype.includes("buy") || subtype.includes("reinvestment") || subtype.includes("trade")) summary.buys += absAmount(row.amount);
      else if (row.type === "transfer" || subtype.includes("transfer")) summary.transfers += absAmount(row.amount);
    }
    return summary;
  });
}

export function latestHoldings(rows: InvestmentActivity[]): { source: string; asOf: string; value: number; positions: number }[] {
  const sources = ["fidelity", "betterment", "empower", "vanguard"] as const;
  return sources.map((source) => {
    const positions = rows.filter((row) => row.source === source && (row.type === "position" || row.subtype.includes("opening_position")));
    const asOf = positions.reduce((latest, row) => (row.date > latest ? row.date : latest), "");
    const latest = positions.filter((row) => row.date === asOf);
    return {
      source,
      asOf,
      value: latest.reduce((sum, row) => sum + row.amount, 0),
      positions: latest.length,
    };
  }).filter((row) => row.positions > 0);
}

const SOURCE_ALIASES: Record<string, string> = {
  chase: "Chase",
  "wells fargo": "Wells Fargo",
  wellsfargo: "Wells Fargo",
  gemini: "Gemini",
  applecard: "Apple Card",
  "apple card": "Apple Card",
  fidelity: "Fidelity",
  betterment: "Betterment",
  empower: "Empower",
  vanguard: "Vanguard",
};

export function sourceFreshness(log: SyncEntry[]): Freshness[] {
  const latest = new Map<string, SyncEntry>();
  for (const entry of log) {
    const key = `${entry.source}|${entry.accountMask ?? ""}`;
    const current = latest.get(key);
    if (!current || entry.runAt > current.runAt) latest.set(key, entry);
  }
  return [...latest.values()]
    .map((entry) => ({
      source: `${SOURCE_ALIASES[entry.source.toLowerCase()] ?? entry.source}${entry.accountMask ? ` ••${entry.accountMask}` : ""}`,
      lastRun: entry.runAt,
      providerUpdatedAt: entry.providerUpdatedAt,
      status: entry.status,
      rowsAppended: entry.rowsAppended,
      notes: entry.notes,
    }))
    .sort((a, b) => a.source.localeCompare(b.source));
}

export function historyStart(ledger: Ledger): string | undefined {
  const dates = [...ledger.cash.map((row) => row.date), ...ledger.investments.map((row) => row.date)].filter(Boolean).sort();
  return dates[0];
}

export function prepareLedger(ledger: Ledger) {
  return classifyAll(ledger.cash);
}

export function searchTransactions(rows: ClassifiedCash[], query: string): ClassifiedCash[] {
  const needle = query.trim().toLowerCase();
  if (!needle) return rows;
  return rows.filter((row) => `${row.merchant} ${row.description} ${row.category} ${row.categoryDetailed} ${row.accountName} ${row.accountMask ?? ""} ${row.purchasedBy ?? ""}`.toLowerCase().includes(needle));
}

export { CARD_SOURCES };
export type { SourceId };
