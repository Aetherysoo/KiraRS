import { useCallback, useEffect, useState } from 'react';
import { tauriApi } from './api/tauri';
import { ErrorBanner } from './components/ErrorBanner';
import { InfoTooltip } from './components/InfoTooltip';
import { KiraLogo } from './components/KiraLogo';
import { Modal } from './components/Modal';
import { ReleaseNotesView } from './components/ReleaseNotesView';
import { ChartOfAccountsPage } from './pages/ChartOfAccountsPage';
import { CompanyLauncher } from './pages/CompanyLauncher';
import { CompanySettingsPage } from './pages/CompanySettingsPage';
import { InvoicesPage } from './pages/InvoicesPage';
import { KnockOffPage } from './pages/KnockOffPage';
import { PartiesPage } from './pages/PartiesPage';
import { ReportsPage } from './pages/ReportsPage';
import { VouchersPage } from './pages/VouchersPage';
import { YearEndClosePage } from './pages/YearEndClosePage';
import type {
  Account,
  CompanyProfile,
  CompanySession,
  Party,
  ReportKind,
  UpdateCheckResult,
} from './types/ipc';

type NavTab =
  | 'vouchers'
  | 'invoices'
  | 'knockoff'
  | 'accounts'
  | 'parties'
  | 'reports'
  | 'year_close'
  | 'company';

const NAV_ITEMS: Array<{ key: NavTab; label: string; group: string; tip: string }> = [
  {
    key: 'vouchers',
    label: 'Vouchers (JV/PV/RV/CB)',
    group: 'Transactions',
    tip: 'Record Journal Vouchers (JV), Payment Vouchers (PV), Receiving Vouchers (RV), and Cashbook (CB) entries.',
  },
  {
    key: 'invoices',
    label: 'Invoices & Notes',
    group: 'Transactions',
    tip: 'Issue Sales/Purchase Invoices (SINV/PINV) and Debit/Credit Notes (SDN/SCN/PDN/PCN). Posted invoices create AR/AP open items.',
  },
  {
    key: 'knockoff',
    label: 'AR/AP Knock-Off',
    group: 'Transactions',
    tip: 'Match posted Receiving Vouchers, Payment Vouchers, or Credit Notes against unpaid customer/supplier invoices.',
  },
  {
    key: 'accounts',
    label: 'Chart of Accounts',
    group: 'Master Data',
    tip: 'Manage General Ledger account codes (Assets, Liabilities, Equity, Revenue, Expenses) and control account flags.',
  },
  {
    key: 'parties',
    label: 'Customers & Suppliers',
    group: 'Master Data',
    tip: 'Maintain Debtors (Customers) and Creditors (Suppliers), payment terms, credit limits, and linked control accounts.',
  },
  {
    key: 'reports',
    label: 'Financial Reports',
    group: 'Reports',
    tip: 'Run, print (A4/PDF), and export to CSV: General Ledger, Trial Balance, Profit & Loss, Balance Sheet, Aging, and Statements.',
  },
  {
    key: 'year_close',
    label: 'Year-End Closing',
    group: 'Tools',
    tip: 'Transfer Net Profit/Loss into Retained Earnings, lock the closed fiscal year, and open the next fiscal year.',
  },
  {
    key: 'company',
    label: 'Company & Fiscal Year',
    group: 'Settings',
    tip: 'Edit company letterhead details (used on printed vouchers & reports) and manage financial year date ranges.',
  },
];

