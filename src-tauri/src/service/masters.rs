use crate::error::{AppError, AppResult};
use crate::models::{
    Account, AccountInput, CompanyProfile, CompanyProfileInput, DocSequence, DocSequenceInput,
    FiscalYear, FiscalYearInput, Party, PartyInput,
};
use crate::money::{format_sen, parse_sen};
use chrono::Utc;
use rusqlite::{params, Connection, OptionalExtension};

pub fn ensure_default_sequences(conn: &Connection) -> AppResult<()> {
    let defaults = [
        ("JV", "JV"),
        ("PV", "PV"),
        ("RV", "RV"),
        ("CB", "CB"),
        ("BF", "BF"),
        ("SINV", "INV"),
        ("PINV", "PINV"),
        ("SDN", "SDN"),
        ("SCN", "SCN"),
        ("PDN", "PDN"),
        ("PCN", "PCN"),
    ];
    for (kind, prefix) in defaults {
        conn.execute(
            "INSERT OR IGNORE INTO doc_sequences (kind, prefix, next_number) VALUES (?1, ?2, 1)",
            params![kind, prefix],
        )?;
    }
    Ok(())
}

pub fn init_company(
    conn: &Connection,
    profile: &CompanyProfileInput,
    fy_start: &str,
    fy_end: &str,
) -> AppResult<(CompanyProfile, FiscalYear)> {
    if profile.name.trim().is_empty() {
        return Err(AppError::field_error(
            "VALIDATION_ERROR",
            "Company name is required",
            "name",
            "Must not be empty",
        ));
    }
    ensure_default_sequences(conn)?;
    conn.execute(
        "INSERT OR REPLACE INTO company_profile (id, name, reg_no, address1, address2, address3, phone, email, base_currency)
         VALUES (1, ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
        params![
            profile.name.trim(),
            profile.reg_no.trim(),
            profile.address1.trim(),
            profile.address2.trim(),
            profile.address3.trim(),
            profile.phone.trim(),
            profile.email.trim(),
            if profile.base_currency.trim().is_empty() { "MYR" } else { profile.base_currency.trim() }
        ],
    )?;

    let label = format!("FY{}", &fy_start[..4.min(fy_start.len())]);
    conn.execute(
        "INSERT INTO fiscal_years (label, start_date, end_date, closed) VALUES (?1, ?2, ?3, 0)",
        params![label, fy_start, fy_end],
    )?;
    let fy_id = conn.last_insert_rowid();

    let saved_profile = get_company_profile(conn)?;
    let fy = get_fiscal_year(conn, fy_id)?;
    record_audit(conn, "COMPANY_CREATE", "company_profile", "1", &saved_profile.name)?;
    Ok((saved_profile, fy))
}

pub fn get_company_profile(conn: &Connection) -> AppResult<CompanyProfile> {
    conn.query_row(
        "SELECT id, name, reg_no, address1, address2, address3, phone, email, base_currency, source_id
         FROM company_profile WHERE id = 1",
        [],
        |r| {
            Ok(CompanyProfile {
                id: r.get(0)?,
                name: r.get(1)?,
                reg_no: r.get(2)?,
                address1: r.get(3)?,
                address2: r.get(4)?,
                address3: r.get(5)?,
                phone: r.get(6)?,
                email: r.get(7)?,
                base_currency: r.get(8)?,
                source_id: r.get(9)?,
            })
        },
    )
    .optional()?
    .ok_or_else(|| AppError::NotFound("Company profile not initialized".into()))
}

pub fn save_company_profile(conn: &Connection, input: &CompanyProfileInput) -> AppResult<CompanyProfile> {
    if input.name.trim().is_empty() {
        return Err(AppError::field_error(
            "VALIDATION_ERROR",
            "Company name is required",
            "name",
            "Must not be empty",
        ));
    }
    conn.execute(
        "INSERT INTO company_profile (id, name, reg_no, address1, address2, address3, phone, email, base_currency)
         VALUES (1, ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)
         ON CONFLICT(id) DO UPDATE SET
            name = excluded.name,
            reg_no = excluded.reg_no,
            address1 = excluded.address1,
            address2 = excluded.address2,
            address3 = excluded.address3,
            phone = excluded.phone,
            email = excluded.email,
            base_currency = excluded.base_currency",
        params![
            input.name.trim(),
            input.reg_no.trim(),
            input.address1.trim(),
            input.address2.trim(),
            input.address3.trim(),
            input.phone.trim(),
            input.email.trim(),
            if input.base_currency.trim().is_empty() { "MYR" } else { input.base_currency.trim() }
        ],
    )?;
    get_company_profile(conn)
}

pub fn list_fiscal_years(conn: &Connection) -> AppResult<Vec<FiscalYear>> {
    let mut stmt = conn.prepare(
        "SELECT id, label, start_date, end_date, closed, closed_at, retained_earnings_account_id
         FROM fiscal_years ORDER BY start_date DESC",
    )?;
    let rows = stmt.query_map([], |r| {
        Ok(FiscalYear {
            id: r.get(0)?,
            label: r.get(1)?,
            start_date: r.get(2)?,
            end_date: r.get(3)?,
            closed: r.get::<_, i64>(4)? != 0,
            closed_at: r.get(5)?,
            retained_earnings_account_id: r.get(6)?,
        })
    })?;
    let mut out = Vec::new();
    for r in rows {
        out.push(r?);
    }
    Ok(out)
}

pub fn get_fiscal_year(conn: &Connection, id: i64) -> AppResult<FiscalYear> {
    conn.query_row(
        "SELECT id, label, start_date, end_date, closed, closed_at, retained_earnings_account_id
         FROM fiscal_years WHERE id = ?1",
        params![id],
        |r| {
            Ok(FiscalYear {
                id: r.get(0)?,
                label: r.get(1)?,
                start_date: r.get(2)?,
                end_date: r.get(3)?,
                closed: r.get::<_, i64>(4)? != 0,
                closed_at: r.get(5)?,
                retained_earnings_account_id: r.get(6)?,
            })
        },
    )
    .optional()?
    .ok_or_else(|| AppError::NotFound(format!("Fiscal year {} not found", id)))
}

pub fn check_fiscal_year_overlap(
    conn: &Connection,
    exclude_id: Option<i64>,
    start_date: &str,
    end_date: &str,
) -> AppResult<()> {
    let ex = exclude_id.unwrap_or(-1);
    let overlaps: bool = conn
        .query_row(
            "SELECT 1 FROM fiscal_years WHERE id != ?1 AND start_date <= ?3 AND end_date >= ?2 LIMIT 1",
            params![ex, start_date, end_date],
            |_| Ok(true),
        )
        .optional()?
        .unwrap_or(false);
    if overlaps {
        return Err(AppError::field_error(
            "OVERLAPPING_FISCAL_YEAR",
            format!(
                "Fiscal year {} to {} overlaps an existing fiscal year",
                start_date, end_date
            ),
            "startDate",
            "Date range overlaps an existing fiscal year",
        ));
    }
    Ok(())
}

pub fn save_fiscal_year(conn: &Connection, input: &FiscalYearInput) -> AppResult<FiscalYear> {
    if input.start_date > input.end_date {
        return Err(AppError::field_error(
            "VALIDATION_ERROR",
            "Start date must be on or before end date",
            "endDate",
            "Must be >= startDate",
        ));
    }
    if let Some(existing_id) = input.id {
        let closed: Option<i64> = conn
            .query_row(
                "SELECT closed FROM fiscal_years WHERE id = ?1",
                params![existing_id],
                |r| r.get(0),
            )
            .optional()?;
        match closed {
            None => return Err(AppError::NotFound(format!("Fiscal year {} not found", existing_id))),
            Some(c) if c != 0 => {
                return Err(AppError::Conflict(
                    "Closed fiscal year boundaries cannot be modified".into(),
                ));
            }
            _ => {}
        }
    }
    check_fiscal_year_overlap(conn, input.id, &input.start_date, &input.end_date)?;

    let id = if let Some(existing_id) = input.id {
        conn.execute(
            "UPDATE fiscal_years SET label = ?1, start_date = ?2, end_date = ?3 WHERE id = ?4",
            params![input.label.trim(), input.start_date, input.end_date, existing_id],
        )?;
        existing_id
    } else {
        conn.execute(
            "INSERT INTO fiscal_years (label, start_date, end_date, closed) VALUES (?1, ?2, ?3, 0)",
            params![input.label.trim(), input.start_date, input.end_date],
        )?;
        conn.last_insert_rowid()
    };
    get_fiscal_year(conn, id)
}

pub fn list_accounts(conn: &Connection) -> AppResult<Vec<Account>> {
    let mut stmt = conn.prepare(
        "SELECT id, code, name, statement_type, account_class, normal_balance, group_name,
                is_control_ar, is_control_ap, is_cash_bank, opening_balance_sen, active, sort_order, source_id
         FROM accounts ORDER BY sort_order ASC, code ASC",
    )?;
    let rows = stmt.query_map([], |r| {
        Ok(Account {
            id: r.get(0)?,
            code: r.get(1)?,
            name: r.get(2)?,
            statement_type: r.get(3)?,
            account_class: r.get(4)?,
            normal_balance: r.get(5)?,
            group_name: r.get(6)?,
            is_control_ar: r.get::<_, i64>(7)? != 0,
            is_control_ap: r.get::<_, i64>(8)? != 0,
            is_cash_bank: r.get::<_, i64>(9)? != 0,
            opening_balance: format_sen(r.get(10)?),
            active: r.get::<_, i64>(11)? != 0,
            sort_order: r.get(12)?,
            source_id: r.get(13)?,
        })
    })?;
    let mut out = Vec::new();
    for r in rows {
        out.push(r?);
    }
    Ok(out)
}

pub fn save_account(conn: &Connection, input: &AccountInput) -> AppResult<Account> {
    let code = input.code.trim().to_uppercase();
    let name = input.name.trim();
    if code.is_empty() {
        return Err(AppError::field_error("VALIDATION_ERROR", "Account code is required", "code", "Required"));
    }
    if name.is_empty() {
        return Err(AppError::field_error("VALIDATION_ERROR", "Account name is required", "name", "Required"));
    }
    let opening_sen = parse_sen(&input.opening_balance)?;
    let id = if let Some(existing_id) = input.id {
        conn.execute(
            "UPDATE accounts SET code=?1, name=?2, statement_type=?3, account_class=?4, normal_balance=?5,
             group_name=?6, is_control_ar=?7, is_control_ap=?8, is_cash_bank=?9, opening_balance_sen=?10,
             active=?11, sort_order=?12 WHERE id=?13",
            params![
                code,
                name,
                input.statement_type,
                input.account_class,
                input.normal_balance,
                input.group_name.trim(),
                if input.is_control_ar { 1 } else { 0 },
                if input.is_control_ap { 1 } else { 0 },
                if input.is_cash_bank { 1 } else { 0 },
                opening_sen,
                if input.active { 1 } else { 0 },
                input.sort_order,
                existing_id
            ],
        )?;
        existing_id
    } else {
        conn.execute(
            "INSERT INTO accounts (code, name, statement_type, account_class, normal_balance, group_name,
             is_control_ar, is_control_ap, is_cash_bank, opening_balance_sen, active, sort_order)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12)",
            params![
                code,
                name,
                input.statement_type,
                input.account_class,
                input.normal_balance,
                input.group_name.trim(),
                if input.is_control_ar { 1 } else { 0 },
                if input.is_control_ap { 1 } else { 0 },
                if input.is_cash_bank { 1 } else { 0 },
                opening_sen,
                if input.active { 1 } else { 0 },
                input.sort_order
            ],
        )?;
        conn.last_insert_rowid()
    };

    conn.query_row(
        "SELECT id, code, name, statement_type, account_class, normal_balance, group_name,
                is_control_ar, is_control_ap, is_cash_bank, opening_balance_sen, active, sort_order, source_id
         FROM accounts WHERE id = ?1",
        params![id],
        |r| {
            Ok(Account {
                id: r.get(0)?,
                code: r.get(1)?,
                name: r.get(2)?,
                statement_type: r.get(3)?,
                account_class: r.get(4)?,
                normal_balance: r.get(5)?,
                group_name: r.get(6)?,
                is_control_ar: r.get::<_, i64>(7)? != 0,
                is_control_ap: r.get::<_, i64>(8)? != 0,
                is_cash_bank: r.get::<_, i64>(9)? != 0,
                opening_balance: format_sen(r.get(10)?),
                active: r.get::<_, i64>(11)? != 0,
                sort_order: r.get(12)?,
                source_id: r.get(13)?,
            })
        },
    )
    .map_err(AppError::from)
}

