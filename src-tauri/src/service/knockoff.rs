use crate::error::{AppError, AppResult};
use crate::models::{AllocationRecord, AllocationRequest, AllocationResult, OpenItem};
use crate::money::{checked_add, checked_sub, format_sen, parse_sen};
use crate::service::masters::record_audit;
use chrono::Utc;
use rusqlite::{params, Connection, OptionalExtension};

pub fn list_open_items(
    conn: &Connection,
    party_id: Option<i64>,
    side: Option<&str>,
) -> AppResult<Vec<OpenItem>> {
    let mut sql = String::from(
        "SELECT o.id, o.document_id, o.doc_ref, o.doc_kind, o.doc_date, o.due_date,
                o.party_id, p.code, p.name, o.side, o.original_amount_sen, o.allocated_amount_sen
         FROM open_items o
         JOIN parties p ON p.id = o.party_id
         WHERE o.original_amount_sen > o.allocated_amount_sen AND o.reversed_on IS NULL",
    );
    let mut bind_i64: Vec<i64> = Vec::new();
    let mut bind_str: Vec<String> = Vec::new();
    if let Some(pid) = party_id {
        sql.push_str(" AND o.party_id = ?");
        bind_i64.push(pid);
    }
    if let Some(s) = side {
        if !s.trim().is_empty() {
            sql.push_str(" AND o.side = ?");
            bind_str.push(s.trim().to_uppercase());
        }
    }
    sql.push_str(" ORDER BY o.doc_date ASC, o.id ASC");

    let mut stmt = conn.prepare(&sql)?;
    let mut params_vec: Vec<&dyn rusqlite::ToSql> = Vec::new();
    for v in &bind_i64 {
        params_vec.push(v);
    }
    for v in &bind_str {
        params_vec.push(v);
    }

    let rows = stmt.query_map(params_vec.as_slice(), |r| {
        let orig: i64 = r.get(10)?;
        let alloc: i64 = r.get(11)?;
        let out = orig - alloc;
        Ok(OpenItem {
            id: r.get(0)?,
            document_id: r.get(1)?,
            doc_ref: r.get(2)?,
            doc_kind: r.get(3)?,
            doc_date: r.get(4)?,
            due_date: r.get(5)?,
            party_id: r.get(6)?,
            party_code: r.get(7)?,
            party_name: r.get(8)?,
            side: r.get(9)?,
            original_amount: format_sen(orig),
            allocated_amount: format_sen(alloc),
            outstanding_amount: format_sen(out),
        })
    })?;
    let mut out = Vec::new();
    for r in rows {
        out.push(r?);
    }
    Ok(out)
}

