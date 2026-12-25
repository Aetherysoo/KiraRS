use crate::db::open_connection;
use crate::error::{AppError, AppResult};
use crate::models::{
    Account, AccountInput, AllocationRecord, AllocationRequest, AllocationResult, CompanyProfile,
    CompanyProfileInput, CompanySession, CsvExportRequest, CsvExportResult, DocSequence,
    DocSequenceInput, DocumentFilter, DocumentRecord, DocumentSummary, FiscalYear,
    FiscalYearInput, ImportCommitResult, ImportPreview, OpenItem, Party, PartyInput, ReportFilter,
    ReportResult, UpdateCheckResult, YearCloseCommitRequest, YearCloseCommitResult,
    YearClosePreview,
};
use crate::service::{csv_export, dbf_import, knockoff, masters, posting, reports, updater, yearend};
use rusqlite::Connection;
use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Mutex;
use tauri::State;

pub struct AppState {
    sessions: Mutex<HashMap<String, PathBuf>>,
    next_id: AtomicU64,
}

impl Default for AppState {
    fn default() -> Self {
        Self {
            sessions: Mutex::new(HashMap::new()),
            next_id: AtomicU64::new(1),
        }
    }
}

impl AppState {
    fn register_session(&self, db_path: PathBuf) -> String {
        let id = self.next_id.fetch_add(1, Ordering::Relaxed);
        let session_id = format!("sess-{}", id);
        if let Ok(mut map) = self.sessions.lock() {
            map.insert(session_id.clone(), db_path);
        }
        session_id
    }

    fn open_session_conn(&self, session_id: &str) -> AppResult<Connection> {
        let path = {
            let map = self
                .sessions
                .lock()
                .map_err(|_| AppError::Internal("Session lock poisoned".into()))?;
            map.get(session_id).cloned()
        }
        .ok_or_else(|| AppError::NotFound(format!("Invalid company session '{}'", session_id)))?;
        open_connection(&path)
    }

    fn remove_session(&self, session_id: &str) -> AppResult<PathBuf> {
        let mut map = self
            .sessions
            .lock()
            .map_err(|_| AppError::Internal("Session lock poisoned".into()))?;
        map.remove(session_id)
            .ok_or_else(|| AppError::NotFound(format!("Invalid company session '{}'", session_id)))
    }
}

#[tauri::command]
pub fn company_create(
    state: State<'_, AppState>,
    db_path: String,
    profile: CompanyProfileInput,
    fy_start: String,
    fy_end: String,
) -> AppResult<CompanySession> {
    let path = PathBuf::from(&db_path);
    let conn = open_connection(&path)?;
    let (saved_profile, fy) = masters::init_company(&conn, &profile, &fy_start, &fy_end)?;
    let session_id = state.register_session(path);
    Ok(CompanySession {
        session_id,
        db_path,
        profile: saved_profile,
        active_fiscal_year: Some(fy),
    })
}

#[tauri::command]
pub fn company_open(state: State<'_, AppState>, db_path: String) -> AppResult<CompanySession> {
    let path = PathBuf::from(&db_path);
    if !path.exists() {
        return Err(AppError::NotFound(format!("Database file not found: {}", db_path)));
    }
    let conn = open_connection(&path)?;
    let profile = masters::get_company_profile(&conn)?;
    let fys = masters::list_fiscal_years(&conn)?;
    let active_fy = fys.iter().find(|f| !f.closed).cloned().or_else(|| fys.into_iter().next());
    let session_id = state.register_session(path);
    Ok(CompanySession {
        session_id,
        db_path,
        profile,
        active_fiscal_year: active_fy,
    })
}

#[tauri::command]
pub fn company_save_profile(
    state: State<'_, AppState>,
    session_id: String,
    profile: CompanyProfileInput,
) -> AppResult<CompanyProfile> {
    let conn = state.open_session_conn(&session_id)?;
    masters::save_company_profile(&conn, &profile)
}

#[tauri::command]
pub fn company_delete(state: State<'_, AppState>, session_id: String) -> AppResult<String> {
    let path = state.remove_session(&session_id)?;
    let path_str = path.to_string_lossy().to_string();
    if path.exists() {
        std::fs::remove_file(&path)?;
    }
    for suffix in ["-wal", "-shm", "-journal"] {
        let sidecar = PathBuf::from(format!("{}{}", path_str, suffix));
        if sidecar.exists() {
            let _ = std::fs::remove_file(&sidecar);
        }
    }
    Ok(path_str)
}

