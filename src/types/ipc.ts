export type DecimalString = string;
export type IsoDate = string; // YYYY-MM-DD

export type DocumentKind =
  | 'JV'   // Journal Voucher
  | 'PV'   // Payment Voucher
  | 'RV'   // Receiving Voucher
  | 'CB'   // Cashbook
  | 'BF'   // Brought Forward / Opening Balance
  | 'SINV' // Sales Invoice
  | 'PINV' // Purchase Invoice
  | 'SDN'  // Sales Debit Note
  | 'SCN'  // Sales Credit Note
  | 'PDN'  // Purchase Debit Note
  | 'PCN'; // Purchase Credit Note

export type DocumentStatus = 'DRAFT' | 'POSTED' | 'VOID';

export type StatementType = 'PL' | 'BS';
export type AccountClass = 'ASSET' | 'LIABILITY' | 'EQUITY' | 'REVENUE' | 'EXPENSE';
export type NormalBalance = 'DR' | 'CR';
export type PartyKind = 'CUSTOMER' | 'SUPPLIER' | 'BOTH';

export type ReportKind =
  | 'GL'
  | 'TRIAL_BALANCE'
  | 'PROFIT_LOSS'
  | 'BALANCE_SHEET'
  | 'AGING'
  | 'STATEMENT';

export interface IpcError {
  code: string;
  message: string;
  fieldErrors: Record<string, string>;
}

export interface CompanyProfile {
  id: number;
  name: string;
  regNo: string;
  address1: string;
  address2: string;
  address3: string;
  phone: string;
  email: string;
  baseCurrency: string;
  sourceId?: string | null;
}

export interface CompanySession {
  sessionId: string;
  dbPath: string;
  profile: CompanyProfile;
  activeFiscalYear: FiscalYear | null;
}

export interface FiscalYear {
  id: number;
  label: string;
  startDate: IsoDate;
  endDate: IsoDate;
  closed: boolean;
  closedAt?: string | null;
  retainedEarningsAccountId?: number | null;
}

export interface DocSequence {
  kind: DocumentKind;
  prefix: string;
  pattern: string;
  nextNumber: number;
  lastUsedRef?: string | null;
}

export interface Account {
  id: number;
  code: string;         // e.g. "7600-00"
  name: string;
  statementType: StatementType;
  accountClass: AccountClass;
  normalBalance: NormalBalance;
  groupName: string;
  isControlAr: boolean;
  isControlAp: boolean;
  isCashBank: boolean;
  openingBalance: DecimalString; // signed: +DR, -CR
  active: boolean;
  sortOrder: number;
  sourceId?: string | null;
}

export interface AccountInput {
  id?: number;
  code: string;
  name: string;
  statementType: StatementType;
  accountClass: AccountClass;
  normalBalance: NormalBalance;
  groupName: string;
  isControlAr?: boolean;
  isControlAp?: boolean;
  isCashBank?: boolean;
  openingBalance?: DecimalString;
  active?: boolean;
  sortOrder?: number;
}

export interface Party {
  id: number;
  code: string;         // e.g. "I001-00"
  name: string;
  kind: PartyKind;
  address: string;
  contactPerson: string;
  phone: string;
  email: string;
  creditLimit: DecimalString;
  paymentTermsDays: number;
  controlAccountId?: number | null;
  active: boolean;
  sourceId?: string | null;
}

export interface PartyInput {
  id?: number;
  code: string;
  name: string;
  kind: PartyKind;
  address?: string;
  contactPerson?: string;
  phone?: string;
  email?: string;
  creditLimit?: DecimalString;
  paymentTermsDays?: number;
  controlAccountId?: number | null;
  active?: boolean;
}

export interface JournalLine {
  id?: number;
  lineNo: number;
  accountId: number;
  accountCode?: string;
  accountName?: string;
  partyId?: number | null;
  description: string;
  debit: DecimalString;
  credit: DecimalString;
  sourceId?: string | null;
}

export interface DocumentRecord {
  id?: number;
  kind: DocumentKind;
  refNo: string;
  date: IsoDate;
  dueDate?: IsoDate | null;
  fiscalYearId?: number | null;
  partyId?: number | null;
  partyCode?: string | null;
  partyName?: string | null;
  payeeOrPayer: string;
  reference: string;
  description: string;
  totalAmount: DecimalString;
  status: DocumentStatus;
  reversalOf?: number | null;
  reconstructedHeader?: boolean;
  sourceId?: string | null;
  createdAt?: string | null;
  postedAt?: string | null;
  lines: JournalLine[];
}

export interface DocumentSummary {
  id: number;
  kind: DocumentKind;
  refNo: string;
  date: IsoDate;
  partyId?: number | null;
  partyName?: string | null;
  payeeOrPayer: string;
  description: string;
  totalAmount: DecimalString;
  status: DocumentStatus;
  reversalOf?: number | null;
  isReversed?: boolean;
}

export interface DocumentFilter {
  kind?: DocumentKind;
  status?: DocumentStatus;
  dateFrom?: IsoDate;
  dateTo?: IsoDate;
  search?: string;
}

// --- Legacy wkacc .DBF Import ---

export interface ImportException {
  id?: number;
  severity: 'INFO' | 'WARNING' | 'QUARANTINE';
  category: string;
  sourceId: string;
  message: string;
}

export interface ImportPreview {
  sourceDir: string;
  sourceKey: string;
  alreadyImported: boolean;
  companyName: string;
  fiscalStart: IsoDate;
  fiscalEnd: IsoDate;
  accountsCount: number;
  partiesCount: number;
  documentsCount: number;
  linesCount: number;
  openItemsCount: number;
  grossDebit: DecimalString;
  grossCredit: DecimalString;
  exceptions: ImportException[];
}

