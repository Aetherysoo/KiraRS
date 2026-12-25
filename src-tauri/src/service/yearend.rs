use crate::error::{AppError, AppResult};
use crate::models::{YearCloseCommitRequest, YearCloseCommitResult, YearClosePreview};
use crate::money::{checked_add, format_sen};
use crate::service::masters::{check_fiscal_year_overlap, get_fiscal_year, record_audit};
use chrono::Utc;
use rusqlite::{params, Connection, OptionalExtension};

pub fn preview_year_close(conn: &Connection, fiscal_year_id: i64) -> AppResult<YearClosePreview> {
    let fy = get_fiscal_year(conn, fiscal_year_id)?;
    let mut warnings = Vec::new();
    if fy.closed {
        warnings.push("This fiscal year is already closed.".into());
    }

    let draft_count: i64 = conn.query_row(
        "SELECT COUNT(*) FROM documents WHERE status = 'DRAFT' AND date BETWEEN ?1 AND ?2",
        params![fy.start_date, fy.end_date],
        |r| r.get(0),
    )?;
    if draft_count > 0 {
        warnings.push(format!(
            "There are {} unposted DRAFT document(s) in this fiscal year.",
            draft_count
        ));
    }

    // Aggregate P&L lines in [start_date, end_date]
    let mut stmt = conn.prepare(
        "SELECT a.account_class,
                COALESCE(SUM(l.debit_sen), 0),
                COALESCE(SUM(l.credit_sen), 0)
         FROM journal_lines l
         JOIN documents d ON d.id = l.document_id
         JOIN accounts a ON a.id = l.account_id
         WHERE d.status = 'POSTED' AND d.date >= ?1 AND d.date <= ?2 AND a.statement_type = 'PL'
         GROUP BY a.account_class",
    )?;
    let rows = stmt.query_map(params![fy.start_date, fy.end_date], |r| {
        Ok((r.get::<_, String>(0)?, r.get::<_, i64>(1)?, r.get::<_, i64>(2)?))
    })?;

    let mut total_rev_sen: i64 = 0;
    let mut total_exp_sen: i64 = 0;
    for r in rows {
        let (cls, dr, cr) = r?;
        if cls == "REVENUE" {
            total_rev_sen = checked_add(total_rev_sen, cr - dr)?;
        } else {
            total_exp_sen = checked_add(total_exp_sen, dr - cr)?;
        }
    }
    let net_pl_sen = total_rev_sen - total_exp_sen;

    let bs_count: i64 = conn.query_row(
        "SELECT COUNT(DISTINCT a.id)
         FROM accounts a
         JOIN journal_lines l ON l.account_id = a.id
         JOIN documents d ON d.id = l.document_id
         WHERE d.status = 'POSTED' AND d.date <= ?1 AND a.statement_type = 'BS'",
        params![fy.end_date],
        |r| r.get(0),
    )?;

    Ok(YearClosePreview {
        fiscal_year_id: fy.id,
        label: fy.label,
        start_date: fy.start_date,
        end_date: fy.end_date,
        total_revenue: format_sen(total_rev_sen),
        total_expense: format_sen(total_exp_sen),
        net_profit_loss: format_sen(net_pl_sen),
        balance_sheet_accounts_count: bs_count as usize,
        can_close: !fy.closed && draft_count == 0,
        warnings,
    })
}

