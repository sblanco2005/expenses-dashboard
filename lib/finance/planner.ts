import { daysBetween, endOfMonth, monthKey, type DateRange } from "./dates";
import { merchantKey, prettyCategory, type ClassifiedCash } from "./classify";
import { monthlyTrend, type MonthPoint } from "./ledger";

export type ScenarioRule = {
  kind: "merchant" | "category";
  key: string;
  label: string;
  mode: "exclude" | "override";
  /** Expected annual amount when mode is override. Pro-rated to the selected period. */
  amount: number;
};

export type Scenario = {
  id: string;
  name: string;
  rules: ScenarioRule[];
  savingsRate: number;
  taxRate: number;
  pretax401k: number;
  roth401k: number;
  /** The original plan. It can be reset, and it cannot be deleted. */
  base?: boolean;
};

export type PlannerAssumptions = Pick<Scenario, "savingsRate" | "taxRate" | "pretax401k" | "roth401k">;

export const DEFAULT_ASSUMPTIONS: PlannerAssumptions = {
  savingsRate: 0,
  taxRate: 0.35,
  pretax401k: 0.07,
  roth401k: 0.03,
};

export function completeMonths(points: MonthPoint[], range: DateRange, today: string): { included: MonthPoint[]; partial: MonthPoint[] } {
  const included: MonthPoint[] = [];
  const partial: MonthPoint[] = [];
  for (const point of points) {
    const start = `${point.month}-01`;
    const end = endOfMonth(start);
    const fullyCovered = range.start <= start && range.end >= end;
    const finished = today > end;
    if (fullyCovered && finished) included.push(point);
    else partial.push(point);
  }
  return { included, partial };
}

export function filteredMonthlySpend(
  rows: ClassifiedCash[],
  incomeRows: ClassifiedCash[],
  range: DateRange,
  today: string,
  filter: { category?: string | null; merchant?: string | null },
): { label: string; spend: number; months: number } | null {
  if (!filter.category && !filter.merchant) return null;
  const sliced = rows.filter((row) => {
    if (row.kind !== "spend" && row.kind !== "refund") return false;
    if (filter.category && row.category !== filter.category) return false;
    if (filter.merchant && merchantKey(row.merchant) !== merchantKey(filter.merchant)) return false;
    return true;
  });
  const complete = completeMonths(monthlyTrend(sliced, []), range, today);
  const average = averageMonths(complete.included);
  const label = filter.merchant || prettyCategory(filter.category ?? "");
  return { label, spend: average.spend, months: average.months };
}

export function averageMonths(points: MonthPoint[]): { spend: number; income: number; gap: number; months: number } {
  const months = points.length;
  if (!months) return { spend: 0, income: 0, gap: 0, months: 0 };
  const spend = points.reduce((sum, point) => sum + point.expenses, 0) / months;
  const income = points.reduce((sum, point) => sum + point.income, 0) / months;
  return { spend, income, gap: income - spend, months };
}

function ruleMatches(row: ClassifiedCash, rule: ScenarioRule | null | undefined): boolean {
  if (!rule || (rule.kind !== "category" && rule.kind !== "merchant")) return false;
  if (rule.kind === "category") return row.category === rule.key;
  return merchantKey(row.merchant) === rule.key;
}

export function scenarioHasAdjustments(scenario: Scenario | null | undefined): boolean {
  return Boolean(scenario?.rules?.length);
}

export function prorateAnnual(annual: number, range: DateRange): number {
  const days = daysBetween(range.start, range.end) + 1;
  return annual * (days / 365);
}

export function adjustedSpendRows(rows: ClassifiedCash[], rules: ScenarioRule[], range?: DateRange): { rows: ClassifiedCash[]; removed: number; added: number } {
  let next = rows.filter((row) => row.kind === "spend" || row.kind === "refund");
  let removed = 0;
  let added = 0;
  for (const rule of rules ?? []) {
    if (!rule || (rule.kind !== "category" && rule.kind !== "merchant") || !rule.key) continue;
    const matched = next.filter((row) => ruleMatches(row, rule));
    const matchedSpend = matched.reduce((sum, row) => sum + row.spendAmount, 0);
    next = next.filter((row) => !ruleMatches(row, rule));
    removed += matchedSpend;
    if (rule.mode === "override") {
      const periodAmount = range ? prorateAnnual(rule.amount, range) : rule.amount;
      added += periodAmount;
      const months = range ? monthsInRange(range) : [matched[0]?.date?.slice(0, 7) ?? "1970-01"];
      const share = periodAmount / Math.max(1, months.length);
      for (const month of months) {
        next = [...next, {
          ...(matched[0] ?? rows[0]),
          id: `override-${rule.kind}-${rule.key}-${month}`,
          merchant: rule.label,
          category: rule.kind === "category" ? rule.key : (matched[0]?.category ?? "OTHER"),
          kind: "spend",
          spendAmount: share,
          incomeAmount: 0,
          amount: share,
          date: `${month}-15`,
        }];
      }
    }
  }
  return { rows: next, removed, added };
}

