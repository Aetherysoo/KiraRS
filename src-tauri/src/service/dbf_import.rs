use crate::error::{AppError, AppResult};
use crate::models::{ImportCommitResult, ImportException, ImportPreview};
use crate::money::{checked_add, format_sen, parse_sen};
use crate::service::masters::{check_fiscal_year_overlap, ensure_default_sequences, record_audit};
use chrono::Utc;
use rusqlite::{params, Connection, OptionalExtension};
use std::collections::{BTreeMap, HashMap, HashSet};
use std::fs;
use std::path::Path;

#[derive(Debug, Clone)]
struct DbfField {
    name: String,
    offset: usize,
    len: usize,
}

#[derive(Debug, Clone)]
struct DbfRow {
    fields: HashMap<String, String>,
}

impl DbfRow {
    fn get(&self, key: &str) -> &str {
        self.fields.get(key).map(|s| s.as_str()).unwrap_or("")
    }
}

/// Byte-exact DBF reader: respects 0x2A deletion flags and keeps numeric fields as exact strings (zero f64).
fn read_dbf(path: &Path) -> AppResult<Vec<DbfRow>> {
    if !path.exists() {
        return Err(AppError::NotFound(format!(
            "DBF file not found: {}",
            path.display()
        )));
    }
    let data = fs::read(path)?;
    if data.len() < 32 {
        return Err(AppError::validation("INVALID_DBF", "DBF file too small"));
    }
    let num_records = u32::from_le_bytes([data[4], data[5], data[6], data[7]]) as usize;
    let hdr_len = u16::from_le_bytes([data[8], data[9]]) as usize;
    let rec_len = u16::from_le_bytes([data[10], data[11]]) as usize;

    let mut fields = Vec::new();
    let mut off = 32usize;
    let mut field_off = 1usize; // byte 0 is deletion flag
    while off + 32 <= data.len() && off < hdr_len.saturating_sub(1) && data[off] != 0x0D {
        let raw_name = &data[off..off + 11];
        let name_end = raw_name.iter().position(|&b| b == 0).unwrap_or(11);
        let name = String::from_utf8_lossy(&raw_name[..name_end])
            .trim()
            .to_uppercase();
        let len = data[off + 16] as usize;
        fields.push(DbfField {
            name,
            offset: field_off,
            len,
        });
        field_off += len;
        off += 32;
    }

    let mut rows = Vec::with_capacity(num_records);
    for i in 0..num_records {
        let base = hdr_len + i * rec_len;
        if base + rec_len > data.len() {
            break;
        }
        // 0x2A ('*') marks a deleted xBase record
        if data[base] == 0x2A {
            continue;
        }
        let mut map = HashMap::with_capacity(fields.len());
        for f in &fields {
            if base + f.offset + f.len <= data.len() {
                let slice = &data[base + f.offset..base + f.offset + f.len];
                // Decode CP1252/Latin-1 cleanly without panicking on non-UTF8 bytes
                let s: String = slice.iter().map(|&b| b as char).collect();
                map.insert(f.name.clone(), s.trim().to_string());
            }
        }
        rows.push(DbfRow { fields: map });
    }
    Ok(rows)
}

fn find_file_ci(dir: &Path, target_name: &str) -> Option<std::path::PathBuf> {
    let target_lower = target_name.to_lowercase();
    let entries = fs::read_dir(dir).ok()?;
    for entry in entries.flatten() {
        let name = entry.file_name().to_string_lossy().to_lowercase();
        if name == target_lower {
            return Some(entry.path());
        }
    }
    None
}

fn parse_dbf_date(raw: &str) -> Option<String> {
    let s = raw.trim();
    if s.len() == 8 && s.chars().all(|c| c.is_ascii_digit()) {
        Some(format!("{}-{}-{}", &s[0..4], &s[4..6], &s[6..8]))
    } else {
        None
    }
}

