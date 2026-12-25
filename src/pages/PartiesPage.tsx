import React, { useMemo, useState } from 'react';
import { pickCsvSavePath, tauriApi } from '../api/tauri';
import { ErrorBanner } from '../components/ErrorBanner';
import { InfoTooltip } from '../components/InfoTooltip';
import { Modal } from '../components/Modal';
import { StatusBadge } from '../components/StatusBadge';
import type {
  Account,
  CompanySession,
  Party,
  PartyInput,
  PartyKind,
} from '../types/ipc';
import { formatMoney, normalizeDecimalInput } from '../utils/money';

interface PartiesPageProps {
  session: CompanySession;
  parties: Party[];
  accounts: Account[];
  allowDelete?: boolean;
  onRefresh: () => Promise<void>;
}

export const PartiesPage: React.FC<PartiesPageProps> = ({
  session,
  parties,
  accounts,
  allowDelete = false,
  onRefresh,
}) => {
  const [search, setSearch] = useState('');
  const [kindFilter, setKindFilter] = useState<'ALL' | PartyKind>('ALL');
  const [modalOpen, setModalOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<Party | null>(null);
  const [deleting, setDeleting] = useState(false);

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setError(null);
    setDeleting(true);
    try {
      await tauriApi.partyDelete({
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

  const [form, setForm] = useState<PartyInput>({
    code: '',
    name: '',
    kind: 'CUSTOMER',
    address: '',
    contactPerson: '',
    phone: '',
    email: '',
    creditLimit: '0.00',
    paymentTermsDays: 30,
    controlAccountId: null,
    active: true,
  });

  const controlAccounts = useMemo(
    () => accounts.filter((a) => !a.isCashBank && (a.isControlAr || a.isControlAp)),
    [accounts],
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return parties.filter((p) => {
      if (kindFilter !== 'ALL' && p.kind !== kindFilter) return false;
      if (!q) return true;
      return (
        p.code.toLowerCase().includes(q) ||
        p.name.toLowerCase().includes(q) ||
        p.phone.toLowerCase().includes(q) ||
        p.email.toLowerCase().includes(q)
      );
    });
  }, [parties, search, kindFilter]);

  const openAdd = () => {
    setError(null);
    setForm({
      code: '',
      name: '',
      kind: kindFilter === 'ALL' ? 'CUSTOMER' : kindFilter,
      address: '',
      contactPerson: '',
      phone: '',
      email: '',
      creditLimit: '0.00',
      paymentTermsDays: 30,
      controlAccountId: null,
      active: true,
    });
    setModalOpen(true);
  };

  const openEdit = (p: Party) => {
    setError(null);
    setForm({
      id: p.id,
      code: p.code,
      name: p.name,
      kind: p.kind,
      address: p.address,
      contactPerson: p.contactPerson,
      phone: p.phone,
      email: p.email,
      creditLimit: p.creditLimit,
      paymentTermsDays: p.paymentTermsDays,
      controlAccountId: p.controlAccountId ?? null,
      active: p.active,
    });
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSaving(true);
    try {
      await tauriApi.partySave({
        sessionId: session.sessionId,
        input: {
          ...form,
          creditLimit: normalizeDecimalInput(form.creditLimit ?? '0.00'),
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
      const filePath = await pickCsvSavePath('customers_suppliers.csv');
      if (!filePath) return;
      const res = await tauriApi.csvExport({
        filePath,
        headers: [
          'Code',
          'Name',
          'Kind',
          'Contact Person',
          'Phone',
          'Email',
          'Credit Limit',
          'Terms (Days)',
          'Address',
          'Active',
        ],
        rows: filtered.map((p) => [
          p.code,
          p.name,
          p.kind,
          p.contactPerson,
          p.phone,
          p.email,
          p.creditLimit,
          String(p.paymentTermsDays),
          p.address,
          p.active ? 'ACTIVE' : 'INACTIVE',
        ]),
      });
      setExportMsg(`Exported ${res.rowsWritten} records to ${res.filePath}`);
    } catch (err) {
      setError(err);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-slate-900 inline-flex items-center">
            Customers &amp; Suppliers
            <InfoTooltip
              position="bottom"
              text="Maintain Debtors (Customers) and Creditors (Suppliers). Payment Terms (days) automatically calculates Invoice Due Dates used in AR/AP Aging."
            />
          </h2>
          <p className="text-xs text-slate-500">
            {parties.length} total parties ({filtered.length} shown)
          </p>
        </div>
        <div className="flex items-center gap-2">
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
            + Add Party
          </button>
        </div>
      </div>

      <ErrorBanner error={error} onDismiss={() => setError(null)} />
      {exportMsg && (
        <div className="rounded border border-emerald-300 bg-emerald-50 px-3 py-2 text-xs text-emerald-800">
          {exportMsg}
        </div>
      )}

      {/* Filter bar */}
      <div className="flex flex-wrap items-center gap-3 rounded-lg border border-slate-200 bg-white p-3">
        <div className="flex rounded border border-slate-200 bg-slate-50 p-0.5 text-xs">
          {(['ALL', 'CUSTOMER', 'SUPPLIER', 'BOTH'] as const).map((k) => (
            <button
              key={k}
              type="button"
              onClick={() => setKindFilter(k)}
              className={`rounded px-2.5 py-1 font-medium ${
                kindFilter === k
                  ? 'bg-white text-blue-700 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {k === 'ALL' ? 'All' : k}
            </button>
          ))}
        </div>
        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search code, name, phone, email..."
          className="w-64 rounded border border-slate-300 px-3 py-1.5 text-xs focus:border-blue-500 focus:outline-none"
        />
      </div>

      {/* Table */}
      <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white shadow-xs">
        <table className="w-full text-xs border-collapse">
          <thead>
            <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
              <th className="py-2 px-3 text-left font-semibold">Code</th>
              <th className="py-2 px-3 text-left font-semibold">Name</th>
              <th className="py-2 px-3 text-left font-semibold">Kind</th>
              <th className="py-2 px-3 text-left font-semibold">Contact</th>
              <th className="py-2 px-3 text-left font-semibold">Phone</th>
              <th className="py-2 px-3 text-right font-semibold">Credit Limit</th>
              <th className="py-2 px-3 text-center font-semibold">Terms</th>
              <th className="py-2 px-3 text-center font-semibold">Status</th>
              <th className="py-2 px-3 text-right font-semibold">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {filtered.map((p) => (
              <tr key={p.id} className="hover:bg-slate-50">
                <td className="py-1.5 px-3 font-mono font-semibold text-slate-900">
                  {p.code}
                </td>
                <td className="py-1.5 px-3 text-slate-900">{p.name}</td>
                <td className="py-1.5 px-3 text-slate-600">{p.kind}</td>
                <td className="py-1.5 px-3 text-slate-600">{p.contactPerson || '-'}</td>
                <td className="py-1.5 px-3 text-slate-600">{p.phone || '-'}</td>
                <td className="py-1.5 px-3 text-right tabular-nums font-mono">
                  {formatMoney(p.creditLimit)}
                </td>
                <td className="py-1.5 px-3 text-center tabular-nums">
                  {p.paymentTermsDays}d
                </td>
                <td className="py-1.5 px-3 text-center">
                  <StatusBadge variant={p.active ? 'ACTIVE' : 'INACTIVE'} />
                </td>
                <td className="py-1.5 px-3 text-right space-x-3">
                  <button
                    type="button"
                    onClick={() => openEdit(p)}
                    className="text-blue-600 hover:underline font-medium"
                  >
                    Edit
                  </button>
                  {allowDelete && (
                    <button
                      type="button"
                      onClick={() => setDeleteTarget(p)}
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
                <td colSpan={9} className="py-8 text-center text-slate-500">
                  No customers or suppliers match your filter.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      <Modal
        open={!!deleteTarget}
        title="Delete Customer / Supplier"
        onClose={() => !deleting && setDeleteTarget(null)}
      >
        <div className="space-y-4 text-xs text-slate-700">
          <p>
            Permanently delete{' '}
            <strong className="font-mono text-slate-900">
              {deleteTarget?.code} — {deleteTarget?.name}
            </strong>
            ? Parties with existing transactions or open items cannot be deleted and should be marked Inactive instead.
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
              {deleting ? 'Deleting...' : 'Delete Party'}
            </button>
          </div>
        </div>
      </Modal>

      <Modal
        open={modalOpen}
        title={form.id ? `Edit Party (${form.code})` : 'New Customer / Supplier'}
        onClose={() => setModalOpen(false)}
      >
        <form onSubmit={handleSave} className="space-y-4">
          <ErrorBanner error={error} onDismiss={() => setError(null)} />
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Code *</label>
              <input
                type="text"
                required
                value={form.code}
                onChange={(e) => setForm({ ...form, code: e.target.value })}
                placeholder="e.g. C001-00"
                className="w-full rounded border border-slate-300 px-3 py-1.5 text-xs font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Kind *</label>
              <select
                value={form.kind}
                onChange={(e) => setForm({ ...form, kind: e.target.value as PartyKind })}
                className="w-full rounded border border-slate-300 px-3 py-1.5 text-xs bg-white"
              >
                <option value="CUSTOMER">CUSTOMER</option>
                <option value="SUPPLIER">SUPPLIER</option>
                <option value="BOTH">BOTH</option>
              </select>
            </div>
            <div className="col-span-2">
              <label className="block text-xs font-medium text-slate-700 mb-1">Name *</label>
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
                Contact Person
              </label>
              <input
                type="text"
                value={form.contactPerson ?? ''}
                onChange={(e) => setForm({ ...form, contactPerson: e.target.value })}
                className="w-full rounded border border-slate-300 px-3 py-1.5 text-xs"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Phone</label>
              <input
                type="text"
                value={form.phone ?? ''}
                onChange={(e) => setForm({ ...form, phone: e.target.value })}
                className="w-full rounded border border-slate-300 px-3 py-1.5 text-xs"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Email</label>
              <input
                type="email"
                value={form.email ?? ''}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
                className="w-full rounded border border-slate-300 px-3 py-1.5 text-xs"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Control Account
              </label>
              <select
                value={form.controlAccountId ?? ''}
                onChange={(e) =>
                  setForm({
                    ...form,
                    controlAccountId: e.target.value ? Number(e.target.value) : null,
                  })
                }
                className="w-full rounded border border-slate-300 px-3 py-1.5 text-xs bg-white"
              >
                <option value="">Default Control Account</option>
                {controlAccounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.code} - {a.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Credit Limit
              </label>
              <input
                type="text"
                value={form.creditLimit ?? '0.00'}
                onChange={(e) => setForm({ ...form, creditLimit: e.target.value })}
                className="w-full rounded border border-slate-300 px-3 py-1.5 text-xs font-mono text-right"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Payment Terms (Days)
              </label>
              <input
                type="number"
                min={0}
                value={form.paymentTermsDays ?? 30}
                onChange={(e) =>
                  setForm({ ...form, paymentTermsDays: Number(e.target.value) || 0 })
                }
                className="w-full rounded border border-slate-300 px-3 py-1.5 text-xs"
              />
            </div>
            <div className="col-span-2">
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Address
              </label>
              <textarea
                rows={2}
                value={form.address ?? ''}
                onChange={(e) => setForm({ ...form, address: e.target.value })}
                className="w-full rounded border border-slate-300 px-3 py-1.5 text-xs"
              />
            </div>
          </div>

          <label className="inline-flex items-center gap-1.5 text-xs">
            <input
              type="checkbox"
              checked={form.active ?? true}
              onChange={(e) => setForm({ ...form, active: e.target.checked })}
            />
            Active
          </label>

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
              {saving ? 'Saving...' : 'Save Party'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