function monthsInRange(range: DateRange): string[] {
  const months: string[] = [];
  let cursor = range.start.slice(0, 7);
  const end = range.end.slice(0, 7);
  while (cursor <= end) {
    months.push(cursor);
    const [year, month] = cursor.split("-").map(Number);
    cursor = month === 12 ? `${year + 1}-01` : `${year}-${String(month + 1).padStart(2, "0")}`;
  }
  return months;
}

export function applyScenarioRows(rows: ClassifiedCash[], scenario: Scenario | null | undefined, range: DateRange): ClassifiedCash[] {
  if (!scenarioHasAdjustments(scenario)) return rows;
  const adjusted = adjustedSpendRows(rows, scenario?.rules ?? [], range).rows;
  const passthrough = rows.filter((row) => row.kind !== "spend" && row.kind !== "refund");
  return [...adjusted, ...passthrough];
}

export function requiredTakeHome(adjustedMonthlySpend: number, savingsRate: number): number {
  const rate = Math.min(0.95, Math.max(0, savingsRate));
  return adjustedMonthlySpend / (1 - rate);
}

export function requiredGross(monthlyTakeHome: number, assumptions: PlannerAssumptions): number | null {
  const keep = 1 - assumptions.taxRate - assumptions.pretax401k - assumptions.roth401k;
  if (keep <= 0) return null;
  return (monthlyTakeHome * 12) / keep;
}

export function impliedGross(monthlyIncome: number, assumptions: PlannerAssumptions): number | null {
  return requiredGross(monthlyIncome, assumptions);
}

export function buildPlanner(
  spendRows: ClassifiedCash[],
  incomeRows: ClassifiedCash[],
  range: DateRange,
  today: string,
  scenario: Scenario,
) {
  const actualPoints = monthlyTrend(spendRows, incomeRows);
  const adjusted = adjustedSpendRows(spendRows, scenario.rules ?? [], range);
  const adjustedPoints = monthlyTrend(adjusted.rows, incomeRows);
  const actualComplete = completeMonths(actualPoints, range, today);
  const adjustedComplete = completeMonths(adjustedPoints, range, today);
  const actual = averageMonths(actualComplete.included);
  const adjustedAvg = averageMonths(adjustedComplete.included);
  const adjustedGap = adjustedAvg.income - adjustedAvg.spend;
  const takeHome = requiredTakeHome(adjustedAvg.spend, scenario.savingsRate);
  return {
    months: actualPoints,
    adjustedMonths: adjustedPoints,
    partialMonths: actualComplete.partial.map((point) => point.month),
    actual,
    adjusted: { ...adjustedAvg, gap: adjustedGap },
    removed: adjusted.removed,
    added: adjusted.added,
    takeHome,
    gross: requiredGross(takeHome, scenario),
    impliedGross: impliedGross(actual.income, scenario),
  };
}

export function filterPickerOptions(
  options: { merchants: { key: string; label: string; amount: number }[]; categories: { key: string; label: string; amount: number }[] },
  query: string,
  limits = { merchants: 12, categories: 8 },
) {
  const needle = query.trim().toLowerCase();
  return {
    merchants: options.merchants.filter((item) => !needle || item.label.toLowerCase().includes(needle)).slice(0, limits.merchants),
    categories: options.categories.filter((item) => !needle || item.label.toLowerCase().includes(needle)).slice(0, limits.categories),
  };
}

export function pickerOptions(rows: ClassifiedCash[]): { merchants: { key: string; label: string; amount: number }[]; categories: { key: string; label: string; amount: number }[] } {
  const merchants = new Map<string, { key: string; label: string; amount: number }>();
  const categories = new Map<string, { key: string; label: string; amount: number }>();
  for (const row of rows) {
    if (row.kind !== "spend" && row.kind !== "refund") continue;
    const mKey = merchantKey(row.merchant);
    const merchant = merchants.get(mKey) ?? { key: mKey, label: row.merchant, amount: 0 };
    merchant.amount += row.spendAmount;
    merchants.set(mKey, merchant);
    const category = categories.get(row.category) ?? { key: row.category, label: prettyCategory(row.category), amount: 0 };
    category.amount += row.spendAmount;
    categories.set(row.category, category);
  }
  return {
    merchants: [...merchants.values()].sort((a, b) => b.amount - a.amount),
    categories: [...categories.values()].sort((a, b) => b.amount - a.amount),
  };
}

export function blankScenario(name = "Base plan", base = name === "Base plan"): Scenario {
  return { id: base ? "base" : `scenario-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, name, rules: [], base, ...DEFAULT_ASSUMPTIONS };
}

export { monthKey };
