import { addDays, endOfMonth, inRange, monthKey, type DateRange } from "./dates";
import { classifyAll, merchantKey, needsReview, prettyCategory, type ClassifiedCash } from "./classify";
import { normalizeMerchant } from "../data/merchants";
import type { CashSource, InvestmentActivity, Ledger, SourceId, SyncEntry } from "../data/types";
import { accountLabel, cleanSyncNotes, compareInstitutions, foldBlankMasks, normalizeInstitution } from "./sources";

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

export type NamedAmount = { name: string; amount: number; count: number; category?: string; estimate?: boolean };

export type MonthPoint = { month: string; expenses: number; income: number };

export type DayPoint = { date: string; expenses: number };
export type DayDetail = DayPoint & { count: number; merchants: { name: string; amount: number }[] };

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
  institution: string;
  mask: string | null;
  lastRun: string | null;
  providerUpdatedAt: string | null;
  status: string;
  rowsAppended: number;
  notes: string;
  flaggedOpen: number;
};

const CARD_SOURCES = new Set(["chase", "gemini", "apple-card"]);

export function filterCash(rows: ClassifiedCash[], range: DateRange, source: SourceFilter): ClassifiedCash[] {
  return rows.filter((row) => inRange(row.date, range.start, range.end) && (source === "all" || row.source === source));
}

export function summarize(rows: ClassifiedCash[], incomeRows: ClassifiedCash[], reviewed: Iterable<string> = []): Totals {
  const reviewedIds = new Set(reviewed);
  let spent = 0;
  let refunds = 0;
  let transfers = 0;
  let estimatedSpend = 0;
  let reviewCount = 0;
  let transactionCount = 0;
  for (const row of rows) {
    if (needsReview(row.reconciliationStatus) && !reviewedIds.has(row.id)) reviewCount += 1;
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

export const DEFAULT_PAYCHECK_GRACE_DAYS = 5;

export function clampGraceDays(value: number): number {
  if (!Number.isFinite(value)) return DEFAULT_PAYCHECK_GRACE_DAYS;
  return Math.min(15, Math.max(0, Math.round(value)));
}

/** Last `graceDays` of a month belong to the following pay month. */
export function incomePayMonth(date: string, graceDays: number): string {
  const grace = clampGraceDays(graceDays);
  const month = date.slice(0, 7);
  if (grace <= 0) return month;
  const end = endOfMonth(date);
  const windowStart = addDays(end, -(grace - 1));
  if (date < windowStart || date > end) return month;
  const [year, mon] = month.split("-").map(Number);
  return mon === 12 ? `${year + 1}-01` : `${year}-${String(mon + 1).padStart(2, "0")}`;
}

function nextMonthStart(payMonth: string): string {
  const [year, mon] = payMonth.split("-").map(Number);
  return mon === 12 ? `${year + 1}-01-01` : `${year}-${String(mon + 1).padStart(2, "0")}-01`;
}

export function incomeShiftNote(rows: ClassifiedCash[], range: DateRange, graceDays: number, today: string): string | null {
  const grace = clampGraceDays(graceDays);
  if (grace <= 0) return null;
  const included = rows.filter((row) => row.kind === "income" && row.date < range.start && incomeInRange(row, range, grace, today));
  const excluded = rows.filter((row) => row.kind === "income" && inRange(row.date, range.start, range.end) && !incomeInRange(row, range, grace, today));
  const parts: string[] = [];
  if (included.length) {
    const amount = included.reduce((sum, row) => sum + row.incomeAmount, 0);
    const sample = included.map((row) => row.date).sort()[0];
    parts.push(`+${formatShiftMoney(amount)} paid ${formatShiftDay(sample)} counted in ${formatShiftMonth(range.start)}`);
  }
  if (excluded.length) {
    const amount = excluded.reduce((sum, row) => sum + row.incomeAmount, 0);
    const sample = excluded.map((row) => row.date).sort()[0];
    const next = incomePayMonth(sample, grace);
    parts.push(`−${formatShiftMoney(amount)} paid ${formatShiftDay(sample)} counted in ${formatShiftMonth(`${next}-01`)}`);
  }
  return parts.length ? parts.join(" · ") : null;
}

function formatShiftMoney(amount: number): string {
  return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(amount);
}

function formatShiftDay(date: string): string {
  return new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "UTC" }).format(new Date(`${date}T12:00:00Z`));
}

