import type { DecimalString, DocumentKind } from '../types/ipc';

/**
 * Parse a decimal string (e.g. "1234.56", "-50.00") into integer cents.
 * Avoids floating-point drift in live DR/CR balance checks.
 */
export function decimalToCents(value: DecimalString | number | null | undefined): number {
  if (value === null || value === undefined) return 0;
  const raw = String(value).replace(/,/g, '').trim();
  if (!raw) return 0;
  const negative = raw.startsWith('-');
  const unsigned = negative || raw.startsWith('+') ? raw.slice(1) : raw;
  const [wholePart = '0', fracPart = ''] = unsigned.split('.');
  const whole = Number.parseInt(wholePart || '0', 10);
  if (Number.isNaN(whole)) return 0;
  const paddedFrac = (fracPart + '00').slice(0, 2);
  const frac = Number.parseInt(paddedFrac, 10);
  if (Number.isNaN(frac)) return 0;
  const cents = whole * 100 + frac;
  return negative ? -cents : cents;
}

export function centsToDecimal(cents: number): DecimalString {
  const sign = cents < 0 ? '-' : '';
  const abs = Math.abs(Math.round(cents));
  const whole = Math.floor(abs / 100);
  const frac = String(abs % 100).padStart(2, '0');
  return `${sign}${whole}.${frac}`;
}

export function formatMoney(
  value: DecimalString | number | null | undefined,
  options?: { blankZero?: boolean },
): string {
  const cents = decimalToCents(value);
  if (options?.blankZero && cents === 0) return '';
  const sign = cents < 0 ? '-' : '';
  const abs = Math.abs(cents);
  const whole = Math.floor(abs / 100);
  const frac = String(abs % 100).padStart(2, '0');
  const formattedWhole = whole.toLocaleString('en-US');
  return `${sign}${formattedWhole}.${frac}`;
}

export function normalizeDecimalInput(raw: string): DecimalString {
  const cleaned = raw.replace(/[^0-9.-]/g, '');
  if (!cleaned || cleaned === '-' || cleaned === '.') return '0.00';
  return centsToDecimal(decimalToCents(cleaned));
}

export function sumDecimals(values: Array<DecimalString | undefined | null>): DecimalString {
  let totalCents = 0;
  for (const v of values) {
    totalCents += decimalToCents(v);
  }
  return centsToDecimal(totalCents);
}

export function todayIsoDate(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function addDaysIsoDate(isoDate: string, days: number): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return isoDate;
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return dt.toISOString().slice(0, 10);
}

export const VOUCHER_KIND_LABELS: Record<DocumentKind, string> = {
  JV: 'Journal Voucher',
  PV: 'Payment Voucher',
  RV: 'Receiving Voucher',
  CB: 'Cashbook',
  BF: 'Brought Forward',
  SINV: 'Sales Invoice',
  PINV: 'Purchase Invoice',
  SDN: 'Sales Debit Note',
  SCN: 'Sales Credit Note',
  PDN: 'Purchase Debit Note',
  PCN: 'Purchase Credit Note',
};
