import React, { useEffect, useState } from 'react';
import { tauriApi } from '../api/tauri';
import { ErrorBanner } from '../components/ErrorBanner';
import { InfoTooltip } from '../components/InfoTooltip';
import { Modal } from '../components/Modal';
import { RowActionMenu, type RowActionMenuItem } from '../components/RowActionMenu';
import { StatusBadge } from '../components/StatusBadge';
import {
  createEmptyLine,
  VoucherEditor,
  type VoucherKind,
} from '../components/VoucherEditor';
import type {
  Account,
  CompanySession,
  DocumentFilter,
  DocumentKind,
  DocumentRecord,
  DocumentStatus,
  DocumentSummary,
  Party,
} from '../types/ipc';
import { formatMoney, todayIsoDate } from '../utils/money';

interface VouchersPageProps {
  session: CompanySession;
  accounts: Account[];
  parties: Party[];
  allowDelete?: boolean;
}

const VOUCHER_KINDS: VoucherKind[] = ['JV', 'PV', 'RV', 'CB'];

const VOUCHER_TIPS: Record<VoucherKind, string> = {
  JV: 'Journal Voucher (JV): General double-entry adjustments, accruals, depreciation, or corrections.',
  PV: 'Payment Voucher (PV): Record outgoing payments to suppliers or expenses (credits Bank/Cash, debits AP/Expense).',
  RV: 'Receiving Voucher (RV): Record incoming receipts from customers or other income (debits Bank/Cash, credits AR/Revenue).',
  CB: 'Cashbook (CB): Direct cash or bank transactions such as bank charges or petty cash entries.',
};

