"use client";
import { useEffect, useRef, useState } from "react";
import { EARLIEST_CUSTOM_EXPENSE_DATE, expenseToday, parseCustomExpenseRange, validCustomExpenseRange } from "./expense-date-range";
const money = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", minimumFractionDigits: 2 });
const qty = new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 });
const merchantKey = (value: string) => value.toLowerCase().replace(/[^a-z0-9]/g, "");
const categoryAliases: Record<string, string> = { GROCERY: "GROCERIES", DINING: "DINING_DRINKS", DINING_AND_DRINKS: "DINING_DRINKS", FOOD_AND_DRINK: "DINING_DRINKS", HEALTH: "HEALTH_WELLNESS", HEALTHCARE: "HEALTH_WELLNESS", MEDICAL: "HEALTH_WELLNESS", UTILITIES: "BILLS_UTILITIES", BILLS_AND_UTILITIES: "BILLS_UTILITIES", BILL_UTILITIES: "BILLS_UTILITIES", GAS: "TRANSPORTATION", AUTO_AND_TRANSPORTATION: "TRANSPORTATION", FINANCE: "FINANCIAL" };
const canonicalExpenseCategory = (value: string | null) => categoryAliases[value ?? ""] ?? value ?? "OTHER";
type RecurringPeriod = "month" | "last-month" | "ytd" | "last-year" | "compare-ytd" | "compare-month" | "custom";
type ExpenseTransaction = { transaction_id: string; account_name: string | null; account_mask: string | null; date: string; merchant_name: string | null; name: string; amount: number; pending: number; category_primary: string | null; category_detailed: string | null; currency: string | null; source: string };
type ExpensePayload = { selectedSource?: string; configured: boolean; connected: boolean; sheetConnected?: boolean; period: string; startDate: string; endDate: string; totalSpent: number; totalIncome: number; net: number; transactionCount: number; merchantCount: number; accountCount: number; categories: { category: string; amount: number }[]; merchants:{merchant:string;category:string;amount:number;count:number}[]; incomeCategories:{category:string;amount:number}[]; incomeMerchants:{merchant:string;category:string;amount:number;count:number}[]; transferCategories:{category:string;amount:number}[]; transferMerchants:{merchant:string;category:string;amount:number;count:number}[]; sources: { id: string; name: string; mask: string | null }[]; monthlyTrend: { month: string; expenses: number; income: number }[]; yearlyDaily: { date: string; expenses: number }[]; recurringHistory: ExpenseTransaction[]; recent: ExpenseTransaction[]; incomeRecent: ExpenseTransaction[]; transferRecent: ExpenseTransaction[]; connections: { institution_name: string | null; status: string; updated_at: string }[] };
type ExclusionRule = { id: string; phrase: string; source: string; enabled: number };

