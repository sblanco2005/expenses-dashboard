import { expenseToday, parseCustomExpenseRange } from "../../expense-date-range";
import { database as db } from "../../../lib/database";
import { viewerEmail } from "../../../lib/auth";
import { loadCredential } from "../google-credentials/_lib";

type ExpenseRow = {
  transaction_id: string;
  account_name: string | null;
  account_mask: string | null;
  date: string;
  merchant_name: string | null;
  name: string;
  amount: number;
  pending: number;
  category_primary: string | null;
  category_detailed: string | null;
  currency: string | null;
  source: string;
};
type ExclusionRule = { phrase: string; source: string; enabled: number };

const excludedExpenseCategories = new Set(["INCOME", "LOAN_PAYMENTS"]);
const categoryAliases: Record<string, string> = {
  GROCERY: "GROCERIES",
  DINING: "DINING_DRINKS",
  DINING_AND_DRINKS: "DINING_DRINKS",
  FOOD_AND_DRINK: "DINING_DRINKS",
  HEALTH: "HEALTH_WELLNESS",
  HEALTHCARE: "HEALTH_WELLNESS",
  MEDICAL: "HEALTH_WELLNESS",
  UTILITIES: "BILLS_UTILITIES",
  BILLS_AND_UTILITIES: "BILLS_UTILITIES",
  BILL_UTILITIES: "BILLS_UTILITIES",
  GAS: "TRANSPORTATION",
  AUTO_AND_TRANSPORTATION: "TRANSPORTATION",
  FINANCE: "FINANCIAL",
};
const canonicalExpenseCategory = (value: string | null) => categoryAliases[value ?? ""] ?? value ?? "OTHER";

function ruleSourceMatches(row: ExpenseRow, source: string) {
  return source === "all"
    || (source === "chase" && row.source === "chase-sheet")
    || (source === "wells-fargo" && row.source === "wells-fargo-sheet")
    || (source === "gemini" && row.source.includes("gemini"))
    || (source === "apple-card" && row.source === "apple-card-sheet");
}

function isExcludedByRules(row: ExpenseRow, rules: ExclusionRule[]) {
  const haystack = `${row.merchant_name ?? ""} ${row.name} ${row.category_primary ?? ""} ${row.category_detailed ?? ""} ${row.account_name ?? ""}`.toLowerCase();
  return rules.some((rule) => rule.enabled === 1 && ruleSourceMatches(row, rule.source) && haystack.includes(rule.phrase.toLowerCase()));
}
function isWellsFargoTargetPayment(row: ExpenseRow) {
  const description = `${row.merchant_name ?? ""} ${row.name}`.toLowerCase();
  return row.source === "wells-fargo-sheet" && /(^|\W)(target|tgt)(\W|$)|redcard|td\s*bank/.test(description);
}
function isIncludedTransferExpense(row: ExpenseRow, rules: ExclusionRule[]) {
  if (row.amount <= 0 || row.pending !== 0) return false;
  const haystack = `${row.merchant_name ?? ""} ${row.name} ${row.category_primary ?? ""} ${row.category_detailed ?? ""} ${row.account_name ?? ""}`.toLowerCase();
  const looksLikeTransfer = row.category_primary === "LOAN_PAYMENTS" || /transfer|zelle|credit card payment|card payment|payment thank you/.test(haystack);
  return looksLikeTransfer && rules.some((rule) => rule.enabled === 1 && ruleSourceMatches(row, rule.source) && haystack.includes(rule.phrase.toLowerCase()));
}
function isTransfer(row: ExpenseRow, inclusionRules: ExclusionRule[]) {
  if (row.pending !== 0 || row.amount === 0 || isWellsFargoTargetPayment(row) || isIncludedTransferExpense(row, inclusionRules)) return false;
  const description = `${row.merchant_name ?? ""} ${row.name} ${row.category_primary ?? ""} ${row.category_detailed ?? ""}`.toLowerCase();
  return row.category_primary === "LOAN_PAYMENTS" || /transfer|zelle|credit card payment|card payment|payment thank you/.test(description);
}

