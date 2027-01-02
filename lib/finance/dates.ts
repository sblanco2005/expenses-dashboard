/** Calendar dates are ISO YYYY-MM-DD and compare lexically. Time zone is America/New_York. */

export type RangePreset =
  | "month"
  | "last-month"
  | "ytd"
  | "last-year"
  | "last-12"
  | "all"
  | "custom";

export type DateRange = { start: string; end: string; preset: RangePreset; label: string };

const NY = "America/New_York";

export function todayEt(now = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: NY,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const part = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  return `${part("year")}-${part("month")}-${part("day")}`;
}

export function isCalendarDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export function addDays(iso: string, days: number): string {
  const date = new Date(`${iso}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

export function addMonths(iso: string, months: number): string {
  const [year, month, day] = iso.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1 + months, 1));
  const last = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).getUTCDate();
  const clamped = Math.min(day, last);
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}-${String(clamped).padStart(2, "0")}`;
}

export function startOfMonth(iso: string): string {
  return `${iso.slice(0, 7)}-01`;
}

export function endOfMonth(iso: string): string {
  const [year, month] = iso.split("-").map(Number);
  const last = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return `${year}-${String(month).padStart(2, "0")}-${String(last).padStart(2, "0")}`;
}

export function daysBetween(start: string, end: string): number {
  const a = Date.parse(`${start}T12:00:00Z`);
  const b = Date.parse(`${end}T12:00:00Z`);
  return Math.round((b - a) / 86_400_000);
}

export function eachDate(start: string, end: string): string[] {
  const dates: string[] = [];
  for (let cursor = start; cursor <= end; cursor = addDays(cursor, 1)) dates.push(cursor);
  return dates;
}

export function monthKey(iso: string): string {
  return iso.slice(0, 7);
}

export function formatRangeLabel(start: string, end: string): string {
  const fmt = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
  const format = (value: string) => {
    const date = new Date(`${value}T12:00:00Z`);
    return Number.isNaN(date.getTime()) ? value : fmt.format(date);
  };
  return `${format(start)} – ${format(end)}`;
}

/** Early January defaults to last year so the board is not stuck on a one-day YTD window. */
export function defaultPreset(today = todayEt()): RangePreset {
  const month = Number(today.slice(5, 7));
  const day = Number(today.slice(8, 10));
  if (month === 1 && day <= 15) return "last-year";
  return "last-12";
}

export function resolveRange(
  preset: RangePreset,
  today = todayEt(),
  custom?: { from: string; to: string },
  historyStart?: string,
): DateRange {
  if (preset === "custom") {
    const from = custom?.from ?? today;
    const to = custom?.to ?? today;
    return { start: from, end: to, preset, label: "Custom range" };
  }
  if (preset === "month") {
    return { start: startOfMonth(today), end: today, preset, label: "This month" };
  }
  if (preset === "last-month") {
    const lastMonth = addMonths(startOfMonth(today), -1);
    return { start: startOfMonth(lastMonth), end: endOfMonth(lastMonth), preset, label: "Last month" };
  }
  if (preset === "ytd") {
    return { start: `${today.slice(0, 4)}-01-01`, end: today, preset, label: "Year to date" };
  }
  if (preset === "last-year") {
    const year = Number(today.slice(0, 4)) - 1;
    return { start: `${year}-01-01`, end: `${year}-12-31`, preset, label: String(year) };
  }
  if (preset === "last-12") {
    return { start: addMonths(today, -12), end: today, preset, label: "Last 12 months" };
  }
  const start = historyStart && isCalendarDate(historyStart) ? historyStart : "1970-01-01";
  return { start, end: today, preset: "all", label: "All time" };
}

export function priorRange(range: DateRange): DateRange {
  if (range.preset === "last-month") {
    const previous = addMonths(startOfMonth(range.start), -1);
    return { start: startOfMonth(previous), end: endOfMonth(previous), preset: "custom", label: "Previous month" };
  }
  if (range.preset === "month") {
    const last = addMonths(startOfMonth(range.end), -1);
    return { start: startOfMonth(last), end: endOfMonth(last), preset: "last-month", label: "Last month" };
  }
  if (range.preset === "ytd") {
    const year = Number(range.end.slice(0, 4)) - 1;
    return {
      start: `${year}-01-01`,
      end: `${year}${range.end.slice(4)}`,
      preset: "custom",
      label: "Same period last year",
    };
  }
  if (range.preset === "last-year") {
    const year = Number(range.start.slice(0, 4)) - 1;
    return { start: `${year}-01-01`, end: `${year}-12-31`, preset: "custom", label: String(year) };
  }
  const length = daysBetween(range.start, range.end);
  const end = addDays(range.start, -1);
  const start = addDays(end, -length);
  return { start, end, preset: "custom", label: "Prior period" };
}

export function inRange(date: string, start: string, end: string): boolean {
  return date >= start && date <= end;
}

export function validCustomRange(from: string, to: string, today = todayEt()): boolean {
  return isCalendarDate(from) && isCalendarDate(to) && from <= to && to <= today && from >= "2000-01-01";
}

/** Google Sheets serial dates, ISO dates, and ISO datetimes. */
export function parseSheetDate(value: unknown): string | null {
  if (value === null || value === undefined || value === "") return null;
  if (typeof value === "number" && Number.isFinite(value)) {
    const utc = Date.UTC(1899, 11, 30) + Math.round(value) * 86_400_000;
    return new Date(utc).toISOString().slice(0, 10);
  }
  const text = String(value).trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(text)) return text.slice(0, 10);
  if (/^\d+(\.\d+)?$/.test(text)) return parseSheetDate(Number(text));
  const parsed = new Date(text);
  if (Number.isNaN(parsed.getTime())) return null;
  return parsed.toISOString().slice(0, 10);
}

export function parseEtTimestamp(value: unknown): string | null {
  const text = String(value ?? "").trim();
  if (!text) return null;
  const match = text.match(/^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}(?::\d{2})?)/);
  if (match) return `${match[1]}T${match[2].length === 5 ? `${match[2]}:00` : match[2]}`;
  if (/^\d{4}-\d{2}-\d{2}/.test(text)) return `${text.slice(0, 10)}T00:00:00`;
  return text;
}