/// Apply knock-off allocations from a posted settlement document (RV, PV, SCN, PCN)
/// against one or more open AR/AP items. Rejects over-allocation on either the open item
/// or the settlement document itself.
pub fn apply_allocations(
    conn: &mut Connection,
    req: &AllocationRequest,
) -> AppResult<AllocationResult> {
    if req.entries.is_empty() {
        return Err(AppError::validation(
            "EMPTY_ALLOCATION",
            "At least one allocation entry is required",
        ));
    }

    let tx = conn.transaction()?;

    // Verify settlement document exists, is POSTED, not reversed, has a party, and is a valid settlement kind
    let (doc_kind, doc_status, doc_total_sen, doc_date, doc_party_id, reversal_of): (
        String,
        String,
        i64,
        String,
        Option<i64>,
        Option<i64>,
    ) = tx
        .query_row(
            "SELECT kind, status, total_amount_sen, date, party_id, reversal_of FROM documents WHERE id = ?1",
            params![req.settlement_document_id],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?, r.get(5)?)),
        )
        .optional()?
        .ok_or_else(|| {
            AppError::NotFound(format!(
                "Settlement document {} not found",
                req.settlement_document_id
            ))
        })?;

    if doc_status != "POSTED" {
        return Err(AppError::Conflict(
            "Settlement document must be POSTED before knock-off allocation".into(),
        ));
    }
    if reversal_of.is_some() {
        return Err(AppError::Conflict(
            "Reversal documents cannot be used as knock-off settlements".into(),
        ));
    }
    let is_reversed: bool = tx
        .query_row(
            "SELECT 1 FROM documents WHERE reversal_of = ?1 LIMIT 1",
            params![req.settlement_document_id],
            |_| Ok(true),
        )
        .optional()?
        .unwrap_or(false);
    if is_reversed {
        return Err(AppError::Conflict(
            "Reversed settlement document cannot be allocated".into(),
        ));
    }
    let settlement_party_id = doc_party_id.ok_or_else(|| {
        AppError::validation(
            "MISSING_SETTLEMENT_PARTY",
            "Settlement document must be linked to a customer or supplier party for knock-off",
        )
    })?;
    if req.allocation_date.as_str() < doc_date.as_str() {
        return Err(AppError::validation(
            "PREMATURE_ALLOCATION",
            format!(
                "Allocation date {} cannot precede settlement document date {}",
                req.allocation_date, doc_date
            ),
        ));
    }

    let allowed_side = match doc_kind.as_str() {
        "RV" | "SCN" => Some("AR"),
        "PV" | "PCN" => Some("AP"),
        "JV" | "CB" => None,
        _ => {
            return Err(AppError::validation(
                "INVALID_SETTLEMENT_KIND",
                format!("Document kind '{}' cannot be used as a knock-off settlement", doc_kind),
            ));
        }
    };

    let already_used_sen: i64 = tx.query_row(
        "SELECT COALESCE(SUM(amount_sen), 0) FROM allocations
         WHERE settlement_document_id = ?1 AND reversed_on IS NULL",
        params![req.settlement_document_id],
        |r| r.get(0),
    )?;
    let mut remaining_settlement = checked_sub(doc_total_sen, already_used_sen)?;

    let now = Utc::now().to_rfc3339();
    let mut total_allocated_sen: i64 = 0;

    for entry in &req.entries {
        let amt = parse_sen(&entry.amount)?;
        if amt <= 0 {
            return Err(AppError::validation(
                "INVALID_ALLOCATION_AMOUNT",
                "Allocation amount must be greater than 0",
            ));
        }
        if amt > remaining_settlement {
            return Err(AppError::validation(
                "OVER_ALLOCATION_SETTLEMENT",
                format!(
                    "Allocation RM{} exceeds remaining unallocated settlement balance RM{}",
                    format_sen(amt),
                    format_sen(remaining_settlement)
                ),
            ));
        }

        let (side, orig_sen, alloc_sen, item_party_id, item_doc_date, item_reversed_on): (
            String,
            i64,
            i64,
            i64,
            String,
            Option<String>,
        ) = tx
            .query_row(
                "SELECT side, original_amount_sen, allocated_amount_sen, party_id, doc_date, reversed_on
                 FROM open_items WHERE id = ?1",
                params![entry.open_item_id],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?, r.get(5)?)),
            )
            .optional()?
            .ok_or_else(|| {
                AppError::NotFound(format!("Open item {} not found", entry.open_item_id))
            })?;

        if item_reversed_on.is_some() {
            return Err(AppError::Conflict(format!(
                "Open item {} has been reversed and cannot be allocated",
                entry.open_item_id
            )));
        }
        if item_party_id != settlement_party_id {
            return Err(AppError::validation(
                "PARTY_MISMATCH",
                "Cross-party knock-off allocation is not permitted",
            ));
        }
        if req.allocation_date.as_str() < item_doc_date.as_str() {
            return Err(AppError::validation(
                "PREMATURE_ALLOCATION",
                format!(
                    "Allocation date {} cannot precede open item date {}",
                    req.allocation_date, item_doc_date
                ),
            ));
        }

        if let Some(expected_side) = allowed_side {
            if side != expected_side {
                return Err(AppError::validation(
                    "SIDE_MISMATCH",
                    format!(
                        "{} can only knock off {} open items (got {})",
                        doc_kind, expected_side, side
                    ),
                ));
            }
        }

        let outstanding = checked_sub(orig_sen, alloc_sen)?;
        if amt > outstanding {
            return Err(AppError::validation(
                "OVER_ALLOCATION_ITEM",
                format!(
                    "Allocation RM{} exceeds open item {} outstanding balance RM{}",
                    format_sen(amt),
                    entry.open_item_id,
                    format_sen(outstanding)
                ),
            ));
        }

        tx.execute(
            "INSERT INTO allocations (open_item_id, settlement_document_id, allocation_date, amount_sen, created_at)
             VALUES (?1, ?2, ?3, ?4, ?5)",
            params![
                entry.open_item_id,
                req.settlement_document_id,
                req.allocation_date,
                amt,
                now
            ],
        )?;
        tx.execute(
            "UPDATE open_items SET allocated_amount_sen = allocated_amount_sen + ?1 WHERE id = ?2",
            params![amt, entry.open_item_id],
        )?;

        remaining_settlement = checked_sub(remaining_settlement, amt)?;
        total_allocated_sen = checked_add(total_allocated_sen, amt)?;
    }

    record_audit(
        &tx,
        "KNOCKOFF_ALLOCATE",
        "documents",
        &req.settlement_document_id.to_string(),
        &format!(
            "Allocated RM{} across {} open item(s)",
            format_sen(total_allocated_sen),
            req.entries.len()
        ),
    )?;
    tx.commit()?;

    Ok(AllocationResult {
        allocated_count: req.entries.len(),
        total_allocated: format_sen(total_allocated_sen),
    })
}