function formatShiftMonth(date: string): string {
  return new Intl.DateTimeFormat("en-US", { month: "short", timeZone: "UTC" }).format(new Date(`${date}T12:00:00Z`));
}

function incomeInRange(row: ClassifiedCash, range: DateRange, graceDays: number, today: string): boolean {
  if (row.kind !== "income") return false;
  const grace = clampGraceDays(graceDays);
  const payMonth = incomePayMonth(row.date, grace);
  const startMonth = range.start.slice(0, 7);
  const endMonth = range.end.slice(0, 7);
  if (payMonth >= startMonth && payMonth <= endMonth) {
    if (row.date > range.end) return false;
    if (row.date < range.start) return payMonth === startMonth;
    return true;
  }
  if (row.date < range.start || row.date > range.end) return false;
  const keepUntilNextMonth = (range.preset === "month" || range.preset === "all") && today < nextMonthStart(payMonth);
  return keepUntilNextMonth;
}

export function incomeBaseline(all: ClassifiedCash[], range: DateRange, graceDays = 0, today = range.end): ClassifiedCash[] {
  return all.filter((row) => incomeInRange(row, range, graceDays, today));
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

export function monthlyTrend(rows: ClassifiedCash[], incomeRows: ClassifiedCash[], graceDays = 0): MonthPoint[] {
  const map = new Map<string, MonthPoint>();
  for (const row of rows) {
    if (row.kind !== "spend" && row.kind !== "refund") continue;
    const month = monthKey(row.date);
    const point = map.get(month) ?? { month, expenses: 0, income: 0 };
    point.expenses += row.spendAmount;
    map.set(month, point);
  }
  for (const row of incomeRows) {
    const month = incomePayMonth(row.date, graceDays);
    const point = map.get(month) ?? { month, expenses: 0, income: 0 };
    point.income += row.incomeAmount;
    map.set(month, point);
  }
  return [...map.values()].sort((a, b) => a.month.localeCompare(b.month));
}

export function dailySpend(rows: ClassifiedCash[]): DayPoint[] {
  return dailyDetails(rows).map(({ date, expenses }) => ({ date, expenses }));
}

export function dailyDetails(rows: ClassifiedCash[]): DayDetail[] {
  const map = new Map<string, { expenses: number; count: number; merchants: Map<string, number> }>();
  for (const row of rows) {
    if (row.kind !== "spend" && row.kind !== "refund") continue;
    const current = map.get(row.date) ?? { expenses: 0, count: 0, merchants: new Map<string, number>() };
    current.expenses += row.spendAmount;
    current.count += 1;
    current.merchants.set(row.merchant, (current.merchants.get(row.merchant) ?? 0) + row.spendAmount);
    map.set(row.date, current);
  }
  return [...map].map(([date, value]) => ({
    date,
    expenses: value.expenses,
    count: value.count,
    merchants: [...value.merchants].map(([name, amount]) => ({ name, amount })).sort((a, b) => b.amount - a.amount).slice(0, 3),
  })).sort((a, b) => a.date.localeCompare(b.date));
}

export function accountSlices(rows: ClassifiedCash[], incomeRows: ClassifiedCash[]): AccountSlice[] {
  const map = new Map<string, AccountSlice>();
  for (const row of rows) {
    const id = `${normalizeInstitution(row.source) ?? row.source}:${row.accountMask ?? "card"}`;
    const current = map.get(id) ?? {
      id,
      name: accountLabel(row.source, row.accountMask),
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
    const id = `${normalizeInstitution(row.source) ?? row.source}:${row.accountMask ?? "card"}`;
    const current = map.get(id) ?? {
      id,
      name: accountLabel(row.source, row.accountMask),
      mask: row.accountMask,
      spent: 0,
      income: 0,
      count: 0,
    };
    current.income += row.incomeAmount;
    map.set(id, current);
  }
  return [...map.values()].sort((a, b) => compareInstitutions(a.name, b.name) || b.spent - a.spent);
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
      account: accountLabel(row.source, row.accountMask),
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

export function investmentSummaries(rows: InvestmentActivity[], range: DateRange, reviewed: Iterable<string> = []): InvestSummary[] {
  const reviewedIds = new Set(reviewed);
  const sources = ["fidelity", "betterment", "empower", "vanguard"] as const;
  return sources.map((source) => {
    const slice = rows.filter((row) => row.source === source && inRange(row.date, range.start, range.end) && row.type !== "position");
    const summary: InvestSummary = {
      source: source[0].toUpperCase() + source.slice(1),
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
      if (needsReview(row.reconciliationStatus) && !reviewedIds.has(row.id)) summary.reviewCount += 1;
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

export function sourceFreshness(
  log: SyncEntry[],
  flagged: { source: string; accountMask: string | null; id: string; reconciliationStatus: string }[] = [],
  reviewed: Iterable<string> = [],
): Freshness[] {
  const reviewedIds = new Set(reviewed);
  const folded = foldBlankMasks(log.map((entry) => ({
    institution: entry.source,
    mask: entry.accountMask,
    at: entry.runAt,
    entry,
  }))).map((item) => ({ ...item.entry, accountMask: item.mask }));
  const latest = new Map<string, SyncEntry>();
  for (const entry of folded) {
    const institution = normalizeInstitution(entry.source) ?? entry.source;
    const key = `${institution}|${entry.accountMask ?? ""}`;
    const current = latest.get(key);
    if (!current || entry.runAt >= current.runAt) latest.set(key, entry);
  }
  return [...latest.values()]
    .map((entry) => {
      const institution = normalizeInstitution(entry.source) ?? entry.source;
      const open = flagged.filter((row) => {
        const rowInstitution = normalizeInstitution(row.source) ?? row.source;
        return rowInstitution === institution
          && (row.accountMask ?? "") === (entry.accountMask ?? "")
          && needsReview(row.reconciliationStatus)
          && !reviewedIds.has(row.id);
      }).length;
      const cleared = /needs_review/i.test(entry.status) && open === 0;
      return {
        source: accountLabel(entry.source, entry.accountMask),
        institution: String(institution),
        mask: entry.accountMask,
        lastRun: entry.runAt,
        providerUpdatedAt: entry.providerUpdatedAt,
        status: cleared ? "success" : entry.status,
        rowsAppended: entry.rowsAppended,
        notes: cleanSyncNotes(entry.notes),
        flaggedOpen: open,
      };
    })
    .sort((a, b) => compareInstitutions(a.institution, b.institution) || (a.mask ?? "").localeCompare(b.mask ?? ""));
}

export function historyStart(ledger: Ledger): string | undefined {
  const dates = [...ledger.cash.map((row) => row.date), ...ledger.investments.map((row) => row.date)].filter(Boolean).sort();
  return dates[0];
}

export function prepareLedger(ledger: Ledger) {
  return classifyAll(ledger.cash).map((row) => ({
    ...row,
    rawMerchant: row.rawMerchant ?? row.merchant,
    merchant: normalizeMerchant(row.merchant, row.description),
  }));
}

export function searchTransactions(rows: ClassifiedCash[], query: string): ClassifiedCash[] {
  const needle = query.trim().toLowerCase();
  if (!needle) return rows;
  return rows.filter((row) => `${row.merchant} ${row.description} ${row.category} ${row.categoryDetailed} ${row.accountName} ${row.accountMask ?? ""} ${row.purchasedBy ?? ""}`.toLowerCase().includes(needle));
}

export { CARD_SOURCES };
export type { SourceId };
