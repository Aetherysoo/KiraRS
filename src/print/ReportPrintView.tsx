import React from 'react';
import type { CompanyProfile, ReportResult } from '../types/ipc';
import { centsToDecimal, decimalToCents, formatMoney } from '../utils/money';
import { formatDmy, formatDmyShort, todayDmy } from '../utils/reportExcel';

interface ReportPrintViewProps {
  company: CompanyProfile;
  report: ReportResult;
}

export const ReportPrintView: React.FC<ReportPrintViewProps> = ({ company, report }) => {
  const runDate = todayDmy();
  const currency = company.baseCurrency || 'RM';
  const companyNameUpper = company.name.toUpperCase();

  // --- STATEMENT OF ACCOUNT (Matches T SOA.pdf) ---
  if (report.kind === 'STATEMENT' && report.statementLines) {
    const addrLines = [company.address1, company.address2, company.address3].filter(Boolean);
    return (
      <div className="print-only print-soa-sans text-black">
        {/* Centered Company Letterhead */}
        <div className="text-center mb-4">
          <div className="text-[18pt] font-normal tracking-wide">{companyNameUpper}</div>
          {addrLines.map((line, i) => (
            <div key={i} className="text-[8.5pt]">
              {line.toUpperCase()}
            </div>
          ))}
          {company.phone && (
            <div className="text-[8.5pt]">TEL. {company.phone}</div>
          )}
          <div className="mt-2 text-[12pt] tracking-wide">STATEMENT OF ACCOUNT</div>
          <div className="text-[11pt]">
            FROM {formatDmy(report.dateFrom)} TO {formatDmy(report.dateTo)}
          </div>
        </div>

        {/* Party Info Block */}
        <div className="flex justify-between items-end mb-2 text-[9pt]">
          <div className="space-y-0.5">
            <div>
              <span className="inline-block w-16">A/C No. :</span>
              <span className="font-semibold">{report.statementParty?.code ?? ''}</span>
            </div>
            <div>
              <span className="inline-block w-16">Name &nbsp;&nbsp;&nbsp;:</span>
              <span>{(report.statementParty?.name ?? '').toUpperCase()}</span>
            </div>
            <div>
              <span className="inline-block w-16">Address :</span>
              <span>{report.statementParty?.address ?? ''}</span>
            </div>
          </div>
          <div className="text-right">Page : 1</div>
        </div>

        {/* Statement Table */}
        <table className="print-table text-[8.5pt]">
          <thead>
            <tr className="border-t border-b border-black">
              <th className="py-1 px-1 text-left w-20 font-normal">DATE</th>
              <th className="py-1 px-1 text-left w-24 font-normal">REFERENCE</th>
              <th className="py-1 px-1 text-left font-normal">DESCRIPTION</th>
              <th className="py-1 px-1 text-right w-22 font-normal">DEBIT</th>
              <th className="py-1 px-1 text-right w-22 font-normal">CREDIT</th>
              <th className="py-1 px-1 text-right w-24 font-normal">BALANCE</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td className="py-1 px-1"></td>
              <td className="py-1 px-1"></td>
              <td className="py-1 px-1">BALANCE B/F</td>
              <td className="py-1 px-1 text-right"></td>
              <td className="py-1 px-1 text-right"></td>
              <td className="py-1 px-1 text-right tabular-nums">
                {formatMoney(report.statementOpening)}
              </td>
            </tr>
            {report.statementLines.map((line, idx) => (
              <tr key={idx}>
                <td className="py-1 px-1 tabular-nums">{formatDmy(line.date)}</td>
                <td className="py-1 px-1">{line.docRef}</td>
                <td className="py-1 px-1">{line.description || line.docKind}</td>
                <td className="py-1 px-1 text-right tabular-nums">
                  {formatMoney(line.debit, { blankZero: true })}
                </td>
                <td className="py-1 px-1 text-right tabular-nums">
                  {formatMoney(line.credit, { blankZero: true })}
                </td>
                <td className="py-1 px-1 text-right tabular-nums">
                  {formatMoney(line.balance)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>

        {/* Total Amount & Disclaimer Footer */}
        <div className="mt-6 border-t border-b border-black py-1.5 flex justify-end gap-10 text-[9pt]">
          <span>Total Amount ({currency})</span>
          <span className="font-semibold tabular-nums min-w-24 text-right">
            {formatMoney(report.statementClosing)}
          </span>
        </div>

        <div className="mt-4 text-[8pt] space-y-1">
          <p>
            If you do not agree with the above balance please contact our office immediately
            else PLEASE SIGN DUPLICATE COPY AND RETURN. Thanks!
          </p>
          <p>
            Unless we hear from you within 14 days we assume you agree the balance as shown.
          </p>
          <p className="pt-1">All cheque must issue payable to</p>
          <p className="font-bold text-[9pt]">{companyNameUpper}</p>
          <p className="text-center pt-2">E. &amp; O. E.</p>
        </div>
      </div>
    );
  }

  // --- BALANCE SHEET (Matches T BS.pdf) ---
  if (report.kind === 'BALANCE_SHEET' && report.financialSections) {
    return (
      <div className="print-only text-black">
        <div className="print-classic-mono flex justify-between text-[8.5pt] mb-1">
          <span>PAGE : 1</span>
          <span>DATE : {runDate}</span>
        </div>
        <div className="print-classic-serif text-center mb-4">
          <div className="text-[15pt]">{companyNameUpper}</div>
          {company.regNo && <div className="text-[9.5pt]">({company.regNo})</div>}
          <div className="mt-2 text-[10.5pt]">
            BALANCE SHEET AS AT {formatDmy(report.dateTo)}
          </div>
        </div>

        <div className="print-classic-mono space-y-3">
          {report.financialSections.map((sec, sIdx) => {
            const titleUpper = sec.title.toUpperCase();
            return (
              <div key={sIdx} className="print-section-avoid-break">
                <div className="font-bold">{titleUpper}</div>
                <div className="mb-1">{'-'.repeat(Math.max(titleUpper.length, 10))}</div>
                <table className="print-table">
                  <tbody>
                    {sec.rows.map((row, rIdx) => (
                      <tr key={rIdx}>
                        <td className="py-0.5 pr-4">
                          {row.accountCode ? `${row.accountCode}  ` : ''}
                          {row.accountName.toUpperCase()}
                        </td>
                        <td className="py-0.5 text-right tabular-nums w-36">
                          {formatMoney(row.amount)}
                        </td>
                      </tr>
                    ))}
                    <tr className="font-bold">
                      <td className="py-1 pr-4">TOTAL {titleUpper}</td>
                      <td className="py-1 text-right tabular-nums w-36 print-dashed-top print-dashed-bottom">
                        {formatMoney(sec.subtotal)}
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
            );
          })}

          <table className="print-table font-bold mt-2">
            <tbody>
              <tr>
                <td className="py-1 pr-4">TOTAL ASSETS</td>
                <td className="py-1 text-right tabular-nums w-36 print-dashed-top print-double-bottom">
                  {formatMoney(report.totalAssets)}
                </td>
              </tr>
              <tr>
                <td className="py-1.5 pr-4">TOTAL EQUITY AND LIABILITIES</td>
                <td className="py-1.5 text-right tabular-nums w-36 print-dashed-top print-double-bottom">
                  {formatMoney(report.totalEquityAndLiabilities)}
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    );
  }

  // --- PROFIT & LOSS (Matches T P&L.pdf) ---
  if (report.kind === 'PROFIT_LOSS' && report.financialSections) {
    return (
      <div className="print-only text-black">
        <div className="print-classic-mono flex justify-between text-[8.5pt] mb-1">
          <span>PAGE : 1</span>
          <span>DATE : {runDate}</span>
        </div>
        <div className="print-classic-serif text-center mb-4">
          <div className="text-[15pt]">{companyNameUpper}</div>
          {company.regNo && <div className="text-[9.5pt]">({company.regNo})</div>}
          <div className="mt-2 text-[10.5pt]">DETAILED PROFIT AND LOSS ACCOUNT</div>
          <div className="text-[10pt]">
            FOR THE PERIOD FROM {formatDmy(report.dateFrom)} TO {formatDmy(report.dateTo)}
          </div>
        </div>

        <div className="print-classic-mono space-y-3">
          <table className="print-table">
            <thead>
              <tr>
                <th className="py-1 text-left font-bold"></th>
                <th className="py-1 text-right font-bold w-36">YEAR TO DATE ({currency})</th>
              </tr>
            </thead>
            <tbody>
              {report.financialSections.map((sec, sIdx) => (
                <React.Fragment key={sIdx}>
                  <tr>
                    <td colSpan={2} className="pt-2 pb-0.5 font-bold">
                      {sec.title.toUpperCase()}
                    </td>
                  </tr>
                  {sec.rows.map((row, rIdx) => (
                    <tr key={rIdx}>
                      <td className="py-0.5 pr-4">
                        {row.accountCode ? `${row.accountCode}  ` : ''}
                        {row.accountName.toUpperCase()}
                      </td>
                      <td className="py-0.5 text-right tabular-nums">
                        {formatMoney(row.amount)}
                      </td>
                    </tr>
                  ))}
                  <tr className="font-bold">
                    <td className="py-1 pr-4">TOTAL {sec.title.toUpperCase()}</td>
                    <td className="py-1 text-right tabular-nums print-dashed-top print-dashed-bottom">
                      {formatMoney(sec.subtotal)}
                    </td>
                  </tr>
                </React.Fragment>
              ))}
              <tr className="font-bold">
                <td className="pt-3 pb-1 pr-4">PROFIT/(LOSS) BEFORE TAXATION</td>
                <td className="pt-3 pb-1 text-right tabular-nums print-dashed-top print-dashed-bottom">
                  {formatMoney(report.netProfitLoss)}
                </td>
              </tr>
              <tr className="font-bold">
                <td className="py-1 pr-4">PROFIT/(LOSS) AFTER TAXATION</td>
                <td className="py-1 text-right tabular-nums print-double-bottom">
                  {formatMoney(report.netProfitLoss)}
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    );
  }

  // --- TRIAL BALANCE (Matches T TB.pdf) ---
  if (report.kind === 'TRIAL_BALANCE' && report.trialBalanceRows) {
    return (
      <div className="print-only text-black">
        <div className="print-classic-serif text-center mb-1">
          <div className="text-[15pt]">{companyNameUpper}</div>
          {company.regNo && <div className="text-[9.5pt]">({company.regNo})</div>}
        </div>
        <div className="flex justify-between items-baseline mb-3">
          <span className="print-classic-mono text-[8.5pt]">Run Date: {runDate}</span>
          <span className="print-classic-serif text-[11pt]">
            TRIAL BALANCE FROM {formatDmy(report.dateFrom)} TO {formatDmy(report.dateTo)}
          </span>
          <span className="print-classic-mono text-[8.5pt]">Page: 1</span>
        </div>

        <table className="print-table print-classic-mono">
          <thead>
            <tr>
              <th className="py-0.5 text-left font-bold" colSpan={2}></th>
              <th className="py-0.5 text-center font-bold" colSpan={3}>
                YEAR-TO-DATE({currency})
              </th>
            </tr>
            <tr className="print-dashed-bottom">
              <th className="py-1 text-left w-22 font-bold">A/C NO</th>
              <th className="py-1 text-left font-bold">DESCRIPTION</th>
              <th className="py-1 text-right w-28 font-bold">DR</th>
              <th className="py-1 text-right w-28 font-bold">CR</th>
              <th className="py-1 text-right w-28 font-bold">TOTAL</th>
            </tr>
          </thead>
          <tbody>
            {report.trialBalanceRows.map((row) => {
              const netCents =
                decimalToCents(row.netDebit) - decimalToCents(row.netCredit);
              return (
                <tr key={row.accountId}>
                  <td className="py-0.5 pr-2">{row.accountCode}</td>
                  <td className="py-0.5 pr-2">{row.accountName.toUpperCase()}</td>
                  <td className="py-0.5 text-right tabular-nums">
                    {formatMoney(row.netDebit, { blankZero: true })}
                  </td>
                  <td className="py-0.5 text-right tabular-nums">
                    {formatMoney(row.netCredit, { blankZero: true })}
                  </td>
                  <td className="py-0.5 text-right tabular-nums">
                    {formatMoney(centsToDecimal(netCents))}
                  </td>
                </tr>
              );
            })}
          </tbody>
          <tfoot>
            <tr className="font-bold">
              <td colSpan={2} className="py-1.5"></td>
              <td className="py-1.5 text-right tabular-nums print-dashed-top print-double-bottom">
                {formatMoney(report.totalNetDebit)}
              </td>
              <td className="py-1.5 text-right tabular-nums print-dashed-top print-double-bottom">
                {formatMoney(report.totalNetCredit)}
              </td>
              <td className="py-1.5"></td>
            </tr>
          </tfoot>
        </table>
      </div>
    );
  }

  // --- GENERAL LEDGER (Matches T GL.pdf) ---
  if (report.kind === 'GL' && report.glSections) {
    return (
      <div className="print-only text-black">
        <div className="print-classic-serif text-center mb-1">
          <div className="text-[15pt]">{companyNameUpper}</div>
          {company.regNo && <div className="text-[9.5pt]">({company.regNo})</div>}
        </div>
        <div className="flex justify-between items-baseline mb-3">
          <span className="print-classic-mono text-[8.5pt]">Run Date: {runDate}</span>
          <span className="print-classic-serif text-[11pt]">
            General Ledger from {formatDmy(report.dateFrom)} to {formatDmy(report.dateTo)}
          </span>
          <span className="print-classic-mono text-[8.5pt]">Page: 1</span>
        </div>

        <div className="print-classic-mono space-y-4">
          {report.glSections.map((sec) => (
            <div key={sec.accountId} className="mb-3">
              <div className="font-bold mb-1">
                {sec.accountCode} {sec.accountName.toUpperCase()}
              </div>
              <table className="print-table">
                <thead>
                  <tr>
                    <th className="py-0.5 pr-2 text-left w-20 font-normal">DATE</th>
                    <th className="py-0.5 pr-3 text-left w-28 font-normal">DOCUMENT NO</th>
                    <th className="py-0.5 pr-2 text-left font-normal">PARTICULARS</th>
                    <th className="py-0.5 text-right w-24 font-normal">DR AMOUNT</th>
                    <th className="py-0.5 text-right w-24 font-normal">CR AMOUNT</th>
                    <th className="py-0.5 text-right w-26 font-normal">BALANCE</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td className="py-0.5"></td>
                    <td className="py-0.5"></td>
                    <td className="py-0.5">B/F BALANCE</td>
                    <td className="py-0.5"></td>
                    <td className="py-0.5"></td>
                    <td className="py-0.5 text-right tabular-nums">
                      {formatMoney(sec.openingBalance)}
                    </td>
                  </tr>
                  {sec.entries.map((entry, idx) => (
                    <tr key={idx}>
                      <td className="py-0.5 pr-1 tabular-nums">
                        {formatDmyShort(entry.date)}
                      </td>
                      <td className="py-0.5 pr-1">{entry.docRef}</td>
                      <td className="py-0.5 pr-2">{entry.description || entry.docKind}</td>
                      <td className="py-0.5 text-right tabular-nums">
                        {formatMoney(entry.debit, { blankZero: true })}
                      </td>
                      <td className="py-0.5 text-right tabular-nums">
                        {formatMoney(entry.credit, { blankZero: true })}
                      </td>
                      <td className="py-0.5 text-right tabular-nums">
                        {formatMoney(entry.runningBalance)}
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr>
                    <td colSpan={3} className="py-1"></td>
                    <td className="py-1 text-right tabular-nums print-dashed-top print-double-bottom">
                      {formatMoney(sec.totalDebit)}
                    </td>
                    <td className="py-1 text-right tabular-nums print-dashed-top print-double-bottom">
                      {formatMoney(sec.totalCredit)}
                    </td>
                    <td className="py-1"></td>
                  </tr>
                </tfoot>
              </table>
            </div>
          ))}
        </div>
      </div>
    );
  }

  // --- AR / AP AGING (Matches T Debtor Aging.pdf & T Creditor Aging.pdf) ---
  if (report.kind === 'AGING' && report.agingRows) {
    const isAp =
      report.title.toLowerCase().includes('payable') ||
      report.title.toLowerCase().includes('creditor');
    const heading = isAp
      ? `CREDITOR AGING AS AT ${formatDmy(report.dateTo)}`
      : `DEBTOR AGING AS AT ${formatDmy(report.dateTo)}`;

    let sumCur = 0;
    let sum30 = 0;
    let sum60 = 0;
    let sum90 = 0;
    let sumOver90 = 0;
    for (const r of report.agingRows) {
      sumCur += decimalToCents(r.current);
      sum30 += decimalToCents(r.days30);
      sum60 += decimalToCents(r.days60);
      sum90 += decimalToCents(r.days90);
      sumOver90 += decimalToCents(r.over90);
    }

    return (
      <div className="print-only text-black">
        <div className="print-classic-serif text-center mb-1">
          <div className="text-[15pt]">{companyNameUpper}</div>
          {company.regNo && <div className="text-[9.5pt]">({company.regNo})</div>}
        </div>
        <div className="flex justify-between items-baseline mb-2">
          <span className="print-classic-mono text-[8.5pt]">Run Date: {runDate}</span>
          <span className="print-classic-serif text-[11pt]">{heading}</span>
          <span className="print-classic-mono text-[8.5pt]">Page: 1</span>
        </div>

        <table className="print-table print-classic-mono">
          <thead>
            <tr className="print-dashed-top print-dashed-bottom">
              <th className="py-1 text-left font-normal">
                {isAp ? 'SUPPLIER' : 'CUSTOMER'}
              </th>
              <th className="py-1 text-right w-22 font-normal">CURRENT</th>
              <th className="py-1 text-right w-22 font-normal">1-30 DAYS</th>
              <th className="py-1 text-right w-22 font-normal">31-60 DAYS</th>
              <th className="py-1 text-right w-22 font-normal">61-90 DAYS</th>
              <th className="py-1 text-right w-22 font-normal">90+ DAYS</th>
              <th className="py-1 text-right w-24 font-normal">TOTAL</th>
            </tr>
          </thead>
          <tbody>
            {report.agingRows.map((row) => (
              <tr key={row.partyId}>
                <td className="py-0.5 pr-2">
                  {row.partyCode} {row.partyName.toUpperCase()}
                </td>
                <td className="py-0.5 text-right tabular-nums">
                  {formatMoney(row.current, { blankZero: true })}
                </td>
                <td className="py-0.5 text-right tabular-nums">
                  {formatMoney(row.days30, { blankZero: true })}
                </td>
                <td className="py-0.5 text-right tabular-nums">
                  {formatMoney(row.days60, { blankZero: true })}
                </td>
                <td className="py-0.5 text-right tabular-nums">
                  {formatMoney(row.days90, { blankZero: true })}
                </td>
                <td className="py-0.5 text-right tabular-nums">
                  {formatMoney(row.over90, { blankZero: true })}
                </td>
                <td className="py-0.5 text-right tabular-nums">
                  {formatMoney(row.total)}
                </td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr className="print-dashed-top print-double-bottom">
              <td className="py-1"></td>
              <td className="py-1 text-right tabular-nums">
                {formatMoney(centsToDecimal(sumCur))}
              </td>
              <td className="py-1 text-right tabular-nums">
                {formatMoney(centsToDecimal(sum30))}
              </td>
              <td className="py-1 text-right tabular-nums">
                {formatMoney(centsToDecimal(sum60))}
              </td>
              <td className="py-1 text-right tabular-nums">
                {formatMoney(centsToDecimal(sum90))}
              </td>
              <td className="py-1 text-right tabular-nums">
                {formatMoney(centsToDecimal(sumOver90))}
              </td>
              <td className="py-1 text-right tabular-nums">
                {formatMoney(report.agingTotal)}
              </td>
            </tr>
          </tfoot>
        </table>
      </div>
    );
  }

  return null;
};
