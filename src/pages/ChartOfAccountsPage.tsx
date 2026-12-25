import React, { useMemo, useState } from 'react';
import { pickCsvSavePath, tauriApi } from '../api/tauri';
import { ErrorBanner } from '../components/ErrorBanner';
import { InfoTooltip } from '../components/InfoTooltip';
import { Modal } from '../components/Modal';
import { StatusBadge } from '../components/StatusBadge';
import type {
  Account,
  AccountClass,
  AccountInput,
  CompanySession,
  NormalBalance,
  StatementType,
} from '../types/ipc';
import { centsToDecimal, decimalToCents, formatMoney, normalizeDecimalInput } from '../utils/money';
import {
  CLASS_META,
  CLASS_ORDER,
  getMissingBasicCoaTemplates,
  seedBasicChartOfAccounts,
} from '../utils/basicCoa';

interface ChartOfAccountsPageProps {
  session: CompanySession;
  accounts: Account[];
  allowDelete?: boolean;
  onRefresh: () => Promise<void>;
}

const DEFAULT_NORMAL_BALANCE: Record<AccountClass, NormalBalance> = {
  ASSET: 'DR',
  EXPENSE: 'DR',
  LIABILITY: 'CR',
  EQUITY: 'CR',
  REVENUE: 'CR',
};

const DEFAULT_STATEMENT_TYPE: Record<AccountClass, StatementType> = {
  ASSET: 'BS',
  LIABILITY: 'BS',
  EQUITY: 'BS',
  REVENUE: 'PL',
  EXPENSE: 'PL',
};

