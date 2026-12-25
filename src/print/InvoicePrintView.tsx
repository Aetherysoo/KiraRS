import React from 'react';
import type { Account, CompanyProfile, DocumentRecord, Party } from '../types/ipc';
import { formatMoney, sumDecimals, VOUCHER_KIND_LABELS } from '../utils/money';
import { formatDmy } from '../utils/reportExcel';

interface InvoicePrintViewProps {
  company: CompanyProfile;
  doc: DocumentRecord;
  accountsById: Map<number, Account>;
  party?: Party | null;
}

const DOC_NO_LABELS: Record<string, string> = {
  SINV: 'Inv No',
  PINV: 'Inv No',
  SDN: 'DN No',
  PDN: 'DN No',
  SCN: 'CN No',
  PCN: 'CN No',
};

export const InvoicePrintView: React.FC<InvoicePrintViewProps> = ({
  company,
  doc,
  accountsById,
  party,
}) => {
  const title = (VOUCHER_KIND_LABELS[doc.kind] ?? doc.kind).toUpperCase();
  const docNoLabel = DOC_NO_LABELS[doc.kind] ?? `${doc.kind} No`;
  const totalDebit = sumDecimals(doc.lines.map((l) => l.debit));
  const totalCredit = sumDecimals(doc.lines.map((l) => l.credit));
  const partyName = (party?.name || doc.partyName || doc.payeeOrPayer || '').trim().toUpperCase();
  const partyCode = (party?.code || doc.partyCode || '').trim().toUpperCase();
  const partyAddr = (party?.address || '').trim().toUpperCase();
  const descLine = (doc.description || '').trim().toUpperCase();
  const postDateStr = doc.postedAt ? formatDmy(doc.postedAt) : formatDmy(doc.date);

  return (
    <div className="print-only text-black">
      <div className="print-voucher-page">
        <div>
          {/* Centered Serif Company Letterhead & Document Title */}
          <div className="print-classic-serif text-center mb-4">
            <div className="text-[15pt] tracking-wide">{company.name.toUpperCase()}</div>
            {company.regNo && (
              <div className="text-[9pt] mt-0.5">({company.regNo})</div>
            )}
            <div className="mt-4 text-[13pt] tracking-wide">{title}</div>
          </div>

          {/* Particulars Box (Left) + Metadata Fields (Right) */}
          <div className="print-classic-mono flex items-start justify-between gap-6 mb-3">
            <div className="w-[58%] min-h-[115px] border border-black px-2.5 py-1.5">
              <div className="mb-1">Particulars :</div>
              {(partyCode || partyName) && (
                <div className="pl-2.5 leading-snug">
                  {partyCode ? `${partyCode} - ` : ''}
                  {partyName}
                </div>
              )}
              {partyAddr && (
                <div className="pl-2.5 mt-0.5 leading-snug whitespace-pre-line">
                  {partyAddr}
                </div>
              )}
              {descLine && <div className="pl-2.5 mt-0.5 leading-snug">{descLine}</div>}
            </div>

            <div className="w-[38%] pt-0.5 space-y-1">
              <div className="flex">
                <span className="w-24 shrink-0">{docNoLabel}</span>
                <span className="mr-2">:</span>
                <span className="font-semibold">{doc.refNo || '(DRAFT)'}</span>
              </div>
              <div className="flex">
                <span className="w-24 shrink-0">Date</span>
                <span className="mr-2">:</span>
                <span>{formatDmy(doc.date)}</span>
              </div>
              <div className="flex">
                <span className="w-24 shrink-0">
                  {doc.dueDate ? 'Due Date' : 'Post Date'}
                </span>
                <span className="mr-2">:</span>
                <span>{doc.dueDate ? formatDmy(doc.dueDate) : postDateStr}</span>
              </div>
              <div className="flex">
                <span className="w-24 shrink-0">Ref No</span>
                <span className="mr-2">:</span>
                <span>{doc.reference || ''}</span>
              </div>
            </div>
          </div>

          {/* Lines Table */}
          <table className="print-table print-classic-mono">
            <thead>
              <tr className="border-t border-b border-black">
                <th className="py-1.5 pr-3 text-left font-normal w-24">Acc. No.</th>
                <th className="py-1.5 pr-3 text-left font-normal">Description</th>
                <th className="py-1.5 px-2 text-right font-normal w-30">Debit Amount</th>
                <th className="py-1.5 pl-2 text-right font-normal w-30">Credit Amount</th>
              </tr>
            </thead>
            <tbody>
              {doc.lines.map((line, idx) => {
                const acct = accountsById.get(line.accountId);
                const code = line.accountCode ?? acct?.code ?? '';
                const name = (line.accountName ?? acct?.name ?? '').toUpperCase();
                const lineDesc = (line.description || '').trim().toUpperCase();
                return (
                  <tr key={idx}>
                    <td className="pt-2 pb-1 pr-3 align-top">{code}</td>
                    <td className="pt-2 pb-1 pr-3 align-top">
                      <div>{name}</div>
                      {lineDesc && <div>{lineDesc}</div>}
                    </td>
                    <td className="pt-2 pb-1 px-2 text-right align-top tabular-nums">
                      {formatMoney(line.debit, { blankZero: true })}
                    </td>
                    <td className="pt-2 pb-1 pl-2 text-right align-top tabular-nums">
                      {formatMoney(line.credit, { blankZero: true })}
                    </td>
                  </tr>
                );
              })}
            </tbody>
            <tfoot>
              <tr>
                <td colSpan={2} className="pt-4"></td>
                <td className="pt-4 px-2">
                  <div className="border-t border-black print-double-bottom py-1 text-right tabular-nums">
                    {formatMoney(totalDebit)}
                  </div>
                </td>
                <td className="pt-4 pl-2">
                  <div className="border-t border-black print-double-bottom py-1 text-right tabular-nums">
                    {formatMoney(totalCredit)}
                  </div>
                </td>
              </tr>
            </tfoot>
          </table>
        </div>

        {/* Bottom 5-Column Signature Bar */}
        <div className="print-classic-mono print-section-avoid-break pt-6">
          <div className="border-t border-black pt-2 grid grid-cols-5 gap-4 text-center text-[8pt]">
            {['PREPARED BY', 'CHECKED BY', 'VERIFIED BY', 'APPROVED BY', 'RECEIVED BY'].map(
              (role) => (
                <div key={role}>
                  <div>{role}</div>
                  <div className="mt-12 border-b border-black"></div>
                </div>
              ),
            )}
          </div>
          <div className="mt-2 border-b border-black"></div>
        </div>
      </div>
    </div>
  );
};
