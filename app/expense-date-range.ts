// Shared by the dashboard and expenses API. ISO calendar dates compare lexically.
export const EARLIEST_CUSTOM_EXPENSE_DATE = "2026-01-01";

export function expenseToday(now = new Date()) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(now);
  const part = (type: string) => parts.find((p) => p.type === type)?.value;
  return `${part("year")}-${part("month")}-${part("day")}`;
}

function isCalendarDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export function validCustomExpenseRange(from: string, to: string, today = expenseToday()) {
  return isCalendarDate(from) && isCalendarDate(to)
    && from >= EARLIEST_CUSTOM_EXPENSE_DATE && from <= to && to <= today;
}

export function parseCustomExpenseRange(range: string, today = expenseToday()) {
  const [kind, from, to, extra] = range.split(":");
  return kind === "custom" && extra === undefined && validCustomExpenseRange(from ?? "", to ?? "", today)
    ? { from, to } : null;
}