fn format_acct_code(no: &str, sub: &str) -> String {
    let n = no.trim().to_uppercase();
    let s = if sub.trim().is_empty() {
        "00".to_string()
    } else {
        sub.trim().to_uppercase()
    };
    format!("{}-{}", n, s)
}

fn infer_doc_kind(doc_ref: &str) -> &'static str {
    let u = doc_ref.trim().to_uppercase();
    if u == "BF" {
        "BF"
    } else if u.starts_with("PV") {
        "PV"
    } else if u.starts_with("RV") {
        "RV"
    } else if u.starts_with("JV") {
        "JV"
    } else if u.starts_with("BC") {
        "CB"
    } else if u.starts_with("AR") {
        "SINV"
    } else if u.starts_with("AP") {
        "PINV"
    } else if u.starts_with("DJ") || u.starts_with("DN") {
        "PDN"
    } else if u.starts_with("CN") {
        "SCN"
    } else {
        "JV"
    }
}

struct ParsedAccount {
    code: String,
    name: String,
    statement_type: String,
    account_class: String,
    normal_balance: String,
    group_name: String,
    is_control_ar: bool,
    is_control_ap: bool,
    is_cash_bank: bool,
    opening_balance_sen: i64,
    cached_ytd_sen: i64,
    sort_order: i64,
}

struct ParsedParty {
    code: String,
    name: String,
    address: String,
    contact: String,
    phone: String,
    email: String,
    credit_limit_sen: i64,
    terms: i64,
}

struct ParsedLine {
    account_code: String,
    party_code: Option<String>,
    description: String,
    debit_sen: i64,
    credit_sen: i64,
    date: String,
    source_id: String,
}

struct ParsedDocument {
    kind: String,
    ref_no: String,
    date: String,
    payee_or_payer: String,
    description: String,
    reconstructed_header: bool,
    total_sen: i64,
    lines: Vec<ParsedLine>,
}

struct ParsedOpenItem {
    party_code: String,
    doc_ref: String,
    doc_kind: String,
    doc_date: String,
    side: String,
    amount_sen: i64,
}

struct ParsedBundle {
    source_key: String,
    company_name: String,
    address1: String,
    address2: String,
    address3: String,
    fiscal_start: String,
    fiscal_end: String,
    accounts: Vec<ParsedAccount>,
    parties: Vec<ParsedParty>,
    documents: Vec<ParsedDocument>,
    open_items: Vec<ParsedOpenItem>,
    exceptions: Vec<ImportException>,
    fy_gross_debit_sen: i64,
    fy_gross_credit_sen: i64,
}

