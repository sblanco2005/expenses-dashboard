"use client";

import { useRef, useState, type ReactNode } from "react";

const money = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
const compact = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });

export function monthLabel(month: string): string {
  const date = new Date(`${month}-01T12:00:00Z`);
  return new Intl.DateTimeFormat("en-US", { month: "long", year: "numeric", timeZone: "UTC" }).format(date);
}

export function TrendChart({
  points,
  actualPoints,
  scenarioOn,
}: {
  points: { month: string; expenses: number; income: number }[];
  actualPoints?: { month: string; expenses: number; income: number }[];
  scenarioOn?: boolean;
}) {
  const [active, setActive] = useState<string | null>(null);
  const max = Math.max(1, ...points.map((point) => Math.max(point.expenses, point.income)), ...(actualPoints ?? []).map((point) => point.expenses));
  return (
    <div className="chartBlock">
      <div className="chartLegend" aria-hidden="true">
        <span><i className="spend" /> Spend</span>
        <span><i className="income" /> Income</span>
      </div>
      <div className="trendWithScale">
        <div className="trendScale" aria-hidden="true">
          <span>{compact.format(max)}</span>
          <span>{compact.format(max / 2)}</span>
          <span>$0</span>
        </div>
        <div className="trend">
          {points.map((point) => {
            const actual = actualPoints?.find((item) => item.month === point.month);
            const net = point.income - point.expenses;
            const open = active === point.month;
            const edge = point.month === points[0]?.month ? " tipStart" : point.month === points[points.length - 1]?.month ? " tipEnd" : "";
            return (
              <button
                key={point.month}
                type="button"
                className={`trendCol chartHit${edge}`}
                aria-label={`${monthLabel(point.month)} spend ${money.format(point.expenses)} income ${money.format(point.income)}`}
                onMouseEnter={() => setActive(point.month)}
                onMouseLeave={() => setActive((current) => (current === point.month ? null : current))}
                onFocus={() => setActive(point.month)}
                onBlur={() => setActive((current) => (current === point.month ? null : current))}
                onClick={() => setActive(point.month)}
              >
                <div className="trendBars">
                  <i className="spend" style={{ height: `${point.expenses / max * 100}%` }} />
                  <i className="income" style={{ height: `${point.income / max * 100}%` }} />
                </div>
                <span>{point.month.slice(5)}</span>
                <small>{compact.format(point.expenses)}</small>
                {open && (
                  <ChartTip>
                    <b>{monthLabel(point.month)}</b>
                    <span>Spend {money.format(point.expenses)}</span>
                    <span>Income {money.format(point.income)}</span>
                    <span>Net {net >= 0 ? "+" : "−"}{money.format(Math.abs(net))}</span>
                    {scenarioOn && actual && <span>Adjusted spend {money.format(point.expenses)} · actual {money.format(actual.expenses)}</span>}
                  </ChartTip>
                )}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}

export function Heatmap({
  days,
  max,
  onSelect,
}: {
  days: { date: string; expenses: number; count: number; merchants: { name: string; amount: number }[] }[];
  max: number;
  onSelect: (date: string) => void;
}) {
  const heatRef = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState<string | null>(null);
  const [tip, setTip] = useState<{ left: number; top: number } | null>(null);
  const selected = days.find((day) => day.date === active) ?? null;

  function placeTip(button: HTMLButtonElement) {
    const heat = heatRef.current;
    if (!heat) return;
    const box = button.getBoundingClientRect();
    const parent = heat.getBoundingClientRect();
    const left = Math.min(Math.max(0, box.left - parent.left), Math.max(0, parent.width - 180));
    setTip({ left, top: box.bottom - parent.top + 6 });
  }

  function show(day: string, button: HTMLButtonElement) {
    setActive(day);
    placeTip(button);
  }

  return (
    <div className="heat" ref={heatRef}>
      {days.map((day) => (
        <button
          key={day.date}
          type="button"
          className="heatDay"
          aria-label={`${day.date} spend ${money.format(day.expenses)}`}
          style={{ opacity: 0.18 + (day.expenses / Math.max(max, 1)) * 0.82 }}
          onMouseEnter={(event) => show(day.date, event.currentTarget)}
          onMouseLeave={() => {
            setActive((current) => (current === day.date ? null : current));
            setTip(null);
          }}
          onFocus={(event) => show(day.date, event.currentTarget)}
          onBlur={() => {
            setActive((current) => (current === day.date ? null : current));
            setTip(null);
          }}
          onClick={(event) => {
            const touch = window.matchMedia("(hover: none)").matches;
            if (touch && active !== day.date) {
              show(day.date, event.currentTarget);
              return;
            }
            onSelect(day.date);
          }}
        />
      ))}
      {selected && tip && (
        <div className="chartTip heatTip" role="tooltip" style={{ left: tip.left, top: tip.top }}>
          <b>{selected.date}</b>
          <span>Spend {money.format(selected.expenses)}</span>
          <span>{selected.count} transaction{selected.count === 1 ? "" : "s"}</span>
          {selected.merchants.map((merchant) => <span key={merchant.name}>{merchant.name} {money.format(merchant.amount)}</span>)}
        </div>
      )}
    </div>
  );
}

function ChartTip({ children }: { children: ReactNode }) {
  return <div className="chartTip" role="tooltip">{children}</div>;
}
