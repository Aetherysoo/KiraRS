import React, { useState } from 'react';
import {
  pickDatabaseFileToCreate,
  pickDatabaseFileToOpen,
  tauriApi,
} from '../api/tauri';
import { ErrorBanner } from '../components/ErrorBanner';
import { KiraLogo } from '../components/KiraLogo';
import type { CompanyProfile, CompanySession } from '../types/ipc';
import { seedBasicChartOfAccounts } from '../utils/basicCoa';

export interface RecentCompany {
  dbPath: string;
  name: string;
  openedAt: string;
}

const RECENT_KEY = 'kirars_recent_companies';

export function loadRecentCompanies(): RecentCompany[] {
  try {
    const raw = localStorage.getItem(RECENT_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveRecentCompany(session: CompanySession): void {
  const existing = loadRecentCompanies().filter((r) => r.dbPath !== session.dbPath);
  const next: RecentCompany[] = [
    {
      dbPath: session.dbPath,
      name: session.profile.name,
      openedAt: new Date().toISOString(),
    },
    ...existing,
  ].slice(0, 8);
  localStorage.setItem(RECENT_KEY, JSON.stringify(next));
}

export function removeRecentCompany(dbPath: string): void {
  const next = loadRecentCompanies().filter((r) => r.dbPath !== dbPath);
  localStorage.setItem(RECENT_KEY, JSON.stringify(next));
}

interface CompanyLauncherProps {
  onOpened: (session: CompanySession) => void;
}

export const CompanyLauncher: React.FC<CompanyLauncherProps> = ({ onOpened }) => {
  const [mode, setMode] = useState<'open' | 'create'>('open');
  const [recent, setRecent] = useState<RecentCompany[]>(() => loadRecentCompanies());
  const [openPath, setOpenPath] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<unknown>(null);

  const currentYear = new Date().getFullYear();
  const [createPath, setCreatePath] = useState('');
  const [fyStart, setFyStart] = useState(`${currentYear}-01-01`);
  const [fyEnd, setFyEnd] = useState(`${currentYear}-12-31`);
  const [seedBasicCoa, setSeedBasicCoa] = useState(true);
  const [profile, setProfile] = useState<CompanyProfile>({
    id: 0,
    name: '',
    regNo: '',
    address1: '',
    address2: '',
    address3: '',
    phone: '',
    email: '',
    baseCurrency: 'MYR',
  });

  const handleOpenDb = async (dbPathToOpen: string) => {
    if (!dbPathToOpen.trim()) return;
    setError(null);
    setLoading(true);
    try {
      const session = await tauriApi.companyOpen({ dbPath: dbPathToOpen.trim() });
      saveRecentCompany(session);
      setRecent(loadRecentCompanies());
      onOpened(session);
    } catch (err) {
      setError(err);
    } finally {
      setLoading(false);
    }
  };

  const handleBrowseOpen = async () => {
    setError(null);
    try {
      const selected = await pickDatabaseFileToOpen();
      if (selected) {
        setOpenPath(selected);
        await handleOpenDb(selected);
      }
    } catch (err) {
      setError(err);
    }
  };

  const handleBrowseCreate = async () => {
    setError(null);
    try {
      const slug = profile.name
        ? profile.name.toLowerCase().replace(/[^a-z0-9]+/g, '_')
        : 'company';
      const selected = await pickDatabaseFileToCreate(`${slug}.db`);
      if (selected) setCreatePath(selected);
    } catch (err) {
      setError(err);
    }
  };

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!createPath.trim()) {
      setError('Please select a database file path.');
      return;
    }
    setLoading(true);
    try {
      const session = await tauriApi.companyCreate({
        dbPath: createPath.trim(),
        profile,
        fyStart,
        fyEnd,
      });
      if (seedBasicCoa) {
        await seedBasicChartOfAccounts(session.sessionId, []);
      }
      saveRecentCompany(session);
      setRecent(loadRecentCompanies());
      onOpened(session);
    } catch (err) {
      setError(err);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-100 flex items-center justify-center p-6">
      <div className="w-full max-w-4xl bg-white rounded-lg border border-slate-200 shadow-lg overflow-hidden">
        {/* Header */}
        <div className="bg-slate-900 text-white px-6 py-4 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <KiraLogo size={36} />
            <div>
              <h1 className="text-lg font-bold tracking-tight">KiraRS</h1>
              <p className="text-xs text-slate-300">
                Double-Entry Accounting Desktop &amp; wkacc Migration Suite
              </p>
            </div>
          </div>
          <div className="flex gap-1 bg-slate-800 p-1 rounded">
            <button
              type="button"
              onClick={() => {
                setMode('open');
                setError(null);
              }}
              className={`px-3 py-1.5 text-xs font-medium rounded ${
                mode === 'open'
                  ? 'bg-blue-600 text-white'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              Open Company
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('create');
                setError(null);
              }}
              className={`px-3 py-1.5 text-xs font-medium rounded ${
                mode === 'create'
                  ? 'bg-blue-600 text-white'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              New Company
            </button>
          </div>
        </div>

        <div className="p-6 space-y-5">
          <ErrorBanner error={error} onDismiss={() => setError(null)} />

          {mode === 'open' ? (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <div className="space-y-4">
                <h2 className="text-sm font-semibold text-slate-800 uppercase tracking-wider">
                  Open Database (.db)
                </h2>
                <p className="text-xs text-slate-600">
                  Select an existing SQLite company database file to begin working.
                </p>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={openPath}
                    onChange={(e) => setOpenPath(e.target.value)}
                    placeholder="C:\Data\company.db"
                    className="flex-1 rounded border border-slate-300 px-3 py-2 text-xs font-mono focus:border-blue-500 focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={handleBrowseOpen}
                    disabled={loading}
                    className="rounded border border-slate-300 bg-slate-50 px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50"
                  >
                    Browse...
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => handleOpenDb(openPath)}
                  disabled={loading || !openPath.trim()}
                  className="w-full rounded bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
                >
                  {loading ? 'Opening...' : 'Open Company Database'}
                </button>
              </div>

              <div className="space-y-3 border-t md:border-t-0 md:border-l border-slate-200 pt-4 md:pt-0 md:pl-6">
                <h2 className="text-sm font-semibold text-slate-800 uppercase tracking-wider">
                  Recent Companies
                </h2>
                {recent.length === 0 ? (
                  <p className="text-xs text-slate-500 italic">
                    No recent company databases opened yet.
                  </p>
                ) : (
                  <ul className="divide-y divide-slate-100 border border-slate-200 rounded">
                    {recent.map((item) => (
                      <li key={item.dbPath}>
                        <button
                          type="button"
                          disabled={loading}
                          onClick={() => handleOpenDb(item.dbPath)}
                          className="w-full text-left px-3 py-2.5 hover:bg-blue-50 transition-colors"
                        >
                          <div className="text-xs font-semibold text-slate-900">
                            {item.name}
                          </div>
                          <div className="text-[11px] font-mono text-slate-500 truncate">
                            {item.dbPath}
                          </div>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          ) : (
            <form onSubmit={handleCreateSubmit} className="space-y-4">
              <h2 className="text-sm font-semibold text-slate-800 uppercase tracking-wider">
                Create New Company Database
              </h2>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="md:col-span-2">
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Database File Path *
                  </label>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      required
                      value={createPath}
                      onChange={(e) => setCreatePath(e.target.value)}
                      placeholder="C:\Data\my_company.db"
                      className="flex-1 rounded border border-slate-300 px-3 py-1.5 text-xs font-mono focus:border-blue-500 focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={handleBrowseCreate}
                      className="rounded border border-slate-300 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100"
                    >
                      Choose Location...
                    </button>
                  </div>
                </div>

                <div>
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
                    Fiscal Year Start *
                  </label>
                  <input
                    type="date"
                    required
                    value={fyStart}
                    onChange={(e) => setFyStart(e.target.value)}
                    className="w-full rounded border border-slate-300 px-3 py-1.5 text-xs focus:border-blue-500 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Fiscal Year End *
                  </label>
                  <input
                    type="date"
                    required
                    value={fyEnd}
                    onChange={(e) => setFyEnd(e.target.value)}
                    className="w-full rounded border border-slate-300 px-3 py-1.5 text-xs focus:border-blue-500 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Base Currency *
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={6}
                    value={profile.baseCurrency}
                    onChange={(e) =>
                      setProfile({ ...profile, baseCurrency: e.target.value.toUpperCase() })
                    }
                    className="w-full rounded border border-slate-300 px-3 py-1.5 text-xs font-mono uppercase focus:border-blue-500 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Phone
                  </label>
                  <input
                    type="text"
                    value={profile.phone}
                    onChange={(e) => setProfile({ ...profile, phone: e.target.value })}
                    className="w-full rounded border border-slate-300 px-3 py-1.5 text-xs focus:border-blue-500 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Email
                  </label>
                  <input
                    type="email"
                    value={profile.email}
                    onChange={(e) => setProfile({ ...profile, email: e.target.value })}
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
              </div>

              <label className="flex items-start gap-2.5 rounded border border-blue-200 bg-blue-50/70 px-3 py-2.5 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={seedBasicCoa}
                  onChange={(e) => setSeedBasicCoa(e.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded border-slate-300 text-blue-600"
                />
                <span className="text-xs text-slate-700">
                  <strong className="text-slate-900">
                    Auto-add Basic 3-Layer Chart of Accounts
                  </strong>
                  <span className="block text-[11px] text-slate-500 mt-0.5">
                    Includes Trade Debtors (AR), Trade Payables (AP), Bank, Cash, Fixed Assets, Share Capital, Retained Earnings, Sales, Purchases, and Administrative Expenses.
                  </span>
                </span>
              </label>

              <div className="pt-2 flex justify-end">
                <button
                  type="submit"
                  disabled={loading}
                  className="rounded bg-blue-600 px-5 py-2 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
                >
                  {loading ? 'Creating...' : 'Create Company'}
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
};
