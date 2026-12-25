import type { CompanyProfile, ReportResult } from '../types/ipc';
import { decimalToCents } from './money';
import { buildXlsxBytes, type XlsxCell, type XlsxMerge, type XlsxSheetSpec } from './xlsx';

export function formatDmy(iso?: string | null): string {
  if (!iso) return '';
  const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return iso;
  return `${m[3]}/${m[2]}/${m[1]}`;
}

export function formatDmyShort(iso?: string | null): string {
  if (!iso) return '';
  const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return iso;
  return `${m[3]}/${m[2]}/${m[1].slice(2)}`;
}

export function todayDmy(): string {
  const now = new Date();
  const d = String(now.getDate()).padStart(2, '0');
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const y = now.getFullYear();
  return `${d}/${m}/${y}`;
}

function toNum(val?: string | null): number {
  if (!val) return 0;
  const n = Number(val);
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : 0;
}

function toNumOrBlank(val?: string | null): number | string {
  const n = toNum(val);
  return n === 0 ? '' : n;
}

export function buildReportExcelBytes(
  company: CompanyProfile,
  report: ReportResult,
): Uint8Array {
  const spec = buildSheetSpec(company, report);
  return buildXlsxBytes(spec);
}

function buildSheetSpec(company: CompanyProfile, report: ReportResult): XlsxSheetSpec {
  const runDate = todayDmy();
  const regLine = company.regNo ? `(${company.regNo})` : '';
  const currency = company.baseCurrency || 'RM';

  if (report.kind === 'BALANCE_SHEET') {
    const rows: (XlsxCell | string | number)[][] = [
      [{ value: 'PAGE : 1', style: 'normal' }, { value: `DATE : ${runDate}`, style: 'normal' }],
      [{ value: company.name.toUpperCase(), style: 'title' }],
    ];
    if (regLine) rows.push([{ value: regLine, style: 'center' }]);
    rows.push([{ value: `BALANCE SHEET AS AT ${formatDmy(report.dateTo)}`, style: 'center' }]);
    rows.push([]);

    const merges: XlsxMerge[] = [
      { startRow: 1, startCol: 0, endRow: 1, endCol: 1 },
    ];
    if (regLine) {
      merges.push({ startRow: 2, startCol: 0, endRow: 2, endCol: 1 });
      merges.push({ startRow: 3, startCol: 0, endRow: 3, endCol: 1 });
    } else {
      merges.push({ startRow: 2, startCol: 0, endRow: 2, endCol: 1 });
    }

    const sections = report.financialSections ?? [];
    for (const sec of sections) {
      const upper = sec.title.toUpperCase();
      rows.push([{ value: upper, style: 'bold' }]);
      rows.push([{ value: '-'.repeat(Math.max(upper.length, 10)), style: 'normal' }]);
      for (const r of sec.rows) {
        const label = r.accountCode ? `${r.accountCode}  ${r.accountName}` : r.accountName;
        rows.push([
          { value: label.toUpperCase(), style: 'normal' },
          { value: toNum(r.amount), style: 'num' },
        ]);
      }
      rows.push([
        { value: `TOTAL ${upper}`, style: 'bold' },
        { value: toNum(sec.subtotal), style: 'numSubtotal' },
      ]);
      rows.push([]);
    }

    rows.push([
      { value: 'TOTAL ASSETS', style: 'bold' },
      { value: toNum(report.totalAssets), style: 'numGrandTotal' },
    ]);
    rows.push([
      { value: 'TOTAL EQUITY AND LIABILITIES', style: 'bold' },
      { value: toNum(report.totalEquityAndLiabilities), style: 'numGrandTotal' },
    ]);

    return {
      name: 'Balance Sheet',
      rows,
      colWidths: [52, 18],
      merges,
    };
  }

  if (report.kind === 'PROFIT_LOSS') {
    const rows: (XlsxCell | string | number)[][] = [
      [{ value: 'PAGE : 1', style: 'normal' }, { value: `DATE : ${runDate}`, style: 'normal' }],
      [{ value: company.name.toUpperCase(), style: 'title' }],
    ];
    if (regLine) rows.push([{ value: regLine, style: 'center' }]);
    rows.push([{ value: 'DETAILED PROFIT AND LOSS ACCOUNT', style: 'center' }]);
    rows.push([
      {
        value: `FOR THE PERIOD FROM ${formatDmy(report.dateFrom)} TO ${formatDmy(report.dateTo)}`,
        style: 'center',
      },
    ]);
    rows.push([
      { value: '', style: 'normal' },
      { value: `YEAR TO DATE (${currency})`, style: 'headerRight' },
    ]);

    const merges: XlsxMerge[] = [{ startRow: 1, startCol: 0, endRow: 1, endCol: 1 }];
    let titleEnd = 2;
    if (regLine) {
      merges.push({ startRow: 2, startCol: 0, endRow: 2, endCol: 1 });
      titleEnd = 3;
    }
    merges.push({ startRow: titleEnd, startCol: 0, endRow: titleEnd, endCol: 1 });
    merges.push({ startRow: titleEnd + 1, startCol: 0, endRow: titleEnd + 1, endCol: 1 });

    for (const sec of report.financialSections ?? []) {
      const heading = sec.title.toUpperCase();
      rows.push([{ value: heading, style: 'bold' }]);
      for (const r of sec.rows) {
        const label = r.accountCode ? `${r.accountCode}  ${r.accountName}` : r.accountName;
        rows.push([
          { value: label.toUpperCase(), style: 'normal' },
          { value: toNum(r.amount), style: 'num' },
        ]);
      }
      rows.push([
        { value: `TOTAL ${heading}`, style: 'bold' },
        { value: toNum(sec.subtotal), style: 'numSubtotal' },
      ]);
      rows.push([]);
    }

    rows.push([
      { value: 'PROFIT/(LOSS) BEFORE TAXATION', style: 'bold' },
      { value: toNum(report.netProfitLoss), style: 'numSubtotal' },
    ]);
    rows.push([
      { value: 'PROFIT/(LOSS) AFTER TAXATION', style: 'bold' },
      { value: toNum(report.netProfitLoss), style: 'numGrandTotal' },
    ]);

    return {
      name: 'Profit & Loss',
      rows,
      colWidths: [52, 20],
      merges,
    };
  }

  if (report.kind === 'TRIAL_BALANCE') {
    const rows: (XlsxCell | string | number)[][] = [
      [{ value: company.name.toUpperCase(), style: 'title' }],
    ];
    const merges: XlsxMerge[] = [{ startRow: 0, startCol: 0, endRow: 0, endCol: 6 }];
    let r = 1;
    if (regLine) {
      rows.push([{ value: regLine, style: 'center' }]);
      merges.push({ startRow: r, startCol: 0, endRow: r, endCol: 6 });
      r++;
    }
    rows.push([
      {
        value: `TRIAL BALANCE FROM ${formatDmy(report.dateFrom)} TO ${formatDmy(report.dateTo)}`,
        style: 'center',
      },
    ]);
    merges.push({ startRow: r, startCol: 0, endRow: r, endCol: 6 });
    r++;
    rows.push([{ value: `DATE : ${runDate}`, style: 'normal' }]);
    rows.push([
      { value: 'ACC NO', style: 'headerLeft' },
      { value: 'DESCRIPTION', style: 'headerLeft' },
      { value: `GROSS DR (${currency})`, style: 'headerRight' },
      { value: `GROSS CR (${currency})`, style: 'headerRight' },
      { value: `NET DR (${currency})`, style: 'headerRight' },
      { value: `NET CR (${currency})`, style: 'headerRight' },
      { value: `TOTAL (${currency})`, style: 'headerRight' },
    ]);

    for (const row of report.trialBalanceRows ?? []) {
      const netDr = toNum(row.netDebit);
      const netCr = toNum(row.netCredit);
      const signedTotal = Math.round((netDr - netCr) * 100) / 100;
      rows.push([
        { value: row.accountCode, style: 'normal' },
        { value: row.accountName.toUpperCase(), style: 'normal' },
        { value: toNumOrBlank(row.grossDebit), style: 'num' },
        { value: toNumOrBlank(row.grossCredit), style: 'num' },
        { value: toNumOrBlank(row.netDebit), style: 'num' },
        { value: toNumOrBlank(row.netCredit), style: 'num' },
        { value: signedTotal, style: 'num' },
      ]);
    }

    rows.push([
      { value: '', style: 'normal' },
      { value: 'TOTAL', style: 'bold' },
      { value: toNum(report.totalGrossDebit), style: 'numGrandTotal' },
      { value: toNum(report.totalGrossCredit), style: 'numGrandTotal' },
      { value: toNum(report.totalNetDebit), style: 'numGrandTotal' },
      { value: toNum(report.totalNetCredit), style: 'numGrandTotal' },
      { value: '', style: 'normal' },
    ]);

    return {
      name: 'Trial Balance',
      rows,
      colWidths: [14, 38, 16, 16, 16, 16, 16],
      merges,
    };
  }

  if (report.kind === 'GL') {
    const rows: (XlsxCell | string | number)[][] = [
      [{ value: company.name.toUpperCase(), style: 'title' }],
    ];
    const merges: XlsxMerge[] = [{ startRow: 0, startCol: 0, endRow: 0, endCol: 5 }];
    let r = 1;
    if (regLine) {
      rows.push([{ value: regLine, style: 'center' }]);
      merges.push({ startRow: r, startCol: 0, endRow: r, endCol: 5 });
      r++;
    }
    rows.push([
      {
        value: `General Ledger from ${formatDmy(report.dateFrom)} to ${formatDmy(report.dateTo)}`,
        style: 'center',
      },
    ]);
    merges.push({ startRow: r, startCol: 0, endRow: r, endCol: 5 });
    rows.push([{ value: `Run Date: ${runDate}`, style: 'normal' }]);
    rows.push([]);

    for (const sec of report.glSections ?? []) {
      rows.push([
        { value: `${sec.accountCode} ${sec.accountName.toUpperCase()}`, style: 'bold' },
      ]);
      rows.push([
        { value: 'DATE', style: 'headerLeft' },
        { value: 'DOCUMENT NO', style: 'headerLeft' },
        { value: 'PARTICULARS', style: 'headerLeft' },
        { value: 'DR AMOUNT', style: 'headerRight' },
        { value: 'CR AMOUNT', style: 'headerRight' },
        { value: 'BALANCE', style: 'headerRight' },
      ]);
      rows.push([
        '',
        '',
        { value: 'B/F BALANCE', style: 'bold' },
        '',
        '',
        { value: toNum(sec.openingBalance), style: 'num' },
      ]);
      for (const e of sec.entries) {
        rows.push([
          { value: formatDmyShort(e.date), style: 'normal' },
          { value: e.docRef, style: 'normal' },
          { value: e.description, style: 'normal' },
          { value: toNumOrBlank(e.debit), style: 'num' },
          { value: toNumOrBlank(e.credit), style: 'num' },
          { value: toNum(e.runningBalance), style: 'num' },
        ]);
      }
      rows.push([
        '',
        '',
        '',
        { value: toNum(sec.totalDebit), style: 'numGrandTotal' },
        { value: toNum(sec.totalCredit), style: 'numGrandTotal' },
        { value: toNum(sec.closingBalance), style: 'numBold' },
      ]);
      rows.push([]);
    }

    return {
      name: 'General Ledger',
      rows,
      colWidths: [12, 16, 48, 15, 15, 16],
      merges,
    };
  }

  if (report.kind === 'AGING') {
    const isAp = report.title.toLowerCase().includes('payable') || report.title.toLowerCase().includes('creditor');
    const heading = isAp
      ? `CREDITOR AGING AS AT ${formatDmy(report.dateTo)}`
      : `DEBTOR AGING AS AT ${formatDmy(report.dateTo)}`;
    const rows: (XlsxCell | string | number)[][] = [
      [{ value: company.name.toUpperCase(), style: 'title' }],
    ];
    const merges: XlsxMerge[] = [{ startRow: 0, startCol: 0, endRow: 0, endCol: 7 }];
    let r = 1;
    if (regLine) {
      rows.push([{ value: regLine, style: 'center' }]);
      merges.push({ startRow: r, startCol: 0, endRow: r, endCol: 7 });
      r++;
    }
    rows.push([{ value: heading, style: 'center' }]);
    merges.push({ startRow: r, startCol: 0, endRow: r, endCol: 7 });
    rows.push([{ value: `Run Date: ${runDate}`, style: 'normal' }]);
    rows.push([
      { value: 'CODE', style: 'headerLeft' },
      { value: isAp ? 'SUPPLIER' : 'CUSTOMER', style: 'headerLeft' },
      { value: 'CURRENT', style: 'headerRight' },
      { value: '1-30 DAYS', style: 'headerRight' },
      { value: '31-60 DAYS', style: 'headerRight' },
      { value: '61-90 DAYS', style: 'headerRight' },
      { value: '90+ DAYS', style: 'headerRight' },
      { value: 'TOTAL', style: 'headerRight' },
    ]);

    let sumCur = 0;
    let sum30 = 0;
    let sum60 = 0;
    let sum90 = 0;
    let sumOver90 = 0;

    for (const row of report.agingRows ?? []) {
      sumCur += decimalToCents(row.current);
      sum30 += decimalToCents(row.days30);
      sum60 += decimalToCents(row.days60);
      sum90 += decimalToCents(row.days90);
      sumOver90 += decimalToCents(row.over90);
      rows.push([
        { value: row.partyCode, style: 'normal' },
        { value: row.partyName.toUpperCase(), style: 'normal' },
        { value: toNumOrBlank(row.current), style: 'num' },
        { value: toNumOrBlank(row.days30), style: 'num' },
        { value: toNumOrBlank(row.days60), style: 'num' },
        { value: toNumOrBlank(row.days90), style: 'num' },
        { value: toNumOrBlank(row.over90), style: 'num' },
        { value: toNum(row.total), style: 'num' },
      ]);
    }

    rows.push([
      '',
      { value: `TOTAL (${currency})`, style: 'bold' },
      { value: sumCur / 100, style: 'numGrandTotal' },
      { value: sum30 / 100, style: 'numGrandTotal' },
      { value: sum60 / 100, style: 'numGrandTotal' },
      { value: sum90 / 100, style: 'numGrandTotal' },
      { value: sumOver90 / 100, style: 'numGrandTotal' },
      { value: toNum(report.agingTotal), style: 'numGrandTotal' },
    ]);

    return {
      name: isAp ? 'Creditor Aging' : 'Debtor Aging',
      rows,
      colWidths: [14, 36, 14, 14, 14, 14, 14, 16],
      merges,
    };
  }

  // STATEMENT OF ACCOUNT
  const rows: (XlsxCell | string | number)[][] = [
    [{ value: company.name.toUpperCase(), style: 'title' }],
  ];
  const merges: XlsxMerge[] = [{ startRow: 0, startCol: 0, endRow: 0, endCol: 5 }];
  let r = 1;
  const addrParts = [company.address1, company.address2, company.address3].filter(Boolean);
  for (const line of addrParts) {
    rows.push([{ value: line.toUpperCase(), style: 'center' }]);
    merges.push({ startRow: r, startCol: 0, endRow: r, endCol: 5 });
    r++;
  }
  if (company.phone) {
    rows.push([{ value: `TEL. ${company.phone}`, style: 'center' }]);
    merges.push({ startRow: r, startCol: 0, endRow: r, endCol: 5 });
    r++;
  }
  rows.push([{ value: 'STATEMENT OF ACCOUNT', style: 'center' }]);
  merges.push({ startRow: r, startCol: 0, endRow: r, endCol: 5 });
  r++;
  rows.push([
    {
      value: `FROM ${formatDmy(report.dateFrom)} TO ${formatDmy(report.dateTo)}`,
      style: 'center',
    },
  ]);
  merges.push({ startRow: r, startCol: 0, endRow: r, endCol: 5 });
  rows.push([]);
  if (report.statementParty) {
    rows.push([{ value: `A/C No. : ${report.statementParty.code}`, style: 'bold' }]);
    rows.push([{ value: `Name    : ${report.statementParty.name.toUpperCase()}`, style: 'bold' }]);
    if (report.statementParty.address) {
      rows.push([{ value: `Address : ${report.statementParty.address}`, style: 'normal' }]);
    }
    rows.push([]);
  }
  rows.push([
    { value: 'DATE', style: 'headerLeft' },
    { value: 'REFERENCE', style: 'headerLeft' },
    { value: 'DESCRIPTION', style: 'headerLeft' },
    { value: 'DEBIT', style: 'headerRight' },
    { value: 'CREDIT', style: 'headerRight' },
    { value: 'BALANCE', style: 'headerRight' },
  ]);
  rows.push([
    '',
    '',
    { value: 'BALANCE B/F', style: 'bold' },
    '',
    '',
    { value: toNum(report.statementOpening), style: 'num' },
  ]);
  for (const l of report.statementLines ?? []) {
    rows.push([
      { value: formatDmy(l.date), style: 'normal' },
      { value: l.docRef, style: 'normal' },
      { value: l.description || l.docKind, style: 'normal' },
      { value: toNumOrBlank(l.debit), style: 'num' },
      { value: toNumOrBlank(l.credit), style: 'num' },
      { value: toNum(l.balance), style: 'num' },
    ]);
  }
  rows.push([
    '',
    '',
    '',
    '',
    { value: `Total Amount (${currency})`, style: 'bold' },
    { value: toNum(report.statementClosing), style: 'numGrandTotal' },
  ]);

  return {
    name: 'Statement of Account',
    rows,
    colWidths: [13, 16, 44, 15, 15, 16],
    merges,
  };
}
