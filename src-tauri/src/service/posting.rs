use crate::error::{AppError, AppResult};
use crate::models::{DocumentFilter, DocumentRecord, DocumentSummary, JournalLine};
use crate::money::{checked_add, format_sen, parse_sen};
use crate::service::masters::{allocate_next_ref, record_audit};
use chrono::Utc;
use rusqlite::{params, Connection, OptionalExtension};

pub fn get_document(conn: &Connection, doc_id: i64) -> AppResult<DocumentRecord> {
    let mut doc = conn
        .query_row(
            "SELECT d.id, d.kind, d.ref_no, d.date, d.due_date, d.fiscal_year_id,
                    d.party_id, p.code, p.name, d.payee_or_payer, d.reference, d.description,
                    d.total_amount_sen, d.status, d.reversal_of, d.reconstructed_header,
                    d.source_id, d.created_at, d.posted_at
             FROM documents d
             LEFT JOIN parties p ON p.id = d.party_id
             WHERE d.id = ?1",
            params![doc_id],
            |r| {
                Ok(DocumentRecord {
                    id: Some(r.get(0)?),
                    kind: r.get(1)?,
                    ref_no: r.get(2)?,
                    date: r.get(3)?,
                    due_date: r.get(4)?,
                    fiscal_year_id: r.get(5)?,
                    party_id: r.get(6)?,
                    party_code: r.get(7)?,
                    party_name: r.get(8)?,
                    payee_or_payer: r.get(9)?,
                    reference: r.get(10)?,
                    description: r.get(11)?,
                    total_amount: format_sen(r.get(12)?),
                    status: r.get(13)?,
                    reversal_of: r.get(14)?,
                    reconstructed_header: r.get::<_, i64>(15)? != 0,
                    source_id: r.get(16)?,
                    created_at: r.get(17)?,
                    posted_at: r.get(18)?,
                    lines: Vec::new(),
                })
            },
        )
        .optional()?
        .ok_or_else(|| AppError::NotFound(format!("Document {} not found", doc_id)))?;

    let mut stmt = conn.prepare(
        "SELECT l.id, l.line_no, l.account_id, a.code, a.name, l.party_id,
                l.description, l.debit_sen, l.credit_sen, l.source_id
         FROM journal_lines l
         JOIN accounts a ON a.id = l.account_id
         WHERE l.document_id = ?1
         ORDER BY l.line_no ASC, l.id ASC",
    )?;
    let rows = stmt.query_map(params![doc_id], |r| {
        Ok(JournalLine {
            id: Some(r.get(0)?),
            line_no: r.get(1)?,
            account_id: r.get(2)?,
            account_code: Some(r.get(3)?),
            account_name: Some(r.get(4)?),
            party_id: r.get(5)?,
            description: r.get(6)?,
            debit: format_sen(r.get(7)?),
            credit: format_sen(r.get(8)?),
            source_id: r.get(9)?,
        })
    })?;
    for row in rows {
        doc.lines.push(row?);
    }
    Ok(doc)
}

