import { blankScenario, type Scenario } from "../finance/planner";

/** Client-side scenario store. Swap this module later for a sheet or database. */
export const SCENARIO_STORAGE_KEY = "santi.plannerScenarios";

export type ScenarioBook = { activeId: string; scenarios: Scenario[] };

export type ScenarioStore = {
  read(): ScenarioBook;
  write(book: ScenarioBook): void;
};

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
        return parsed;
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