export const ChartOfAccountsPage: React.FC<ChartOfAccountsPageProps> = ({
  session,
  accounts,
  allowDelete = false,
  onRefresh,
}) => {
  const [search, setSearch] = useState('');
  const [classFilter, setClassFilter] = useState<string>('ALL');
  const [modalOpen, setModalOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<Account | null>(null);
  const [deleting, setDeleting] = useState(false);

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setError(null);
    setDeleting(true);
    try {
      await tauriApi.accountDelete({
        sessionId: session.sessionId,
        id: deleteTarget.id,
      });
      setDeleteTarget(null);
      await onRefresh();
    } catch (err) {
      setError(err);
      setDeleteTarget(null);
    } finally {
      setDeleting(false);
    }
  };
  const [exportMsg, setExportMsg] = useState<string | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [seedingControl, setSeedingControl] = useState(false);
  const [seedingBasic, setSeedingBasic] = useState(false);
  const [viewMode, setViewMode] = useState<'TREE' | 'FLAT'>('TREE');
  const [collapsedClasses, setCollapsedClasses] = useState<Record<string, boolean>>({});
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>({});

  const missingBasicCount = useMemo(
    () => getMissingBasicCoaTemplates(accounts).length,
    [accounts],
  );

  const handleLoadBasicCoa = async () => {
    setError(null);
    setExportMsg(null);
    setSeedingBasic(true);
    try {
      const added = await seedBasicChartOfAccounts(session.sessionId, accounts);
      await onRefresh();
      setExportMsg(
        added > 0
          ? `Added ${added} basic Chart of Accounts entries (including Trade Debtors, Trade Payables, Bank, Cash, Equity, Revenue, and Expenses).`
          : 'All basic Chart of Accounts entries are already present.',
      );
    } catch (err) {
      setError(err);
    } finally {
      setSeedingBasic(false);
    }
  };

  const hasValidAr = useMemo(
    () => accounts.some((a) => !a.isCashBank && a.isControlAr && a.active),
    [accounts],
  );
  const hasValidAp = useMemo(
    () => accounts.some((a) => !a.isCashBank && a.isControlAp && a.active),
    [accounts],
  );
  const bankMarkedControl = useMemo(
    () => accounts.filter((a) => a.isCashBank && (a.isControlAr || a.isControlAp)),
    [accounts],
  );

  const handleSetupDefaultArAp = async () => {
    setError(null);
    setExportMsg(null);
    setSeedingControl(true);
    try {
      const existingCodes = new Set(accounts.map((a) => a.code.trim().toUpperCase()));
      const pickCode = (preferred: string, fallbackPrefix: string) => {
        if (!existingCodes.has(preferred)) return preferred;
        for (let i = 1; i <= 99; i++) {
          const candidate = `${fallbackPrefix}-${String(i).padStart(2, '0')}`;
          if (!existingCodes.has(candidate)) return candidate;
        }
        return `${fallbackPrefix}-${Date.now().toString().slice(-4)}`;
      };

      // Clean AR/AP flags from Cash/Bank accounts so bank stays separate from Debtors/Payables
      for (const bankAcct of bankMarkedControl) {
        await tauriApi.accountSave({
          sessionId: session.sessionId,
          input: {
            id: bankAcct.id,
            code: bankAcct.code,
            name: bankAcct.name,
            statementType: bankAcct.statementType,
            accountClass: bankAcct.accountClass,
            normalBalance: bankAcct.normalBalance,
            groupName: bankAcct.groupName,
            isControlAr: false,
            isControlAp: false,
            isCashBank: true,
            openingBalance: bankAcct.openingBalance,
            active: bankAcct.active,
            sortOrder: bankAcct.sortOrder,
          },
        });
      }

      if (!hasValidAr) {
        const arCode = pickCode('7100-00', '7100');
        existingCodes.add(arCode);
        await tauriApi.accountSave({
          sessionId: session.sessionId,
          input: {
            code: arCode,
            name: 'TRADE DEBTORS (AR)',
            statementType: 'BS',
            accountClass: 'ASSET',
            normalBalance: 'DR',
            groupName: 'Current Assets',
            isControlAr: true,
            isControlAp: false,
            isCashBank: false,
            openingBalance: '0.00',
            active: true,
            sortOrder: accounts.length * 10 + 10,
          },
        });
      }

      if (!hasValidAp) {
        const apCode = pickCode('8100-00', '8100');
        existingCodes.add(apCode);
        await tauriApi.accountSave({
          sessionId: session.sessionId,
          input: {
            code: apCode,
            name: 'TRADE PAYABLES (AP)',
            statementType: 'BS',
            accountClass: 'LIABILITY',
            normalBalance: 'CR',
            groupName: 'Current Liabilities',
            isControlAr: false,
            isControlAp: true,
            isCashBank: false,
            openingBalance: '0.00',
            active: true,
            sortOrder: accounts.length * 10 + 20,
          },
        });
      }

      await onRefresh();
      setExportMsg(
        'AR (Trade Debtors) & AP (Trade Payables) Control Accounts are now configured separately from Cash/Bank.',
      );
    } catch (err) {
      setError(err);
    } finally {
      setSeedingControl(false);
    }
  };

  const [form, setForm] = useState<AccountInput>({
    code: '',
    name: '',
    statementType: 'BS',
    accountClass: 'ASSET',
    normalBalance: 'DR',
    groupName: '',
    isControlAr: false,
    isControlAp: false,
    isCashBank: false,
    openingBalance: '0.00',
    active: true,
    sortOrder: 0,
  });

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return accounts.filter((a) => {
      if (classFilter !== 'ALL' && a.accountClass !== classFilter) return false;
      if (!q) return true;
      return (
        a.code.toLowerCase().includes(q) ||
        a.name.toLowerCase().includes(q) ||
        a.groupName.toLowerCase().includes(q)
      );
    });
  }, [accounts, search, classFilter]);

  // 3-Layer Tree: Layer 1 (Account Class) -> Layer 2 (Group) -> Layer 3 (Accounts)
  const treeLayers = useMemo(() => {
    const byClass = new Map<AccountClass, Map<string, Account[]>>();
    for (const cls of CLASS_ORDER) {
      if (classFilter !== 'ALL' && cls !== classFilter) continue;
      byClass.set(cls, new Map());
    }
    for (const acct of filtered) {
      let groupMap = byClass.get(acct.accountClass);
      if (!groupMap) {
        groupMap = new Map();
        byClass.set(acct.accountClass, groupMap);
      }
      const groupKey = (acct.groupName || 'UNGROUPED').trim().toUpperCase();
      const list = groupMap.get(groupKey) ?? [];
      list.push(acct);
      groupMap.set(groupKey, list);
    }

    return CLASS_ORDER.filter((cls) => byClass.has(cls))
      .map((cls) => {
        const groupMap = byClass.get(cls)!;
        const groups = Array.from(groupMap.entries())
          .map(([groupName, accts]) => {
            const sorted = [...accts].sort((a, b) => a.code.localeCompare(b.code));
            const subtotalCents = sorted.reduce(
              (sum, a) => sum + decimalToCents(a.openingBalance),
              0,
            );
            return {
              key: `${cls}::${groupName}`,
              groupName,
              accounts: sorted,
              subtotal: centsToDecimal(subtotalCents),
            };
          })
          .sort((a, b) => a.groupName.localeCompare(b.groupName));

        const totalCount = groups.reduce((s, g) => s + g.accounts.length, 0);
        const classCents = groups.reduce(
          (s, g) => s + decimalToCents(g.subtotal),
          0,
        );
        return {
          accountClass: cls,
          meta: CLASS_META[cls],
          groups,
          totalCount,
          subtotal: centsToDecimal(classCents),
        };
      })
      .filter((layer) => layer.totalCount > 0 || (search.trim() === '' && accounts.length === 0));
  }, [filtered, classFilter, search, accounts.length]);

  const toggleClass = (cls: string) => {
    setCollapsedClasses((prev) => ({ ...prev, [cls]: !prev[cls] }));
  };

  const toggleGroup = (key: string) => {
    setCollapsedGroups((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const expandAll = () => {
    setCollapsedClasses({});
    setCollapsedGroups({});
  };

  const collapseAll = () => {
    const nextClasses: Record<string, boolean> = {};
    const nextGroups: Record<string, boolean> = {};
    for (const l of treeLayers) {
      nextClasses[l.accountClass] = true;
      for (const g of l.groups) {
        nextGroups[g.key] = true;
      }
    }
    setCollapsedClasses(nextClasses);
    setCollapsedGroups(nextGroups);
  };

  const openAddInGroup = (cls: AccountClass, groupName: string) => {
    setError(null);
    setForm({
      code: '',
      name: '',
      statementType: DEFAULT_STATEMENT_TYPE[cls],
      accountClass: cls,
      normalBalance: DEFAULT_NORMAL_BALANCE[cls],
      groupName: groupName === 'UNGROUPED' ? '' : groupName,
      isControlAr: false,
      isControlAp: false,
      isCashBank: false,
      openingBalance: '0.00',
      active: true,
      sortOrder: accounts.length * 10 + 10,
    });
    setModalOpen(true);
  };

  const openAdd = () => {
    setError(null);
    setForm({
      code: '',
      name: '',
      statementType: 'BS',
      accountClass: 'ASSET',
      normalBalance: 'DR',
      groupName: '',
      isControlAr: false,
      isControlAp: false,
      isCashBank: false,
      openingBalance: '0.00',
      active: true,
      sortOrder: accounts.length * 10 + 10,
    });
    setModalOpen(true);
  };

  const openEdit = (acct: Account) => {
    setError(null);
    setForm({
      id: acct.id,
      code: acct.code,
      name: acct.name,
      statementType: acct.statementType,
      accountClass: acct.accountClass,
      normalBalance: acct.normalBalance,
      groupName: acct.groupName,
      isControlAr: acct.isControlAr,
      isControlAp: acct.isControlAp,
      isCashBank: acct.isCashBank,
      openingBalance: acct.openingBalance,
      active: acct.active,
      sortOrder: acct.sortOrder,
    });
    setModalOpen(true);
  };

  const handleClassChange = (cls: AccountClass) => {
    setForm((prev) => ({
      ...prev,
      accountClass: cls,
      statementType: DEFAULT_STATEMENT_TYPE[cls],
      normalBalance: DEFAULT_NORMAL_BALANCE[cls],
      ...(cls === 'REVENUE' || cls === 'EXPENSE' || cls === 'EQUITY'
        ? { isCashBank: false, isControlAr: false, isControlAp: false }
        : {}),
    }));
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSaving(true);
    try {
      await tauriApi.accountSave({
        sessionId: session.sessionId,
        input: {
          ...form,
          openingBalance: normalizeDecimalInput(form.openingBalance ?? '0.00'),
        },
      });
      setModalOpen(false);
      await onRefresh();
    } catch (err) {
      setError(err);
    } finally {
      setSaving(false);
    }
  };

  const handleExportCsv = async () => {
    setError(null);
    setExportMsg(null);
    try {
      const filePath = await pickCsvSavePath('chart_of_accounts.csv');
      if (!filePath) return;
      const res = await tauriApi.csvExport({
        filePath,
        headers: [
          'Code',
          'Name',
          'Statement',
          'Class',
          'Normal Balance',
          'Group',
          'AR Control',
          'AP Control',
          'Cash/Bank',
          'Opening Balance',
          'Active',
        ],
        rows: filtered.map((a) => [
          a.code,
          a.name,
          a.statementType,
          a.accountClass,
          a.normalBalance,
          a.groupName,
          a.isControlAr ? 'YES' : 'NO',
          a.isControlAp ? 'YES' : 'NO',
          a.isCashBank ? 'YES' : 'NO',
          a.openingBalance,
          a.active ? 'ACTIVE' : 'INACTIVE',
        ]),
      });
      setExportMsg(`Exported ${res.rowsWritten} accounts to ${res.filePath}`);
    } catch (err) {
      setError(err);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-slate-900 inline-flex items-center">
            Chart of Accounts
            <InfoTooltip
              position="bottom"
              text="BS = Balance Sheet (Assets, Liabilities, Equity); PL = Profit & Loss (Revenue, Expenses). Mark Trade Debtors as Control AR, Trade Payables as Control AP, and bank/cash accounts as Cash/Bank."
            />
          </h2>
          <p className="text-xs text-slate-500">
            {accounts.length} total accounts ({filtered.length} shown)
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {missingBasicCount > 0 && (
            <button
              type="button"
              disabled={seedingBasic}
              onClick={handleLoadBasicCoa}
              title={`Auto-add ${missingBasicCount} missing basic account(s) (Trade Debtors, Trade Payables, Bank, Cash, Fixed Assets, Share Capital, Retained Earnings, Sales, Purchases, Expenses).`}
              className="rounded border border-emerald-600 bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
            >
              {seedingBasic ? 'Loading...' : `+ Load Basic COA (${missingBasicCount})`}
            </button>
          )}
          <button
            type="button"
            onClick={handleExportCsv}
            className="rounded border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            Export CSV
          </button>
          <button
            type="button"
            onClick={openAdd}
            className="rounded bg-blue-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-blue-700"
          >
            + Add Account
          </button>
        </div>
      </div>

      <ErrorBanner error={error} onDismiss={() => setError(null)} />
      {exportMsg && (
        <div className="rounded border border-emerald-300 bg-emerald-50 px-3 py-2 text-xs text-emerald-800">
          {exportMsg}
        </div>
      )}
      {(!hasValidAr || !hasValidAp || bankMarkedControl.length > 0) && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-300 bg-amber-50 px-4 py-2.5 text-xs text-amber-900">
          <div>
            <span className="font-semibold">AR / AP Control Setup:</span>{' '}
            {bankMarkedControl.length > 0
              ? `${bankMarkedControl.map((a) => `${a.code} ${a.name}`).join(', ')} is marked as both Cash/Bank and AR/AP Control. `
              : ''}
            {!hasValidAr || !hasValidAp
              ? `Missing dedicated ${!hasValidAr && !hasValidAp ? 'Trade Debtors (AR) and Trade Payables (AP)' : !hasValidAr ? 'Trade Debtors (AR)' : 'Trade Payables (AP)'} control account so Customer/Supplier entries post to AR/AP instead of Bank.`
              : 'Keep Cash/Bank separate from AR/AP Control so Customer/Supplier entries post to AR/AP instead of Bank.'}
          </div>
          <button
            type="button"
            disabled={seedingControl}
            onClick={handleSetupDefaultArAp}
            className="shrink-0 rounded bg-amber-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-amber-700 disabled:opacity-50"
          >
            {seedingControl ? 'Fixing...' : 'Fix & Create AR/AP Control Accounts'}
          </button>
        </div>
      )}

      {/* Filter bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 bg-white p-3">
        <div className="flex flex-wrap items-center gap-3">
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search code, name, or group..."
            className="w-64 rounded border border-slate-300 px-3 py-1.5 text-xs focus:border-blue-500 focus:outline-none"
          />
          <select
            value={classFilter}
            onChange={(e) => setClassFilter(e.target.value)}
            className="rounded border border-slate-300 px-2.5 py-1.5 text-xs bg-white focus:border-blue-500 focus:outline-none"
          >
            <option value="ALL">All Classes</option>
            <option value="ASSET">ASSET</option>
            <option value="LIABILITY">LIABILITY</option>
            <option value="EQUITY">EQUITY</option>
            <option value="REVENUE">REVENUE</option>
            <option value="EXPENSE">EXPENSE</option>
          </select>
        </div>

        <div className="flex items-center gap-2">
          {viewMode === 'TREE' && (
            <>
              <button
                type="button"
                onClick={expandAll}
                className="rounded border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-medium text-slate-600 hover:bg-slate-100"
              >
                Expand All
              </button>
              <button
                type="button"
                onClick={collapseAll}
                className="rounded border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-medium text-slate-600 hover:bg-slate-100"
              >
                Collapse All
              </button>
            </>
          )}
          <div className="inline-flex rounded border border-slate-200 bg-slate-50 p-0.5 text-[11px]">
            <button
              type="button"
              onClick={() => setViewMode('TREE')}
              className={`rounded px-2.5 py-1 font-medium ${
                viewMode === 'TREE'
                  ? 'bg-white text-blue-700 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              3-Layer View
            </button>
            <button
              type="button"
              onClick={() => setViewMode('FLAT')}
              className={`rounded px-2.5 py-1 font-medium ${
                viewMode === 'FLAT'
                  ? 'bg-white text-blue-700 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Flat List
            </button>
          </div>
        </div>
      </div>

      {/* Table */}
      <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white shadow-xs">
        {viewMode === 'TREE' ? (
          <table className="w-full text-xs border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                <th className="py-2 px-3 text-left font-semibold">Layer / Account</th>
                <th className="py-2 px-3 text-center font-semibold w-16">Stmt</th>
                <th className="py-2 px-3 text-center font-semibold w-16">Normal</th>
                <th className="py-2 px-3 text-left font-semibold w-36">Flags</th>
                <th className="py-2 px-3 text-right font-semibold w-32">Opening Bal</th>
                <th className="py-2 px-3 text-center font-semibold w-24">Status</th>
                <th className="py-2 px-3 text-right font-semibold w-32">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {treeLayers.map((layer) => {
                const isClassCollapsed = !!collapsedClasses[layer.accountClass];
                return (
                  <React.Fragment key={layer.accountClass}>
                    {/* LAYER 1: Account Class */}
                    <tr
                      onClick={() => toggleClass(layer.accountClass)}
                      className="bg-slate-100 hover:bg-slate-200/70 cursor-pointer select-none border-t border-slate-200"
                    >
                      <td className="py-2 px-3 font-bold text-slate-900">
                        <span className="inline-block w-4 text-slate-500">
                          {isClassCollapsed ? '▸' : '▾'}
                        </span>
                        <span className="font-mono text-blue-800 mr-1.5">
                          {layer.meta.number}.
                        </span>
                        {layer.meta.label}
                        <span className="ml-2 rounded-full bg-white px-2 py-0.5 text-[10px] font-semibold text-slate-600 border border-slate-200">
                          {layer.totalCount}
                        </span>
                      </td>
                      <td className="py-2 px-3 text-center font-mono font-semibold text-slate-600">
                        {layer.meta.statementType}
                      </td>
                      <td className="py-2 px-3 text-center font-mono text-slate-500">
                        {DEFAULT_NORMAL_BALANCE[layer.accountClass]}
                      </td>
                      <td className="py-2 px-3 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                        Layer 1 · Class
                      </td>
                      <td className="py-2 px-3 text-right font-mono tabular-nums font-bold text-slate-800">
                        {formatMoney(layer.subtotal)}
                      </td>
                      <td className="py-2 px-3"></td>
                      <td className="py-2 px-3 text-right">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            openAddInGroup(layer.accountClass, '');
                          }}
                          className="text-[11px] font-medium text-blue-700 hover:underline"
                        >
                          + Add
                        </button>
                      </td>
                    </tr>

                    {/* LAYER 2: Account Groups */}
                    {!isClassCollapsed &&
                      layer.groups.map((grp) => {
                        const isGroupCollapsed = !!collapsedGroups[grp.key];
                        return (
                          <React.Fragment key={grp.key}>
                            <tr
                              onClick={() => toggleGroup(grp.key)}
                              className="bg-slate-50/90 hover:bg-slate-100/80 cursor-pointer select-none"
                            >
                              <td className="py-1.5 pl-8 pr-3 font-semibold text-slate-800">
                                <span className="inline-block w-4 text-slate-400">
                                  {isGroupCollapsed ? '▸' : '▾'}
                                </span>
                                {grp.groupName}
                                <span className="ml-2 text-[10px] font-normal text-slate-500">
                                  ({grp.accounts.length})
                                </span>
                              </td>
                              <td className="py-1.5 px-3"></td>
                              <td className="py-1.5 px-3"></td>
                              <td className="py-1.5 px-3 text-[10px] uppercase tracking-wider text-slate-400">
                                Layer 2 · Group
                              </td>
                              <td className="py-1.5 px-3 text-right font-mono tabular-nums font-semibold text-slate-700">
                                {formatMoney(grp.subtotal)}
                              </td>
                              <td className="py-1.5 px-3"></td>
                              <td className="py-1.5 px-3 text-right">
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    openAddInGroup(layer.accountClass, grp.groupName);
                                  }}
                                  className="text-[11px] font-medium text-blue-600 hover:underline"
                                >
                                  + Add Here
                                </button>
                              </td>
                            </tr>

                            {/* LAYER 3: Individual Accounts */}
                            {!isGroupCollapsed &&
                              grp.accounts.map((acct, idx) => (
                                <tr key={acct.id} className="hover:bg-blue-50/40">
                                  <td className="py-1.5 pl-14 pr-3">
                                    <span className="font-mono text-slate-300 mr-2">
                                      {idx === grp.accounts.length - 1 ? '└─' : '├─'}
                                    </span>
                                    <span className="font-mono font-semibold text-slate-900 mr-2.5">
                                      {acct.code}
                                    </span>
                                    <span className="text-slate-800">{acct.name}</span>
                                  </td>
                                  <td className="py-1.5 px-3 text-center font-mono text-slate-600">
                                    {acct.statementType}
                                  </td>
                                  <td className="py-1.5 px-3 text-center font-mono text-slate-600">
                                    {acct.normalBalance}
                                  </td>
                                  <td className="py-1.5 px-3 space-x-1">
                                    {acct.isCashBank && (
                                      <span className="rounded bg-blue-100 px-1.5 py-0.5 text-[10px] font-semibold text-blue-800">
                                        CASH/BANK
                                      </span>
                                    )}
                                    {acct.isControlAr && (
                                      <span className="rounded bg-purple-100 px-1.5 py-0.5 text-[10px] font-semibold text-purple-800">
                                        AR CTRL
                                      </span>
                                    )}
                                    {acct.isControlAp && (
                                      <span className="rounded bg-orange-100 px-1.5 py-0.5 text-[10px] font-semibold text-orange-800">
                                        AP CTRL
                                      </span>
                                    )}
                                  </td>
                                  <td className="py-1.5 px-3 text-right tabular-nums font-mono">
                                    {formatMoney(acct.openingBalance)}
                                  </td>
                                  <td className="py-1.5 px-3 text-center">
                                    <StatusBadge
                                      variant={acct.active ? 'ACTIVE' : 'INACTIVE'}
                                    />
                                  </td>
                                  <td className="py-1.5 px-3 text-right space-x-3">
                                    <button
                                      type="button"
                                      onClick={() => openEdit(acct)}
                                      className="text-blue-600 hover:underline font-medium"
                                    >
                                      Edit
                                    </button>
                                    {allowDelete && (
                                      <button
                                        type="button"
                                        onClick={() => setDeleteTarget(acct)}
                                        className="text-red-600 hover:underline font-medium"
                                      >
                                        Delete
                                      </button>
                                    )}
                                  </td>
                                </tr>
                              ))}
                          </React.Fragment>
                        );
                      })}
                  </React.Fragment>
                );
              })}
              {filtered.length === 0 && (
                <tr>
                  <td colSpan={7} className="py-10 text-center text-slate-500 space-y-2">
                    <div>
                      {accounts.length === 0
                        ? 'No accounts yet. Click "+ Load Basic COA" to auto-add a standard 3-layer Chart of Accounts.'
                        : 'No accounts match your filter.'}
                    </div>
                    {accounts.length === 0 && (
                      <button
                        type="button"
                        disabled={seedingBasic}
                        onClick={handleLoadBasicCoa}
                        className="rounded bg-emerald-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                      >
                        {seedingBasic ? 'Loading...' : '+ Load Basic COA Now'}
                      </button>
                    )}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        ) : (
          <table className="w-full text-xs border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                <th className="py-2 px-3 text-left font-semibold">Code</th>
                <th className="py-2 px-3 text-left font-semibold">Account Name</th>
                <th className="py-2 px-3 text-left font-semibold">Class</th>
                <th className="py-2 px-3 text-center font-semibold">Stmt</th>
                <th className="py-2 px-3 text-center font-semibold">Normal</th>
                <th className="py-2 px-3 text-left font-semibold">Group</th>
                <th className="py-2 px-3 text-left font-semibold">Flags</th>
                <th className="py-2 px-3 text-right font-semibold">Opening Bal</th>
                <th className="py-2 px-3 text-center font-semibold">Status</th>
                <th className="py-2 px-3 text-right font-semibold">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filtered.map((acct) => (
                <tr key={acct.id} className="hover:bg-slate-50">
                  <td className="py-1.5 px-3 font-mono font-semibold text-slate-900">
                    {acct.code}
                  </td>
                  <td className="py-1.5 px-3 text-slate-900">{acct.name}</td>
                  <td className="py-1.5 px-3 text-slate-600">{acct.accountClass}</td>
                  <td className="py-1.5 px-3 text-center font-mono">{acct.statementType}</td>
                  <td className="py-1.5 px-3 text-center font-mono">{acct.normalBalance}</td>
                  <td className="py-1.5 px-3 text-slate-600">{acct.groupName || '-'}</td>
                  <td className="py-1.5 px-3 space-x-1">
                    {acct.isCashBank && (
                      <span className="rounded bg-blue-100 px-1.5 py-0.5 text-[10px] font-semibold text-blue-800">
                        CASH/BANK
                      </span>
                    )}
                    {acct.isControlAr && (
                      <span className="rounded bg-purple-100 px-1.5 py-0.5 text-[10px] font-semibold text-purple-800">
                        AR CTRL
                      </span>
                    )}
                    {acct.isControlAp && (
                      <span className="rounded bg-orange-100 px-1.5 py-0.5 text-[10px] font-semibold text-orange-800">
                        AP CTRL
                      </span>
                    )}
                  </td>
                  <td className="py-1.5 px-3 text-right tabular-nums font-mono">
                    {formatMoney(acct.openingBalance)}
                  </td>
                  <td className="py-1.5 px-3 text-center">
                    <StatusBadge variant={acct.active ? 'ACTIVE' : 'INACTIVE'} />
                  </td>
                  <td className="py-1.5 px-3 text-right space-x-3">
                    <button
                      type="button"
                      onClick={() => openEdit(acct)}
                      className="text-blue-600 hover:underline font-medium"
                    >
                      Edit
                    </button>
                    {allowDelete && (
                      <button
                        type="button"
                        onClick={() => setDeleteTarget(acct)}
                        className="text-red-600 hover:underline font-medium"
                      >
                        Delete
                      </button>
                    )}
                  </td>
                </tr>
              ))}
              {filtered.length === 0 && (
                <tr>
                  <td colSpan={10} className="py-8 text-center text-slate-500">
                    No accounts match your filter.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        )}
      </div>

      <Modal
        open={!!deleteTarget}
        title="Delete Account"
        onClose={() => !deleting && setDeleteTarget(null)}
      >
        <div className="space-y-4 text-xs text-slate-700">
          <p>
            Permanently delete account{' '}
            <strong className="font-mono text-slate-900">
              {deleteTarget?.code} — {deleteTarget?.name}
            </strong>
            ? Accounts with existing transactions cannot be deleted and should be marked Inactive instead.
          </p>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              disabled={deleting}
              onClick={() => setDeleteTarget(null)}
              className="rounded border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={deleting}
              onClick={() => void handleConfirmDelete()}
              className="rounded bg-red-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-50"
            >
              {deleting ? 'Deleting...' : 'Delete Account'}
            </button>
          </div>
        </div>
      </Modal>

      <Modal
        open={modalOpen}
        title={form.id ? `Edit Account (${form.code})` : 'New Account'}
        onClose={() => setModalOpen(false)}
      >
        <form onSubmit={handleSave} className="space-y-4">
          <ErrorBanner error={error} onDismiss={() => setError(null)} />
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Account Code *
              </label>
              <input
                type="text"
                required
                value={form.code}
                onChange={(e) => setForm({ ...form, code: e.target.value })}
                placeholder="e.g. 3100-00"
                className="w-full rounded border border-slate-300 px-3 py-1.5 text-xs font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Account Class *
              </label>
              <select
                value={form.accountClass}
                onChange={(e) => handleClassChange(e.target.value as AccountClass)}
                className="w-full rounded border border-slate-300 px-3 py-1.5 text-xs bg-white"
              >
                <option value="ASSET">ASSET</option>
                <option value="LIABILITY">LIABILITY</option>
                <option value="EQUITY">EQUITY</option>
                <option value="REVENUE">REVENUE</option>
                <option value="EXPENSE">EXPENSE</option>
              </select>
            </div>
            <div className="col-span-2">
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Account Name *
              </label>
              <input
                type="text"
                required
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                className="w-full rounded border border-slate-300 px-3 py-1.5 text-xs"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Statement Type
              </label>
              <select
                value={form.statementType}
                onChange={(e) =>
                  setForm({ ...form, statementType: e.target.value as StatementType })
                }
                className="w-full rounded border border-slate-300 px-3 py-1.5 text-xs bg-white"
              >
                <option value="BS">Balance Sheet (BS)</option>
                <option value="PL">Profit &amp; Loss (PL)</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Normal Balance
              </label>
              <select
                value={form.normalBalance}
                onChange={(e) =>
                  setForm({ ...form, normalBalance: e.target.value as NormalBalance })
                }
                className="w-full rounded border border-slate-300 px-3 py-1.5 text-xs bg-white"
              >
                <option value="DR">Debit (DR)</option>
                <option value="CR">Credit (CR)</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Group Name
              </label>
              <input
                type="text"
                value={form.groupName}
                onChange={(e) => setForm({ ...form, groupName: e.target.value })}
                placeholder="e.g. Current Assets"
                className="w-full rounded border border-slate-300 px-3 py-1.5 text-xs"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Opening Balance (+DR / -CR)
              </label>
              <input
                type="text"
                value={form.openingBalance ?? '0.00'}
                onChange={(e) => setForm({ ...form, openingBalance: e.target.value })}
                className="w-full rounded border border-slate-300 px-3 py-1.5 text-xs font-mono text-right"
              />
            </div>
          </div>

          <div className="flex flex-wrap gap-4 pt-1 text-xs">
            <label className="inline-flex items-center gap-1.5">
              <input
                type="checkbox"
                checked={!!form.isCashBank}
                onChange={(e) =>
                  setForm({
                    ...form,
                    isCashBank: e.target.checked,
                    ...(e.target.checked ? { isControlAr: false, isControlAp: false } : {}),
                  })
                }
              />
              Cash / Bank Account
            </label>
            <label className="inline-flex items-center gap-1.5">
              <input
                type="checkbox"
                checked={!!form.isControlAr}
                onChange={(e) =>
                  setForm({
                    ...form,
                    isControlAr: e.target.checked,
                    ...(e.target.checked ? { isCashBank: false } : {}),
                  })
                }
              />
              AR Control
            </label>
            <label className="inline-flex items-center gap-1.5">
              <input
                type="checkbox"
                checked={!!form.isControlAp}
                onChange={(e) =>
                  setForm({
                    ...form,
                    isControlAp: e.target.checked,
                    ...(e.target.checked ? { isCashBank: false } : {}),
                  })
                }
              />
              AP Control
            </label>
            <label className="inline-flex items-center gap-1.5">
              <input
                type="checkbox"
                checked={form.active ?? true}
                onChange={(e) => setForm({ ...form, active: e.target.checked })}
              />
              Active
            </label>
          </div>
          <p className="text-[11px] text-slate-500">
            Cash/Bank accounts can be used on any Payment or Receiving Voucher without ticking AR/AP Control. Tick AR Control only on Trade Debtors, and AP Control only on Trade Payables.
          </p>

          <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="rounded border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="rounded bg-blue-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
            >
              {saving ? 'Saving...' : 'Save Account'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