pub fn list_documents(conn: &Connection, filter: &DocumentFilter) -> AppResult<Vec<DocumentSummary>> {
    let mut sql = String::from(
        "SELECT d.id, d.kind, d.ref_no, d.date, d.party_id, p.name, d.payee_or_payer,
                d.description, d.total_amount_sen, d.status, d.reversal_of,
                EXISTS(SELECT 1 FROM documents r WHERE r.reversal_of = d.id) AS is_reversed
         FROM documents d
         LEFT JOIN parties p ON p.id = d.party_id
         WHERE 1=1",
    );
    let mut bind_vals: Vec<String> = Vec::new();
    if let Some(ref k) = filter.kind {
        if !k.trim().is_empty() {
            sql.push_str(" AND d.kind = ?");
            bind_vals.push(k.trim().to_string());
        }
    }
    if let Some(ref s) = filter.status {
        if !s.trim().is_empty() {
            sql.push_str(" AND d.status = ?");
            bind_vals.push(s.trim().to_string());
        }
    }
    if let Some(ref df) = filter.date_from {
        if !df.trim().is_empty() {
            sql.push_str(" AND d.date >= ?");
            bind_vals.push(df.trim().to_string());
        }
    }
    if let Some(ref dt) = filter.date_to {
        if !dt.trim().is_empty() {
            sql.push_str(" AND d.date <= ?");
            bind_vals.push(dt.trim().to_string());
        }
    }
    if let Some(ref q) = filter.search {
        if !q.trim().is_empty() {
            sql.push_str(" AND (d.ref_no LIKE ? OR d.description LIKE ? OR d.payee_or_payer LIKE ?)");
            let pat = format!("%{}%", q.trim());
            bind_vals.push(pat.clone());
            bind_vals.push(pat.clone());
            bind_vals.push(pat);
        }
    }
    sql.push_str(" ORDER BY d.date DESC, d.id DESC");

    let mut stmt = conn.prepare(&sql)?;
    let params_refs: Vec<&dyn rusqlite::ToSql> = bind_vals.iter().map(|s| s as &dyn rusqlite::ToSql).collect();
    let rows = stmt.query_map(params_refs.as_slice(), |r| {
        Ok(DocumentSummary {
            id: r.get(0)?,
            kind: r.get(1)?,
            ref_no: r.get(2)?,
            date: r.get(3)?,
            party_id: r.get(4)?,
            party_name: r.get(5)?,
            payee_or_payer: r.get(6)?,
            description: r.get(7)?,
            total_amount: format_sen(r.get(8)?),
            status: r.get(9)?,
            reversal_of: r.get(10)?,
            is_reversed: r.get::<_, i64>(11)? != 0,
        })
    })?;
    let mut out = Vec::new();
    for r in rows {
        out.push(r?);
    }
    Ok(out)
}

fn find_open_fiscal_year_id(conn: &Connection, date: &str, kind: &str) -> AppResult<Option<i64>> {
    // Allow BF (Brought Forward) on the day before a fiscal year starts or inside an open fiscal year.
    let closed_match: Option<i64> = conn
        .query_row(
            "SELECT id FROM fiscal_years WHERE ?1 BETWEEN start_date AND end_date AND closed = 1 LIMIT 1",
            params![date],
            |r| r.get(0),
        )
        .optional()?;
    if closed_match.is_some() {
        return Err(AppError::field_error(
            "CLOSED_PERIOD",
            format!("Cannot post into a closed fiscal period ({})", date),
            "date",
            "Fiscal year is closed",
        ));
    }

    let open_match: Option<i64> = conn
        .query_row(
            "SELECT id FROM fiscal_years WHERE ?1 BETWEEN start_date AND end_date AND closed = 0 LIMIT 1",
            params![date],
            |r| r.get(0),
        )
        .optional()?;
    if open_match.is_some() || kind == "BF" {
        return Ok(open_match);
    }

    // If fiscal years exist and date falls outside all of them, check if any exist
    let fy_count: i64 = conn.query_row("SELECT COUNT(*) FROM fiscal_years", [], |r| r.get(0))?;
    if fy_count > 0 {
        return Err(AppError::field_error(
            "OUT_OF_FISCAL_YEAR",
            format!("Date {} is outside any open fiscal year", date),
            "date",
            "No open fiscal year covers this date",
        ));
    }
    Ok(None)
}

