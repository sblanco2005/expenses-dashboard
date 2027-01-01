export type CashSource = "chase" | "wells-fargo" | "gemini" | "apple-card";
export type InvestSource = "fidelity" | "betterment" | "empower" | "vanguard";
export type SourceId = CashSource | InvestSource;

export type CashTransaction = {
  id: string;
  source: CashSource;
  accountName: string;
  accountMask: string | null;
  date: string;
  postingDate: string | null;
  merchant: string;
  description: string;
  amount: number;
  currency: string;
  paymentChannel: string | null;
  categoryPrimary: string;
  categoryDetailed: string;
  importedAt: string | null;
  reconciliationStatus: string;
  purchasedBy: string | null;
  appleType: string | null;
};

export type InvestmentActivity = {
  id: string;
  source: InvestSource;
  accountName: string;
  accountMask: string | null;
  accountType: string | null;
  date: string;
  symbol: string;
  description: string;
  quantity: number | null;
  price: number | null;
  amount: number;
  fees: number;
  type: string;
  subtype: string;
  importedAt: string | null;
  reconciliationStatus: string;
};

export type SyncEntry = {
  runAt: string;
  source: string;
  accountMask: string | null;
  providerUpdatedAt: string | null;
  rowsExamined: number;
  rowsAppended: number;
  status: string;
  notes: string;
};

export type Ledger = {
  cash: CashTransaction[];
  investments: InvestmentActivity[];
  syncLog: SyncEntry[];
  loadedAt: string;
  mode: "live" | "sample";
  duplicatesDropped: number;
};

export type SheetTable = { headers: string[]; rows: unknown[][] };

export type RawWorkbook = {
  chase: SheetTable;
  wellsFargo: SheetTable;
  gemini: SheetTable;
  appleCard: SheetTable;
  fidelity: SheetTable;
  betterment: SheetTable;
  empower: SheetTable;
  vanguard: SheetTable;
  syncLog: SheetTable;
};

export interface DataSource {
  readonly id: string;
  load(): Promise<Ledger>;
}
