import { blankScenario, DEFAULT_ASSUMPTIONS, type Scenario } from "../finance/planner";

/** Client-side scenario store. Swap this module later for a sheet or database. */
export const SCENARIO_STORAGE_KEY = "santi.plannerScenarios";

export type ScenarioBook = { activeId: string; scenarios: Scenario[] };

export type ScenarioStore = {
  read(): ScenarioBook;
  write(book: ScenarioBook): void;
};

export function normalizeBook(book: ScenarioBook): ScenarioBook {
  const scenarios = book.scenarios.map((scenario, index) => ({
    id: scenario.id || `scenario-${index}`,
    name: scenario.name || `Plan ${index + 1}`,
    rules: Array.isArray(scenario.rules) ? scenario.rules : [],
    savingsRate: Number.isFinite(scenario.savingsRate) ? scenario.savingsRate : DEFAULT_ASSUMPTIONS.savingsRate,
    taxRate: Number.isFinite(scenario.taxRate) ? scenario.taxRate : DEFAULT_ASSUMPTIONS.taxRate,
    pretax401k: Number.isFinite(scenario.pretax401k) ? scenario.pretax401k : DEFAULT_ASSUMPTIONS.pretax401k,
    roth401k: Number.isFinite(scenario.roth401k) ? scenario.roth401k : DEFAULT_ASSUMPTIONS.roth401k,
  }));
  const activeId = scenarios.some((scenario) => scenario.id === book.activeId) ? book.activeId : scenarios[0].id;
  return { activeId, scenarios };
}

function fallbackBook(): ScenarioBook {
  const scenario = blankScenario("Base plan");
  return { activeId: scenario.id, scenarios: [scenario] };
}

export function createScenarioStore(storage?: Pick<Storage, "getItem" | "setItem"> | null): ScenarioStore {
  let memory = fallbackBook();
  if (!storage) {
    return {
      read: () => memory,
      write: (book) => {
        memory = book;
      },
    };
  }
  return {
    read() {
      try {
        const raw = storage.getItem(SCENARIO_STORAGE_KEY);
        const parsed = raw ? JSON.parse(raw) as ScenarioBook : null;
        if (!parsed?.scenarios?.length) return fallbackBook();
        return normalizeBook(parsed);
      } catch {
        return fallbackBook();
      }
    },
    write(book) {
      storage.setItem(SCENARIO_STORAGE_KEY, JSON.stringify(book));
    },
  };
}

export function browserScenarioStore(): ScenarioStore {
  if (typeof window === "undefined") return createScenarioStore(null);
  return createScenarioStore(window.localStorage);
}