pub fn list_parties(conn: &Connection) -> AppResult<Vec<Party>> {
    let mut stmt = conn.prepare(
        "SELECT id, code, name, kind, address, contact_person, phone, email,
                credit_limit_sen, payment_terms_days, control_account_id, active, source_id
         FROM parties ORDER BY code ASC",
    )?;
    let rows = stmt.query_map([], |r| {
        Ok(Party {
            id: r.get(0)?,
            code: r.get(1)?,
            name: r.get(2)?,
            kind: r.get(3)?,
            address: r.get(4)?,
            contact_person: r.get(5)?,
            phone: r.get(6)?,
            email: r.get(7)?,
            credit_limit: format_sen(r.get(8)?),
            payment_terms_days: r.get(9)?,
            control_account_id: r.get(10)?,
            active: r.get::<_, i64>(11)? != 0,
            source_id: r.get(12)?,
        })
    })?;
    let mut out = Vec::new();
    for r in rows {
        out.push(r?);
    }
    Ok(out)
}

pub fn save_party(conn: &Connection, input: &PartyInput) -> AppResult<Party> {
    let code = input.code.trim().to_uppercase();
    let name = input.name.trim();
    if code.is_empty() {
        return Err(AppError::field_error("VALIDATION_ERROR", "Party code is required", "code", "Required"));
    }
    if name.is_empty() {
        return Err(AppError::field_error("VALIDATION_ERROR", "Party name is required", "name", "Required"));
    }
    let limit_sen = parse_sen(&input.credit_limit)?;
    let id = if let Some(existing_id) = input.id {
        conn.execute(
            "UPDATE parties SET code=?1, name=?2, kind=?3, address=?4, contact_person=?5,
             phone=?6, email=?7, credit_limit_sen=?8, payment_terms_days=?9, control_account_id=?10, active=?11
             WHERE id=?12",
            params![
                code,
                name,
                input.kind,
                input.address.trim(),
                input.contact_person.trim(),
                input.phone.trim(),
                input.email.trim(),
                limit_sen,
                input.payment_terms_days,
                input.control_account_id,
                if input.active { 1 } else { 0 },
                existing_id
            ],
        )?;
        existing_id
    } else {
        conn.execute(
            "INSERT INTO parties (code, name, kind, address, contact_person, phone, email,
             credit_limit_sen, payment_terms_days, control_account_id, active)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11)",
            params![
                code,
                name,
                input.kind,
                input.address.trim(),
                input.contact_person.trim(),
                input.phone.trim(),
                input.email.trim(),
                limit_sen,
                input.payment_terms_days,
                input.control_account_id,
                if input.active { 1 } else { 0 }
            ],
        )?;
        conn.last_insert_rowid()
    };

    conn.query_row(
        "SELECT id, code, name, kind, address, contact_person, phone, email,
                credit_limit_sen, payment_terms_days, control_account_id, active, source_id
         FROM parties WHERE id = ?1",
        params![id],
        |r| {
            Ok(Party {
                id: r.get(0)?,
                code: r.get(1)?,
                name: r.get(2)?,
                kind: r.get(3)?,
                address: r.get(4)?,
                contact_person: r.get(5)?,
                phone: r.get(6)?,
                email: r.get(7)?,
                credit_limit: format_sen(r.get(8)?),
                payment_terms_days: r.get(9)?,
                control_account_id: r.get(10)?,
                active: r.get::<_, i64>(11)? != 0,
                source_id: r.get(12)?,
            })
        },
    )
    .map_err(AppError::from)
}