function isExpense(row: ExpenseRow, rules: ExclusionRule[], inclusionRules: ExclusionRule[]) {
  const targetPayment = isWellsFargoTargetPayment(row);
  const includedTransfer = isIncludedTransferExpense(row, inclusionRules);
  if (row.pending !== 0 || row.amount <= 0 || (isExcludedByRules(row, rules) && !targetPayment && !includedTransfer)) return false;
  if (excludedExpenseCategories.has(row.category_primary ?? "") && !targetPayment && !includedTransfer) return false;
  // Chase is the card-spend source. Wells Fargo contributes only genuine
  // checking-account purchases; its card payments and transfers are removed
  // above so the same Chase spending is never counted twice.
  return row.source === "chase-sheet" || row.source === "wells-fargo-sheet" || row.source === "gemini-sheet" || row.source === "apple-card-sheet" || !row.source.endsWith("-sheet");
}

function isIncome(row: ExpenseRow, _rules: ExclusionRule[]) {
  // Negative Chase rows are normally payments/refunds, not household income.
  if (row.pending !== 0 || row.amount >= 0 || row.category_primary !== "INCOME" || row.source !== "wells-fargo-sheet") return false;
  // An explicit INCOME classification in the Wells Fargo Sheet is the user's
  // authoritative override. Description-based exclusions such as "transfer"
  // apply only until the row is deliberately reclassified as income.
  return true;
}

