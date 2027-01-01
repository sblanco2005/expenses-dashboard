import { endOfMonth, monthKey, type DateRange } from "./dates";
import { merchantKey, prettyCategory, type ClassifiedCash } from "./classify";
import { monthlyTrend, type MonthPoint } from "./ledger";

export type ScenarioRule = {
  kind: "merchant" | "category";
  key: string;
  label: string;
  mode: "exclude" | "override";
  /** Expected amount for the selected period when mode is override. */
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

function ruleMatches(row: ClassifiedCash, rule: ScenarioRule): boolean {
  if (rule.kind === "category") return row.category === rule.key;
  return merchantKey(row.merchant) === rule.key;
}

export function adjustedSpendRows(rows: ClassifiedCash[], rules: ScenarioRule[]): { rows: ClassifiedCash[]; removed: number; added: number } {
  let next = rows.filter((row) => row.kind === "spend" || row.kind === "refund");
  let removed = 0;
  let added = 0;
  for (const rule of rules) {
    const matched = next.filter((row) => ruleMatches(row, rule));
    const matchedSpend = matched.reduce((sum, row) => sum + row.spendAmount, 0);
    next = next.filter((row) => !ruleMatches(row, rule));
    removed += matchedSpend;
    if (rule.mode === "override") {
      added += rule.amount;
      next = [...next, {
        ...matched[0] ?? rows[0],
        id: `override-${rule.kind}-${rule.key}`,
        merchant: rule.label,
        category: rule.kind === "category" ? rule.key : (matched[0]?.category ?? "OTHER"),
        kind: "spend",
        spendAmount: rule.amount,
        incomeAmount: 0,
        amount: rule.amount,
        date: matched[0]?.date ?? rows[0]?.date ?? "1970-01-01",
      }];
    }
  }
  return { rows: next, removed, added };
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
  const adjusted = adjustedSpendRows(spendRows, scenario.rules ?? []);
  const adjustedPoints = monthlyTrend(adjusted.rows, incomeRows);
  const actualComplete = completeMonths(actualPoints, range, today);
  const adjustedComplete = completeMonths(adjustedPoints, range, today);
  const actual = averageMonths(actualComplete.included);
  const adjustedAvg = averageMonths(adjustedComplete.included);
  const takeHome = requiredTakeHome(adjustedAvg.spend, scenario.savingsRate);
  return {
    months: actualPoints,
    partialMonths: actualComplete.partial.map((point) => point.month),
    actual,
    adjusted: adjustedAvg,
    removed: adjusted.removed,
    added: adjusted.added,
    takeHome,
    gross: requiredGross(takeHome, scenario),
    impliedGross: impliedGross(actual.income, scenario),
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

export function blankScenario(name = "Base plan"): Scenario {
  return { id: `scenario-${Date.now()}`, name, rules: [], ...DEFAULT_ASSUMPTIONS };
}

export { monthKey };
