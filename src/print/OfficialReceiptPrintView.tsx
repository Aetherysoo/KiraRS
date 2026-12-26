import React from 'react';
import type { Account, CompanyProfile, DocumentRecord } from '../types/ipc';
import { centsToDecimal, decimalToCents, formatMoney, sumDecimals } from '../utils/money';
import { centsToRinggitWords } from '../utils/numberToWords';
import { formatDmy } from '../utils/reportExcel';

interface OfficialReceiptPrintViewProps {
  company: CompanyProfile;
  doc: DocumentRecord;
  accountsById: Map<number, Account>;
}

export const OfficialReceiptPrintView: React.FC<OfficialReceiptPrintViewProps> = ({
  company,
  doc,
  accountsById,
}) => {
  const totalDebit = sumDecimals(doc.lines.map((l) => l.debit));
  const totalCredit = sumDecimals(doc.lines.map((l) => l.credit));
  const amountCents = Math.max(
    decimalToCents(totalDebit),
    decimalToCents(totalCredit),
    decimalToCents(doc.totalAmount),
  );
  const amountDecimal = centsToDecimal(amountCents);
  const amountWords = centsToRinggitWords(amountCents);

  const addressLines = [company.address1, company.address2, company.address3].filter(
    (line) => line && line.trim().length > 0,
  );

  const receivedFrom = (doc.payeeOrPayer || doc.partyName || '').trim();
  const beingPaymentOf =
    (doc.description || '').trim() ||
    doc.lines
      .map((l) => l.description.trim())
      .filter(Boolean)
      .join(', ');

  // Detect payment method(s) from Cash/Bank debit lines
  const cashBankNames: string[] = [];
  for (const line of doc.lines) {
    if (decimalToCents(line.debit) <= 0) continue;
    const acct = accountsById.get(line.accountId);
    if (acct?.isCashBank) {
      const label = acct.name.trim();
      if (label && !cashBankNames.includes(label)) {
        cashBankNames.push(label);
      }
    }
  }
  let paymentMethod = cashBankNames.join(' / ');
  if (doc.reference.trim()) {
    paymentMethod = paymentMethod
      ? `${paymentMethod} (${doc.reference.trim()})`
      : doc.reference.trim();
  }
  if (!paymentMethod) {
    paymentMethod = 'Cash / Bank';
  }

  const currencyLabel =
    company.baseCurrency === 'MYR' || !company.baseCurrency ? 'RM' : company.baseCurrency;

  return (
    <div className="print-only print-soa-sans text-black">
      <div className="pt-2 pb-6">
        {/* Centered Italic Company Header */}
        <div className="text-center italic mb-4">
          <div className="text-[16pt] font-bold tracking-wide">
            {company.name.toUpperCase()}
            {company.regNo ? (
              <span className="text-[11pt] font-bold ml-1.5">({company.regNo})</span>
            ) : null}
          </div>
          {addressLines.map((line, i) => (
            <div key={i} className="text-[9.5pt] mt-0.5">
              {line}
            </div>
          ))}
          {company.phone && (
            <div className="text-[9.5pt] mt-0.5">Tel : {company.phone}</div>
          )}
        </div>

        {/* OFFICIAL RECEIPT Title + NO. & Date */}
        <div className="grid grid-cols-12 items-start mb-6 italic">
          <div className="col-span-3" />
          <div className="col-span-5 text-center pt-1">
            <div className="text-[13.5pt] font-bold tracking-wide">OFFICIAL RECEIPT</div>
          </div>
          <div className="col-span-4 space-y-1.5 text-[10.5pt]">
            <div className="flex items-baseline gap-2">
              <span className="font-bold w-14 text-right shrink-0">NO.</span>
              <span className="font-bold text-[13pt] tracking-wide">
                {doc.refNo || '(DRAFT)'}
              </span>
            </div>
            <div className="flex items-baseline gap-2">
              <span className="font-bold w-14 text-right shrink-0">Date :</span>
              <span className="flex-1 text-center not-italic text-[10pt] pb-0.5 print-dashed-bottom">
                {formatDmy(doc.date)}
              </span>
            </div>
          </div>
        </div>

        {/* Receipt Body Rows */}
        <div className="space-y-5 text-[11pt] italic">
          {/* Received from */}
          <div className="flex items-baseline gap-3">
            <span className="font-bold w-40 shrink-0">Received from</span>
            <span className="font-bold">:</span>
            <span className="flex-1 pl-2 pb-0.5 print-dashed-bottom min-h-[1.4rem]">
              {receivedFrom}
            </span>
          </div>

          {/* The sum of Ringgit (2 dashed lines matching sample) */}
          <div className="space-y-4">
            <div className="flex items-baseline gap-3">
              <span className="font-bold w-40 shrink-0">The sum of Ringgit</span>
              <span className="font-bold">:</span>
              <span className="flex-1 pl-2 pb-0.5 print-dashed-bottom min-h-[1.4rem]">
                {amountWords}
              </span>
            </div>
            <div className="flex items-baseline gap-3">
              <span className="w-40 shrink-0" />
              <span className="opacity-0">:</span>
              <span className="flex-1 pl-2 pb-0.5 print-dashed-bottom min-h-[1.2rem]" />
            </div>
          </div>

          {/* Being payment of */}
          <div className="flex items-baseline gap-3">
            <span className="font-bold w-40 shrink-0">Being payment of</span>
            <span className="font-bold">:</span>
            <span className="flex-1 pl-2 pb-0.5 print-dashed-bottom min-h-[1.4rem]">
              {beingPaymentOf}
            </span>
          </div>
        </div>

        {/* Bottom Section: RM Box (Left) + Payment Methods (Center) + Signature (Right) */}
        <div className="mt-10 flex items-end justify-between gap-6 italic">
          {/* RM Amount Box */}
          <div className="w-48 border border-black px-4 py-5 flex items-center justify-between text-[12.5pt] font-bold">
            <span>{currencyLabel}</span>
            <span className="tabular-nums">{formatMoney(amountDecimal)}</span>
          </div>

          {/* Payment Methods */}
          <div className="flex-1 max-w-xs pb-1 text-[10.5pt]">
            <div className="mb-3">Payment Methods :</div>
            <div className="pb-0.5 print-dashed-bottom min-h-[1.4rem]">
              {paymentMethod}
            </div>
          </div>

          {/* Company Signature Line */}
          <div className="w-48 text-center pt-8">
            <div className="print-dashed-top pt-1.5 text-[10.5pt] font-bold">
              {company.name.toUpperCase()}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