fn validate_lines(conn: &Connection, lines: &[JournalLine], require_balanced: bool) -> AppResult<(i64, i64)> {
    if lines.is_empty() {
        return Err(AppError::field_error(
            "EMPTY_LINES",
            "Document must have at least one journal line",
            "lines",
            "At least one line is required",
        ));
    }
    let mut total_dr: i64 = 0;
    let mut total_cr: i64 = 0;
    for (idx, line) in lines.iter().enumerate() {
        let dr = parse_sen(&line.debit)?;
        let cr = parse_sen(&line.credit)?;
        if dr < 0 || cr < 0 {
            return Err(AppError::validation(
                "NEGATIVE_LINE",
                format!("Line {} cannot have negative debit or credit", idx + 1),
            ));
        }
        if dr > 0 && cr > 0 {
            return Err(AppError::validation(
                "BOTH_SIDES",
                format!("Line {} cannot have both debit and credit > 0", idx + 1),
            ));
        }
        let active: Option<i64> = conn
            .query_row(
                "SELECT active FROM accounts WHERE id = ?1",
                params![line.account_id],
                |r| r.get(0),
            )
            .optional()?;
        match active {
            None => {
                return Err(AppError::validation(
                    "INVALID_ACCOUNT",
                    format!("Account id {} does not exist", line.account_id),
                ));
            }
            Some(0) => {
                return Err(AppError::validation(
                    "INACTIVE_ACCOUNT",
                    format!("Account id {} is inactive", line.account_id),
                ));
            }
            _ => {}
        }
        total_dr = checked_add(total_dr, dr)?;
        total_cr = checked_add(total_cr, cr)?;
    }

    if require_balanced {
        if total_dr == 0 && total_cr == 0 {
            return Err(AppError::validation(
                "ZERO_DOCUMENT",
                "Cannot post a zero-value document",
            ));
        }
        if total_dr != total_cr {
            return Err(AppError::validation(
                "UNBALANCED_DOCUMENT",
                format!(
                    "Document is unbalanced: Debit {} != Credit {}",
                    format_sen(total_dr),
                    format_sen(total_cr)
                ),
            ));
        }
    }
    Ok((total_dr, total_cr))
}

/// Save a DRAFT document (create or update). Posted documents are immutable and rejected.
pub fn save_draft_document(conn: &mut Connection, doc: &DocumentRecord) -> AppResult<DocumentRecord> {
    let tx = conn.transaction()?;
    if let Some(id) = doc.id {
        let status: Option<String> = tx
            .query_row("SELECT status FROM documents WHERE id = ?1", params![id], |r| r.get(0))
            .optional()?;
        match status.as_deref() {
            None => return Err(AppError::NotFound(format!("Document {} not found", id))),
            Some("POSTED") | Some("VOID") => {
                return Err(AppError::Conflict(
                    "Posted or voided documents are immutable; create a reversal instead".into(),
                ));
            }
            _ => {}
        }
    }

    let (total_dr, total_cr) = validate_lines(&tx, &doc.lines, false)?;
    let total_sen = total_dr.max(total_cr);
    let fy_id = find_open_fiscal_year_id(&tx, &doc.date, &doc.kind)?;
    let ref_no = if doc.ref_no.trim().is_empty() {
        allocate_next_ref(&tx, &doc.kind, &doc.date)?
    } else {
        doc.ref_no.trim().to_string()
    };
    let now = Utc::now().to_rfc3339();

    let doc_id = if let Some(id) = doc.id {
        tx.execute(
            "UPDATE documents SET kind=?1, ref_no=?2, date=?3, due_date=?4, fiscal_year_id=?5,
             party_id=?6, payee_or_payer=?7, reference=?8, description=?9, total_amount_sen=?10
             WHERE id=?11",
            params![
                doc.kind,
                ref_no,
                doc.date,
                doc.due_date,
                fy_id,
                doc.party_id,
                doc.payee_or_payer.trim(),
                doc.reference.trim(),
                doc.description.trim(),
                total_sen,
                id
            ],
        )?;
        tx.execute("DELETE FROM journal_lines WHERE document_id = ?1", params![id])?;
        id
    } else {
        tx.execute(
            "INSERT INTO documents (kind, ref_no, date, due_date, fiscal_year_id, party_id,
             payee_or_payer, reference, description, total_amount_sen, status, reversal_of,
             reconstructed_header, source_id, created_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, 'DRAFT', ?11, ?12, ?13, ?14)",
            params![
                doc.kind,
                ref_no,
                doc.date,
                doc.due_date,
                fy_id,
                doc.party_id,
                doc.payee_or_payer.trim(),
                doc.reference.trim(),
                doc.description.trim(),
                total_sen,
                doc.reversal_of,
                if doc.reconstructed_header { 1 } else { 0 },
                doc.source_id,
                now
            ],
        )?;
        tx.last_insert_rowid()
    };

    for (idx, line) in doc.lines.iter().enumerate() {
        let dr = parse_sen(&line.debit)?;
        let cr = parse_sen(&line.credit)?;
        tx.execute(
            "INSERT INTO journal_lines (document_id, line_no, account_id, party_id, description, debit_sen, credit_sen, source_id)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
            params![
                doc_id,
                (idx + 1) as i64,
                line.account_id,
                line.party_id,
                line.description.trim(),
                dr,
                cr,
                line.source_id
            ],
        )?;
    }

    tx.commit()?;
    get_document(conn, doc_id)
}

