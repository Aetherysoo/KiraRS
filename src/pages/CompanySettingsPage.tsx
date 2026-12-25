import React, { useEffect, useState } from 'react';
import { tauriApi, type FiscalYearInput } from '../api/tauri';
import { ErrorBanner } from '../components/ErrorBanner';
import { Modal } from '../components/Modal';
import { StatusBadge } from '../components/StatusBadge';
import { removeRecentCompany } from './CompanyLauncher';
import type {
  CompanyProfile,
  CompanySession,
  DocSequence,
  FiscalYear,
  UpdateCheckResult,
} from '../types/ipc';
import { todayIsoDate, VOUCHER_KIND_LABELS } from '../utils/money';

function previewRefPattern(seq: DocSequence, isoDate: string): string {
  const tpl = seq.pattern.trim() || '{PREFIX}{YY}/{SEQ:3}';
  const yyyy = isoDate.length >= 4 ? isoDate.slice(0, 4) : '2026';
  const yy = isoDate.length >= 4 ? isoDate.slice(2, 4) : '26';
  const mm = isoDate.length >= 7 ? isoDate.slice(5, 7) : '01';
  const dd = isoDate.length >= 10 ? isoDate.slice(8, 10) : '01';
  const num = Math.max(1, Math.floor(seq.nextNumber || 1));

  let out = tpl
    .replaceAll('{PREFIX}', seq.prefix)
    .replaceAll('{YYYY}', yyyy)
    .replaceAll('{YY}', yy)
    .replaceAll('{MM}', mm)
    .replaceAll('{DD}', dd);

  for (let w = 2; w <= 6; w++) {
    out = out.replaceAll(`{SEQ:${w}}`, String(num).padStart(w, '0'));
  }
  out = out.replaceAll('{SEQ}', String(num));
  return out;
}

const REF_PATTERN_PRESETS = [
  { label: 'PV26/001', pattern: '{PREFIX}{YY}/{SEQ:3}' },
  { label: 'PV 2612/01', pattern: '{PREFIX} {YY}{MM}/{SEQ:2}' },
  { label: 'PV-2026-0001', pattern: '{PREFIX}-{YYYY}-{SEQ:4}' },
  { label: 'PV2612-001', pattern: '{PREFIX}{YY}{MM}-{SEQ:3}' },
];

interface CompanySettingsPageProps {
  session: CompanySession;
  allowDelete: boolean;
  onAllowDeleteChange: (enabled: boolean) => void;
  onProfileUpdated: (profile: CompanyProfile) => void;
  onFiscalYearsChanged: () => void;
  onCompanyDeleted: () => void;
}

