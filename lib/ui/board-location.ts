import type { RangePreset } from "../finance/dates";
import type { SourceFilter } from "../finance/ledger";

export type BoardView = "overview" | "spend" | "cash" | "invest" | "activity";
export type BoardKind = "all" | "spend" | "income" | "transfer" | "refund" | "review";

export type BoardLocation = {
  view: BoardView;
  preset: RangePreset;
  from: string;
  to: string;
  source: SourceFilter;
  category: string | null;
  merchant: string | null;
  query: string;
  kind: BoardKind;
  returnView: BoardView | null;
  day: string | null;
};

const VIEWS = new Set<BoardView>(["overview", "spend", "cash", "invest", "activity"]);
const PRESETS = new Set<RangePreset>(["month", "last-month", "ytd", "last-year", "last-12", "all", "custom"]);
const SOURCES = new Set<SourceFilter>(["all", "chase", "wells-fargo", "gemini", "apple-card"]);
const KINDS = new Set<BoardKind>(["all", "spend", "income", "transfer", "refund", "review"]);

export function defaultBoardLocation(preset: RangePreset, today: string): BoardLocation {
  return {
    view: "overview",
    preset,
    from: "2026-01-01",
    to: today,
    source: "all",
    category: null,
    merchant: null,
    query: "",
    kind: "all",
    returnView: null,
    day: null,
  };
}

export function readBoardLocation(search: string, fallback: BoardLocation): BoardLocation {
  const params = new URLSearchParams(search.startsWith("?") ? search.slice(1) : search);
  const view = params.get("view");
  const preset = params.get("preset");
  const source = params.get("source");
  const kind = params.get("kind");
  const returnView = params.get("fromView");
  return {
    view: view && VIEWS.has(view as BoardView) ? view as BoardView : fallback.view,
    preset: preset && PRESETS.has(preset as RangePreset) ? preset as RangePreset : fallback.preset,
    from: params.get("from") || fallback.from,
    to: params.get("to") || fallback.to,
    source: source && SOURCES.has(source as SourceFilter) ? source as SourceFilter : fallback.source,
    category: params.get("category") || null,
    merchant: params.get("merchant") || null,
    query: params.get("q") ?? "",
    kind: kind && KINDS.has(kind as BoardKind) ? kind as BoardKind : fallback.kind,
    returnView: returnView && VIEWS.has(returnView as BoardView) ? returnView as BoardView : null,
    day: /^\d{4}-\d{2}-\d{2}$/.test(params.get("date") ?? "") ? params.get("date") : null,
  };
}

export function writeBoardSearch(location: BoardLocation, currentSearch: string): string {
  const current = new URLSearchParams(currentSearch.startsWith("?") ? currentSearch.slice(1) : currentSearch);
  const params = new URLSearchParams();
  for (const key of ["fixture", "sample"]) {
    const value = current.get(key);
    if (value) params.set(key, value);
  }
  if (location.view !== "overview") params.set("view", location.view);
  params.set("preset", location.preset);
  if (location.preset === "custom") {
    params.set("from", location.from);
    params.set("to", location.to);
  }
  if (location.source !== "all") params.set("source", location.source);
  if (location.category) params.set("category", location.category);
  if (location.merchant) params.set("merchant", location.merchant);
  if (location.query) params.set("q", location.query);
  if (location.kind !== "all") params.set("kind", location.kind);
  if (location.returnView) params.set("fromView", location.returnView);
  if (location.day) params.set("date", location.day);
  const encoded = params.toString();
  return encoded ? `?${encoded}` : "";
}

export function boardSearchEquals(left: string, right: string): boolean {
  return writeBoardSearch(readBoardLocation(left, defaultBoardLocation("last-year", "2027-01-02")), left)
    === writeBoardSearch(readBoardLocation(right, defaultBoardLocation("last-year", "2027-01-02")), right);
}
