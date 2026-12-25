import React, { useEffect, useMemo, useState } from 'react';
import { pickCsvSavePath, pickExcelSavePath, tauriApi } from '../api/tauri';
import { ErrorBanner } from '../components/ErrorBanner';
import { InfoTooltip } from '../components/InfoTooltip';
import { ReportPrintView } from '../print/ReportPrintView';
import type {
  CompanySession,
  Party,
  ReportFilter,
  ReportKind,
  ReportResult,
} from '../types/ipc';
import { decimalToCents, formatMoney, todayIsoDate } from '../utils/money';
import { buildReportExcelBytes } from '../utils/reportExcel';

interface ReportsPageProps {
  session: CompanySession;
  kind: ReportKind;
  parties?: Party[];
  onKindChange?: (kind: ReportKind) => void;
}

const REPORT_META: Record<
  ReportKind,
  { label: string; title: string; subtitle: string }
> = {
  GL: {
    label: 'General Ledger',
    title: 'General Ledger',
    subtitle: 'Account-by-account transaction ledger with running balances.',
  },
  TRIAL_BALANCE: {
    label: 'Trial Balance',
    title: 'Trial Balance',
    subtitle: 'Summary of Gross and Net Debit/Credit balances across all accounts.',
  },
  PROFIT_LOSS: {
    label: 'Profit & Loss',
    title: 'Profit & Loss Statement',
    subtitle: 'Revenue, Cost of Sales, Expenses, and Net Profit/(Loss) for the period.',
  },
  BALANCE_SHEET: {
    label: 'Balance Sheet',
    title: 'Balance Sheet',
    subtitle: 'Assets, Liabilities, and Equity as at the selected date.',
  },
  AGING: {
    label: 'AR/AP Aging',
    title: 'AR / AP Aging Summary',
    subtitle: 'Outstanding open items grouped into Current, 30, 60, 90, and 90+ day buckets.',
  },
  STATEMENT: {
    label: 'Party Statement',
    title: 'Customer / Supplier Statement',
    subtitle: 'Chronological statement of account with opening and closing balances.',
  },
};

const ALL_REPORT_KINDS: ReportKind[] = [
  'GL',
  'TRIAL_BALANCE',
  'PROFIT_LOSS',
  'BALANCE_SHEET',
  'AGING',
  'STATEMENT',
];

