import React, { useMemo, useState } from 'react';
import { tauriApi } from '../api/tauri';
import { OfficialReceiptPrintView } from '../print/OfficialReceiptPrintView';
import { VoucherPrintView } from '../print/VoucherPrintView';
import type {
  Account,
  CompanySession,
  DocumentKind,
  DocumentRecord,
  JournalLine,
  Party,
} from '../types/ipc';
import {
  centsToDecimal,
  decimalToCents,
  formatMoney,
  normalizeDecimalInput,
  todayIsoDate,
  VOUCHER_KIND_LABELS,
} from '../utils/money';
import { AccountPartyCombobox } from './AccountPartyCombobox';
import { ErrorBanner } from './ErrorBanner';
import { Modal } from './Modal';
import { StatusBadge } from './StatusBadge';

export type VoucherKind = 'JV' | 'PV' | 'RV' | 'CB';

interface VoucherEditorProps {
  session: CompanySession;
  initialDoc: DocumentRecord;
  accounts: Account[];
  parties: Party[];
  onBack: () => void;
  onChanged: (updated: DocumentRecord) => void;
}

export function createEmptyLine(lineNo: number, defaultAccountId = 0): JournalLine {
  return {
    lineNo,
    accountId: defaultAccountId,
    description: '',
    debit: '0.00',
    credit: '0.00',
    partyId: null,
  };
}