/// Atomically post a DRAFT document after validating active accounts, fiscal year, and DR == CR > 0.
pub fn post_document(conn: &mut Connection, doc_id: i64) -> AppResult<DocumentRecord> {
    let doc = get_document(conn, doc_id)?;
    if doc.status != "DRAFT" {
        return Err(AppError::Conflict(format!(
            "Document {} is already {}",
            doc.ref_no, doc.status
        )));
    }

    let tx = conn.transaction()?;
    let fy_id = find_open_fiscal_year_id(&tx, &doc.date, &doc.kind)?;
    let (total_dr, _total_cr) = validate_lines(&tx, &doc.lines, true)?;
    let now = Utc::now().to_rfc3339();

    tx.execute(
        "UPDATE documents SET status = 'POSTED', fiscal_year_id = ?1, total_amount_sen = ?2, posted_at = ?3
         WHERE id = ?4",
        params![fy_id, total_dr, now, doc_id],
    )?;

    // Create AR/AP open item for invoice / debit note postings with a party
    if let Some(party_id) = doc.party_id {
        let side = match doc.kind.as_str() {
            "SINV" | "SDN" => Some("AR"),
            "PINV" | "PDN" => Some("AP"),
            _ => None,
        };
        if let Some(s) = side {
            tx.execute(
                "INSERT INTO open_items (document_id, doc_ref, doc_kind, doc_date, due_date, party_id, side, original_amount_sen, allocated_amount_sen)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, 0)",
                params![doc_id, doc.ref_no, doc.kind, doc.date, doc.due_date, party_id, s, total_dr],
            )?;
        }
    }

    record_audit(
        &tx,
        "DOCUMENT_POST",
        "documents",
        &doc_id.to_string(),
        &format!("Posted {} {} ({})", doc.kind, doc.ref_no, format_sen(total_dr)),
    )?;
    tx.commit()?;
    get_document(conn, doc_id)
}

