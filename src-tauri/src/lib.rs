pub mod commands;
pub mod db;
pub mod error;
pub mod models;
pub mod money;
pub mod service;

pub fn run() {
    tauri::Builder::default()
        .manage(commands::AppState::default())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .invoke_handler(tauri::generate_handler![
            commands::company_create,
            commands::company_open,
            commands::company_save_profile,
            commands::company_delete,
            commands::fiscal_year_list,
            commands::fiscal_year_save,
            commands::doc_sequence_list,
            commands::doc_sequence_save,
            commands::account_list,
            commands::account_save,
            commands::account_delete,
            commands::party_list,
            commands::party_save,
            commands::party_delete,
            commands::document_list,
            commands::document_get,
            commands::document_save,
            commands::document_post,
            commands::document_reverse,
            commands::document_delete,
            commands::import_preview,
            commands::import_commit,
            commands::open_item_list,
            commands::allocation_apply,
            commands::allocation_list,
            commands::allocation_unknock,
            commands::year_close_preview,
            commands::year_close_commit,
            commands::report_run,
            commands::csv_export,
            commands::file_write_bytes,
            commands::app_get_version,
            commands::app_check_update,
            commands::app_install_update,
        ])
        .run(tauri::generate_context!())
        .expect("failed to run application");
}

#[cfg(test)]
mod tests {
    use crate::db::open_connection;
    use crate::models::{
        AccountInput, AllocationEntryInput, AllocationRequest, CompanyProfileInput,
        CsvExportRequest, DocumentRecord, JournalLine, PartyInput, ReportFilter,
        YearCloseCommitRequest,
    };
    use crate::service::{csv_export, dbf_import, knockoff, masters, posting, reports, yearend};
    use std::path::Path;
    use tempfile::tempdir;

    fn setup_test_company() -> (tempfile::TempDir, rusqlite::Connection, i64, i64) {
        let dir = tempdir().unwrap();
        let db_path = dir.path().join("test.db");
        let conn = open_connection(&db_path).unwrap();
        masters::init_company(
            &conn,
            &CompanyProfileInput {
                name: "Test Sdn Bhd".into(),
                reg_no: "202501000001".into(),
                address1: "Kuching".into(),
                address2: "".into(),
                address3: "".into(),
                phone: "".into(),
                email: "".into(),
                base_currency: "MYR".into(),
            },
            "2025-01-01",
            "2025-12-31",
        )
        .unwrap();

        let bank = masters::save_account(
            &conn,
            &AccountInput {
                id: None,
                code: "7600-00".into(),
                name: "AmBank".into(),
                statement_type: "BS".into(),
                account_class: "ASSET".into(),
                normal_balance: "DR".into(),
                group_name: "BANK BALANCES".into(),
                is_control_ar: false,
                is_control_ap: false,
                is_cash_bank: true,
                opening_balance: "0.00".into(),
                active: true,
                sort_order: 1,
            },
        )
        .unwrap();

        let sales = masters::save_account(
            &conn,
            &AccountInput {
                id: None,
                code: "3000-00".into(),
                name: "Sales Revenue".into(),
                statement_type: "PL".into(),
                account_class: "REVENUE".into(),
                normal_balance: "CR".into(),
                group_name: "REVENUE".into(),
                is_control_ar: false,
                is_control_ap: false,
                is_cash_bank: false,
                opening_balance: "0.00".into(),
                active: true,
                sort_order: 2,
            },
        )
        .unwrap();

        (dir, conn, bank.id, sales.id)
    }

    #[test]
    fn posting_enforces_balance_immutability_reversal_and_closed_period() {
        let (_dir, mut conn, bank_id, sales_id) = setup_test_company();

        // 1. Unbalanced draft can save, but fails to post
        let unbalanced = posting::save_draft_document(
            &mut conn,
            &DocumentRecord {
                id: None,
                kind: "RV".into(),
                ref_no: "".into(),
                date: "2025-05-10".into(),
                due_date: None,
                fiscal_year_id: None,
                party_id: None,
                party_code: None,
                party_name: None,
                payee_or_payer: "Walk-in Customer".into(),
                reference: "".into(),
                description: "Receiving Voucher test".into(),
                total_amount: "0.00".into(),
                status: "DRAFT".into(),
                reversal_of: None,
                reconstructed_header: false,
                source_id: None,
                created_at: None,
                posted_at: None,
                lines: vec![
                    JournalLine {
                        id: None,
                        line_no: 1,
                        account_id: bank_id,
                        account_code: None,
                        account_name: None,
                        party_id: None,
                        description: "Cash in".into(),
                        debit: "100.00".into(),
                        credit: "0.00".into(),
                        source_id: None,
                    },
                    JournalLine {
                        id: None,
                        line_no: 2,
                        account_id: sales_id,
                        account_code: None,
                        account_name: None,
                        party_id: None,
                        description: "Sales".into(),
                        debit: "0.00".into(),
                        credit: "90.00".into(),
                        source_id: None,
                    },
                ],
            },
        )
        .unwrap();
        assert!(posting::post_document(&mut conn, unbalanced.id.unwrap()).is_err());

        // 2. Fix balance and post
        let mut fixed = unbalanced;
        fixed.lines[1].credit = "100.00".into();
        let saved = posting::save_draft_document(&mut conn, &fixed).unwrap();
        let posted = posting::post_document(&mut conn, saved.id.unwrap()).unwrap();
        assert_eq!(posted.status, "POSTED");
        assert_eq!(posted.total_amount, "100.00");

        // 3. Immutable after posting
        assert!(posting::save_draft_document(&mut conn, &posted).is_err());

        // 4. Reverse posted document
        let rev = posting::reverse_document(&mut conn, posted.id.unwrap(), "2025-05-11", "Mistake").unwrap();
        assert_eq!(rev.status, "POSTED");
        assert_eq!(rev.reversal_of, posted.id);
        // Double reversal rejected
        assert!(posting::reverse_document(&mut conn, posted.id.unwrap(), "2025-05-12", "Again").is_err());

        // 5. Net Trial Balance should now be 0.00 after reversal
        let tb = reports::run_report(
            &conn,
            &ReportFilter {
                kind: "TRIAL_BALANCE".into(),
                date_from: Some("2025-01-01".into()),
                date_to: "2025-12-31".into(),
                account_code_from: None,
                account_code_to: None,
                party_id: None,
                party_kind: None,
                include_zero_balances: false,
            },
        )
        .unwrap();
        assert_eq!(tb.total_net_debit.as_deref(), Some("0.00"));
        assert_eq!(tb.total_net_credit.as_deref(), Some("0.00"));

        // 6. Closed fiscal period rejects posting
        conn.execute("UPDATE fiscal_years SET closed = 1", []).unwrap();
        let blocked = posting::save_draft_document(
            &mut conn,
            &DocumentRecord {
                id: None,
                kind: "JV".into(),
                ref_no: "JV25/999".into(),
                date: "2025-06-01".into(),
                due_date: None,
                fiscal_year_id: None,
                party_id: None,
                party_code: None,
                party_name: None,
                payee_or_payer: "".into(),
                reference: "".into(),
                description: "Closed period".into(),
                total_amount: "0.00".into(),
                status: "DRAFT".into(),
                reversal_of: None,
                reconstructed_header: false,
                source_id: None,
                created_at: None,
                posted_at: None,
                lines: vec![JournalLine {
                    id: None,
                    line_no: 1,
                    account_id: bank_id,
                    account_code: None,
                    account_name: None,
                    party_id: None,
                    description: "".into(),
                    debit: "10.00".into(),
                    credit: "0.00".into(),
                    source_id: None,
                }],
            },
        );
        assert!(blocked.is_err());
    }

