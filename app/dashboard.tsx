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
import { prettyCategory } from "../lib/finance/classify";
import {
  accountSlices,
  categoryBreakdown,
  dailySpend,
  detectAlerts,
  detectRecurring,
  filterCash,
  historyStart,
  incomeBaseline,
  investmentSummaries,
  merchantBreakdown,
  monthlyTrend,
  prepareLedger,
  searchTransactions,
  sourceFreshness,
  summarize,
  type SourceFilter,
} from "../lib/finance/ledger";
import { browserReviewedStore, browserScenarioStore, fetchGoogleEmail, loadSampleLedger, markReviewed, sheetsSource, unmarkReviewed } from "../lib/data";
import type { ScenarioBook } from "../lib/data/scenarios";
import { PlannerPanel } from "./planner";
import { PanelBoundary } from "./error-boundary";
import { applyScenarioRows, buildPlanner, filteredMonthlySpend, scenarioHasAdjustments } from "../lib/finance/planner";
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

type View = "overview" | "planner" | "spend" | "cash" | "invest" | "activity";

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
  const [reviewedIds, setReviewedIds] = useState<string[]>([]);
  const [showReviewed, setShowReviewed] = useState(false);
  const reviewedStore = useRef(browserReviewedStore());
  const scenarioStore = useRef(browserScenarioStore());
  const [scenarioBook, setScenarioBook] = useState<ScenarioBook | null>(null);
  const [scenarioOn, setScenarioOn] = useState(false);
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
  const incomeRows = useMemo(() => incomeBaseline(classified, range), [classified, range]);
  const priorIncome = useMemo(() => incomeBaseline(classified, prior), [classified, prior]);
  const activeScenario = scenarioBook?.scenarios.find((item) => item.id === scenarioBook.activeId) ?? scenarioBook?.scenarios[0] ?? null;
  const scenarioApplied = scenarioOn && scenarioHasAdjustments(activeScenario);
  const scenarioRows = useMemo(
    () => (scenarioApplied ? applyScenarioRows(periodRows, activeScenario, range) : periodRows),
    [scenarioApplied, periodRows, activeScenario, range],
  );
  const totals = useMemo(() => summarize(scenarioRows, incomeRows, reviewedIds), [scenarioRows, incomeRows, reviewedIds]);
  const actualTotals = useMemo(() => summarize(periodRows, incomeRows, reviewedIds), [periodRows, incomeRows, reviewedIds]);
  const priorTotals = useMemo(() => summarize(priorRows, priorIncome), [priorRows, priorIncome]);
  const categories = useMemo(() => categoryBreakdown(scenarioRows), [scenarioRows]);
  const merchants = useMemo(() => merchantBreakdown(scenarioRows, category), [scenarioRows, category]);
  const boardRows = scenarioApplied ? scenarioRows : periodRows;
  const trend = useMemo(() => monthlyTrend(boardRows, incomeRows), [boardRows, incomeRows]);
  const days = useMemo(() => dailySpend(boardRows), [boardRows]);
  const accounts = useMemo(() => accountSlices(boardRows, incomeRows), [boardRows, incomeRows]);
  const recurring = useMemo(() => detectRecurring(classified.filter((row) => source === "all" || row.source === source)), [classified, source]);
  const alerts = useMemo(() => detectAlerts(boardRows, classified), [boardRows, classified]);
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
    const scenario = scenarioBook?.scenarios.find((item) => item.id === scenarioBook.activeId) ?? scenarioBook?.scenarios[0] ?? {
      id: "base",
      name: "Base plan",
      rules: [],
      savingsRate: 0,
      taxRate: 0.35,
      pretax401k: 0.07,
      roth401k: 0.03,
    };
    return buildPlanner(scenarioApplied ? scenarioRows : periodRows, incomeRows, range, today, scenarioApplied ? scenario : { ...scenario, rules: [] });
  }, [periodRows, scenarioRows, incomeRows, range, today, scenarioBook, scenarioApplied]);
  const filteredAverage = useMemo(
    () => filteredMonthlySpend(scenarioRows, incomeRows, range, today, { category, merchant }),
    [scenarioRows, incomeRows, range, today, category, merchant],
  );
  const visibleTx = useMemo(() => {
    let rows = periodRows;
    if (kind === "review") rows = rows.filter((row) => needsReview(row.reconciliationStatus) && (showReviewed || !reviewedIds.includes(row.id)));
    else if (kind !== "all") rows = rows.filter((row) => row.kind === kind || (kind === "spend" && row.kind === "refund"));
    if (category) rows = rows.filter((row) => row.category === category || (kind === "income" && row.kind === "income"));
    if (merchant) rows = rows.filter((row) => row.merchant === merchant);
    return searchTransactions(rows, query);
  }, [periodRows, kind, category, merchant, query, reviewedIds, showReviewed]);

  async function loadSample() {
    const id = ++requestId.current;
    setBusy(true);
    setError(null);
    try {
      const next = await loadSampleLedger();
      if (id !== requestId.current) return;
      setLedger(next);
      setStatus("Sample preview · fictional numbers");
    } catch (err) {
      if (id !== requestId.current) return;
      setError(err instanceof Error ? err.message : "Sample data failed to load.");
    } finally {
      if (id === requestId.current) setBusy(false);
    }
  }

  async function loadLive(accessToken: string, accountEmail: string) {
    const id = ++requestId.current;
    setBusy(true);
    setError(null);
    try {
      const next = await sheetsSource(accessToken).load();
      if (id !== requestId.current) return;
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

  useEffect(() => {
    reviewedStore.current = browserReviewedStore();
    setReviewedIds(reviewedStore.current.read());
    scenarioStore.current = browserScenarioStore();
    const book = scenarioStore.current.read();
    setScenarioBook(book);
    const active = book.scenarios.find((item) => item.id === book.activeId) ?? book.scenarios[0];
    setScenarioOn(scenarioHasAdjustments(active));
    setClientId(readClientId());
    setAllowedEmail(readAllowedEmail());
    const params = new URLSearchParams(window.location.search);
    const stored = readStoredToken();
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

  const spendDelta = priorTotals.spent === 0 ? null : ((totals.spent - priorTotals.spent) / Math.abs(priorTotals.spent)) * 100;
  const catMax = categories.reduce((max, row) => Math.max(max, row.amount), 1);
  const merchMax = merchants.reduce((max, row) => Math.max(max, row.amount), 1);
  const heatMaxSafe = days.reduce((max, day) => Math.max(max, day.expenses), 1);
  const trendMaxSafe = trend.reduce((max, point) => Math.max(max, point.expenses, point.income), 1);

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
          <button className="ghost" onClick={() => (token ? void loadLive(token, email ?? "") : void loadSample())} disabled={busy}>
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
          ["planner", "Planner"],
          ["spend", "Spending"],
          ["cash", "Cash flow"],
          ["invest", "Investments"],
          ["activity", "Activity"],
        ] as [View, string][]).map(([id, label]) => (
          <button key={id} className={view === id ? "active" : ""} onClick={() => setView(id)}>{label}</button>
        ))}
      </nav>

      <section className="filters">
        <div className="chips">
          {PRESETS.map((item) => (
            <button key={item.id} className={preset === item.id ? "active" : ""} onClick={() => { setPreset(item.id); setCustomOpen(false); setCategory(null); setMerchant(null); }}>
              {item.id === "last-year" ? String(Number(today.slice(0, 4)) - 1) : item.label}
            </button>
          ))}
          <button className={preset === "custom" ? "active" : ""} onClick={() => setCustomOpen((open) => !open)}>Custom</button>
        </div>
        <div className="chips">
          {(["all", "chase", "wells-fargo", "gemini", "apple-card"] as SourceFilter[]).map((id) => (
            <button key={id} className={source === id ? "active" : ""} onClick={() => { setSource(id); setCategory(null); setMerchant(null); }}>
              {id === "all" ? "All cards & bank" : id === "wells-fargo" ? "Wells Fargo" : id === "apple-card" ? "Apple Card" : id[0].toUpperCase() + id.slice(1)}
            </button>
          ))}
        </div>
      </section>

      {customOpen && (
        <form className="custom" onSubmit={(event) => {
          event.preventDefault();
          if (!validCustomRange(customFrom, customTo, today)) return;
          setPreset("custom");
        }}>
          <label>From<input type="date" value={customFrom} max={customTo} onChange={(event) => setCustomFrom(event.target.value)} /></label>
          <label>To<input type="date" value={customTo} min={customFrom} max={today} onChange={(event) => setCustomTo(event.target.value)} /></label>
          <button className="primary" type="submit">Apply</button>
        </form>
      )}

      <p className="rangeLabel">{range.label} · {formatRangeLabel(range.start, range.end)}</p>

      {view === "planner" && scenarioBook && (
        <PanelBoundary title="Planner">
        <PlannerPanel
          spendRows={periodRows}
          incomeRows={incomeRows}
          range={range}
          today={today}
          book={scenarioBook}
          scenarioOn={scenarioOn}
          onBack={() => setView("overview")}
          onScenarioOn={setScenarioOn}
          onChange={(book) => {
            scenarioStore.current.write(book);
            setScenarioBook(book);
            const active = book.scenarios.find((item) => item.id === book.activeId) ?? book.scenarios[0];
            if (!scenarioHasAdjustments(active)) setScenarioOn(false);
          }}
        />
        </PanelBoundary>
      )}

      {view !== "planner" && activeScenario && scenarioHasAdjustments(activeScenario) && (
        <div className="reviewTools scenarioBanner">
          <button className={scenarioOn ? "primary" : "ghost"} onClick={() => setScenarioOn((value) => !value)}>
            Scenario: {activeScenario.name} {scenarioOn ? "on" : "off"}
          </button>
          {scenarioOn && <button className="ghost" onClick={() => setScenarioOn(false)}>Turn off scenario</button>}
          {view !== "overview" && <button className="ghost" onClick={() => setView("overview")}>Back to Overview</button>}
        </div>
      )}

      {view === "overview" && <section className="hero">
        <article className="heroMain">
          <span>SPENT THIS PERIOD</span>
          <strong>{money.format(totals.spent)}</strong>
          <small>
            {spendDelta === null ? "No prior-period spend to compare" : `${spendDelta >= 0 ? "+" : ""}${spendDelta.toFixed(1)}% vs ${prior.label.toLowerCase()} (${money.format(priorTotals.spent)})`}
          </small>
          {scenarioApplied && <em>Scenario applied · actual {money.format(actualTotals.spent)}</em>}
          {totals.estimatedSpend > 0 && <em>Includes {money.format(totals.estimatedSpend)} estimated Target card payments</em>}
        </article>
        <Metric label="Income" value={money.format(totals.income)} detail="Wells Fargo deposits categorized as income" />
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
              {(category || merchant) && <button className="text" onClick={() => { setCategory(null); setMerchant(null); }}>Clear filter</button>}
              <button className="text" onClick={() => setView("planner")}>Open Planner →</button>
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

      {(view === "overview" || view === "spend") && (
        <PanelBoundary title="Categories and merchants">
        <section className="grid two">
          <article className="panel">
            <header><h2>Categories</h2>{category && <button className="text" onClick={() => { setCategory(null); setMerchant(null); }}>Show all</button>}</header>
            <div className="bars">
              {categories.map((row) => (
                <button key={row.name} className={category === row.name ? "bar selected" : "bar"} onClick={() => { setCategory(category === row.name ? null : row.name); setMerchant(null); }}>
                  <div><span>{prettyCategory(row.name)}</span><b>{money.format(row.amount)}</b></div>
                  <i style={{ width: `${Math.max(4, row.amount / catMax * 100)}%` }} />
                </button>
              ))}
              {!categories.length && <p className="empty">No posted spending in this range.</p>}
            </div>
          </article>
          <article className="panel">
            <header><h2>{category ? `${prettyCategory(category)} merchants` : "Top merchants"}</h2>{merchant && <button className="text" onClick={() => setMerchant(null)}>Clear</button>}</header>
            <div className="bars">
              {merchants.slice(0, 12).map((row) => (
                <button key={row.name} className={merchant === row.name ? "bar selected" : "bar"} onClick={() => { setMerchant(merchant === row.name ? null : row.name); setView("activity"); }}>
                  <div><span>{row.name}</span><b>{money.format(row.amount)}</b></div>
                  <small>{row.count} transaction{row.count === 1 ? "" : "s"}</small>
                  <i style={{ width: `${Math.max(4, row.amount / merchMax * 100)}%` }} />
                </button>
              ))}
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
            <div className="trend">
              {trend.map((point) => (
                <div key={point.month} className="trendCol">
                  <div className="trendBars">
                    <i className="spend" style={{ height: `${point.expenses / trendMaxSafe * 100}%` }} />
                    <i className="income" style={{ height: `${point.income / trendMaxSafe * 100}%` }} />
                  </div>
                  <span>{point.month.slice(5)}</span>
                </div>
              ))}
            </div>
          </article>
          <article className="panel">
            <header><h2>Calendar heatmap</h2><small>Daily spending</small></header>
            <div className="heat">
              {days.map((day) => (
                <i key={day.date} title={`${day.date}: ${money.format(day.expenses)}`} style={{ opacity: 0.18 + (day.expenses / heatMaxSafe) * 0.82 }} />
              ))}
            </div>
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
                  <div><b>{alert.merchant}</b><small>{alert.date} · {alert.reason} · {alert.source}</small></div>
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
            <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search merchant, category, account…" />
            <div className="chips">
              {(["all", "spend", "income", "transfer", "refund", "review"] as const).map((id) => (
                <button key={id} className={kind === id ? "active" : ""} onClick={() => setKind(id)}>{id === "review" ? "needs review" : id}</button>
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

function Metric({ label, value, detail, tone }: { label: string; value: string; detail: string; tone?: string }) {
  return <article className={`metric ${tone ?? ""}`}><span>{label}</span><strong>{value}</strong><small>{detail}</small></article>;
}

function RecurringList({ items }: { items: { merchant: string; monthly: number; months: number; account: string }[] }) {
  if (!items.length) return <p className="empty">No repeating charges detected yet.</p>;
  return (
    <div className="stack">
      {items.slice(0, 8).map((item) => (
        <div key={item.merchant} className="alertRow">
          <div><b>{item.merchant}</b><small>{item.months} months · {item.account}</small></div>
          <strong>{money.format(item.monthly)}/mo</strong>
        </div>
      ))}
    </div>
  );
}

function VirtualTable({ rows, reviewedIds }: { rows: ReturnType<typeof prepareLedger>; reviewedIds: string[] }) {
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
              <b>{row.merchant}</b>
              <small>{row.accountName}{row.accountMask ? ` ••${row.accountMask}` : ""} · {prettyCategory(row.category)}{row.estimated ? " · estimated" : ""}{/needs_review/i.test(row.reconciliationStatus) ? (reviewedIds.includes(row.id) ? " · reviewed" : " · needs review") : ""}</small>
            </div>
            <strong>{row.amount < 0 ? "+" : "−"}{money.format(Math.abs(row.amount))}</strong>
          </div>
        ))}
      </div>
    </div>
  );
}
