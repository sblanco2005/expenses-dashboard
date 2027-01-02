"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  defaultPreset,
  formatRangeLabel,
  priorRange,
  resolveRange,
  todayEt,
  validCustomRange,
  type RangePreset,
} from "../lib/finance/dates";
import { prettyCategory, type ClassifiedCash } from "../lib/finance/classify";
import {
  accountSlices,
  categoryBreakdown,
  dailyDetails,
  detectAlerts,
  detectRecurring,
  filterCash,
  incomeShiftNote,
  historyStart,
  incomeBaseline,
  investmentSummaries,
  merchantBreakdown,
  monthlyTrend,
  prepareLedger,
  searchTransactions,
  sourceFreshness,
  summarize,
  type NamedAmount,
  type SourceFilter,
} from "../lib/finance/ledger";
import { asPlannerScenario, blankWorkingScenario, browserReviewedStore, browserScenarioStore, cachedLedger, fetchGoogleEmail, loadSampleLedger, loadScaleLedger, markReviewed, rememberLedger, restoreLedger, scenarioPeriodKey, scenarioPeriodLabel, sheetsSource, unmarkReviewed, type WorkingScenario } from "../lib/data";
import { PanelBoundary } from "./error-boundary";
import { addEstimatesToTrend, applyScenario, buildPlanner, estimateTotal, filteredMonthlySpend, type ScenarioEstimate, type ScenarioRule } from "../lib/finance/planner";
import { merchantKey } from "../lib/finance/classify";
import { merchantTooltip, normalizeMerchant, shortMerchant } from "../lib/data/merchants";
import { defaultBoardLocation, readBoardLocation, writeBoardSearch, type BoardLocation, type BoardView } from "../lib/ui/board-location";
import { PreferredsPanel } from "./preferreds";
import { Heatmap, TrendChart } from "./charts";
import { latestHoldingsByInstitution } from "../lib/finance/parse";
import { institutionLabel } from "../lib/finance/sources";
import { needsReview } from "../lib/finance/classify";
import type { Ledger } from "../lib/data/types";
import {
  readAllowedEmail,
  readClientId,
  readStoredToken,
  requestGoogleToken,
  saveAllowedEmail,
  saveClientId,
  signOutGoogle,
  storeToken,
} from "../lib/google-auth";

const money = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
const compact = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });
const qty = new Intl.NumberFormat("en-US");

const PRESETS: { id: RangePreset; label: string }[] = [
  { id: "month", label: "This month" },
  { id: "last-month", label: "Last month" },
  { id: "ytd", label: "YTD" },
  { id: "last-year", label: "2026" },
  { id: "last-12", label: "Last 12 months" },
  { id: "all", label: "All time" },
];

type View = "overview" | "spend" | "cash" | "invest" | "activity";

