use crate::error::{AppError, AppResult};
use crate::models::{
    AgingRow, FinancialLineRow, FinancialSection, GlAccountSection, GlLedgerEntry, Party,
    ReportFilter, ReportResult, StatementLine, TrialBalanceRow,
};
use crate::money::{checked_add, format_sen};
use crate::service::masters::get_company_profile;
use chrono::{NaiveDate, Utc};
use rusqlite::{params, Connection, OptionalExtension};
use std::collections::BTreeMap;

pub fn run_report(conn: &Connection, filter: &ReportFilter) -> AppResult<ReportResult> {
    let profile = get_company_profile(conn)?;
    let generated_at = Utc::now().to_rfc3339();

    match filter.kind.as_str() {
        "GL" => run_gl_report(conn, &profile.name, filter, generated_at),
        "TRIAL_BALANCE" => run_trial_balance(conn, &profile.name, filter, generated_at),
        "PROFIT_LOSS" => run_profit_loss(conn, &profile.name, filter, generated_at),
        "BALANCE_SHEET" => run_balance_sheet(conn, &profile.name, filter, generated_at),
        "AGING" => run_aging(conn, &profile.name, filter, generated_at),
        "STATEMENT" => run_statement(conn, &profile.name, filter, generated_at),
        other => Err(AppError::validation(
            "UNSUPPORTED_REPORT",
            format!("Unsupported report kind '{}'", other),
        )),
    }
}

fn empty_report(
    kind: &str,
    company_name: &str,
    title: String,
    date_from: Option<String>,
    date_to: String,
    generated_at: String,
) -> ReportResult {
    ReportResult {
        kind: kind.into(),
        company_name: company_name.to_string(),
        title,
        date_from,
        date_to,
        generated_at,
        gl_sections: None,
        trial_balance_rows: None,
        total_gross_debit: None,
        total_gross_credit: None,
        total_net_debit: None,
        total_net_credit: None,
        financial_sections: None,
        net_profit_loss: None,
        total_assets: None,
        total_equity_and_liabilities: None,
        aging_rows: None,
        aging_total: None,
        statement_party: None,
        statement_opening: None,
        statement_lines: None,
        statement_closing: None,
    }
}

fn run_trial_balance(
    conn: &Connection,
    company_name: &str,
    filter: &ReportFilter,
    generated_at: String,
) -> AppResult<ReportResult> {
    let mut sql = String::from(
        "SELECT a.id, a.code, a.name, a.statement_type, a.account_class,
                COALESCE(SUM(CASE WHEN d.id IS NOT NULL THEN l.debit_sen ELSE 0 END), 0) AS gross_dr,
                COALESCE(SUM(CASE WHEN d.id IS NOT NULL THEN l.credit_sen ELSE 0 END), 0) AS gross_cr
         FROM accounts a
         LEFT JOIN journal_lines l ON l.account_id = a.id
         LEFT JOIN documents d ON d.id = l.document_id AND d.status = 'POSTED' AND d.date <= ?1",
    );
    let mut bind: Vec<String> = vec![filter.date_to.clone()];
    if let Some(ref df) = filter.date_from {
        if !df.trim().is_empty() {
            sql.push_str(" AND (d.date >= ?2 OR d.kind = 'BF')");
            bind.push(df.trim().to_string());
        }
    }
    sql.push_str(" GROUP BY a.id ORDER BY a.sort_order ASC, a.code ASC");

    let mut stmt = conn.prepare(&sql)?;
    let refs: Vec<&dyn rusqlite::ToSql> = bind.iter().map(|s| s as &dyn rusqlite::ToSql).collect();
    let mapped = stmt.query_map(refs.as_slice(), |r| {
        Ok((
            r.get::<_, i64>(0)?,
            r.get::<_, String>(1)?,
            r.get::<_, String>(2)?,
            r.get::<_, String>(3)?,
            r.get::<_, String>(4)?,
            r.get::<_, i64>(5)?,
            r.get::<_, i64>(6)?,
        ))
    })?;

    let mut rows = Vec::new();
    let mut total_gross_dr: i64 = 0;
    let mut total_gross_cr: i64 = 0;
    let mut total_net_dr: i64 = 0;
    let mut total_net_cr: i64 = 0;

    for item in mapped {
        let (id, code, name, stmt_type, acc_class, gdr, gcr) = item?;
        if !filter.include_zero_balances && gdr == 0 && gcr == 0 {
            continue;
        }
        let net = gdr - gcr;
        let (ndr, ncr) = if net >= 0 { (net, 0) } else { (0, net.abs()) };
        total_gross_dr = checked_add(total_gross_dr, gdr)?;
        total_gross_cr = checked_add(total_gross_cr, gcr)?;
        total_net_dr = checked_add(total_net_dr, ndr)?;
        total_net_cr = checked_add(total_net_cr, ncr)?;

        rows.push(TrialBalanceRow {
            account_id: id,
            account_code: code,
            account_name: name,
            statement_type: stmt_type,
            account_class: acc_class,
            gross_debit: format_sen(gdr),
            gross_credit: format_sen(gcr),
            net_debit: format_sen(ndr),
            net_credit: format_sen(ncr),
        });
    }

    let mut res = empty_report(
        "TRIAL_BALANCE",
        company_name,
        format!("Trial Balance as at {}", filter.date_to),
        filter.date_from.clone(),
        filter.date_to.clone(),
        generated_at,
    );
    res.trial_balance_rows = Some(rows);
    res.total_gross_debit = Some(format_sen(total_gross_dr));
    res.total_gross_credit = Some(format_sen(total_gross_cr));
    res.total_net_debit = Some(format_sen(total_net_dr));
    res.total_net_credit = Some(format_sen(total_net_cr));
    Ok(res)
}

