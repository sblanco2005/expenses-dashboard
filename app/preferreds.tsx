"use client";

import { useEffect, useMemo, useState } from "react";
import {
  capitalNeeded,
  coverage,
  monthlyIncomeFromProceeds,
  netProceeds,
  saleSequence,
  saleSplit,
} from "../lib/finance/preferreds";
import { chosenYield, readPreferreds, writePreferreds, type PreferredsAssumptions } from "../lib/data/preferreds";

const money = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
const shares = new Intl.NumberFormat("en-US", { maximumFractionDigits: 4 });

type Quote = { symbol: string; price: number; quotedAt: string };

export function PreferredsPanel({ takeHome }: { takeHome: number }) {
  const [assumptions, setAssumptions] = useState<PreferredsAssumptions | null>(null);
  const [open, setOpen] = useState(false);
  const [quotes, setQuotes] = useState<Quote[]>([]);
  const [quoteError, setQuoteError] = useState<string | null>(null);

  useEffect(() => {
    setAssumptions(readPreferreds());
    void fetch("/api/quotes?symbols=ASST,MSTR")
      .then(async (response) => {
        const payload = await response.json() as { quotes?: Quote[]; error?: string };
        if (!response.ok || !payload.quotes) throw new Error(payload.error ?? "Quotes could not be loaded.");
        setQuotes(payload.quotes);
        setQuoteError(null);
      })
      .catch((error: unknown) => setQuoteError(error instanceof Error ? error.message : "Quotes could not be loaded."));
  }, []);

  const model = useMemo(() => {
    if (!assumptions) return null;
    const quote = (symbol: string) => quotes.find((item) => item.symbol === symbol);
    const asstPrice = assumptions.asstPrice ?? quote("ASST")?.price ?? 0;
    const mstrPrice = assumptions.mstrPrice ?? quote("MSTR")?.price ?? 0;
    const asst = { shares: assumptions.asstShares, price: asstPrice, basis: assumptions.asstBasis };
    const mstr = { shares: assumptions.mstrShares, price: mstrPrice, basis: assumptions.mstrBasis };
    const yieldRate = chosenYield(assumptions);
    const needed12 = capitalNeeded(takeHome, 0.12, assumptions.distributionTax);
    const needed15 = capitalNeeded(takeHome, 0.15, assumptions.distributionTax);
    const needed = capitalNeeded(takeHome, yieldRate, assumptions.distributionTax);
    const proceeds = netProceeds(asst, assumptions.gainsTaxRate) + netProceeds(mstr, assumptions.gainsTaxRate);
    return {
      asst,
      mstr,
      yieldRate,
      needed12,
      needed15,
      needed,
      proceeds,
      coverage: coverage(proceeds, needed),
      asstFirst: needed == null ? null : saleSequence(needed, asst, mstr, assumptions.gainsTaxRate),
      mstrFirst: needed == null ? null : saleSequence(needed, mstr, asst, assumptions.gainsTaxRate),
      split: needed == null ? null : saleSplit(needed, asst, mstr, assumptions.split, assumptions.gainsTaxRate),
      monthly: monthlyIncomeFromProceeds(proceeds, yieldRate, assumptions.distributionTax),
      asstQuote: quote("ASST"),
      mstrQuote: quote("MSTR"),
    };
  }, [assumptions, quotes, takeHome]);

  if (!assumptions || !model) return null;

  function save(patch: Partial<PreferredsAssumptions>) {
    setAssumptions(writePreferreds({ ...assumptions!, ...patch }));
  }

  return (
    <section className="panel preferreds" aria-label="Income from preferreds">
      <header>
        <h2>Income from preferreds</h2>
        <small>Estimate, not advice</small>
      </header>
      <p className="reviewNote">How much {assumptions.instrument} at the chosen yield would fund the required monthly take-home, if that capital comes from selling ASST and MSTR.</p>
      <div className="chips">
        <button className={assumptions.yieldChoice === "12" ? "active" : ""} onClick={() => save({ yieldChoice: "12" })}>12%</button>
        <button className={assumptions.yieldChoice === "15" ? "active" : ""} onClick={() => save({ yieldChoice: "15" })}>15%</button>
        <button className={assumptions.yieldChoice === "custom" ? "active" : ""} onClick={() => save({ yieldChoice: "custom" })}>Custom</button>
      </div>
      <div className="averagesGrid">
        <div><span>Capital needed at 12%</span><strong>{model.needed12 == null ? "—" : money.format(model.needed12)}</strong></div>
        <div><span>Capital needed at 15%</span><strong>{model.needed15 == null ? "—" : money.format(model.needed15)}</strong></div>
        <div><span>Net proceeds if all shares are sold</span><strong>{money.format(model.proceeds)}</strong></div>
        <div><span>Coverage at {(model.yieldRate * 100).toFixed(1)}%</span><strong>{model.coverage.ratio == null ? "—" : `${(model.coverage.ratio * 100).toFixed(1)}%`}</strong></div>
        <div><span>{model.coverage.gap == null ? "Surplus or shortfall" : model.coverage.gap >= 0 ? "Surplus" : "Shortfall"}</span><strong>{model.coverage.gap == null ? "—" : money.format(Math.abs(model.coverage.gap))}</strong></div>
        <div><span>Monthly income from full net proceeds</span><strong>{money.format(model.monthly)}</strong></div>
      </div>
      {model.asstFirst && model.mstrFirst && model.split && model.needed != null && (
        <div className="stack preferredsSales">
          <p>ASST first: sell {shares.format(model.asstFirst.first.sell)} ASST and {shares.format(model.asstFirst.second.sell)} MSTR. Keep {shares.format(model.asstFirst.first.keep)} ASST and {shares.format(model.asstFirst.second.keep)} MSTR.{model.asstFirst.shortfall > 0 ? ` Short ${money.format(model.asstFirst.shortfall)}.` : ""}</p>
          <p>MSTR first: sell {shares.format(model.mstrFirst.first.sell)} MSTR and {shares.format(model.mstrFirst.second.sell)} ASST. Keep {shares.format(model.mstrFirst.first.keep)} MSTR and {shares.format(model.mstrFirst.second.keep)} ASST.{model.mstrFirst.shortfall > 0 ? ` Short ${money.format(model.mstrFirst.shortfall)}.` : ""}</p>
          <label>Split: {(assumptions.split * 100).toFixed(0)}% of the capital from ASST
            <input aria-label="ASST funding split" type="range" min={0} max={100} step={1} value={Math.round(assumptions.split * 100)} onChange={(event) => save({ split: Number(event.target.value) / 100 })} />
          </label>
          <p>Split sale: sell {shares.format(model.split.asst.sell)} ASST and {shares.format(model.split.mstr.sell)} MSTR. Keep {shares.format(model.split.asst.keep)} ASST and {shares.format(model.split.mstr.keep)} MSTR.{model.split.shortfall > 0 ? ` Short ${money.format(model.split.shortfall)}.` : ""}</p>
        </div>
      )}
      <button className="ghost" onClick={() => setOpen((value) => !value)}>{open ? "Hide preferreds assumptions" : "Preferreds assumptions"}</button>
      {open && (
        <div className="stack">
          <label>Instrument label<input aria-label="Instrument label" value={assumptions.instrument} onChange={(event) => save({ instrument: event.target.value })} /></label>
          <div className="chips">
            <button className={assumptions.instrument === "STRC" ? "active" : ""} onClick={() => save({ instrument: "STRC" })}>STRC</button>
            <button className={assumptions.instrument === "SATA" ? "active" : ""} onClick={() => save({ instrument: "SATA" })}>SATA</button>
          </div>
          {assumptions.yieldChoice === "custom" && (
            <label>Custom yield %<input aria-label="Custom yield %" type="number" min={0.1} max={40} step={0.1} value={Number((assumptions.customYield * 100).toFixed(2))} onChange={(event) => save({ customYield: Number(event.target.value) / 100 })} /></label>
          )}
          <label>Tax on distributions %<input aria-label="Tax on distributions %" type="number" min={0} max={80} step={0.5} value={Number((assumptions.distributionTax * 100).toFixed(1))} onChange={(event) => save({ distributionTax: Number(event.target.value) / 100 })} /></label>
          <p className="reviewNote">STRC/SATA distributions are currently treated mostly as return of capital (tax-deferred); adjust if not.</p>
          <label>ASST shares<input aria-label="ASST shares" type="number" min={0} step={1} value={assumptions.asstShares} onChange={(event) => save({ asstShares: Number(event.target.value) })} /></label>
          <label>ASST price<input aria-label="ASST price" type="number" min={0} step={0.01} value={assumptions.asstPrice ?? model.asst.price ?? ""} onChange={(event) => save({ asstPrice: event.target.value === "" ? null : Number(event.target.value) })} /></label>
          <label>ASST cost basis per share<input aria-label="ASST cost basis per share" type="number" min={0} step={0.01} value={assumptions.asstBasis ?? ""} onChange={(event) => save({ asstBasis: event.target.value === "" ? null : Number(event.target.value) })} /></label>
          <label>MSTR shares<input aria-label="MSTR shares" type="number" min={0} step={1} value={assumptions.mstrShares} onChange={(event) => save({ mstrShares: Number(event.target.value) })} /></label>
          <label>MSTR price<input aria-label="MSTR price" type="number" min={0} step={0.01} value={assumptions.mstrPrice ?? model.mstr.price ?? ""} onChange={(event) => save({ mstrPrice: event.target.value === "" ? null : Number(event.target.value) })} /></label>
          <label>MSTR cost basis per share<input aria-label="MSTR cost basis per share" type="number" min={0} step={0.01} value={assumptions.mstrBasis ?? ""} onChange={(event) => save({ mstrBasis: event.target.value === "" ? null : Number(event.target.value) })} /></label>
          <label>Capital-gains tax rate %<input aria-label="Capital-gains tax rate %" type="number" min={0} max={80} step={0.5} value={Number((assumptions.gainsTaxRate * 100).toFixed(1))} onChange={(event) => save({ gainsTaxRate: Number(event.target.value) / 100 })} /></label>
          <p className="reviewNote">Capital-gains tax defaults to 35% as an assumption covering federal long-term gains, NIIT, and NJ.</p>
          <p className="reviewNote">{quoteError ? `${quoteError} Enter prices manually.` : `ASST quote ${model.asstQuote ? `${money.format(model.asstQuote.price)} at ${new Date(model.asstQuote.quotedAt).toLocaleString()}` : "loading"} · MSTR quote ${model.mstrQuote ? `${money.format(model.mstrQuote.price)} at ${new Date(model.mstrQuote.quotedAt).toLocaleString()}` : "loading"}. Edit a price to override the quote.`}</p>
        </div>
      )}
      <p className="reviewNote">Capital needed = required monthly take-home × 12 / (yield × (1 − distribution tax)). Net proceeds = shares × price − capital-gains tax, and the tax is zero when the sale is not a gain. Shares to sell use net proceeds per share after that tax. Monthly income = net proceeds × yield × (1 − distribution tax) / 12. Estimate, not advice.</p>
    </section>
  );
}
