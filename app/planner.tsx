"use client";

import { useMemo, useState } from "react";
import { prettyCategory, type ClassifiedCash } from "../lib/finance/classify";
import type { DateRange } from "../lib/finance/dates";
import { blankScenario, buildPlanner, pickerOptions, type Scenario, type ScenarioRule } from "../lib/finance/planner";
import type { ScenarioBook } from "../lib/data/scenarios";

const money = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });

export function PlannerPanel({
  spendRows,
  incomeRows,
  range,
  today,
  book,
  onChange,
}: {
  spendRows: ClassifiedCash[];
  incomeRows: ClassifiedCash[];
  range: DateRange;
  today: string;
  book: ScenarioBook;
  onChange: (book: ScenarioBook) => void;
}) {
  const [query, setQuery] = useState("");
  const scenario = book.scenarios.find((item) => item.id === book.activeId) ?? book.scenarios[0];
  const plan = useMemo(
    () => (scenario ? buildPlanner(spendRows, incomeRows, range, today, scenario) : null),
    [spendRows, incomeRows, range, today, scenario],
  );
  const options = useMemo(() => pickerOptions(spendRows), [spendRows]);
  if (!scenario || !plan) return null;

  const needle = query.trim().toLowerCase();
  const merchants = options.merchants.filter((item) => !needle || item.label.toLowerCase().includes(needle)).slice(0, 12);
  const categories = options.categories.filter((item) => !needle || item.label.toLowerCase().includes(needle)).slice(0, 8);
  const trendMax = Math.max(1, ...plan.months.map((point) => Math.max(point.expenses, point.income)));

  function save(next: Scenario) {
    onChange({
      activeId: next.id,
      scenarios: book.scenarios.map((item) => (item.id === next.id ? next : item)),
    });
  }

  function setRule(rule: ScenarioRule) {
    const rest = scenario.rules.filter((item) => !(item.kind === rule.kind && item.key === rule.key));
    save({ ...scenario, rules: [...rest, rule] });
  }

  function clearRule(kind: ScenarioRule["kind"], key: string) {
    save({ ...scenario, rules: scenario.rules.filter((item) => !(item.kind === kind && item.key === key)) });
  }

  return (
    <section className="panel planner">
      <header>
        <div>
          <p className="eyebrow">PLANNER</p>
          <h2>Scenarios</h2>
        </div>
        <small>Averages use complete months only. Transfers stay out, and refunds stay netted.</small>
      </header>

      <div className="reviewTools">
        {book.scenarios.map((item) => (
          <button key={item.id} className={item.id === scenario.id ? "primary" : "ghost"} onClick={() => onChange({ ...book, activeId: item.id })}>{item.name}</button>
        ))}
        <button className="ghost" onClick={() => {
          const next = blankScenario(`Plan ${book.scenarios.length + 1}`);
          onChange({ activeId: next.id, scenarios: [...book.scenarios, next] });
        }}>New scenario</button>
      </div>

      <div className="hero plannerHero">
        <article className="metric"><span>AVG MONTHLY SPEND</span><strong>{money.format(plan.actual.spend)}</strong><small>{plan.actual.months} complete month{plan.actual.months === 1 ? "" : "s"}</small></article>
        <article className="metric"><span>AVG MONTHLY INCOME</span><strong>{money.format(plan.actual.income)}</strong><small>Wells Fargo net deposits</small></article>
        <article className="metric"><span>ADJUSTED AVG SPEND</span><strong>{money.format(plan.adjusted.spend)}</strong><small>After exclusions and overrides</small></article>
        <article className={`metric ${plan.actual.gap >= 0 ? "good" : "bad"}`}><span>MONTHLY GAP</span><strong>{money.format(plan.actual.gap)}</strong><small>{plan.actual.gap >= 0 ? "Surplus" : "Shortfall"} before adjustments</small></article>
      </div>
      {plan.partialMonths.length > 0 && <p className="reviewNote">Partial month{plan.partialMonths.length === 1 ? "" : "s"} left out of the averages: {plan.partialMonths.join(", ")}.</p>}

      <div className="trend plannerTrend">
        {plan.months.map((point) => (
          <div key={point.month} className="trendCol">
            <div className="trendBars">
              <i className="spend" style={{ height: `${point.expenses / trendMax * 100}%` }} />
              <i className="income" style={{ height: `${point.income / trendMax * 100}%` }} />
            </div>
            <span>{point.month.slice(2)}</span>
          </div>
        ))}
      </div>

      <div className="grid two">
        <article>
          <h3>Exclude or override</h3>
          <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search merchants or categories" />
          <div className="stack">
            {categories.map((item) => (
              <PickerRow key={`c-${item.key}`} label={prettyCategory(item.key)} amount={item.amount} rule={scenario.rules.find((rule) => rule.kind === "category" && rule.key === item.key)} onExclude={() => setRule({ kind: "category", key: item.key, label: item.label, mode: "exclude", amount: 0 })} onOverride={(amount) => setRule({ kind: "category", key: item.key, label: item.label, mode: "override", amount })} onClear={() => clearRule("category", item.key)} />
            ))}
            {merchants.map((item) => (
              <PickerRow key={`m-${item.key}`} label={item.label} amount={item.amount} rule={scenario.rules.find((rule) => rule.kind === "merchant" && rule.key === item.key)} onExclude={() => setRule({ kind: "merchant", key: item.key, label: item.label, mode: "exclude", amount: 0 })} onOverride={(amount) => setRule({ kind: "merchant", key: item.key, label: item.label, mode: "override", amount })} onClear={() => clearRule("merchant", item.key)} />
            ))}
          </div>
        </article>
        <article className="stack">
          <label>Target savings rate {(scenario.savingsRate * 100).toFixed(0)}%
            <input type="range" min={0} max={50} step={1} value={Math.round(scenario.savingsRate * 100)} onChange={(event) => save({ ...scenario, savingsRate: Number(event.target.value) / 100 })} />
          </label>
          <article className="metric"><span>REQUIRED MONTHLY TAKE-HOME</span><strong>{money.format(plan.takeHome)}</strong><small>{scenario.savingsRate === 0 ? "Break-even on adjusted spending" : `To save ${(scenario.savingsRate * 100).toFixed(0)}%`}</small></article>
          <label>Effective tax rate<input type="number" min={0} max={80} step={0.5} value={Number((scenario.taxRate * 100).toFixed(1))} onChange={(event) => save({ ...scenario, taxRate: Number(event.target.value) / 100 })} /></label>
          <label>Pre-tax 401k %<input type="number" min={0} max={50} step={0.5} value={Number((scenario.pretax401k * 100).toFixed(1))} onChange={(event) => save({ ...scenario, pretax401k: Number(event.target.value) / 100 })} /></label>
          <label>Roth 401k %<input type="number" min={0} max={50} step={0.5} value={Number((scenario.roth401k * 100).toFixed(1))} onChange={(event) => save({ ...scenario, roth401k: Number(event.target.value) / 100 })} /></label>
          <article className="metric"><span>REQUIRED ANNUAL GROSS</span><strong>{plan.gross === null ? "—" : money.format(plan.gross)}</strong><small>Assumption, not a tax filing</small></article>
          <article className="metric"><span>IMPLIED CURRENT GROSS</span><strong>{plan.impliedGross === null ? "—" : money.format(plan.impliedGross)}</strong><small>From average net deposits, same assumptions</small></article>
          <p className="reviewNote">Gross = (required monthly take-home × 12) / (1 − effective tax rate − pre-tax 401k % − Roth 401k %). Defaults are assumptions: tax 35% covering federal, NJ, and FICA; pre-tax 401k 7%; Roth 3%. Sheet income is already net of those withholdings.</p>
        </article>
      </div>
    </section>
  );
}

function PickerRow({
  label,
  amount,
  rule,
  onExclude,
  onOverride,
  onClear,
}: {
  label: string;
  amount: number;
  rule?: ScenarioRule;
  onExclude: () => void;
  onOverride: (amount: number) => void;
  onClear: () => void;
}) {
  const [draft, setDraft] = useState(rule?.mode === "override" ? String(rule.amount) : "");
  return (
    <div className="alertRow">
      <div><b>{label}</b><small>{money.format(amount)} in this range{rule ? ` · ${rule.mode}` : ""}</small></div>
      <div className="reviewActions">
        <button className="ghost" onClick={rule?.mode === "exclude" ? onClear : onExclude}>{rule?.mode === "exclude" ? "Include" : "Exclude"}</button>
        <input value={draft} onChange={(event) => setDraft(event.target.value)} placeholder="Override" inputMode="decimal" />
        <button className="ghost" onClick={() => { const amountValue = Number(draft); if (Number.isFinite(amountValue)) onOverride(amountValue); }}>Set</button>
      </div>
    </div>
  );
}