/// Atomically close the fiscal year:
/// 1. Post a closing JV on `fy.end_date` zeroing out all P&L accounts into Retained Earnings.
/// 2. Mark the fiscal year closed.
/// 3. Create the next fiscal year and post a balanced BF document (if needed) or record rollover.
pub fn commit_year_close(
    conn: &mut Connection,
    req: &YearCloseCommitRequest,
) -> AppResult<YearCloseCommitResult> {
    let preview = preview_year_close(conn, req.fiscal_year_id)?;
    if !preview.can_close {
        return Err(AppError::Conflict(format!(
            "Cannot close fiscal year: {}",
            preview.warnings.join(" ")
        )));
    }
    if req.next_start_date > req.next_end_date {
        return Err(AppError::validation(
            "INVALID_NEXT_FY",
            "Next fiscal year start date must be <= end date",
        ));
    }

    let tx = conn.transaction()?;
    check_fiscal_year_overlap(&tx, None, &req.next_start_date, &req.next_end_date)?;

    // Verify retained earnings account is an active BS EQUITY account
    let re_ok: Option<(String, String, i64)> = tx
        .query_row(
            "SELECT statement_type, account_class, active FROM accounts WHERE id = ?1",
            params![req.retained_earnings_account_id],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
        )
        .optional()?;
    match re_ok {
        Some((st, cls, 1)) if st == "BS" && cls == "EQUITY" => {}
        _ => {
            return Err(AppError::validation(
                "INVALID_RETAINED_EARNINGS",
                "Retained earnings account must be an active Balance Sheet EQUITY account",
            ));
        }
    }

    // Collect every P&L account net balance in [start_date, end_date]
    let mut pl_stmt = tx.prepare(
        "SELECT a.id, COALESCE(SUM(l.debit_sen - l.credit_sen), 0) AS net_dr
         FROM accounts a
         JOIN journal_lines l ON l.account_id = a.id
         JOIN documents d ON d.id = l.document_id
         WHERE d.status = 'POSTED' AND d.date >= ?1 AND d.date <= ?2 AND a.statement_type = 'PL'
         GROUP BY a.id
         HAVING net_dr != 0",
    )?;
    let pl_balances: Vec<(i64, i64)> = pl_stmt
        .query_map(params![preview.start_date, preview.end_date], |r| {
            Ok((r.get(0)?, r.get(1)?))
        })?
        .collect::<Result<_, _>>()?;
    drop(pl_stmt);

    let now = Utc::now().to_rfc3339();
    let close_ref = format!("CLOSE-{}", preview.label);

    // Build closing journal lines: reverse each P&L account's net balance, post net difference to Retained Earnings
    let mut closing_lines: Vec<(i64, i64, i64)> = Vec::new(); // (account_id, dr, cr)
    let mut total_dr: i64 = 0;
    let mut total_cr: i64 = 0;
    for (acc_id, net_dr) in &pl_balances {
        if *net_dr > 0 {
            // Account has debit balance -> credit it to zero
            closing_lines.push((*acc_id, 0, *net_dr));
            total_cr = checked_add(total_cr, *net_dr)?;
        } else {
            // Account has credit balance -> debit it to zero
            let amt = net_dr.abs();
            closing_lines.push((*acc_id, amt, 0));
            total_dr = checked_add(total_dr, amt)?;
        }
    }
    // Net profit = total_dr - total_cr (credit to Retained Earnings if positive; debit if net loss)
    let net_profit_sen = total_dr - total_cr;
    if net_profit_sen > 0 {
        closing_lines.push((req.retained_earnings_account_id, 0, net_profit_sen));
        total_cr = checked_add(total_cr, net_profit_sen)?;
    } else if net_profit_sen < 0 {
        let loss = net_profit_sen.abs();
        closing_lines.push((req.retained_earnings_account_id, loss, 0));
        total_dr = checked_add(total_dr, loss)?;
    }

    assert_eq!(total_dr, total_cr, "Closing entry must balance");

    tx.execute(
        "INSERT INTO documents (kind, ref_no, date, fiscal_year_id, payee_or_payer, reference,
         description, total_amount_sen, status, reconstructed_header, is_closing, created_at, posted_at)
         VALUES ('JV', ?1, ?2, ?3, '', ?1, ?4, ?5, 'POSTED', 0, 1, ?6, ?6)",
        params![
            close_ref,
            preview.end_date,
            req.fiscal_year_id,
            format!("Year-End Closing {}", preview.label),
            total_dr,
            now
        ],
    )?;
    let closing_doc_id = tx.last_insert_rowid();

    for (idx, (acc_id, dr, cr)) in closing_lines.iter().enumerate() {
        tx.execute(
            "INSERT INTO journal_lines (document_id, line_no, account_id, description, debit_sen, credit_sen)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
            params![
                closing_doc_id,
                (idx + 1) as i64,
                acc_id,
                format!("Year-End Closing {}", preview.label),
                dr,
                cr
            ],
        )?;
    }

    // Mark fiscal year closed
    tx.execute(
        "UPDATE fiscal_years SET closed = 1, closed_at = ?1, retained_earnings_account_id = ?2 WHERE id = ?3",
        params![now, req.retained_earnings_account_id, req.fiscal_year_id],
    )?;

    // Create next fiscal year
    tx.execute(
        "INSERT INTO fiscal_years (label, start_date, end_date, closed) VALUES (?1, ?2, ?3, 0)",
        params![req.next_year_label.trim(), req.next_start_date, req.next_end_date],
    )?;
    let next_fy_id = tx.last_insert_rowid();

    // Record a zero-impact rollover marker document (or memo) so audit trail links the new FY cleanly
    let open_ref = format!("OPEN-{}", req.next_year_label.trim());
    tx.execute(
        "INSERT INTO documents (kind, ref_no, date, fiscal_year_id, payee_or_payer, reference,
         description, total_amount_sen, status, reconstructed_header, created_at, posted_at)
         VALUES ('BF', ?1, ?2, ?3, '', ?1, ?4, 0, 'POSTED', 0, ?5, ?5)",
        params![
            open_ref,
            req.next_start_date,
            next_fy_id,
            format!("Opening Balance Carry-Forward from {}", preview.label),
            now
        ],
    )?;
    let opening_doc_id = tx.last_insert_rowid();

    record_audit(
        &tx,
        "YEAR_END_CLOSE",
        "fiscal_years",
        &req.fiscal_year_id.to_string(),
        &format!(
            "Closed {} (Net P&L RM{}) into Retained Earnings account {}; opened {}",
            preview.label,
            format_sen(net_profit_sen),
            req.retained_earnings_account_id,
            req.next_year_label
        ),
    )?;
    tx.commit()?;

    let next_fy = get_fiscal_year(conn, next_fy_id)?;
    Ok(YearCloseCommitResult {
        closed_fiscal_year_id: req.fiscal_year_id,
        next_fiscal_year: next_fy,
        closing_document_id: closing_doc_id,
        opening_document_id: opening_doc_id,
        net_profit_loss: format_sen(net_profit_sen),
    })
}