export default function Dashboard() {
  const today = todayEt();
  const [ledger, setLedger] = useState<Ledger | null>(null);
  const [status, setStatus] = useState("Loading sample preview…");
  const [error, setError] = useState<string | null>(null);
  const [email, setEmail] = useState<string | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [preset, setPreset] = useState<RangePreset>(defaultPreset(today));
  const [customOpen, setCustomOpen] = useState(false);
  const [customFrom, setCustomFrom] = useState("2026-01-01");
  const [customTo, setCustomTo] = useState(today);
  const [source, setSource] = useState<SourceFilter>("all");
  const [view, setView] = useState<View>("overview");
  const [category, setCategory] = useState<string | null>(null);
  const [merchant, setMerchant] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [kind, setKind] = useState<"all" | "spend" | "income" | "transfer" | "refund" | "review">("all");
  const [returnView, setReturnView] = useState<BoardView | null>(null);
  const [day, setDay] = useState<string | null>(null);
  const historyReady = useRef(false);
  const [reviewedIds, setReviewedIds] = useState<string[]>([]);
  const [showReviewed, setShowReviewed] = useState(false);
  const reviewedStore = useRef(browserReviewedStore());
  const scenarioStore = useRef(browserScenarioStore());
  const [scenario, setScenario] = useState<WorkingScenario>(blankWorkingScenario());
  const [scenarioOn, setScenarioOn] = useState(false);
  const [assumptionsOpen, setAssumptionsOpen] = useState(false);
  const [menuKey, setMenuKey] = useState<string | null>(null);
  const [overrideDrafts, setOverrideDrafts] = useState<Record<string, string>>({});
  const [setupOpen, setSetupOpen] = useState(false);
  const [clientId, setClientId] = useState("");
  const [allowedEmail, setAllowedEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const requestId = useRef(0);

  const classified = useMemo(() => (ledger ? prepareLedger(ledger) : []), [ledger]);
  const range = useMemo(
    () => resolveRange(preset, today, { from: customFrom, to: customTo }, ledger ? historyStart(ledger) : undefined),
    [preset, today, customFrom, customTo, ledger],
  );
  const prior = useMemo(() => priorRange(range), [range]);
  const periodRows = useMemo(() => filterCash(classified, range, source), [classified, range, source]);
  const priorRows = useMemo(() => filterCash(classified, prior, source), [classified, prior, source]);
  const graceDays = scenario.paycheckGraceDays ?? 5;
  const incomeRows = useMemo(() => incomeBaseline(classified, range, graceDays, today), [classified, range, graceDays, today]);
  const priorIncome = useMemo(() => incomeBaseline(classified, prior, graceDays, today), [classified, prior, graceDays, today]);
  const incomeNote = useMemo(() => incomeShiftNote(classified, range, graceDays, today), [classified, range, graceDays, today]);
  const periodKey = scenarioPeriodKey(range);
  const plannerScenario = useMemo(() => asPlannerScenario({ ...scenario, enabled: scenarioOn }), [scenario, scenarioOn]);
  const scenarioApplied = scenarioOn && scenario.rules.length > 0;
  const scenarioView = useMemo(
    () => (scenarioApplied ? applyScenario(periodRows, plannerScenario, range) : { rows: periodRows, estimates: [] as ScenarioEstimate[] }),
    [scenarioApplied, periodRows, plannerScenario, range],
  );
  const scenarioRows = scenarioView.rows;
  const scenarioEstimates = useMemo(() => scenarioView.estimates.map((estimate) => {
    if (estimate.kind !== "merchant" || estimate.category !== "OTHER") return estimate;
    const hit = classified.find((row) => merchantKey(row.merchant) === estimate.key);
    return hit ? { ...estimate, category: hit.category } : estimate;
  }), [scenarioView.estimates, classified]);
  const actualCategories = useMemo(() => categoryBreakdown(periodRows), [periodRows]);
  const actualMerchants = useMemo(() => merchantBreakdown(periodRows, category), [periodRows, category]);
  const scenarioTotals = useMemo(() => summarize(scenarioRows, incomeRows, reviewedIds), [scenarioRows, incomeRows, reviewedIds]);
  const actualTotals = useMemo(() => summarize(periodRows, incomeRows, reviewedIds), [periodRows, incomeRows, reviewedIds]);
  const totals = useMemo(() => {
    if (!scenarioApplied) return scenarioTotals;
    const spent = scenarioTotals.spent + estimateTotal(scenarioEstimates);
    const net = scenarioTotals.income - spent;
    return { ...scenarioTotals, spent, net, savingsRate: scenarioTotals.income > 0 ? net / scenarioTotals.income : null };
  }, [scenarioApplied, scenarioTotals, scenarioEstimates]);
  const priorTotals = useMemo(() => summarize(priorRows, priorIncome), [priorRows, priorIncome]);
  const categories = useMemo(() => scenarioCategories(actualCategories, scenarioRows, scenarioEstimates, scenarioApplied), [actualCategories, scenarioRows, scenarioEstimates, scenarioApplied]);
  const merchants = useMemo(() => scenarioMerchants(actualMerchants, scenarioRows, scenarioEstimates, scenarioApplied, category), [actualMerchants, scenarioRows, scenarioEstimates, scenarioApplied, category]);
  const trend = useMemo(() => monthlyTrend(scenarioApplied ? scenarioRows : periodRows, incomeRows, graceDays), [scenarioApplied, scenarioRows, periodRows, incomeRows, graceDays]);
  const adjustedTrend = useMemo(() => overviewAdjustedTrend(trend, scenarioEstimates), [trend, scenarioEstimates]);
  const days = useMemo(() => dailyDetails(periodRows), [periodRows]);
  const actualTrend = useMemo(() => monthlyTrend(periodRows, incomeRows, graceDays), [periodRows, incomeRows, graceDays]);
  const accounts = useMemo(() => accountSlices(periodRows, incomeRows), [periodRows, incomeRows]);
  const recurring = useMemo(() => detectRecurring(classified.filter((row) => source === "all" || row.source === source)), [classified, source]);
  const alerts = useMemo(() => detectAlerts(periodRows, classified), [periodRows, classified]);
  const freshness = useMemo(() => (ledger ? sourceFreshness(ledger.syncLog, [...classified, ...ledger.investments], reviewedIds) : []), [ledger, classified, reviewedIds]);
  const investments = useMemo(() => (ledger ? investmentSummaries(ledger.investments, range, reviewedIds) : []), [ledger, range, reviewedIds]);
  const reviewRows = useMemo(() => {
    const cash = periodRows.filter((row) => needsReview(row.reconciliationStatus));
    const invest = (ledger?.investments ?? []).filter((row) => needsReview(row.reconciliationStatus) && row.date >= range.start && row.date <= range.end);
    const rows = [
      ...cash.map((row) => ({ id: row.id, date: row.date, title: row.merchant, detail: `${row.accountName}${row.accountMask ? ` ••${row.accountMask}` : ""}`, amount: row.amount })),
      ...invest.map((row) => ({ id: row.id, date: row.date, title: row.description || row.symbol, detail: `${row.accountName}${row.accountMask ? ` ••${row.accountMask}` : ""}`, amount: row.amount })),
    ];
    return rows.filter((row) => showReviewed || !reviewedIds.includes(row.id));
  }, [periodRows, ledger, range, reviewedIds, showReviewed]);
  const holdings = useMemo(() => (ledger ? latestHoldingsByInstitution(ledger.holdings) : []), [ledger]);
  const overviewPlan = useMemo(() => {
    return buildPlanner(periodRows, incomeRows, range, today, plannerScenario, graceDays);
  }, [periodRows, incomeRows, range, today, plannerScenario, graceDays]);
  const filteredAverage = useMemo(
    () => filteredMonthlySpend(scenarioRows, incomeRows, range, today, { category, merchant }, scenarioEstimates, graceDays),
    [scenarioRows, incomeRows, range, today, category, merchant, scenarioEstimates, graceDays],
  );
  const visibleTx = useMemo(() => {
    let rows = periodRows;
    if (kind === "review") rows = rows.filter((row) => needsReview(row.reconciliationStatus) && (showReviewed || !reviewedIds.includes(row.id)));
    else if (kind !== "all") rows = rows.filter((row) => row.kind === kind || (kind === "spend" && row.kind === "refund"));
    if (category) rows = rows.filter((row) => row.category === category || (kind === "income" && row.kind === "income"));
    if (merchant) rows = rows.filter((row) => merchantKey(row.merchant) === merchantKey(normalizeMerchant(merchant, merchant)) || row.merchant === merchant);
    if (day) rows = rows.filter((row) => row.date === day);
    return searchTransactions(rows, query);
  }, [periodRows, kind, category, merchant, day, query, reviewedIds, showReviewed]);

  async function loadSample(scale = false) {
    const id = ++requestId.current;
    setBusy(true);
    setError(null);
    try {
      const next = scale ? await loadScaleLedger() : await loadSampleLedger();
      if (id !== requestId.current) return;
      rememberLedger(next);
      setLedger(next);
      setStatus(scale
        ? `Scale fixture · ${next.cash.length.toLocaleString()} cash rows · ${next.investments.length.toLocaleString()} investment rows`
        : "Sample preview · fictional numbers");
    } catch (err) {
      if (id !== requestId.current) return;
      setError(err instanceof Error ? err.message : "Sample data failed to load.");
    } finally {
      if (id === requestId.current) setBusy(false);
    }
  }

  async function loadLive(accessToken: string, accountEmail: string, force = false) {
    const id = ++requestId.current;
    setBusy(true);
    setError(null);
    try {
      const memoryHit = force ? null : cachedLedger();
      if (memoryHit?.mode === "live" && id === requestId.current) {
        setLedger(memoryHit);
        setEmail(accountEmail);
        setToken(accessToken);
        setStatus(`Live sheet · ${memoryHit.cash.length.toLocaleString()} cash rows · ${memoryHit.investments.length.toLocaleString()} investment rows`);
        setBusy(false);
        return;
      }
      const restored = force ? null : await restoreLedger();
      if (restored?.mode === "live" && id === requestId.current) {
        setLedger(restored);
        setEmail(accountEmail);
        setToken(accessToken);
        setStatus(`Live sheet · ${restored.cash.length.toLocaleString()} cash rows · ${restored.investments.length.toLocaleString()} investment rows · refreshing`);
      }
      const next = await sheetsSource(accessToken).load();
      if (id !== requestId.current) return;
      rememberLedger(next);
      setLedger(next);
      setEmail(accountEmail);
      setToken(accessToken);
      setStatus(`Live sheet · ${next.cash.length.toLocaleString()} cash rows · ${next.investments.length.toLocaleString()} investment rows`);
    } catch (err) {
      if (id !== requestId.current) return;
      setError(err instanceof Error ? err.message : "The Dashboard sheet could not be read.");
    } finally {
      if (id === requestId.current) setBusy(false);
    }
  }

  function snapshot(patch: Partial<BoardLocation> = {}): BoardLocation {
    return {
      view,
      preset,
      from: customFrom,
      to: customTo,
      source,
      category,
      merchant,
      query,
      kind,
      returnView,
      day,
      ...patch,
    };
  }

  function applyLocation(next: BoardLocation) {
    setView(next.view);
    setPreset(next.preset);
    setCustomFrom(next.from);
    setCustomTo(next.to);
    setSource(next.source);
    setCategory(next.category);
    setMerchant(next.merchant);
    setQuery(next.query);
    setKind(next.kind);
    setReturnView(next.returnView);
    setDay(next.day);
  }

  function navigate(patch: Partial<BoardLocation>, mode: "push" | "replace" = "push") {
    const next = snapshot(patch);
    applyLocation(next);
    const search = writeBoardSearch(next, window.location.search);
    const url = `${window.location.pathname}${search}`;
    try {
      if (mode === "replace") window.history.replaceState(next, "", url);
      else window.history.pushState(next, "", url);
    } catch {
      // Safari rejects history writes after about 100 calls in 10 seconds. The view still updates.
    }
  }

  useEffect(() => {
    const fallback = defaultBoardLocation(defaultPreset(today), today);
    applyLocation(readBoardLocation(window.location.search, fallback));
    historyReady.current = true;
    const onPop = () => applyLocation(readBoardLocation(window.location.search, fallback));
    window.addEventListener("popstate", onPop);
    const originalReplace = window.history.replaceState.bind(window.history);
    window.history.replaceState = ((...args: Parameters<History["replaceState"]>) => {
      try { return originalReplace(...args); } catch { return undefined; }
    }) as History["replaceState"];
    return () => {
      window.removeEventListener("popstate", onPop);
      window.history.replaceState = originalReplace;
    };
  }, [today]);

  useEffect(() => {
    reviewedStore.current = browserReviewedStore();
    setReviewedIds(reviewedStore.current.read());
    scenarioStore.current = browserScenarioStore();
    setClientId(readClientId());
    setAllowedEmail(readAllowedEmail());
    const params = new URLSearchParams(window.location.search);
    const stored = readStoredToken();
    if (params.get("fixture") === "scale") {
      void loadSample(true);
      return;
    }
    if (params.get("sample") === "1" || !stored) {
      void loadSample();
      return;
    }
    void loadLive(stored.accessToken, stored.email);
  }, []);

  async function connectGoogle() {
    const id = clientId.trim() || readClientId();
    if (!id) {
      setSetupOpen(true);
      setError("Add a Google OAuth client ID before connecting the live sheet.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const accessToken = await requestGoogleToken(id);
      const accountEmail = await fetchGoogleEmail(accessToken);
      const allow = (allowedEmail || readAllowedEmail()).trim().toLowerCase();
      if (allow && accountEmail.toLowerCase() !== allow) {
        signOutGoogle(accessToken);
        throw new Error("This Google account is not allowed to open the live sheet.");
      }
      storeToken({ accessToken, email: accountEmail, expiresAt: Date.now() + 50 * 60_000 });
      await loadLive(accessToken, accountEmail);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Google sign-in failed.");
      setBusy(false);
    }
  }

  function disconnect() {
    signOutGoogle(token);
    setToken(null);
    setEmail(null);
    void loadSample();
  }

  const spendDelta = priorTotals.spent === 0 ? null : ((actualTotals.spent - priorTotals.spent) / Math.abs(priorTotals.spent)) * 100;
  const catMax = categories.reduce((max, row) => Math.max(max, row.amount), 1);
  const merchMax = merchants.reduce((max, row) => Math.max(max, row.amount), 1);
  useEffect(() => {
    const saved = scenarioStore.current.read(periodKey);
    setScenario(saved);
    setScenarioOn(saved.enabled && saved.rules.length > 0);
  }, [periodKey]);

  function persistScenario(next: WorkingScenario) {
    scenarioStore.current.write(periodKey, next);
    setScenario(next);
    setScenarioOn(next.enabled && next.rules.length > 0);
  }

  function setRule(rule: ScenarioRule) {
    const rules = [...scenario.rules.filter((item) => !(item.kind === rule.kind && item.key === rule.key)), rule];
    persistScenario({ ...scenario, rules, enabled: true });
  }

  function clearRule(kind: ScenarioRule["kind"], key: string) {
    const rules = scenario.rules.filter((item) => !(item.kind === kind && item.key === key));
    persistScenario({ ...scenario, rules, enabled: rules.length > 0 && scenarioOn });
  }

  function ruleFor(kind: ScenarioRule["kind"], key: string) {
    return scenario.rules.find((item) => item.kind === kind && item.key === key);
  }
  const heatMaxSafe = days.reduce((max, day) => Math.max(max, day.expenses), 1);

  return (
    <div className="shell">
      <header className="topbar">
        <div>
          <p className="eyebrow">SANTIAGO BLANCO</p>
          <h1>Expense Monitor</h1>
        </div>
        <div className="topActions">
          {ledger?.mode === "sample" && <span className="pill sample">Sample data</span>}
          {ledger?.mode === "live" && <span className="pill live">Live sheet</span>}
          <button className="ghost" onClick={() => (token ? void loadLive(token, email ?? "", true) : void loadSample(new URLSearchParams(window.location.search).get("fixture") === "scale"))} disabled={busy}>
            {busy ? "Refreshing…" : "Refresh"}
          </button>
          {token ? (
            <button className="ghost" onClick={disconnect}>Sign out</button>
          ) : (
            <button className="primary" onClick={() => void connectGoogle()} disabled={busy}>Connect Google</button>
          )}
          <button className="ghost" onClick={() => setSetupOpen((open) => !open)}>Setup</button>
        </div>
      </header>

      {setupOpen && (
        <section className="panel setup">
          <h2>Private Google access</h2>
          <p>The live Dashboard sheet is read in this browser with your Google token. Nothing is uploaded, snapshotted, or stored on a server. Restrict the OAuth client to your Google account, then paste the client ID here.</p>
          <label>OAuth client ID<input value={clientId} onChange={(event) => setClientId(event.target.value)} placeholder="123.apps.googleusercontent.com" /></label>
          <label>Allowed Google email (optional)<input value={allowedEmail} onChange={(event) => setAllowedEmail(event.target.value)} placeholder="you@gmail.com" /></label>
          <button className="primary" onClick={() => { saveClientId(clientId); saveAllowedEmail(allowedEmail); setSetupOpen(false); }}>Save on this device</button>
        </section>
      )}

      {error && <div className="banner error">{error}</div>}
      <p className="statusLine">{status}{email ? ` · ${email}` : ""}{ledger ? ` · loaded ${new Date(ledger.loadedAt).toLocaleString()}` : ""}</p>

      <nav className="views">
        {([
          ["overview", "Overview"],
          ["spend", "Spending"],
          ["cash", "Cash flow"],
          ["invest", "Investments"],
          ["activity", "Activity"],
        ] as [View, string][]).map(([id, label]) => (
          <button key={id} className={view === id ? "active" : ""} onClick={() => navigate({ view: id })}>{label}</button>
        ))}
      </nav>

      <section className="filters">
        <div className="chips">
          {PRESETS.map((item) => (
            <button key={item.id} className={preset === item.id ? "active" : ""} onClick={() => { setCustomOpen(false); navigate({ preset: item.id, category: null, merchant: null, query: "", day: null }); }}>
              {item.id === "last-year" ? String(Number(today.slice(0, 4)) - 1) : item.label}
            </button>
          ))}
          <button className={preset === "custom" ? "active" : ""} onClick={() => setCustomOpen((open) => !open)}>Custom</button>
        </div>
        <div className="chips">
          {(["all", "chase", "wells-fargo", "gemini", "apple-card"] as SourceFilter[]).map((id) => (
            <button key={id} className={source === id ? "active" : ""} onClick={() => navigate({ source: id, category: null, merchant: null, query: "", day: null })}>
              {id === "all" ? "All cards & bank" : id === "wells-fargo" ? "Wells Fargo" : id === "apple-card" ? "Apple Card" : id[0].toUpperCase() + id.slice(1)}
            </button>
          ))}
        </div>
      </section>

      {customOpen && (
        <form className="custom" onSubmit={(event) => {
          event.preventDefault();
          if (!validCustomRange(customFrom, customTo, today)) return;
          navigate({ preset: "custom", from: customFrom, to: customTo });
        }}>
          <label>From<input type="date" value={customFrom} max={customTo} onChange={(event) => setCustomFrom(event.target.value)} /></label>
          <label>To<input type="date" value={customTo} min={customFrom} max={today} onChange={(event) => setCustomTo(event.target.value)} /></label>
          <button className="primary" type="submit">Apply</button>
        </form>
      )}

      <p className="rangeLabel">{range.label} · {formatRangeLabel(range.start, range.end)}</p>

      {(category || merchant || day || query || kind !== "all" || (returnView && returnView !== view)) && (
        <div className="reviewTools drillBar">
          <button className="primary" onClick={() => {
            if (returnView && returnView !== view) navigate({ view: returnView, merchant: null, day: null, query: merchant && query === merchant ? "" : query, returnView: null });
            else navigate({ view: "overview", category: null, merchant: null, day: null, query: "", kind: "all", returnView: null });
          }}>
            {returnView && returnView !== view ? `← Back to ${returnView === "spend" ? "Spending" : returnView === "cash" ? "Cash flow" : returnView === "invest" ? "Investments" : returnView === "activity" ? "Activity" : "Overview"}` : "← Back to Overview"}
          </button>
          {category && <button className="ghost" onClick={() => navigate({ category: null, merchant: null, query: query === prettyCategory(category) ? "" : query })}>Category: {prettyCategory(category)} ×</button>}
          {merchant && <button className="ghost" onClick={() => navigate({ merchant: null, query: query === merchant ? "" : query })}>Merchant: {merchant} ×</button>}
          {day && <button className="ghost" onClick={() => navigate({ day: null })}>Date: {day} ×</button>}
          {query && query !== merchant && <button className="ghost" onClick={() => navigate({ query: "" })}>Search: {query} ×</button>}
        </div>
      )}

      {scenario.rules.length > 0 && (
        <div className="reviewTools scenarioBanner">
          <button className={scenarioOn ? "primary" : "ghost"} onClick={() => {
            const enabled = !scenarioOn;
            persistScenario({ ...scenario, enabled });
          }}>
            Scenario {scenarioOn ? "on" : "off"}
          </button>
          {scenarioOn && <button className="ghost" onClick={() => persistScenario({ ...scenario, enabled: false })}>Turn off scenario</button>}
          <button className="ghost" onClick={() => persistScenario({ ...blankWorkingScenario(), taxRate: scenario.taxRate, pretax401k: scenario.pretax401k, roth401k: scenario.roth401k, savingsRate: scenario.savingsRate, paycheckGraceDays: scenario.paycheckGraceDays })}>Reset to actuals</button>
          <button className="ghost" onClick={() => {
            const cleared = scenarioStore.current.clearAllPeriods();
            setScenario({ ...cleared, taxRate: scenario.taxRate, pretax401k: scenario.pretax401k, roth401k: scenario.roth401k, savingsRate: scenario.savingsRate, paycheckGraceDays: scenario.paycheckGraceDays });
            setScenarioOn(false);
          }}>Clear all periods</button>
          <small>Scenario for {scenarioPeriodLabel(range)}</small>
        </div>
      )}

      {view === "overview" && <section className="hero">
        <article className="heroMain">
          <span>SPENT THIS PERIOD</span>
          <strong>{money.format(totals.spent)}</strong>
          <small>
            {spendDelta === null ? "No prior-period spend to compare" : `${spendDelta >= 0 ? "+" : ""}${spendDelta.toFixed(1)}% vs ${prior.label.toLowerCase()} (${money.format(priorTotals.spent)})${scenarioApplied ? " · actual spend" : ""}`}
          </small>
          {scenarioApplied && <em>Scenario applied · actual {money.format(actualTotals.spent)}</em>}
          {scenarioEstimates.length > 0 && <em>Includes Scenario estimate {money.format(estimateTotal(scenarioEstimates))}</em>}
          {totals.estimatedSpend > 0 && <em>Includes {money.format(totals.estimatedSpend)} estimated Target card payments</em>}
        </article>
        <Metric label="Income" value={money.format(totals.income)} detail={incomeNote ? `Wells Fargo deposits categorized as income · ${incomeNote}` : "Wells Fargo deposits categorized as income"} />
        <Metric label="Net cash flow" value={money.format(totals.net)} detail={scenarioApplied ? `Scenario applied · actual ${money.format(actualTotals.net)}` : (totals.net >= 0 ? "Income covered spending" : "Spending exceeded income")} tone={totals.net >= 0 ? "good" : "bad"} />
        <Metric label="Savings rate" value={totals.savingsRate === null ? "—" : `${(totals.savingsRate * 100).toFixed(1)}%`} detail={scenarioApplied ? `Scenario applied · actual ${actualTotals.savingsRate === null ? "—" : `${(actualTotals.savingsRate * 100).toFixed(1)}%`}` : "Net cash flow divided by income"} />
        <Metric label="Refunds netted" value={money.format(totals.refunds)} detail="Credits reduce spending" />
      </section>}

      {view === "overview" && overviewPlan && (
        <PanelBoundary title="Monthly averages">
        <section className="panel averagesRow" aria-label="Monthly averages">
          <header>
            <h2>Monthly averages</h2>
            <div className="reviewActions">
              {(category || merchant) && <button className="text" onClick={() => navigate({ category: null, merchant: null, query: "" })}>Clear filter</button>}
            </div>
          </header>
          <div className="averagesGrid">
            <div><span>Avg monthly spend</span><strong>{money.format(scenarioApplied ? overviewPlan.adjusted.spend : overviewPlan.actual.spend)}</strong></div>
            <div><span>Avg monthly income</span><strong>{money.format(overviewPlan.actual.income)}</strong></div>
            <div><span>Avg monthly gap</span><strong>{money.format(scenarioApplied ? overviewPlan.adjusted.gap : overviewPlan.actual.gap)}</strong></div>
            {filteredAverage && <div><span>{filteredAverage.label} avg / month</span><strong>{money.format(filteredAverage.spend)}</strong></div>}
            {scenarioApplied && (
              <>
                <div><span>Adjusted avg spend</span><strong>{money.format(overviewPlan.adjusted.spend)}</strong></div>
                <div><span>Required monthly take-home</span><strong>{money.format(overviewPlan.takeHome)}</strong></div>
              </>
            )}
          </div>
          <small>{overviewPlan.actual.months} complete month{overviewPlan.actual.months === 1 ? "" : "s"}{overviewPlan.partialMonths.length ? ` · partial months left out: ${overviewPlan.partialMonths.join(", ")}` : ""}{filteredAverage ? ` · filter ${filteredAverage.label}` : ""}{scenarioApplied ? ` · Scenario applied · actual ${money.format(overviewPlan.actual.spend)}/mo` : ""}</small>
        </section>
        </PanelBoundary>
      )}

      {view === "overview" && overviewPlan && (
        <PanelBoundary title="Scenario">
        <section className="panel planner" aria-label="Scenario">
          <header>
            <h2>Scenario</h2>
            <small>Scenario for {scenarioPeriodLabel(range)}. Overrides are the amount for this period.</small>
          </header>
          {scenario.rules.length > 0 && (
            <div className="chips scenarioChips">
              {scenario.rules.map((rule) => (
                <button key={`${rule.kind}-${rule.key}`} className="ghost" onClick={() => clearRule(rule.kind, rule.key)}>
                  {rule.mode === "exclude" ? `${rule.label} excluded` : `${rule.label} → ${money.format(rule.amount)} · Scenario estimate`} ×
                </button>
              ))}
            </div>
          )}
          <TrendChart
            points={scenarioApplied ? overviewPlan.adjustedMonths : overviewPlan.months}
            actualPoints={overviewPlan.months}
            scenarioOn={scenarioApplied}
          />
          <div className="grid two">
            <article className="stack">
              <label>Target savings rate {(scenario.savingsRate * 100).toFixed(0)}%
                <input aria-label="Target savings rate" type="range" min={0} max={50} step={1} value={Math.round(scenario.savingsRate * 100)} onChange={(event) => persistScenario({ ...scenario, savingsRate: Number(event.target.value) / 100 })} />
              </label>
              <article className="metric"><span>REQUIRED MONTHLY TAKE-HOME</span><strong>{money.format(overviewPlan.takeHome)}</strong><small>{scenario.savingsRate === 0 ? "Break-even on adjusted spending" : `To save ${(scenario.savingsRate * 100).toFixed(0)}%`}</small></article>
              <article className="metric"><span>REQUIRED ANNUAL GROSS</span><strong>{overviewPlan.gross === null ? "—" : money.format(overviewPlan.gross)}</strong><small>Assumption, not a tax filing</small></article>
              <article className="metric"><span>IMPLIED CURRENT GROSS</span><strong>{overviewPlan.impliedGross === null ? "—" : money.format(overviewPlan.impliedGross)}</strong><small>From average net deposits, same assumptions</small></article>
            </article>
            <article className="stack">
              <button className="ghost" onClick={() => setAssumptionsOpen((open) => !open)}>{assumptionsOpen ? "Hide assumptions" : "Assumptions"}</button>
              {assumptionsOpen && (
                <>
                  <label>Effective tax rate<input aria-label="Effective tax rate" type="number" min={0} max={80} step={0.5} value={Number((scenario.taxRate * 100).toFixed(1))} onChange={(event) => persistScenario({ ...scenario, taxRate: Number(event.target.value) / 100 })} /></label>
                  <label>Pre-tax 401k %<input aria-label="Pre-tax 401k %" type="number" min={0} max={50} step={0.5} value={Number((scenario.pretax401k * 100).toFixed(1))} onChange={(event) => persistScenario({ ...scenario, pretax401k: Number(event.target.value) / 100 })} /></label>
                  <label>Roth 401k %<input aria-label="Roth 401k %" type="number" min={0} max={50} step={0.5} value={Number((scenario.roth401k * 100).toFixed(1))} onChange={(event) => persistScenario({ ...scenario, roth401k: Number(event.target.value) / 100 })} /></label>
                  <label>Paycheck grace days<input aria-label="Paycheck grace days" type="number" min={0} max={15} step={1} value={graceDays} onChange={(event) => persistScenario({ ...scenario, paycheckGraceDays: Number(event.target.value) })} /></label>
                  <p className="reviewNote">Gross = (required monthly take-home × 12) / (1 − effective tax rate − pre-tax 401k % − Roth 401k %). Defaults are assumptions: tax 35%, pre-tax 401k 7%, Roth 3%.</p>
                </>
              )}
            </article>
          </div>
        </section>
        </PanelBoundary>
      )}

      {view === "overview" && overviewPlan && (
        <PanelBoundary title="Income from preferreds">
          <PreferredsPanel takeHome={overviewPlan.takeHome} />
        </PanelBoundary>
      )}

      {(view === "overview" || view === "spend") && (
        <PanelBoundary title="Categories and merchants">
        <section className="grid two">
          <article className="panel">
            <header><h2>Categories</h2>{category && <button className="text" onClick={() => navigate({ category: null, merchant: null })}>Show all</button>}</header>
            <div className="bars">
              {categories.map((row) => {
                const rule = ruleFor("category", row.name);
                return (
                  <div key={row.name} className={rule ? "barRow excluded" : "barRow"}>
                    <button className={category === row.name ? "bar selected" : "bar"} onClick={() => navigate({ category: category === row.name ? null : row.name, merchant: null })}>
                      <div><span>{prettyCategory(row.name)}</span><b>{money.format(row.amount)}</b></div>
                      {row.estimate && <small>Scenario estimate</small>}
                      <i style={{ width: `${Math.max(4, row.amount / catMax * 100)}%` }} />
                    </button>
                    <ScenarioMenu
                      id={`category:${row.name}`}
                      open={menuKey === `category:${row.name}`}
                      rule={rule}
                      draft={overrideDrafts[`category:${row.name}`] ?? (rule?.mode === "override" ? String(rule.amount) : "")}
                      onToggle={() => setMenuKey(menuKey === `category:${row.name}` ? null : `category:${row.name}`)}
                      onDraft={(value) => setOverrideDrafts((current) => ({ ...current, [`category:${row.name}`]: value }))}
                      onExclude={() => { setRule({ kind: "category", key: row.name, label: prettyCategory(row.name), mode: "exclude", amount: 0 }); setMenuKey(null); }}
                      onOverride={(amount) => { setRule({ kind: "category", key: row.name, label: prettyCategory(row.name), mode: "override", amount }); setMenuKey(null); }}
                      onClear={() => { clearRule("category", row.name); setMenuKey(null); }}
                    />
                  </div>
                );
              })}
              {!categories.length && <p className="empty">No posted spending in this range.</p>}
            </div>
          </article>
          <article className="panel">
            <header><h2>{category ? `${prettyCategory(category)} merchants` : "Top merchants"}</h2>{merchant && <button className="text" onClick={() => navigate({ merchant: null, query: query === merchant ? "" : query })}>Clear</button>}</header>
            <div className="bars">
              {merchants.slice(0, 12).map((row) => {
                const key = merchantKey(row.name);
                const rule = ruleFor("merchant", key);
                return (
                  <div key={row.name} className={rule ? "barRow excluded" : "barRow"}>
                    <button className={merchant === row.name ? "bar selected" : "bar"} onClick={() => {
                      const nextMerchant = merchant === row.name ? null : row.name;
                      navigate({ merchant: nextMerchant, view: "activity", query: nextMerchant ?? "", returnView: view });
                    }}>
                      <div><span title={row.name}>{shortMerchant(row.name)}</span><b>{money.format(row.amount)}</b></div>
                      <small>{row.estimate ? "Scenario estimate" : `${row.count} transaction${row.count === 1 ? "" : "s"}`}</small>
                      <i style={{ width: `${Math.max(4, row.amount / merchMax * 100)}%` }} />
                    </button>
                    <ScenarioMenu
                      id={`merchant:${key}`}
                      open={menuKey === `merchant:${key}`}
                      rule={rule}
                      draft={overrideDrafts[`merchant:${key}`] ?? (rule?.mode === "override" ? String(rule.amount) : "")}
                      onToggle={() => setMenuKey(menuKey === `merchant:${key}` ? null : `merchant:${key}`)}
                      onDraft={(value) => setOverrideDrafts((current) => ({ ...current, [`merchant:${key}`]: value }))}
                      onExclude={() => { setRule({ kind: "merchant", key, label: row.name, mode: "exclude", amount: 0 }); setMenuKey(null); }}
                      onOverride={(amount) => { setRule({ kind: "merchant", key, label: row.name, mode: "override", amount }); setMenuKey(null); }}
                      onClear={() => { clearRule("merchant", key); setMenuKey(null); }}
                    />
                  </div>
                );
              })}
            </div>
          </article>
        </section>
        </PanelBoundary>
      )}

      {(view === "overview" || view === "cash") && (
        <PanelBoundary title="Trend and calendar">
        <section className="grid two">
          <article className="panel">
            <header><h2>Monthly trend</h2><small>Spending vs income</small></header>
            <TrendChart points={scenarioApplied ? adjustedTrend : trend} actualPoints={actualTrend} scenarioOn={scenarioApplied} />
          </article>
          <article className="panel">
            <header><h2>Calendar heatmap</h2><small>Daily spending</small></header>
            <Heatmap days={days} max={heatMaxSafe} onSelect={(date) => navigate({ day: date, view: "activity", returnView: view })} />
          </article>
        </section>
        </PanelBoundary>
      )}

      {(view === "overview" || view === "cash") && (
        <PanelBoundary title="Accounts and alerts">
        <section className="grid two">
          <article className="panel">
            <header><h2>Accounts & cards</h2></header>
            <div className="accountGrid">
              {accounts.map((account) => (
                <div key={account.id} className="accountCard">
                  <b>{account.name}</b>
                  <strong>{money.format(account.spent)}</strong>
                  <small>{account.count} spend rows{account.income ? ` · ${money.format(account.income)} income` : ""}</small>
                </div>
              ))}
            </div>
          </article>
          <article className="panel">
            <header><h2>Alerts</h2><small>Large or unusual charges</small></header>
            <div className="stack">
              {alerts.map((alert) => (
                <div key={alert.id} className="alertRow">
                  <div><b title={alert.merchant}>{shortMerchant(alert.merchant)}</b><small>{alert.date} · {alert.reason} · {alert.source}</small></div>
                  <strong>{money.format(alert.amount)}</strong>
                </div>
              ))}
              {!alerts.length && <p className="empty">No unusual charges in this range.</p>}
            </div>
          </article>
        </section>
        </PanelBoundary>
      )}

      {(view === "overview" || view === "cash") && (
        <PanelBoundary title="Subscriptions and bills">
        <section className="grid two">
          <article className="panel">
            <header><h2>Subscriptions</h2><small>Estimated monthly cost</small></header>
            <RecurringList items={recurring.filter((item) => item.kind === "subscription")} />
          </article>
          <article className="panel">
            <header><h2>Bills</h2><small>Repeating household costs</small></header>
            <RecurringList items={recurring.filter((item) => item.kind === "bill" || item.kind === "other")} />
          </article>
        </section>
        </PanelBoundary>
      )}

      {(view === "overview" || view === "invest") && (
        <PanelBoundary title="Investment activity">
        <section className="panel">
          <header><h2>Investment activity</h2><small>Dividends, contributions, buys and sells stay out of household spending</small></header>
          <div className="investGrid">
            {investments.map((row) => (
              <div key={row.source} className="investCard">
                <b>{institutionLabel(row.source)}</b>
                <dl>
                  <div><dt>Dividends</dt><dd>{money.format(row.dividends)}</dd></div>
                  <div><dt>Contributions</dt><dd>{money.format(row.contributions)}</dd></div>
                  <div><dt>Buys</dt><dd>{money.format(row.buys)}</dd></div>
                  <div><dt>Sells</dt><dd>{money.format(row.sells)}</dd></div>
                  <div><dt>Fees</dt><dd>{money.format(row.fees)}</dd></div>
                </dl>
                {row.reviewCount > 0 && <em>{row.reviewCount} row{row.reviewCount === 1 ? "" : "s"} need review</em>}
              </div>
            ))}
          </div>
          {holdings.length > 0 && (
            <div className="holdings">
              {holdings.map((row) => (
                <p key={row.institution}><b>{row.institution}</b> snapshot {row.snapshotDate} · {row.positions} position{row.positions === 1 ? "" : "s"} · {compact.format(row.value)}</p>
              ))}
            </div>
          )}
        </section>
        </PanelBoundary>
      )}

      {(view === "overview" || view === "activity") && (
        <PanelBoundary title="Transactions">
        <section className="panel">
          <header>
            <h2>Transactions</h2>
            <small>{kind === "review" ? `${qty.format(reviewRows.length)} flagged` : `${qty.format(visibleTx.length)} match${visibleTx.length === 1 ? "" : "es"} · spend ${money.format(visibleTx.reduce((sum, row) => sum + row.spendAmount, 0))} · income ${money.format(visibleTx.reduce((sum, row) => sum + row.incomeAmount, 0))}`}</small>
          </header>
          <div className="tableTools">
            <input value={query} onChange={(event) => {
              const nextQuery = event.target.value;
              navigate({
                query: nextQuery,
                merchant: merchant && nextQuery !== merchant ? null : merchant,
                category: !merchant && category && nextQuery !== prettyCategory(category) ? null : category,
              }, "replace");
            }} placeholder="Search merchant, category, account…" />
            <div className="chips">
              {(["all", "spend", "income", "transfer", "refund", "review"] as const).map((id) => (
                <button key={id} className={kind === id ? "active" : ""} onClick={() => navigate({ kind: id })}>{id === "review" ? "needs review" : id}</button>
              ))}
            </div>
          </div>
          {kind === "review" && (
            <div className="reviewTools">
              <button className="primary" onClick={() => setReviewedIds(markReviewed(reviewedStore.current, reviewRows.filter((row) => !reviewedIds.includes(row.id)).map((row) => row.id)))}>Mark visible reviewed</button>
              <button className="ghost" onClick={() => setShowReviewed((value) => !value)}>{showReviewed ? "Hide reviewed" : "Show reviewed"}</button>
            </div>
          )}
          {kind === "review" ? (
            <div className="stack">
              {reviewRows.map((row) => (
                <div key={row.id} className="alertRow">
                  <div><b>{row.title}</b><small>{row.date} · {row.detail}{reviewedIds.includes(row.id) ? " · reviewed" : " · needs review"}</small></div>
                  <div className="reviewActions">
                    <strong>{money.format(Math.abs(row.amount))}</strong>
                    {reviewedIds.includes(row.id) ? (
                      <button className="ghost" onClick={() => setReviewedIds(unmarkReviewed(reviewedStore.current, [row.id]))}>Undo</button>
                    ) : (
                      <button className="ghost" onClick={() => setReviewedIds(markReviewed(reviewedStore.current, [row.id]))}>Mark reviewed</button>
                    )}
                  </div>
                </div>
              ))}
              {!reviewRows.length && <p className="empty">No flagged rows left in this range.</p>}
            </div>
          ) : (
            <VirtualTable rows={visibleTx} reviewedIds={reviewedIds} />
          )}
        </section>
        </PanelBoundary>
      )}

      {view === "overview" && <PanelBoundary title="Source freshness">
      <section className="panel">
        <header><h2>Source freshness</h2><small>Latest Sync log run for each account</small></header>
        <div className="freshGrid">
          {freshness.map((row) => (
            <div key={row.source} className={`fresh ${row.status}`}>
              <b>{row.source}</b>
              <span>{row.lastRun ?? "No sync yet"}</span>
              <small>{row.status}{row.providerUpdatedAt ? ` · provider ${row.providerUpdatedAt}` : ""}</small>
              {/needs_review/i.test(row.status) && row.notes && (
                <details>
                  <summary>Why flagged</summary>
                  <p>{row.notes}</p>
                </details>
              )}
            </div>
          ))}
        </div>
        {totals.reviewCount > 0 && <p className="reviewNote">{totals.reviewCount} cash row{totals.reviewCount === 1 ? "" : "s"} in this range {totals.reviewCount === 1 ? "is" : "are"} marked needs_review.</p>}
        {ledger && ledger.duplicatesDropped > 0 && <p className="reviewNote">{ledger.duplicatesDropped} duplicate provider ID{ledger.duplicatesDropped === 1 ? "" : "s"} {ledger.duplicatesDropped === 1 ? "was" : "were"} ignored.</p>}
      </section>
      </PanelBoundary>}

      {view === "overview" && <footer>
        Transfers, card payments, and internal moves are excluded from spending and income. Refunds net against spending. Target card payments are estimated because those purchases are not imported as card rows.
      </footer>}
    </div>
  );
}

function scenarioCategories(actual: NamedAmount[], remaining: ClassifiedCash[], estimates: ScenarioEstimate[], applied: boolean): NamedAmount[] {
  if (!applied) return actual;
  const remainingTotals = new Map<string, number>();
  for (const row of remaining) {
    if (row.kind !== "spend" && row.kind !== "refund") continue;
    remainingTotals.set(row.category, (remainingTotals.get(row.category) ?? 0) + row.spendAmount);
  }
  const next = actual.map((row) => {
    const estimate = estimates.find((item) => item.kind === "category" && item.key === row.name);
    if (estimate) return { ...row, amount: estimate.amount, estimate: true };
    const added = estimates.filter((item) => item.kind === "merchant" && item.category === row.name).reduce((sum, item) => sum + item.amount, 0);
    return { ...row, amount: (remainingTotals.get(row.name) ?? 0) + added, estimate: false };
  });
  for (const estimate of estimates) {
    if (estimate.kind !== "category" || next.some((row) => row.name === estimate.key)) continue;
    next.push({ name: estimate.key, amount: estimate.amount, count: 0, estimate: true });
  }
  return next;
}

function scenarioMerchants(actual: NamedAmount[], remaining: ClassifiedCash[], estimates: ScenarioEstimate[], applied: boolean, category: string | null): NamedAmount[] {
  if (!applied) return actual;
  const remainingRows = remaining.filter((row) => (row.kind === "spend" || row.kind === "refund") && (!category || row.category === category));
  const totals = new Map<string, NamedAmount>();
  for (const row of remainingRows) {
    const key = merchantKey(row.merchant);
    const current = totals.get(key) ?? { name: row.merchant, amount: 0, count: 0, category: row.category };
    current.amount += row.spendAmount;
    current.count += 1;
    totals.set(key, current);
  }
  const next = actual.map((row) => {
    const key = merchantKey(row.name);
    const estimate = estimates.find((item) => item.kind === "merchant" && item.key === key);
    if (estimate && (!category || estimate.category === category)) return { ...row, amount: estimate.amount, count: 0, estimate: true };
    return totals.get(key) ?? { ...row, amount: 0, count: 0 };
  });
  for (const estimate of estimates) {
    if (estimate.kind !== "merchant") continue;
    if (category && estimate.category !== category) continue;
    if (next.some((row) => merchantKey(row.name) === estimate.key)) continue;
    next.push({ name: estimate.label, amount: estimate.amount, count: 0, category: estimate.category, estimate: true });
  }
  return next;
}

function overviewAdjustedTrend(points: { month: string; expenses: number; income: number }[], estimates: ScenarioEstimate[]) {
  return addEstimatesToTrend(points, estimates);
}

function ScenarioMenu({
  id,
  open,
  rule,
  draft,
  onToggle,
  onDraft,
  onExclude,
  onOverride,
  onClear,
}: {
  id: string;
  open: boolean;
  rule?: ScenarioRule;
  draft: string;
  onToggle: () => void;
  onDraft: (value: string) => void;
  onExclude: () => void;
  onOverride: (amount: number) => void;
  onClear: () => void;
}) {
  return (
    <div className="scenarioMenuWrap">
      <button className="ghost chipMenu" aria-label={`${id} scenario actions`} onClick={onToggle}>⋯</button>
      {rule && <button className="text" onClick={onClear}>Include</button>}
      {open && (
        <div className="scenarioMenu">
          <button className="text" onClick={rule?.mode === "exclude" ? onClear : onExclude}>{rule?.mode === "exclude" ? "Include" : "Exclude"}</button>
          <input aria-label={`${id} period override`} value={draft} onChange={(event) => onDraft(event.target.value)} placeholder="Amount for this period" inputMode="decimal" />
          <button className="text" onClick={() => { const amount = Number(draft); if (Number.isFinite(amount)) onOverride(amount); }}>Set</button>
        </div>
      )}
    </div>
  );
}

function Metric({ label, value, detail, tone }: { label: string; value: string; detail: string; tone?: string }) {
  return <article className={`metric ${tone ?? ""}`}><span>{label}</span><strong>{value}</strong><small>{detail}</small></article>;
}

function RecurringList({ items }: { items: { merchant: string; monthly: number; months: number; account: string }[] }) {
  if (!items.length) return <p className="empty">No repeating charges detected yet.</p>;
  return (
    <div className="stack">
      {items.slice(0, 8).map((item) => (
        <div key={item.merchant} className="alertRow">
          <div><b title={item.merchant}>{shortMerchant(item.merchant)}</b><small>{item.months} months · {item.account}</small></div>
          <strong>{money.format(item.monthly)}/mo</strong>
        </div>
      ))}
    </div>
  );
}

function VirtualTable({ rows, reviewedIds }: { rows: ClassifiedCash[]; reviewedIds: string[] }) {
  const scroller = useRef<HTMLDivElement>(null);
  const [scrollTop, setScrollTop] = useState(0);
  const rowHeight = 56;
  const height = 520;
  const start = Math.max(0, Math.floor(scrollTop / rowHeight) - 8);
  const visible = Math.ceil(height / rowHeight) + 16;
  const slice = rows.slice(start, start + visible);
  return (
    <div className="tableWrap" ref={scroller} onScroll={(event) => setScrollTop(event.currentTarget.scrollTop)} style={{ height }}>
      <div style={{ height: rows.length * rowHeight, position: "relative" }}>
        {slice.map((row, index) => (
          <div key={row.id} className={`txRow ${row.kind}`} style={{ top: (start + index) * rowHeight }}>
            <span>{row.date}</span>
            <div>
              <b title={merchantTooltip(row.merchant, row.rawMerchant ?? row.merchant, row.description)}>{shortMerchant(row.merchant)}</b>
              <small>{row.description && row.description !== row.merchant ? `${row.description} · ` : ""}{row.accountName}{row.accountMask ? ` ••${row.accountMask}` : ""} · {prettyCategory(row.category)}{row.estimated ? " · estimated" : ""}{/needs_review/i.test(row.reconciliationStatus) ? (reviewedIds.includes(row.id) ? " · reviewed" : " · needs review") : ""}</small>
            </div>
            <strong>{row.amount < 0 ? "+" : "−"}{money.format(Math.abs(row.amount))}</strong>
          </div>
        ))}
      </div>
    </div>
  );
}