fn parse_wkacc_dir(dir: &Path) -> AppResult<ParsedBundle> {
    let cofile_path = find_file_ci(dir, "COFILE.DBF")
        .ok_or_else(|| AppError::NotFound("COFILE.DBF not found in source directory".into()))?;
    let acct_path = find_file_ci(dir, "ACCT.DBF")
        .ok_or_else(|| AppError::NotFound("ACCT.DBF not found in source directory".into()))?;
    let glfile_path = find_file_ci(dir, "glfile.DBF")
        .ok_or_else(|| AppError::NotFound("glfile.DBF not found in source directory".into()))?;

    let co_rows = read_dbf(&cofile_path)?;
    let co = co_rows
        .first()
        .ok_or_else(|| AppError::validation("EMPTY_COFILE", "COFILE.DBF has no active rows"))?;

    let company_name = co.get("CO_NAME").to_string();
    let address1 = co.get("CO_ADD1").to_string();
    let address2 = co.get("CO_ADD2").to_string();
    let address3 = co.get("CO_ADD3").to_string();
    let fiscal_start = parse_dbf_date(co.get("S_DATE")).unwrap_or_else(|| "2025-01-01".into());
    let fiscal_end = parse_dbf_date(co.get("E_DATE")).unwrap_or_else(|| "2025-12-31".into());

    let dir_name = dir
        .file_name()
        .map(|s| s.to_string_lossy().to_lowercase())
        .unwrap_or_else(|| "wkacc".into());
    let source_key = format!("wkacc:{}:{}:{}", dir_name, company_name, fiscal_start);

    // Read glref (optional headers)
    let mut glref_map: HashMap<String, DbfRow> = HashMap::new();
    if let Some(p) = find_file_ci(dir, "glref.DBF") {
        for r in read_dbf(&p)? {
            let doc = r.get("GL_DOC").to_string();
            if !doc.is_empty() {
                glref_map.insert(doc, r);
            }
        }
    }

    // Read glfile first so we know every account code actually used in GL
    let gl_rows = read_dbf(&glfile_path)?;
    let mut used_accounts: HashSet<String> = HashSet::new();
    for r in &gl_rows {
        let code = format_acct_code(r.get("GL_NO"), r.get("GL_SUB"));
        if !r.get("GL_NO").is_empty() {
            used_accounts.insert(code);
        }
    }

    // Parse ACCT.DBF (separate formatting rows from posting accounts)
    let layout_types: HashSet<&str> = [
        "HD", "UL", "AT", "GH", "SP", "DL", "BT", "PL", "PS", "NP",
    ]
    .into_iter()
    .collect();

    let acct_rows = read_dbf(&acct_path)?;
    let mut accounts = Vec::new();
    let mut seen_acct_codes: HashSet<String> = HashSet::new();
    let mut current_group = String::new();

    for (idx, r) in acct_rows.iter().enumerate() {
        let acc_type = r.get("ACC_TYPE").to_uppercase();
        let acc_des = r.get("ACC_DES");
        if (acc_type == "HD" || acc_type == "GH") && !acc_des.is_empty() {
            current_group = acc_des.to_string();
        }
        let code = format_acct_code(r.get("ACC_NO"), r.get("ACC_SUB"));
        if r.get("ACC_NO").is_empty() {
            continue;
        }
        let is_layout = layout_types.contains(acc_type.as_str());
        if is_layout && !used_accounts.contains(&code) {
            continue;
        }
        if !seen_acct_codes.insert(code.clone()) {
            continue;
        }
        let pb = r.get("ACC_PB").to_uppercase();
        let cd = r.get("ACC_CD").to_uppercase();
        let sc = r.get("ACC_SC").to_uppercase();
        let statement_type = if pb == "P" { "PL" } else { "BS" }.to_string();
        let normal_balance = if cd == "C" { "CR" } else { "DR" }.to_string();
        let name_upper = acc_des.to_uppercase();
        let group_upper = current_group.to_uppercase();
        let account_class = if statement_type == "PL" {
            if normal_balance == "CR" {
                "REVENUE"
            } else {
                "EXPENSE"
            }
        } else if normal_balance == "DR" {
            "ASSET"
        } else if name_upper.contains("CAPITAL")
            || name_upper.contains("EQUITY")
            || name_upper.contains("RESERVE")
            || name_upper.contains("RETAINED")
            || name_upper.contains("PROFIT")
            || group_upper.contains("EQUITY")
            || group_upper.contains("CAPITAL")
        {
            "EQUITY"
        } else {
            "LIABILITY"
        }
        .to_string();

        let is_control_ar = sc == "TR" && normal_balance == "DR";
        let is_control_ap = sc == "TR" && normal_balance == "CR";
        let is_cash_bank =
            name_upper.contains("BANK") || name_upper.contains("CASH") || group_upper.contains("BANK");

        let opening_balance_sen = parse_sen(r.get("ACC_BAMT"))?;
        let ydr = parse_sen(r.get("ACC_YDR"))?;
        let ycr = parse_sen(r.get("ACC_YCR"))?;
        let cached_ytd_sen = checked_add(ydr, ycr)?;

        accounts.push(ParsedAccount {
            code,
            name: if acc_des.is_empty() {
                format!("Account {}", r.get("ACC_NO"))
            } else {
                acc_des.to_string()
            },
            statement_type,
            account_class,
            normal_balance,
            group_name: current_group.clone(),
            is_control_ar,
            is_control_ap,
            is_cash_bank,
            opening_balance_sen,
            cached_ytd_sen,
            sort_order: idx as i64,
        });
    }

    // Ensure any account referenced in glfile exists even if omitted from ACCT
    for code in &used_accounts {
        if !seen_acct_codes.contains(code) {
            seen_acct_codes.insert(code.clone());
            accounts.push(ParsedAccount {
                code: code.clone(),
                name: format!("Imported Account {}", code),
                statement_type: "BS".into(),
                account_class: "ASSET".into(),
                normal_balance: "DR".into(),
                group_name: "Imported".into(),
                is_control_ar: false,
                is_control_ap: false,
                is_cash_bank: false,
                opening_balance_sen: 0,
                cached_ytd_sen: 0,
                sort_order: 9999,
            });
        }
    }

    // Parse CUST.DBF
    let mut parties = Vec::new();
    let mut seen_parties: HashSet<String> = HashSet::new();
    if let Some(p) = find_file_ci(dir, "CUST.DBF") {
        for r in read_dbf(&p)? {
            if r.get("CUST_NO").is_empty() {
                continue;
            }
            let code = format_acct_code(r.get("CUST_NO"), r.get("CUST_SUB"));
            if !seen_parties.insert(code.clone()) {
                continue;
            }
            let addr_parts: Vec<&str> = [
                r.get("CUST_ADD1"),
                r.get("CUST_ADD2"),
                r.get("CUST_ADD3"),
                r.get("CUST_ADD4"),
                r.get("CUST_ADD5"),
            ]
            .into_iter()
            .filter(|s| !s.is_empty())
            .collect();
            let credit_limit_sen = parse_sen(r.get("CUST_CRED")).unwrap_or(0);
            let terms = r.get("CUST_TERM").parse::<i64>().unwrap_or(0);
            parties.push(ParsedParty {
                code,
                name: r.get("CUST_NAME").to_string(),
                address: addr_parts.join(", "),
                contact: r.get("CUST_CONT").to_string(),
                phone: r.get("CUST_TEL").to_string(),
                email: r.get("CUST_EMAIL").to_string(),
                credit_limit_sen,
                terms,
            });
        }
    }

    // Group glfile lines by GL_DOC (preserving order)
    let mut grouped: BTreeMap<String, Vec<ParsedLine>> = BTreeMap::new();
    let mut exceptions: Vec<ImportException> = Vec::new();

    for (idx, r) in gl_rows.iter().enumerate() {
        let doc_ref = r.get("GL_DOC").to_string();
        if doc_ref.is_empty() {
            continue;
        }
        let date = parse_dbf_date(r.get("GL_DATE")).unwrap_or_else(|| fiscal_start.clone());
        let acct_code = format_acct_code(r.get("GL_NO"), r.get("GL_SUB"));
        let amt = parse_sen(r.get("GL_AMT"))?;
        let (debit_sen, credit_sen) = if amt >= 0 { (amt, 0) } else { (0, amt.abs()) };
        let party_code = if !r.get("GL_CUST1").is_empty() {
            Some(format_acct_code(r.get("GL_CUST1"), r.get("GL_CUST2")))
        } else {
            None
        };
        let desc_parts: Vec<&str> = [r.get("GL_REF"), r.get("GL_REF2"), r.get("GL_REF3")]
            .into_iter()
            .filter(|s| !s.is_empty())
            .collect();

        grouped.entry(doc_ref.clone()).or_default().push(ParsedLine {
            account_code: acct_code,
            party_code,
            description: desc_parts.join(" "),
            debit_sen,
            credit_sen,
            date,
            source_id: format!("glfile:{}", idx + 1),
        });
    }

    let mut documents = Vec::new();
    let mut fy_gross_debit_sen: i64 = 0;
    let mut fy_gross_credit_sen: i64 = 0;
    let mut fy_acct_net_sen: HashMap<String, i64> = HashMap::new();

    for (doc_ref, lines) in grouped {
        let mut sum_dr: i64 = 0;
        let mut sum_cr: i64 = 0;
        for l in &lines {
            sum_dr = checked_add(sum_dr, l.debit_sen)?;
            sum_cr = checked_add(sum_cr, l.credit_sen)?;
        }
        if sum_dr != sum_cr {
            exceptions.push(ImportException {
                id: None,
                severity: "QUARANTINE".into(),
                category: "UNBALANCED_DOCUMENT".into(),
                source_id: doc_ref.clone(),
                message: format!(
                    "Quarantined unbalanced legacy document {}: Debit RM{} != Credit RM{} (not posted)",
                    doc_ref,
                    format_sen(sum_dr),
                    format_sen(sum_cr)
                ),
            });
            continue;
        }

        let header = glref_map.get(&doc_ref);
        let reconstructed_header = header.is_none() && doc_ref != "BF";
        if reconstructed_header {
            exceptions.push(ImportException {
                id: None,
                severity: "WARNING".into(),
                category: "RECONSTRUCTED_HEADER".into(),
                source_id: doc_ref.clone(),
                message: format!(
                    "Legacy document {} had no header in glref.DBF; preserved balanced lines with reconstructed header",
                    doc_ref
                ),
            });
        }

        let date = header
            .and_then(|h| parse_dbf_date(h.get("GL_DATE")))
            .unwrap_or_else(|| lines[0].date.clone());
        let payee = header
            .map(|h| h.get("GL_PAYEE").to_string())
            .unwrap_or_default();
        let desc = header
            .map(|h| {
                [h.get("GL_DES1"), h.get("GL_DES2"), h.get("GL_DES3")]
                    .into_iter()
                    .filter(|s| !s.is_empty())
                    .collect::<Vec<_>>()
                    .join(" ")
            })
            .filter(|s| !s.is_empty())
            .unwrap_or_else(|| {
                if doc_ref == "BF" {
                    "Opening Balance Brought Forward".to_string()
                } else {
                    lines[0].description.clone()
                }
            });

        // Track FY totals (date <= fiscal_end)
        if date <= fiscal_end {
            fy_gross_debit_sen = checked_add(fy_gross_debit_sen, sum_dr)?;
            fy_gross_credit_sen = checked_add(fy_gross_credit_sen, sum_cr)?;
            for l in &lines {
                let entry = fy_acct_net_sen.entry(l.account_code.clone()).or_insert(0);
                *entry = checked_add(*entry, l.debit_sen - l.credit_sen)?;
            }
        }

        documents.push(ParsedDocument {
            kind: infer_doc_kind(&doc_ref).to_string(),
            ref_no: doc_ref,
            date,
            payee_or_payer: payee,
            description: desc,
            reconstructed_header,
            total_sen: sum_dr,
            lines,
        });
    }

    // Check cached ACCT.DBF (ACC_YDR + ACC_YCR) vs aggregated FY GL lines
    for acct in &accounts {
        let gl_net = *fy_acct_net_sen.get(&acct.code).unwrap_or(&0);
        if acct.cached_ytd_sen != 0 && acct.cached_ytd_sen != gl_net {
            exceptions.push(ImportException {
                id: None,
                severity: "WARNING".into(),
                category: "ACCT_CACHE_RECONCILIATION".into(),
                source_id: acct.code.clone(),
                message: format!(
                    "Account {} ({}) cached ACCT.DBF YTD RM{} differs from aggregated GL RM{}",
                    acct.code,
                    acct.name,
                    format_sen(acct.cached_ytd_sen),
                    format_sen(gl_net)
                ),
            });
        }
    }

    // Parse plopen.DBF
    let mut open_items = Vec::new();
    if let Some(p) = find_file_ci(dir, "plopen.DBF") {
        for r in read_dbf(&p)? {
            if r.get("CUST_NO").is_empty() {
                continue;
            }
            let party_code = format_acct_code(r.get("CUST_NO"), r.get("CUST_SUB"));
            let amt = parse_sen(r.get("DOC_AMT")).unwrap_or(0);
            if amt == 0 {
                continue;
            }
            let doc_ref = r.get("DOC_NO").to_string();
            let doc_date = parse_dbf_date(r.get("DOC_DATE")).unwrap_or_else(|| fiscal_start.clone());
            let side = if amt >= 0 { "AR" } else { "AP" }.to_string();
            open_items.push(ParsedOpenItem {
                party_code,
                doc_kind: infer_doc_kind(&doc_ref).to_string(),
                doc_ref,
                doc_date,
                side,
                amount_sen: amt.abs(),
            });
        }
    }

    Ok(ParsedBundle {
        source_key,
        company_name,
        address1,
        address2,
        address3,
        fiscal_start,
        fiscal_end,
        accounts,
        parties,
        documents,
        open_items,
        exceptions,
        fy_gross_debit_sen,
        fy_gross_credit_sen,
    })
}