pub fn delete_account(conn: &Connection, id: i64) -> AppResult<()> {
    let code: String = conn
        .query_row("SELECT code FROM accounts WHERE id = ?1", params![id], |r| r.get(0))
        .optional()?
        .ok_or_else(|| AppError::NotFound(format!("Account {} not found", id)))?;

    let used_lines: i64 = conn.query_row(
        "SELECT COUNT(*) FROM journal_lines WHERE account_id = ?1",
        params![id],
        |r| r.get(0),
    )?;
    if used_lines > 0 {
        return Err(AppError::Conflict(format!(
            "Account {} is used in {} journal line(s) and cannot be deleted. Mark it Inactive instead.",
            code, used_lines
        )));
    }

    let used_parties: i64 = conn.query_row(
        "SELECT COUNT(*) FROM parties WHERE control_account_id = ?1",
        params![id],
        |r| r.get(0),
    )?;
    if used_parties > 0 {
        return Err(AppError::Conflict(format!(
            "Account {} is assigned as Control Account on {} party record(s). Unassign it first or mark it Inactive.",
            code, used_parties
        )));
    }

    let used_fy: i64 = conn.query_row(
        "SELECT COUNT(*) FROM fiscal_years WHERE retained_earnings_account_id = ?1",
        params![id],
        |r| r.get(0),
    )?;
    if used_fy > 0 {
        return Err(AppError::Conflict(format!(
            "Account {} is linked to a closed fiscal year and cannot be deleted.",
            code
        )));
    }

    conn.execute("DELETE FROM accounts WHERE id = ?1", params![id])?;
    record_audit(conn, "ACCOUNT_DELETE", "accounts", &id.to_string(), &format!("Deleted account {}", code))?;
    Ok(())
}

