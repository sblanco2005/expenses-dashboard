export type InstitutionId =
  | "chase"
  | "wells-fargo"
  | "gemini"
  | "apple-card"
  | "fidelity"
  | "betterment"
  | "empower"
  | "vanguard";

const ALIASES: Record<string, InstitutionId> = {
  chase: "chase",
  wellsfargo: "wells-fargo",
  wellsfargobank: "wells-fargo",
  gemini: "gemini",
  applecard: "apple-card",
  apple: "apple-card",
  fidelity: "fidelity",
  betterment: "betterment",
  empower: "empower",
  vanguard: "vanguard",
};

export const INSTITUTION_LABEL: Record<InstitutionId, string> = {
  chase: "Chase",
  "wells-fargo": "Wells Fargo",
  gemini: "Gemini",
  "apple-card": "Apple Card",
  fidelity: "Fidelity",
  betterment: "Betterment",
  empower: "Empower",
  vanguard: "Vanguard",
};

export const INSTITUTION_ORDER: InstitutionId[] = [
  "apple-card",
  "betterment",
  "chase",
  "empower",
  "fidelity",
  "gemini",
  "vanguard",
  "wells-fargo",
];

export function institutionKey(value: string | null | undefined): string {
  return String(value ?? "").toLowerCase().replace(/[^a-z0-9]+/g, "");
}

export function normalizeInstitution(value: string | null | undefined): InstitutionId | null {
  const key = institutionKey(value);
  if (!key) return null;
  if (ALIASES[key]) return ALIASES[key];
  if (key.startsWith("wells")) return "wells-fargo";
  if (key.startsWith("apple")) return "apple-card";
  if (key.startsWith("fidelity")) return "fidelity";
  if (key.startsWith("empower")) return "empower";
  if (key.startsWith("betterment")) return "betterment";
  if (key.startsWith("vanguard")) return "vanguard";
  if (key.startsWith("chase")) return "chase";
  if (key.startsWith("gemini")) return "gemini";
  return null;
}

export function institutionLabel(value: string | null | undefined): string {
  const id = normalizeInstitution(value);
  return id ? INSTITUTION_LABEL[id] : String(value ?? "").trim() || "Unknown";
}

export function accountLabel(institution: string, mask: string | null | undefined): string {
  const label = institutionLabel(institution);
  return mask ? `${label} ••${mask}` : label;
}

export type AccountRef = {
  institution: string;
  mask: string | null;
  at: string;
};

/** Fold blank last4 rows into the only known account, or into the latest account when the blank row is older. */
export function foldBlankMasks<T extends AccountRef>(rows: T[]): T[] {
  const known = new Map<string, Set<string>>();
  const latest = new Map<string, { mask: string; at: string }>();
  for (const row of rows) {
    const institution = normalizeInstitution(row.institution) ?? institutionKey(row.institution);
    if (!row.mask) continue;
    const masks = known.get(institution) ?? new Set<string>();
    masks.add(row.mask);
    known.set(institution, masks);
    const current = latest.get(institution);
    if (!current || row.at > current.at) latest.set(institution, { mask: row.mask, at: row.at });
  }
  return rows.map((row) => {
    if (row.mask) return row;
    const institution = normalizeInstitution(row.institution) ?? institutionKey(row.institution);
    const masks = known.get(institution);
    if (!masks || masks.size === 0) return row;
    if (masks.size === 1) return { ...row, mask: [...masks][0] };
    const recent = latest.get(institution);
    if (recent && row.at < recent.at) return { ...row, mask: recent.mask };
    return row;
  });
}

export function cleanSyncNotes(notes: string | null | undefined): string {
  const collapsed = String(notes ?? "").replace(/(?:\[object Object\]\s*,?\s*)+/g, (match) => {
    const count = match.match(/\[object Object\]/g)?.length ?? 0;
    return count > 0 ? `(${count} overlap rows) ` : "";
  });
  return collapsed.replace(/\s{2,}/g, " ").trim();
}

export function compareInstitutions(a: string, b: string): number {
  const left = normalizeInstitution(a);
  const right = normalizeInstitution(b);
  const leftIndex = left ? INSTITUTION_ORDER.indexOf(left) : INSTITUTION_ORDER.length;
  const rightIndex = right ? INSTITUTION_ORDER.indexOf(right) : INSTITUTION_ORDER.length;
  return leftIndex - rightIndex || institutionLabel(a).localeCompare(institutionLabel(b));
}