/// Reverse an immutable POSTED document by creating and posting a linked reversing document.
pub fn reverse_document(
    conn: &mut Connection,
    doc_id: i64,
    reversal_date: &str,
    reason: &str,
) -> AppResult<DocumentRecord> {
    let orig = get_document(conn, doc_id)?;
    if orig.status != "POSTED" {
        return Err(AppError::Conflict("Only POSTED documents can be reversed".into()));
    }
    if orig.reversal_of.is_some() {
        return Err(AppError::Conflict(
            "Reversal documents cannot themselves be reversed".into(),
        ));
    }
    let already: Option<i64> = conn
        .query_row(
            "SELECT id FROM documents WHERE reversal_of = ?1 LIMIT 1",
            params![doc_id],
            |r| r.get(0),
        )
        .optional()?;
    if already.is_some() {
        return Err(AppError::Conflict("Document has already been reversed".into()));
    }

    let tx = conn.transaction()?;
    let fy_id = find_open_fiscal_year_id(&tx, reversal_date, &orig.kind)?;
    if reversal_date < orig.date.as_str() {
        return Err(AppError::validation(
            "INVALID_REVERSAL_DATE",
            format!(
                "Reversal date {} cannot precede original document date {}",
                reversal_date, orig.date
            ),
        ));
    }

    // If reversing an invoice/DN that created an open_item, ensure no active allocations remain
    let open_item_alloc: Option<(i64, i64)> = tx
        .query_row(
            "SELECT id, allocated_amount_sen FROM open_items WHERE document_id = ?1 LIMIT 1",
            params![doc_id],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .optional()?;
    if let Some((oi_id, alloc_sen)) = open_item_alloc {
        if alloc_sen > 0 {
            return Err(AppError::Conflict(
                "Cannot reverse an invoice/debit note with active knock-off allocations; reverse the settlement first".into(),
            ));
        }
        let latest_dep_date: Option<String> = tx
            .query_row(
                "SELECT MAX(CASE WHEN reversed_on IS NOT NULL AND reversed_on > allocation_date THEN reversed_on ELSE allocation_date END)
                 FROM allocations WHERE open_item_id = ?1",
                params![oi_id],
                |r| r.get(0),
            )
            .optional()?
            .flatten();
        if let Some(dep_date) = latest_dep_date {
            if reversal_date < dep_date.as_str() {
                return Err(AppError::validation(
                    "INVALID_REVERSAL_DATE",
                    format!(
                        "Reversal date {} cannot precede dependent allocation/reversal date {}",
                        reversal_date, dep_date
                    ),
                ));
            }
        }
        tx.execute(
            "UPDATE open_items SET reversed_on = ?1 WHERE id = ?2",
            params![reversal_date, oi_id],
        )?;
    }

    // If reversing a settlement document that has active allocations, verify chronology, mark reversed & restore open_items
    let active_allocs: Vec<(i64, i64, i64, String)> = {
        let mut astmt = tx.prepare(
            "SELECT id, open_item_id, amount_sen, allocation_date FROM allocations
             WHERE settlement_document_id = ?1 AND reversed_on IS NULL",
        )?;
        let rows = astmt
            .query_map(params![doc_id], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)))?
            .collect::<Result<Vec<_>, _>>()?;
        rows
    };
    for (alloc_id, oi_id, amt_sen, alloc_date) in active_allocs {
        if reversal_date < alloc_date.as_str() {
            return Err(AppError::validation(
                "INVALID_REVERSAL_DATE",
                format!(
                    "Settlement reversal date {} cannot precede allocation date {}",
                    reversal_date, alloc_date
                ),
            ));
        }
        tx.execute(
            "UPDATE allocations SET reversed_on = ?1 WHERE id = ?2",
            params![reversal_date, alloc_id],
        )?;
        tx.execute(
            "UPDATE open_items SET allocated_amount_sen = MAX(0, allocated_amount_sen - ?1) WHERE id = ?2",
            params![amt_sen, oi_id],
        )?;
    }

    let rev_ref = format!("REV-{}", orig.ref_no);
    let now = Utc::now().to_rfc3339();
    let total_sen = parse_sen(&orig.total_amount)?;
    let desc = if reason.trim().is_empty() {
        format!("Reversal of {}", orig.ref_no)
    } else {
        format!("Reversal of {}: {}", orig.ref_no, reason.trim())
    };

    tx.execute(
        "INSERT INTO documents (kind, ref_no, date, due_date, fiscal_year_id, party_id,
         payee_or_payer, reference, description, total_amount_sen, status, reversal_of,
         reconstructed_header, created_at, posted_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, 'POSTED', ?11, 0, ?12, ?12)",
        params![
            orig.kind,
            rev_ref,
            reversal_date,
            orig.due_date,
            fy_id,
            orig.party_id,
            orig.payee_or_payer,
            orig.ref_no,
            desc,
            total_sen,
            doc_id,
            now
        ],
    )?;
    let rev_id = tx.last_insert_rowid();

    for (idx, line) in orig.lines.iter().enumerate() {
        let orig_dr = parse_sen(&line.debit)?;
        let orig_cr = parse_sen(&line.credit)?;
        // Swap debit and credit to reverse
        tx.execute(
            "INSERT INTO journal_lines (document_id, line_no, account_id, party_id, description, debit_sen, credit_sen)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
            params![
                rev_id,
                (idx + 1) as i64,
                line.account_id,
                line.party_id,
                format!("REV: {}", line.description),
                orig_cr,
                orig_dr
            ],
        )?;
    }

    record_audit(
        &tx,
        "DOCUMENT_REVERSE",
        "documents",
        &rev_id.to_string(),
        &format!("Reversed doc {} ({}) via {}", doc_id, orig.ref_no, rev_ref),
    )?;
    tx.commit()?;
    get_document(conn, rev_id)
}

