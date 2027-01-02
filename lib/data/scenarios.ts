import { DEFAULT_ASSUMPTIONS, type PlannerAssumptions, type Scenario, type ScenarioRule } from "../finance/planner";
import { merchantKey } from "../finance/classify";
import { normalizeMerchant } from "./merchants";
import { endOfMonth, formatRangeLabel, type DateRange } from "../finance/dates";
import { readStorage, writeStorage } from "./storage";

/** Client-side scenario store. Swap this module later for a sheet or database. */
export const SCENARIO_STORAGE_KEY = "santi.plannerScenarios";
export const LEGACY_2026_PERIOD_KEY = "last-year|2026-01-01|2026-12-31";

export type WorkingScenario = {
  rules: ScenarioRule[];
  savingsRate: number;
  taxRate: number;
  pretax401k: number;
  roth401k: number;
  paycheckGraceDays: number;
  enabled: boolean;
};

export type PeriodScenario = {
  rules: ScenarioRule[];
  enabled: boolean;
};

export type BoardAssumptions = PlannerAssumptions & { paycheckGraceDays: number };

export type ScenarioBook = {
  version: 2;
  assumptions: BoardAssumptions;
  periods: Record<string, PeriodScenario>;
};

export type ScenarioStore = {
  read(periodKey: string): WorkingScenario;
  write(periodKey: string, scenario: WorkingScenario): void;
  clearPeriod(periodKey: string): WorkingScenario;
  clearAllPeriods(): WorkingScenario;
};

export function blankWorkingScenario(): WorkingScenario {
  return { rules: [], enabled: false, paycheckGraceDays: 5, ...DEFAULT_ASSUMPTIONS };
}

export function scenarioPeriodKey(range: Pick<DateRange, "preset" | "start" | "end">): string {
  return `${range.preset}|${range.start}|${range.end}`;
}

export function scenarioPeriodLabel(range: Pick<DateRange, "start" | "end">): string {
  const sameMonth = range.start.slice(0, 7) === range.end.slice(0, 7);
  if (sameMonth && range.start.endsWith("-01") && range.end === endOfMonth(range.start)) {
    return new Intl.DateTimeFormat("en-US", { month: "short", year: "numeric", timeZone: "UTC" }).format(new Date(`${range.start}T12:00:00Z`));
  }
  if (range.start === `${range.start.slice(0, 4)}-01-01` && range.end === `${range.start.slice(0, 4)}-12-31`) {
    return range.start.slice(0, 4);
  }
  return formatRangeLabel(range.start, range.end);
}

