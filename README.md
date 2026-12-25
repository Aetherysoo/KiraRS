<div align="center">
  <img src="docs/kirars-logo.svg" alt="KiraRS Logo" width="112" height="112" />
  <h1>KiraRS</h1>
  <p>
    <strong>Fast, Offline-First Double-Entry Accounting Desktop Software</strong><br/>
    Built with Rust, Tauri v2, SQLite, and React — designed for Malaysian SME double-entry accounting workflows.
  </p>
</div>

---

## Key Features

- **Double-Entry Vouchers & Cashbook:** Journal Vouchers (`JV`), Payment Vouchers (`PV`), Receiving Vouchers (`RV`), and Cashbook (`CB`) with exact integer-sen arithmetic (zero floating-point drift), balanced posting enforcement, reversals, and 1-click **Duplicate** (whole document or single line).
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
- **Protected Safety Controls:** Record deletion is disabled by default and tucked inside **Company & Fiscal Year → Advanced / Danger Zone**.
- **Built-In Online Auto-Updater:** Automatically notifies you when a new version is available on [GitHub Releases](https://github.com/Aetherysoo/KiraRS/releases) and installs updates in 1 click.

---

## Tech Stack

| Layer | Technology |
| --- | --- |
| **Desktop Shell & Backend** | Rust, Tauri v2 (`tauri`, `tauri-plugin-dialog`, `tauri-plugin-fs`) |
| **Database** | Embedded SQLite (`rusqlite`, WAL mode, exact `i64` sen storage) |
| **Frontend** | React 19, TypeScript, Vite 6, Tailwind CSS v4 |
| **Packaging** | Standalone Windows x64 single-file launcher (optional offline WebView2 bundle) |

---

## Download & Getting Started

### Option 1 — Download Pre-Built Executable (No Installation Required)
Download the latest release from [GitHub Releases](https://github.com/Aetherysoo/KiraRS/releases/latest):

| File | Size | Recommended For |
| --- | --- | --- |
| **`KiraRS.exe`** | ~14.5 MB | **Windows 11 & updated Windows 10 PCs** — single standalone EXE, instant launch. |
| **`KiraRS-Portable-With-WebView2.exe`** | ~431 MB | **Older or offline Windows 10 PCs** without Microsoft Edge WebView2 installed. |

Company databases are stored as standalone `.db` files anywhere you choose, making backup and transfer between PCs effortless.

### Option 2 — Local Development
**Prerequisites:** Node.js 20+, Rust toolchain (`x86_64-pc-windows-gnullvm` or `msvc`), and Tauri v2 CLI.

```powershell
# Install frontend dependencies
npm install

# Run desktop app in development mode
npm run tauri dev
```

Or double-click `start-dev.cmd` on Windows.

### Building Release Executables
```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File portable/build.ps1
```
Outputs to `Release/`:
- `Release/KiraRS.exe` — main standalone single-file executable (~14.5 MB).
- `Release/KiraRS-Portable-With-WebView2.exe` — offline bundle with WebView2 runtime (~431 MB).

---

## License

**Internal & Private Use Only** — © Aetherysoo. All rights reserved.

This software is intended solely for internal and private use. Unauthorized copying, redistribution, modification, or commercial use without prior permission is prohibited.