fn run_gl_report(
    conn: &Connection,
    company_name: &str,
    filter: &ReportFilter,
    generated_at: String,
) -> AppResult<ReportResult> {
    let date_from = filter
        .date_from
        .clone()
        .unwrap_or_else(|| "1900-01-01".into());
    let code_from = filter
        .account_code_from
        .clone()
        .unwrap_or_else(|| "".into());
    let code_to = filter
        .account_code_to
        .clone()
        .unwrap_or_else(|| "ZZZZZZ".into());

    let mut acct_stmt = conn.prepare(
        "SELECT id, code, name FROM accounts WHERE code >= ?1 AND code <= ?2 ORDER BY sort_order ASC, code ASC",
    )?;
    let accounts: Vec<(i64, String, String)> = acct_stmt
        .query_map(params![code_from, code_to], |r| {
            Ok((r.get(0)?, r.get(1)?, r.get(2)?))
        })?
        .collect::<Result<_, _>>()?;

    let mut sections = Vec::new();
    for (acc_id, code, name) in accounts {
        let opening_sen: i64 = conn.query_row(
            "SELECT COALESCE(SUM(l.debit_sen - l.credit_sen), 0)
             FROM journal_lines l
             JOIN documents d ON d.id = l.document_id
             WHERE l.account_id = ?1 AND d.status = 'POSTED' AND d.date < ?2",
            params![acc_id, date_from],
            |r| r.get(0),
        )?;

        let mut line_stmt = conn.prepare(
            "SELECT d.date, d.ref_no, d.kind,
                    CASE WHEN l.description != '' THEN l.description ELSE d.description END,
                    l.debit_sen, l.credit_sen
             FROM journal_lines l
             JOIN documents d ON d.id = l.document_id
             WHERE l.account_id = ?1 AND d.status = 'POSTED' AND d.date >= ?2 AND d.date <= ?3
             ORDER BY d.date ASC, d.id ASC, l.line_no ASC",
        )?;
        let rows: Vec<(String, String, String, String, i64, i64)> = line_stmt
            .query_map(params![acc_id, date_from, filter.date_to], |r| {
                Ok((
                    r.get(0)?,
                    r.get(1)?,
                    r.get(2)?,
                    r.get(3)?,
                    r.get(4)?,
                    r.get(5)?,
                ))
            })?
            .collect::<Result<_, _>>()?;

        if !filter.include_zero_balances && opening_sen == 0 && rows.is_empty() {
            continue;
        }

        let mut running = opening_sen;
        let mut total_dr: i64 = 0;
        let mut total_cr: i64 = 0;
        let mut entries = Vec::with_capacity(rows.len());

        for (dt, doc_ref, doc_kind, desc, dr, cr) in rows {
            running = checked_add(running, dr - cr)?;
            total_dr = checked_add(total_dr, dr)?;
            total_cr = checked_add(total_cr, cr)?;
            entries.push(GlLedgerEntry {
                date: dt,
                doc_ref,
                doc_kind,
                description: desc,
                debit: format_sen(dr),
                credit: format_sen(cr),
                running_balance: format_sen(running),
            });
        }

        sections.push(GlAccountSection {
            account_id: acc_id,
            account_code: code,
            account_name: name,
            opening_balance: format_sen(opening_sen),
            closing_balance: format_sen(running),
            total_debit: format_sen(total_dr),
            total_credit: format_sen(total_cr),
            entries,
        });
    }

    let mut res = empty_report(
        "GL",
        company_name,
        format!("General Ledger ({} to {})", date_from, filter.date_to),
        Some(date_from),
        filter.date_to.clone(),
        generated_at,
    );
    res.gl_sections = Some(sections);
    Ok(res)
}