function finite(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

export function sanitizeRule(rule: unknown): ScenarioRule | null {
  if (!rule || typeof rule !== "object") return null;
  const item = rule as Partial<ScenarioRule>;
  if (item.kind !== "merchant" && item.kind !== "category") return null;
  if (typeof item.key !== "string" || !item.key.trim()) return null;
  const mode = item.mode === "override" ? "override" : "exclude";
  const amount = finite(item.amount, 0);
  const rawLabel = typeof item.label === "string" && item.label.trim() ? item.label : item.key;
  if (item.kind === "merchant") {
    const label = normalizeMerchant(rawLabel, rawLabel);
    return { kind: "merchant", key: merchantKey(label), label, mode, amount };
  }
  return {
    kind: item.kind,
    key: item.key,
    label: rawLabel,
    mode,
    amount,
  };
}

export function sanitizeRules(rules: unknown): ScenarioRule[] {
  if (!Array.isArray(rules)) return [];
  const seen = new Set<string>();
  const next: ScenarioRule[] = [];
  for (const rule of rules) {
    const clean = sanitizeRule(rule);
    if (!clean) continue;
    const id = `${clean.kind}:${clean.key}`;
    if (seen.has(id)) continue;
    seen.add(id);
    next.push(clean);
  }
  return next;
}

function assumptionsFrom(value: Partial<BoardAssumptions> | null | undefined): BoardAssumptions {
  const grace = finite(value?.paycheckGraceDays, 5);
  return {
    savingsRate: finite(value?.savingsRate, DEFAULT_ASSUMPTIONS.savingsRate),
    taxRate: finite(value?.taxRate, DEFAULT_ASSUMPTIONS.taxRate),
    pretax401k: finite(value?.pretax401k, DEFAULT_ASSUMPTIONS.pretax401k),
    roth401k: finite(value?.roth401k, DEFAULT_ASSUMPTIONS.roth401k),
    paycheckGraceDays: Math.min(15, Math.max(0, Math.round(grace))),
  };
}

function fromScenario(scenario: Partial<Scenario> | null | undefined, enabled?: boolean): WorkingScenario {
  const rules = sanitizeRules(scenario?.rules);
  return {
    rules,
    ...assumptionsFrom(scenario as Partial<BoardAssumptions>),
    enabled: enabled ?? rules.length > 0,
  };
}

/** Accept the current single-scenario shape or an older multi-scenario book. */
export function migrateScenario(raw: unknown): WorkingScenario {
  if (!raw || typeof raw !== "object") return blankWorkingScenario();
  const value = raw as {
    rules?: unknown;
    scenarios?: unknown;
    activeId?: unknown;
    enabled?: unknown;
    savingsRate?: unknown;
    taxRate?: unknown;
    pretax401k?: unknown;
    roth401k?: unknown;
  };
  if (Array.isArray(value.scenarios)) {
    const scenarios = value.scenarios.filter((item) => item && typeof item === "object") as Partial<Scenario>[];
    const active = scenarios.find((item) => item.id === value.activeId) ?? scenarios[0];
    const chosen = active && sanitizeRules(active.rules).length ? active : scenarios.find((item) => sanitizeRules(item.rules).length) ?? active;
    return fromScenario(chosen, sanitizeRules(chosen?.rules).length > 0);
  }
  return fromScenario({
    rules: sanitizeRules(value.rules),
    savingsRate: finite(value.savingsRate, DEFAULT_ASSUMPTIONS.savingsRate),
    taxRate: finite(value.taxRate, DEFAULT_ASSUMPTIONS.taxRate),
    pretax401k: finite(value.pretax401k, DEFAULT_ASSUMPTIONS.pretax401k),
    roth401k: finite(value.roth401k, DEFAULT_ASSUMPTIONS.roth401k),
    paycheckGraceDays: finite((value as { paycheckGraceDays?: unknown }).paycheckGraceDays, 5),
  } as Partial<Scenario> & Partial<BoardAssumptions>, typeof value.enabled === "boolean" ? value.enabled : sanitizeRules(value.rules).length > 0);
}

function blankBook(): ScenarioBook {
  return { version: 2, assumptions: { ...DEFAULT_ASSUMPTIONS, paycheckGraceDays: 5 }, periods: {} };
}

function sanitizePeriod(value: unknown): PeriodScenario | null {
  if (!value || typeof value !== "object") return null;
  const item = value as Partial<PeriodScenario>;
  const rules = sanitizeRules(item.rules);
  return { rules, enabled: typeof item.enabled === "boolean" ? item.enabled : rules.length > 0 };
}

/** Old global scenarios attach to 2026. Corrupt books fall back to an empty scenario. */
export function migrateScenarioBook(raw: unknown): ScenarioBook {
  if (!raw || typeof raw !== "object") return blankBook();
  const value = raw as Partial<ScenarioBook> & Record<string, unknown>;
  if (value.version === 2 && value.periods && typeof value.periods === "object") {
    const periods: Record<string, PeriodScenario> = {};
    for (const [key, period] of Object.entries(value.periods)) {
      if (!/^[a-z0-9-]+\|\d{4}-\d{2}-\d{2}\|\d{4}-\d{2}-\d{2}$/.test(key)) continue;
      const clean = sanitizePeriod(period);
      if (clean) periods[key] = clean;
    }
    return { version: 2, assumptions: assumptionsFrom(value.assumptions), periods };
  }
  const legacy = migrateScenario(raw);
  const book = blankBook();
  book.assumptions = assumptionsFrom(legacy);
  if (legacy.rules.length) {
    book.periods[LEGACY_2026_PERIOD_KEY] = { rules: legacy.rules, enabled: legacy.enabled };
  }
  return book;
}

function workingFromBook(book: ScenarioBook, periodKey: string): WorkingScenario {
  const period = book.periods[periodKey] ?? { rules: [], enabled: false };
  return {
    rules: period.rules,
    enabled: period.enabled && period.rules.length > 0,
    savingsRate: book.assumptions.savingsRate,
    taxRate: book.assumptions.taxRate,
    pretax401k: book.assumptions.pretax401k,
    roth401k: book.assumptions.roth401k,
    paycheckGraceDays: book.assumptions.paycheckGraceDays,
  };
}

export function asPlannerScenario(scenario: WorkingScenario): Scenario {
  return {
    id: "working",
    name: "Working scenario",
    rules: scenario.enabled ? scenario.rules : [],
    savingsRate: scenario.savingsRate,
    taxRate: scenario.taxRate,
    pretax401k: scenario.pretax401k,
    roth401k: scenario.roth401k,
  };
}

export function createScenarioStore(storage?: Pick<Storage, "getItem" | "setItem"> | null): ScenarioStore {
  let memory = blankBook();
  const persist = () => {
    if (!storage) return;
    try {
      storage.setItem(SCENARIO_STORAGE_KEY, JSON.stringify(memory));
    } catch {
      // Keep the in-memory scenario when the browser refuses the write.
    }
  };
  const load = () => {
    if (!storage) return memory;
    try {
      const raw = storage.getItem(SCENARIO_STORAGE_KEY);
      memory = raw ? migrateScenarioBook(JSON.parse(raw)) : blankBook();
      if (raw && memory.version === 2) persist();
      return memory;
    } catch {
      return memory;
    }
  };
  return {
    read(periodKey) {
      return workingFromBook(load(), periodKey);
    },
    write(periodKey, scenario) {
      const book = load();
      book.assumptions = assumptionsFrom(scenario);
      const rules = sanitizeRules(scenario.rules);
      if (rules.length) book.periods[periodKey] = { rules, enabled: scenario.enabled && rules.length > 0 };
      else delete book.periods[periodKey];
      memory = book;
      persist();
    },
    clearPeriod(periodKey) {
      const book = load();
      delete book.periods[periodKey];
      memory = book;
      persist();
      return workingFromBook(book, periodKey);
    },
    clearAllPeriods() {
      const book = load();
      book.periods = {};
      memory = book;
      persist();
      return workingFromBook(book, "");
    },
  };
}

export function browserScenarioStore(): ScenarioStore {
  if (typeof window === "undefined") return createScenarioStore(null);
  return createScenarioStore({
    getItem: (key) => readStorage("local", key),
    setItem: (key, value) => {
      writeStorage("local", key, value);
    },
  });
}
