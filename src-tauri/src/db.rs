use crate::error::AppResult;
use rusqlite::Connection;
use std::path::Path;

pub fn open_connection(path: &Path) -> AppResult<Connection> {
    if let Some(parent) = path.parent() {
        if !parent.as_os_str().is_empty() {
            std::fs::create_dir_all(parent)?;
        }
    }
    let mut conn = Connection::open(path)?;
    conn.pragma_update(None, "foreign_keys", "ON")?;
    conn.pragma_update(None, "journal_mode", "WAL")?;
    migrate(&mut conn)?;
    Ok(conn)
}

/// Apply versioned schema migrations atomically. All monetary values are signed INTEGER sen (i64).
pub fn migrate(conn: &mut Connection) -> AppResult<()> {
    let tx = conn.transaction()?;
    let version: i64 = tx.pragma_query_value(None, "user_version", |r| r.get(0))?;
    if version < 1 {
        tx.execute_batch(
            r#"
            CREATE TABLE company_profile (
                id INTEGER PRIMARY KEY CHECK(id = 1),
                name TEXT NOT NULL,
                reg_no TEXT NOT NULL DEFAULT '',
                address1 TEXT NOT NULL DEFAULT '',
                address2 TEXT NOT NULL DEFAULT '',
                address3 TEXT NOT NULL DEFAULT '',
                phone TEXT NOT NULL DEFAULT '',
                email TEXT NOT NULL DEFAULT '',
                base_currency TEXT NOT NULL DEFAULT 'MYR',
                source_id TEXT
            );

            CREATE TABLE fiscal_years (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                label TEXT NOT NULL,
                start_date TEXT NOT NULL,
                end_date TEXT NOT NULL,
                closed INTEGER NOT NULL DEFAULT 0,
                closed_at TEXT,
                retained_earnings_account_id INTEGER
            );

            CREATE TABLE accounts (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                code TEXT NOT NULL UNIQUE,
                name TEXT NOT NULL,
                statement_type TEXT NOT NULL CHECK(statement_type IN ('PL', 'BS')),
                account_class TEXT NOT NULL CHECK(account_class IN ('ASSET', 'LIABILITY', 'EQUITY', 'REVENUE', 'EXPENSE')),
                normal_balance TEXT NOT NULL CHECK(normal_balance IN ('DR', 'CR')),
                group_name TEXT NOT NULL DEFAULT '',
                is_control_ar INTEGER NOT NULL DEFAULT 0,
                is_control_ap INTEGER NOT NULL DEFAULT 0,
                is_cash_bank INTEGER NOT NULL DEFAULT 0,
                opening_balance_sen INTEGER NOT NULL DEFAULT 0,
                active INTEGER NOT NULL DEFAULT 1,
                sort_order INTEGER NOT NULL DEFAULT 0,
                source_id TEXT
            );

            CREATE TABLE parties (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                code TEXT NOT NULL UNIQUE,
                name TEXT NOT NULL,
                kind TEXT NOT NULL CHECK(kind IN ('CUSTOMER', 'SUPPLIER', 'BOTH')),
                address TEXT NOT NULL DEFAULT '',
                contact_person TEXT NOT NULL DEFAULT '',
                phone TEXT NOT NULL DEFAULT '',
                email TEXT NOT NULL DEFAULT '',
                credit_limit_sen INTEGER NOT NULL DEFAULT 0,
                payment_terms_days INTEGER NOT NULL DEFAULT 0,
                control_account_id INTEGER REFERENCES accounts(id),
                active INTEGER NOT NULL DEFAULT 1,
                source_id TEXT
            );

            CREATE TABLE documents (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                kind TEXT NOT NULL CHECK(kind IN ('JV','PV','RV','CB','BF','SINV','PINV','SDN','SCN','PDN','PCN')),
                ref_no TEXT NOT NULL,
                date TEXT NOT NULL,
                due_date TEXT,
                fiscal_year_id INTEGER REFERENCES fiscal_years(id),
                party_id INTEGER REFERENCES parties(id),
                payee_or_payer TEXT NOT NULL DEFAULT '',
                reference TEXT NOT NULL DEFAULT '',
                description TEXT NOT NULL DEFAULT '',
                total_amount_sen INTEGER NOT NULL DEFAULT 0,
                status TEXT NOT NULL CHECK(status IN ('DRAFT', 'POSTED', 'VOID')),
                reversal_of INTEGER REFERENCES documents(id),
                reconstructed_header INTEGER NOT NULL DEFAULT 0,
                is_closing INTEGER NOT NULL DEFAULT 0,
                source_id TEXT,
                created_at TEXT NOT NULL,
                posted_at TEXT,
                UNIQUE(kind, ref_no)
            );

            CREATE INDEX idx_documents_date_status ON documents(date, status);

            CREATE TABLE journal_lines (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                document_id INTEGER NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
                line_no INTEGER NOT NULL,
                account_id INTEGER NOT NULL REFERENCES accounts(id),
                party_id INTEGER REFERENCES parties(id),
                description TEXT NOT NULL DEFAULT '',
                debit_sen INTEGER NOT NULL DEFAULT 0 CHECK(debit_sen >= 0),
                credit_sen INTEGER NOT NULL DEFAULT 0 CHECK(credit_sen >= 0),
                source_id TEXT
            );

            CREATE INDEX idx_journal_lines_doc ON journal_lines(document_id);
            CREATE INDEX idx_journal_lines_acc ON journal_lines(account_id);

            CREATE TABLE open_items (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                document_id INTEGER REFERENCES documents(id),
                doc_ref TEXT NOT NULL,
                doc_kind TEXT NOT NULL,
                doc_date TEXT NOT NULL,
                due_date TEXT,
                party_id INTEGER NOT NULL REFERENCES parties(id),
                side TEXT NOT NULL CHECK(side IN ('AR', 'AP')),
                original_amount_sen INTEGER NOT NULL,
                allocated_amount_sen INTEGER NOT NULL DEFAULT 0,
                reversed_on TEXT,
                source_id TEXT
            );

            CREATE TABLE allocations (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                open_item_id INTEGER NOT NULL REFERENCES open_items(id),
                settlement_document_id INTEGER NOT NULL REFERENCES documents(id),
                allocation_date TEXT NOT NULL,
                amount_sen INTEGER NOT NULL CHECK(amount_sen > 0),
                reversed_on TEXT,
                created_at TEXT NOT NULL
            );

            CREATE TABLE doc_sequences (
                kind TEXT PRIMARY KEY,
                prefix TEXT NOT NULL,
                pattern TEXT NOT NULL DEFAULT '{PREFIX}{YY}/{SEQ:3}',
                next_number INTEGER NOT NULL DEFAULT 1
            );

            CREATE TABLE import_batches (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                source_key TEXT NOT NULL UNIQUE,
                source_dir TEXT NOT NULL,
                imported_at TEXT NOT NULL,
                accounts_imported INTEGER NOT NULL DEFAULT 0,
                parties_imported INTEGER NOT NULL DEFAULT 0,
                documents_imported INTEGER NOT NULL DEFAULT 0,
                lines_imported INTEGER NOT NULL DEFAULT 0,
                open_items_imported INTEGER NOT NULL DEFAULT 0
            );

            CREATE TABLE import_exceptions (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                batch_id INTEGER NOT NULL REFERENCES import_batches(id) ON DELETE CASCADE,
                severity TEXT NOT NULL CHECK(severity IN ('INFO', 'WARNING', 'QUARANTINE')),
                category TEXT NOT NULL,
                source_id TEXT NOT NULL,
                message TEXT NOT NULL
            );

            CREATE TABLE audit_events (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                occurred_at TEXT NOT NULL,
                action TEXT NOT NULL,
                entity_type TEXT NOT NULL,
                entity_id TEXT NOT NULL,
                details TEXT NOT NULL
            );

            PRAGMA user_version = 3;
            "#,
        )?;
    } else {
        if version < 2 {
            tx.execute_batch(
                r#"
            ALTER TABLE documents ADD COLUMN is_closing INTEGER NOT NULL DEFAULT 0;
            ALTER TABLE open_items ADD COLUMN reversed_on TEXT;
            ALTER TABLE allocations ADD COLUMN reversed_on TEXT;

            UPDATE documents
               SET is_closing = 1
             WHERE kind = 'JV'
               AND ref_no LIKE 'CLOSE-%'
               AND description LIKE 'Year-End Closing %';

            UPDATE allocations
               SET reversed_on = (
                   SELECT r.date FROM documents r
                    WHERE r.reversal_of = allocations.settlement_document_id
                    LIMIT 1
               )
             WHERE EXISTS (
                   SELECT 1 FROM documents r
                    WHERE r.reversal_of = allocations.settlement_document_id
             );

            UPDATE open_items
               SET allocated_amount_sen = COALESCE((
                   SELECT SUM(a.amount_sen) FROM allocations a
                    WHERE a.open_item_id = open_items.id AND a.reversed_on IS NULL
               ), 0);

            UPDATE open_items
               SET reversed_on = (
                   SELECT r.date FROM documents r
                    WHERE r.reversal_of = open_items.document_id
                    LIMIT 1
               )
             WHERE document_id IS NOT NULL
               AND EXISTS (
                   SELECT 1 FROM documents r
                    WHERE r.reversal_of = open_items.document_id
               );

            PRAGMA user_version = 2;
            "#,
            )?;
        }
        if version < 3 {
            tx.execute_batch(
                r#"
            ALTER TABLE doc_sequences ADD COLUMN pattern TEXT NOT NULL DEFAULT '{PREFIX}{YY}/{SEQ:3}';
            PRAGMA user_version = 3;
            "#,
            )?;
        }
    }
    tx.commit()?;
    Ok(())
}