    #[test]
    fn csv_export_writes_utf8_bom_and_escapes_commas_and_quotes() {
        let dir = tempdir().unwrap();
        let out = dir.path().join("export.csv");
        let res = csv_export::export_csv(&CsvExportRequest {
            file_path: out.to_string_lossy().to_string(),
            headers: vec!["Code".into(), "Name".into(), "Amount".into()],
            rows: vec![vec![
                "7600-00".into(),
                "AmBank, \"Main\" Branch".into(),
                "1234.56".into(),
            ]],
        })
        .unwrap();
        assert_eq!(res.rows_written, 1);
        let bytes = std::fs::read(&out).unwrap();
        assert_eq!(&bytes[0..3], &[0xEF, 0xBB, 0xBF]);
        let content = String::from_utf8(bytes[3..].to_vec()).unwrap();
        assert!(content.contains("\"AmBank, \"\"Main\"\" Branch\""));
    }

    #[test]
    fn co7_dbf_import_matches_measured_fy2025_parity() {
        let co7_dir = r"C:\Users\alvin\Downloads\co7\co7";
        if !Path::new(co7_dir).exists() {
            return;
        }
        let dir = tempdir().unwrap();
        let db_path = dir.path().join("co7.db");
        let mut conn = open_connection(&db_path).unwrap();

        let preview = dbf_import::preview_wkacc_import(&conn, co7_dir).unwrap();
        assert!(!preview.already_imported);
        assert_eq!(preview.company_name, "TANI DAN RAKAN RAKAN SDN BHD");
        assert_eq!(preview.gross_debit, "408213.90");
        assert_eq!(preview.gross_credit, "408213.90");
        assert!(preview
            .exceptions
            .iter()
            .any(|e| e.category == "UNBALANCED_DOCUMENT" && e.source_id == "DJS/2601-008"));
        assert!(preview
            .exceptions
            .iter()
            .any(|e| e.category == "RECONSTRUCTED_HEADER" && e.source_id == "BC25/009"));

        let commit = dbf_import::commit_wkacc_import(&mut conn, co7_dir).unwrap();
        assert!(commit.batch_id > 0);

        // Duplicate import must be rejected
        assert!(dbf_import::commit_wkacc_import(&mut conn, co7_dir).is_err());

        // Verify FY2025 active GL lines (176) and distinct docs (70)
        let fy25_lines: i64 = conn
            .query_row(
                "SELECT COUNT(*) FROM journal_lines l JOIN documents d ON d.id = l.document_id
                 WHERE d.status = 'POSTED' AND d.date <= '2025-12-31'",
                [],
                |r| r.get(0),
            )
            .unwrap();
        let fy25_docs: i64 = conn
            .query_row(
                "SELECT COUNT(*) FROM documents WHERE status = 'POSTED' AND date <= '2025-12-31'",
                [],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(fy25_lines, 176);
        assert_eq!(fy25_docs, 70);

        // Verify Trial Balance through 2025-12-31: gross = 408213.90, net = 322303.22
        let tb = reports::run_report(
            &conn,
            &ReportFilter {
                kind: "TRIAL_BALANCE".into(),
                date_from: None,
                date_to: "2025-12-31".into(),
                account_code_from: None,
                account_code_to: None,
                party_id: None,
                party_kind: None,
                include_zero_balances: false,
            },
        )
        .unwrap();
        assert_eq!(tb.total_gross_debit.as_deref(), Some("408213.90"));
        assert_eq!(tb.total_gross_credit.as_deref(), Some("408213.90"));
        assert_eq!(tb.total_net_debit.as_deref(), Some("322303.22"));
        assert_eq!(tb.total_net_credit.as_deref(), Some("322303.22"));
    }

    #[test]
    fn phase2_knockoff_aging_balance_sheet_and_yearend_rollover() {
        let (_dir, mut conn, bank_id, sales_id) = setup_test_company();

        let ar_acct = masters::save_account(
            &conn,
            &AccountInput {
                id: None,
                code: "7100-00".into(),
                name: "Trade Debtors".into(),
                statement_type: "BS".into(),
                account_class: "ASSET".into(),
                normal_balance: "DR".into(),
                group_name: "CURRENT ASSETS".into(),
                is_control_ar: true,
                is_control_ap: false,
                is_cash_bank: false,
                opening_balance: "0.00".into(),
                active: true,
                sort_order: 3,
            },
        )
        .unwrap();

        let re_acct = masters::save_account(
            &conn,
            &AccountInput {
                id: None,
                code: "9100-00".into(),
                name: "Retained Earnings".into(),
                statement_type: "BS".into(),
                account_class: "EQUITY".into(),
                normal_balance: "CR".into(),
                group_name: "EQUITY".into(),
                is_control_ar: false,
                is_control_ap: false,
                is_cash_bank: false,
                opening_balance: "0.00".into(),
                active: true,
                sort_order: 4,
            },
        )
        .unwrap();

        let cust = masters::save_party(
            &conn,
            &PartyInput {
                id: None,
                code: "C001-00".into(),
                name: "Borneo Traders Sdn Bhd".into(),
                kind: "CUSTOMER".into(),
                address: "Sibu".into(),
                contact_person: "Ali".into(),
                phone: "084-123456".into(),
                email: "ali@example.com".into(),
                credit_limit: "10000.00".into(),
                payment_terms_days: 30,
                control_account_id: Some(ar_acct.id),
                active: true,
            },
        )
        .unwrap();

        // 1. Post Sales Invoice RM500.00 on 2025-06-01 (due 2025-07-01) -> creates open item
        let inv = posting::save_draft_document(
            &mut conn,
            &DocumentRecord {
                id: None,
                kind: "SINV".into(),
                ref_no: "INV25/001".into(),
                date: "2025-06-01".into(),
                due_date: Some("2025-07-01".into()),
                fiscal_year_id: None,
                party_id: Some(cust.id),
                party_code: None,
                party_name: None,
                payee_or_payer: cust.name.clone(),
                reference: "PO-1".into(),
                description: "Goods sold".into(),
                total_amount: "0.00".into(),
                status: "DRAFT".into(),
                reversal_of: None,
                reconstructed_header: false,
                source_id: None,
                created_at: None,
                posted_at: None,
                lines: vec![
                    JournalLine {
                        id: None,
                        line_no: 1,
                        account_id: ar_acct.id,
                        account_code: None,
                        account_name: None,
                        party_id: Some(cust.id),
                        description: "AR".into(),
                        debit: "500.00".into(),
                        credit: "0.00".into(),
                        source_id: None,
                    },
                    JournalLine {
                        id: None,
                        line_no: 2,
                        account_id: sales_id,
                        account_code: None,
                        account_name: None,
                        party_id: Some(cust.id),
                        description: "Sales".into(),
                        debit: "0.00".into(),
                        credit: "500.00".into(),
                        source_id: None,
                    },
                ],
            },
        )
        .unwrap();
        let inv = posting::post_document(&mut conn, inv.id.unwrap()).unwrap();
        let open_items = knockoff::list_open_items(&conn, Some(cust.id), Some("AR")).unwrap();
        assert_eq!(open_items.len(), 1);
        assert_eq!(open_items[0].outstanding_amount, "500.00");

        // 2. Post Receiving Voucher RM200.00 on 2025-08-15 and partially knock off RM200.00
        let rv = posting::save_draft_document(
            &mut conn,
            &DocumentRecord {
                id: None,
                kind: "RV".into(),
                ref_no: "RV25/001".into(),
                date: "2025-08-15".into(),
                due_date: None,
                fiscal_year_id: None,
                party_id: Some(cust.id),
                party_code: None,
                party_name: None,
                payee_or_payer: cust.name.clone(),
                reference: "TT-01".into(),
                description: "Partial payment".into(),
                total_amount: "0.00".into(),
                status: "DRAFT".into(),
                reversal_of: None,
                reconstructed_header: false,
                source_id: None,
                created_at: None,
                posted_at: None,
                lines: vec![
                    JournalLine {
                        id: None,
                        line_no: 1,
                        account_id: bank_id,
                        account_code: None,
                        account_name: None,
                        party_id: None,
                        description: "Bank in".into(),
                        debit: "200.00".into(),
                        credit: "0.00".into(),
                        source_id: None,
                    },
                    JournalLine {
                        id: None,
                        line_no: 2,
                        account_id: ar_acct.id,
                        account_code: None,
                        account_name: None,
                        party_id: Some(cust.id),
                        description: "Settle AR".into(),
                        debit: "0.00".into(),
                        credit: "200.00".into(),
                        source_id: None,
                    },
                ],
            },
        )
        .unwrap();
        let rv = posting::post_document(&mut conn, rv.id.unwrap()).unwrap();

        // Over-allocation must be rejected
        let over = knockoff::apply_allocations(
            &mut conn,
            &AllocationRequest {
                settlement_document_id: rv.id.unwrap(),
                allocation_date: "2025-08-15".into(),
                entries: vec![AllocationEntryInput {
                    open_item_id: open_items[0].id,
                    amount: "250.00".into(),
                }],
            },
        );
        assert!(over.is_err());

        // Valid partial knock-off RM200.00
        let alloc = knockoff::apply_allocations(
            &mut conn,
            &AllocationRequest {
                settlement_document_id: rv.id.unwrap(),
                allocation_date: "2025-08-15".into(),
                entries: vec![AllocationEntryInput {
                    open_item_id: open_items[0].id,
                    amount: "200.00".into(),
                }],
            },
        )
        .unwrap();
        assert_eq!(alloc.total_allocated, "200.00");

        // 3. Historical Aging check:
        //    As at 2025-07-15 (before RV on 2025-08-15): RM500.00 in 1-30 days bucket
        let aging_before = reports::run_report(
            &conn,
            &ReportFilter {
                kind: "AGING".into(),
                date_from: None,
                date_to: "2025-07-15".into(),
                account_code_from: None,
                account_code_to: None,
                party_id: None,
                party_kind: Some("CUSTOMER".into()),
                include_zero_balances: false,
            },
        )
        .unwrap();
        assert_eq!(aging_before.aging_total.as_deref(), Some("500.00"));
        assert_eq!(aging_before.aging_rows.as_ref().unwrap()[0].days30, "500.00");

        //    As at 2025-09-15 (after RV on 2025-08-15): RM300.00 in 61-90 days bucket
        let aging_after = reports::run_report(
            &conn,
            &ReportFilter {
                kind: "AGING".into(),
                date_from: None,
                date_to: "2025-09-15".into(),
                account_code_from: None,
                account_code_to: None,
                party_id: None,
                party_kind: Some("CUSTOMER".into()),
                include_zero_balances: false,
            },
        )
        .unwrap();
        assert_eq!(aging_after.aging_total.as_deref(), Some("300.00"));
        assert_eq!(aging_after.aging_rows.as_ref().unwrap()[0].days90, "300.00");

        // 4. Balanced Balance Sheet as at 2025-12-31 (Assets 500 == Equity+Liab 500)
        let bs = reports::run_report(
            &conn,
            &ReportFilter {
                kind: "BALANCE_SHEET".into(),
                date_from: None,
                date_to: "2025-12-31".into(),
                account_code_from: None,
                account_code_to: None,
                party_id: None,
                party_kind: None,
                include_zero_balances: false,
            },
        )
        .unwrap();
        assert_eq!(bs.total_assets.as_deref(), Some("500.00"));
        assert_eq!(bs.total_equity_and_liabilities.as_deref(), Some("500.00"));

        // 5. Year-End Closing rolls RM500.00 profit into Retained Earnings and zeroes P&L
        let fys = masters::list_fiscal_years(&conn).unwrap();
        let prev = yearend::preview_year_close(&conn, fys[0].id).unwrap();
        assert!(prev.can_close);
        assert_eq!(prev.net_profit_loss, "500.00");

        let closed = yearend::commit_year_close(
            &mut conn,
            &YearCloseCommitRequest {
                fiscal_year_id: fys[0].id,
                retained_earnings_account_id: re_acct.id,
                next_year_label: "FY2026".into(),
                next_start_date: "2026-01-01".into(),
                next_end_date: "2026-12-31".into(),
            },
        )
        .unwrap();
        assert_eq!(closed.net_profit_loss, "500.00");

        // Post-close Balance Sheet still balances (Assets 500 == Retained Earnings 500, Current P&L = 0)
        let bs_after = reports::run_report(
            &conn,
            &ReportFilter {
                kind: "BALANCE_SHEET".into(),
                date_from: None,
                date_to: "2025-12-31".into(),
                account_code_from: None,
                account_code_to: None,
                party_id: None,
                party_kind: None,
                include_zero_balances: false,
            },
        )
        .unwrap();
        assert_eq!(bs_after.total_assets.as_deref(), Some("500.00"));
        assert_eq!(bs_after.total_equity_and_liabilities.as_deref(), Some("500.00"));
        assert_eq!(bs_after.net_profit_loss.as_deref(), Some("0.00"));

        // Historical P&L for closed FY2025 must STILL report RM500.00 operating profit
        let pl_hist = reports::run_report(
            &conn,
            &ReportFilter {
                kind: "PROFIT_LOSS".into(),
                date_from: Some("2025-01-01".into()),
                date_to: "2025-12-31".into(),
                account_code_from: None,
                account_code_to: None,
                party_id: None,
                party_kind: None,
                include_zero_balances: false,
            },
        )
        .unwrap();
        assert_eq!(pl_hist.net_profit_loss.as_deref(), Some("500.00"));
        let _ = inv;
    }

    #[test]
    fn reversals_adjust_open_items_allocations_and_historical_aging() {
        let (_dir, mut conn, bank_id, sales_id) = setup_test_company();
        let ar = masters::save_account(
            &conn,
            &AccountInput {
                id: None,
                code: "7100-00".into(),
                name: "Trade Debtors".into(),
                statement_type: "BS".into(),
                account_class: "ASSET".into(),
                normal_balance: "DR".into(),
                group_name: "CURRENT ASSETS".into(),
                is_control_ar: true,
                is_control_ap: false,
                is_cash_bank: false,
                opening_balance: "0.00".into(),
                active: true,
                sort_order: 3,
            },
        )
        .unwrap();
        let cust = masters::save_party(
            &conn,
            &PartyInput {
                id: None,
                code: "C001-00".into(),
                name: "Cust A".into(),
                kind: "CUSTOMER".into(),
                address: "".into(),
                contact_person: "".into(),
                phone: "".into(),
                email: "".into(),
                credit_limit: "0.00".into(),
                payment_terms_days: 30,
                control_account_id: Some(ar.id),
                active: true,
            },
        )
        .unwrap();

        // Post SINV RM500 on 2025-06-01
        let inv = posting::save_draft_document(
            &mut conn,
            &DocumentRecord {
                id: None,
                kind: "SINV".into(),
                ref_no: "INV25/100".into(),
                date: "2025-06-01".into(),
                due_date: Some("2025-07-01".into()),
                fiscal_year_id: None,
                party_id: Some(cust.id),
                party_code: None,
                party_name: None,
                payee_or_payer: cust.name.clone(),
                reference: "".into(),
                description: "Inv".into(),
                total_amount: "0.00".into(),
                status: "DRAFT".into(),
                reversal_of: None,
                reconstructed_header: false,
                source_id: None,
                created_at: None,
                posted_at: None,
                lines: vec![
                    JournalLine { id: None, line_no: 1, account_id: ar.id, account_code: None, account_name: None, party_id: Some(cust.id), description: "".into(), debit: "500.00".into(), credit: "0.00".into(), source_id: None },
                    JournalLine { id: None, line_no: 2, account_id: sales_id, account_code: None, account_name: None, party_id: Some(cust.id), description: "".into(), debit: "0.00".into(), credit: "500.00".into(), source_id: None },
                ],
            },
        )
        .unwrap();
        let inv = posting::post_document(&mut conn, inv.id.unwrap()).unwrap();
        let oi = knockoff::list_open_items(&conn, Some(cust.id), Some("AR")).unwrap();
        assert_eq!(oi.len(), 1);

        // Post RV RM200 on 2025-08-15 and allocate
        let rv = posting::save_draft_document(
            &mut conn,
            &DocumentRecord {
                id: None,
                kind: "RV".into(),
                ref_no: "RV25/100".into(),
                date: "2025-08-15".into(),
                due_date: None,
                fiscal_year_id: None,
                party_id: Some(cust.id),
                party_code: None,
                party_name: None,
                payee_or_payer: cust.name.clone(),
                reference: "".into(),
                description: "RV".into(),
                total_amount: "0.00".into(),
                status: "DRAFT".into(),
                reversal_of: None,
                reconstructed_header: false,
                source_id: None,
                created_at: None,
                posted_at: None,
                lines: vec![
                    JournalLine { id: None, line_no: 1, account_id: bank_id, account_code: None, account_name: None, party_id: None, description: "".into(), debit: "200.00".into(), credit: "0.00".into(), source_id: None },
                    JournalLine { id: None, line_no: 2, account_id: ar.id, account_code: None, account_name: None, party_id: Some(cust.id), description: "".into(), debit: "0.00".into(), credit: "200.00".into(), source_id: None },
                ],
            },
        )
        .unwrap();
        let rv = posting::post_document(&mut conn, rv.id.unwrap()).unwrap();
        knockoff::apply_allocations(
            &mut conn,
            &AllocationRequest {
                settlement_document_id: rv.id.unwrap(),
                allocation_date: "2025-08-15".into(),
                entries: vec![AllocationEntryInput { open_item_id: oi[0].id, amount: "200.00".into() }],
            },
        )
        .unwrap();

        // Reversing allocated invoice must be rejected
        assert!(posting::reverse_document(&mut conn, inv.id.unwrap(), "2025-08-20", "err").is_err());

        // Reverse settlement RV on 2025-08-20 -> restores open item to RM500
        posting::reverse_document(&mut conn, rv.id.unwrap(), "2025-08-20", "bounced").unwrap();
        let aging_before_rev = reports::run_report(
            &conn,
            &ReportFilter { kind: "AGING".into(), date_from: None, date_to: "2025-08-19".into(), account_code_from: None, account_code_to: None, party_id: None, party_kind: Some("CUSTOMER".into()), include_zero_balances: false },
        )
        .unwrap();
        assert_eq!(aging_before_rev.aging_total.as_deref(), Some("300.00"));
        let aging_after_rv_rev = reports::run_report(
            &conn,
            &ReportFilter { kind: "AGING".into(), date_from: None, date_to: "2025-08-20".into(), account_code_from: None, account_code_to: None, party_id: None, party_kind: Some("CUSTOMER".into()), include_zero_balances: false },
        )
        .unwrap();
        assert_eq!(aging_after_rv_rev.aging_total.as_deref(), Some("500.00"));

        // Now reverse the unallocated invoice on 2025-08-25
        posting::reverse_document(&mut conn, inv.id.unwrap(), "2025-08-25", "cancelled").unwrap();
        assert!(knockoff::list_open_items(&conn, Some(cust.id), Some("AR")).unwrap().is_empty());
        let aging_before_inv_rev = reports::run_report(
            &conn,
            &ReportFilter { kind: "AGING".into(), date_from: None, date_to: "2025-08-24".into(), account_code_from: None, account_code_to: None, party_id: None, party_kind: Some("CUSTOMER".into()), include_zero_balances: false },
        )
        .unwrap();
        assert_eq!(aging_before_inv_rev.aging_total.as_deref(), Some("500.00"));
        let aging_after_inv_rev = reports::run_report(
            &conn,
            &ReportFilter { kind: "AGING".into(), date_from: None, date_to: "2025-08-25".into(), account_code_from: None, account_code_to: None, party_id: None, party_kind: Some("CUSTOMER".into()), include_zero_balances: false },
        )
        .unwrap();
        assert_eq!(aging_after_inv_rev.aging_total.as_deref(), Some("0.00"));
    }

    #[test]
    fn knockoff_rejects_cross_party_reversed_and_premature_allocations() {
        let (_dir, mut conn, bank_id, sales_id) = setup_test_company();
        let ar = masters::save_account(
            &conn,
            &AccountInput {
                id: None, code: "7100-00".into(), name: "Trade Debtors".into(), statement_type: "BS".into(),
                account_class: "ASSET".into(), normal_balance: "DR".into(), group_name: "CA".into(),
                is_control_ar: true, is_control_ap: false, is_cash_bank: false, opening_balance: "0.00".into(), active: true, sort_order: 3,
            },
        )
        .unwrap();
        let cust_a = masters::save_party(
            &conn,
            &PartyInput { id: None, code: "A001-00".into(), name: "Cust A".into(), kind: "CUSTOMER".into(), address: "".into(), contact_person: "".into(), phone: "".into(), email: "".into(), credit_limit: "0.00".into(), payment_terms_days: 30, control_account_id: Some(ar.id), active: true },
        )
        .unwrap();
        let cust_b = masters::save_party(
            &conn,
            &PartyInput { id: None, code: "B001-00".into(), name: "Cust B".into(), kind: "CUSTOMER".into(), address: "".into(), contact_person: "".into(), phone: "".into(), email: "".into(), credit_limit: "0.00".into(), payment_terms_days: 30, control_account_id: Some(ar.id), active: true },
        )
        .unwrap();

        let inv_a = posting::save_draft_document(
            &mut conn,
            &DocumentRecord {
                id: None, kind: "SINV".into(), ref_no: "INV25/201".into(), date: "2025-06-10".into(), due_date: Some("2025-07-10".into()),
                fiscal_year_id: None, party_id: Some(cust_a.id), party_code: None, party_name: None, payee_or_payer: cust_a.name.clone(),
                reference: "".into(), description: "".into(), total_amount: "0.00".into(), status: "DRAFT".into(), reversal_of: None,
                reconstructed_header: false, source_id: None, created_at: None, posted_at: None,
                lines: vec![
                    JournalLine { id: None, line_no: 1, account_id: ar.id, account_code: None, account_name: None, party_id: Some(cust_a.id), description: "".into(), debit: "300.00".into(), credit: "0.00".into(), source_id: None },
                    JournalLine { id: None, line_no: 2, account_id: sales_id, account_code: None, account_name: None, party_id: Some(cust_a.id), description: "".into(), debit: "0.00".into(), credit: "300.00".into(), source_id: None },
                ],
            },
        )
        .unwrap();
        posting::post_document(&mut conn, inv_a.id.unwrap()).unwrap();
        let oi_a = knockoff::list_open_items(&conn, Some(cust_a.id), Some("AR")).unwrap();

        let rv_b = posting::save_draft_document(
            &mut conn,
            &DocumentRecord {
                id: None, kind: "RV".into(), ref_no: "RV25/201".into(), date: "2025-06-15".into(), due_date: None,
                fiscal_year_id: None, party_id: Some(cust_b.id), party_code: None, party_name: None, payee_or_payer: cust_b.name.clone(),
                reference: "".into(), description: "".into(), total_amount: "0.00".into(), status: "DRAFT".into(), reversal_of: None,
                reconstructed_header: false, source_id: None, created_at: None, posted_at: None,
                lines: vec![
                    JournalLine { id: None, line_no: 1, account_id: bank_id, account_code: None, account_name: None, party_id: None, description: "".into(), debit: "100.00".into(), credit: "0.00".into(), source_id: None },
                    JournalLine { id: None, line_no: 2, account_id: ar.id, account_code: None, account_name: None, party_id: Some(cust_b.id), description: "".into(), debit: "0.00".into(), credit: "100.00".into(), source_id: None },
                ],
            },
        )
        .unwrap();
        let rv_b = posting::post_document(&mut conn, rv_b.id.unwrap()).unwrap();

        // 1. Cross-party rejected
        assert!(knockoff::apply_allocations(
            &mut conn,
            &AllocationRequest {
                settlement_document_id: rv_b.id.unwrap(),
                allocation_date: "2025-06-15".into(),
                entries: vec![AllocationEntryInput { open_item_id: oi_a[0].id, amount: "100.00".into() }],
            },
        ).is_err());

        // 2. Premature date rejected (same party A, RV dated 2025-06-20, allocation dated 2025-06-12 < RV date)
        let rv_a = posting::save_draft_document(
            &mut conn,
            &DocumentRecord {
                id: None, kind: "RV".into(), ref_no: "RV25/202".into(), date: "2025-06-20".into(), due_date: None,
                fiscal_year_id: None, party_id: Some(cust_a.id), party_code: None, party_name: None, payee_or_payer: cust_a.name.clone(),
                reference: "".into(), description: "".into(), total_amount: "0.00".into(), status: "DRAFT".into(), reversal_of: None,
                reconstructed_header: false, source_id: None, created_at: None, posted_at: None,
                lines: vec![
                    JournalLine { id: None, line_no: 1, account_id: bank_id, account_code: None, account_name: None, party_id: None, description: "".into(), debit: "100.00".into(), credit: "0.00".into(), source_id: None },
                    JournalLine { id: None, line_no: 2, account_id: ar.id, account_code: None, account_name: None, party_id: Some(cust_a.id), description: "".into(), debit: "0.00".into(), credit: "100.00".into(), source_id: None },
                ],
            },
        )
        .unwrap();
        let rv_a = posting::post_document(&mut conn, rv_a.id.unwrap()).unwrap();
        assert!(knockoff::apply_allocations(
            &mut conn,
            &AllocationRequest {
                settlement_document_id: rv_a.id.unwrap(),
                allocation_date: "2025-06-12".into(),
                entries: vec![AllocationEntryInput { open_item_id: oi_a[0].id, amount: "100.00".into() }],
            },
        ).is_err());

        // 3. Reversed settlement rejected
        posting::reverse_document(&mut conn, rv_a.id.unwrap(), "2025-06-21", "void").unwrap();
        assert!(knockoff::apply_allocations(
            &mut conn,
            &AllocationRequest {
                settlement_document_id: rv_a.id.unwrap(),
                allocation_date: "2025-06-22".into(),
                entries: vec![AllocationEntryInput { open_item_id: oi_a[0].id, amount: "100.00".into() }],
            },
        ).is_err());

        // Historical aging unchanged at RM300.00
        let aging = reports::run_report(
            &conn,
            &ReportFilter { kind: "AGING".into(), date_from: None, date_to: "2025-07-01".into(), account_code_from: None, account_code_to: None, party_id: None, party_kind: Some("CUSTOMER".into()), include_zero_balances: false },
        )
        .unwrap();
        assert_eq!(aging.aging_total.as_deref(), Some("300.00"));
    }

    #[test]
    fn yearend_enforces_equity_and_handles_loss_and_zero_profit() {
        // Case A: Net Loss (-150.00) and Asset account rejection
        {
            let (_dir, mut conn, bank_id, _sales_id) = setup_test_company();
            let exp = masters::save_account(
                &conn,
                &AccountInput {
                    id: None, code: "4100-00".into(), name: "Rent Expense".into(), statement_type: "PL".into(),
                    account_class: "EXPENSE".into(), normal_balance: "DR".into(), group_name: "EXPENSES".into(),
                    is_control_ar: false, is_control_ap: false, is_cash_bank: false, opening_balance: "0.00".into(), active: true, sort_order: 3,
                },
            )
            .unwrap();
            let re = masters::save_account(
                &conn,
                &AccountInput {
                    id: None, code: "9100-00".into(), name: "Retained Earnings".into(), statement_type: "BS".into(),
                    account_class: "EQUITY".into(), normal_balance: "CR".into(), group_name: "EQUITY".into(),
                    is_control_ar: false, is_control_ap: false, is_cash_bank: false, opening_balance: "0.00".into(), active: true, sort_order: 4,
                },
            )
            .unwrap();
            let pv = posting::save_draft_document(
                &mut conn,
                &DocumentRecord {
                    id: None, kind: "PV".into(), ref_no: "PV25/001".into(), date: "2025-03-01".into(), due_date: None,
                    fiscal_year_id: None, party_id: None, party_code: None, party_name: None, payee_or_payer: "Landlord".into(),
                    reference: "".into(), description: "Rent".into(), total_amount: "0.00".into(), status: "DRAFT".into(), reversal_of: None,
                    reconstructed_header: false, source_id: None, created_at: None, posted_at: None,
                    lines: vec![
                        JournalLine { id: None, line_no: 1, account_id: exp.id, account_code: None, account_name: None, party_id: None, description: "".into(), debit: "150.00".into(), credit: "0.00".into(), source_id: None },
                        JournalLine { id: None, line_no: 2, account_id: bank_id, account_code: None, account_name: None, party_id: None, description: "".into(), debit: "0.00".into(), credit: "150.00".into(), source_id: None },
                    ],
                },
            )
            .unwrap();
            posting::post_document(&mut conn, pv.id.unwrap()).unwrap();
            let fy = masters::list_fiscal_years(&conn).unwrap()[0].clone();

            // Asset account (bank_id) MUST be rejected as Retained Earnings
            assert!(yearend::commit_year_close(
                &mut conn,
                &YearCloseCommitRequest {
                    fiscal_year_id: fy.id, retained_earnings_account_id: bank_id,
                    next_year_label: "FY2026".into(), next_start_date: "2026-01-01".into(), next_end_date: "2026-12-31".into(),
                },
            ).is_err());

            // Valid EQUITY account closes net loss (-150.00)
            let res = yearend::commit_year_close(
                &mut conn,
                &YearCloseCommitRequest {
                    fiscal_year_id: fy.id, retained_earnings_account_id: re.id,
                    next_year_label: "FY2026".into(), next_start_date: "2026-01-01".into(), next_end_date: "2026-12-31".into(),
                },
            )
            .unwrap();
            assert_eq!(res.net_profit_loss, "-150.00");
            let pl = reports::run_report(
                &conn,
                &ReportFilter { kind: "PROFIT_LOSS".into(), date_from: Some("2025-01-01".into()), date_to: "2025-12-31".into(), account_code_from: None, account_code_to: None, party_id: None, party_kind: None, include_zero_balances: false },
            )
            .unwrap();
            assert_eq!(pl.net_profit_loss.as_deref(), Some("-150.00"));
        }

        // Case B: Zero Profit (0.00)
        {
            let (_dir, mut conn, _bank_id, _sales_id) = setup_test_company();
            let re = masters::save_account(
                &conn,
                &AccountInput {
                    id: None, code: "9100-00".into(), name: "Retained Earnings".into(), statement_type: "BS".into(),
                    account_class: "EQUITY".into(), normal_balance: "CR".into(), group_name: "EQUITY".into(),
                    is_control_ar: false, is_control_ap: false, is_cash_bank: false, opening_balance: "0.00".into(), active: true, sort_order: 4,
                },
            )
            .unwrap();
            let fy = masters::list_fiscal_years(&conn).unwrap()[0].clone();
            let res = yearend::commit_year_close(
                &mut conn,
                &YearCloseCommitRequest {
                    fiscal_year_id: fy.id, retained_earnings_account_id: re.id,
                    next_year_label: "FY2026".into(), next_start_date: "2026-01-01".into(), next_end_date: "2026-12-31".into(),
                },
            )
            .unwrap();
            assert_eq!(res.net_profit_loss, "0.00");
        }
    }

    #[test]
    fn closed_period_protection_blocks_fy_edits_overlaps_and_dbf_import_with_rollback() {
        let (_dir, mut conn, _bank_id, _sales_id) = setup_test_company();
        let fy = masters::list_fiscal_years(&conn).unwrap()[0].clone();

        // Overlapping FY must be rejected
        assert!(masters::save_fiscal_year(
            &conn,
            &crate::models::FiscalYearInput {
                id: None, label: "Overlap".into(), start_date: "2025-06-01".into(), end_date: "2026-05-31".into(),
            },
        ).is_err());

        // Close FY2025 -> editing its boundaries must be rejected
        conn.execute("UPDATE fiscal_years SET closed = 1 WHERE id = ?1", [fy.id]).unwrap();
        assert!(masters::save_fiscal_year(
            &conn,
            &crate::models::FiscalYearInput {
                id: Some(fy.id), label: "FY2025".into(), start_date: "2025-01-01".into(), end_date: "2025-06-30".into(),
            },
        ).is_err());

        // Attempting to import co7 into a DB with closed FY2025 must fail and roll back cleanly
        let co7_dir = r"C:\Users\alvin\Downloads\co7\co7";
        if Path::new(co7_dir).exists() {
            assert!(dbf_import::commit_wkacc_import(&mut conn, co7_dir).is_err());
            let doc_count: i64 = conn.query_row("SELECT COUNT(*) FROM documents", [], |r| r.get(0)).unwrap();
            let batch_count: i64 = conn.query_row("SELECT COUNT(*) FROM import_batches", [], |r| r.get(0)).unwrap();
            assert_eq!(doc_count, 0);
            assert_eq!(batch_count, 0);
        }
    }

    #[test]
    fn v2_review_guards_reversal_chains_backdate_overlap_and_migration_backfill() {
        let (_dir, mut conn, bank_id, sales_id) = setup_test_company();
        let ar = masters::save_account(
            &conn,
            &AccountInput {
                id: None, code: "7100-00".into(), name: "Trade Debtors".into(), statement_type: "BS".into(),
                account_class: "ASSET".into(), normal_balance: "DR".into(), group_name: "CA".into(),
                is_control_ar: true, is_control_ap: false, is_cash_bank: false, opening_balance: "0.00".into(), active: true, sort_order: 3,
            },
        ).unwrap();
        let re = masters::save_account(
            &conn,
            &AccountInput {
                id: None, code: "9100-00".into(), name: "Retained Earnings".into(), statement_type: "BS".into(),
                account_class: "EQUITY".into(), normal_balance: "CR".into(), group_name: "EQ".into(),
                is_control_ar: false, is_control_ap: false, is_cash_bank: false, opening_balance: "0.00".into(), active: true, sort_order: 4,
            },
        ).unwrap();
        let cust = masters::save_party(
            &conn,
            &PartyInput { id: None, code: "C001-00".into(), name: "Cust A".into(), kind: "CUSTOMER".into(), address: "".into(), contact_person: "".into(), phone: "".into(), email: "".into(), credit_limit: "0.00".into(), payment_terms_days: 30, control_account_id: Some(ar.id), active: true },
        ).unwrap();

        let inv = posting::save_draft_document(
            &mut conn,
            &DocumentRecord {
                id: None, kind: "SINV".into(), ref_no: "INV25/301".into(), date: "2025-06-01".into(), due_date: Some("2025-07-01".into()),
                fiscal_year_id: None, party_id: Some(cust.id), party_code: None, party_name: None, payee_or_payer: cust.name.clone(),
                reference: "".into(), description: "".into(), total_amount: "0.00".into(), status: "DRAFT".into(), reversal_of: None,
                reconstructed_header: false, source_id: None, created_at: None, posted_at: None,
                lines: vec![
                    JournalLine { id: None, line_no: 1, account_id: ar.id, account_code: None, account_name: None, party_id: Some(cust.id), description: "".into(), debit: "400.00".into(), credit: "0.00".into(), source_id: None },
                    JournalLine { id: None, line_no: 2, account_id: sales_id, account_code: None, account_name: None, party_id: Some(cust.id), description: "".into(), debit: "0.00".into(), credit: "400.00".into(), source_id: None },
                ],
            },
        ).unwrap();
        let inv = posting::post_document(&mut conn, inv.id.unwrap()).unwrap();
        let oi = knockoff::list_open_items(&conn, Some(cust.id), Some("AR")).unwrap();

        let rv = posting::save_draft_document(
            &mut conn,
            &DocumentRecord {
                id: None, kind: "RV".into(), ref_no: "RV25/301".into(), date: "2025-06-10".into(), due_date: None,
                fiscal_year_id: None, party_id: Some(cust.id), party_code: None, party_name: None, payee_or_payer: cust.name.clone(),
                reference: "".into(), description: "".into(), total_amount: "0.00".into(), status: "DRAFT".into(), reversal_of: None,
                reconstructed_header: false, source_id: None, created_at: None, posted_at: None,
                lines: vec![
                    JournalLine { id: None, line_no: 1, account_id: bank_id, account_code: None, account_name: None, party_id: None, description: "".into(), debit: "100.00".into(), credit: "0.00".into(), source_id: None },
                    JournalLine { id: None, line_no: 2, account_id: ar.id, account_code: None, account_name: None, party_id: Some(cust.id), description: "".into(), debit: "0.00".into(), credit: "100.00".into(), source_id: None },
                ],
            },
        ).unwrap();
        let rv = posting::post_document(&mut conn, rv.id.unwrap()).unwrap();
        knockoff::apply_allocations(
            &mut conn,
            &AllocationRequest {
                settlement_document_id: rv.id.unwrap(),
                allocation_date: "2025-06-15".into(),
                entries: vec![AllocationEntryInput { open_item_id: oi[0].id, amount: "100.00".into() }],
            },
        ).unwrap();

        // 1. Reversing RV before its allocation date (2025-06-12 < 2025-06-15) must fail
        assert!(posting::reverse_document(&mut conn, rv.id.unwrap(), "2025-06-12", "early").is_err());

        // Reverse RV cleanly on 2025-06-20
        let rv_rev = posting::reverse_document(&mut conn, rv.id.unwrap(), "2025-06-20", "bounced").unwrap();

        // 2. Reversal chain rejected (cannot reverse rv_rev)
        assert!(posting::reverse_document(&mut conn, rv_rev.id.unwrap(), "2025-06-21", "chain").is_err());

        // 3. Reversing invoice before dependent allocation reversal date (2025-06-18 < 2025-06-20) must fail
        assert!(posting::reverse_document(&mut conn, inv.id.unwrap(), "2025-06-18", "backdate").is_err());

        // 4. list_documents exposes party_id and is_reversed = true on reversed RV
        let docs = posting::list_documents(&conn, &crate::models::DocumentFilter { kind: Some("RV".into()), ..Default::default() }).unwrap();
        let orig_summary = docs.iter().find(|d| d.id == rv.id.unwrap()).unwrap();
        assert_eq!(orig_summary.party_id, Some(cust.id));
        assert!(orig_summary.is_reversed);

        // 5. Year-end close rejects overlapping next FY (2025-12-01..2026-11-30 overlaps FY2025)
        let fy = masters::list_fiscal_years(&conn).unwrap()[0].clone();
        assert!(yearend::commit_year_close(
            &mut conn,
            &YearCloseCommitRequest {
                fiscal_year_id: fy.id, retained_earnings_account_id: re.id,
                next_year_label: "FY2026-BAD".into(), next_start_date: "2025-12-01".into(), next_end_date: "2026-11-30".into(),
            },
        ).is_err());
    }

    #[test]
    fn doc_sequence_templates_skip_collisions_and_report_last_used() {
        let (_dir, mut conn, bank_id, sales_id) = setup_test_company();

        // Initially no documents exist -> last_used_ref is None
        let seqs = masters::list_doc_sequences(&conn).unwrap();
        let pv_seq = seqs.iter().find(|s| s.kind == "PV").unwrap();
        assert_eq!(pv_seq.pattern, "{PREFIX}{YY}/{SEQ:3}");
        assert_eq!(pv_seq.last_used_ref, None);

        // Customize PV to match Malaysian voucher format: "RPV 2512/01"
        masters::save_doc_sequence(
            &conn,
            &crate::models::DocSequenceInput {
                kind: "PV".into(),
                prefix: "RPV".into(),
                pattern: "{PREFIX} {YY}{MM}/{SEQ:2}".into(),
                next_number: 1,
            },
        )
        .unwrap();

        let make_pv = |ref_no: &str| DocumentRecord {
            id: None,
            kind: "PV".into(),
            ref_no: ref_no.into(),
            date: "2025-12-14".into(),
            due_date: None,
            fiscal_year_id: None,
            party_id: None,
            party_code: None,
            party_name: None,
            payee_or_payer: "Test Payee".into(),
            reference: "".into(),
            description: "Test".into(),
            total_amount: "0.00".into(),
            status: "DRAFT".into(),
            reversal_of: None,
            reconstructed_header: false,
            source_id: None,
            created_at: None,
            posted_at: None,
            lines: vec![
                JournalLine {
                    id: None,
                    line_no: 1,
                    account_id: bank_id,
                    account_code: None,
                    account_name: None,
                    party_id: None,
                    description: "".into(),
                    debit: "10.00".into(),
                    credit: "0.00".into(),
                    source_id: None,
                },
                JournalLine {
                    id: None,
                    line_no: 2,
                    account_id: sales_id,
                    account_code: None,
                    account_name: None,
                    party_id: None,
                    description: "".into(),
                    debit: "0.00".into(),
                    credit: "10.00".into(),
                    source_id: None,
                },
            ],
        };

        // 1. Auto-generated first PV -> "RPV 2512/01"
        let pv1 = posting::save_draft_document(&mut conn, &make_pv("")).unwrap();
        assert_eq!(pv1.ref_no, "RPV 2512/01");

        // 2. Manually create "RPV 2512/02" so next auto-number must skip past it to "RPV 2512/03"
        let pv2 = posting::save_draft_document(&mut conn, &make_pv("RPV 2512/02")).unwrap();
        assert_eq!(pv2.ref_no, "RPV 2512/02");

        // Reset next_number to 1 to verify collision protection skips 01 and 02 cleanly
        masters::save_doc_sequence(
            &conn,
            &crate::models::DocSequenceInput {
                kind: "PV".into(),
                prefix: "RPV".into(),
                pattern: "{PREFIX} {YY}{MM}/{SEQ:2}".into(),
                next_number: 1,
            },
        )
        .unwrap();

        let pv3 = posting::save_draft_document(&mut conn, &make_pv("")).unwrap();
        assert_eq!(pv3.ref_no, "RPV 2512/03");

        // 3. list_doc_sequences reports last_used_ref = "RPV 2512/03" and next_number = 4
        let seqs_after = masters::list_doc_sequences(&conn).unwrap();
        let pv_after = seqs_after.iter().find(|s| s.kind == "PV").unwrap();
        assert_eq!(pv_after.last_used_ref.as_deref(), Some("RPV 2512/03"));
        assert_eq!(pv_after.next_number, 4);
    }
}