pub fn preview_wkacc_import(conn: &Connection, source_dir: &str) -> AppResult<ImportPreview> {
    let dir = Path::new(source_dir);
    let bundle = parse_wkacc_dir(dir)?;
    let already_imported: bool = conn
        .query_row(
            "SELECT 1 FROM import_batches WHERE source_key = ?1 LIMIT 1",
            params![bundle.source_key],
            |_| Ok(true),
        )
        .optional()?
        .unwrap_or(false);

    let lines_count: usize = bundle.documents.iter().map(|d| d.lines.len()).sum();

    Ok(ImportPreview {
        source_dir: source_dir.to_string(),
        source_key: bundle.source_key,
        already_imported,
        company_name: bundle.company_name,
        fiscal_start: bundle.fiscal_start,
        fiscal_end: bundle.fiscal_end,
        accounts_count: bundle.accounts.len(),
        parties_count: bundle.parties.len(),
        documents_count: bundle.documents.len(),
        lines_count,
        open_items_count: bundle.open_items.len(),
        gross_debit: format_sen(bundle.fy_gross_debit_sen),
        gross_credit: format_sen(bundle.fy_gross_credit_sen),
        exceptions: bundle.exceptions,
    })
}

pub fn commit_wkacc_import(conn: &mut Connection, source_dir: &str) -> AppResult<ImportCommitResult> {
    let dir = Path::new(source_dir);
    let bundle = parse_wkacc_dir(dir)?;

    let tx = conn.transaction()?;
    let exists: Option<i64> = tx
        .query_row(
            "SELECT id FROM import_batches WHERE source_key = ?1",
            params![bundle.source_key],
            |r| r.get(0),
        )
        .optional()?;
    if exists.is_some() {
        return Err(AppError::Conflict(format!(
            "Source '{}' has already been imported",
            bundle.source_key
        )));
    }

    ensure_default_sequences(&tx)?;

    // Upsert company profile
    tx.execute(
        "INSERT INTO company_profile (id, name, reg_no, address1, address2, address3, phone, email, base_currency, source_id)
         VALUES (1, ?1, '', ?2, ?3, ?4, '', '', 'MYR', ?5)
         ON CONFLICT(id) DO UPDATE SET
            name = excluded.name,
            address1 = excluded.address1,
            address2 = excluded.address2,
            address3 = excluded.address3,
            source_id = excluded.source_id",
        params![
            bundle.company_name,
            bundle.address1,
            bundle.address2,
            bundle.address3,
            bundle.source_key
        ],
    )?;

    // Ensure primary fiscal year & any additional calendar years found in documents
    let mut fy_by_range: HashMap<(String, String), i64> = HashMap::new();
    let ensure_fy = |tx: &rusqlite::Transaction,
                     start: &str,
                     end: &str,
                     map: &mut HashMap<(String, String), i64>|
     -> AppResult<i64> {
        let range_key = (start.to_string(), end.to_string());
        if let Some(&id) = map.get(&range_key) {
            return Ok(id);
        }
        let existing: Option<i64> = tx
            .query_row(
                "SELECT id FROM fiscal_years WHERE start_date = ?1 AND end_date = ?2 LIMIT 1",
                params![start, end],
                |r| r.get(0),
            )
            .optional()?;
        let id = if let Some(id) = existing {
            id
        } else {
            check_fiscal_year_overlap(tx, None, start, end)?;
            tx.execute(
                "INSERT INTO fiscal_years (label, start_date, end_date, closed) VALUES (?1, ?2, ?3, 0)",
                params![format!("FY{}", &start[..4]), start, end],
            )?;
            tx.last_insert_rowid()
        };
        map.insert(range_key, id);
        Ok(id)
    };

    let primary_fy_id = ensure_fy(&tx, &bundle.fiscal_start, &bundle.fiscal_end, &mut fy_by_range)?;

    // Insert accounts
    let mut acct_id_map: HashMap<String, i64> = HashMap::new();
    for a in &bundle.accounts {
        tx.execute(
            "INSERT OR IGNORE INTO accounts (code, name, statement_type, account_class, normal_balance,
             group_name, is_control_ar, is_control_ap, is_cash_bank, opening_balance_sen, active, sort_order, source_id)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, 1, ?11, ?12)",
            params![
                a.code,
                a.name,
                a.statement_type,
                a.account_class,
                a.normal_balance,
                a.group_name,
                if a.is_control_ar { 1 } else { 0 },
                if a.is_control_ap { 1 } else { 0 },
                if a.is_cash_bank { 1 } else { 0 },
                a.opening_balance_sen,
                a.sort_order,
                a.code
            ],
        )?;
        let id: i64 = tx.query_row(
            "SELECT id FROM accounts WHERE code = ?1",
            params![a.code],
            |r| r.get(0),
        )?;
        acct_id_map.insert(a.code.clone(), id);
    }

    // Insert parties
    let mut party_id_map: HashMap<String, i64> = HashMap::new();
    for p in &bundle.parties {
        tx.execute(
            "INSERT OR IGNORE INTO parties (code, name, kind, address, contact_person, phone, email,
             credit_limit_sen, payment_terms_days, active, source_id)
             VALUES (?1, ?2, 'BOTH', ?3, ?4, ?5, ?6, ?7, ?8, 1, ?9)",
            params![
                p.code,
                p.name,
                p.address,
                p.contact,
                p.phone,
                p.email,
                p.credit_limit_sen,
                p.terms,
                p.code
            ],
        )?;
        let id: i64 = tx.query_row(
            "SELECT id FROM parties WHERE code = ?1",
            params![p.code],
            |r| r.get(0),
        )?;
        party_id_map.insert(p.code.clone(), id);
    }

    // Insert documents & journal_lines
    let now = Utc::now().to_rfc3339();
    let mut docs_imported = 0usize;
    let mut lines_imported = 0usize;

    for doc in &bundle.documents {
        let in_closed_fy: bool = tx
            .query_row(
                "SELECT 1 FROM fiscal_years WHERE ?1 BETWEEN start_date AND end_date AND closed = 1 LIMIT 1",
                params![doc.date],
                |_| Ok(true),
            )
            .optional()?
            .unwrap_or(false);
        if in_closed_fy {
            return Err(AppError::Conflict(format!(
                "Cannot import document {} ({}) into a closed fiscal year",
                doc.ref_no, doc.date
            )));
        }

        let doc_yr = &doc.date[..4];
        let fy_id = if doc.kind == "BF" {
            primary_fy_id
        } else if doc.date >= bundle.fiscal_start && doc.date <= bundle.fiscal_end {
            primary_fy_id
        } else {
            ensure_fy(
                &tx,
                &format!("{}-01-01", doc_yr),
                &format!("{}-12-31", doc_yr),
                &mut fy_by_range,
            )?
        };

        tx.execute(
            "INSERT INTO documents (kind, ref_no, date, fiscal_year_id, payee_or_payer, reference,
             description, total_amount_sen, status, reconstructed_header, source_id, created_at, posted_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, 'POSTED', ?9, ?10, ?11, ?11)",
            params![
                doc.kind,
                doc.ref_no,
                doc.date,
                fy_id,
                doc.payee_or_payer,
                doc.ref_no,
                doc.description,
                doc.total_sen,
                if doc.reconstructed_header { 1 } else { 0 },
                doc.ref_no,
                now
            ],
        )?;
        let doc_id = tx.last_insert_rowid();
        docs_imported += 1;

        for (idx, l) in doc.lines.iter().enumerate() {
            let acct_id = *acct_id_map.get(&l.account_code).ok_or_else(|| {
                AppError::Internal(format!("Missing account {}", l.account_code))
            })?;
            let party_id = l
                .party_code
                .as_ref()
                .and_then(|c| party_id_map.get(c).copied());
            tx.execute(
                "INSERT INTO journal_lines (document_id, line_no, account_id, party_id, description, debit_sen, credit_sen, source_id)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
                params![
                    doc_id,
                    (idx + 1) as i64,
                    acct_id,
                    party_id,
                    l.description,
                    l.debit_sen,
                    l.credit_sen,
                    l.source_id
                ],
            )?;
            lines_imported += 1;
        }
    }

    // Insert open items
    let mut open_items_imported = 0usize;
    for oi in &bundle.open_items {
        let party_id = if let Some(&pid) = party_id_map.get(&oi.party_code) {
            pid
        } else {
            tx.execute(
                "INSERT INTO parties (code, name, kind, active, source_id) VALUES (?1, ?2, 'BOTH', 1, ?1)",
                params![oi.party_code, format!("Imported Party {}", oi.party_code)],
            )?;
            let pid = tx.last_insert_rowid();
            party_id_map.insert(oi.party_code.clone(), pid);
            pid
        };
        tx.execute(
            "INSERT INTO open_items (doc_ref, doc_kind, doc_date, party_id, side, original_amount_sen, allocated_amount_sen, source_id)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, 0, ?7)",
            params![
                oi.doc_ref,
                oi.doc_kind,
                oi.doc_date,
                party_id,
                oi.side,
                oi.amount_sen,
                format!("plopen:{}:{}", oi.party_code, oi.doc_ref)
            ],
        )?;
        open_items_imported += 1;
    }

    // Record import batch & exceptions
    tx.execute(
        "INSERT INTO import_batches (source_key, source_dir, imported_at, accounts_imported, parties_imported, documents_imported, lines_imported, open_items_imported)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
        params![
            bundle.source_key,
            source_dir,
            now,
            bundle.accounts.len() as i64,
            bundle.parties.len() as i64,
            docs_imported as i64,
            lines_imported as i64,
            open_items_imported as i64
        ],
    )?;
    let batch_id = tx.last_insert_rowid();

    for ex in &bundle.exceptions {
        tx.execute(
            "INSERT INTO import_exceptions (batch_id, severity, category, source_id, message)
             VALUES (?1, ?2, ?3, ?4, ?5)",
            params![batch_id, ex.severity, ex.category, ex.source_id, ex.message],
        )?;
    }

    record_audit(
        &tx,
        "WKACC_IMPORT",
        "import_batches",
        &batch_id.to_string(),
        &format!(
            "Imported {} docs, {} lines, {} exceptions from {}",
            docs_imported,
            lines_imported,
            bundle.exceptions.len(),
            source_dir
        ),
    )?;
    tx.commit()?;

    Ok(ImportCommitResult {
        batch_id,
        accounts_imported: bundle.accounts.len(),
        parties_imported: bundle.parties.len(),
        documents_imported: docs_imported,
        lines_imported,
        open_items_imported,
        exceptions_recorded: bundle.exceptions.len(),
    })
}