#[tauri::command]
pub fn fiscal_year_list(state: State<'_, AppState>, session_id: String) -> AppResult<Vec<FiscalYear>> {
    let conn = state.open_session_conn(&session_id)?;
    masters::list_fiscal_years(&conn)
}

#[tauri::command]
pub fn fiscal_year_save(
    state: State<'_, AppState>,
    session_id: String,
    input: FiscalYearInput,
) -> AppResult<FiscalYear> {
    let conn = state.open_session_conn(&session_id)?;
    masters::save_fiscal_year(&conn, &input)
}

#[tauri::command]
pub fn doc_sequence_list(
    state: State<'_, AppState>,
    session_id: String,
) -> AppResult<Vec<DocSequence>> {
    let conn = state.open_session_conn(&session_id)?;
    masters::list_doc_sequences(&conn)
}

#[tauri::command]
pub fn doc_sequence_save(
    state: State<'_, AppState>,
    session_id: String,
    input: DocSequenceInput,
) -> AppResult<DocSequence> {
    let conn = state.open_session_conn(&session_id)?;
    masters::save_doc_sequence(&conn, &input)
}

#[tauri::command]
pub fn account_list(state: State<'_, AppState>, session_id: String) -> AppResult<Vec<Account>> {
    let conn = state.open_session_conn(&session_id)?;
    masters::list_accounts(&conn)
}

#[tauri::command]
pub fn account_save(
    state: State<'_, AppState>,
    session_id: String,
    input: AccountInput,
) -> AppResult<Account> {
    let conn = state.open_session_conn(&session_id)?;
    masters::save_account(&conn, &input)
}

#[tauri::command]
pub fn account_delete(state: State<'_, AppState>, session_id: String, id: i64) -> AppResult<()> {
    let conn = state.open_session_conn(&session_id)?;
    masters::delete_account(&conn, id)
}

#[tauri::command]
pub fn party_list(state: State<'_, AppState>, session_id: String) -> AppResult<Vec<Party>> {
    let conn = state.open_session_conn(&session_id)?;
    masters::list_parties(&conn)
}

#[tauri::command]
pub fn party_save(
    state: State<'_, AppState>,
    session_id: String,
    input: PartyInput,
) -> AppResult<Party> {
    let conn = state.open_session_conn(&session_id)?;
    masters::save_party(&conn, &input)
}

#[tauri::command]
pub fn party_delete(state: State<'_, AppState>, session_id: String, id: i64) -> AppResult<()> {
    let conn = state.open_session_conn(&session_id)?;
    masters::delete_party(&conn, id)
}

#[tauri::command]
pub fn document_list(
    state: State<'_, AppState>,
    session_id: String,
    filter: DocumentFilter,
) -> AppResult<Vec<DocumentSummary>> {
    let conn = state.open_session_conn(&session_id)?;
    posting::list_documents(&conn, &filter)
}

#[tauri::command]
pub fn document_get(
    state: State<'_, AppState>,
    session_id: String,
    id: i64,
) -> AppResult<DocumentRecord> {
    let conn = state.open_session_conn(&session_id)?;
    posting::get_document(&conn, id)
}

#[tauri::command]
pub fn document_save(
    state: State<'_, AppState>,
    session_id: String,
    doc: DocumentRecord,
) -> AppResult<DocumentRecord> {
    let mut conn = state.open_session_conn(&session_id)?;
    posting::save_draft_document(&mut conn, &doc)
}

#[tauri::command]
pub fn document_post(
    state: State<'_, AppState>,
    session_id: String,
    id: i64,
) -> AppResult<DocumentRecord> {
    let mut conn = state.open_session_conn(&session_id)?;
    posting::post_document(&mut conn, id)
}

#[tauri::command]
pub fn document_reverse(
    state: State<'_, AppState>,
    session_id: String,
    id: i64,
    reversal_date: String,
    reason: String,
) -> AppResult<DocumentRecord> {
    let mut conn = state.open_session_conn(&session_id)?;
    posting::reverse_document(&mut conn, id, &reversal_date, &reason)
}