pub fn delete_party(conn: &Connection, id: i64) -> AppResult<()> {
    let code: String = conn
        .query_row("SELECT code FROM parties WHERE id = ?1", params![id], |r| r.get(0))
        .optional()?
        .ok_or_else(|| AppError::NotFound(format!("Party {} not found", id)))?;

    let used_docs: i64 = conn.query_row(
        "SELECT COUNT(*) FROM documents WHERE party_id = ?1",
        params![id],
        |r| r.get(0),
    )?;
    let used_lines: i64 = conn.query_row(
        "SELECT COUNT(*) FROM journal_lines WHERE party_id = ?1",
        params![id],
        |r| r.get(0),
    )?;
    let used_open: i64 = conn.query_row(
        "SELECT COUNT(*) FROM open_items WHERE party_id = ?1",
        params![id],
        |r| r.get(0),
    )?;
    if used_docs > 0 || used_lines > 0 || used_open > 0 {
        return Err(AppError::Conflict(format!(
            "Party {} has existing transactions or open items and cannot be deleted. Mark it Inactive instead.",
            code
        )));
    }

    conn.execute("DELETE FROM parties WHERE id = ?1", params![id])?;
    record_audit(conn, "PARTY_DELETE", "parties", &id.to_string(), &format!("Deleted party {}", code))?;
    Ok(())
}

