import React, { useEffect, useMemo, useState } from 'react';
import { tauriApi } from '../api/tauri';
import { ErrorBanner } from '../components/ErrorBanner';
import { InfoTooltip } from '../components/InfoTooltip';
import type {
  Account,
  CompanySession,
  FiscalYear,
  YearCloseCommitResult,
  YearClosePreview,
} from '../types/ipc';
import { addDaysIsoDate, decimalToCents, formatMoney } from '../utils/money';

interface YearEndClosePageProps {
  session: CompanySession;
  accounts: Account[];
  onYearClosed?: (nextFiscalYear: FiscalYear) => void;
}

function suggestNextFy(fy: FiscalYear): {
  label: string;
  startDate: string;
  endDate: string;
} {
  const nextStart = addDaysIsoDate(fy.endDate, 1);
  const [y, m, d] = nextStart.split('-').map(Number);
  const endDt = new Date(Date.UTC(y + 1, m - 1, d - 1));
  const nextEnd = endDt.toISOString().slice(0, 10);
  return {
    label: `FY ${nextStart.slice(0, 4)}`,
    startDate: nextStart,
    endDate: nextEnd,
  };
}

export const YearEndClosePage: React.FC<YearEndClosePageProps> = ({
  session,
  accounts,
  onYearClosed,
}) => {
  const [fiscalYears, setFiscalYears] = useState<FiscalYear[]>([]);
  const [selectedFyId, setSelectedFyId] = useState<number | ''>('');
  const [preview, setPreview] = useState<YearClosePreview | null>(null);
  const [previewing, setPreviewing] = useState(false);

  const [retainedEarningsAccountId, setRetainedEarningsAccountId] = useState<number | ''>('');
  const [nextYearLabel, setNextYearLabel] = useState('');
  const [nextStartDate, setNextStartDate] = useState('');
  const [nextEndDate, setNextEndDate] = useState('');

  const [committing, setCommitting] = useState(false);
  const [commitResult, setCommitResult] = useState<YearCloseCommitResult | null>(null);
  const [error, setError] = useState<unknown>(null);

  const bsAccounts = useMemo(() => {
    return accounts
      .filter((a) => a.statementType === 'BS' && a.accountClass === 'EQUITY' && a.active)
      .sort((a, b) => a.code.localeCompare(b.code));
  }, [accounts]);

  const loadFiscalYears = async () => {
    setError(null);
    try {
      const list = await tauriApi.fiscalYearList({ sessionId: session.sessionId });
      setFiscalYears(list);
      const openFy =
        list.find((f) => !f.closed && f.id === session.activeFiscalYear?.id) ??
        list.find((f) => !f.closed);
      if (openFy && !selectedFyId) {
        setSelectedFyId(openFy.id);
        const suggested = suggestNextFy(openFy);
        setNextYearLabel(suggested.label);
        setNextStartDate(suggested.startDate);
        setNextEndDate(suggested.endDate);
        if (openFy.retainedEarningsAccountId) {
          setRetainedEarningsAccountId(openFy.retainedEarningsAccountId);
        }
      }
    } catch (err) {
      setError(err);
    }
  };

  useEffect(() => {
    void loadFiscalYears();
  }, [session.sessionId]);

  useEffect(() => {
    if (retainedEarningsAccountId || bsAccounts.length === 0) return;
    const reAcct =
      bsAccounts.find(
        (a) =>
          a.accountClass === 'EQUITY' &&
          /retained|accumulated|profit/i.test(a.name),
      ) ?? bsAccounts.find((a) => a.accountClass === 'EQUITY');
    if (reAcct) setRetainedEarningsAccountId(reAcct.id);
  }, [bsAccounts, retainedEarningsAccountId]);

  const handleSelectFy = (fyIdStr: string) => {
    const id = fyIdStr ? Number(fyIdStr) : '';
    setSelectedFyId(id);
    setPreview(null);
    setCommitResult(null);
    const fy = fiscalYears.find((f) => f.id === id);
    if (fy) {
      const suggested = suggestNextFy(fy);
      setNextYearLabel(suggested.label);
      setNextStartDate(suggested.startDate);
      setNextEndDate(suggested.endDate);
      if (fy.retainedEarningsAccountId) {
        setRetainedEarningsAccountId(fy.retainedEarningsAccountId);
      }
    }
  };

  const handlePreview = async () => {
    if (!selectedFyId) return;
    setError(null);
    setCommitResult(null);
    setPreviewing(true);
    try {
      const res = await tauriApi.yearClosePreview({
        sessionId: session.sessionId,
        fiscalYearId: Number(selectedFyId),
      });
      setPreview(res);
    } catch (err) {
      setError(err);
    } finally {
      setPreviewing(false);
    }
  };

  const handleCommit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedFyId || !retainedEarningsAccountId) return;
    setError(null);
    setCommitting(true);
    try {
      const res = await tauriApi.yearCloseCommit({
        sessionId: session.sessionId,
        req: {
          fiscalYearId: Number(selectedFyId),
          retainedEarningsAccountId: Number(retainedEarningsAccountId),
          nextYearLabel: nextYearLabel.trim(),
          nextStartDate,
          nextEndDate,
        },
      });
      setCommitResult(res);
      setPreview(null);
      await loadFiscalYears();
      onYearClosed?.(res.nextFiscalYear);
    } catch (err) {
      setError(err);
    } finally {
      setCommitting(false);
    }
  };

  const openFiscalYears = fiscalYears.filter((f) => !f.closed);

  return (
    <div className="space-y-4 max-w-4xl">
      <div>
        <h2 className="text-lg font-bold text-slate-900 inline-flex items-center">
          Financial Year-End Closing
          <InfoTooltip
            position="bottom"
            text="Posts a closing journal transferring Net Profit/Loss into an active Balance Sheet Equity (Retained Earnings) account, locks the closed year, and opens the next fiscal year. Historical P&L for the closed year remains intact."
          />
        </h2>
        <p className="text-xs text-slate-500">
          Close an open fiscal year, transfer Net P&amp;L to Retained Earnings, and roll Balance Sheet opening balances into the next fiscal year.
        </p>
      </div>

      <ErrorBanner error={error} onDismiss={() => setError(null)} />

      {commitResult && (
        <div className="rounded-lg border border-emerald-300 bg-emerald-50 p-4 text-xs text-emerald-900 space-y-1">
          <div className="font-bold text-sm">Year-End Closing Completed</div>
          <div>
            Closed Fiscal Year #{commitResult.closedFiscalYearId} &rarr; Opened{' '}
            <strong>{commitResult.nextFiscalYear.label}</strong> (
            {commitResult.nextFiscalYear.startDate} to {commitResult.nextFiscalYear.endDate})
          </div>
          <div>
            Net P&amp;L Transferred:{' '}
            <span className="font-mono font-bold">
              {session.profile.baseCurrency} {formatMoney(commitResult.netProfitLoss)}
            </span>{' '}
            | Closing Doc #{commitResult.closingDocumentId} | Opening BF Doc #
            {commitResult.openingDocumentId}
          </div>
        </div>
      )}

      {/* Step 1: Select Fiscal Year & Preview */}
      <div className="rounded-lg border border-slate-200 bg-white p-4 shadow-xs space-y-3">
        <div className="text-xs font-bold uppercase tracking-wider text-slate-700">
          Step 1: Select Open Fiscal Year &amp; Preview
        </div>
        <div className="flex flex-wrap items-end gap-3">
          <div className="flex-1 min-w-60">
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Open Fiscal Year *
            </label>
            <select
              value={selectedFyId}
              onChange={(e) => handleSelectFy(e.target.value)}
              className="w-full rounded border border-slate-300 px-2.5 py-1.5 text-xs bg-white"
            >
              <option value="">-- Select Open Fiscal Year --</option>
              {openFiscalYears.map((fy) => (
                <option key={fy.id} value={fy.id}>
                  {fy.label} ({fy.startDate} to {fy.endDate})
                </option>
              ))}
            </select>
          </div>
          <button
            type="button"
            onClick={handlePreview}
            disabled={!selectedFyId || previewing}
            className="rounded bg-blue-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
          >
            {previewing ? 'Calculating...' : 'Run Closing Preview'}
          </button>
        </div>

        {openFiscalYears.length === 0 && (
          <p className="text-xs text-amber-700">
            No open fiscal years available to close.
          </p>
        )}
      </div>

      {/* Preview Results */}
      {preview && (
        <div className="rounded-lg border border-slate-200 bg-white p-4 shadow-xs space-y-4">
          <div className="flex items-center justify-between border-b border-slate-200 pb-2">
            <div>
              <div className="text-sm font-bold text-slate-900">
                Preview: {preview.label} ({preview.startDate} to {preview.endDate})
              </div>
              <div className="text-[11px] text-slate-500">
                Balance Sheet Accounts to Roll Forward: {preview.balanceSheetAccountsCount}
              </div>
            </div>
            <span
              className={`rounded px-2.5 py-1 text-xs font-bold ${
                preview.canClose
                  ? 'bg-emerald-100 text-emerald-800'
                  : 'bg-red-100 text-red-800'
              }`}
            >
              {preview.canClose ? 'READY TO CLOSE' : 'CANNOT CLOSE'}
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="rounded border border-slate-200 bg-slate-50 p-3">
              <div className="text-[11px] text-slate-500 uppercase font-semibold">
                Total Revenue
              </div>
              <div className="text-base font-mono font-bold text-slate-900 mt-1">
                {session.profile.baseCurrency} {formatMoney(preview.totalRevenue)}
              </div>
            </div>
            <div className="rounded border border-slate-200 bg-slate-50 p-3">
              <div className="text-[11px] text-slate-500 uppercase font-semibold">
                Total Expense
              </div>
              <div className="text-base font-mono font-bold text-slate-900 mt-1">
                {session.profile.baseCurrency} {formatMoney(preview.totalExpense)}
              </div>
            </div>
            <div className="rounded border border-slate-200 bg-slate-50 p-3">
              <div className="text-[11px] text-slate-500 uppercase font-semibold">
                Net Profit / (Loss)
              </div>
              <div
                className={`text-base font-mono font-bold mt-1 ${
                  decimalToCents(preview.netProfitLoss) >= 0
                    ? 'text-emerald-700'
                    : 'text-red-700'
                }`}
              >
                {session.profile.baseCurrency} {formatMoney(preview.netProfitLoss)}
              </div>
            </div>
          </div>

          {preview.warnings.length > 0 && (
            <div className="rounded border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900 space-y-1">
              <div className="font-bold">Warnings:</div>
              <ul className="list-disc pl-5 space-y-0.5">
                {preview.warnings.map((w, i) => (
                  <li key={i}>{w}</li>
                ))}
              </ul>
            </div>
          )}

          {/* Step 2: Commit Form */}
          <form onSubmit={handleCommit} className="border-t border-slate-200 pt-4 space-y-3">
            <div className="text-xs font-bold uppercase tracking-wider text-slate-700">
              Step 2: Retained Earnings &amp; Next Fiscal Year
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div className="md:col-span-2">
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Retained Earnings BS Account *
                </label>
                <select
                  required
                  value={retainedEarningsAccountId}
                  onChange={(e) =>
                    setRetainedEarningsAccountId(
                      e.target.value ? Number(e.target.value) : '',
                    )
                  }
                  className="w-full rounded border border-slate-300 px-2.5 py-1.5 text-xs bg-white"
                >
                  <option value="">-- Select Retained Earnings Account --</option>
                  {bsAccounts.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.code} — {a.name} ({a.accountClass})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Next Fiscal Year Label *
                </label>
                <input
                  type="text"
                  required
                  value={nextYearLabel}
                  onChange={(e) => setNextYearLabel(e.target.value)}
                  placeholder="e.g. FY 2027"
                  className="w-full rounded border border-slate-300 px-2.5 py-1.5 text-xs"
                />
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Next Start Date *
                  </label>
                  <input
                    type="date"
                    required
                    value={nextStartDate}
                    onChange={(e) => setNextStartDate(e.target.value)}
                    className="w-full rounded border border-slate-300 px-2.5 py-1.5 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Next End Date *
                  </label>
                  <input
                    type="date"
                    required
                    value={nextEndDate}
                    onChange={(e) => setNextEndDate(e.target.value)}
                    className="w-full rounded border border-slate-300 px-2.5 py-1.5 text-xs"
                  />
                </div>
              </div>
            </div>

            <div className="flex justify-end pt-2">
              <button
                type="submit"
                disabled={!preview.canClose || committing || !retainedEarningsAccountId}
                className="rounded bg-emerald-600 px-5 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
              >
                {committing ? 'Closing Fiscal Year...' : 'Commit Year-End Close'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