export const VouchersPage: React.FC<VouchersPageProps> = ({
  session,
  accounts,
  parties,
  allowDelete = false,
}) => {
  const [summaries, setSummaries] = useState<DocumentSummary[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<unknown>(null);

  const [kindFilter, setKindFilter] = useState<'ALL' | VoucherKind>('ALL');
  const [statusFilter, setStatusFilter] = useState<'ALL' | DocumentStatus>('ALL');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [search, setSearch] = useState('');

  const [activeDoc, setActiveDoc] = useState<DocumentRecord | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<DocumentSummary | null>(null);
  const [deleting, setDeleting] = useState(false);

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setError(null);
    setDeleting(true);
    try {
      await tauriApi.documentDelete({
        sessionId: session.sessionId,
        id: deleteTarget.id,
      });
      setDeleteTarget(null);
      await loadList();
    } catch (err) {
      setError(err);
      setDeleteTarget(null);
    } finally {
      setDeleting(false);
    }
  };

  const loadList = async () => {
    setError(null);
    setLoading(true);
    try {
      const filter: DocumentFilter = {};
      if (kindFilter !== 'ALL') filter.kind = kindFilter;
      if (statusFilter !== 'ALL') filter.status = statusFilter;
      if (dateFrom) filter.dateFrom = dateFrom;
      if (dateTo) filter.dateTo = dateTo;
      if (search.trim()) filter.search = search.trim();

      const list = await tauriApi.documentList({
        sessionId: session.sessionId,
        filter,
      });
      // Show Phase 1 voucher kinds when ALL is selected, or all returned if backend filters
      setSummaries(
        kindFilter === 'ALL'
          ? list.filter((d) => VOUCHER_KINDS.includes(d.kind as VoucherKind))
          : list,
      );
    } catch (err) {
      setError(err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadList();
    }, search.trim() ? 300 : 0);
    return () => window.clearTimeout(timer);
  }, [session.sessionId, kindFilter, statusFilter, dateFrom, dateTo, search]);

  const handleNewVoucher = (kind: VoucherKind) => {
    setActiveDoc({
      kind,
      refNo: '',
      date: todayIsoDate(),
      payeeOrPayer: '',
      reference: '',
      description: '',
      totalAmount: '0.00',
      status: 'DRAFT',
      lines: [createEmptyLine(1), createEmptyLine(2)],
    });
  };

  const handleOpenDoc = async (id: number) => {
    setError(null);
    try {
      const full = await tauriApi.documentGet({
        sessionId: session.sessionId,
        id,
      });
      setActiveDoc(full);
    } catch (err) {
      setError(err);
    }
  };

  const handleDuplicateDoc = async (id: number) => {
    setError(null);
    try {
      const full = await tauriApi.documentGet({
        sessionId: session.sessionId,
        id,
      });
      setActiveDoc({
        ...full,
        id: undefined,
        refNo: '',
        date: todayIsoDate(),
        status: 'DRAFT',
        reversalOf: null,
        reconstructedHeader: false,
        sourceId: null,
        createdAt: null,
        postedAt: null,
        lines: full.lines.map((l, idx) => ({
          ...l,
          id: undefined,
          lineNo: idx + 1,
          sourceId: null,
        })),
      });
    } catch (err) {
      setError(err);
    }
  };

  if (activeDoc) {
    return (
      <VoucherEditor
        session={session}
        initialDoc={activeDoc}
        accounts={accounts}
        parties={parties}
        onBack={() => {
          setActiveDoc(null);
          void loadList();
        }}
        onChanged={(updated) => {
          setActiveDoc(updated);
        }}
      />
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-slate-900 inline-flex items-center">
            Vouchers &amp; Cashbook
            <InfoTooltip
              position="bottom"
              text="Create draft vouchers, ensure Total Debit equals Total Credit, then Post to lock into the General Ledger. Posted vouchers are immutable and corrected via Reversal."
            />
          </h2>
          <p className="text-xs text-slate-500">
            Journal Voucher (JV), Payment Voucher (PV), Receiving Voucher (RV), Cashbook (CB)
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {VOUCHER_KINDS.map((k) => (
            <button
              key={k}
              type="button"
              title={VOUCHER_TIPS[k]}
              onClick={() => handleNewVoucher(k)}
              className="rounded bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-700"
            >
              + New {k}
            </button>
          ))}
        </div>
      </div>

      <ErrorBanner error={error} onDismiss={() => setError(null)} />

      {/* Filters */}
      <div className="flex flex-wrap items-center gap-3 rounded-lg border border-slate-200 bg-white p-3">
        <div className="flex rounded border border-slate-200 bg-slate-50 p-0.5 text-xs">
          {(['ALL', ...VOUCHER_KINDS] as const).map((k) => (
            <button
              key={k}
              type="button"
              onClick={() => setKindFilter(k as 'ALL' | VoucherKind)}
              className={`rounded px-2.5 py-1 font-medium ${
                kindFilter === k
                  ? 'bg-white text-blue-700 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {k}
            </button>
          ))}
        </div>

        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as 'ALL' | DocumentStatus)}
          className="rounded border border-slate-300 px-2.5 py-1.5 text-xs bg-white"
        >
          <option value="ALL">All Statuses</option>
          <option value="DRAFT">DRAFT</option>
          <option value="POSTED">POSTED</option>
          <option value="VOID">VOID</option>
        </select>

        <input
          type="date"
          value={dateFrom}
          onChange={(e) => setDateFrom(e.target.value)}
          className="rounded border border-slate-300 px-2 py-1.5 text-xs"
          title="Date From"
        />
        <span className="text-xs text-slate-400">to</span>
        <input
          type="date"
          value={dateTo}
          onChange={(e) => setDateTo(e.target.value)}
          className="rounded border border-slate-300 px-2 py-1.5 text-xs"
          title="Date To"
        />

        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search ref, payee, description..."
          className="w-56 rounded border border-slate-300 px-2.5 py-1.5 text-xs"
        />

        {loading && (
          <span className="text-[11px] text-slate-400">Searching...</span>
        )}
      </div>

      {/* Register Table */}
      <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white shadow-xs">
        <table className="w-full text-xs border-collapse">
          <thead>
            <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
              <th className="py-2 px-3 text-left font-semibold">Date</th>
              <th className="py-2 px-3 text-left font-semibold">Kind</th>
              <th className="py-2 px-3 text-left font-semibold">Ref No</th>
              <th className="py-2 px-3 text-left font-semibold">Payee / Payer</th>
              <th className="py-2 px-3 text-left font-semibold">Description</th>
              <th className="py-2 px-3 text-right font-semibold">Amount</th>
              <th className="py-2 px-3 text-center font-semibold">Status</th>
              <th className="py-2 px-3 text-right font-semibold">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {summaries.map((doc) => (
              <tr
                key={doc.id}
                onDoubleClick={() => void handleOpenDoc(doc.id)}
                className="hover:bg-slate-50 cursor-pointer"
              >
                <td className="py-1.5 px-3 tabular-nums">{doc.date}</td>
                <td className="py-1.5 px-3 font-mono font-semibold text-slate-700">
                  {doc.kind as DocumentKind}
                </td>
                <td className="py-1.5 px-3 font-mono font-semibold text-slate-900">
                  {doc.refNo || `#${doc.id}`}
                </td>
                <td className="py-1.5 px-3 text-slate-800">
                  {doc.payeeOrPayer || doc.partyName || '-'}
                </td>
                <td className="py-1.5 px-3 text-slate-600 max-w-xs truncate">
                  {doc.description || '-'}
                </td>
                <td className="py-1.5 px-3 text-right font-mono tabular-nums font-medium">
                  {formatMoney(doc.totalAmount)}
                </td>
                <td className="py-1.5 px-3 text-center">
                  <StatusBadge variant={doc.status} />
                </td>
                <td className="py-1.5 px-3 text-right whitespace-nowrap">
                  <div className="inline-flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => void handleOpenDoc(doc.id)}
                      className="text-blue-600 hover:underline font-medium"
                    >
                      Open
                    </button>
                    <RowActionMenu
                      items={[
                        {
                          label: 'Duplicate',
                          onClick: () => void handleDuplicateDoc(doc.id),
                        },
                        ...(allowDelete
                          ? [
                              {
                                label: 'Delete',
                                tone: 'danger' as const,
                                onClick: () => setDeleteTarget(doc),
                              },
                            ]
                          : ([] as RowActionMenuItem[])),
                      ]}
                    />
                  </div>
                </td>
              </tr>
            ))}
            {summaries.length === 0 && !loading && (
              <tr>
                <td colSpan={8} className="py-8 text-center text-slate-500">
                  No vouchers found. Click &ldquo;+ New JV / PV / RV / CB&rdquo; to create one.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      <Modal
        open={!!deleteTarget}
        title={deleteTarget?.status === 'POSTED' ? 'Delete Posted Voucher' : 'Delete Draft Voucher'}
        onClose={() => !deleting && setDeleteTarget(null)}
      >
        <div className="space-y-4 text-xs text-slate-700">
          {deleteTarget?.status === 'POSTED' && (
            <div className="rounded border border-red-300 bg-red-50 px-3 py-2 text-red-900 font-medium">
              Warning: This voucher is POSTED. Deleting it will permanently remove its General Ledger entries and update your financial reports.
            </div>
          )}
          <p>
            Permanently delete{' '}
            <strong className="font-mono text-slate-900">
              {deleteTarget?.kind} {deleteTarget?.refNo || `#${deleteTarget?.id}`}
            </strong>
            ? This cannot be undone.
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
              {deleting ? 'Deleting...' : 'Delete Permanently'}
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
};