export interface ImportCommitResult {
  batchId: number;
  accountsImported: number;
  partiesImported: number;
  documentsImported: number;
  linesImported: number;
  openItemsImported: number;
  exceptionsRecorded: number;
}

// --- AR/AP Open Items & Knock-Off (Phase 2) ---

export interface OpenItem {
  id: number;
  documentId?: number | null;
  docRef: string;
  docKind: DocumentKind;
  docDate: IsoDate;
  dueDate?: IsoDate | null;
  partyId: number;
  partyCode: string;
  partyName: string;
  side: 'AR' | 'AP';
  originalAmount: DecimalString;
  allocatedAmount: DecimalString;
  outstandingAmount: DecimalString;
}

export interface AllocationEntryInput {
  openItemId: number;
  amount: DecimalString;
}

export interface AllocationRequest {
  settlementDocumentId: number;
  allocationDate: IsoDate;
  entries: AllocationEntryInput[];
}

export interface AllocationResult {
  allocatedCount: number;
  totalAllocated: DecimalString;
}

export interface AllocationRecord {
  id: number;
  openItemId: number;
  openItemRef: string;
  openItemKind: DocumentKind;
  openItemDate: IsoDate;
  settlementDocumentId: number;
  settlementRef: string;
  settlementKind: DocumentKind;
  partyId: number;
  partyCode: string;
  partyName: string;
  side: 'AR' | 'AP';
  allocationDate: IsoDate;
  amount: DecimalString;
}

// --- Financial Year-End Closing (Phase 2) ---

export interface YearClosePreview {
  fiscalYearId: number;
  label: string;
  startDate: IsoDate;
  endDate: IsoDate;
  totalRevenue: DecimalString;
  totalExpense: DecimalString;
  netProfitLoss: DecimalString;
  balanceSheetAccountsCount: number;
  canClose: boolean;
  warnings: string[];
}

export interface YearCloseCommitRequest {
  fiscalYearId: number;
  retainedEarningsAccountId: number;
  nextYearLabel: string;
  nextStartDate: IsoDate;
  nextEndDate: IsoDate;
}

export interface YearCloseCommitResult {
  closedFiscalYearId: number;
  nextFiscalYear: FiscalYear;
  closingDocumentId: number;
  openingDocumentId: number;
  netProfitLoss: DecimalString;
}

// --- Reports ---

export interface ReportFilter {
  kind: ReportKind;
  dateFrom?: IsoDate;
  dateTo: IsoDate;
  accountCodeFrom?: string;
  accountCodeTo?: string;
  partyId?: number;
  partyKind?: 'CUSTOMER' | 'SUPPLIER';
  includeZeroBalances?: boolean;
}

export interface GlLedgerEntry {
  date: IsoDate;
  docRef: string;
  docKind: DocumentKind;
  description: string;
  debit: DecimalString;
  credit: DecimalString;
  runningBalance: DecimalString;
}

export interface GlAccountSection {
  accountId: number;
  accountCode: string;
  accountName: string;
  openingBalance: DecimalString;
  closingBalance: DecimalString;
  totalDebit: DecimalString;
  totalCredit: DecimalString;
  entries: GlLedgerEntry[];
}

export interface TrialBalanceRow {
  accountId: number;
  accountCode: string;
  accountName: string;
  statementType: StatementType;
  accountClass: AccountClass;
  grossDebit: DecimalString;
  grossCredit: DecimalString;
  netDebit: DecimalString;
  netCredit: DecimalString;
}

export interface FinancialLineRow {
  accountCode: string;
  accountName: string;
  groupName: string;
  amount: DecimalString;
}

export interface FinancialSection {
  title: string;
  rows: FinancialLineRow[];
  subtotal: DecimalString;
}

export interface AgingRow {
  partyId: number;
  partyCode: string;
  partyName: string;
  current: DecimalString;
  days30: DecimalString;
  days60: DecimalString;
  days90: DecimalString;
  over90: DecimalString;
  total: DecimalString;
}

export interface StatementLine {
  date: IsoDate;
  docRef: string;
  docKind: DocumentKind;
  description: string;
  debit: DecimalString;
  credit: DecimalString;
  balance: DecimalString;
}

export interface ReportResult {
  kind: ReportKind;
  companyName: string;
  title: string;
  dateFrom?: IsoDate | null;
  dateTo: IsoDate;
  generatedAt: string;
  glSections?: GlAccountSection[];
  trialBalanceRows?: TrialBalanceRow[];
  totalGrossDebit?: DecimalString;
  totalGrossCredit?: DecimalString;
  totalNetDebit?: DecimalString;
  totalNetCredit?: DecimalString;
  financialSections?: FinancialSection[];
  netProfitLoss?: DecimalString;
  totalAssets?: DecimalString;
  totalEquityAndLiabilities?: DecimalString;
  agingRows?: AgingRow[];
  agingTotal?: DecimalString;
  statementParty?: Party | null;
  statementOpening?: DecimalString;
  statementLines?: StatementLine[];
  statementClosing?: DecimalString;
}

// --- CSV Export ---

export interface CsvExportRequest {
  filePath: string;
  headers: string[];
  rows: string[][];
}

export interface CsvExportResult {
  filePath: string;
  rowsWritten: number;
}

// --- Online Auto-Updater (GitHub Releases) ---

export interface UpdateCheckResult {
  currentVersion: string;
  latestVersion: string;
  releaseTag: string;
  releaseName: string;
  releaseNotes: string;
  publishedAt?: string | null;
  updateAvailable: boolean;
  assetName?: string | null;
  assetSize?: number | null;
  assetApiUrl?: string | null;
  assetBrowserUrl?: string | null;
}
