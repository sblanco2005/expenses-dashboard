import { readStorage, writeStorage } from "./storage";

export const PREFERREDS_STORAGE_KEY = "santi.preferredsIncome";

export type PreferredsAssumptions = {
  yieldChoice: "12" | "15" | "custom";
  customYield: number;
  instrument: string;
  distributionTax: number;
  asstShares: number;
  mstrShares: number;
  asstPrice: number | null;
  mstrPrice: number | null;
  asstBasis: number | null;
  mstrBasis: number | null;
  gainsTaxRate: number;
  split: number;
};

export const DEFAULT_PREFERREDS: PreferredsAssumptions = {
  yieldChoice: "12",
  customYield: 0.12,
  instrument: "SATA",
  distributionTax: 0,
  asstShares: 0,
  mstrShares: 0,
  asstPrice: null,
  mstrPrice: null,
  asstBasis: null,
  mstrBasis: null,
  gainsTaxRate: 0.35,
  split: 0.5,
};

function finiteOr(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

function optionalNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

export function normalizePreferreds(raw: unknown): PreferredsAssumptions {
  const value = raw && typeof raw === "object" ? raw as Partial<PreferredsAssumptions> : {};
  const yieldChoice = value.yieldChoice === "15" || value.yieldChoice === "custom" ? value.yieldChoice : "12";
  return {
    yieldChoice,
    customYield: finiteOr(value.customYield, DEFAULT_PREFERREDS.customYield),
    instrument: typeof value.instrument === "string" && value.instrument.trim() ? value.instrument.trim() : "SATA",
    distributionTax: Math.min(0.95, Math.max(0, finiteOr(value.distributionTax, 0))),
    asstShares: Math.max(0, finiteOr(value.asstShares, 0)),
    mstrShares: Math.max(0, finiteOr(value.mstrShares, 0)),
    asstPrice: optionalNumber(value.asstPrice),
    mstrPrice: optionalNumber(value.mstrPrice),
    asstBasis: optionalNumber(value.asstBasis),
    mstrBasis: optionalNumber(value.mstrBasis),
    gainsTaxRate: Math.min(0.95, Math.max(0, finiteOr(value.gainsTaxRate, 0.35))),
    split: Math.min(1, Math.max(0, finiteOr(value.split, 0.5))),
  };
}

export function chosenYield(assumptions: PreferredsAssumptions): number {
  if (assumptions.yieldChoice === "15") return 0.15;
  if (assumptions.yieldChoice === "custom") return assumptions.customYield;
  return 0.12;
}

export function readPreferreds(): PreferredsAssumptions {
  if (typeof window === "undefined") return DEFAULT_PREFERREDS;
  try {
    const raw = readStorage("local", PREFERREDS_STORAGE_KEY);
    return raw ? normalizePreferreds(JSON.parse(raw)) : DEFAULT_PREFERREDS;
  } catch {
    return DEFAULT_PREFERREDS;
  }
}

export function writePreferreds(assumptions: PreferredsAssumptions): PreferredsAssumptions {
  const next = normalizePreferreds(assumptions);
  if (typeof window !== "undefined") writeStorage("local", PREFERREDS_STORAGE_KEY, JSON.stringify(next));
  return next;
}