/// Permanently delete a DRAFT or POSTED document in an open fiscal year.
/// Keeps open_items, allocations, and closed periods consistent.
pub fn delete_draft_document(conn: &mut Connection, doc_id: i64) -> AppResult<()> {
    let tx = conn.transaction()?;
    let row: Option<(String, String, String, String, i64)> = tx
        .query_row(
            "SELECT kind, ref_no, status, date, is_closing FROM documents WHERE id = ?1",
            params![doc_id],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?)),
        )
        .optional()?;
    let (kind, ref_no, status, date, is_closing) =
        row.ok_or_else(|| AppError::NotFound(format!("Document {} not found", doc_id)))?;

    if is_closing != 0 {
        return Err(AppError::Conflict(
            "Year-end closing documents cannot be deleted".into(),
        ));
    }

    // Protect closed fiscal years
    let in_closed_fy: bool = tx
        .query_row(
            "SELECT 1 FROM fiscal_years WHERE ?1 BETWEEN start_date AND end_date AND closed = 1 LIMIT 1",
            params![date],
            |_| Ok(true),
        )
        .optional()?
        .unwrap_or(false);
    if in_closed_fy {
        return Err(AppError::Conflict(format!(
            "Cannot delete {} {} because its fiscal year is closed",
            kind, ref_no
        )));
    }

    // Prevent breaking reversal links
    let has_reversal: bool = tx
        .query_row(
            "SELECT 1 FROM documents WHERE reversal_of = ?1 LIMIT 1",
            params![doc_id],
            |_| Ok(true),
        )
        .optional()?
        .unwrap_or(false);
    if has_reversal {
        return Err(AppError::Conflict(format!(
            "{} {} has a linked reversal document. Delete the reversal document first.",
            kind, ref_no
        )));
    }

    // Clean up open_items created by this document (reject if knocked off by allocations)
    let oi_ids: Vec<i64> = {
        let mut stmt = tx.prepare("SELECT id FROM open_items WHERE document_id = ?1")?;
        let rows = stmt
            .query_map(params![doc_id], |r| r.get(0))?
            .collect::<Result<Vec<_>, _>>()?;
        rows
    };
    for oi_id in &oi_ids {
        let alloc_cnt: i64 = tx.query_row(
            "SELECT COUNT(*) FROM allocations WHERE open_item_id = ?1",
            params![oi_id],
            |r| r.get(0),
        )?;
        if alloc_cnt > 0 {
            return Err(AppError::Conflict(format!(
                "{} {} has knock-off allocations. Delete the settlement document first.",
                kind, ref_no
            )));
        }
    }
    if !oi_ids.is_empty() {
        tx.execute("DELETE FROM open_items WHERE document_id = ?1", params![doc_id])?;
    }

    // If this document is a settlement with allocations, restore open_items and remove allocations
    let allocs: Vec<(i64, i64, Option<String>)> = {
        let mut stmt = tx.prepare(
            "SELECT open_item_id, amount_sen, reversed_on FROM allocations WHERE settlement_document_id = ?1",
        )?;
        let rows = stmt
            .query_map(params![doc_id], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)))?
            .collect::<Result<Vec<_>, _>>()?;
        rows
    };
    for (oi_id, amt_sen, rev_on) in allocs {
        if rev_on.is_none() {
            tx.execute(
                "UPDATE open_items SET allocated_amount_sen = MAX(0, allocated_amount_sen - ?1) WHERE id = ?2",
                params![amt_sen, oi_id],
            )?;
        }
    }
    tx.execute(
        "DELETE FROM allocations WHERE settlement_document_id = ?1",
        params![doc_id],
    )?;

    tx.execute("DELETE FROM documents WHERE id = ?1", params![doc_id])?;
    record_audit(
        &tx,
        "DOCUMENT_DELETE",
        "documents",
        &doc_id.to_string(),
        &format!("Deleted {} {} {} ({})", status, kind, ref_no, date),
    )?;
    tx.commit()?;
    Ok(())
}
