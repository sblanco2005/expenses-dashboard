import assert from "node:assert/strict";
import test from "node:test";
import { classifyCash, isIncome, isTransfer } from "../lib/finance/classify.ts";
import { summarize } from "../lib/finance/ledger.ts";
import { loadSampleLedger } from "../lib/data/sample.ts";
import { prepareLedger } from "../lib/finance/ledger.ts";

function tx(overrides) {
  return {
    id: "t1",
    source: "wells-fargo",
    accountName: "Wells Fargo",
    accountMask: "2208",
    date: "2026-06-18",
    postingDate: "2026-06-18",
    merchant: "Merchant",
    description: "Merchant",
    amount: 10,
    currency: "USD",
    paymentChannel: null,
    categoryPrimary: "OTHER",
    categoryDetailed: "",
    importedAt: null,
    reconciliationStatus: "imported",
    purchasedBy: null,
    appleType: null,
    ...overrides,
  };
}

test("card payments and internal transfers are excluded from spending and income", () => {
  const payment = tx({
    source: "chase",
    accountName: "Chase",
    merchant: "Payment Thank You",
    description: "Payment Thank You-Mobile",
    amount: -640,
    categoryPrimary: "TRANSFERS",
    categoryDetailed: "TRANSFERS_CREDIT_CARD_PAYMENT",
  });
  const wfPayment = tx({
    merchant: "Chase Credit Card Payment",
    description: "CHASE CREDIT CRD EPAY",
    amount: 640,
    categoryPrimary: "TRANSFERS",
    categoryDetailed: "TRANSFERS_CREDIT_CARD_PAYMENT",
  });
  const applePay = tx({
    source: "apple-card",
    accountName: "Apple Card",
    merchant: "Apple Card Payment",
    amount: -190,
    categoryPrimary: "TRANSFERS",
    appleType: "Payment",
  });
  const geminiPay = tx({
    source: "gemini",
    accountName: "Gemini",
    merchant: "Card payment",
    amount: -210,
    categoryPrimary: "TRANSFERS",
    categoryDetailed: "TRANSFERS_CREDIT_CARD_PAYMENT",
  });
  for (const row of [payment, wfPayment, applePay, geminiPay]) {
    assert.equal(isTransfer(row), true, row.merchant);
    const classified = classifyCash(row);
    assert.equal(classified.kind, "transfer");
    assert.equal(classified.spendAmount, 0);
    assert.equal(classified.incomeAmount, 0);
  }
});

test("Wells Fargo income stays income and is not treated as a refund", () => {
  const payroll = tx({
    merchant: "Northwind Payroll",
    amount: -5200,
    categoryPrimary: "INCOME",
    categoryDetailed: "INCOME_SALARY",
  });
  assert.equal(isIncome(payroll), true);
  const classified = classifyCash(payroll);
  assert.equal(classified.kind, "income");
  assert.equal(classified.incomeAmount, 5200);
  assert.equal(classified.spendAmount, 0);
});

test("refunds and credits net against spending", () => {
  const purchase = classifyCash(tx({ source: "gemini", accountName: "Gemini", merchant: "Cedar Market", amount: 54.2, categoryPrimary: "SHOPPING" }));
  const refund = classifyCash(tx({ source: "gemini", accountName: "Gemini", merchant: "Cedar Market", amount: -24.5, categoryPrimary: "SHOPPING" }));
  const totals = summarize([purchase, refund], []);
  assert.equal(Number(totals.spent.toFixed(2)), 29.7);
  assert.equal(totals.refunds, 24.5);
});

test("Target card payments are estimated spending because those purchases are not imported", () => {
  const target = classifyCash(tx({
    merchant: "Target Card",
    description: "Target Card Payment",
    amount: 74.25,
    categoryPrimary: "TRANSFERS",
    categoryDetailed: "TRANSFERS_CREDIT_CARD_PAYMENT",
  }));
  assert.equal(target.kind, "spend");
  assert.equal(target.estimated, true);
  assert.equal(target.spendAmount, 74.25);
});

test("sample household totals exclude transfers from spend and income", async () => {
  const ledger = await loadSampleLedger();
  const classified = prepareLedger(ledger);
  const totals = summarize(classified, classified.filter((row) => row.kind === "income"));
  assert.ok(classified.some((row) => row.kind === "transfer"));
  assert.ok(totals.transfers > 0);
  assert.ok(totals.spent > 0);
  assert.ok(totals.income > 0);
  assert.equal(classified.filter((row) => row.kind === "transfer").every((row) => row.spendAmount === 0 && row.incomeAmount === 0), true);
});
