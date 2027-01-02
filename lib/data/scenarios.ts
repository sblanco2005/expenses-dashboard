import { DEFAULT_ASSUMPTIONS, type Scenario, type ScenarioRule } from "../finance/planner";
import { readStorage, writeStorage } from "./storage";

/** Client-side scenario store. Swap this module later for a sheet or database. */
export const SCENARIO_STORAGE_KEY = "santi.plannerScenarios";

export type WorkingScenario = {
  rules: ScenarioRule[];
  savingsRate: number;
  taxRate: number;
  pretax401k: number;
  roth401k: number;
  enabled: boolean;
};

export type ScenarioStore = {
  read(): WorkingScenario;
  write(scenario: WorkingScenario): void;
};

export function blankWorkingScenario(): WorkingScenario {
  return { rules: [], enabled: false, ...DEFAULT_ASSUMPTIONS };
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
  return {
    kind: item.kind,
    key: item.key,
    label: typeof item.label === "string" && item.label.trim() ? item.label : item.key,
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

function fromScenario(scenario: Partial<Scenario> | null | undefined, enabled?: boolean): WorkingScenario {
  const rules = sanitizeRules(scenario?.rules);
  return {
    rules,
    savingsRate: finite(scenario?.savingsRate, DEFAULT_ASSUMPTIONS.savingsRate),
    taxRate: finite(scenario?.taxRate, DEFAULT_ASSUMPTIONS.taxRate),
    pretax401k: finite(scenario?.pretax401k, DEFAULT_ASSUMPTIONS.pretax401k),
    roth401k: finite(scenario?.roth401k, DEFAULT_ASSUMPTIONS.roth401k),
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
  }, typeof value.enabled === "boolean" ? value.enabled : sanitizeRules(value.rules).length > 0);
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
  let memory = blankWorkingScenario();
  if (!storage) {
    return {
      read: () => memory,
      write: (scenario) => {
        memory = migrateScenario(scenario);
      },
    };
  }
  return {
    read() {
      try {
        const raw = storage.getItem(SCENARIO_STORAGE_KEY);
        memory = raw ? migrateScenario(JSON.parse(raw)) : blankWorkingScenario();
        return memory;
      } catch {
        return memory;
      }
    },
    write(scenario) {
      memory = migrateScenario(scenario);
      try {
        storage.setItem(SCENARIO_STORAGE_KEY, JSON.stringify(memory));
      } catch {
        // Keep the in-memory scenario when the browser refuses the write.
      }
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