pub const DEFAULT_REF_PATTERN: &str = "{PREFIX}{YY}/{SEQ:3}";

pub fn format_ref_pattern(prefix: &str, pattern: &str, date: &str, seq: i64) -> String {
    let tpl = if pattern.trim().is_empty() {
        DEFAULT_REF_PATTERN
    } else {
        pattern.trim()
    };
    let yyyy = if date.len() >= 4 { &date[0..4] } else { "2000" };
    let yy = if date.len() >= 4 { &date[2..4] } else { "00" };
    let mm = if date.len() >= 7 { &date[5..7] } else { "01" };
    let dd = if date.len() >= 10 { &date[8..10] } else { "01" };

    let mut out = tpl
        .replace("{PREFIX}", prefix)
        .replace("{YYYY}", yyyy)
        .replace("{YY}", yy)
        .replace("{MM}", mm)
        .replace("{DD}", dd);

    for width in 2..=6 {
        let token = format!("{{SEQ:{}}}", width);
        if out.contains(&token) {
            let formatted = format!("{:0width$}", seq, width = width);
            out = out.replace(&token, &formatted);
        }
    }
    if out.contains("{SEQ}") {
        out = out.replace("{SEQ}", &seq.to_string());
    }
    out
}

pub fn list_doc_sequences(conn: &Connection) -> AppResult<Vec<DocSequence>> {
    ensure_default_sequences(conn)?;
    let order = ["JV", "PV", "RV", "CB", "SINV", "SDN", "SCN", "PINV", "PDN", "PCN"];
    let mut stmt = conn.prepare(
        "SELECT s.kind, s.prefix, s.pattern, s.next_number,
                (SELECT d.ref_no FROM documents d
                  WHERE d.kind = s.kind
                  ORDER BY d.id DESC LIMIT 1) AS last_used_ref
         FROM doc_sequences s",
    )?;
    let rows = stmt.query_map([], |r| {
        Ok(DocSequence {
            kind: r.get(0)?,
            prefix: r.get(1)?,
            pattern: r.get(2)?,
            next_number: r.get(3)?,
            last_used_ref: r.get(4)?,
        })
    })?;
    let mut map = std::collections::HashMap::new();
    for r in rows {
        let item = r?;
        map.insert(item.kind.clone(), item);
    }
    let mut out = Vec::new();
    for k in order {
        if let Some(item) = map.remove(k) {
            out.push(item);
        }
    }
    Ok(out)
}

