import React, { useEffect, useState } from 'react';
import { tauriApi } from '../api/tauri';
import { ErrorBanner } from '../components/ErrorBanner';
import { InfoTooltip } from '../components/InfoTooltip';
import { Modal } from '../components/Modal';
import { RowActionMenu, type RowActionMenuItem } from '../components/RowActionMenu';
import {
  createEmptyInvoiceLine,
  InvoiceEditor,
  type InvoiceNoteKind,
} from '../components/InvoiceEditor';
import { StatusBadge } from '../components/StatusBadge';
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
import { addDaysIsoDate, formatMoney, todayIsoDate } from '../utils/money';

interface InvoicesPageProps {
  session: CompanySession;
  accounts: Account[];
  parties: Party[];
  allowDelete?: boolean;
}

const INVOICE_KINDS: InvoiceNoteKind[] = ['SINV', 'SDN', 'SCN', 'PINV', 'PDN', 'PCN'];

const INVOICE_TIPS: Record<InvoiceNoteKind, string> = {
  SINV: 'Sales Invoice (SINV): Bill a customer for goods/services. Posting creates an open AR receivable item.',
  SDN: 'Sales Debit Note (SDN): Increase amount owed by a customer (e.g. additional charges). Creates an open AR item.',
  SCN: 'Sales Credit Note (SCN): Reduce amount owed by a customer (returns/discounts). Can be knocked off against open AR invoices.',
  PINV: 'Purchase Invoice (PINV): Record a supplier bill. Posting creates an open AP payable item.',
  PDN: 'Purchase Debit Note (PDN): Increase amount owed to a supplier. Creates an open AP item.',
  PCN: 'Purchase Credit Note (PCN): Reduce amount owed to a supplier. Can be knocked off against open AP bills.',
};

export const InvoicesPage: React.FC<InvoicesPageProps> = ({
  session,
  accounts,
  parties,
  allowDelete = false,
}) => {
  const [summaries, setSummaries] = useState<DocumentSummary[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<unknown>(null);

  const [kindFilter, setKindFilter] = useState<'ALL' | InvoiceNoteKind>('ALL');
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
      setSummaries(
        kindFilter === 'ALL'
          ? list.filter((d) => INVOICE_KINDS.includes(d.kind as InvoiceNoteKind))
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

  const handleNewInvoice = (kind: InvoiceNoteKind) => {
    const today = todayIsoDate();
    setActiveDoc({
      kind,
      refNo: '',
      date: today,
      dueDate: today,
      payeeOrPayer: '',
      reference: '',
      description: '',
      totalAmount: '0.00',
      status: 'DRAFT',
      lines: [createEmptyInvoiceLine(1), createEmptyInvoiceLine(2)],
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
      const today = todayIsoDate();
      const party = full.partyId ? parties.find((p) => p.id === full.partyId) : undefined;
      const dueDate = party ? addDaysIsoDate(today, party.paymentTermsDays || 0) : today;
      setActiveDoc({
        ...full,
        id: undefined,
        refNo: '',
        date: today,
        dueDate,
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
      <InvoiceEditor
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
            Invoices, Debit Notes &amp; Credit Notes
            <InfoTooltip
              position="bottom"
              text="Hover any button on the right to see what each document code means. Posted Sales/Purchase Invoices automatically appear in AR/AP Knock-Off and Aging reports."
            />
          </h2>
          <p className="text-xs text-slate-500">
            Sales (SINV, SDN, SCN) &amp; Purchase (PINV, PDN, PCN)
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {INVOICE_KINDS.map((k) => (
            <button
              key={k}
              type="button"
              title={INVOICE_TIPS[k]}
              onClick={() => handleNewInvoice(k)}
              className="rounded bg-blue-600 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-blue-700"
            >
              + {k}
            </button>
          ))}
        </div>
      </div>

      <ErrorBanner error={error} onDismiss={() => setError(null)} />

      {/* Filters */}
      <div className="flex flex-wrap items-center gap-3 rounded-lg border border-slate-200 bg-white p-3">
        <div className="flex flex-wrap rounded border border-slate-200 bg-slate-50 p-0.5 text-xs">
          {(['ALL', ...INVOICE_KINDS] as const).map((k) => (
            <button
              key={k}
              type="button"
              onClick={() => setKindFilter(k as 'ALL' | InvoiceNoteKind)}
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
          placeholder="Search ref, party, description..."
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
              <th className="py-2 px-3 text-left font-semibold">Customer / Supplier</th>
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
                  {doc.partyName || doc.payeeOrPayer || '-'}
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
                  No invoices or notes found. Click &ldquo;+ SINV / PINV / SDN / SCN / PDN / PCN&rdquo; to create one.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      <Modal
        open={!!deleteTarget}
        title={deleteTarget?.status === 'POSTED' ? 'Delete Posted Invoice / Note' : 'Delete Draft Invoice / Note'}
        onClose={() => !deleting && setDeleteTarget(null)}
      >
        <div className="space-y-4 text-xs text-slate-700">
          {deleteTarget?.status === 'POSTED' && (
            <div className="rounded border border-red-300 bg-red-50 px-3 py-2 text-red-900 font-medium">
              Warning: This document is POSTED. Deleting it will permanently remove its General Ledger and AR/AP open-item entries.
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