fn run_profit_loss(
    conn: &Connection,
    company_name: &str,
    filter: &ReportFilter,
    generated_at: String,
) -> AppResult<ReportResult> {
    let date_from = filter
        .date_from
        .clone()
        .unwrap_or_else(|| "1900-01-01".into());

    let mut stmt = conn.prepare(
        "SELECT a.code, a.name, a.account_class, a.group_name,
                COALESCE(SUM(l.debit_sen), 0), COALESCE(SUM(l.credit_sen), 0)
         FROM accounts a
         JOIN journal_lines l ON l.account_id = a.id
         JOIN documents d ON d.id = l.document_id
         WHERE d.status = 'POSTED' AND d.is_closing = 0 AND d.date >= ?1 AND d.date <= ?2 AND a.statement_type = 'PL'
         GROUP BY a.id
         ORDER BY a.sort_order ASC, a.code ASC",
    )?;
    let rows = stmt.query_map(params![date_from, filter.date_to], |r| {
        Ok((
            r.get::<_, String>(0)?,
            r.get::<_, String>(1)?,
            r.get::<_, String>(2)?,
            r.get::<_, String>(3)?,
            r.get::<_, i64>(4)?,
            r.get::<_, i64>(5)?,
        ))
    })?;

    let mut rev_rows = Vec::new();
    let mut exp_rows = Vec::new();
    let mut rev_total: i64 = 0;
    let mut exp_total: i64 = 0;

    for r in rows {
        let (code, name, cls, grp, dr, cr) = r?;
        if cls == "REVENUE" {
            let amt = cr - dr;
            if !filter.include_zero_balances && amt == 0 {
                continue;
            }
            rev_total = checked_add(rev_total, amt)?;
            rev_rows.push(FinancialLineRow {
                account_code: code,
                account_name: name,
                group_name: grp,
                amount: format_sen(amt),
            });
        } else {
            let amt = dr - cr;
            if !filter.include_zero_balances && amt == 0 {
                continue;
            }
            exp_total = checked_add(exp_total, amt)?;
            exp_rows.push(FinancialLineRow {
                account_code: code,
                account_name: name,
                group_name: grp,
                amount: format_sen(amt),
            });
        }
    }

    let net_pl = rev_total - exp_total;
    let sections = vec![
        FinancialSection {
            title: "Revenue".into(),
            rows: rev_rows,
            subtotal: format_sen(rev_total),
        },
        FinancialSection {
            title: "Expenses".into(),
            rows: exp_rows,
            subtotal: format_sen(exp_total),
        },
    ];

    let mut res = empty_report(
        "PROFIT_LOSS",
        company_name,
        format!("Profit & Loss Statement ({} to {})", date_from, filter.date_to),
        Some(date_from),
        filter.date_to.clone(),
        generated_at,
    );
    res.financial_sections = Some(sections);
    res.net_profit_loss = Some(format_sen(net_pl));
    Ok(res)
}