export async function GET(request: Request) {
  const email = viewerEmail(request);
  if (!email) return Response.json({ error: "Sign-in required" }, { status: 401 });
  const url = new URL(request.url);
  const range = url.searchParams.get("range") ?? "month";
  const selectedSource = url.searchParams.get("source") ?? "all";
  const customRange = parseCustomExpenseRange(range);
  if (range.startsWith("custom") && !customRange) {
    return Response.json({ error: "Choose valid dates from January 1, 2026 through today, with the start on or before the end." }, { status: 400 });
  }
  const googleCredential = await loadCredential(email);
  const database = db();
  await database.batch(["transfer", "zelle", "credit card payment"].map((phrase) => database.prepare(`INSERT OR IGNORE INTO expense_exclusion_rules
    (id,user_email,phrase,source,enabled,created_at) VALUES (?,?,?,?,1,CURRENT_TIMESTAMP)`)
    .bind(crypto.randomUUID(), email, phrase, "all")));
  const ruleRows = await database.prepare(`SELECT phrase,source,enabled FROM expense_exclusion_rules WHERE user_email=?`).bind(email).all<ExclusionRule>();
  const exclusionRules = ruleRows.results;
  await database.batch(["target card"].map((phrase) => database.prepare(`INSERT OR IGNORE INTO expense_inclusion_rules
    (id,user_email,phrase,source,enabled,created_at) VALUES (?,?,?,?,1,CURRENT_TIMESTAMP)`)
    .bind(crypto.randomUUID(), email, phrase, "wells-fargo")));
  const inclusionRuleRows = await database.prepare(`SELECT phrase,source,enabled FROM expense_inclusion_rules WHERE user_email=?`).bind(email).all<ExclusionRule>();
  const inclusionRules = inclusionRuleRows.results;

  const connectionRows = await database.prepare(`SELECT institution_name, status, updated_at
    FROM expense_connections WHERE user_email = ? ORDER BY updated_at DESC`).bind(email).all<{
      institution_name: string | null;
      status: string;
      updated_at: string;
    }>();

  const today = new Date();
  const start = new Date(today);
  if (range === "7d") start.setDate(today.getDate() - 6);
  else if (range === "last-month") {
    start.setFullYear(today.getFullYear(), today.getMonth() - 1, 1);
    today.setDate(0);
  }
  else if (range === "3m") start.setMonth(today.getMonth() - 3);
  else if (range === "6m") start.setMonth(today.getMonth() - 6);
  else if (range === "ytd") start.setMonth(0, 1);
  else if (range === "last-ytd") { start.setFullYear(today.getFullYear() - 1, 0, 1); today.setFullYear(today.getFullYear() - 1); }
  else if (range === "last-year") { start.setFullYear(today.getFullYear() - 1, 0, 1); today.setFullYear(today.getFullYear() - 1, 11, 31); }
  else if (range === "all") start.setFullYear(1970, 0, 1);
  else start.setDate(1);
  const startDate = customRange?.from ?? start.toISOString().slice(0, 10);
  const endDate = customRange?.to ?? today.toISOString().slice(0, 10);
  const transactionRows = await database.prepare(`SELECT transaction_id, account_name, account_mask, date, merchant_name, name,
      amount, pending, category_primary, category_detailed, currency, source
    FROM expense_transactions
    WHERE user_email = ? AND date >= ? AND date <= ?
    ORDER BY date DESC, updated_at DESC`).bind(email, startDate, endDate).all<ExpenseRow>();
  const sourceRows = await database.prepare(`SELECT DISTINCT account_name, account_mask, source
    FROM expense_transactions WHERE user_email = ?`).bind(email).all<Pick<ExpenseRow, "account_name" | "account_mask" | "source">>();
  const allRows = transactionRows.results;
  const availableRows = sourceRows.results;
  const sheetConnected = availableRows.some((row) => row.source === "chase-sheet" || row.source === "wells-fargo-sheet" || row.source === "gemini-sheet" || row.source === "apple-card-sheet");
  const availableSourceIds = new Set(availableRows.map((row) => row.source));
  const sources = [
    ...(availableSourceIds.has("chase-sheet") ? [{ id: "chase", name: "Chase", mask: null }] : []),
    ...(availableSourceIds.has("wells-fargo-sheet") ? [{ id: "wells-fargo", name: "Wells Fargo", mask: null }] : []),
    ...(availableSourceIds.has("gemini-sheet") ? [{ id: "gemini", name: "Gemini", mask: null }] : []),
    ...(availableSourceIds.has("apple-card-sheet") ? [{ id: "apple-card", name: "Apple Card", mask: null }] : []),
  ];
  const sourceMatches = (row: ExpenseRow) => selectedSource === "all"
    || (selectedSource === "chase" && row.source === "chase-sheet")
    || (selectedSource === "wells-fargo" && row.source === "wells-fargo-sheet")
    || (selectedSource === "gemini" && row.source.includes("gemini"))
    || (selectedSource === "apple-card" && row.source === "apple-card-sheet")
    || `${row.account_name ?? "Account"}-${row.account_mask ?? ""}` === selectedSource;
  const comparisonBase = `${new Date().getFullYear() - 2}-01-01`;
  const comparisonStart = customRange && customRange.from < comparisonBase ? customRange.from : comparisonBase;
  const comparisonResult = await database.prepare(`SELECT transaction_id, account_name, account_mask, date, merchant_name, name,
      amount, pending, category_primary, category_detailed, currency, source
    FROM expense_transactions
    WHERE user_email = ? AND date >= ? AND date <= ?
    ORDER BY date ASC`).bind(email, comparisonStart, customRange ? expenseToday() : endDate).all<ExpenseRow>();
  const yearlyDailyTotals = new Map<string, number>();
  for (const row of comparisonResult.results.filter(sourceMatches)) {
    if (isExpense(row, exclusionRules, inclusionRules)) yearlyDailyTotals.set(row.date, (yearlyDailyTotals.get(row.date) ?? 0) + row.amount);
  }
  const rows = allRows.filter(sourceMatches);
  const expenses = rows.filter((row) => isExpense(row, exclusionRules, inclusionRules));
  const transfers = rows.filter((row) => isTransfer(row, inclusionRules));
  // Household income always comes from Wells Fargo. Keep it as the baseline
  // when expenses are narrowed to a different source.
  const incomeRows = allRows.filter((row) => isIncome(row, exclusionRules));
  const totalSpent = expenses.reduce((sum, row) => sum + row.amount, 0);
  const totalIncome = incomeRows.reduce((sum, row) => sum + Math.abs(row.amount), 0);
  const categoryTotals = new Map<string, number>();
  for (const row of expenses) {
    const category = isIncludedTransferExpense(row, inclusionRules) ? "SERVICES" : canonicalExpenseCategory(row.category_primary);
    categoryTotals.set(category, (categoryTotals.get(category) ?? 0) + row.amount);
  }
  const categories = [...categoryTotals].map(([category, amount]) => ({ category, amount })).sort((a, b) => b.amount - a.amount);
  const merchantTotals = new Map<string, { merchant: string; category: string; amount: number; count: number }>();
  for (const row of expenses) {
    const merchant = row.merchant_name ?? row.name;
    const category = isIncludedTransferExpense(row, inclusionRules) ? "SERVICES" : canonicalExpenseCategory(row.category_primary);
    const key = `${category}\u0000${merchant}`;
    const current = merchantTotals.get(key) ?? { merchant, category, amount: 0, count: 0 };
    current.amount += row.amount;
    current.count += 1;
    merchantTotals.set(key, current);
  }
  const merchants = [...merchantTotals.values()].sort((a, b) => b.amount - a.amount);
  const incomeCategoryTotals = new Map<string, number>();
  const incomeMerchantTotals = new Map<string, { merchant: string; category: string; amount: number; count: number }>();
  for (const row of incomeRows) {
    const category = row.category_detailed ?? "INCOME";
    const merchant = row.merchant_name ?? row.name;
    const amount = Math.abs(row.amount);
    incomeCategoryTotals.set(category, (incomeCategoryTotals.get(category) ?? 0) + amount);
    const key = `${category}\u0000${merchant}`;
    const current = incomeMerchantTotals.get(key) ?? { merchant, category, amount: 0, count: 0 };
    current.amount += amount;
    current.count += 1;
    incomeMerchantTotals.set(key, current);
  }
  const incomeCategories = [...incomeCategoryTotals].map(([category, amount]) => ({ category, amount })).sort((a, b) => b.amount - a.amount);
  const incomeMerchants = [...incomeMerchantTotals.values()].sort((a, b) => b.amount - a.amount);
  const transferCategoryTotals = new Map<string, number>();
  const transferMerchantTotals = new Map<string, { merchant: string; category: string; amount: number; count: number }>();
  for (const row of transfers) {
    const category = row.category_primary === "LOAN_PAYMENTS" ? "CARD_AND_LOAN_PAYMENTS" : /zelle/i.test(`${row.merchant_name ?? ""} ${row.name}`) ? "ZELLE" : "TRANSFERS";
    const merchant = row.merchant_name ?? row.name;
    const amount = Math.abs(row.amount);
    transferCategoryTotals.set(category, (transferCategoryTotals.get(category) ?? 0) + amount);
    const key = `${category}\u0000${merchant}`;
    const current = transferMerchantTotals.get(key) ?? { merchant, category, amount: 0, count: 0 };
    current.amount += amount; current.count += 1; transferMerchantTotals.set(key, current);
  }
  const uniqueAccounts = new Set(rows.map((row) => `${row.account_name ?? "Account"}-${row.account_mask ?? ""}`));
  const uniqueMerchants = new Set(expenses.map((row) => row.merchant_name ?? row.name));
  const monthly = new Map<string, { expenses: number; income: number }>();
  for (const row of rows.filter((row) => row.pending === 0)) {
    const month = row.date.slice(0, 7);
    const point = monthly.get(month) ?? { expenses: 0, income: 0 };
    if (isExpense(row, exclusionRules, inclusionRules)) point.expenses += row.amount;
    monthly.set(month, point);
  }
  for (const row of incomeRows) {
    const month = row.date.slice(0, 7);
    const point = monthly.get(month) ?? { expenses: 0, income: 0 };
    point.income += Math.abs(row.amount);
    monthly.set(month, point);
  }

  return Response.json({
    configured: Boolean(googleCredential),
    connected: connectionRows.results.length > 0 || sheetConnected,
    sheetConnected,
    connections: connectionRows.results,
    period: range,
    startDate,
    endDate,
    totalSpent,
    totalIncome,
    net: totalIncome - totalSpent,
    transactionCount: expenses.length,
    merchantCount: uniqueMerchants.size,
    accountCount: uniqueAccounts.size,
    categories,
    merchants,
    incomeCategories,
    incomeMerchants,
    transferCategories: [...transferCategoryTotals].map(([category, amount]) => ({ category, amount })).sort((a, b) => b.amount - a.amount),
    transferMerchants: [...transferMerchantTotals.values()].sort((a, b) => a.merchant.localeCompare(b.merchant)),
    sources,
    yearlyDaily: [...yearlyDailyTotals].map(([date, expenses]) => ({ date, expenses })),
    recurringHistory: comparisonResult.results.filter(sourceMatches).filter((row) => isExpense(row, exclusionRules, inclusionRules)).map((row) => isIncludedTransferExpense(row, inclusionRules) ? { ...row, category_primary: "SERVICES" } : row),
    monthlyTrend: [...monthly].sort(([a], [b]) => a.localeCompare(b)).map(([month, values]) => ({ month, ...values })),
    // Drilldown rows intentionally cover the same complete selected-period
    // dataset as the aggregates. The client limits only the rendered matches.
    recent: expenses.map((row) => isIncludedTransferExpense(row, inclusionRules) ? { ...row, category_primary: "SERVICES" } : row),
    incomeRecent: incomeRows,
    transferRecent: transfers,
  }, { headers: { "Cache-Control": "no-store, max-age=0" } });
}