export default function Home() {
  const expenseRequestId = useRef(0);
  const wellsAutoRefreshInFlight = useRef(false);
  const [expenseState, setExpenseState] = useState<"loading" | "empty" | "syncing" | "live" | "needs-config" | "error">("loading");
  const [expenseMessage, setExpenseMessage] = useState("Checking expense connections…");
  const [chaseRefreshState, setChaseRefreshState] = useState<"idle" | "refreshing" | "live" | "error">("idle");
  const [chaseRefreshMessage, setChaseRefreshMessage] = useState("Reads the private Dashboard · Chase tab and deduplicates every provider transaction ID.");
  const [loadedExpenseData, setExpenseData] = useState<ExpensePayload | null>(null);
  const [expenseRange, setExpenseRange] = useState("ytd");
  const [customRangeOpen, setCustomRangeOpen] = useState(false);
  const [customFrom, setCustomFrom] = useState(EARLIEST_CUSTOM_EXPENSE_DATE);
  const [customTo, setCustomTo] = useState(expenseToday);
  const [expenseSource, setExpenseSource] = useState("all");
  const expenseData = loadedExpenseData?.period === expenseRange && loadedExpenseData.selectedSource === expenseSource ? loadedExpenseData : null;
  const expenseRangeRef = useRef(expenseRange);
  const expenseSourceRef = useRef(expenseSource);
  expenseRangeRef.current = expenseRange;
  expenseSourceRef.current = expenseSource;
  const [expenseSearch, setExpenseSearch] = useState("");
  const [expenseCategory, setExpenseCategory] = useState<string | null>(null);
  const [expenseMerchant, setExpenseMerchant] = useState<string | null>(null);
  const [activityKind, setActivityKind] = useState<"expenses" | "income" | "transfers">("expenses");
  const [recurringPeriod, setRecurringPeriod] = useState<RecurringPeriod>("ytd");
  const [showAllBills, setShowAllBills] = useState(false);
  const [showAllSubscriptions, setShowAllSubscriptions] = useState(false);
  const [exclusionRules, setExclusionRules] = useState<ExclusionRule[]>([]);
  const [exclusionPhrase, setExclusionPhrase] = useState("");
  const [exclusionSource, setExclusionSource] = useState("all");
  const [exclusionSaving, setExclusionSaving] = useState(false);
  const [inclusionRules, setInclusionRules] = useState<ExclusionRule[]>([]);
  const [inclusionPhrase, setInclusionPhrase] = useState("");
  const [inclusionSource, setInclusionSource] = useState("wells-fargo");
  const [inclusionSaving, setInclusionSaving] = useState(false);

  useEffect(() => { void loadExpenses(); void loadExclusionRules(); void loadInclusionRules(); }, []);
  useEffect(() => {
    const interval = window.setInterval(() => {
      if (document.visibilityState === "visible") void refreshWellsFargoIncome();
    }, 30_000);
    return () => window.clearInterval(interval);
  }, []);
  async function loadExpenses(range = expenseRange, source = expenseSource) {
    const requestId = ++expenseRequestId.current;
    try {
      const response = await fetch(`/api/expenses?range=${encodeURIComponent(range)}&source=${encodeURIComponent(source)}`, { cache: "no-store" });
      const result = await response.json() as ExpensePayload & { error?: string };
      if (!response.ok) throw new Error(result.error ?? "Unable to load expenses");
      if (requestId !== expenseRequestId.current) return;
      setExpenseData({ ...result, selectedSource: source });
      if (!result.configured) { setExpenseState("needs-config"); setExpenseMessage("Configure the Google service account and sheet ID in the server environment."); }
      else if (!result.connected) { setExpenseState("empty"); setExpenseMessage("No spending accounts are connected yet."); }
      else { setExpenseState("live"); setExpenseMessage(result.sheetConnected ? "Transaction history is connected through the private Google Sheet." : `${result.connections.length} institution${result.connections.length === 1 ? "" : "s"} connected securely.`); }
    } catch {
      if (requestId !== expenseRequestId.current) return;
      setExpenseState("error");
      setExpenseMessage("Expense data is temporarily unavailable.");
    }
  }
  async function refreshWellsFargoIncome() {
    if (wellsAutoRefreshInFlight.current) return;
    wellsAutoRefreshInFlight.current = true;
    try {
      const response = await fetch("/api/wells-fargo/sheet-sync", { method: "POST", cache: "no-store" });
      const result = await response.json() as { error?: string };
      if (!response.ok) throw new Error(result.error ?? "Wells Fargo refresh failed");
      await loadExpenses(expenseRangeRef.current, expenseSourceRef.current);
    } catch {
      // Keep the last verified dashboard values visible. The manual refresh
      // control continues to surface connection errors when attention is needed.
    } finally {
      wellsAutoRefreshInFlight.current = false;
    }
  }
  async function loadExclusionRules() {
    const response = await fetch("/api/expenses/exclusions", { cache: "no-store" });
    if (response.ok) setExclusionRules(((await response.json()) as { rules: ExclusionRule[] }).rules);
  }
  async function addExclusionRule() {
    if (!exclusionPhrase.trim()) return;
    setExclusionSaving(true);
    try {
      const response = await fetch("/api/expenses/exclusions", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ phrase: exclusionPhrase, source: exclusionSource }) });
      if (!response.ok) throw new Error();
      setExclusionRules(((await response.json()) as { rules: ExclusionRule[] }).rules);
      setExclusionPhrase("");
      await loadExpenses(expenseRangeRef.current, expenseSourceRef.current);
    } finally { setExclusionSaving(false); }
  }
  async function toggleExclusionRule(rule: ExclusionRule) {
    const response = await fetch("/api/expenses/exclusions", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: rule.id, enabled: rule.enabled !== 1 }) });
    if (response.ok) { setExclusionRules(((await response.json()) as { rules: ExclusionRule[] }).rules); await loadExpenses(expenseRangeRef.current, expenseSourceRef.current); }
  }
  async function deleteExclusionRule(id: string) {
    const response = await fetch(`/api/expenses/exclusions?id=${encodeURIComponent(id)}`, { method: "DELETE" });
    if (response.ok) { setExclusionRules(((await response.json()) as { rules: ExclusionRule[] }).rules); await loadExpenses(expenseRangeRef.current, expenseSourceRef.current); }
  }
  async function loadInclusionRules() {
    const response = await fetch("/api/expenses/inclusions", { cache: "no-store" });
    if (response.ok) setInclusionRules(((await response.json()) as { rules: ExclusionRule[] }).rules);
  }
  async function addInclusionRule() {
    if (!inclusionPhrase.trim()) return;
    setInclusionSaving(true);
    try {
      const response = await fetch("/api/expenses/inclusions", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ phrase: inclusionPhrase, source: inclusionSource }) });
      if (!response.ok) throw new Error();
      setInclusionRules(((await response.json()) as { rules: ExclusionRule[] }).rules);
      setInclusionPhrase("");
      await loadExpenses(expenseRangeRef.current, expenseSourceRef.current);
    } finally { setInclusionSaving(false); }
  }
  async function toggleInclusionRule(rule: ExclusionRule) {
    const response = await fetch("/api/expenses/inclusions", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: rule.id, enabled: rule.enabled !== 1 }) });
    if (response.ok) { setInclusionRules(((await response.json()) as { rules: ExclusionRule[] }).rules); await loadExpenses(expenseRangeRef.current, expenseSourceRef.current); }
  }
  async function deleteInclusionRule(id: string) {
    const response = await fetch(`/api/expenses/inclusions?id=${encodeURIComponent(id)}`, { method: "DELETE" });
    if (response.ok) { setInclusionRules(((await response.json()) as { rules: ExclusionRule[] }).rules); await loadExpenses(expenseRangeRef.current, expenseSourceRef.current); }
  }
  const expenseRangeForRecurring = (period: RecurringPeriod) => period === "custom" ? expenseRange : period === "last-month" ? "last-month" : period === "last-year" ? "last-year" : period === "month" || period === "compare-month" ? "month" : "ytd";
  async function changeRecurringPeriod(period: RecurringPeriod) {
    const range = expenseRangeForRecurring(period);
    setRecurringPeriod(period);
    setCustomRangeOpen(period === "custom");
    setExpenseRange(range);
    setExpenseCategory(null);
    setExpenseMerchant(null);
    await loadExpenses(range, expenseSource);
  }
  async function openRecurringTransactions(merchant: string, period: RecurringPeriod) {
    const range = expenseRangeForRecurring(period);
    setActivityKind("expenses");
    setExpenseCategory(null);
    setExpenseMerchant(merchant);
    setExpenseSearch("");
    setExpenseRange(range);
    setCustomRangeOpen(period === "custom");
    await loadExpenses(range, expenseSource);
    requestAnimationFrame(() => document.getElementById("spending-activity")?.scrollIntoView({ behavior: "smooth", block: "start" }));
  }
  async function refreshAllExpenseSources() {
    setChaseRefreshState("refreshing");
    setChaseRefreshMessage("Reading Chase, Wells Fargo and Gemini, then checking every provider transaction ID…");
    try {
      const [chaseResponse,wellsResponse,geminiResponse]=await Promise.all([fetch("/api/expenses/sheet-sync",{method:"POST",cache:"no-store"}),fetch("/api/wells-fargo/sheet-sync",{method:"POST",cache:"no-store"}),fetch("/api/gemini/sheet-sync",{method:"POST",cache:"no-store"})]);
      const chase=await chaseResponse.json() as {examined?:number;added?:number;error?:string};
      const wells=await wellsResponse.json() as {examined?:number;added?:number;error?:string};
      const gemini=await geminiResponse.json() as {examined?:number;added?:number;error?:string};
      if(!chaseResponse.ok)throw new Error(chase.error??"Chase refresh failed");
      if(!wellsResponse.ok)throw new Error(wells.error??"Wells Fargo refresh failed");
      if(!geminiResponse.ok)throw new Error(gemini.error??"Gemini refresh failed");
      await loadExpenses(expenseRangeRef.current,expenseSourceRef.current);
      setChaseRefreshState("live");
      setChaseRefreshMessage(`${qty.format((chase.examined??0)+(wells.examined??0)+(gemini.examined??0))} rows checked across all sources · ${qty.format((chase.added??0)+(wells.added??0)+(gemini.added??0))} new transactions.`);
    } catch(error){setChaseRefreshState("error");setChaseRefreshMessage(error instanceof Error?error.message:"Source refresh failed");}
  }
  async function refreshAppleCardSheet() {
    setChaseRefreshState("refreshing");
    setChaseRefreshMessage("Reading the manually uploaded AppleCard tab…");
    try {
      const response = await fetch("/api/apple-card/sheet-sync", { method: "POST", cache: "no-store" });
      const result = await response.json() as { examined?: number; added?: number; updated?: number; error?: string };
      if (!response.ok) throw new Error(result.error ?? "Apple Card import failed");
      await loadExpenses(expenseRangeRef.current, expenseSourceRef.current);
      setChaseRefreshState("live");
      setChaseRefreshMessage(`${qty.format(result.examined ?? 0)} Apple Card rows checked · ${qty.format(result.added ?? 0)} new · ${qty.format(result.updated ?? 0)} already known and refreshed.`);
    } catch (error) {
      setChaseRefreshState("error");
      setChaseRefreshMessage(error instanceof Error ? error.message : "Apple Card import failed");
    }
  }
  const activeCustomRange = parseCustomExpenseRange(expenseRange);
  const expensePeriod = activeCustomRange ? "Custom range" : ({ "7d": "Last 7 days", month: "This month", "last-month": "Last month", "3m": "Last 3 months", "6m": "Last 6 months", ytd: "Year to date", "last-ytd": "Last year YTD", "last-year": "Last year", all: "All time" } as Record<string, string>)[expenseRange] ?? "This month";
  const formatExpenseRangeDate = (value: string) => new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric" }).format(new Date(`${value}T12:00:00`));
  const expenseDateRange = expenseData && expenseData.period === expenseRange
    ? expenseRange === "all"
      ? `All available history through ${formatExpenseRangeDate(expenseData.endDate)}`
      : `${formatExpenseRangeDate(expenseData.startDate)} – ${formatExpenseRangeDate(expenseData.endDate)}`
    : expenseState === "error" ? "Unable to load date range" : "Updating date range…";
  const activityCategories = activityKind === "income" ? (expenseData?.incomeCategories ?? []) : activityKind === "transfers" ? (expenseData?.transferCategories ?? []) : (expenseData?.categories ?? []);
  const activityMerchants = activityKind === "income" ? (expenseData?.incomeMerchants ?? []) : activityKind === "transfers" ? (expenseData?.transferMerchants ?? []) : (expenseData?.merchants ?? []);
  const activityTransactions = activityKind === "income" ? (expenseData?.incomeRecent ?? []) : activityKind === "transfers" ? (expenseData?.transferRecent ?? []) : (expenseData?.recent ?? []);
  const largestExpenseCategory = Math.max(1, ...activityCategories.map((category) => category.amount));
  const prettyCategory = (category: string | null) => canonicalExpenseCategory(category).toLowerCase().split("_").map((part) => part.charAt(0).toUpperCase() + part.slice(1)).join(" ");
  const transferCategoryOf = (transaction: ExpenseTransaction) => transaction.category_primary === "LOAN_PAYMENTS" ? "CARD_AND_LOAN_PAYMENTS" : /zelle/i.test(`${transaction.merchant_name ?? ""} ${transaction.name}`) ? "ZELLE" : "TRANSFERS";
  const visibleExpenseTransactions = activityTransactions.filter((transaction) => (!expenseCategory || (activityKind === "income" ? (transaction.category_detailed ?? "INCOME") : activityKind === "transfers" ? transferCategoryOf(transaction) : canonicalExpenseCategory(transaction.category_primary)) === expenseCategory) && (!expenseMerchant || merchantKey(transaction.merchant_name ?? transaction.name) === merchantKey(expenseMerchant)) && `${transaction.merchant_name ?? ""} ${transaction.name} ${transaction.category_primary ?? ""} ${transaction.category_detailed ?? ""}`.toLowerCase().includes(expenseSearch.toLowerCase()));
  const filteredTransactionTotal = visibleExpenseTransactions.reduce((sum, transaction) => sum + Math.abs(transaction.amount), 0);
  const visibleExpenseMerchants = activityMerchants.filter((merchant) => !expenseCategory || merchant.category === expenseCategory).slice().sort((a, b) => b.amount - a.amount || a.merchant.localeCompare(b.merchant, "en", { sensitivity: "base" }));
  const expenseTrendMax = Math.max(1, ...(expenseData?.monthlyTrend.map((point) => point.expenses) ?? []));
  const expenseTrend = expenseData?.monthlyTrend ?? [];
  const expenseTrendAverage = expenseTrend.length ? expenseTrend.reduce((sum, point) => sum + point.expenses, 0) / expenseTrend.length : 0;
  const latestExpenseMonth = expenseTrend.at(-1);
  const previousExpenseMonth = expenseTrend.at(-2);
  const monthlyExpenseChange = latestExpenseMonth && previousExpenseMonth && previousExpenseMonth.expenses > 0 ? (latestExpenseMonth.expenses - previousExpenseMonth.expenses) / previousExpenseMonth.expenses * 100 : null;
  const topExpenseCategories = (expenseData?.categories ?? []).slice(0, 5);
  const visibleCategoryTotal = topExpenseCategories.reduce((sum, category) => sum + category.amount, 0);
  const otherCategoryAmount = Math.max(0, (expenseData?.totalSpent ?? 0) - visibleCategoryTotal);
  const expenseCategorySlices = [...topExpenseCategories, ...(otherCategoryAmount > 0 ? [{ category: "other", amount: otherCategoryAmount }] : [])];
  const expenseCategoryColors = ["#4d8df5", "#48c89a", "#dda951", "#ad7df2", "#ef7e70", "#64737b"];
  let categoryAngle = 0;
  const categoryDonut = expenseCategorySlices.map((category, index) => {
    const start = categoryAngle;
    categoryAngle += (category.amount / Math.max(1, expenseData?.totalSpent ?? 0)) * 360;
    return `${expenseCategoryColors[index]} ${start}deg ${categoryAngle}deg`;
  }).join(", ");
  const largestMerchant=Math.max(1,...visibleExpenseMerchants.map((merchant)=>merchant.amount));
  const expenseRows = expenseData?.recent ?? [];
  const recurringRows = expenseData?.recurringHistory ?? expenseRows;
  const recurringGroups = new Map<string, { merchant: string; account: string; category: string; months: Map<string, number>; latestDate: string; rows: ExpenseTransaction[] }>();
  for (const row of recurringRows) {
    const merchant = row.merchant_name ?? row.name;
    const key = merchantKey(merchant);
    const group = recurringGroups.get(key) ?? { merchant, account: `${row.account_name ?? "Account"}${row.account_mask ? ` ••${row.account_mask}` : ""}`, category: `${row.category_primary ?? ""} ${row.category_detailed ?? ""}`.toLowerCase(), months: new Map<string, number>(), latestDate: row.date, rows: [] };
    const month = row.date.slice(0, 7);
    group.months.set(month, (group.months.get(month) ?? 0) + row.amount);
    if (row.date > group.latestDate) { group.latestDate = row.date; group.account = `${row.account_name ?? "Account"}${row.account_mask ? ` ••${row.account_mask}` : ""}`; }
    group.rows.push(row);
    recurringGroups.set(key, group);
  }
  const recurringItems = [...recurringGroups.values()].filter((group) => group.months.size >= 2).map((group) => {
    const values = [...group.months.values()];
    const monthly = values.reduce((sum, value) => sum + value, 0) / values.length;
    return { ...group, monthly };
  }).sort((a, b) => b.monthly - a.monthly);
  const subscriptionPattern = /subscription|stream|spotify|netflix|hulu|disney|youtube|apple\.com\/bill|google|chatgpt|openai|tesla|simplisafe|gym|fitness|club|membership|software|internet/;
  const billPattern = /utility|utilities|electric|gas|water|sewer|waste|disposal|telecom|phone|mobile|internet|insurance|mortgage|rent|loan|property|tax|payment/;
  const subscriptions = recurringItems.filter((item) => subscriptionPattern.test(`${item.merchant} ${item.category}`.toLowerCase()));
  const bills = recurringItems.filter((item) => !subscriptions.includes(item) && billPattern.test(`${item.merchant} ${item.category}`.toLowerCase()));
  const comparisonYear = new Date().getFullYear();
  const activeSpendYear = comparisonYear;
  const priorSpendYear = activeSpendYear - 1;
  const dayOfYear = (date: Date) => Math.floor((Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) - Date.UTC(date.getFullYear(), 0, 1)) / 86400000);
  const currentYearCutoff = dayOfYear(new Date(`${activeCustomRange ? expenseToday() : expenseData?.endDate ?? expenseToday()}T12:00:00`)) + 1;
  const cumulativeYear = (year: number, length: number) => {
    const daily = new Map<number, number>();
    for (const row of expenseData?.yearlyDaily ?? []) if (Number(row.date.slice(0, 4)) === year) { const index = dayOfYear(new Date(`${row.date}T12:00:00`)); daily.set(index, (daily.get(index) ?? 0) + row.expenses); }
    let total = 0;
    return Array.from({ length }, (_, index) => { total += daily.get(index) ?? 0; return total; });
  };
  const currentCumulative = cumulativeYear(activeSpendYear, currentYearCutoff);
  const priorCumulative = cumulativeYear(priorSpendYear, currentYearCutoff);
  const currentSpendTotal = currentCumulative.at(-1) ?? 0;
  const priorSpendTotal = priorCumulative.at(-1) ?? 0;
  const cumulativeMax = Math.max(1, currentSpendTotal, priorSpendTotal);
  const chartPoints = (series: number[]) => series.map((value, index) => `${(index / Math.max(1, series.length - 1) * 100).toFixed(2)},${(100 - value / cumulativeMax * 88).toFixed(2)}`).join(" ");
  const recurringAmount = (item: { rows: ExpenseTransaction[] }, period = recurringPeriod) => {
    const now = new Date();
    const ytdEnd = now.toISOString().slice(0, 10);
    const currentMonthKey = ytdEnd.slice(0, 7);
    const previousMonthDate = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    const previousMonthKey = `${previousMonthDate.getFullYear()}-${String(previousMonthDate.getMonth() + 1).padStart(2, "0")}`;
    const currentMonth = item.rows.filter((row) => row.date.startsWith(currentMonthKey)).reduce((sum, row) => sum + row.amount, 0);
    const lastMonth = item.rows.filter((row) => row.date.startsWith(previousMonthKey)).reduce((sum, row) => sum + row.amount, 0);
    const samePeriodLastYear = `${comparisonYear - 1}${ytdEnd.slice(4)}`;
    const current = item.rows.filter((row) => row.date.startsWith(String(comparisonYear)) && row.date <= ytdEnd).reduce((sum, row) => sum + row.amount, 0);
    const priorYtd = item.rows.filter((row) => row.date.startsWith(String(comparisonYear - 1)) && row.date <= samePeriodLastYear).reduce((sum, row) => sum + row.amount, 0);
    const lastYear = item.rows.filter((row) => row.date.startsWith(String(comparisonYear - 1))).reduce((sum, row) => sum + row.amount, 0);
    const customTotal = activeCustomRange ? item.rows.filter((row) => row.date >= activeCustomRange.from && row.date <= activeCustomRange.to).reduce((sum, row) => sum + row.amount, 0) : 0;
    return { currentMonth, lastMonth, current, priorYtd, lastYear, value: period === "custom" ? customTotal : period === "month" || period === "compare-month" ? currentMonth : period === "last-month" ? lastMonth : period === "last-year" ? lastYear : current };
  };
  const recurringTotals = (items: { rows: ExpenseTransaction[] }[]) => items.reduce((totals, item) => { const amounts = recurringAmount(item); return { currentMonth: totals.currentMonth + amounts.currentMonth, lastMonth: totals.lastMonth + amounts.lastMonth, current: totals.current + amounts.current, prior: totals.prior + amounts.priorYtd, value: totals.value + amounts.value }; }, { currentMonth: 0, lastMonth: 0, current: 0, prior: 0, value: 0 });
  const hasRecurringActivity = (item: { rows: ExpenseTransaction[] }) => {
    const amounts = recurringAmount(item);
    return recurringPeriod === "compare-ytd" ? Math.abs(amounts.current) > .005 || Math.abs(amounts.priorYtd) > .005 : recurringPeriod === "compare-month" ? Math.abs(amounts.currentMonth) > .005 || Math.abs(amounts.lastMonth) > .005 : Math.abs(amounts.value) > .005;
  };
  const visibleBills = bills.filter(hasRecurringActivity);
  const visibleSubscriptions = subscriptions.filter(hasRecurringActivity);
  const billTotals = recurringTotals(visibleBills);
  const subscriptionTotals = recurringTotals(visibleSubscriptions);
  const expensePaceDate = expenseData?.endDate ? new Date(`${expenseData.endDate}T12:00:00`) : new Date();
  const expensePaceYear = expensePaceDate.getFullYear();
  const remainingMonths = Math.max(0, 11 - expensePaceDate.getMonth());
  const averageMonthlyExpenses = (expenseData?.totalSpent ?? 0) / 12;
  const averageMonthlyIncome = (expenseData?.totalIncome ?? 0) / 12;
  const projectedExpenses = (expenseData?.totalSpent ?? 0) + averageMonthlyExpenses * remainingMonths;
  const projectedIncome = (expenseData?.totalIncome ?? 0) + averageMonthlyIncome * remainingMonths;
  const reportExpenseCategories = (expenseData?.categories ?? []).slice(0, 6);
  const reportExpenseTrend = (expenseData?.monthlyTrend ?? []).slice(-8);
  const reportExpenseTrendMax = Math.max(1, ...reportExpenseTrend.map((point) => point.expenses));
  const reportDate = new Intl.DateTimeFormat("en-US", { month: "long", day: "numeric", year: "numeric" }).format(new Date());
  const generatePdf = () => {
    const originalTitle = document.title;
    document.title = `Expenses-Report-${new Date().toISOString().slice(0, 10)}`;
    const restoreTitle = () => { document.title = originalTitle; };
    window.addEventListener("afterprint", restoreTitle, { once: true });
    window.print();
    window.setTimeout(restoreTitle, 1500);
  };

  return <main className="expensesApp">
    <header className="expensesTopbar"><strong>Household Finance</strong><button onClick={generatePdf} disabled={!expenseData}>Print / PDF</button></header>
    <div className="expensesContent">
        <div className="expenseIntro">
          <div><p className="eyebrow">HOUSEHOLD CASH FLOW</p><h1>Expenses</h1><p>One integrated view across Chase, Wells Fargo, Gemini and manually uploaded Apple Card activity—with every transaction retaining its origin.</p></div>
          <div className="expenseHeaderActions"><span className={`expenseStatus ${expenseState}`}>{chaseRefreshState === "refreshing" ? "Refreshing" : expenseData?.connected ? "Connected" : "Ready"}</span><button onClick={() => void refreshAllExpenseSources()} disabled={chaseRefreshState === "refreshing"}>↻ Refresh sources</button></div>
        </div>

        <div className="expenseFilters"><div className="rangeTabs">{[["month", "This Month"], ["last-month", "Last Month"], ["ytd", "YTD"], ["last-ytd", "Last Year YTD"], ["last-year", "Last Year"], ["all", "All Time"]].map(([value, label]) => <button key={value} className={expenseRange === value ? "active" : ""} onClick={() => { setExpenseRange(value); setCustomRangeOpen(false); if (recurringPeriod === "custom") setRecurringPeriod("ytd"); if (value === "month" || value === "last-month" || value === "ytd" || value === "last-year") setRecurringPeriod(value); else if (value === "last-ytd") setRecurringPeriod("compare-ytd"); setExpenseCategory(null); setExpenseMerchant(null); void loadExpenses(value, expenseSource); }}>{label}</button>)}</div><div className="sourceTabs" role="tablist" aria-label="Transaction source"><button className={expenseSource === "all" ? "active" : ""} onClick={() => {setExpenseSource("all");setExpenseCategory(null);setExpenseMerchant(null);void loadExpenses(expenseRange,"all");}}>All</button>{loadedExpenseData?.sources.map((source) => <button key={source.id} className={expenseSource === source.id ? "active" : ""} onClick={() => {setExpenseSource(source.id);setExpenseCategory(null);setExpenseMerchant(null);void loadExpenses(expenseRange,source.id);}}>{source.name}</button>)}</div></div>
        <div className="expenseDateRange">
          <div aria-live="polite"><span>CALCULATING FROM–TO</span><strong>{expenseDateRange}</strong></div>
          <button type="button" className={`customRangeToggle ${activeCustomRange ? "active" : ""}`} aria-expanded={customRangeOpen} onClick={() => setCustomRangeOpen((open) => !open)}>Custom range</button>
        </div>
        {customRangeOpen && <form className="customExpenseRange" onSubmit={(event) => {
          event.preventDefault();
          if (!validCustomExpenseRange(customFrom, customTo)) return;
          const range = `custom:${customFrom}:${customTo}`;
          setExpenseRange(range); setRecurringPeriod("custom"); setExpenseCategory(null); setExpenseMerchant(null);
          void loadExpenses(range, expenseSource);
        }}>
          <label>From<input type="date" aria-label="Expense start date" required min={EARLIEST_CUSTOM_EXPENSE_DATE} max={customTo || expenseToday()} value={customFrom} onChange={(event) => setCustomFrom(event.target.value)} /></label>
          <label>To<input type="date" aria-label="Expense end date" required min={customFrom || EARLIEST_CUSTOM_EXPENSE_DATE} max={expenseToday()} value={customTo} onChange={(event) => setCustomTo(event.target.value)} /></label>
          <button type="submit" disabled={!validCustomExpenseRange(customFrom, customTo)}>Apply range</button>
        </form>}

        <section className="expenseSummary" aria-busy={!expenseData} aria-label={`${expensePeriod} expense summary`}>
          <div className="expenseTotal"><span>EXPENSES · {expensePeriod.toUpperCase()}</span><strong>{(expenseData ? money.format(expenseData.totalSpent) : "—")}</strong><small>Posted purchases · transfers excluded</small></div>
          <Metric label="WELLS FARGO INCOME" value={expenseData ? money.format(expenseData.totalIncome) : "—"} detail={expenseSource === "all" ? "household income · categorized deposits" : `compared with ${expenseData?.sources.find((source) => source.id === expenseSource)?.name ?? "selected source"} expenses`} tone="incomeBaseline" />
          <Metric label="NET CASH FLOW" value={expenseData ? money.format(expenseData.net) : "—"} detail={expenseSource === "all" ? "Wells Fargo income less all expenses" : "Wells Fargo income less selected expenses"} tone={(expenseData?.net ?? 0) >= 0 ? "positive" : "negative"} />
          <Metric label="TRANSACTIONS" value={expenseData ? qty.format(expenseData.transactionCount) : "—"} detail={`${expenseData?.accountCount ?? 0} connected accounts`} tone="blue" />
        </section>

        {expenseRange === "ytd" && expenseData && <section className="expensePace" aria-label={`${expensePaceYear} expense and income pace`}>
          <div className="paceHeading"><span>YTD OUTLOOK</span><strong>{expensePaceYear} projection</strong><small>{remainingMonths} remaining month{remainingMonths === 1 ? "" : "s"}</small></div>
          <Metric label="AVG MONTHLY EXPENSES" value={money.format(averageMonthlyExpenses)} detail={expenseSource === "all" ? "YTD expenses divided by 12" : `${expenseData?.sources.find((source) => source.id === expenseSource)?.name ?? "selected source"} YTD divided by 12`} tone="negative" />
          <Metric label={`PROJECTED ${expensePaceYear} EXPENSES`} value={money.format(projectedExpenses)} detail="YTD plus average for remaining months" tone="negative" />
          <Metric label="AVG MONTHLY INCOME" value={money.format(averageMonthlyIncome)} detail="Wells Fargo YTD divided by 12" tone="incomeBaseline" />
          <Metric label={`PROJECTED ${expensePaceYear} INCOME`} value={money.format(projectedIncome)} detail="YTD plus average for remaining months" tone="incomeBaseline" />
        </section>}

        <section className="panel chaseBridge" id="apple-card-import">
          <div className="sectionHead twoCol"><div><p className="eyebrow">MANUAL SOURCE</p><h2>Import Apple Card transactions</h2></div><p>Reads Apple’s native transaction export from the private Dashboard · AppleCard tab. Use the import control after updating the sheet.</p></div>
          <div className={`sheetRefreshCard ${chaseRefreshState}`}>
            <span className="sheetIcon chaseSheetIcon">A</span>
            <div><b>Dashboard · AppleCard</b><small>Manual Google Sheet upload · payments and credits excluded from spending</small></div>
            <button onClick={() => void refreshAppleCardSheet()} disabled={chaseRefreshState === "refreshing"}>{chaseRefreshState === "refreshing" ? "Importing…" : "Import Apple Card"}</button>
          </div>
        </section>

        <section className="panel chaseBridge" id="expense-refresh">
          <div className="sectionHead twoCol"><div><p className="eyebrow">PRIVATE EXPENSE BRIDGE</p><h2>Refresh all transaction sources</h2></div><p>Reads Chase, WellsFargo and Gemini from the private Dashboard Sheet. Existing transactions are updated safely; new provider IDs are added once.</p></div>
          <div className={`sheetRefreshCard ${chaseRefreshState}`}>
            <span className="sheetIcon chaseSheetIcon">$</span>
            <div><b>Dashboard · Chase + WellsFargo + Gemini</b><small>Private Google Sheet · source-aware · transfers and payments excluded from spending</small></div>
            <button onClick={() => void refreshAllExpenseSources()} disabled={chaseRefreshState === "refreshing"}>{chaseRefreshState === "refreshing" ? "Refreshing…" : "Refresh sources"}</button>
          </div>
          <div className={`importNotice ${chaseRefreshState === "live" ? "ready" : chaseRefreshState === "error" ? "error" : ""}`}><b>{chaseRefreshState === "live" ? "Transaction history refreshed." : chaseRefreshState === "error" ? "Refresh unavailable." : "Ready to refresh."}</b> {chaseRefreshMessage}</div>
        </section>

        <section className="panel exclusionPanel">
          <div className="sectionHead twoCol"><div><p className="eyebrow">CLEAN CASH FLOW</p><h2>Exclusion rules</h2></div><p>Case-insensitive phrase matching across merchant, description and categories. Disabled matches stay in the private source history but disappear from dashboard calculations.</p></div>
          <div className="exclusionComposer"><input value={exclusionPhrase} onChange={(event) => setExclusionPhrase(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter") void addExclusionRule(); }} placeholder="Phrase to exclude, e.g. transfer" maxLength={80} aria-label="Exclusion phrase" /><select value={exclusionSource} onChange={(event) => setExclusionSource(event.target.value)} aria-label="Exclusion source"><option value="all">All sources</option><option value="chase">Chase</option><option value="wells-fargo">Wells Fargo</option><option value="gemini">Gemini</option><option value="apple-card">Apple Card</option></select><button onClick={() => void addExclusionRule()} disabled={exclusionSaving || !exclusionPhrase.trim()}>{exclusionSaving ? "Adding…" : "Add rule"}</button></div>
          <div className="exclusionRules">{exclusionRules.map((rule) => <div className={`exclusionRule ${rule.enabled === 1 ? "enabled" : "disabled"}`} key={rule.id}><button className="ruleToggle" onClick={() => void toggleExclusionRule(rule)} aria-pressed={rule.enabled === 1}><span>{rule.enabled === 1 ? "✓" : "○"}</span><b>{rule.phrase}</b><small>{rule.source === "all" ? "All sources" : rule.source === "wells-fargo" ? "Wells Fargo" : rule.source.charAt(0).toUpperCase() + rule.source.slice(1)}</small></button><button className="ruleDelete" onClick={() => void deleteExclusionRule(rule.id)} aria-label={`Delete ${rule.phrase} exclusion`}>×</button></div>)}</div>
        </section>

        <section className="panel exclusionPanel inclusionPanel">
          <div className="sectionHead twoCol"><div><p className="eyebrow">TRANSFER → EXPENSE RULES</p><h2>Count selected transfers as expenses</h2></div><p>When an outgoing transfer contains one of these phrases, it moves out of Transfers and into Spending Activity under Services. Source restrictions prevent unrelated matches.</p></div>
          <div className="exclusionComposer"><input value={inclusionPhrase} onChange={(event) => setInclusionPhrase(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter") void addInclusionRule(); }} placeholder="Transfer contains, e.g. household services" maxLength={80} aria-label="Transfer expense phrase" /><select value={inclusionSource} onChange={(event) => setInclusionSource(event.target.value)} aria-label="Transfer expense source"><option value="all">All sources</option><option value="chase">Chase</option><option value="wells-fargo">Wells Fargo</option><option value="gemini">Gemini</option><option value="apple-card">Apple Card</option></select><button onClick={() => void addInclusionRule()} disabled={inclusionSaving || !inclusionPhrase.trim()}>{inclusionSaving ? "Adding…" : "Add rule"}</button></div>
          <div className="exclusionRules">{inclusionRules.map((rule) => <div className={`exclusionRule ${rule.enabled === 1 ? "enabled" : "disabled"}`} key={rule.id}><button className="ruleToggle" onClick={() => void toggleInclusionRule(rule)} aria-pressed={rule.enabled === 1}><span>{rule.enabled === 1 ? "✓" : "○"}</span><b>contains “{rule.phrase}”</b><small>{rule.source === "all" ? "All sources" : rule.source === "wells-fargo" ? "Wells Fargo" : rule.source.charAt(0).toUpperCase() + rule.source.slice(1)}</small></button><button className="ruleDelete" onClick={() => void deleteInclusionRule(rule.id)} aria-label={`Delete ${rule.phrase} transfer expense rule`}>×</button></div>)}</div>
        </section>

        <section className="panel expenseActivity" id="spending-activity">
          <div className="sectionHead twoCol"><div><p className="eyebrow">{expensePeriod.toUpperCase()}</p><h2>{activityKind === "income" ? "Income activity" : activityKind === "transfers" ? "Transfer activity" : "Spending activity"}</h2></div><p>{activityKind === "income" ? "Wells Fargo income deposits, grouped by income type and payer. Card payments and credits are not treated as income." : activityKind === "transfers" ? "Transfers, Zelle activity and card or loan payments shown for visibility only. These amounts never count toward expenses or cash flow." : "Purchases from Chase and Gemini plus direct Wells Fargo expenses. Payments, credits and transfers are excluded so spending is never counted twice."}</p></div>
          <div className="activityTabs" role="tablist" aria-label="Activity type"><button className={activityKind === "expenses" ? "active" : ""} onClick={() => {setActivityKind("expenses");setExpenseCategory(null);setExpenseMerchant(null);}}>Expenses</button><button className={activityKind === "income" ? "active" : ""} onClick={() => {setActivityKind("income");setExpenseCategory(null);setExpenseMerchant(null);}}>Income</button><button className={activityKind === "transfers" ? "active" : ""} onClick={() => {setActivityKind("transfers");setExpenseCategory(null);setExpenseMerchant(null);}}>Transfers</button></div>
          {!expenseData ? <div className="emptyExpenses"><p>{expenseState === "error" ? "Unable to load expenses. Please retry." : "Loading selected expense range…"}</p></div> : !expenseData.connected ? <div className="emptyExpenses"><span>↗</span><h3>Refresh sources to begin</h3><p>Your first refresh will combine Chase, Wells Fargo and Gemini while preserving each transaction&apos;s source.</p><button onClick={() => void refreshAllExpenseSources()} disabled={chaseRefreshState === "refreshing"}>{chaseRefreshState === "refreshing" ? "Refreshing…" : "Refresh expense history"}</button></div> : <div className={`expenseDrillGrid ${activityKind === "income" ? "incomeMode" : ""}`}>
            <div className="categoryPanel"><div className="categoryTitle"><h3>1 · {activityKind === "income" ? "Income types" : activityKind === "transfers" ? "Transfer types" : "Expense categories"}</h3>{expenseCategory && <button onClick={() => {setExpenseCategory(null);setExpenseMerchant(null);}}>Show all</button>}</div>{activityCategories.length ? <div className="categoryList">{activityCategories.slice(0, 12).map((category) => <button type="button" className={`categoryRow ${expenseCategory === category.category ? "selected" : ""}`} key={category.category} onClick={() => {setExpenseCategory(expenseCategory === category.category ? null : category.category);setExpenseMerchant(null);}} aria-pressed={expenseCategory === category.category}><div><span>{prettyCategory(category.category)}</span><b>{money.format(category.amount)}</b></div><div className="categoryTrack"><i style={{ width: `${category.amount / largestExpenseCategory * 100}%` }} /></div></button>)}</div> : <p className="expensePlaceholder">No posted {activityKind === "income" ? "income" : activityKind === "transfers" ? "transfers" : "purchases"} in this period.</p>}</div>
            <div className="merchantPanel"><div className="categoryTitle"><h3>2 · {expenseCategory ? `${prettyCategory(expenseCategory)} merchants` : "Merchants"}</h3>{expenseMerchant && <button onClick={() => setExpenseMerchant(null)}>Clear</button>}</div>{visibleExpenseMerchants.length ? <div className="merchantList">{visibleExpenseMerchants.map((merchant) => <button type="button" className={`merchantRow ${expenseMerchant === merchant.merchant ? "selected" : ""}`} key={`${merchant.category}-${merchant.merchant}`} onClick={() => setExpenseMerchant(expenseMerchant === merchant.merchant ? null : merchant.merchant)} aria-pressed={expenseMerchant === merchant.merchant}><div><span>{merchant.merchant}</span><small>{merchant.count} transaction{merchant.count === 1 ? "" : "s"}</small></div><b>{money.format(merchant.amount)}</b><div className="categoryTrack"><i style={{width:`${merchant.amount/largestMerchant*100}%`}} /></div></button>)}</div> : <p className="expensePlaceholder">Select a category to see its merchants.</p>}</div>
            <div className="recentPanel"><div className="recentTitle"><div className="recentHeading"><h3>3 · {expenseMerchant ? expenseMerchant : expenseCategory ? `${prettyCategory(expenseCategory)} transactions` : activityKind === "income" ? "All income transactions" : activityKind === "transfers" ? "All transfer transactions" : "All purchase transactions"}</h3><span className="filteredSummary">{visibleExpenseTransactions.length} match{visibleExpenseTransactions.length === 1 ? "" : "es"} · <b>{money.format(filteredTransactionTotal)}</b> total</span></div><label className="expenseSearch"><span>⌕</span><input value={expenseSearch} onChange={(event) => setExpenseSearch(event.target.value)} placeholder="Search transactions…" /></label></div>{visibleExpenseTransactions.length ? <div className="transactionList">{visibleExpenseTransactions.slice(0, 100).map((transaction) => <div className="expenseTransaction" key={transaction.transaction_id}><div className="transactionDate"><b>{new Date(`${transaction.date}T12:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric" })}</b><span>{transaction.account_name}{transaction.account_mask ? ` ••${transaction.account_mask}` : ""}</span></div><div className="transactionName"><b>{transaction.merchant_name ?? transaction.name}</b><span>{prettyCategory(activityKind === "income" ? transaction.category_detailed : activityKind === "transfers" ? transferCategoryOf(transaction) : transaction.category_primary)}</span></div><strong className={activityKind === "income" || (activityKind === "transfers" && transaction.amount < 0) ? "incomeAmount" : ""}>{activityKind === "income" || (activityKind === "transfers" && transaction.amount < 0) ? "+" : "−"}{money.format(Math.abs(transaction.amount))}</strong></div>)}</div> : <p className="expensePlaceholder">No {activityKind === "income" ? "income" : activityKind === "transfers" ? "transfer" : "purchase"} transactions match this selection.</p>}</div>
          </div>}
        </section>

        {expenseData?.connected && <section className="recurringDashboard" aria-label="Bills subscriptions and spending pace">
          <article className="recurringCard"><div className="recurringHead"><h2>Bills</h2><RecurringHeaderTotal period={recurringPeriod} totals={billTotals} /></div><PeriodToggle value={recurringPeriod} onChange={(period) => void changeRecurringPeriod(period)} />{visibleBills.length ? <><div className="recurringList">{visibleBills.slice(0, showAllBills ? visibleBills.length : 5).map((item) => <RecurringRow key={item.merchant} item={item} period={recurringPeriod} amounts={recurringAmount(item)} onSelect={() => void openRecurringTransactions(item.merchant, recurringPeriod)} />)}</div>{visibleBills.length > 5 && <button className="showRecurring" onClick={() => setShowAllBills((value) => !value)}>{showAllBills ? "Show less" : "Show more"}</button>}</> : <p className="recurringEmpty">No recurring bills have activity in this period.</p>}</article>
          <article className="recurringCard"><div className="recurringHead"><h2>Subscriptions</h2><RecurringHeaderTotal period={recurringPeriod} totals={subscriptionTotals} /></div><PeriodToggle value={recurringPeriod} onChange={(period) => void changeRecurringPeriod(period)} />{visibleSubscriptions.length ? <><div className="recurringList">{visibleSubscriptions.slice(0, showAllSubscriptions ? visibleSubscriptions.length : 5).map((item) => <RecurringRow key={item.merchant} item={item} period={recurringPeriod} amounts={recurringAmount(item)} onSelect={() => void openRecurringTransactions(item.merchant, recurringPeriod)} />)}</div>{visibleSubscriptions.length > 5 && <button className="showRecurring" onClick={() => setShowAllSubscriptions((value) => !value)}>{showAllSubscriptions ? "Show less" : "Show more"}</button>}</> : <p className="recurringEmpty">No recurring subscriptions have activity in this period.</p>}</article>
          <article className="spendingPaceCard"><h2>Spending · YTD comparison</h2><div className="spendingCompare"><div><i className="currentKey" /><span>{activeSpendYear} YTD</span><strong>{money.format(currentSpendTotal)}</strong><small className={currentSpendTotal > priorSpendTotal ? "over" : "under"}>{currentSpendTotal >= priorSpendTotal ? "+" : "−"}{money.format(Math.abs(currentSpendTotal - priorSpendTotal))}</small></div><div><i className="priorKey" /><span>{priorSpendYear} same period</span><strong>{money.format(priorSpendTotal)}</strong></div></div><div className="cumulativeChart"><div className="chartGrid" /><svg viewBox="0 0 100 100" preserveAspectRatio="none" role="img" aria-label="Cumulative YTD spending compared with the same period last year"><defs><linearGradient id="spendFill" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#55c66d" stopOpacity=".32"/><stop offset="1" stopColor="#55c66d" stopOpacity="0"/></linearGradient></defs><polygon points={`0,100 ${chartPoints(currentCumulative)} 100,100`} fill="url(#spendFill)"/><polyline points={chartPoints(priorCumulative)} className="priorLine"/><polyline points={chartPoints(currentCumulative)} className="currentLine"/></svg><div className="chartAxis"><span>$0</span><span>{money.format(cumulativeMax / 2)}</span><span>{money.format(cumulativeMax)}</span></div><div className="monthAxis"><span>Jan</span><span>Apr</span><span>Jul</span><span>Oct</span><span>Dec</span></div></div></article>
        </section>}

        <div className="privacyCallout"><b>Data boundary:</b> Expense transactions are stored in the local private database. Gemini credit-card activity remains a separately filterable source.</div>

    </div>
    <article className="pdfReport">
      <section className="pdfPage">
        <ReportHeader section="Household cash flow" date={reportDate} />
        <div className="pdfMetricGrid four"><div className="pdfMetric primary"><span>EXPENSES - {expensePeriod.toUpperCase()}</span><strong>{money.format(expenseData?.totalSpent ?? 0)}</strong><small>{expenseDateRange}</small></div><div className="pdfMetric"><span>HOUSEHOLD INCOME</span><strong>{money.format(expenseData?.totalIncome ?? 0)}</strong><small>Categorized Wells Fargo deposits</small></div><div className="pdfMetric"><span>NET CASH FLOW</span><strong>{money.format(expenseData?.net ?? 0)}</strong><small>{(expenseData?.net ?? 0) >= 0 ? "Positive" : "Negative"} for selected period</small></div><div className="pdfMetric"><span>TRANSACTIONS</span><strong>{qty.format(expenseData?.transactionCount ?? 0)}</strong><small>Posted purchases</small></div></div>
        <div className="pdfExpenseColumns"><div><ReportSectionTitle eyebrow="SPENDING MIX" title="Top categories" detail="Share of posted expenses" /><div className="pdfCategoryList">{reportExpenseCategories.map((category, index) => <div key={category.category}><span><i style={{background:expenseCategoryColors[index % expenseCategoryColors.length]}} />{category.category.replaceAll("_", " ")}</span><strong>{money.format(category.amount)}</strong><div><i style={{width:`${expenseData?.totalSpent ? category.amount / expenseData.totalSpent * 100 : 0}%`,background:expenseCategoryColors[index % expenseCategoryColors.length]}} /></div><small>{expenseData?.totalSpent ? `${(category.amount / expenseData.totalSpent * 100).toFixed(1)}%` : "0%"}</small></div>)}</div></div><div><ReportSectionTitle eyebrow="MONTHLY TREND" title="Expense pace" detail="Most recent reporting months" /><div className="pdfTrend">{reportExpenseTrend.map((point) => <div key={point.month}><div><i style={{height:`${point.expenses / reportExpenseTrendMax * 100}%`}} /></div><b>{money.format(point.expenses).replace(".00", "")}</b><span>{point.month.slice(5)}</span></div>)}</div></div></div>
        <div className="pdfNote"><b>Report scope:</b> This is a management summary. Transaction-level details, transfers and pending activity are not included.</div>
        <ReportFooter page="1 / 1" />
      </section>
    </article>
  </main>;
}

function Metric({ label, value, detail, tone = "neutral" }: { label: string; value: string; detail: string; tone?: string }) { return <div className={`metric ${tone}`}><span>{label}</span><strong>{value}</strong><small>{detail}</small></div>; }
function ReportHeader({ section, date }: { section: string; date: string }) { return <header className="pdfHeader"><div><span>BF</span><div><b>Expenses</b><small>Private household expense report</small></div></div><div><b>{section}</b><small>Prepared {date}</small></div></header>; }
function ReportSectionTitle({ eyebrow, title, detail }: { eyebrow: string; title: string; detail: string }) { return <div className="pdfSectionTitle"><div><span>{eyebrow}</span><h2>{title}</h2></div><small>{detail}</small></div>; }
function ReportFooter({ page }: { page: string }) { return <footer className="pdfFooter"><span>Expenses Board - confidential</span><span>{page}</span></footer>; }
function PeriodToggle({ value, onChange }: { value: RecurringPeriod; onChange: (value: RecurringPeriod) => void }) { const options: [RecurringPeriod, string][] = [["month", "This Month"], ["last-month", "Last Month"], ["ytd", "YTD"], ["last-year", "Last Year"], ["compare-month", "Compare Month"], ["compare-ytd", "Compare YTD"]]; if (value === "custom") options.push(["custom", "Custom range"]); return <div className="periodToggle" role="group" aria-label="Recurring cost period">{options.map(([period, label]) => <button key={period} className={value === period ? "active" : ""} onClick={() => onChange(period)}>{label}</button>)}</div>; }
function RecurringHeaderTotal({ period, totals }: { period: RecurringPeriod; totals: { currentMonth: number; lastMonth: number; current: number; prior: number; value: number } }) { const monthComparison = period === "compare-month"; const comparing = monthComparison || period === "compare-ytd"; const current = monthComparison ? totals.currentMonth : totals.current; const prior = monthComparison ? totals.lastMonth : totals.prior; const difference = current - prior; return comparing ? <div className="headerComparison"><span><small>{monthComparison ? "THIS MONTH" : "YTD"}</small><strong>{money.format(current)}</strong></span><span><small>{monthComparison ? "LAST MONTH" : "LAST YEAR YTD"}</small><strong>{money.format(prior)}</strong></span><em className={difference > 0 ? "over" : "under"}>{difference >= 0 ? "+" : "−"}{money.format(Math.abs(difference))}</em></div> : <strong>{money.format(totals.value)}</strong>; }
function RecurringRow({ item, period, amounts, onSelect }: { item: { merchant: string; account: string }; period: RecurringPeriod; amounts: { currentMonth: number; lastMonth: number; current: number; priorYtd: number; lastYear: number; value: number }; onSelect: () => void }) { const monthComparison = period === "compare-month"; const comparing = monthComparison || period === "compare-ytd"; const current = monthComparison ? amounts.currentMonth : amounts.current; const prior = monthComparison ? amounts.lastMonth : amounts.priorYtd; const difference = current - prior; const periodLabel = period === "custom" ? "Custom range" : period === "month" ? "This month" : period === "last-month" ? "Last month" : period === "ytd" ? "YTD" : period === "last-year" ? "Last year" : monthComparison ? "This month vs last month" : "YTD vs same period last year"; return <button type="button" className={`recurringRow ${comparing ? "comparing" : ""}`} onClick={onSelect} aria-label={`View ${item.merchant} transactions in Spending Activity`}><span className="recurringIcon">{item.merchant.charAt(0).toUpperCase()}</span><div><b>{item.merchant}</b><small>{periodLabel} · {item.account}</small></div>{comparing ? <div className="rowComparison"><strong>{money.format(current)}</strong><small className={difference > 0 ? "over" : "under"}>{difference >= 0 ? "+" : "−"}{money.format(Math.abs(difference))}</small><span>vs {money.format(prior)}</span></div> : <strong>{money.format(amounts.value)}</strong>}</button>; }