#[tauri::command]
pub fn document_delete(state: State<'_, AppState>, session_id: String, id: i64) -> AppResult<()> {
    let mut conn = state.open_session_conn(&session_id)?;
    posting::delete_draft_document(&mut conn, id)
}

#[tauri::command]
pub fn import_preview(
    state: State<'_, AppState>,
    session_id: String,
    source_dir: String,
) -> AppResult<ImportPreview> {
    let conn = state.open_session_conn(&session_id)?;
    dbf_import::preview_wkacc_import(&conn, &source_dir)
}

#[tauri::command]
pub fn import_commit(
    state: State<'_, AppState>,
    session_id: String,
    source_dir: String,
) -> AppResult<ImportCommitResult> {
    let mut conn = state.open_session_conn(&session_id)?;
    dbf_import::commit_wkacc_import(&mut conn, &source_dir)
}

#[tauri::command]
pub fn report_run(
    state: State<'_, AppState>,
    session_id: String,
    filter: ReportFilter,
) -> AppResult<ReportResult> {
    let conn = state.open_session_conn(&session_id)?;
    reports::run_report(&conn, &filter)
}

#[tauri::command]
pub fn open_item_list(
    state: State<'_, AppState>,
    session_id: String,
    party_id: Option<i64>,
    side: Option<String>,
) -> AppResult<Vec<OpenItem>> {
    let conn = state.open_session_conn(&session_id)?;
    knockoff::list_open_items(&conn, party_id, side.as_deref())
}

#[tauri::command]
pub fn allocation_apply(
    state: State<'_, AppState>,
    session_id: String,
    req: AllocationRequest,
) -> AppResult<AllocationResult> {
    let mut conn = state.open_session_conn(&session_id)?;
    knockoff::apply_allocations(&mut conn, &req)
}

#[tauri::command]
pub fn allocation_list(
    state: State<'_, AppState>,
    session_id: String,
    party_id: Option<i64>,
    side: Option<String>,
) -> AppResult<Vec<AllocationRecord>> {
    let conn = state.open_session_conn(&session_id)?;
    knockoff::list_allocations(&conn, party_id, side.as_deref())
}

#[tauri::command]
pub fn allocation_unknock(
    state: State<'_, AppState>,
    session_id: String,
    allocation_id: i64,
) -> AppResult<()> {
    let mut conn = state.open_session_conn(&session_id)?;
    knockoff::unknock_allocation(&mut conn, allocation_id)
}

#[tauri::command]
pub fn year_close_preview(
    state: State<'_, AppState>,
    session_id: String,
    fiscal_year_id: i64,
) -> AppResult<YearClosePreview> {
    let conn = state.open_session_conn(&session_id)?;
    yearend::preview_year_close(&conn, fiscal_year_id)
}

#[tauri::command]
pub fn year_close_commit(
    state: State<'_, AppState>,
    session_id: String,
    req: YearCloseCommitRequest,
) -> AppResult<YearCloseCommitResult> {
    let mut conn = state.open_session_conn(&session_id)?;
    yearend::commit_year_close(&mut conn, &req)
}

#[tauri::command]
pub fn csv_export(req: CsvExportRequest) -> AppResult<CsvExportResult> {
    csv_export::export_csv(&req)
}

#[tauri::command]
pub fn file_write_bytes(file_path: String, bytes: Vec<u8>) -> AppResult<String> {
    std::fs::write(&file_path, &bytes)?;
    Ok(file_path)
}

#[tauri::command]
pub fn app_get_version() -> String {
    updater::CURRENT_APP_VERSION.to_string()
}

#[tauri::command]
pub fn app_check_update(repo: String, token: Option<String>) -> AppResult<UpdateCheckResult> {
    updater::check_github_update(&repo, token.as_deref())
}

#[tauri::command]
pub fn app_install_update(
    app: tauri::AppHandle,
    asset_api_url: String,
    asset_browser_url: Option<String>,
    token: Option<String>,
) -> AppResult<String> {
    let msg = updater::install_github_update(
        &asset_api_url,
        asset_browser_url.as_deref(),
        token.as_deref(),
    )?;
    // Exit cleanly so the detached PowerShell helper can swap account.exe and relaunch
    let handle = app.clone();
    std::thread::spawn(move || {
        std::thread::sleep(std::time::Duration::from_millis(350));
        handle.exit(0);
    });
    Ok(msg)
}
