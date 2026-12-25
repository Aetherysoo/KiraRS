use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CompanyProfile {
    pub id: i64,
    pub name: String,
    pub reg_no: String,
    pub address1: String,
    pub address2: String,
    pub address3: String,
    pub phone: String,
    pub email: String,
    pub base_currency: String,
    pub source_id: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CompanyProfileInput {
    pub name: String,
    #[serde(default)]
    pub reg_no: String,
    #[serde(default)]
    pub address1: String,
    #[serde(default)]
    pub address2: String,
    #[serde(default)]
    pub address3: String,
    #[serde(default)]
    pub phone: String,
    #[serde(default)]
    pub email: String,
    #[serde(default = "default_currency")]
    pub base_currency: String,
}

fn default_currency() -> String {
    "MYR".to_string()
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FiscalYear {
    pub id: i64,
    pub label: String,
    pub start_date: String,
    pub end_date: String,
    pub closed: bool,
    pub closed_at: Option<String>,
    pub retained_earnings_account_id: Option<i64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FiscalYearInput {
    pub id: Option<i64>,
    pub label: String,
    pub start_date: String,
    pub end_date: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DocSequence {
    pub kind: String,
    pub prefix: String,
    pub pattern: String,
    pub next_number: i64,
    pub last_used_ref: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DocSequenceInput {
    pub kind: String,
    pub prefix: String,
    pub pattern: String,
    pub next_number: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CompanySession {
    pub session_id: String,
    pub db_path: String,
    pub profile: CompanyProfile,
    pub active_fiscal_year: Option<FiscalYear>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Account {
    pub id: i64,
    pub code: String,
    pub name: String,
    pub statement_type: String, // PL | BS
    pub account_class: String,  // ASSET | LIABILITY | EQUITY | REVENUE | EXPENSE
    pub normal_balance: String, // DR | CR
    pub group_name: String,
    pub is_control_ar: bool,
    pub is_control_ap: bool,
    pub is_cash_bank: bool,
    pub opening_balance: String,
    pub active: bool,
    pub sort_order: i64,
    pub source_id: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AccountInput {
    pub id: Option<i64>,
    pub code: String,
    pub name: String,
    pub statement_type: String,
    pub account_class: String,
    pub normal_balance: String,
    #[serde(default)]
    pub group_name: String,
    #[serde(default)]
    pub is_control_ar: bool,
    #[serde(default)]
    pub is_control_ap: bool,
    #[serde(default)]
    pub is_cash_bank: bool,
    #[serde(default)]
    pub opening_balance: String,
    #[serde(default = "default_true")]
    pub active: bool,
    #[serde(default)]
    pub sort_order: i64,
}

fn default_true() -> bool {
    true
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Party {
    pub id: i64,
    pub code: String,
    pub name: String,
    pub kind: String, // CUSTOMER | SUPPLIER | BOTH
    pub address: String,
    pub contact_person: String,
    pub phone: String,
    pub email: String,
    pub credit_limit: String,
    pub payment_terms_days: i64,
    pub control_account_id: Option<i64>,
    pub active: bool,
    pub source_id: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PartyInput {
    pub id: Option<i64>,
    pub code: String,
    pub name: String,
    pub kind: String,
    #[serde(default)]
    pub address: String,
    #[serde(default)]
    pub contact_person: String,
    #[serde(default)]
    pub phone: String,
    #[serde(default)]
    pub email: String,
    #[serde(default)]
    pub credit_limit: String,
    #[serde(default)]
    pub payment_terms_days: i64,
    pub control_account_id: Option<i64>,
    #[serde(default = "default_true")]
    pub active: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct JournalLine {
    pub id: Option<i64>,
    pub line_no: i64,
    pub account_id: i64,
    pub account_code: Option<String>,
    pub account_name: Option<String>,
    pub party_id: Option<i64>,
    #[serde(default)]
    pub description: String,
    pub debit: String,
    pub credit: String,
    pub source_id: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DocumentRecord {
    pub id: Option<i64>,
    pub kind: String,
    pub ref_no: String,
    pub date: String,
    pub due_date: Option<String>,
    pub fiscal_year_id: Option<i64>,
    pub party_id: Option<i64>,
    pub party_code: Option<String>,
    pub party_name: Option<String>,
    #[serde(default)]
    pub payee_or_payer: String,
    #[serde(default)]
    pub reference: String,
    #[serde(default)]
    pub description: String,
    #[serde(default)]
    pub total_amount: String,
    #[serde(default = "default_draft")]
    pub status: String,
    pub reversal_of: Option<i64>,
    #[serde(default)]
    pub reconstructed_header: bool,
    pub source_id: Option<String>,
    pub created_at: Option<String>,
    pub posted_at: Option<String>,
    pub lines: Vec<JournalLine>,
}

fn default_draft() -> String {
    "DRAFT".to_string()
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DocumentSummary {
    pub id: i64,
    pub kind: String,
    pub ref_no: String,
    pub date: String,
    pub party_id: Option<i64>,
    pub party_name: Option<String>,
    pub payee_or_payer: String,
    pub description: String,
    pub total_amount: String,
    pub status: String,
    pub reversal_of: Option<i64>,
    pub is_reversed: bool,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DocumentFilter {
    pub kind: Option<String>,
    pub status: Option<String>,
    pub date_from: Option<String>,
    pub date_to: Option<String>,
    pub search: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportException {
    pub id: Option<i64>,
    pub severity: String, // INFO | WARNING | QUARANTINE
    pub category: String,
    pub source_id: String,
    pub message: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportPreview {
    pub source_dir: String,
    pub source_key: String,
    pub already_imported: bool,
    pub company_name: String,
    pub fiscal_start: String,
    pub fiscal_end: String,
    pub accounts_count: usize,
    pub parties_count: usize,
    pub documents_count: usize,
    pub lines_count: usize,
    pub open_items_count: usize,
    pub gross_debit: String,
    pub gross_credit: String,
    pub exceptions: Vec<ImportException>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportCommitResult {
    pub batch_id: i64,
    pub accounts_imported: usize,
    pub parties_imported: usize,
    pub documents_imported: usize,
    pub lines_imported: usize,
    pub open_items_imported: usize,
    pub exceptions_recorded: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReportFilter {
    pub kind: String,
    pub date_from: Option<String>,
    pub date_to: String,
    pub account_code_from: Option<String>,
    pub account_code_to: Option<String>,
    pub party_id: Option<i64>,
    pub party_kind: Option<String>,
    #[serde(default)]
    pub include_zero_balances: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GlLedgerEntry {
    pub date: String,
    pub doc_ref: String,
    pub doc_kind: String,
    pub description: String,
    pub debit: String,
    pub credit: String,
    pub running_balance: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GlAccountSection {
    pub account_id: i64,
    pub account_code: String,
    pub account_name: String,
    pub opening_balance: String,
    pub closing_balance: String,
    pub total_debit: String,
    pub total_credit: String,
    pub entries: Vec<GlLedgerEntry>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TrialBalanceRow {
    pub account_id: i64,
    pub account_code: String,
    pub account_name: String,
    pub statement_type: String,
    pub account_class: String,
    pub gross_debit: String,
    pub gross_credit: String,
    pub net_debit: String,
    pub net_credit: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FinancialLineRow {
    pub account_code: String,
    pub account_name: String,
    pub group_name: String,
    pub amount: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FinancialSection {
    pub title: String,
    pub rows: Vec<FinancialLineRow>,
    pub subtotal: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AgingRow {
    pub party_id: i64,
    pub party_code: String,
    pub party_name: String,
    pub current: String,
    pub days30: String,
    pub days60: String,
    pub days90: String,
    pub over90: String,
    pub total: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StatementLine {
    pub date: String,
    pub doc_ref: String,
    pub doc_kind: String,
    pub description: String,
    pub debit: String,
    pub credit: String,
    pub balance: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReportResult {
    pub kind: String,
    pub company_name: String,
    pub title: String,
    pub date_from: Option<String>,
    pub date_to: String,
    pub generated_at: String,
    pub gl_sections: Option<Vec<GlAccountSection>>,
    pub trial_balance_rows: Option<Vec<TrialBalanceRow>>,
    pub total_gross_debit: Option<String>,
    pub total_gross_credit: Option<String>,
    pub total_net_debit: Option<String>,
    pub total_net_credit: Option<String>,
    pub financial_sections: Option<Vec<FinancialSection>>,
    pub net_profit_loss: Option<String>,
    pub total_assets: Option<String>,
    pub total_equity_and_liabilities: Option<String>,
    pub aging_rows: Option<Vec<AgingRow>>,
    pub aging_total: Option<String>,
    pub statement_party: Option<Party>,
    pub statement_opening: Option<String>,
    pub statement_lines: Option<Vec<StatementLine>>,
    pub statement_closing: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OpenItem {
    pub id: i64,
    pub document_id: Option<i64>,
    pub doc_ref: String,
    pub doc_kind: String,
    pub doc_date: String,
    pub due_date: Option<String>,
    pub party_id: i64,
    pub party_code: String,
    pub party_name: String,
    pub side: String,
    pub original_amount: String,
    pub allocated_amount: String,
    pub outstanding_amount: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AllocationEntryInput {
    pub open_item_id: i64,
    pub amount: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AllocationRequest {
    pub settlement_document_id: i64,
    pub allocation_date: String,
    pub entries: Vec<AllocationEntryInput>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AllocationResult {
    pub allocated_count: usize,
    pub total_allocated: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AllocationRecord {
    pub id: i64,
    pub open_item_id: i64,
    pub open_item_ref: String,
    pub open_item_kind: String,
    pub open_item_date: String,
    pub settlement_document_id: i64,
    pub settlement_ref: String,
    pub settlement_kind: String,
    pub party_id: i64,
    pub party_code: String,
    pub party_name: String,
    pub side: String,
    pub allocation_date: String,
    pub amount: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct YearClosePreview {
    pub fiscal_year_id: i64,
    pub label: String,
    pub start_date: String,
    pub end_date: String,
    pub total_revenue: String,
    pub total_expense: String,
    pub net_profit_loss: String,
    pub balance_sheet_accounts_count: usize,
    pub can_close: bool,
    pub warnings: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct YearCloseCommitRequest {
    pub fiscal_year_id: i64,
    pub retained_earnings_account_id: i64,
    pub next_year_label: String,
    pub next_start_date: String,
    pub next_end_date: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct YearCloseCommitResult {
    pub closed_fiscal_year_id: i64,
    pub next_fiscal_year: FiscalYear,
    pub closing_document_id: i64,
    pub opening_document_id: i64,
    pub net_profit_loss: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CsvExportRequest {
    pub file_path: String,
    pub headers: Vec<String>,
    pub rows: Vec<Vec<String>>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CsvExportResult {
    pub file_path: String,
    pub rows_written: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateCheckResult {
    pub current_version: String,
    pub latest_version: String,
    pub release_tag: String,
    pub release_name: String,
    pub release_notes: String,
    pub published_at: Option<String>,
    pub update_available: bool,
    pub asset_name: Option<String>,
    pub asset_size: Option<u64>,
    pub asset_api_url: Option<String>,
    pub asset_browser_url: Option<String>,
}