fn run_balance_sheet(
    conn: &Connection,
    company_name: &str,
    filter: &ReportFilter,
    generated_at: String,
) -> AppResult<ReportResult> {
    let mut stmt = conn.prepare(
        "SELECT a.code, a.name, a.statement_type, a.account_class, a.group_name,
                COALESCE(SUM(l.debit_sen), 0), COALESCE(SUM(l.credit_sen), 0)
         FROM accounts a
         JOIN journal_lines l ON l.account_id = a.id
         JOIN documents d ON d.id = l.document_id
         WHERE d.status = 'POSTED' AND d.date <= ?1
         GROUP BY a.id
         ORDER BY a.sort_order ASC, a.code ASC",
    )?;
    let rows = stmt.query_map(params![filter.date_to], |r| {
        Ok((
            r.get::<_, String>(0)?,
            r.get::<_, String>(1)?,
            r.get::<_, String>(2)?,
            r.get::<_, String>(3)?,
            r.get::<_, String>(4)?,
            r.get::<_, i64>(5)?,
            r.get::<_, i64>(6)?,
        ))
    })?;

    let mut assets = Vec::new();
    let mut equity = Vec::new();
    let mut liabilities = Vec::new();
    let mut total_assets: i64 = 0;
    let mut total_equity: i64 = 0;
    let mut total_liabilities: i64 = 0;
    let mut current_pl_sen: i64 = 0; // Credit - Debit across all unclosed PL accounts

    for r in rows {
        let (code, name, stmt_type, cls, grp, dr, cr) = r?;
        if stmt_type == "PL" {
            current_pl_sen = checked_add(current_pl_sen, cr - dr)?;
            continue;
        }
        match cls.as_str() {
            "ASSET" => {
                let amt = dr - cr;
                if !filter.include_zero_balances && amt == 0 {
                    continue;
                }
                total_assets = checked_add(total_assets, amt)?;
                assets.push(FinancialLineRow {
                    account_code: code,
                    account_name: name,
                    group_name: grp,
                    amount: format_sen(amt),
                });
            }
            "EQUITY" => {
                let amt = cr - dr;
                if !filter.include_zero_balances && amt == 0 {
                    continue;
                }
                total_equity = checked_add(total_equity, amt)?;
                equity.push(FinancialLineRow {
                    account_code: code,
                    account_name: name,
                    group_name: grp,
                    amount: format_sen(amt),
                });
            }
            _ => {
                let amt = cr - dr;
                if !filter.include_zero_balances && amt == 0 {
                    continue;
                }
                total_liabilities = checked_add(total_liabilities, amt)?;
                liabilities.push(FinancialLineRow {
                    account_code: code,
                    account_name: name,
                    group_name: grp,
                    amount: format_sen(amt),
                });
            }
        }
    }

    if current_pl_sen != 0 {
        total_equity = checked_add(total_equity, current_pl_sen)?;
        equity.push(FinancialLineRow {
            account_code: "CURR-PL".into(),
            account_name: "Current Period Profit / (Loss)".into(),
            group_name: "EQUITY".into(),
            amount: format_sen(current_pl_sen),
        });
    }

    let total_eq_liab = checked_add(total_equity, total_liabilities)?;
    let sections = vec![
        FinancialSection {
            title: "Assets".into(),
            rows: assets,
            subtotal: format_sen(total_assets),
        },
        FinancialSection {
            title: "Equity".into(),
            rows: equity,
            subtotal: format_sen(total_equity),
        },
        FinancialSection {
            title: "Liabilities".into(),
            rows: liabilities,
            subtotal: format_sen(total_liabilities),
        },
    ];

    let mut res = empty_report(
        "BALANCE_SHEET",
        company_name,
        format!("Balance Sheet as at {}", filter.date_to),
        None,
        filter.date_to.clone(),
        generated_at,
    );
    res.financial_sections = Some(sections);
    res.net_profit_loss = Some(format_sen(current_pl_sen));
    res.total_assets = Some(format_sen(total_assets));
    res.total_equity_and_liabilities = Some(format_sen(total_eq_liab));
    Ok(res)
}

