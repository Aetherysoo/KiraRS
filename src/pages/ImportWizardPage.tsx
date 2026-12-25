import React, { useMemo, useState } from 'react';
import { pickFolder, tauriApi } from '../api/tauri';
import { ErrorBanner } from '../components/ErrorBanner';
import { InfoTooltip } from '../components/InfoTooltip';
import { StatusBadge } from '../components/StatusBadge';
import type {
  CompanySession,
  ImportCommitResult,
  ImportPreview,
} from '../types/ipc';
import { formatMoney } from '../utils/money';

interface ImportWizardPageProps {
  session: CompanySession;
  onImportCommitted: () => Promise<void>;
}

export const ImportWizardPage: React.FC<ImportWizardPageProps> = ({
  session,
  onImportCommitted,
}) => {
  const [sourceDir, setSourceDir] = useState('');
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [commitResult, setCommitResult] = useState<ImportCommitResult | null>(null);
  const [severityFilter, setSeverityFilter] = useState<
    'ALL' | 'INFO' | 'WARNING' | 'QUARANTINE'
  >('ALL');
  const [loadingPreview, setLoadingPreview] = useState(false);
  const [committing, setCommitting] = useState(false);
  const [error, setError] = useState<unknown>(null);

  const handleBrowse = async () => {
    setError(null);
    try {
      const folder = await pickFolder('Select wkacc DBF Folder');
      if (folder) {
        setSourceDir(folder);
        setPreview(null);
        setCommitResult(null);
      }
    } catch (err) {
      setError(err);
    }
  };

  const handlePreview = async () => {
    if (!sourceDir.trim()) return;
    setError(null);
    setCommitResult(null);
    setLoadingPreview(true);
    try {
      const res = await tauriApi.importPreview({
        sessionId: session.sessionId,
        sourceDir: sourceDir.trim(),
      });
      setPreview(res);
    } catch (err) {
      setError(err);
    } finally {
      setLoadingPreview(false);
    }
  };

  const handleCommit = async () => {
    if (!preview) return;
    setError(null);
    setCommitting(true);
    try {
      const res = await tauriApi.importCommit({
        sessionId: session.sessionId,
        sourceDir: preview.sourceDir,
      });
      setCommitResult(res);
      await onImportCommitted();
    } catch (err) {
      setError(err);
    } finally {
      setCommitting(false);
    }
  };

  const exceptionCounts = useMemo(() => {
    const counts = { INFO: 0, WARNING: 0, QUARANTINE: 0 };
    if (!preview) return counts;
    for (const ex of preview.exceptions) {
      counts[ex.severity] = (counts[ex.severity] || 0) + 1;
    }
    return counts;
  }, [preview]);

  const filteredExceptions = useMemo(() => {
    if (!preview) return [];
    if (severityFilter === 'ALL') return preview.exceptions;
    return preview.exceptions.filter((ex) => ex.severity === severityFilter);
  }, [preview, severityFilter]);

  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-lg font-bold text-slate-900 inline-flex items-center">
          wkacc .DBF Import Wizard
          <InfoTooltip
            position="bottom"
            text="Reads legacy FoxPro wkacc.EXE tables (COFILE, ACCT, CUST, glref, glfile, plopen). Always click Preview Import first to review counts and any WARNING or QUARANTINE items before committing."
          />
        </h2>
        <p className="text-xs text-slate-500">
          Preview legacy FoxPro / wkacc .DBF datasets, inspect exceptions, and commit to
          the active SQLite company database.
        </p>
      </div>

      <ErrorBanner error={error} onDismiss={() => setError(null)} />

      {/* Step 1: Folder Picker */}
      <div className="rounded-lg border border-slate-200 bg-white p-4 shadow-xs space-y-3">
        <div className="text-xs font-semibold text-slate-700 uppercase tracking-wider">
          Step 1: Select wkacc Source Folder
        </div>
        <div className="flex flex-wrap gap-2">
          <input
            type="text"
            value={sourceDir}
            onChange={(e) => setSourceDir(e.target.value)}
            placeholder="C:\wkacc\DATA"
            className="flex-1 min-w-64 rounded border border-slate-300 px-3 py-1.5 text-xs font-mono"
          />
          <button
            type="button"
            onClick={handleBrowse}
            className="rounded border border-slate-300 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100"
          >
            Browse Folder...
          </button>
          <button
            type="button"
            onClick={handlePreview}
            disabled={loadingPreview || !sourceDir.trim()}
            className="rounded bg-blue-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
          >
            {loadingPreview ? 'Scanning .DBF...' : 'Preview Import'}
          </button>
        </div>
      </div>

      {/* Commit Result */}
      {commitResult && (
        <div className="rounded-lg border border-emerald-300 bg-emerald-50 p-4 space-y-2">
          <div className="text-sm font-bold text-emerald-900">
            Import Committed (Batch #{commitResult.batchId})
          </div>
          <div className="grid grid-cols-2 md:grid-cols-6 gap-2 text-xs text-emerald-800">
            <div>Accounts: {commitResult.accountsImported}</div>
            <div>Parties: {commitResult.partiesImported}</div>
            <div>Documents: {commitResult.documentsImported}</div>
            <div>Lines: {commitResult.linesImported}</div>
            <div>Open Items: {commitResult.openItemsImported}</div>
            <div>Exceptions: {commitResult.exceptionsRecorded}</div>
          </div>
        </div>
      )}

      {/* Step 2: Preview Summary & Exceptions */}
      {preview && (
        <div className="space-y-4">
          <div className="rounded-lg border border-slate-200 bg-white p-4 shadow-xs space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3">
              <div>
                <div className="flex items-center gap-2">
                  <h3 className="text-sm font-bold text-slate-900">
                    {preview.companyName || 'Legacy Dataset'}
                  </h3>
                  {preview.alreadyImported && (
                    <StatusBadge variant="WARNING" label="ALREADY IMPORTED" />
                  )}
                </div>
                <p className="text-xs text-slate-500 font-mono">
                  FY: {preview.fiscalStart} to {preview.fiscalEnd} | Key: {preview.sourceKey}
                </p>
              </div>
              <button
                type="button"
                onClick={handleCommit}
                disabled={committing || !!commitResult}
                className="rounded bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
              >
                {committing
                  ? 'Committing...'
                  : commitResult
                    ? 'Committed'
                    : 'Commit Import'}
              </button>
            </div>

            <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-7 gap-3">
              {[
                { label: 'Accounts', value: String(preview.accountsCount) },
                { label: 'Parties', value: String(preview.partiesCount) },
                { label: 'Documents', value: String(preview.documentsCount) },
                { label: 'Journal Lines', value: String(preview.linesCount) },
                { label: 'Open Items', value: String(preview.openItemsCount) },
                { label: 'Gross Debit', value: formatMoney(preview.grossDebit) },
                { label: 'Gross Credit', value: formatMoney(preview.grossCredit) },
              ].map((stat) => (
                <div
                  key={stat.label}
                  className="rounded border border-slate-200 bg-slate-50 p-2.5"
                >
                  <div className="text-[11px] text-slate-500">{stat.label}</div>
                  <div className="text-sm font-bold text-slate-900 tabular-nums font-mono mt-0.5">
                    {stat.value}
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Exceptions Table */}
          <div className="rounded-lg border border-slate-200 bg-white shadow-xs overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-slate-50 px-4 py-2.5">
              <div className="text-xs font-semibold text-slate-700">
                Import Exceptions ({preview.exceptions.length})
              </div>
              <div className="flex items-center gap-1 text-xs">
                {(
                  [
                    { key: 'ALL', label: `All (${preview.exceptions.length})` },
                    { key: 'QUARANTINE', label: `Quarantine (${exceptionCounts.QUARANTINE})` },
                    { key: 'WARNING', label: `Warning (${exceptionCounts.WARNING})` },
                    { key: 'INFO', label: `Info (${exceptionCounts.INFO})` },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.key}
                    type="button"
                    onClick={() => setSeverityFilter(tab.key)}
                    className={`rounded px-2.5 py-1 font-medium ${
                      severityFilter === tab.key
                        ? 'bg-white text-blue-700 shadow-xs border border-slate-200'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="max-h-96 overflow-y-auto">
              <table className="w-full text-xs border-collapse">
                <thead className="sticky top-0 bg-slate-50 border-b border-slate-200">
                  <tr className="text-slate-600">
                    <th className="py-2 px-3 text-left font-semibold w-28">Severity</th>
                    <th className="py-2 px-3 text-left font-semibold w-40">Category</th>
                    <th className="py-2 px-3 text-left font-semibold w-36">Source ID</th>
                    <th className="py-2 px-3 text-left font-semibold">Message</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredExceptions.map((ex, i) => (
                    <tr key={ex.id ?? i} className="hover:bg-slate-50">
                      <td className="py-1.5 px-3">
                        <StatusBadge variant={ex.severity} />
                      </td>
                      <td className="py-1.5 px-3 font-mono text-slate-700">
                        {ex.category}
                      </td>
                      <td className="py-1.5 px-3 font-mono text-slate-600">
                        {ex.sourceId}
                      </td>
                      <td className="py-1.5 px-3 text-slate-800">{ex.message}</td>
                    </tr>
                  ))}
                  {filteredExceptions.length === 0 && (
                    <tr>
                      <td colSpan={4} className="py-6 text-center text-slate-500">
                        No exceptions in this category.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