const NavIcon: React.FC<{ tab: NavTab }> = ({ tab }) => {
  const common = {
    width: 16,
    height: 16,
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 1.9,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
    className: 'shrink-0',
    'aria-hidden': true,
  };

  switch (tab) {
    case 'vouchers':
      return (
        <svg {...common}>
          <path d="M4 3h16v18l-3-2-3 2-2-2-2 2-3-2-3 2V3z" />
          <path d="M8 8h8M8 12h6" />
        </svg>
      );
    case 'invoices':
      return (
        <svg {...common}>
          <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
          <path d="M14 2v6h6M8 13h8M8 17h5" />
        </svg>
      );
    case 'knockoff':
      return (
        <svg {...common}>
          <path d="M9 11l3 3L22 4" />
          <path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11" />
        </svg>
      );
    case 'accounts':
      return (
        <svg {...common}>
          <path d="M12 2L2 7l10 5 10-5-10-5z" />
          <path d="M2 12l10 5 10-5" />
          <path d="M2 17l10 5 10-5" />
        </svg>
      );
    case 'parties':
      return (
        <svg {...common}>
          <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
          <circle cx="9" cy="7" r="4" />
          <path d="M23 21v-2a4 4 0 0 0-3-3.87" />
          <path d="M16 3.13a4 4 0 0 1 0 7.75" />
        </svg>
      );
    case 'reports':
      return (
        <svg {...common}>
          <path d="M3 3v18h18" />
          <path d="M7 16v-5M12 16V8M17 16v-8" />
        </svg>
      );
    case 'year_close':
      return (
        <svg {...common}>
          <rect x="3" y="4" width="18" height="18" rx="2" />
          <line x1="16" y1="2" x2="16" y2="6" />
          <line x1="8" y1="2" x2="8" y2="6" />
          <line x1="3" y1="10" x2="21" y2="10" />
          <path d="M9 16l2 2 4-4" />
        </svg>
      );
    case 'company':
      return (
        <svg {...common}>
          <circle cx="12" cy="12" r="3" />
          <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33h.08a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82v.08a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
        </svg>
      );
  }
};