/// Historical AR/AP Aging as at `filter.date_to`:
/// Only includes open_items dated <= `date_to` and subtracts only allocations dated <= `date_to`.
fn run_aging(
    conn: &Connection,
    company_name: &str,
    filter: &ReportFilter,
    generated_at: String,
) -> AppResult<ReportResult> {
    let side = match filter.party_kind.as_deref() {
        Some("SUPPLIER") => "AP",
        _ => "AR",
    };
    let as_of = NaiveDate::parse_from_str(&filter.date_to, "%Y-%m-%d").map_err(|_| {
        AppError::validation("INVALID_DATE", format!("Invalid dateTo '{}'", filter.date_to))
    })?;

    let mut stmt = conn.prepare(
        "SELECT o.party_id, p.code, p.name, o.doc_date, o.due_date, o.original_amount_sen,
                COALESCE((SELECT SUM(a.amount_sen) FROM allocations a
                          WHERE a.open_item_id = o.id AND a.allocation_date <= ?1
                            AND (a.reversed_on IS NULL OR a.reversed_on > ?1)), 0) AS alloc_as_of
         FROM open_items o
         JOIN parties p ON p.id = o.party_id
         WHERE o.side = ?2 AND o.doc_date <= ?1
           AND (o.reversed_on IS NULL OR o.reversed_on > ?1)
         ORDER BY p.code ASC, o.doc_date ASC",
    )?;
    let rows = stmt.query_map(params![filter.date_to, side], |r| {
        Ok((
            r.get::<_, i64>(0)?,
            r.get::<_, String>(1)?,
            r.get::<_, String>(2)?,
            r.get::<_, String>(3)?,
            r.get::<_, Option<String>>(4)?,
            r.get::<_, i64>(5)?,
            r.get::<_, i64>(6)?,
        ))
    })?;

    // (party_code, party_id, party_name) -> [current, d30, d60, d90, over90]
    let mut by_party: BTreeMap<(String, i64, String), [i64; 5]> = BTreeMap::new();
    let mut grand_total: i64 = 0;

    for r in rows {
        let (pid, pcode, pname, doc_date, due_date, orig, alloc) = r?;
        let outstanding = orig - alloc;
        if outstanding <= 0 {
            continue;
        }
        let ref_date_str = due_date.as_deref().unwrap_or(&doc_date);
        let ref_date = NaiveDate::parse_from_str(ref_date_str, "%Y-%m-%d").unwrap_or(as_of);
        let age_days = (as_of - ref_date).num_days();
        let bucket = if age_days <= 0 {
            0
        } else if age_days <= 30 {
            1
        } else if age_days <= 60 {
            2
        } else if age_days <= 90 {
            3
        } else {
            4
        };
        let entry = by_party.entry((pcode, pid, pname)).or_insert([0; 5]);
        entry[bucket] = checked_add(entry[bucket], outstanding)?;
        grand_total = checked_add(grand_total, outstanding)?;
    }

    // Subtract unallocated Credit Notes (SCN/PCN) and Receipts/Payments (RV/PV) as at date_to
    // so Aging Total matches the party's true account balance.
    let (cn_kind, vch_kind) = if side == "AP" {
        ("PCN", "PV")
    } else {
        ("SCN", "RV")
    };
    let mut settle_stmt = conn.prepare(
        "SELECT d.party_id, p.code, p.name, d.date, d.total_amount_sen,
                COALESCE((SELECT SUM(a.amount_sen) FROM allocations a
                          WHERE a.settlement_document_id = d.id
                            AND a.allocation_date <= ?1
                            AND (a.reversed_on IS NULL OR a.reversed_on > ?1)), 0) AS alloc_as_of
         FROM documents d
         JOIN parties p ON p.id = d.party_id
         WHERE d.status = 'POSTED'
           AND d.reversal_of IS NULL
           AND d.party_id IS NOT NULL
           AND d.kind IN (?2, ?3)
           AND d.date <= ?1
           AND NOT EXISTS (
               SELECT 1 FROM documents r
               WHERE r.reversal_of = d.id AND r.status = 'POSTED' AND r.date <= ?1
           )
         ORDER BY p.code ASC, d.date ASC",
    )?;
    let settle_rows = settle_stmt.query_map(params![filter.date_to, cn_kind, vch_kind], |r| {
        Ok((
            r.get::<_, i64>(0)?,
            r.get::<_, String>(1)?,
            r.get::<_, String>(2)?,
            r.get::<_, String>(3)?,
            r.get::<_, i64>(4)?,
            r.get::<_, i64>(5)?,
        ))
    })?;

    for r in settle_rows {
        let (pid, pcode, pname, doc_date, total_sen, alloc) = r?;
        let unallocated = total_sen - alloc;
        if unallocated <= 0 {
            continue;
        }
        let ref_date = NaiveDate::parse_from_str(&doc_date, "%Y-%m-%d").unwrap_or(as_of);
        let age_days = (as_of - ref_date).num_days();
        let bucket = if age_days <= 0 {
            0
        } else if age_days <= 30 {
            1
        } else if age_days <= 60 {
            2
        } else if age_days <= 90 {
            3
        } else {
            4
        };
        let entry = by_party.entry((pcode, pid, pname)).or_insert([0; 5]);
        entry[bucket] = checked_add(entry[bucket], -unallocated)?;
        grand_total = checked_add(grand_total, -unallocated)?;
    }

    let mut aging_rows = Vec::new();
    for ((pcode, pid, pname), b) in by_party {
        let tot = b[0] + b[1] + b[2] + b[3] + b[4];
        if tot == 0 && b == [0; 5] {
            continue;
        }
        aging_rows.push(AgingRow {
            party_id: pid,
            party_code: pcode,
            party_name: pname,
            current: format_sen(b[0]),
            days30: format_sen(b[1]),
            days60: format_sen(b[2]),
            days90: format_sen(b[3]),
            over90: format_sen(b[4]),
            total: format_sen(tot),
        });
    }

    let title = if side == "AP" {
        format!("Accounts Payable (Creditor) Aging as at {}", filter.date_to)
    } else {
        format!("Accounts Receivable (Debtor) Aging as at {}", filter.date_to)
    };
    let mut res = empty_report(
        "AGING",
        company_name,
        title,
        None,
        filter.date_to.clone(),
        generated_at,
    );
    res.aging_rows = Some(aging_rows);
    res.aging_total = Some(format_sen(grand_total));
    Ok(res)
}

