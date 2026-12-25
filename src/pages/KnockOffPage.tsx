import React, { useEffect, useMemo, useState } from 'react';
import { tauriApi } from '../api/tauri';
import { ErrorBanner } from '../components/ErrorBanner';
import { InfoTooltip } from '../components/InfoTooltip';
import { Modal } from '../components/Modal';
import type {
  AllocationRecord,
  CompanySession,
  DocumentSummary,
  OpenItem,
  Party,
} from '../types/ipc';
import {
  centsToDecimal,
  decimalToCents,
  formatMoney,
  normalizeDecimalInput,
  todayIsoDate,
} from '../utils/money';

interface KnockOffPageProps {
  session: CompanySession;
  parties: Party[];
}

export const KnockOffPage: React.FC<KnockOffPageProps> = ({ session, parties }) => {
  const [side, setSide] = useState<'AR' | 'AP'>('AR');
  const [partyId, setPartyId] = useState<number | ''>('');
  const [settlementDocs, setSettlementDocs] = useState<DocumentSummary[]>([]);
  const [settlementDocId, setSettlementDocId] = useState<number | ''>('');
  const [allocationDate, setAllocationDate] = useState(todayIsoDate());

  const [openItems, setOpenItems] = useState<OpenItem[]>([]);
  const [allocations, setAllocations] = useState<AllocationRecord[]>([]);
  const [allocInputs, setAllocInputs] = useState<Record<number, string>>({});
  const [unknockTarget, setUnknockTarget] = useState<AllocationRecord | null>(null);
  const [unknocking, setUnknocking] = useState(false);

  const [loading, setLoading] = useState(false);
  const [applying, setApplying] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const eligibleParties = useMemo(() => {
    const wanted = side === 'AR' ? 'CUSTOMER' : 'SUPPLIER';
    return parties
      .filter((p) => p.active && (p.kind === wanted || p.kind === 'BOTH'))
      .sort((a, b) => a.code.localeCompare(b.code));
  }, [parties, side]);

  const selectedParty = useMemo(
    () => parties.find((p) => p.id === Number(partyId)) ?? null,
    [parties, partyId],
  );

  const selectedSettlementDoc = useMemo(
    () => settlementDocs.find((d) => d.id === Number(settlementDocId)) ?? null,
    [settlementDocs, settlementDocId],
  );

  // Load posted settlement documents for the chosen side
  useEffect(() => {
    let cancelled = false;
    const loadSettlements = async () => {
      setError(null);
      try {
        const kinds = side === 'AR' ? ['RV', 'SCN'] : ['PV', 'PCN'];
        const list = await tauriApi.documentList({
          sessionId: session.sessionId,
          filter: { status: 'POSTED' },
        });
        if (cancelled) return;
        const filtered = list.filter((d) => kinds.includes(d.kind));
        setSettlementDocs(filtered);
      } catch (err) {
        if (!cancelled) setError(err);
      }
    };
    void loadSettlements();
    return () => {
      cancelled = true;
    };
  }, [session.sessionId, side]);

  // Strictly filter settlement docs by party ID and exclude both sides of reversal relationships
  const sortedSettlementDocs = useMemo(() => {
    if (!selectedParty) return [];
    return settlementDocs
      .filter((d) => d.partyId === selectedParty.id && !d.reversalOf && !d.isReversed)
      .sort((a, b) => b.date.localeCompare(a.date));
  }, [settlementDocs, selectedParty]);

  const loadOpenItems = async (targetPartyId: number | '', targetSide: 'AR' | 'AP') => {
    if (!targetPartyId) {
      setOpenItems([]);
      setAllocations([]);
      setAllocInputs({});
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const [items, existingAllocs] = await Promise.all([
        tauriApi.openItemList({
          sessionId: session.sessionId,
          partyId: Number(targetPartyId),
          side: targetSide,
        }),
        tauriApi.allocationList({
          sessionId: session.sessionId,
          partyId: Number(targetPartyId),
          side: targetSide,
        }),
      ]);
      setOpenItems(items);
      setAllocations(existingAllocs);
      const initial: Record<number, string> = {};
      for (const item of items) {
        initial[item.id] = '0.00';
      }
      setAllocInputs(initial);
    } catch (err) {
      setError(err);
    } finally {
      setLoading(false);
    }
  };

  const handleConfirmUnknock = async () => {
    if (!unknockTarget) return;
    setError(null);
    setNotice(null);
    setUnknocking(true);
    try {
      await tauriApi.allocationUnknock({
        sessionId: session.sessionId,
        allocationId: unknockTarget.id,
      });
      setNotice(
        `Unknocked ${session.profile.baseCurrency} ${formatMoney(unknockTarget.amount)} (${unknockTarget.settlementRef} from ${unknockTarget.openItemRef}).`,
      );
      setUnknockTarget(null);
      await loadOpenItems(partyId, side);
    } catch (err) {
      setError(err);
      setUnknockTarget(null);
    } finally {
      setUnknocking(false);
    }
  };

  useEffect(() => {
    void loadOpenItems(partyId, side);
  }, [session.sessionId, partyId, side]);

  const handleSideChange = (nextSide: 'AR' | 'AP') => {
    setSide(nextSide);
    setPartyId('');
    setSettlementDocId('');
    setOpenItems([]);
    setAllocations([]);
    setAllocInputs({});
    setNotice(null);
  };

  const settlementTotalCents = selectedSettlementDoc
    ? decimalToCents(selectedSettlementDoc.totalAmount)
    : 0;

  const totalAllocatedCents = useMemo(() => {
    let sum = 0;
    for (const item of openItems) {
      sum += decimalToCents(allocInputs[item.id] ?? '0.00');
    }
    return sum;
  }, [openItems, allocInputs]);

  const remainingUnallocatedCents = settlementTotalCents - totalAllocatedCents;

  const handleFillRow = (item: OpenItem) => {
    const outstandingCents = decimalToCents(item.outstandingAmount);
    if (outstandingCents <= 0) return;

    if (!selectedSettlementDoc) {
      setAllocInputs((prev) => ({
        ...prev,
        [item.id]: centsToDecimal(outstandingCents),
      }));
      return;
    }

    const currentThisRow = decimalToCents(allocInputs[item.id] ?? '0.00');
    const availableCents = remainingUnallocatedCents + currentThisRow;
    const fillCents = Math.max(0, Math.min(outstandingCents, availableCents));
    setAllocInputs((prev) => ({
      ...prev,
      [item.id]: centsToDecimal(fillCents),
    }));
  };

  const handleAutoAllocateFifo = () => {
    if (!selectedSettlementDoc) return;
    let pool = settlementTotalCents;
    const next: Record<number, string> = {};
    for (const item of openItems) {
      const outCents = decimalToCents(item.outstandingAmount);
      if (pool > 0 && outCents > 0) {
        const take = Math.min(pool, outCents);
        next[item.id] = centsToDecimal(take);
        pool -= take;
      } else {
        next[item.id] = '0.00';
      }
    }
    setAllocInputs(next);
  };

  const handleClearAll = () => {
    const next: Record<number, string> = {};
    for (const item of openItems) {
      next[item.id] = '0.00';
    }
    setAllocInputs(next);
  };

  const handleApply = async () => {
    if (!settlementDocId) return;
    setError(null);
    setNotice(null);

    const entries = openItems
      .map((item) => ({
        openItemId: item.id,
        amount: normalizeDecimalInput(allocInputs[item.id] ?? '0.00'),
      }))
      .filter((e) => decimalToCents(e.amount) > 0);

    if (entries.length === 0) {
      setError('Enter at least one knock-off amount greater than zero.');
      return;
    }

    setApplying(true);
    try {
      const res = await tauriApi.allocationApply({
        sessionId: session.sessionId,
        req: {
          settlementDocumentId: Number(settlementDocId),
          allocationDate,
          entries,
        },
      });
      setNotice(
        `Applied ${res.allocatedCount} allocation(s) totaling ${session.profile.baseCurrency} ${formatMoney(res.totalAllocated)}.`,
      );
      await loadOpenItems(partyId, side);
    } catch (err) {
      setError(err);
    } finally {
      setApplying(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-slate-900 inline-flex items-center">
            AR / AP Knock-Off
            <InfoTooltip
              position="bottom"
              text="Step 1: Choose AR (Customers) or AP (Suppliers). Step 2: Select the party and a posted settlement (RV/SCN for AR, PV/PCN for AP). Step 3: Enter amounts against open invoices and click Apply Allocation."
            />
          </h2>
          <p className="text-xs text-slate-500">
            Allocate posted Receiving Vouchers / Credit Notes (AR) or Payment Vouchers / Credit Notes (AP) against open invoices.
          </p>
        </div>

        {/* Side Toggle */}
        <div className="flex rounded border border-slate-300 bg-white p-0.5 text-xs">
          <button
            type="button"
            onClick={() => handleSideChange('AR')}
            className={`rounded px-3 py-1.5 font-semibold ${
              side === 'AR'
                ? 'bg-blue-600 text-white'
                : 'text-slate-700 hover:bg-slate-100'
            }`}
          >
            AR (Customers)
          </button>
          <button
            type="button"
            onClick={() => handleSideChange('AP')}
            className={`rounded px-3 py-1.5 font-semibold ${
              side === 'AP'
                ? 'bg-blue-600 text-white'
                : 'text-slate-700 hover:bg-slate-100'
            }`}
          >
            AP (Suppliers)
          </button>
        </div>
      </div>

      <ErrorBanner error={error} onDismiss={() => setError(null)} />
      {notice && (
        <div className="rounded border border-emerald-300 bg-emerald-50 px-3 py-2 text-xs font-medium text-emerald-800">
          {notice}
        </div>
      )}

      {/* Selection Controls */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3 rounded-lg border border-slate-200 bg-white p-4 shadow-xs">
        <div>
          <label className="block text-xs font-medium text-slate-700 mb-1">
            {side === 'AR' ? 'Customer *' : 'Supplier *'}
          </label>
          <select
            value={partyId}
            onChange={(e) => setPartyId(e.target.value ? Number(e.target.value) : '')}
            className="w-full rounded border border-slate-300 px-2.5 py-1.5 text-xs bg-white"
          >
            <option value="">
              -- Select {side === 'AR' ? 'Customer' : 'Supplier'} --
            </option>
            {eligibleParties.map((p) => (
              <option key={p.id} value={p.id}>
                {p.code} - {p.name}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-700 mb-1">
            Posted Settlement Document ({side === 'AR' ? 'RV / SCN' : 'PV / PCN'}) *
          </label>
          <select
            value={settlementDocId}
            onChange={(e) => {
              const id = e.target.value ? Number(e.target.value) : '';
              setSettlementDocId(id);
              const found = settlementDocs.find((d) => d.id === id);
              if (found) setAllocationDate(found.date);
            }}
            className="w-full rounded border border-slate-300 px-2.5 py-1.5 text-xs bg-white"
          >
            <option value="">-- Select Settlement Document --</option>
            {sortedSettlementDocs.map((d) => (
              <option key={d.id} value={d.id}>
                [{d.kind}] {d.refNo || `#${d.id}`} ({d.date}) — {d.partyName || d.payeeOrPayer || '-'} — {formatMoney(d.totalAmount)}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-700 mb-1">
            Allocation Date *
          </label>
          <input
            type="date"
            value={allocationDate}
            onChange={(e) => setAllocationDate(e.target.value)}
            className="w-full rounded border border-slate-300 px-2.5 py-1.5 text-xs"
          />
        </div>
      </div>

      {/* Live Summary Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 bg-slate-50 px-4 py-3 text-xs">
        <div className="flex flex-wrap items-center gap-6">
          <div>
            <span className="text-slate-500">Settlement Doc Amount: </span>
            <span className="font-mono font-bold text-slate-900">
              {session.profile.baseCurrency}{' '}
              {formatMoney(centsToDecimal(settlementTotalCents))}
            </span>
          </div>
          <div>
            <span className="text-slate-500">Total Knock-Off: </span>
            <span className="font-mono font-bold text-blue-700">
              {session.profile.baseCurrency}{' '}
              {formatMoney(centsToDecimal(totalAllocatedCents))}
            </span>
          </div>
          <div>
            <span className="text-slate-500">Remaining Unallocated: </span>
            <span
              className={`font-mono font-bold ${
                remainingUnallocatedCents < 0
                  ? 'text-red-600'
                  : remainingUnallocatedCents === 0 && settlementTotalCents > 0
                    ? 'text-emerald-700'
                    : 'text-slate-900'
              }`}
            >
              {session.profile.baseCurrency}{' '}
              {formatMoney(centsToDecimal(remainingUnallocatedCents))}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleAutoAllocateFifo}
            disabled={!selectedSettlementDoc || openItems.length === 0}
            className="rounded border border-slate-300 bg-white px-3 py-1.5 font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50"
          >
            Auto-Fill FIFO
          </button>
          <button
            type="button"
            onClick={handleClearAll}
            disabled={openItems.length === 0}
            className="rounded border border-slate-300 bg-white px-3 py-1.5 font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50"
          >
            Clear
          </button>
          <button
            type="button"
            onClick={handleApply}
            disabled={
              applying ||
              !settlementDocId ||
              totalAllocatedCents <= 0 ||
              remainingUnallocatedCents < 0
            }
            className="rounded bg-emerald-600 px-4 py-1.5 font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
          >
            {applying ? 'Applying...' : 'Apply Allocation'}
          </button>
        </div>
      </div>

      {/* Open Items Table */}
      <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white shadow-xs">
        <table className="w-full text-xs border-collapse">
          <thead>
            <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
              <th className="py-2 px-3 text-left font-semibold">Doc Ref</th>
              <th className="py-2 px-3 text-left font-semibold">Kind</th>
              <th className="py-2 px-3 text-left font-semibold">Doc Date</th>
              <th className="py-2 px-3 text-left font-semibold">Due Date</th>
              <th className="py-2 px-3 text-right font-semibold">Original</th>
              <th className="py-2 px-3 text-right font-semibold">Allocated</th>
              <th className="py-2 px-3 text-right font-semibold">Outstanding</th>
              <th className="py-2 px-3 text-right font-semibold w-40">Knock-Off Amount</th>
              <th className="py-2 px-3 text-center font-semibold w-16">Fill</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {openItems.map((item) => (
              <tr key={item.id} className="hover:bg-slate-50">
                <td className="py-1.5 px-3 font-mono font-semibold text-slate-900">
                  {item.docRef}
                </td>
                <td className="py-1.5 px-3 font-mono">{item.docKind}</td>
                <td className="py-1.5 px-3 tabular-nums">{item.docDate}</td>
                <td className="py-1.5 px-3 tabular-nums text-slate-600">
                  {item.dueDate || '-'}
                </td>
                <td className="py-1.5 px-3 text-right font-mono tabular-nums">
                  {formatMoney(item.originalAmount)}
                </td>
                <td className="py-1.5 px-3 text-right font-mono tabular-nums text-slate-600">
                  {formatMoney(item.allocatedAmount)}
                </td>
                <td className="py-1.5 px-3 text-right font-mono tabular-nums font-semibold text-slate-900">
                  {formatMoney(item.outstandingAmount)}
                </td>
                <td className="py-1.5 px-3">
                  <input
                    type="text"
                    value={allocInputs[item.id] ?? '0.00'}
                    onChange={(e) =>
                      setAllocInputs((prev) => ({
                        ...prev,
                        [item.id]: e.target.value,
                      }))
                    }
                    onBlur={(e) =>
                      setAllocInputs((prev) => ({
                        ...prev,
                        [item.id]: normalizeDecimalInput(e.target.value),
                      }))
                    }
                    className="w-full rounded border border-slate-300 px-2 py-1 text-right font-mono tabular-nums text-xs"
                  />
                </td>
                <td className="py-1.5 px-3 text-center">
                  <button
                    type="button"
                    onClick={() => handleFillRow(item)}
                    className="rounded border border-slate-300 px-2 py-0.5 text-[11px] font-medium text-slate-700 hover:bg-slate-100"
                  >
                    Full
                  </button>
                </td>
              </tr>
            ))}
            {openItems.length === 0 && !loading && (
              <tr>
                <td colSpan={9} className="py-8 text-center text-slate-500">
                  {partyId
                    ? 'No open items found for this party.'
                    : `Select a ${side === 'AR' ? 'customer' : 'supplier'} to view open items.`}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {/* Existing Knock-Off Allocations (Unknock-Off) */}
      {partyId !== '' && (
        <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white shadow-xs">
          <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50 px-4 py-2">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-700">
              Existing Knock-Off Allocations ({allocations.length})
            </span>
          </div>
          <table className="w-full text-xs border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                <th className="py-2 px-3 text-left font-semibold">Alloc Date</th>
                <th className="py-2 px-3 text-left font-semibold">Settlement Voucher</th>
                <th className="py-2 px-3 text-left font-semibold">Applied To Invoice</th>
                <th className="py-2 px-3 text-right font-semibold">Amount</th>
                <th className="py-2 px-3 text-right font-semibold">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {allocations.map((alloc) => (
                <tr key={alloc.id} className="hover:bg-slate-50">
                  <td className="py-1.5 px-3 tabular-nums">{alloc.allocationDate}</td>
                  <td className="py-1.5 px-3 font-mono font-semibold text-slate-900">
                    {alloc.settlementKind} {alloc.settlementRef}
                  </td>
                  <td className="py-1.5 px-3 font-mono text-slate-700">
                    {alloc.openItemKind} {alloc.openItemRef} ({alloc.openItemDate})
                  </td>
                  <td className="py-1.5 px-3 text-right font-mono tabular-nums font-semibold">
                    {formatMoney(alloc.amount)}
                  </td>
                  <td className="py-1.5 px-3 text-right">
                    <button
                      type="button"
                      onClick={() => setUnknockTarget(alloc)}
                      className="text-red-600 hover:underline font-medium"
                    >
                      Unknock-Off
                    </button>
                  </td>
                </tr>
              ))}
              {allocations.length === 0 && (
                <tr>
                  <td colSpan={5} className="py-6 text-center text-slate-500">
                    No active knock-off allocations for this party.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}

      <Modal
        open={!!unknockTarget}
        title="Confirm Unknock-Off"
        onClose={() => !unknocking && setUnknockTarget(null)}
      >
        <div className="space-y-4 text-xs text-slate-700">
          <p>
            Detach knock-off of{' '}
            <strong className="font-mono text-slate-900">
              {session.profile.baseCurrency} {unknockTarget ? formatMoney(unknockTarget.amount) : '0.00'}
            </strong>{' '}
            between{' '}
            <strong className="font-mono text-slate-900">
              {unknockTarget?.settlementKind} {unknockTarget?.settlementRef}
            </strong>{' '}
            and{' '}
            <strong className="font-mono text-slate-900">
              {unknockTarget?.openItemKind} {unknockTarget?.openItemRef}
            </strong>
            ? Both documents remain posted, and the invoice balance will be restored to open.
          </p>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              disabled={unknocking}
              onClick={() => setUnknockTarget(null)}
              className="rounded border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={unknocking}
              onClick={() => void handleConfirmUnknock()}
              className="rounded bg-red-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-50"
            >
              {unknocking ? 'Unknocking...' : 'Unknock-Off'}
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
};
