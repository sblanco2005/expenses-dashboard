import type { CashTransaction } from "../data/types";

export type FlowKind = "spend" | "refund" | "income" | "transfer" | "ignore";

export type ClassifiedCash = CashTransaction & {
  kind: FlowKind;
  spendAmount: number;
  incomeAmount: number;
  estimated: boolean;
  category: string;
  rawMerchant?: string;
};

const CATEGORY_ALIASES: Record<string, string> = {
  GROCERY: "GROCERIES",
  DINING: "DINING_DRINKS",
  DINING_AND_DRINKS: "DINING_DRINKS",
  FOOD_AND_DRINK: "DINING_DRINKS",
  RESTAURANTS: "DINING_DRINKS",
  HEALTH: "HEALTH_WELLNESS",
  HEALTHCARE: "HEALTH_WELLNESS",
  MEDICAL: "HEALTH_WELLNESS",
  UTILITIES: "BILLS_UTILITIES",
  BILLS_AND_UTILITIES: "BILLS_UTILITIES",
  GAS: "TRANSPORTATION",
  AUTO_AND_TRANSPORTATION: "TRANSPORTATION",
  FINANCE: "FINANCIAL",
  PERSONAL_CARE: "HEALTH_WELLNESS",
};

export function canonicalCategory(value: string | null | undefined): string {
  const key = (value ?? "OTHER").trim().toUpperCase() || "OTHER";
  return CATEGORY_ALIASES[key] ?? key;
}

export function prettyCategory(value: string | null | undefined): string {
  return canonicalCategory(value).toLowerCase().split("_").map((part) => part.charAt(0).toUpperCase() + part.slice(1)).join(" ");
}

export function merchantKey(value: string | null | undefined): string {
  return String(value ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");
}

function haystack(row: CashTransaction): string {
  return `${row.merchant} ${row.description} ${row.categoryPrimary} ${row.categoryDetailed} ${row.appleType ?? ""} ${row.reconciliationStatus}`.toLowerCase();
}

export function isTargetCardPayment(row: CashTransaction): boolean {
  if (row.source !== "wells-fargo" || row.amount <= 0) return false;
  return /(^|\W)(target|tgt)(\W|$)|redcard/.test(haystack(row));
}

export function isTransfer(row: CashTransaction): boolean {
  if (isTargetCardPayment(row)) return false;
  const text = haystack(row);
  const primary = canonicalCategory(row.categoryPrimary);
  const detailed = row.categoryDetailed.toUpperCase();
  if (primary === "TRANSFERS" || primary === "LOAN_PAYMENTS") return true;
  if (detailed.includes("CREDIT_CARD_PAYMENT") || detailed.includes("ACCOUNT_TRANSFER") || detailed.includes("TRANSFER_IN") || detailed.includes("TRANSFER_OUT")) return true;
  if ((row.appleType ?? "").toUpperCase().includes("PAYMENT")) return true;
  if (/payment_excluded_from_expenses|transfer_excluded_from_income/.test(row.reconciliationStatus.toLowerCase())) return true;
  return /payment thank you|automatic payment|credit card payment|card payment|cardpymt|apple\s*card payment|applecard gsbank|chase credit crd|gemini card|online transfer|transfer from|transfer to|xfer/.test(text);
}

export function isIncome(row: CashTransaction): boolean {
  if (row.source !== "wells-fargo" || row.amount >= 0) return false;
  if (isTransfer(row)) return false;
  return canonicalCategory(row.categoryPrimary) === "INCOME" || row.categoryPrimary.toUpperCase() === "INCOME";
}

export function classifyCash(row: CashTransaction): ClassifiedCash {
  const category = canonicalCategory(row.categoryPrimary);
  if (isTargetCardPayment(row)) {
    return { ...row, kind: "spend", spendAmount: row.amount, incomeAmount: 0, estimated: true, category: "SHOPPING" };
  }
  if (isTransfer(row)) {
    return { ...row, kind: "transfer", spendAmount: 0, incomeAmount: 0, estimated: false, category: "TRANSFERS" };
  }
  if (isIncome(row)) {
    return { ...row, kind: "income", spendAmount: 0, incomeAmount: Math.abs(row.amount), estimated: false, category: row.categoryDetailed || "INCOME" };
  }
  if (row.amount > 0) {
    return { ...row, kind: "spend", spendAmount: row.amount, incomeAmount: 0, estimated: false, category };
  }
  if (row.amount < 0) {
    // Card credits, merchant refunds, and dispute credits reduce spending.
    return { ...row, kind: "refund", spendAmount: row.amount, incomeAmount: 0, estimated: false, category };
  }
  return { ...row, kind: "ignore", spendAmount: 0, incomeAmount: 0, estimated: false, category };
}

export function classifyAll(rows: CashTransaction[]): ClassifiedCash[] {
  return rows.map(classifyCash);
}

export function needsReview(status: string | null | undefined): boolean {
  return /needs_review/i.test(String(status ?? ""));
}