export default function App() {
  const [session, setSession] = useState<CompanySession | null>(null);
  const [activeTab, setActiveTab] = useState<NavTab>('vouchers');
  const [activeReportKind, setActiveReportKind] = useState<ReportKind>('GL');
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [parties, setParties] = useState<Party[]>([]);
  const [masterError, setMasterError] = useState<unknown>(null);
  const [allowDelete, setAllowDelete] = useState(false);
  const [availableUpdate, setAvailableUpdate] = useState<UpdateCheckResult | null>(null);
  const [updateBannerDismissed, setUpdateBannerDismissed] = useState(false);
  const [updateDetailsOpen, setUpdateDetailsOpen] = useState(false);
  const [installingBannerUpdate, setInstallingBannerUpdate] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem('kirars_sidebar_collapsed') === '1';
    } catch {
      return false;
    }
  });

  const toggleSidebar = () => {
    setSidebarCollapsed((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem('kirars_sidebar_collapsed', next ? '1' : '0');
      } catch {
        // ignore storage errors
      }
      return next;
    });
  };

  const handleAllowDeleteChange = useCallback(
    (enabled: boolean) => {
      setAllowDelete(enabled);
      if (session) {
        try {
          window.localStorage.setItem(
            `kirars_allow_delete:${session.dbPath}`,
            enabled ? '1' : '0',
          );
        } catch {
          // ignore storage errors
        }
      }
    },
    [session],
  );

  const loadMasterData = useCallback(async (sessionId: string) => {
    setMasterError(null);
    try {
      const [acctList, partyList] = await Promise.all([
        tauriApi.accountList({ sessionId }),
        tauriApi.partyList({ sessionId }),
      ]);
      setAccounts(acctList);
      setParties(partyList);
    } catch (err) {
      setMasterError(err);
    }
  }, []);

  useEffect(() => {
    if (session) {
      void loadMasterData(session.sessionId);
      try {
        setAllowDelete(
          window.localStorage.getItem(`kirars_allow_delete:${session.dbPath}`) === '1',
        );
      } catch {
        setAllowDelete(false);
      }
    } else {
      setAccounts([]);
      setParties([]);
      setAllowDelete(false);
    }
  }, [session?.sessionId, session?.dbPath, loadMasterData]);

  useEffect(() => {
    let cancelled = false;
    void tauriApi
      .appCheckUpdate({ repo: 'Aetherysoo/KiraRS', token: null })
      .then((res) => {
        if (!cancelled && res.updateAvailable) {
          setAvailableUpdate(res);
        }
      })
      .catch(() => {
        // Silent background check; user can inspect errors manually in Settings
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const handleInstallBannerUpdate = async () => {
    if (!availableUpdate?.assetApiUrl) return;
    setInstallingBannerUpdate(true);
    setMasterError(null);
    try {
      await tauriApi.appInstallUpdate({
        assetApiUrl: availableUpdate.assetApiUrl,
        assetBrowserUrl: availableUpdate.assetBrowserUrl ?? null,
        token: null,
      });
    } catch (err) {
      setMasterError(err);
      setInstallingBannerUpdate(false);
    }
  };

  const updateDetailsModal = (
    <Modal
      open={updateDetailsOpen && !!availableUpdate}
      title={
        availableUpdate
          ? `Update Available: ${availableUpdate.releaseTag}`
          : 'Update Details'
      }
      maxWidthClass="max-w-lg"
      onClose={() => {
        if (!installingBannerUpdate) setUpdateDetailsOpen(false);
      }}
    >
      {availableUpdate && (
        <div className="space-y-4 text-xs text-slate-700">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded border border-blue-200 bg-blue-50 px-3 py-2 text-blue-950">
            <span>
              <strong>Current:</strong> v{availableUpdate.currentVersion} &rarr;{' '}
              <strong>Latest:</strong> {availableUpdate.releaseTag}
            </span>
            {availableUpdate.assetSize && (
              <span className="font-mono text-[11px] text-blue-800">
                {(availableUpdate.assetSize / (1024 * 1024)).toFixed(1)} MB
              </span>
            )}
          </div>

          {availableUpdate.releaseNotes ? (
            <div className="max-h-60 overflow-y-auto rounded border border-slate-200 bg-slate-50 p-3">
              <ReleaseNotesView notes={availableUpdate.releaseNotes} maxLines={6} />
            </div>
          ) : (
            <p className="text-slate-500 italic">No release notes provided.</p>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              disabled={installingBannerUpdate}
              onClick={() => setUpdateDetailsOpen(false)}
              className="rounded border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
            >
              Close
            </button>
            <button
              type="button"
              disabled={installingBannerUpdate || !availableUpdate.assetApiUrl}
              onClick={handleInstallBannerUpdate}
              title={
                !availableUpdate.assetApiUrl
                  ? 'No KiraRS.exe asset attached to this release'
                  : 'Download and install update'
              }
              className="rounded bg-emerald-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
            >
              {installingBannerUpdate ? 'Downloading & Restarting...' : 'Update Now'}
            </button>
          </div>
        </div>
      )}
    </Modal>
  );

  if (!session) {
    return (
      <div className="min-h-screen bg-slate-100 flex flex-col">
        {availableUpdate && !updateBannerDismissed && (
          <div className="no-print mx-auto mt-4 w-full max-w-4xl px-6">
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-blue-300 bg-blue-50 px-4 py-2.5 text-xs text-blue-950 shadow-xs">
              <div>
                <span className="font-bold">
                  New Update Available ({availableUpdate.releaseTag})
                </span>
                <span className="text-blue-800 ml-2">
                  You are running v{availableUpdate.currentVersion}.
                  {availableUpdate.assetSize
                    ? ` Update size: ${(availableUpdate.assetSize / (1024 * 1024)).toFixed(1)} MB.`
                    : ''}
                </span>
              </div>
              <div className="flex items-center gap-2">
                {availableUpdate.assetApiUrl && (
                  <button
                    type="button"
                    disabled={installingBannerUpdate}
                    onClick={handleInstallBannerUpdate}
                    className="rounded bg-blue-600 px-3 py-1 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
                  >
                    {installingBannerUpdate ? 'Updating...' : 'Update Now'}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setUpdateDetailsOpen(true)}
                  className="rounded border border-blue-300 bg-white px-2.5 py-1 text-xs font-medium text-blue-800 hover:bg-blue-100"
                >
                  Details
                </button>
                <button
                  type="button"
                  disabled={installingBannerUpdate}
                  onClick={() => setUpdateBannerDismissed(true)}
                  className="rounded px-2 py-1 text-xs text-blue-700 hover:bg-blue-100 disabled:opacity-50"
                >
                  Later
                </button>
              </div>
            </div>
          </div>
        )}
        <CompanyLauncher
          onOpened={(opened) => {
            setSession(opened);
            setActiveTab('vouchers');
          }}
        />
        {updateDetailsModal}
      </div>
    );
  }

  const handleProfileUpdated = (profile: CompanyProfile) => {
    setSession((prev) => (prev ? { ...prev, profile } : null));
  };

  return (
    <div className="h-screen overflow-hidden flex bg-slate-100 text-slate-900">
      {/* Sidebar */}
      <aside
        className={`no-print h-full shrink-0 bg-slate-900 text-slate-100 flex flex-col overflow-hidden transition-[width] duration-150 ${
          sidebarCollapsed ? 'w-14' : 'w-60'
        }`}
      >
        <div className="h-14 shrink-0 border-b border-slate-800 px-2 flex items-center justify-between">
          <div
            className={`min-w-0 pl-1.5 pr-1 flex items-center gap-2 overflow-hidden transition-opacity duration-150 ${
              sidebarCollapsed ? 'w-0 opacity-0 pointer-events-none' : 'flex-1 opacity-100'
            }`}
          >
            <KiraLogo size={26} />
            <div className="min-w-0">
              <div className="text-sm font-bold tracking-tight text-white truncate whitespace-nowrap">
                KiraRS
              </div>
              <div className="text-[11px] text-slate-400 truncate whitespace-nowrap">
                {session.profile.name}
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={toggleSidebar}
            title={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            aria-label={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            className="mx-auto inline-flex h-7 w-7 shrink-0 items-center justify-center rounded border border-slate-700 bg-slate-800 text-slate-300 hover:bg-slate-700 hover:text-white"
          >
            <svg
              width="14"
              height="14"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              {sidebarCollapsed ? (
                <polyline points="9 18 15 12 9 6" />
              ) : (
                <polyline points="15 18 9 12 15 6" />
              )}
            </svg>
          </button>
        </div>

        <nav className="flex-1 p-2 space-y-1 overflow-y-auto overflow-x-hidden">
          {NAV_ITEMS.map((item, idx) => {
            const active = activeTab === item.key;
            const showGroup = idx === 0 || NAV_ITEMS[idx - 1].group !== item.group;
            return (
              <div key={item.key}>
                {showGroup && (
                  <div className="h-6 px-3 flex items-center">
                    {sidebarCollapsed ? (
                      idx > 0 && <div className="w-full border-t border-slate-800" />
                    ) : (
                      <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-500 whitespace-nowrap">
                        {item.group}
                      </span>
                    )}
                  </div>
                )}
                <button
                  type="button"
                  title={sidebarCollapsed ? `${item.label} — ${item.tip}` : item.tip}
                  onClick={() => setActiveTab(item.key)}
                  className={`w-full rounded px-3 py-2 text-xs font-medium transition-colors flex items-center gap-2.5 overflow-hidden whitespace-nowrap text-left ${
                    active
                      ? 'bg-blue-600 text-white'
                      : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                  }`}
                >
                  <NavIcon tab={item.key} />
                  <span
                    className={`truncate transition-opacity duration-150 ${
                      sidebarCollapsed ? 'opacity-0' : 'opacity-100'
                    }`}
                  >
                    {item.label}
                  </span>
                  {item.key === 'company' && availableUpdate && !sidebarCollapsed && (
                    <span className="ml-auto rounded-full bg-emerald-500 px-1.5 py-0.5 text-[9px] font-bold text-white">
                      NEW
                    </span>
                  )}
                </button>
              </div>
            );
          })}
        </nav>

        <div className="p-2 border-t border-slate-800">
          <button
            type="button"
            title="Switch / Close Company"
            onClick={() => setSession(null)}
            className="w-full rounded border border-slate-700 bg-slate-800 px-3 py-2 text-xs font-medium text-slate-200 hover:bg-slate-700 flex items-center gap-2.5 overflow-hidden whitespace-nowrap"
          >
            <svg
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.9"
              strokeLinecap="round"
              strokeLinejoin="round"
              className="shrink-0"
              aria-hidden="true"
            >
              <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
              <polyline points="16 17 21 12 16 7" />
              <line x1="21" y1="12" x2="9" y2="12" />
            </svg>
            <span
              className={`truncate transition-opacity duration-150 ${
                sidebarCollapsed ? 'opacity-0' : 'opacity-100'
              }`}
            >
              Switch / Close Company
            </span>
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex-1 flex flex-col min-w-0 min-h-0 h-full overflow-hidden">
        {/* Top Bar */}
        <header className="no-print bg-white border-b border-slate-200 px-6 py-2.5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <span className="font-bold text-sm text-slate-900 truncate">
              {session.profile.name}
            </span>
            {session.profile.regNo && (
              <span className="text-xs text-slate-500">({session.profile.regNo})</span>
            )}
            <span className="rounded bg-slate-100 px-2 py-0.5 font-mono text-[11px] text-slate-700">
              {session.profile.baseCurrency}
            </span>
          </div>

          <div className="flex items-center gap-3 text-xs">
            {session.activeFiscalYear ? (
              <div className="rounded border border-blue-200 bg-blue-50 px-2.5 py-1 text-blue-900 font-medium inline-flex items-center">
                FY: {session.activeFiscalYear.label} ({session.activeFiscalYear.startDate}{' '}
                to {session.activeFiscalYear.endDate})
                <InfoTooltip
                  position="bottom"
                  text="Active open financial year. Transactions can only be posted into open fiscal periods; closed years are locked."
                />
              </div>
            ) : (
              <div className="rounded border border-amber-200 bg-amber-50 px-2.5 py-1 text-amber-800">
                No Active Fiscal Year
              </div>
            )}
          </div>
        </header>

        {/* Workspace */}
        <main className="flex-1 p-6 overflow-y-auto">
          {availableUpdate && !updateBannerDismissed && (
            <div className="no-print mb-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-blue-300 bg-blue-50 px-4 py-2.5 text-xs text-blue-950 shadow-xs">
              <div>
                <span className="font-bold">
                  New Update Available ({availableUpdate.releaseTag})
                </span>
                <span className="text-blue-800 ml-2">
                  You are running v{availableUpdate.currentVersion}.
                  {availableUpdate.assetSize
                    ? ` Update size: ${(availableUpdate.assetSize / (1024 * 1024)).toFixed(1)} MB.`
                    : ''}
                </span>
              </div>
              <div className="flex items-center gap-2">
                {availableUpdate.assetApiUrl && (
                  <button
                    type="button"
                    disabled={installingBannerUpdate}
                    onClick={handleInstallBannerUpdate}
                    className="rounded bg-blue-600 px-3 py-1 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
                  >
                    {installingBannerUpdate ? 'Updating...' : 'Update Now'}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setUpdateDetailsOpen(true)}
                  className="rounded border border-blue-300 bg-white px-2.5 py-1 text-xs font-medium text-blue-800 hover:bg-blue-100"
                >
                  Details
                </button>
                <button
                  type="button"
                  disabled={installingBannerUpdate}
                  onClick={() => setUpdateBannerDismissed(true)}
                  className="rounded px-2 py-1 text-xs text-blue-700 hover:bg-blue-100 disabled:opacity-50"
                >
                  Later
                </button>
              </div>
            </div>
          )}

          <div className="no-print mb-3">
            <ErrorBanner error={masterError} onDismiss={() => setMasterError(null)} />
          </div>

          {activeTab === 'vouchers' && (
            <VouchersPage
              session={session}
              accounts={accounts}
              parties={parties}
              allowDelete={allowDelete}
            />
          )}
          {activeTab === 'invoices' && (
            <InvoicesPage
              session={session}
              accounts={accounts}
              parties={parties}
              allowDelete={allowDelete}
            />
          )}
          {activeTab === 'knockoff' && (
            <KnockOffPage session={session} parties={parties} />
          )}
          {activeTab === 'accounts' && (
            <ChartOfAccountsPage
              session={session}
              accounts={accounts}
              allowDelete={allowDelete}
              onRefresh={() => loadMasterData(session.sessionId)}
            />
          )}
          {activeTab === 'parties' && (
            <PartiesPage
              session={session}
              parties={parties}
              accounts={accounts}
              allowDelete={allowDelete}
              onRefresh={() => loadMasterData(session.sessionId)}
            />
          )}
          {activeTab === 'reports' && (
            <ReportsPage
              session={session}
              kind={activeReportKind}
              parties={parties}
              onKindChange={(rk) => setActiveReportKind(rk)}
            />
          )}
          {activeTab === 'year_close' && (
            <YearEndClosePage
              session={session}
              accounts={accounts}
              onYearClosed={(nextFy) => {
                setSession((prev) =>
                  prev ? { ...prev, activeFiscalYear: nextFy } : null,
                );
                void loadMasterData(session.sessionId);
              }}
            />
          )}
          {activeTab === 'company' && (
            <CompanySettingsPage
              session={session}
              allowDelete={allowDelete}
              onAllowDeleteChange={handleAllowDeleteChange}
              onUpdateFound={(res) => {
                setAvailableUpdate(res);
                setUpdateBannerDismissed(false);
                setUpdateDetailsOpen(true);
              }}
              onProfileUpdated={handleProfileUpdated}
              onFiscalYearsChanged={async () => {
                // Re-fetch session info if needed; keep active session intact
              }}
              onCompanyDeleted={() => setSession(null)}
            />
          )}
        </main>
      </div>
      {updateDetailsModal}
    </div>
  );
}