pub fn save_doc_sequence(conn: &Connection, input: &DocSequenceInput) -> AppResult<DocSequence> {
    ensure_default_sequences(conn)?;
    let kind = input.kind.trim().to_uppercase();
    let prefix = input.prefix.trim();
    let pattern = input.pattern.trim();
    if pattern.is_empty() {
        return Err(AppError::field_error(
            "VALIDATION_ERROR",
            "Template pattern cannot be empty",
            "pattern",
            "Required",
        ));
    }
    if input.next_number < 1 {
        return Err(AppError::field_error(
            "VALIDATION_ERROR",
            "Next number must be at least 1",
            "nextNumber",
            "Must be >= 1",
        ));
    }
    conn.execute(
        "INSERT INTO doc_sequences (kind, prefix, pattern, next_number)
         VALUES (?1, ?2, ?3, ?4)
         ON CONFLICT(kind) DO UPDATE SET prefix = excluded.prefix, pattern = excluded.pattern, next_number = excluded.next_number",
        params![kind, prefix, pattern, input.next_number],
    )?;
    record_audit(
        conn,
        "DOC_SEQUENCE_SAVE",
        "doc_sequences",
        &kind,
        &format!("prefix='{}', pattern='{}', next={}", prefix, pattern, input.next_number),
    )?;
    let last_used_ref: Option<String> = conn
        .query_row(
            "SELECT ref_no FROM documents WHERE kind = ?1 ORDER BY id DESC LIMIT 1",
            params![kind],
            |r| r.get(0),
        )
        .optional()?;
    Ok(DocSequence {
        kind,
        prefix: prefix.to_string(),
        pattern: pattern.to_string(),
        next_number: input.next_number,
        last_used_ref,
    })
}

pub fn allocate_next_ref(conn: &Connection, kind: &str, date: &str) -> AppResult<String> {
    ensure_default_sequences(conn)?;
    let (prefix, pattern, mut next_num): (String, String, i64) = conn
        .query_row(
            "SELECT prefix, pattern, next_number FROM doc_sequences WHERE kind = ?1",
            params![kind],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
        )
        .unwrap_or_else(|_| (kind.to_string(), DEFAULT_REF_PATTERN.to_string(), 1));

    // Advance past any already-taken ref_no for this kind to avoid UNIQUE(kind, ref_no) conflicts
    let mut candidate = format_ref_pattern(&prefix, &pattern, date, next_num);
    for _ in 0..1000 {
        let exists: i64 = conn.query_row(
            "SELECT COUNT(*) FROM documents WHERE kind = ?1 AND ref_no = ?2",
            params![kind, candidate],
            |r| r.get(0),
        )?;
        if exists == 0 {
            break;
        }
        next_num += 1;
        candidate = format_ref_pattern(&prefix, &pattern, date, next_num);
    }

    conn.execute(
        "UPDATE doc_sequences SET next_number = ?1 WHERE kind = ?2",
        params![next_num + 1, kind],
    )?;
    Ok(candidate)
}

pub fn record_audit(
    conn: &Connection,
    action: &str,
    entity_type: &str,
    entity_id: &str,
    details: &str,
) -> AppResult<()> {
    conn.execute(
        "INSERT INTO audit_events (occurred_at, action, entity_type, entity_id, details)
         VALUES (?1, ?2, ?3, ?4, ?5)",
        params![Utc::now().to_rfc3339(), action, entity_type, entity_id, details],
    )?;
    Ok(())
}