export const ReportsPage: React.FC<ReportsPageProps> = ({
  session,
  kind: propKind,
  parties = [],
  onKindChange,
}) => {
  const [kind, setKind] = useState<ReportKind>(propKind);

  useEffect(() => {
    setKind(propKind);
    setReport(null);
    setError(null);
    setExportMsg(null);
  }, [propKind]);

  const switchKind = (next: ReportKind) => {
    setKind(next);
    setReport(null);
    setError(null);
    setExportMsg(null);
    onKindChange?.(next);
  };

  const fyStart =
    session.activeFiscalYear?.startDate ?? `${new Date().getFullYear()}-01-01`;
  const fyEnd = session.activeFiscalYear?.endDate ?? todayIsoDate();

  const [dateFrom, setDateFrom] = useState(fyStart);
  const [dateTo, setDateTo] = useState(fyEnd);
  const [accountCodeFrom, setAccountCodeFrom] = useState('');
  const [accountCodeTo, setAccountCodeTo] = useState('');
  const [includeZeroBalances, setIncludeZeroBalances] = useState(false);
  const [partyKind, setPartyKind] = useState<'CUSTOMER' | 'SUPPLIER'>('CUSTOMER');
  const [partyId, setPartyId] = useState<number | ''>('');

  const [report, setReport] = useState<ReportResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [exportMsg, setExportMsg] = useState<string | null>(null);

  const sortedParties = useMemo(
    () => [...parties].sort((a, b) => a.code.localeCompare(b.code)),
    [parties],
  );

  const handleRun = async (e?: React.FormEvent) => {
    e?.preventDefault();
    setError(null);
    setExportMsg(null);

    if (kind === 'STATEMENT' && !partyId) {
      setError('Please select a Customer or Supplier for the statement.');
      return;
    }

    setLoading(true);
    try {
      const filter: ReportFilter = {
        kind,
        dateTo,
      };
      if (kind !== 'BALANCE_SHEET' && kind !== 'AGING' && dateFrom) {
        filter.dateFrom = dateFrom;
      }
      if (kind === 'GL' || kind === 'TRIAL_BALANCE') {
        if (accountCodeFrom.trim()) filter.accountCodeFrom = accountCodeFrom.trim();
        if (accountCodeTo.trim()) filter.accountCodeTo = accountCodeTo.trim();
      }
      if (
        kind === 'GL' ||
        kind === 'TRIAL_BALANCE' ||
        kind === 'PROFIT_LOSS' ||
        kind === 'BALANCE_SHEET'
      ) {
        filter.includeZeroBalances = includeZeroBalances;
      }
      if (kind === 'AGING') {
        filter.partyKind = partyKind;
      }
      if (kind === 'STATEMENT' && partyId) {
        filter.partyId = Number(partyId);
      }

      const res = await tauriApi.reportRun({
        sessionId: session.sessionId,
        filter,
      });
      setReport(res);
    } catch (err) {
      setError(err);
    } finally {
      setLoading(false);
    }
  };

  const handleExportExcel = async () => {
    if (!report) return;
    setError(null);
    setExportMsg(null);
    try {
      const slug = kind.toLowerCase();
      const filePath = await pickExcelSavePath(`${slug}_${dateTo}.xlsx`);
      if (!filePath) return;
      const bytes = buildReportExcelBytes(session.profile, report);
      const saved = await tauriApi.fileWriteBytes({
        filePath,
        bytes: Array.from(bytes),
      });
      setExportMsg(`Exported Excel workbook to ${saved}`);
    } catch (err) {
      setError(err);
    }
  };

  const handleExportCsv = async () => {
    if (!report) return;
    setError(null);
    setExportMsg(null);
    try {
      const slug = kind.toLowerCase();
      const filePath = await pickCsvSavePath(`${slug}_${dateTo}.csv`);
      if (!filePath) return;

      if (kind === 'GL' && report.glSections) {
        const rows: string[][] = [];
        for (const sec of report.glSections) {
          for (const entry of sec.entries) {
            rows.push([
              sec.accountCode,
              sec.accountName,
              entry.date,
              entry.docRef,
              entry.docKind,
              entry.description,
              entry.debit,
              entry.credit,
              entry.runningBalance,
            ]);
          }
        }
        const res = await tauriApi.csvExport({
          filePath,
          headers: [
            'Account Code',
            'Account Name',
            'Date',
            'Doc Ref',
            'Kind',
            'Description',
            'Debit',
            'Credit',
            'Running Balance',
          ],
          rows,
        });
        setExportMsg(`Exported ${res.rowsWritten} rows to ${res.filePath}`);
      } else if (kind === 'TRIAL_BALANCE' && report.trialBalanceRows) {
        const res = await tauriApi.csvExport({
          filePath,
          headers: [
            'Code',
            'Account Name',
            'Statement',
            'Class',
            'Gross Debit',
            'Gross Credit',
            'Net Debit',
            'Net Credit',
          ],
          rows: report.trialBalanceRows.map((r) => [
            r.accountCode,
            r.accountName,
            r.statementType,
            r.accountClass,
            r.grossDebit,
            r.grossCredit,
            r.netDebit,
            r.netCredit,
          ]),
        });
        setExportMsg(`Exported ${res.rowsWritten} rows to ${res.filePath}`);
      } else if (
        (kind === 'PROFIT_LOSS' || kind === 'BALANCE_SHEET') &&
        report.financialSections
      ) {
        const rows: string[][] = [];
        for (const sec of report.financialSections) {
          for (const r of sec.rows) {
            rows.push([sec.title, r.accountCode, r.accountName, r.groupName, r.amount]);
          }
          rows.push([sec.title, '', `Total ${sec.title}`, '', sec.subtotal]);
        }
        if (kind === 'PROFIT_LOSS' && report.netProfitLoss !== undefined) {
          rows.push(['SUMMARY', '', 'Net Profit / (Loss)', '', report.netProfitLoss]);
        }
        if (kind === 'BALANCE_SHEET') {
          rows.push(['SUMMARY', '', 'Total Assets', '', report.totalAssets ?? '0.00']);
          rows.push([
            'SUMMARY',
            '',
            'Total Equity & Liabilities',
            '',
            report.totalEquityAndLiabilities ?? '0.00',
          ]);
        }
        const res = await tauriApi.csvExport({
          filePath,
          headers: ['Section', 'Code', 'Account Name', 'Group', 'Amount'],
          rows,
        });
        setExportMsg(`Exported ${res.rowsWritten} rows to ${res.filePath}`);
      } else if (kind === 'AGING' && report.agingRows) {
        const res = await tauriApi.csvExport({
          filePath,
          headers: [
            'Party Code',
            'Party Name',
            'Current',
            '1-30 Days',
            '31-60 Days',
            '61-90 Days',
            '90+ Days',
            'Total',
          ],
          rows: report.agingRows.map((r) => [
            r.partyCode,
            r.partyName,
            r.current,
            r.days30,
            r.days60,
            r.days90,
            r.over90,
            r.total,
          ]),
        });
        setExportMsg(`Exported ${res.rowsWritten} rows to ${res.filePath}`);
      } else if (kind === 'STATEMENT' && report.statementLines) {
        const res = await tauriApi.csvExport({
          filePath,
          headers: ['Date', 'Doc Ref', 'Kind', 'Description', 'Debit', 'Credit', 'Balance'],
          rows: report.statementLines.map((l) => [
            l.date,
            l.docRef,
            l.docKind,
            l.description,
            l.debit,
            l.credit,
            l.balance,
          ]),
        });
        setExportMsg(`Exported ${res.rowsWritten} rows to ${res.filePath}`);
      }
    } catch (err) {
      setError(err);
    }
  };

  const meta = REPORT_META[kind];

  const bsBalanced =
    kind === 'BALANCE_SHEET' && report
      ? decimalToCents(report.totalAssets) ===
        decimalToCents(report.totalEquityAndLiabilities)
      : false;

  return (
    <>
      <div className="no-print space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold text-slate-900 inline-flex items-center">
              {meta.title}
              <InfoTooltip
                position="bottom"
                text={`${meta.subtitle} Choose filters below, click Run Report, then Print Report (A4/PDF) or Export CSV.`}
              />
            </h2>
            <p className="text-xs text-slate-500">{meta.subtitle}</p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              title="Save the current report as a formatted Excel (.xlsx) workbook."
              onClick={handleExportExcel}
              disabled={!report}
              className="rounded border border-emerald-600 bg-emerald-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-emerald-700 disabled:opacity-50"
            >
              Export Excel (.xlsx)
            </button>
            <button
              type="button"
              title="Save the current report as a UTF-8 BOM .csv file for Excel."
              onClick={handleExportCsv}
              disabled={!report}
              className="rounded border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
            >
              Export CSV
            </button>
            <button
              type="button"
              title="Open the print dialog (supports physical printers and Microsoft Print to PDF)."
              onClick={() => window.print()}
              disabled={!report}
              className="rounded border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
            >
              Print Report
            </button>
          </div>
        </div>

        {/* Report Mode Tabs */}
        <div className="flex flex-wrap rounded-lg border border-slate-200 bg-white p-1 gap-1">
          {ALL_REPORT_KINDS.map((rk) => (
            <button
              key={rk}
              type="button"
              title={REPORT_META[rk].subtitle}
              onClick={() => switchKind(rk)}
              className={`rounded px-3 py-1.5 text-xs font-medium transition-colors ${
                kind === rk
                  ? 'bg-blue-600 text-white'
                  : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
              }`}
            >
              {REPORT_META[rk].label}
            </button>
          ))}
        </div>

        <ErrorBanner error={error} onDismiss={() => setError(null)} />
        {exportMsg && (
          <div className="rounded border border-emerald-300 bg-emerald-50 px-3 py-2 text-xs text-emerald-800">
            {exportMsg}
          </div>
        )}

        {/* Filter Bar */}
        <form
          onSubmit={handleRun}
          className="flex flex-wrap items-end gap-3 rounded-lg border border-slate-200 bg-white p-3"
        >
          {kind === 'STATEMENT' && (
            <div className="min-w-60">
              <label className="block text-[11px] font-medium text-slate-600 mb-1">
                Customer / Supplier *
              </label>
              <select
                required
                value={partyId}
                onChange={(e) => setPartyId(e.target.value ? Number(e.target.value) : '')}
                className="w-full rounded border border-slate-300 px-2.5 py-1.5 text-xs bg-white"
              >
                <option value="">-- Select Party --</option>
                {sortedParties.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.code} - {p.name} ({p.kind})
                  </option>
                ))}
              </select>
            </div>
          )}

          {kind === 'AGING' && (
            <div>
              <label className="block text-[11px] font-medium text-slate-600 mb-1">
                Aging Side *
              </label>
              <select
                value={partyKind}
                onChange={(e) =>
                  setPartyKind(e.target.value as 'CUSTOMER' | 'SUPPLIER')
                }
                className="rounded border border-slate-300 px-2.5 py-1.5 text-xs bg-white"
              >
                <option value="CUSTOMER">AR — Customers</option>
                <option value="SUPPLIER">AP — Suppliers</option>
              </select>
            </div>
          )}

          {kind !== 'BALANCE_SHEET' && kind !== 'AGING' && (
            <div>
              <label className="block text-[11px] font-medium text-slate-600 mb-1">
                Date From
              </label>
              <input
                type="date"
                value={dateFrom}
                onChange={(e) => setDateFrom(e.target.value)}
                className="rounded border border-slate-300 px-2.5 py-1.5 text-xs"
              />
            </div>
          )}

          <div>
            <label className="block text-[11px] font-medium text-slate-600 mb-1">
              {kind === 'BALANCE_SHEET' || kind === 'AGING' ? 'As At Date *' : 'Date To *'}
            </label>
            <input
              type="date"
              required
              value={dateTo}
              onChange={(e) => setDateTo(e.target.value)}
              className="rounded border border-slate-300 px-2.5 py-1.5 text-xs"
            />
          </div>

          {(kind === 'GL' || kind === 'TRIAL_BALANCE') && (
            <>
              <div>
                <label className="block text-[11px] font-medium text-slate-600 mb-1">
                  Account From
                </label>
                <input
                  type="text"
                  value={accountCodeFrom}
                  onChange={(e) => setAccountCodeFrom(e.target.value)}
                  placeholder="e.g. 1000-00"
                  className="w-28 rounded border border-slate-300 px-2.5 py-1.5 text-xs font-mono"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-600 mb-1">
                  Account To
                </label>
                <input
                  type="text"
                  value={accountCodeTo}
                  onChange={(e) => setAccountCodeTo(e.target.value)}
                  placeholder="e.g. 9999-00"
                  className="w-28 rounded border border-slate-300 px-2.5 py-1.5 text-xs font-mono"
                />
              </div>
            </>
          )}

          {(kind === 'GL' ||
            kind === 'TRIAL_BALANCE' ||
            kind === 'PROFIT_LOSS' ||
            kind === 'BALANCE_SHEET') && (
            <label className="inline-flex items-center gap-1.5 text-xs text-slate-700 py-1.5">
              <input
                type="checkbox"
                checked={includeZeroBalances}
                onChange={(e) => setIncludeZeroBalances(e.target.checked)}
              />
              Include Zero Balances
            </label>
          )}

          <button
            type="submit"
            disabled={loading}
            className="ml-auto rounded bg-blue-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
          >
            {loading ? 'Running...' : 'Run Report'}
          </button>
        </form>

        {/* Empty State */}
        {!report && !loading && (
          <div className="rounded-lg border border-dashed border-slate-300 bg-white p-10 text-center text-xs text-slate-500">
            Select your filters above and click <strong>Run Report</strong>.
          </div>
        )}

        {/* GL Body */}
        {report && kind === 'GL' && report.glSections && (
          <div className="space-y-4">
            {report.glSections.length === 0 ? (
              <div className="rounded-lg border border-slate-200 bg-white p-8 text-center text-xs text-slate-500">
                No ledger activity found for the selected criteria.
              </div>
            ) : (
              report.glSections.map((sec) => (
                <div
                  key={sec.accountId}
                  className="rounded-lg border border-slate-200 bg-white shadow-xs overflow-hidden"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-4 py-2 text-xs font-semibold">
                    <span className="text-slate-900">
                      <span className="font-mono text-blue-700 mr-2">
                        {sec.accountCode}
                      </span>
                      {sec.accountName}
                    </span>
                    <span className="font-mono tabular-nums text-slate-700">
                      Opening: {formatMoney(sec.openingBalance)} &nbsp;|&nbsp; Closing:{' '}
                      {formatMoney(sec.closingBalance)}
                    </span>
                  </div>
                  <table className="w-full text-xs border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 text-slate-500">
                        <th className="py-1.5 px-3 text-left w-24">Date</th>
                        <th className="py-1.5 px-3 text-left w-28">Doc Ref</th>
                        <th className="py-1.5 px-3 text-left w-14">Kind</th>
                        <th className="py-1.5 px-3 text-left">Description</th>
                        <th className="py-1.5 px-3 text-right w-28">Debit</th>
                        <th className="py-1.5 px-3 text-right w-28">Credit</th>
                        <th className="py-1.5 px-3 text-right w-32">Balance</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {sec.entries.map((entry, idx) => (
                        <tr key={idx} className="hover:bg-slate-50">
                          <td className="py-1.5 px-3 tabular-nums">{entry.date}</td>
                          <td className="py-1.5 px-3 font-mono">{entry.docRef}</td>
                          <td className="py-1.5 px-3 font-mono">{entry.docKind}</td>
                          <td className="py-1.5 px-3 text-slate-700">
                            {entry.description}
                          </td>
                          <td className="py-1.5 px-3 text-right font-mono tabular-nums">
                            {formatMoney(entry.debit, { blankZero: true })}
                          </td>
                          <td className="py-1.5 px-3 text-right font-mono tabular-nums">
                            {formatMoney(entry.credit, { blankZero: true })}
                          </td>
                          <td className="py-1.5 px-3 text-right font-mono tabular-nums font-medium">
                            {formatMoney(entry.runningBalance)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot>
                      <tr className="border-t border-slate-200 bg-slate-50 font-semibold">
                        <td colSpan={4} className="py-1.5 px-3 text-right text-slate-600">
                          Account Totals
                        </td>
                        <td className="py-1.5 px-3 text-right font-mono tabular-nums">
                          {formatMoney(sec.totalDebit)}
                        </td>
                        <td className="py-1.5 px-3 text-right font-mono tabular-nums">
                          {formatMoney(sec.totalCredit)}
                        </td>
                        <td className="py-1.5 px-3 text-right font-mono tabular-nums">
                          {formatMoney(sec.closingBalance)}
                        </td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
              ))
            )}
          </div>
        )}

        {/* Trial Balance Body */}
        {report && kind === 'TRIAL_BALANCE' && report.trialBalanceRows && (
          <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white shadow-xs">
            <table className="w-full text-xs border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                  <th className="py-2 px-3 text-left font-semibold">Code</th>
                  <th className="py-2 px-3 text-left font-semibold">Account Name</th>
                  <th className="py-2 px-3 text-center font-semibold">Stmt</th>
                  <th className="py-2 px-3 text-left font-semibold">Class</th>
                  <th className="py-2 px-3 text-right font-semibold">Gross Debit</th>
                  <th className="py-2 px-3 text-right font-semibold">Gross Credit</th>
                  <th className="py-2 px-3 text-right font-semibold">Net Debit</th>
                  <th className="py-2 px-3 text-right font-semibold">Net Credit</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {report.trialBalanceRows.map((row) => (
                  <tr key={row.accountId} className="hover:bg-slate-50">
                    <td className="py-1.5 px-3 font-mono font-semibold text-slate-900">
                      {row.accountCode}
                    </td>
                    <td className="py-1.5 px-3 text-slate-900">{row.accountName}</td>
                    <td className="py-1.5 px-3 text-center font-mono">
                      {row.statementType}
                    </td>
                    <td className="py-1.5 px-3 text-slate-600">{row.accountClass}</td>
                    <td className="py-1.5 px-3 text-right font-mono tabular-nums">
                      {formatMoney(row.grossDebit, { blankZero: true })}
                    </td>
                    <td className="py-1.5 px-3 text-right font-mono tabular-nums">
                      {formatMoney(row.grossCredit, { blankZero: true })}
                    </td>
                    <td className="py-1.5 px-3 text-right font-mono tabular-nums">
                      {formatMoney(row.netDebit, { blankZero: true })}
                    </td>
                    <td className="py-1.5 px-3 text-right font-mono tabular-nums">
                      {formatMoney(row.netCredit, { blankZero: true })}
                    </td>
                  </tr>
                ))}
                {report.trialBalanceRows.length === 0 && (
                  <tr>
                    <td colSpan={8} className="py-8 text-center text-slate-500">
                      No trial balance rows found.
                    </td>
                  </tr>
                )}
              </tbody>
              <tfoot>
                <tr className="border-t-2 border-slate-300 bg-slate-100 font-bold">
                  <td colSpan={4} className="py-2 px-3 text-right">
                    TOTALS ({session.profile.baseCurrency})
                  </td>
                  <td className="py-2 px-3 text-right font-mono tabular-nums">
                    {formatMoney(report.totalGrossDebit)}
                  </td>
                  <td className="py-2 px-3 text-right font-mono tabular-nums">
                    {formatMoney(report.totalGrossCredit)}
                  </td>
                  <td className="py-2 px-3 text-right font-mono tabular-nums">
                    {formatMoney(report.totalNetDebit)}
                  </td>
                  <td className="py-2 px-3 text-right font-mono tabular-nums">
                    {formatMoney(report.totalNetCredit)}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        )}

        {/* Profit & Loss and Balance Sheet Body */}
        {report &&
          (kind === 'PROFIT_LOSS' || kind === 'BALANCE_SHEET') &&
          report.financialSections && (
            <div className="space-y-4">
              {report.financialSections.map((sec, sIdx) => (
                <div
                  key={sIdx}
                  className="rounded-lg border border-slate-200 bg-white shadow-xs overflow-hidden"
                >
                  <div className="border-b border-slate-200 bg-slate-50 px-4 py-2 text-xs font-bold uppercase tracking-wider text-slate-800">
                    {sec.title}
                  </div>
                  <table className="w-full text-xs border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 text-slate-500">
                        <th className="py-1.5 px-3 text-left w-28">Code</th>
                        <th className="py-1.5 px-3 text-left">Account Name</th>
                        <th className="py-1.5 px-3 text-left w-44">Group</th>
                        <th className="py-1.5 px-3 text-right w-36">
                          Amount ({session.profile.baseCurrency})
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {sec.rows.map((row, rIdx) => (
                        <tr key={rIdx} className="hover:bg-slate-50">
                          <td className="py-1.5 px-3 font-mono font-semibold text-slate-900">
                            {row.accountCode}
                          </td>
                          <td className="py-1.5 px-3 text-slate-900">{row.accountName}</td>
                          <td className="py-1.5 px-3 text-slate-600">{row.groupName}</td>
                          <td className="py-1.5 px-3 text-right font-mono tabular-nums">
                            {formatMoney(row.amount)}
                          </td>
                        </tr>
                      ))}
                      {sec.rows.length === 0 && (
                        <tr>
                          <td colSpan={4} className="py-4 text-center text-slate-400">
                            No accounts in this section.
                          </td>
                        </tr>
                      )}
                    </tbody>
                    <tfoot>
                      <tr className="border-t border-slate-300 bg-slate-50 font-bold">
                        <td colSpan={3} className="py-2 px-3 text-right text-slate-700">
                          Total {sec.title}
                        </td>
                        <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-900">
                          {formatMoney(sec.subtotal)}
                        </td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
              ))}

              {kind === 'PROFIT_LOSS' && report.netProfitLoss !== undefined && (
                <div className="rounded-lg border-2 border-slate-800 bg-white px-4 py-3 flex items-center justify-between text-sm font-bold">
                  <span>NET PROFIT / (LOSS) ({session.profile.baseCurrency})</span>
                  <span
                    className={`font-mono tabular-nums ${
                      decimalToCents(report.netProfitLoss) >= 0
                        ? 'text-emerald-700'
                        : 'text-red-700'
                    }`}
                  >
                    {formatMoney(report.netProfitLoss)}
                  </span>
                </div>
              )}

              {kind === 'BALANCE_SHEET' && (
                <div className="rounded-lg border-2 border-slate-800 bg-white px-4 py-3 space-y-2 text-xs">
                  <div className="flex items-center justify-between font-bold text-sm">
                    <span>TOTAL ASSETS ({session.profile.baseCurrency})</span>
                    <span className="font-mono tabular-nums">
                      {formatMoney(report.totalAssets)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between font-bold text-sm">
                    <span>
                      TOTAL EQUITY &amp; LIABILITIES ({session.profile.baseCurrency})
                    </span>
                    <span className="font-mono tabular-nums">
                      {formatMoney(report.totalEquityAndLiabilities)}
                    </span>
                  </div>
                  <div className="pt-1 border-t border-slate-200 flex items-center justify-between">
                    <span className="text-slate-600">Accounting Equation Check:</span>
                    <span
                      className={`rounded px-2 py-0.5 text-[11px] font-bold ${
                        bsBalanced
                          ? 'bg-emerald-100 text-emerald-800'
                          : 'bg-red-100 text-red-800'
                      }`}
                    >
                      {bsBalanced
                        ? 'BALANCED (Assets = Equity + Liabilities)'
                        : 'OUT OF BALANCE'}
                    </span>
                  </div>
                </div>
              )}
            </div>
          )}

        {/* AR/AP Aging Body */}
        {report && kind === 'AGING' && report.agingRows && (
          <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white shadow-xs">
            <table className="w-full text-xs border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                  <th className="py-2 px-3 text-left font-semibold">Code</th>
                  <th className="py-2 px-3 text-left font-semibold">Party Name</th>
                  <th className="py-2 px-3 text-right font-semibold">Current</th>
                  <th className="py-2 px-3 text-right font-semibold">1-30 Days</th>
                  <th className="py-2 px-3 text-right font-semibold">31-60 Days</th>
                  <th className="py-2 px-3 text-right font-semibold">61-90 Days</th>
                  <th className="py-2 px-3 text-right font-semibold">90+ Days</th>
                  <th className="py-2 px-3 text-right font-semibold">Total</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {report.agingRows.map((row) => (
                  <tr key={row.partyId} className="hover:bg-slate-50">
                    <td className="py-1.5 px-3 font-mono font-semibold text-slate-900">
                      {row.partyCode}
                    </td>
                    <td className="py-1.5 px-3 text-slate-900">{row.partyName}</td>
                    <td className="py-1.5 px-3 text-right font-mono tabular-nums">
                      {formatMoney(row.current, { blankZero: true })}
                    </td>
                    <td className="py-1.5 px-3 text-right font-mono tabular-nums">
                      {formatMoney(row.days30, { blankZero: true })}
                    </td>
                    <td className="py-1.5 px-3 text-right font-mono tabular-nums">
                      {formatMoney(row.days60, { blankZero: true })}
                    </td>
                    <td className="py-1.5 px-3 text-right font-mono tabular-nums">
                      {formatMoney(row.days90, { blankZero: true })}
                    </td>
                    <td className="py-1.5 px-3 text-right font-mono tabular-nums text-red-700">
                      {formatMoney(row.over90, { blankZero: true })}
                    </td>
                    <td className="py-1.5 px-3 text-right font-mono tabular-nums font-bold">
                      {formatMoney(row.total)}
                    </td>
                  </tr>
                ))}
                {report.agingRows.length === 0 && (
                  <tr>
                    <td colSpan={8} className="py-8 text-center text-slate-500">
                      No outstanding open items found for aging.
                    </td>
                  </tr>
                )}
              </tbody>
              <tfoot>
                <tr className="border-t-2 border-slate-300 bg-slate-100 font-bold">
                  <td colSpan={7} className="py-2 px-3 text-right">
                    GRAND TOTAL ({session.profile.baseCurrency})
                  </td>
                  <td className="py-2 px-3 text-right font-mono tabular-nums">
                    {formatMoney(report.agingTotal)}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        )}

        {/* Party Statement Body */}
        {report && kind === 'STATEMENT' && report.statementLines && (
          <div className="space-y-3">
            {report.statementParty && (
              <div className="rounded-lg border border-slate-200 bg-white p-4 shadow-xs flex flex-wrap items-center justify-between gap-3 text-xs">
                <div>
                  <div className="text-sm font-bold text-slate-900">
                    {report.statementParty.code} — {report.statementParty.name}
                  </div>
                  <div className="text-slate-500">
                    {report.statementParty.kind}
                    {report.statementParty.address
                      ? ` | ${report.statementParty.address}`
                      : ''}
                  </div>
                </div>
                <div className="flex items-center gap-6">
                  <div>
                    <span className="text-slate-500">Opening Balance: </span>
                    <span className="font-mono font-semibold">
                      {session.profile.baseCurrency}{' '}
                      {formatMoney(report.statementOpening)}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-500">Closing Balance: </span>
                    <span className="font-mono font-bold text-slate-900">
                      {session.profile.baseCurrency}{' '}
                      {formatMoney(report.statementClosing)}
                    </span>
                  </div>
                </div>
              </div>
            )}

            <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white shadow-xs">
              <table className="w-full text-xs border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                    <th className="py-2 px-3 text-left font-semibold">Date</th>
                    <th className="py-2 px-3 text-left font-semibold">Doc Ref</th>
                    <th className="py-2 px-3 text-left font-semibold">Kind</th>
                    <th className="py-2 px-3 text-left font-semibold">Description</th>
                    <th className="py-2 px-3 text-right font-semibold">Debit</th>
                    <th className="py-2 px-3 text-right font-semibold">Credit</th>
                    <th className="py-2 px-3 text-right font-semibold">Balance</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {report.statementLines.map((line, idx) => (
                    <tr key={idx} className="hover:bg-slate-50">
                      <td className="py-1.5 px-3 tabular-nums">{line.date}</td>
                      <td className="py-1.5 px-3 font-mono font-semibold text-slate-900">
                        {line.docRef}
                      </td>
                      <td className="py-1.5 px-3 font-mono">{line.docKind}</td>
                      <td className="py-1.5 px-3 text-slate-700">{line.description}</td>
                      <td className="py-1.5 px-3 text-right font-mono tabular-nums">
                        {formatMoney(line.debit, { blankZero: true })}
                      </td>
                      <td className="py-1.5 px-3 text-right font-mono tabular-nums">
                        {formatMoney(line.credit, { blankZero: true })}
                      </td>
                      <td className="py-1.5 px-3 text-right font-mono tabular-nums font-medium">
                        {formatMoney(line.balance)}
                      </td>
                    </tr>
                  ))}
                  {report.statementLines.length === 0 && (
                    <tr>
                      <td colSpan={7} className="py-8 text-center text-slate-500">
                        No statement transactions found for the selected period.
                      </td>
                    </tr>
                  )}
                </tbody>
                <tfoot>
                  <tr className="border-t-2 border-slate-300 bg-slate-100 font-bold">
                    <td colSpan={6} className="py-2 px-3 text-right">
                      CLOSING BALANCE ({session.profile.baseCurrency})
                    </td>
                    <td className="py-2 px-3 text-right font-mono tabular-nums">
                      {formatMoney(report.statementClosing)}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </div>
        )}
      </div>

      {report && <ReportPrintView company={session.profile} report={report} />}
    </>
  );
};