/// List active (non-reversed) knock-off allocations, optionally filtered by party and AR/AP side.
pub fn list_allocations(
    conn: &Connection,
    party_id: Option<i64>,
    side: Option<&str>,
) -> AppResult<Vec<AllocationRecord>> {
    let mut sql = String::from(
        "SELECT a.id, a.open_item_id, o.doc_ref, o.doc_kind, o.doc_date,
                a.settlement_document_id, d.ref_no, d.kind,
                o.party_id, p.code, p.name, o.side, a.allocation_date, a.amount_sen
         FROM allocations a
         JOIN open_items o ON o.id = a.open_item_id
         JOIN documents d ON d.id = a.settlement_document_id
         JOIN parties p ON p.id = o.party_id
         WHERE a.reversed_on IS NULL",
    );
    let mut bind_i64: Vec<i64> = Vec::new();
    let mut bind_str: Vec<String> = Vec::new();
    if let Some(pid) = party_id {
        sql.push_str(" AND o.party_id = ?");
        bind_i64.push(pid);
    }
    if let Some(s) = side {
        if !s.trim().is_empty() {
            sql.push_str(" AND o.side = ?");
            bind_str.push(s.trim().to_uppercase());
        }
    }
    sql.push_str(" ORDER BY a.allocation_date DESC, a.id DESC");

    let mut stmt = conn.prepare(&sql)?;
    let mut params_vec: Vec<&dyn rusqlite::ToSql> = Vec::new();
    for v in &bind_i64 {
        params_vec.push(v);
    }
    for v in &bind_str {
        params_vec.push(v);
    }

    let rows = stmt.query_map(params_vec.as_slice(), |r| {
        Ok(AllocationRecord {
            id: r.get(0)?,
            open_item_id: r.get(1)?,
            open_item_ref: r.get(2)?,
            open_item_kind: r.get(3)?,
            open_item_date: r.get(4)?,
            settlement_document_id: r.get(5)?,
            settlement_ref: r.get(6)?,
            settlement_kind: r.get(7)?,
            party_id: r.get(8)?,
            party_code: r.get(9)?,
            party_name: r.get(10)?,
            side: r.get(11)?,
            allocation_date: r.get(12)?,
            amount: format_sen(r.get(13)?),
        })
    })?;
    let mut out = Vec::new();
    for r in rows {
        out.push(r?);
    }
    Ok(out)
}

/// Detach (unknock-off) an active allocation, restoring the open item's outstanding balance
/// and freeing the settlement voucher's unallocated balance without deleting the voucher.
pub fn unknock_allocation(conn: &mut Connection, allocation_id: i64) -> AppResult<()> {
    let tx = conn.transaction()?;
    let row: Option<(i64, i64, String, i64, Option<String>)> = tx
        .query_row(
            "SELECT open_item_id, settlement_document_id, allocation_date, amount_sen, reversed_on
             FROM allocations WHERE id = ?1",
            params![allocation_id],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?)),
        )
        .optional()?;
    let (open_item_id, settlement_doc_id, alloc_date, amt_sen, reversed_on) = row
        .ok_or_else(|| AppError::NotFound(format!("Allocation {} not found", allocation_id)))?;

    if reversed_on.is_some() {
        return Err(AppError::Conflict("Allocation is already reversed".into()));
    }

    let in_closed_fy: bool = tx
        .query_row(
            "SELECT 1 FROM fiscal_years WHERE ?1 BETWEEN start_date AND end_date AND closed = 1 LIMIT 1",
            params![alloc_date],
            |_| Ok(true),
        )
        .optional()?
        .unwrap_or(false);
    if in_closed_fy {
        return Err(AppError::Conflict(format!(
            "Cannot unknock allocation dated {} inside a closed fiscal year",
            alloc_date
        )));
    }

    tx.execute(
        "UPDATE open_items SET allocated_amount_sen = MAX(0, allocated_amount_sen - ?1) WHERE id = ?2",
        params![amt_sen, open_item_id],
    )?;
    tx.execute("DELETE FROM allocations WHERE id = ?1", params![allocation_id])?;

    record_audit(
        &tx,
        "KNOCKOFF_UNKNOCK",
        "allocations",
        &allocation_id.to_string(),
        &format!(
            "Unknocked RM{} from open item {} (settlement doc {})",
            format_sen(amt_sen),
            open_item_id,
            settlement_doc_id
        ),
    )?;
    tx.commit()?;
    Ok(())
}
