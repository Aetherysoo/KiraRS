<div align="center">
  <img src="docs/kirars-logo.svg" alt="KiraRS Logo" width="112" height="112" />
  <h1>KiraRS</h1>
  <p>
    <strong>Fast, Offline-First Double-Entry Accounting Desktop Software</strong><br/>
    Built with Rust, Tauri v2, SQLite, and React — designed for Malaysian SME accounting workflows &amp; legacy <code>wkacc.EXE</code> migration.
  </p>
</div>

---

## Key Features

- **Double-Entry Vouchers & Cashbook:** Journal Vouchers (`JV`), Payment Vouchers (`PV`), Receiving Vouchers (`RV`), and Cashbook (`CB`) with exact integer-sen arithmetic (zero floating-point drift), balanced posting enforcement, reversals, and 1-click **Duplicate** for recurring entries.
- **Invoices, Debit Notes & Credit Notes:** Sales & Purchase Invoices (`SINV` / `PINV`), Debit Notes (`SDN` / `PDN`), and Credit Notes (`SCN` / `PCN`) with automatic AR/AP open-item tracking.
- **Fast Searchable Account & Party Picker:** Type any code or name on a line and press **`Tab`** to cycle and auto-fill matching Chart of Accounts, Customers, or Suppliers directly.
- **3-Layer Chart of Accounts:** Collapsible `Class → Group → Account` hierarchy with 1-click **Basic Chart of Accounts** setup (Trade Debtors AR Control, Trade Payables AP Control, Bank, Cash, Fixed Assets, Equity, Revenue, Cost of Sales, and Expenses).
- **AR / AP Knock-Off & Unknock-Off:** Match payments, receipts, and credit notes against open invoices, and detach allocations cleanly whenever needed.
- **Classic A4 Printouts & Excel (`.xlsx`) Export:**
  - General Ledger, Trial Balance, Profit & Loss, Balance Sheet, AR/AP Aging, and Customer/Supplier Statement of Account (SOA).
  - Pure black-and-white A4 print templates with automatic header/footer suppression and `22mm` left binder punch-hole margin.
  - Native formatted **Excel (`.xlsx`)** workbooks (`#,##0.00;(#,##0.00)`) and UTF-8 BOM **CSV** export.
- **Customizable Auto-Numbering Templates:** Define per-document Ref No patterns (`{PREFIX}`, `{YYYY}`, `{YY}`, `{MM}`, `{DD}`, `{SEQ:2}`–`{SEQ:6}`) with live preview, `Last Used` tracking, and automatic duplicate-skipping.
- **Financial Year-End Closing:** Transfer Net Profit/Loss to Retained Earnings, lock the closed fiscal year, and roll Balance Sheet opening balances into the next year.
- **Legacy `wkacc.EXE` `.DBF` Importer:** Preview and import legacy FoxPro company folders with automatic balance verification and exception logging.
- **Protected Safety Controls:** Record deletion is disabled by default and tucked inside **Company & Fiscal Year → Advanced / Danger Zone**.
- **Built-In Online Auto-Updater:** Checks [GitHub Releases](https://github.com/Aetherysoo/KiraRS/releases) automatically and downloads only the ~14 MB `account.exe` binary for 1-click updates.

---

## Tech Stack

| Layer | Technology |
| --- | --- |
| **Desktop Shell & Backend** | Rust, Tauri v2 (`tauri`, `tauri-plugin-dialog`, `tauri-plugin-fs`) |
| **Database** | Embedded SQLite (`rusqlite`, WAL mode, exact `i64` sen storage) |
| **Frontend** | React 19, TypeScript, Vite 6, Tailwind CSS v4 |
| **Portable Packaging** | Self-extracting Windows x64 launcher bundling Microsoft WebView2 Fixed Version Runtime |

---

## Getting Started

### Option 1 — Portable Windows Launcher (No Installation Required)
1. Download `AccountPortable.exe` (or build it via `portable/build.ps1`).
2. Copy it to any Windows 10/11 (64-bit) PC and double-click to run — no Node.js, Rust, or separate WebView2 install required.
3. Company databases are stored as standalone `.db` files anywhere you choose (easy to back up or copy between PCs).

### Option 2 — Local Development
**Prerequisites:** Node.js 20+, Rust toolchain (`x86_64-pc-windows-gnullvm` or `msvc`), and Tauri v2 CLI.

```powershell
# Install frontend dependencies
npm install

# Run desktop app in development mode
npm run tauri dev
```

Or double-click `start-dev.cmd` on Windows.

### Building the Portable Release
```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File portable/build.ps1
```
Outputs:
- `PortableRelease/AccountPortable.exe` — full offline single-file portable launcher (includes WebView2 runtime).
- `src-tauri/target/release/account.exe` — ~14 MB app binary to attach to GitHub Releases for 1-click in-app updates.

---

## Publishing an In-App Update

1. Bump the version in `src-tauri/Cargo.toml` and `src-tauri/tauri.conf.json` (e.g. `0.1.1`).
2. Build the release binary:
   ```powershell
   npm run tauri build -- --no-bundle
   ```
3. Create a new GitHub Release (e.g. tag `v0.1.1`) and attach `src-tauri/target/release/account.exe`.
4. Existing KiraRS installations will automatically detect the new version on startup and prompt the user to update in 1 click.

---

## License

Private / Internal Use — © Aetherysoo.