fn run_statement(
    conn: &Connection,
    company_name: &str,
    filter: &ReportFilter,
    generated_at: String,
) -> AppResult<ReportResult> {
    let party_id = filter.party_id.ok_or_else(|| {
        AppError::field_error(
            "VALIDATION_ERROR",
            "Party is required for Statement of Account",
            "partyId",
            "Select a customer or supplier",
        )
    })?;
    let date_from = filter
        .date_from
        .clone()
        .unwrap_or_else(|| "1900-01-01".into());

    let party = conn
        .query_row(
            "SELECT id, code, name, kind, address, contact_person, phone, email,
                    credit_limit_sen, payment_terms_days, control_account_id, active, source_id
             FROM parties WHERE id = ?1",
            params![party_id],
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
        .optional()?
        .ok_or_else(|| AppError::NotFound(format!("Party {} not found", party_id)))?;

    // Collect open_items + reversals + allocations + allocation reversals for this party
    let mut txns: Vec<(String, String, String, String, i64, i64)> = Vec::new();
    let mut oi_stmt = conn.prepare(
        "SELECT doc_date, doc_ref, doc_kind, side, original_amount_sen, reversed_on
         FROM open_items WHERE party_id = ?1 AND doc_date <= ?2 ORDER BY doc_date ASC, id ASC",
    )?;
    for r in oi_stmt.query_map(params![party_id, filter.date_to], |r| {
        Ok((
            r.get::<_, String>(0)?,
            r.get::<_, String>(1)?,
            r.get::<_, String>(2)?,
            r.get::<_, String>(3)?,
            r.get::<_, i64>(4)?,
            r.get::<_, Option<String>>(5)?,
        ))
    })? {
        let (dt, dref, dkind, side, amt, rev_on) = r?;
        let (dr, cr) = if side == "AR" { (amt, 0) } else { (0, amt) };
        txns.push((dt, dref.clone(), dkind.clone(), format!("{} Document", side), dr, cr));
        if let Some(rd) = rev_on {
            if rd <= filter.date_to {
                txns.push((rd, format!("REV-{}", dref), dkind, format!("Reversal of {}", dref), cr, dr));
            }
        }
    }

    // Include posted Credit Notes (SCN/PCN) and Receipts/Payments (RV/PV) + reversals directly
    let mut cn_stmt = conn.prepare(
        "SELECT date, ref_no, kind, description, total_amount_sen, reversal_of
         FROM documents
         WHERE party_id = ?1 AND status = 'POSTED' AND kind IN ('SCN', 'PCN', 'RV', 'PV') AND date <= ?2
         ORDER BY date ASC, id ASC",
    )?;
    for r in cn_stmt.query_map(params![party_id, filter.date_to], |r| {
        Ok((
            r.get::<_, String>(0)?,
            r.get::<_, String>(1)?,
            r.get::<_, String>(2)?,
            r.get::<_, String>(3)?,
            r.get::<_, i64>(4)?,
            r.get::<_, Option<i64>>(5)?,
        ))
    })? {
        let (dt, dref, dkind, desc, amt, rev_of) = r?;
        let is_rev = rev_of.is_some();
        let (dr, cr, default_desc) = match (dkind.as_str(), is_rev) {
            ("SCN", false) => (0, amt, "Sales Credit Note"),
            ("SCN", true) => (amt, 0, "Reversal of Sales Credit Note"),
            ("PCN", false) => (amt, 0, "Purchase Credit Note"),
            ("PCN", true) => (0, amt, "Reversal of Purchase Credit Note"),
            ("RV", false) => (0, amt, "Receipt Voucher"),
            ("RV", true) => (amt, 0, "Reversal of Receipt Voucher"),
            ("PV", false) => (amt, 0, "Payment Voucher"),
            ("PV", true) => (0, amt, "Reversal of Payment Voucher"),
            _ => (0, 0, "Settlement Document"),
        };
        let label = if desc.trim().is_empty() {
            default_desc.to_string()
        } else {
            desc
        };
        txns.push((dt, dref, dkind, label, dr, cr));
    }

    let mut alloc_stmt = conn.prepare(
        "SELECT a.allocation_date, d.ref_no, d.kind, o.side, o.doc_ref, a.amount_sen, a.reversed_on
         FROM allocations a
         JOIN open_items o ON o.id = a.open_item_id
         JOIN documents d ON d.id = a.settlement_document_id
         WHERE o.party_id = ?1 AND a.allocation_date <= ?2 AND d.kind NOT IN ('SCN', 'PCN', 'RV', 'PV')
         ORDER BY a.allocation_date ASC, a.id ASC",
    )?;
    for r in alloc_stmt.query_map(params![party_id, filter.date_to], |r| {
        Ok((
            r.get::<_, String>(0)?,
            r.get::<_, String>(1)?,
            r.get::<_, String>(2)?,
            r.get::<_, String>(3)?,
            r.get::<_, String>(4)?,
            r.get::<_, i64>(5)?,
            r.get::<_, Option<String>>(6)?,
        ))
    })? {
        let (dt, dref, dkind, side, target_ref, amt, rev_on) = r?;
        let (dr, cr) = if side == "AR" { (0, amt) } else { (amt, 0) };
        txns.push((dt, dref.clone(), dkind.clone(), format!("Knock-off against {}", target_ref), dr, cr));
        if let Some(rd) = rev_on {
            if rd <= filter.date_to {
                txns.push((rd, format!("REV-{}", dref), dkind, format!("Reversal of knock-off {}", dref), cr, dr));
            }
        }
    }

    txns.sort_by(|a, b| a.0.cmp(&b.0).then_with(|| a.1.cmp(&b.1)));

    let mut opening: i64 = 0;
    let mut lines = Vec::new();
    let mut running: i64 = 0;
    for (dt, dref, dkind, desc, dr, cr) in txns {
        if dt < date_from {
            opening = checked_add(opening, dr - cr)?;
            running = opening;
        } else {
            running = checked_add(running, dr - cr)?;
            lines.push(StatementLine {
                date: dt,
                doc_ref: dref,
                doc_kind: dkind,
                description: desc,
                debit: format_sen(dr),
                credit: format_sen(cr),
                balance: format_sen(running),
            });
        }
    }

    let mut res = empty_report(
        "STATEMENT",
        company_name,
        format!("Statement of Account — {} ({} to {})", party.name, date_from, filter.date_to),
        Some(date_from),
        filter.date_to.clone(),
        generated_at,
    );
    res.statement_party = Some(party);
    res.statement_opening = Some(format_sen(opening));
    res.statement_lines = Some(lines);
    res.statement_closing = Some(format_sen(running));
    Ok(res)
}