export const VoucherEditor: React.FC<VoucherEditorProps> = ({
  session,
  initialDoc,
  accounts,
  parties,
  onBack,
  onChanged,
}) => {
  const [doc, setDoc] = useState<DocumentRecord>(initialDoc);
  const [saving, setSaving] = useState(false);
  const [posting, setPosting] = useState(false);
  const [printMode, setPrintMode] = useState<'VOUCHER' | 'RECEIPT'>('VOUCHER');
  const [reversing, setReversing] = useState(false);
  const [reverseModalOpen, setReverseModalOpen] = useState(false);
  const [reversalDate, setReversalDate] = useState(todayIsoDate());
  const [reversalReason, setReversalReason] = useState('');
  const [error, setError] = useState<unknown>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const isReadOnly = doc.status !== 'DRAFT';

  const accountsById = useMemo(() => {
    const map = new Map<number, Account>();
    for (const a of accounts) map.set(a.id, a);
    return map;
  }, [accounts]);

  const sortedAccounts = useMemo(
    () =>
      [...accounts].sort((a, b) =>
        a.active !== b.active ? (a.active ? -1 : 1) : a.code.localeCompare(b.code),
      ),
    [accounts],
  );

  const partiesById = useMemo(() => {
    const map = new Map<number, Party>();
    for (const p of parties) map.set(p.id, p);
    return map;
  }, [parties]);

  const customers = useMemo(
    () =>
      parties
        .filter((p) => p.kind === 'CUSTOMER' || p.kind === 'BOTH')
        .sort((a, b) => a.code.localeCompare(b.code)),
    [parties],
  );

  const suppliers = useMemo(
    () =>
      parties
        .filter((p) => p.kind === 'SUPPLIER' || p.kind === 'BOTH')
        .sort((a, b) => a.code.localeCompare(b.code)),
    [parties],
  );

  const defaultArAccount = useMemo(
    () =>
      accounts.find((a) => !a.isCashBank && a.isControlAr && a.active) ??
      accounts.find((a) => !a.isCashBank && a.isControlAr) ??
      null,
    [accounts],
  );

  const defaultApAccount = useMemo(
    () =>
      accounts.find((a) => !a.isCashBank && a.isControlAp && a.active) ??
      accounts.find((a) => !a.isCashBank && a.isControlAp) ??
      null,
    [accounts],
  );

  const resolvePartyControlAccount = (party: Party, sideHint?: 'AR' | 'AP'): Account | null => {
    if (party.controlAccountId) {
      const linked = accountsById.get(party.controlAccountId);
      if (linked && !linked.isCashBank) return linked;
    }
    if (sideHint === 'AP' || party.kind === 'SUPPLIER') {
      return defaultApAccount ?? defaultArAccount;
    }
    return defaultArAccount ?? defaultApAccount;
  };

  const getLineSelectValue = (line: JournalLine): string => {
    if (line.partyId) {
      const party = partiesById.get(line.partyId);
      if (party) {
        const sideHint = doc.kind === 'PV' ? 'AP' : doc.kind === 'RV' ? 'AR' : undefined;
        const ctrl = resolvePartyControlAccount(party, sideHint);
        if (ctrl && line.accountId === ctrl.id) {
          return `party:${party.id}`;
        }
      }
    }
    return line.accountId ? `acct:${line.accountId}` : '';
  };

  const { totalDebitCents, totalCreditCents, diffCents, isBalanced } = useMemo(() => {
    let dr = 0;
    let cr = 0;
    for (const line of doc.lines) {
      dr += decimalToCents(line.debit);
      cr += decimalToCents(line.credit);
    }
    const diff = dr - cr;
    return {
      totalDebitCents: dr,
      totalCreditCents: cr,
      diffCents: diff,
      isBalanced: diff === 0 && dr > 0,
    };
  }, [doc.lines]);

  const updateLine = (index: number, patch: Partial<JournalLine>) => {
    setDoc((prev) => {
      const nextLines = prev.lines.map((line, i) =>
        i === index ? { ...line, ...patch } : line,
      );
      return { ...prev, lines: nextLines };
    });
  };

  const addLine = () => {
    setDoc((prev) => ({
      ...prev,
      lines: [...prev.lines, createEmptyLine(prev.lines.length + 1)],
    }));
  };

  const removeLine = (index: number) => {
    setDoc((prev) => {
      if (prev.lines.length <= 1) return prev;
      const filtered = prev.lines
        .filter((_, i) => i !== index)
        .map((l, idx) => ({ ...l, lineNo: idx + 1 }));
      return { ...prev, lines: filtered };
    });
  };

  const duplicateLine = (index: number) => {
    setDoc((prev) => {
      const source = prev.lines[index];
      if (!source) return prev;
      const copy: JournalLine = {
        ...source,
        id: undefined,
        sourceId: null,
      };
      const next = [
        ...prev.lines.slice(0, index + 1),
        copy,
        ...prev.lines.slice(index + 1),
      ].map((l, i) => ({ ...l, lineNo: i + 1 }));
      return { ...prev, lines: next };
    });
  };

  const handleDuplicateCurrentDoc = () => {
    setError(null);
    setDoc((prev) => ({
      ...prev,
      id: undefined,
      refNo: '',
      date: todayIsoDate(),
      status: 'DRAFT',
      reversalOf: null,
      reconstructedHeader: false,
      sourceId: null,
      createdAt: null,
      postedAt: null,
      lines: prev.lines.map((l, idx) => ({
        ...l,
        id: undefined,
        lineNo: idx + 1,
        sourceId: null,
      })),
    }));
    setNotice('Duplicated as a new Draft. Adjust the date or amounts, then Save Draft or Post.');
  };

  const buildPayload = (): DocumentRecord => {
    const totalAmount = centsToDecimal(Math.max(totalDebitCents, totalCreditCents));
    return {
      ...doc,
      totalAmount,
      lines: doc.lines.map((l, idx) => ({
        ...l,
        lineNo: idx + 1,
        debit: normalizeDecimalInput(l.debit),
        credit: normalizeDecimalInput(l.credit),
      })),
    };
  };

  const handleSaveDraft = async () => {
    setError(null);
    setNotice(null);
    setSaving(true);
    try {
      const saved = await tauriApi.documentSave({
        sessionId: session.sessionId,
        doc: buildPayload(),
      });
      setDoc(saved);
      onChanged(saved);
      setNotice(`Draft saved (${saved.refNo || `#${saved.id}`}).`);
    } catch (err) {
      setError(err);
    } finally {
      setSaving(false);
    }
  };

  const handlePost = async () => {
    setError(null);
    setNotice(null);
    setPosting(true);
    try {
      const saved = await tauriApi.documentSave({
        sessionId: session.sessionId,
        doc: buildPayload(),
      });
      const posted = await tauriApi.documentPost({
        sessionId: session.sessionId,
        id: saved.id!,
      });
      setDoc(posted);
      onChanged(posted);
      setNotice(`Voucher ${posted.refNo} posted.`);
    } catch (err) {
      setError(err);
    } finally {
      setPosting(false);
    }
  };

  const handleReverse = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!doc.id) return;
    setError(null);
    setNotice(null);
    setReversing(true);
    try {
      const reversed = await tauriApi.documentReverse({
        sessionId: session.sessionId,
        id: doc.id,
        reversalDate,
        reason: reversalReason.trim(),
      });
      setReverseModalOpen(false);
      setDoc(reversed);
      onChanged(reversed);
      setNotice(`Reversal voucher ${reversed.refNo} created.`);
    } catch (err) {
      setError(err);
    } finally {
      setReversing(false);
    }
  };

  const triggerPrint = (mode: 'VOUCHER' | 'RECEIPT') => {
    setPrintMode(mode);
    window.setTimeout(() => {
      window.print();
    }, 50);
  };

  const handlePrint = () => {
    triggerPrint('VOUCHER');
  };

  return (
    <>
      <div className="no-print space-y-4">
        {/* Toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 bg-white px-4 py-3 shadow-xs">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={onBack}
              className="rounded border border-slate-300 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              &larr; Register
            </button>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-base font-bold text-slate-900">
                  {VOUCHER_KIND_LABELS[doc.kind] ?? doc.kind}
                </h2>
                <StatusBadge variant={doc.status} />
                {doc.refNo && (
                  <span className="font-mono text-xs font-semibold text-slate-600">
                    {doc.refNo}
                  </span>
                )}
              </div>
              {doc.reversalOf && (
                <p className="text-[11px] text-slate-500">
                  Reversal of Document #{doc.reversalOf}
                </p>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {doc.id && (
              <button
                type="button"
                onClick={handleDuplicateCurrentDoc}
                title="Create a new editable Draft copy of this voucher"
                className="rounded border border-emerald-600 bg-white px-3 py-1.5 text-xs font-semibold text-emerald-700 hover:bg-emerald-50"
              >
                Duplicate
              </button>
            )}
            <button
              type="button"
              onClick={handlePrint}
              className="rounded border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              Print Voucher
            </button>
            {doc.kind === 'RV' && (
              <button
                type="button"
                onClick={() => triggerPrint('RECEIPT')}
                title="Print an Official Receipt for this Receiving Voucher"
                className="rounded border border-blue-600 bg-white px-3 py-1.5 text-xs font-semibold text-blue-700 hover:bg-blue-50"
              >
                Print Receipt
              </button>
            )}
            {doc.status === 'DRAFT' && (
              <>
                <button
                  type="button"
                  onClick={handleSaveDraft}
                  disabled={saving || posting}
                  className="rounded border border-blue-600 bg-white px-3.5 py-1.5 text-xs font-semibold text-blue-700 hover:bg-blue-50 disabled:opacity-50"
                >
                  {saving ? 'Saving...' : 'Save Draft'}
                </button>
                <button
                  type="button"
                  onClick={handlePost}
                  disabled={saving || posting || !isBalanced}
                  title={!isBalanced ? 'Debit and Credit totals must balance and be > 0' : ''}
                  className="rounded bg-emerald-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                >
                  {posting ? 'Posting...' : 'Post Voucher'}
                </button>
              </>
            )}
            {doc.status === 'POSTED' && doc.id && (
              <button
                type="button"
                onClick={() => {
                  setReversalDate(todayIsoDate());
                  setReversalReason('');
                  setReverseModalOpen(true);
                }}
                className="rounded bg-amber-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-amber-700"
              >
                Reverse Voucher
              </button>
            )}
          </div>
        </div>

        <ErrorBanner error={error} onDismiss={() => setError(null)} />
        {notice && (
          <div className="rounded border border-emerald-300 bg-emerald-50 px-3 py-2 text-xs font-medium text-emerald-800">
            {notice}
          </div>
        )}

        {/* Header Fields */}
        <div className="rounded-lg border border-slate-200 bg-white p-4 shadow-xs">
          <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Voucher Type
              </label>
              <select
                disabled={isReadOnly || !!doc.id}
                value={doc.kind}
                onChange={(e) =>
                  setDoc({ ...doc, kind: e.target.value as DocumentKind })
                }
                className="w-full rounded border border-slate-300 px-2.5 py-1.5 text-xs bg-white disabled:bg-slate-100"
              >
                <option value="JV">JV — Journal Voucher</option>
                <option value="PV">PV — Payment Voucher</option>
                <option value="RV">RV — Receiving Voucher</option>
                <option value="CB">CB — Cashbook</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Ref No (blank = auto)
              </label>
              <input
                type="text"
                disabled={isReadOnly}
                value={doc.refNo}
                onChange={(e) => setDoc({ ...doc, refNo: e.target.value })}
                placeholder="Auto-generated if blank"
                className="w-full rounded border border-slate-300 px-2.5 py-1.5 text-xs font-mono disabled:bg-slate-100"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Date *</label>
              <input
                type="date"
                required
                disabled={isReadOnly}
                value={doc.date}
                onChange={(e) => setDoc({ ...doc, date: e.target.value })}
                className="w-full rounded border border-slate-300 px-2.5 py-1.5 text-xs disabled:bg-slate-100"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Reference / Cheque No.
              </label>
              <input
                type="text"
                disabled={isReadOnly}
                value={doc.reference}
                onChange={(e) => setDoc({ ...doc, reference: e.target.value })}
                className="w-full rounded border border-slate-300 px-2.5 py-1.5 text-xs disabled:bg-slate-100"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Party (Optional)
              </label>
              <select
                disabled={isReadOnly}
                value={doc.partyId ?? ''}
                onChange={(e) => {
                  const pid = e.target.value ? Number(e.target.value) : null;
                  const party = parties.find((p) => p.id === pid);
                  setDoc((prev) => ({
                    ...prev,
                    partyId: pid,
                    partyCode: party?.code ?? null,
                    partyName: party?.name ?? null,
                    payeeOrPayer:
                      prev.payeeOrPayer || !party ? prev.payeeOrPayer : party.name,
                  }));
                }}
                className="w-full rounded border border-slate-300 px-2.5 py-1.5 text-xs bg-white disabled:bg-slate-100"
              >
                <option value="">-- None --</option>
                {parties.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.code} - {p.name} ({p.kind})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                {doc.kind === 'RV'
                  ? 'Received From'
                  : doc.kind === 'PV'
                    ? 'Paid To'
                    : 'Payee / Payer'}
              </label>
              <input
                type="text"
                disabled={isReadOnly}
                value={doc.payeeOrPayer}
                onChange={(e) => setDoc({ ...doc, payeeOrPayer: e.target.value })}
                className="w-full rounded border border-slate-300 px-2.5 py-1.5 text-xs disabled:bg-slate-100"
              />
            </div>

            <div className="md:col-span-2">
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Description
              </label>
              <input
                type="text"
                disabled={isReadOnly}
                value={doc.description}
                onChange={(e) => setDoc({ ...doc, description: e.target.value })}
                className="w-full rounded border border-slate-300 px-2.5 py-1.5 text-xs disabled:bg-slate-100"
              />
            </div>
          </div>
        </div>

        {/* Editable Line Grid */}
        <div className="rounded-lg border border-slate-200 bg-white shadow-xs overflow-hidden">
          <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50 px-4 py-2">
            <span className="text-xs font-semibold text-slate-700 uppercase tracking-wider">
              Journal Lines
            </span>
            {!isReadOnly && (
              <button
                type="button"
                onClick={addLine}
                className="rounded bg-slate-800 px-2.5 py-1 text-xs font-medium text-white hover:bg-slate-700"
              >
                + Add Line
              </button>
            )}
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-xs border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                  <th className="py-2 px-2 text-center w-10">#</th>
                  <th className="py-2 px-2 text-left w-80">Account / Customer / Supplier *</th>
                  <th className="py-2 px-2 text-left">Line Description</th>
                  <th className="py-2 px-2 text-right w-32">Debit</th>
                  <th className="py-2 px-2 text-right w-32">Credit</th>
                  {!isReadOnly && <th className="py-2 px-2 text-center w-14">Del</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {doc.lines.map((line, idx) => (
                  <tr key={idx} className="hover:bg-slate-50">
                    <td className="py-1.5 px-2 text-center text-slate-500 tabular-nums">
                      {idx + 1}
                    </td>
                    <td className="py-1.5 px-2">
                      <AccountPartyCombobox
                        disabled={isReadOnly}
                        value={getLineSelectValue(line)}
                        accounts={sortedAccounts}
                        customers={customers}
                        suppliers={suppliers}
                        onChange={(raw) => {
                          if (!raw) {
                            updateLine(idx, {
                              accountId: 0,
                              accountCode: undefined,
                              accountName: undefined,
                              partyId: null,
                            });
                            return;
                          }
                          if (raw.startsWith('acct:')) {
                            const acctId = Number(raw.slice(5)) || 0;
                            const acct = accountsById.get(acctId);
                            updateLine(idx, {
                              accountId: acctId,
                              accountCode: acct?.code,
                              accountName: acct?.name,
                              partyId: null,
                            });
                          } else if (raw.startsWith('party:')) {
                            const pid = Number(raw.slice(6)) || 0;
                            const party = partiesById.get(pid);
                            if (!party) return;
                            const sideHint = doc.kind === 'PV' ? 'AP' : doc.kind === 'RV' ? 'AR' : undefined;
                            const ctrl = resolvePartyControlAccount(party, sideHint);
                            if (!ctrl) {
                              setError(
                                `No AR (Trade Debtors) / AP (Trade Payables) Control Account found for ${party.code} (${party.name}). Cash/Bank accounts cannot be used as AR/AP Control — go to Chart of Accounts and create a Trade Debtors (AR Control) / Trade Payables (AP Control) account.`,
                              );
                              return;
                            }
                            setError(null);
                            updateLine(idx, {
                              accountId: ctrl.id,
                              accountCode: ctrl.code,
                              accountName: ctrl.name,
                              partyId: party.id,
                            });
                            setDoc((prev) => ({
                              ...prev,
                              partyId: prev.partyId ?? party.id,
                              payeeOrPayer: prev.payeeOrPayer.trim() ? prev.payeeOrPayer : party.name,
                            }));
                          }
                        }}
                      />
                      {getLineSelectValue(line).startsWith('party:') && line.accountId > 0 && (
                        <div className="mt-0.5 text-[10px] text-slate-500 truncate">
                          GL Control: {accountsById.get(line.accountId)?.code} —{' '}
                          {accountsById.get(line.accountId)?.name}
                        </div>
                      )}
                    </td>
                    <td className="py-1.5 px-2">
                      <input
                        type="text"
                        disabled={isReadOnly}
                        value={line.description}
                        onChange={(e) => updateLine(idx, { description: e.target.value })}
                        placeholder="Line particulars..."
                        className="w-full rounded border border-slate-300 px-2 py-1 text-xs disabled:bg-slate-100"
                      />
                    </td>
                    <td className="py-1.5 px-2">
                      <input
                        type="text"
                        disabled={isReadOnly}
                        value={line.debit}
                        onChange={(e) => {
                          const val = e.target.value;
                          updateLine(idx, {
                            debit: val,
                            credit: decimalToCents(val) > 0 ? '0.00' : line.credit,
                          });
                        }}
                        onBlur={(e) =>
                          updateLine(idx, {
                            debit: normalizeDecimalInput(e.target.value),
                          })
                        }
                        className="w-full rounded border border-slate-300 px-2 py-1 text-xs font-mono text-right tabular-nums disabled:bg-slate-100"
                      />
                    </td>
                    <td className="py-1.5 px-2">
                      <input
                        type="text"
                        disabled={isReadOnly}
                        value={line.credit}
                        onChange={(e) => {
                          const val = e.target.value;
                          updateLine(idx, {
                            credit: val,
                            debit: decimalToCents(val) > 0 ? '0.00' : line.debit,
                          });
                        }}
                        onBlur={(e) =>
                          updateLine(idx, {
                            credit: normalizeDecimalInput(e.target.value),
                          })
                        }
                        className="w-full rounded border border-slate-300 px-2 py-1 text-xs font-mono text-right tabular-nums disabled:bg-slate-100"
                      />
                    </td>
                    {!isReadOnly && (
                      <td className="py-1.5 px-2 text-center whitespace-nowrap space-x-1">
                        <button
                          type="button"
                          onClick={() => duplicateLine(idx)}
                          className="rounded px-1.5 py-0.5 text-[11px] font-medium text-emerald-700 hover:bg-emerald-50"
                          title="Duplicate this line"
                        >
                          Dupe
                        </button>
                        <button
                          type="button"
                          onClick={() => removeLine(idx)}
                          disabled={doc.lines.length <= 1}
                          className="rounded px-1.5 py-0.5 text-red-600 hover:bg-red-50 disabled:opacity-30"
                        >
                          &times;
                        </button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="border-t-2 border-slate-300 bg-slate-50 font-semibold">
                  <td colSpan={3} className="py-2 px-3 text-right">
                    <div className="flex items-center justify-end gap-3">
                      <span
                        className={`rounded px-2 py-0.5 text-[11px] font-bold ${
                          isBalanced
                            ? 'bg-emerald-100 text-emerald-800'
                            : 'bg-red-100 text-red-800'
                        }`}
                      >
                        {isBalanced
                          ? 'BALANCED'
                          : totalDebitCents === 0 && totalCreditCents === 0
                            ? 'ENTER AMOUNTS'
                            : `OUT OF BALANCE (${formatMoney(centsToDecimal(Math.abs(diffCents)))})`}
                      </span>
                      <span>TOTALS ({session.profile.baseCurrency}):</span>
                    </div>
                  </td>
                  <td className="py-2 px-2 text-right font-mono tabular-nums text-slate-900">
                    {formatMoney(centsToDecimal(totalDebitCents))}
                  </td>
                  <td className="py-2 px-2 text-right font-mono tabular-nums text-slate-900">
                    {formatMoney(centsToDecimal(totalCreditCents))}
                  </td>
                  {!isReadOnly && <td />}
                </tr>
              </tfoot>
            </table>
          </div>
        </div>
      </div>

      {/* Print Layout */}
      {doc.kind === 'RV' && printMode === 'RECEIPT' ? (
        <OfficialReceiptPrintView
          company={session.profile}
          doc={doc}
          accountsById={accountsById}
        />
      ) : (
        <VoucherPrintView
          company={session.profile}
          doc={doc}
          accountsById={accountsById}
        />
      )}

      {/* Reverse Modal */}
      <Modal
        open={reverseModalOpen}
        title={`Reverse Voucher ${doc.refNo}`}
        onClose={() => setReverseModalOpen(false)}
      >
        <form onSubmit={handleReverse} className="space-y-4">
          <p className="text-xs text-slate-600">
            Reversing creates an equal-and-opposite posted journal voucher and marks this
            voucher as reversed.
          </p>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Reversal Date *
            </label>
            <input
              type="date"
              required
              value={reversalDate}
              onChange={(e) => setReversalDate(e.target.value)}
              className="w-full rounded border border-slate-300 px-3 py-1.5 text-xs"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Reason *
            </label>
            <input
              type="text"
              required
              value={reversalReason}
              onChange={(e) => setReversalReason(e.target.value)}
              placeholder="e.g. Entered in error"
              className="w-full rounded border border-slate-300 px-3 py-1.5 text-xs"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setReverseModalOpen(false)}
              className="rounded border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={reversing}
              className="rounded bg-amber-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-amber-700 disabled:opacity-50"
            >
              {reversing ? 'Reversing...' : 'Confirm Reversal'}
            </button>
          </div>
        </form>
      </Modal>
    </>
  );
};