export const CompanySettingsPage: React.FC<CompanySettingsPageProps> = ({
  session,
  allowDelete,
  onAllowDeleteChange,
  onProfileUpdated,
  onFiscalYearsChanged,
  onCompanyDeleted,
}) => {
  const [profile, setProfile] = useState<CompanyProfile>(session.profile);
  const [fiscalYears, setFiscalYears] = useState<FiscalYear[]>([]);
  const [sequences, setSequences] = useState<DocSequence[]>([]);
  const [seqModalOpen, setSeqModalOpen] = useState(false);
  const [savingSeqs, setSavingSeqs] = useState(false);
  const [savingProfile, setSavingProfile] = useState(false);

  // Online Auto-Updater (GitHub Releases)
  const [updateModalOpen, setUpdateModalOpen] = useState(false);
  const [appVersion, setAppVersion] = useState('0.1.0');
  const [updateRepo, setUpdateRepo] = useState<string>(() => {
    try {
      return window.localStorage.getItem('kirars_update_repo') || 'Aetherysoo/KiraRS';
    } catch {
      return 'Aetherysoo/KiraRS';
    }
  });
  const [updateToken, setUpdateToken] = useState<string>(() => {
    try {
      return window.localStorage.getItem('kirars_update_token') || '';
    } catch {
      return '';
    }
  });
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [installingUpdate, setInstallingUpdate] = useState(false);
  const [updateResult, setUpdateResult] = useState<UpdateCheckResult | null>(null);
  const [updateStatusMsg, setUpdateStatusMsg] = useState<string | null>(null);
  const [savedMsg, setSavedMsg] = useState<string | null>(null);
  const [error, setError] = useState<unknown>(null);

  const [fyModalOpen, setFyModalOpen] = useState(false);
  const [fyInput, setFyInput] = useState<FiscalYearInput>({
    label: '',
    startDate: '',
    endDate: '',
  });
  const [savingFy, setSavingFy] = useState(false);

  // 2-step Delete Company state (step 1: confirm, step 2: final unrecoverable warning + 5s countdown)
  const [deleteStep, setDeleteStep] = useState<0 | 1 | 2>(0);
  const [deleteCountdown, setDeleteCountdown] = useState(5);
  const [deletingCompany, setDeletingCompany] = useState(false);

  useEffect(() => {
    if (deleteStep !== 2) return;
    setDeleteCountdown(5);
    const interval = window.setInterval(() => {
      setDeleteCountdown((prev) => {
        if (prev <= 1) {
          window.clearInterval(interval);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(interval);
  }, [deleteStep]);

  const handleConfirmDeleteCompany = async () => {
    setError(null);
    setDeletingCompany(true);
    try {
      await tauriApi.companyDelete({ sessionId: session.sessionId });
      removeRecentCompany(session.dbPath);
      setDeleteStep(0);
      onCompanyDeleted();
    } catch (err) {
      setError(err);
      setDeleteStep(0);
    } finally {
      setDeletingCompany(false);
    }
  };

  const loadFiscalYears = async () => {
    try {
      const list = await tauriApi.fiscalYearList({ sessionId: session.sessionId });
      setFiscalYears(list);
    } catch (err) {
      setError(err);
    }
  };

  const loadSequences = async () => {
    try {
      const list = await tauriApi.docSequenceList({ sessionId: session.sessionId });
      setSequences(list);
    } catch (err) {
      setError(err);
    }
  };

  useEffect(() => {
    setProfile(session.profile);
    void loadFiscalYears();
    void loadSequences();
    void tauriApi
      .appGetVersion()
      .then((v) => setAppVersion(v))
      .catch(() => {});
  }, [session.sessionId]);

  const handleCheckUpdate = async () => {
    setError(null);
    setUpdateStatusMsg(null);
    setUpdateResult(null);
    setCheckingUpdate(true);
    try {
      try {
        window.localStorage.setItem('kirars_update_repo', updateRepo.trim());
        window.localStorage.setItem('kirars_update_token', updateToken.trim());
      } catch {
        // ignore storage errors
      }
      const res = await tauriApi.appCheckUpdate({
        repo: updateRepo.trim(),
        token: updateToken.trim() || null,
      });
      setUpdateResult(res);
      if (!res.updateAvailable) {
        setUpdateStatusMsg(`You are already on the latest version (v${res.currentVersion}).`);
      }
    } catch (err) {
      setError(err);
    } finally {
      setCheckingUpdate(false);
    }
  };

  const handleInstallUpdate = async () => {
    if (!updateResult?.assetApiUrl) return;
    setError(null);
    setUpdateStatusMsg(null);
    setInstallingUpdate(true);
    try {
      const msg = await tauriApi.appInstallUpdate({
        assetApiUrl: updateResult.assetApiUrl,
        assetBrowserUrl: updateResult.assetBrowserUrl ?? null,
        token: updateToken.trim() || null,
      });
      setUpdateStatusMsg(msg);
    } catch (err) {
      setError(err);
      setInstallingUpdate(false);
    }
  };

  const updateSeqField = (
    kind: DocSequence['kind'],
    patch: Partial<DocSequence>,
  ) => {
    setSequences((prev) =>
      prev.map((s) => (s.kind === kind ? { ...s, ...patch } : s)),
    );
  };

  const handleSaveAllSequences = async () => {
    setError(null);
    setSavedMsg(null);
    setSavingSeqs(true);
    try {
      for (const seq of sequences) {
        await tauriApi.docSequenceSave({
          sessionId: session.sessionId,
          input: {
            ...seq,
            nextNumber: Math.max(1, Math.floor(Number(seq.nextNumber) || 1)),
          },
        });
      }
      await loadSequences();
      setSeqModalOpen(false);
      setSavedMsg('Document Ref No templates saved.');
    } catch (err) {
      setError(err);
    } finally {
      setSavingSeqs(false);
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSavedMsg(null);
    setSavingProfile(true);
    try {
      const updated = await tauriApi.companySaveProfile({
        sessionId: session.sessionId,
        profile,
      });
      onProfileUpdated(updated);
      setSavedMsg('Company profile saved.');
    } catch (err) {
      setError(err);
    } finally {
      setSavingProfile(false);
    }
  };

  const openNewFyModal = () => {
    const yr = new Date().getFullYear() + 1;
    setFyInput({
      label: `FY ${yr}`,
      startDate: `${yr}-01-01`,
      endDate: `${yr}-12-31`,
    });
    setFyModalOpen(true);
  };

  const openEditFyModal = (fy: FiscalYear) => {
    setFyInput({
      id: fy.id,
      label: fy.label,
      startDate: fy.startDate,
      endDate: fy.endDate,
      closed: fy.closed,
      retainedEarningsAccountId: fy.retainedEarningsAccountId ?? null,
    });
    setFyModalOpen(true);
  };

  const handleSaveFy = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSavingFy(true);
    try {
      await tauriApi.fiscalYearSave({
        sessionId: session.sessionId,
        input: fyInput,
      });
      setFyModalOpen(false);
      await loadFiscalYears();
      onFiscalYearsChanged();
    } catch (err) {
      setError(err);
    } finally {
      setSavingFy(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-lg font-bold text-slate-900">Company Profile &amp; Fiscal Years</h2>
        <p className="text-xs text-slate-500 font-mono">Database: {session.dbPath}</p>
      </div>

      <ErrorBanner error={error} onDismiss={() => setError(null)} />
      {savedMsg && (
        <div className="rounded border border-emerald-300 bg-emerald-50 px-3 py-2 text-xs font-medium text-emerald-800">
          {savedMsg}
        </div>
      )}

      {/* Company Profile Form */}
      <form
        onSubmit={handleSaveProfile}
        className="rounded-lg border border-slate-200 bg-white p-5 shadow-xs space-y-4"
      >
        <h3 className="text-sm font-semibold text-slate-800 border-b border-slate-100 pb-2">
          Company Profile (Used on Print Letterheads)
        </h3>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="md:col-span-2">
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Company Name *
            </label>
            <input
              type="text"
              required
              value={profile.name}
              onChange={(e) => setProfile({ ...profile, name: e.target.value })}
              className="w-full rounded border border-slate-300 px-3 py-1.5 text-xs focus:border-blue-500 focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Registration No.
            </label>
            <input
              type="text"
              value={profile.regNo}
              onChange={(e) => setProfile({ ...profile, regNo: e.target.value })}
              className="w-full rounded border border-slate-300 px-3 py-1.5 text-xs focus:border-blue-500 focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Address Line 1
            </label>
            <input
              type="text"
              value={profile.address1}
              onChange={(e) => setProfile({ ...profile, address1: e.target.value })}
              className="w-full rounded border border-slate-300 px-3 py-1.5 text-xs focus:border-blue-500 focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Address Line 2
            </label>
            <input
              type="text"
              value={profile.address2}
              onChange={(e) => setProfile({ ...profile, address2: e.target.value })}
              className="w-full rounded border border-slate-300 px-3 py-1.5 text-xs focus:border-blue-500 focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Address Line 3
            </label>
            <input
              type="text"
              value={profile.address3}
              onChange={(e) => setProfile({ ...profile, address3: e.target.value })}
              className="w-full rounded border border-slate-300 px-3 py-1.5 text-xs focus:border-blue-500 focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Phone</label>
            <input
              type="text"
              value={profile.phone}
              onChange={(e) => setProfile({ ...profile, phone: e.target.value })}
              className="w-full rounded border border-slate-300 px-3 py-1.5 text-xs focus:border-blue-500 focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Email</label>
            <input
              type="email"
              value={profile.email}
              onChange={(e) => setProfile({ ...profile, email: e.target.value })}
              className="w-full rounded border border-slate-300 px-3 py-1.5 text-xs focus:border-blue-500 focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Base Currency
            </label>
            <input
              type="text"
              required
              value={profile.baseCurrency}
              onChange={(e) =>
                setProfile({ ...profile, baseCurrency: e.target.value.toUpperCase() })
              }
              className="w-full rounded border border-slate-300 px-3 py-1.5 text-xs font-mono uppercase focus:border-blue-500 focus:outline-none"
            />
          </div>
        </div>
        <div className="flex justify-end">
          <button
            type="submit"
            disabled={savingProfile}
            className="rounded bg-blue-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
          >
            {savingProfile ? 'Saving...' : 'Save Profile'}
          </button>
        </div>
      </form>

      {/* Fiscal Years */}
      <div className="rounded-lg border border-slate-200 bg-white p-5 shadow-xs space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-semibold text-slate-800">Fiscal Years</h3>
          <button
            type="button"
            onClick={openNewFyModal}
            className="rounded bg-slate-800 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-700"
          >
            + Add Fiscal Year
          </button>
        </div>
        <table className="w-full text-xs border-collapse">
          <thead>
            <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
              <th className="py-2 px-3 text-left font-semibold">Label</th>
              <th className="py-2 px-3 text-left font-semibold">Start Date</th>
              <th className="py-2 px-3 text-left font-semibold">End Date</th>
              <th className="py-2 px-3 text-left font-semibold">Status</th>
              <th className="py-2 px-3 text-right font-semibold">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {fiscalYears.map((fy) => (
              <tr key={fy.id} className="hover:bg-slate-50">
                <td className="py-2 px-3 font-medium text-slate-900">{fy.label}</td>
                <td className="py-2 px-3 tabular-nums">{fy.startDate}</td>
                <td className="py-2 px-3 tabular-nums">{fy.endDate}</td>
                <td className="py-2 px-3">
                  <StatusBadge
                    variant={fy.closed ? 'VOID' : 'ACTIVE'}
                    label={fy.closed ? 'CLOSED' : 'OPEN'}
                  />
                </td>
                <td className="py-2 px-3 text-right">
                  {!fy.closed && (
                    <button
                      type="button"
                      onClick={() => openEditFyModal(fy)}
                      className="text-blue-600 hover:underline font-medium"
                    >
                      Edit
                    </button>
                  )}
                </td>
              </tr>
            ))}
            {fiscalYears.length === 0 && (
              <tr>
                <td colSpan={5} className="py-4 text-center text-slate-500">
                  No fiscal years found.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {/* Hidden Advanced / Danger Zone */}
      <details className="rounded-lg border border-slate-200 bg-white p-4 shadow-xs">
        <summary className="cursor-pointer select-none text-xs font-semibold text-slate-600 hover:text-slate-900">
          Advanced / Danger Zone
        </summary>

        {/* Document Ref No Templates (Compact Row -> Opens Modal) */}
        <div className="mt-3 pt-3 border-t border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="text-xs font-bold text-slate-800">
              Document Ref No Templates (Auto-Numbering)
            </div>
            <p className="text-[11px] text-slate-500">
              Customize auto-generated Ref No patterns, prefixes, and next running numbers for Vouchers and Invoices/Notes.
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              void loadSequences();
              setSeqModalOpen(true);
            }}
            className="rounded border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            Edit Templates...
          </button>
        </div>

        {/* App Updates (GitHub Releases) */}
        <div className="mt-4 pt-3 border-t border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="text-xs font-bold text-slate-800">
              App Updates (Current: v{appVersion})
            </div>
            <p className="text-[11px] text-slate-500">
              Check for new versions and install updates directly from GitHub Releases.
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              setUpdateResult(null);
              setUpdateStatusMsg(null);
              setUpdateModalOpen(true);
            }}
            className="rounded border border-blue-300 bg-blue-50 px-3 py-1.5 text-xs font-semibold text-blue-700 hover:bg-blue-100"
          >
            Check for Updates...
          </button>
        </div>

        {/* Delete Permission Toggle */}
        <div className="mt-4 pt-3 border-t border-slate-200 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="text-xs font-bold text-slate-800">
                Allow Deleting Records
              </div>
              <p className="text-[11px] text-slate-500">
                Deleting records is disabled by default to prevent accidental data loss.
              </p>
            </div>
            <span
              className={`rounded px-2 py-0.5 text-[11px] font-semibold ${
                allowDelete
                  ? 'bg-amber-100 text-amber-800'
                  : 'bg-emerald-100 text-emerald-800'
              }`}
            >
              {allowDelete ? 'DELETE ENABLED' : 'PROTECTED (DEFAULT)'}
            </span>
          </div>

          <label className="flex items-start gap-2.5 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={allowDelete}
              onChange={(e) => onAllowDeleteChange(e.target.checked)}
              className="mt-0.5 h-4 w-4 rounded border-slate-300 text-red-600"
            />
            <span className="text-xs text-slate-700">
              <strong className="text-slate-900">
                Enable Delete buttons (Vouchers, Invoices &amp; Notes, Chart of Accounts, Customers &amp; Suppliers)
              </strong>
              <span className="block text-[11px] text-slate-500 mt-0.5">
                Turn this on only when you need to permanently remove records, then turn it back off when done.
              </span>
            </span>
          </label>
        </div>

        {/* Delete Company */}
        <div className="mt-4 pt-3 border-t border-red-100 flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="text-xs font-bold text-red-700">Delete Company</div>
            <p className="text-[11px] text-slate-500">
              Permanently delete this company database file and remove it from Recent Companies.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setDeleteStep(1)}
            className="rounded border border-red-300 bg-red-50 px-3 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-100"
          >
            Delete Company...
          </button>
        </div>
      </details>

      {/* Ref No Templates Modal */}
      <Modal
        open={seqModalOpen}
        title="Document Ref No Templates (Auto-Numbering)"
        maxWidthClass="max-w-4xl"
        onClose={() => {
          if (!savingSeqs) setSeqModalOpen(false);
        }}
      >
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2 rounded bg-slate-50 border border-slate-200 px-3 py-2 text-[11px] text-slate-600">
            <span className="font-semibold text-slate-700">Tokens:</span>
            <code className="rounded bg-white px-1.5 py-0.5 border border-slate-200">{'{PREFIX}'}</code>
            <code className="rounded bg-white px-1.5 py-0.5 border border-slate-200">{'{YYYY}'}</code>
            <code className="rounded bg-white px-1.5 py-0.5 border border-slate-200">{'{YY}'}</code>
            <code className="rounded bg-white px-1.5 py-0.5 border border-slate-200">{'{MM}'}</code>
            <code className="rounded bg-white px-1.5 py-0.5 border border-slate-200">{'{DD}'}</code>
            <code className="rounded bg-white px-1.5 py-0.5 border border-slate-200">{'{SEQ:2}'}</code>
            <code className="rounded bg-white px-1.5 py-0.5 border border-slate-200">{'{SEQ:3}'}</code>
            <code className="rounded bg-white px-1.5 py-0.5 border border-slate-200">{'{SEQ:4}'}</code>
            <span className="ml-auto flex flex-wrap items-center gap-1.5">
              <span className="font-semibold text-slate-700">Apply preset to all:</span>
              {REF_PATTERN_PRESETS.map((preset) => (
                <button
                  key={preset.pattern}
                  type="button"
                  onClick={() =>
                    setSequences((prev) =>
                      prev.map((s) => ({ ...s, pattern: preset.pattern })),
                    )
                  }
                  className="rounded border border-slate-300 bg-white px-2 py-0.5 font-mono text-[10px] text-slate-700 hover:bg-blue-50 hover:border-blue-400"
                  title={`Set all patterns to ${preset.pattern}`}
                >
                  {preset.label}
                </button>
              ))}
            </span>
          </div>

          <div className="overflow-x-auto rounded border border-slate-200">
            <table className="w-full text-xs border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                  <th className="py-2 px-2.5 text-left font-semibold w-44">Document Type</th>
                  <th className="py-2 px-2.5 text-left font-semibold w-24">Prefix</th>
                  <th className="py-2 px-2.5 text-left font-semibold">Template Pattern</th>
                  <th className="py-2 px-2.5 text-right font-semibold w-22">Next No.</th>
                  <th className="py-2 px-2.5 text-left font-semibold w-32">Last Used</th>
                  <th className="py-2 px-2.5 text-left font-semibold w-36">Next Preview</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {sequences.map((seq) => (
                  <tr key={seq.kind} className="hover:bg-slate-50">
                    <td className="py-1.5 px-2.5">
                      <span className="font-mono font-semibold text-slate-900 mr-1.5">
                        {seq.kind}
                      </span>
                      <span className="text-[11px] text-slate-500">
                        {VOUCHER_KIND_LABELS[seq.kind] ?? ''}
                      </span>
                    </td>
                    <td className="py-1.5 px-2.5">
                      <input
                        type="text"
                        value={seq.prefix}
                        onChange={(e) => updateSeqField(seq.kind, { prefix: e.target.value })}
                        className="w-full rounded border border-slate-300 px-2 py-1 text-xs font-mono"
                      />
                    </td>
                    <td className="py-1.5 px-2.5">
                      <input
                        type="text"
                        value={seq.pattern}
                        onChange={(e) => updateSeqField(seq.kind, { pattern: e.target.value })}
                        placeholder="{PREFIX}{YY}/{SEQ:3}"
                        className="w-full rounded border border-slate-300 px-2 py-1 text-xs font-mono"
                      />
                    </td>
                    <td className="py-1.5 px-2.5">
                      <input
                        type="number"
                        min={1}
                        value={seq.nextNumber}
                        onChange={(e) =>
                          updateSeqField(seq.kind, {
                            nextNumber: Math.max(1, Number(e.target.value) || 1),
                          })
                        }
                        className="w-full rounded border border-slate-300 px-2 py-1 text-xs font-mono text-right tabular-nums"
                      />
                    </td>
                    <td className="py-1.5 px-2.5 font-mono text-slate-500">
                      {seq.lastUsedRef || '—'}
                    </td>
                    <td className="py-1.5 px-2.5 font-mono font-semibold text-blue-700">
                      {previewRefPattern(seq, todayIsoDate())}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              disabled={savingSeqs}
              onClick={() => setSeqModalOpen(false)}
              className="rounded border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={savingSeqs || sequences.length === 0}
              onClick={handleSaveAllSequences}
              className="rounded bg-blue-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
            >
              {savingSeqs ? 'Saving...' : 'Save Templates'}
            </button>
          </div>
        </div>
      </Modal>

      {/* Online Auto-Updater Modal */}
      <Modal
        open={updateModalOpen}
        title={`App Updates (Current: v${appVersion})`}
        maxWidthClass="max-w-xl"
        onClose={() => {
          if (!checkingUpdate && !installingUpdate) setUpdateModalOpen(false);
        }}
      >
        <div className="space-y-4 text-xs text-slate-700">
          <div className="space-y-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                GitHub Repository (owner/repo)
              </label>
              <input
                type="text"
                value={updateRepo}
                onChange={(e) => setUpdateRepo(e.target.value)}
                placeholder="Aetherysoo/KiraRS"
                className="w-full rounded border border-slate-300 px-3 py-1.5 text-xs font-mono"
              />
            </div>

            <details className="text-[11px] text-slate-500">
              <summary className="cursor-pointer select-none hover:text-slate-700">
                GitHub Token (optional — only needed for private repositories)
              </summary>
              <div className="mt-2">
                <input
                  type="password"
                  value={updateToken}
                  onChange={(e) => setUpdateToken(e.target.value)}
                  placeholder="Optional token for private repos"
                  className="w-full rounded border border-slate-300 px-3 py-1.5 text-xs font-mono text-slate-800"
                />
              </div>
            </details>
          </div>

          {updateStatusMsg && (
            <div className="rounded border border-emerald-300 bg-emerald-50 px-3 py-2 text-xs font-medium text-emerald-800">
              {updateStatusMsg}
            </div>
          )}

          {updateResult && updateResult.updateAvailable && (
            <div className="rounded-lg border border-blue-200 bg-blue-50 p-3 space-y-2">
              <div className="flex items-center justify-between">
                <span className="font-bold text-blue-900">
                  Update Available: {updateResult.releaseTag}
                </span>
                {updateResult.assetSize && (
                  <span className="font-mono text-[11px] text-blue-700">
                    {(updateResult.assetSize / (1024 * 1024)).toFixed(1)} MB
                  </span>
                )}
              </div>
              {updateResult.releaseNotes && (
                <div className="max-h-32 overflow-y-auto whitespace-pre-wrap rounded bg-white/80 p-2 text-[11px] text-slate-700 border border-blue-100">
                  {updateResult.releaseNotes}
                </div>
              )}
              {!updateResult.assetApiUrl && (
                <div className="text-[11px] text-amber-800">
                  This release does not have an <code className="font-mono">account.exe</code> asset attached yet.
                </div>
              )}
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              disabled={checkingUpdate || installingUpdate}
              onClick={() => setUpdateModalOpen(false)}
              className="rounded border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
            >
              Close
            </button>
            <button
              type="button"
              disabled={checkingUpdate || installingUpdate || !updateRepo.trim()}
              onClick={handleCheckUpdate}
              className="rounded border border-blue-600 bg-white px-3.5 py-1.5 text-xs font-semibold text-blue-700 hover:bg-blue-50 disabled:opacity-50"
            >
              {checkingUpdate ? 'Checking...' : 'Check for Updates'}
            </button>
            {updateResult?.updateAvailable && updateResult.assetApiUrl && (
              <button
                type="button"
                disabled={installingUpdate}
                onClick={handleInstallUpdate}
                className="rounded bg-emerald-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
              >
                {installingUpdate ? 'Downloading & Restarting...' : 'Download & Install Update'}
              </button>
            )}
          </div>
        </div>
      </Modal>

      {/* Step 1: Initial Confirmation */}
      <Modal
        open={deleteStep === 1}
        title="Confirm Delete Company"
        onClose={() => setDeleteStep(0)}
      >
        <div className="space-y-4 text-xs text-slate-700">
          <p>
            Are you sure you want to delete{' '}
            <strong className="text-slate-900">{session.profile.name}</strong>?
          </p>
          <div className="rounded bg-slate-50 border border-slate-200 px-3 py-2 font-mono text-[11px] text-slate-600 break-all">
            {session.dbPath}
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setDeleteStep(0)}
              className="rounded border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => setDeleteStep(2)}
              className="rounded bg-red-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-red-700"
            >
              Yes, Continue
            </button>
          </div>
        </div>
      </Modal>

      {/* Step 2: Final Unrecoverable Warning + 5s Countdown */}
      <Modal
        open={deleteStep === 2}
        title="Final Warning — Permanent Deletion"
        onClose={() => {
          if (!deletingCompany) setDeleteStep(0);
        }}
      >
        <div className="space-y-4 text-xs text-slate-700">
          <div className="rounded-md border border-red-300 bg-red-50 p-3 text-red-900 space-y-1">
            <div className="font-bold text-sm">This action is permanent and unrecoverable.</div>
            <p>
              Deleting <strong>{session.profile.name}</strong> will permanently erase the database
              file (all accounts, vouchers, invoices, allocations, and reports) and remove it from
              your Recent Companies list. It cannot be recovered once deleted.
            </p>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              disabled={deletingCompany}
              onClick={() => setDeleteStep(0)}
              className="rounded border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={deleteCountdown > 0 || deletingCompany}
              onClick={handleConfirmDeleteCompany}
              className="rounded bg-red-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-red-700 disabled:bg-red-300 disabled:cursor-not-allowed"
            >
              {deletingCompany
                ? 'Deleting...'
                : deleteCountdown > 0
                  ? `Delete Permanently (${deleteCountdown}s)`
                  : 'Delete Permanently'}
            </button>
          </div>
        </div>
      </Modal>

      <Modal
        open={fyModalOpen}
        title={fyInput.id ? 'Edit Fiscal Year' : 'Add Fiscal Year'}
        onClose={() => setFyModalOpen(false)}
      >
        <form onSubmit={handleSaveFy} className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Label *</label>
            <input
              type="text"
              required
              value={fyInput.label}
              onChange={(e) => setFyInput({ ...fyInput, label: e.target.value })}
              className="w-full rounded border border-slate-300 px-3 py-1.5 text-xs"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Start Date *
              </label>
              <input
                type="date"
                required
                value={fyInput.startDate}
                onChange={(e) => setFyInput({ ...fyInput, startDate: e.target.value })}
                className="w-full rounded border border-slate-300 px-3 py-1.5 text-xs"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                End Date *
              </label>
              <input
                type="date"
                required
                value={fyInput.endDate}
                onChange={(e) => setFyInput({ ...fyInput, endDate: e.target.value })}
                className="w-full rounded border border-slate-300 px-3 py-1.5 text-xs"
              />
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setFyModalOpen(false)}
              className="rounded border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={savingFy}
              className="rounded bg-blue-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
            >
              {savingFy ? 'Saving...' : 'Save Fiscal Year'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
