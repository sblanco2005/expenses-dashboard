const PROCESSOR_PREFIX = /^(?:SQ\s*\*|TST\s*\*|SP\s+|PAYPAL\s*\*|PP\s*\*|GFM\s*\*|QGV\s*\*)\s*/i;
const STREET = /\b\d{1,6}\s+[A-Za-z0-9.'-]+(?:\s+[A-Za-z0-9.'-]+){0,5}\s+(?:ST|STREET|DR|DRIVE|AVE|AVENUE|RD|ROAD|BLVD|LN|LANE|WAY|CT|COURT|PL|PLACE|HWY|HIGHWAY|TPKE|TURNPIKE)\b\.?/i;

export function shortMerchant(name: string, limit = 40): string {
  const text = name.trim();
  if (text.length <= limit) return text;
  return `${text.slice(0, Math.max(1, limit - 1)).trimEnd()}…`;
}

export function merchantTooltip(normalized: string, raw: string, description = ""): string {
  const full = [raw, description].filter((part, index, all) => part && all.indexOf(part) === index && !all.some((other, otherIndex) => otherIndex !== index && other.includes(part))).join(" · ");
  return full && full !== normalized ? `${normalized} — ${full}` : normalized;
}

function collapse(value: string): string {
  return value.replace(/\s+/g, " ").trim();
}

function titleCase(value: string): string {
  const letters = value.replace(/[^A-Za-z]/g, "");
  if (!letters || letters !== letters.toUpperCase()) return value;
  return value.toLowerCase().replace(/\b([a-z][a-z0-9']*)\b/g, (word) => {
    if (word.length <= 3) return word.toUpperCase();
    return word.charAt(0).toUpperCase() + word.slice(1);
  });
}

function paymentChannel(text: string): string | null {
  if (/\bzelle\b/i.test(text)) return "Zelle";
  if (/\bvenmo\b/i.test(text)) return "Venmo";
  if (/\bcash app\b/i.test(text)) return "Cash App";
  if (/\bpaypal\b/i.test(text)) return "PayPal";
  return null;
}

function extractPayee(text: string): string | null {
  const zelle = text.match(/\bzelle\s+(?:to|from)\s+(.+?)(?=\s+on\s+\d{1,2}\/\d{1,2}|\s+ref\b|$)/i);
  if (zelle?.[1]) return cleanMerchantText(zelle[1]);
  const venmo = text.match(/\bvenmo\s+(?:\*|payment\s+to\s+|from\s+)?(.+?)(?=\s+on\s+\d|\s+ref\b|$)/i);
  if (venmo?.[1] && !/^venmo$/i.test(venmo[1].trim())) return cleanMerchantText(venmo[1]);
  const cash = text.match(/\bcash app\s*(?:\*|to\s+|from\s+)?(.+?)(?=\s+on\s+\d|\s+ref\b|$)/i);
  if (cash?.[1] && cash[1].trim().length > 1) return cleanMerchantText(cash[1]);
  const paypal = text.match(/\bpaypal\s*\*\s*(.+)$/i);
  if (paypal?.[1]) return cleanMerchantText(paypal[1]);
  return null;
}

export function cleanMerchantText(value: string): string {
  let text = collapse(value);
  text = text.replace(/\bpending\b/gi, " ");
  text = collapse(text).replace(PROCESSOR_PREFIX, "");
  text = text.replace(/\b\d{1,2}\/\d{1,2}(?:\/\d{2,4})?\b/g, " ");
  text = text.replace(/\bref\s*#?\s*[A-Z0-9]+/gi, " ");
  text = text.replace(/#\s*\d{2,}\b/g, " ");
  text = text.replace(/\b(?=[A-Z0-9]*\d)(?=[A-Z0-9]*[A-Z])[A-Z0-9]{8,}\b/gi, " ");
  const street = text.search(STREET);
  if (street > 0) text = text.slice(0, street);
  text = text.replace(/\s*\((?:store|terminal)\b[^)]*\)\s*/gi, " ");
  text = text.replace(/\s+purchase$/i, "");
  text = collapse(text.replace(/[*,]+$/g, ""));
  return titleCase(text);
}

function isCleanMerchant(value: string): boolean {
  const text = collapse(value);
  if (!text || text.length > 42) return false;
  if (paymentChannel(text)) return false;
  if (/\bref\s*#|\b\d{1,2}\/\d{1,2}|#\s*\d{2,}|\bpending\b/i.test(text)) return false;
  if (PROCESSOR_PREFIX.test(text) || STREET.test(text)) return false;
  if (/\((?:store|terminal)\b/i.test(text) || /\spurchase$/i.test(text)) return false;
  if (/\b(?=[A-Z0-9]*\d)(?=[A-Z0-9]*[A-Z])[A-Z0-9]{8,}\b/i.test(text)) return false;
  return true;
}

/** Prefer a clean merchant name, otherwise normalize the raw description. */
export function normalizeMerchant(merchantName: string | null | undefined, description = ""): string {
  const merchant = collapse(merchantName ?? "");
  const desc = collapse(description);
  const combined = `${merchant} ${desc}`;
  const channel = paymentChannel(combined);
  const payee = extractPayee(merchant) || extractPayee(desc);
  let base = "";
  if (payee) base = payee;
  else if (isCleanMerchant(merchant)) base = titleCase(merchant);
  else if (isCleanMerchant(desc)) base = titleCase(desc);
  else base = cleanMerchantText(desc || merchant);
  if (!base) base = titleCase(merchant || desc) || "Unknown";
  if (channel && !new RegExp(`\\(${channel}\\)$`, "i").test(base)) base = `${base} (${channel})`;
  return base;
}
