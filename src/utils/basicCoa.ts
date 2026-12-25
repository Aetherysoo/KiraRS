import { tauriApi } from '../api/tauri';
import type { Account, AccountClass, AccountInput } from '../types/ipc';

export interface BasicCoaTemplate extends Omit<AccountInput, 'id'> {}

export const CLASS_ORDER: AccountClass[] = [
  'ASSET',
  'LIABILITY',
  'EQUITY',
  'REVENUE',
  'EXPENSE',
];

export const CLASS_META: Record<
  AccountClass,
  { number: string; label: string; statementType: 'BS' | 'PL' }
> = {
  ASSET: { number: '1', label: 'ASSETS', statementType: 'BS' },
  LIABILITY: { number: '2', label: 'LIABILITIES', statementType: 'BS' },
  EQUITY: { number: '3', label: 'EQUITY', statementType: 'BS' },
  REVENUE: { number: '4', label: 'REVENUE / INCOME', statementType: 'PL' },
  EXPENSE: { number: '5', label: 'EXPENSES', statementType: 'PL' },
};

export const BASIC_COA_TEMPLATES: BasicCoaTemplate[] = [
  // Layer 1: ASSET -> Layer 2: NON-CURRENT ASSETS
  {
    code: '5100-00',
    name: 'FIXED ASSETS',
    statementType: 'BS',
    accountClass: 'ASSET',
    normalBalance: 'DR',
    groupName: 'NON-CURRENT ASSETS',
    isControlAr: false,
    isControlAp: false,
    isCashBank: false,
    openingBalance: '0.00',
    active: true,
    sortOrder: 10,
  },
  {
    code: '5110-00',
    name: 'ACCUMULATED DEPRECIATION',
    statementType: 'BS',
    accountClass: 'ASSET',
    normalBalance: 'CR',
    groupName: 'NON-CURRENT ASSETS',
    isControlAr: false,
    isControlAp: false,
    isCashBank: false,
    openingBalance: '0.00',
    active: true,
    sortOrder: 20,
  },
  // Layer 1: ASSET -> Layer 2: CURRENT ASSETS
  {
    code: '7100-00',
    name: 'TRADE DEBTORS (AR)',
    statementType: 'BS',
    accountClass: 'ASSET',
    normalBalance: 'DR',
    groupName: 'CURRENT ASSETS',
    isControlAr: true,
    isControlAp: false,
    isCashBank: false,
    openingBalance: '0.00',
    active: true,
    sortOrder: 30,
  },
  {
    code: '7130-00',
    name: 'DEPOSITS & PREPAYMENTS',
    statementType: 'BS',
    accountClass: 'ASSET',
    normalBalance: 'DR',
    groupName: 'CURRENT ASSETS',
    isControlAr: false,
    isControlAp: false,
    isCashBank: false,
    openingBalance: '0.00',
    active: true,
    sortOrder: 40,
  },
  {
    code: '7500-00',
    name: 'CASH IN HAND',
    statementType: 'BS',
    accountClass: 'ASSET',
    normalBalance: 'DR',
    groupName: 'CURRENT ASSETS',
    isControlAr: false,
    isControlAp: false,
    isCashBank: true,
    openingBalance: '0.00',
    active: true,
    sortOrder: 50,
  },
  {
    code: '7600-00',
    name: 'BANK ACCOUNT',
    statementType: 'BS',
    accountClass: 'ASSET',
    normalBalance: 'DR',
    groupName: 'CURRENT ASSETS',
    isControlAr: false,
    isControlAp: false,
    isCashBank: true,
    openingBalance: '0.00',
    active: true,
    sortOrder: 60,
  },
  // Layer 1: LIABILITY -> Layer 2: CURRENT LIABILITIES
  {
    code: '8100-00',
    name: 'TRADE PAYABLES (AP)',
    statementType: 'BS',
    accountClass: 'LIABILITY',
    normalBalance: 'CR',
    groupName: 'CURRENT LIABILITIES',
    isControlAr: false,
    isControlAp: true,
    isCashBank: false,
    openingBalance: '0.00',
    active: true,
    sortOrder: 70,
  },
  {
    code: '8200-00',
    name: 'OTHER PAYABLES & ACCRUALS',
    statementType: 'BS',
    accountClass: 'LIABILITY',
    normalBalance: 'CR',
    groupName: 'CURRENT LIABILITIES',
    isControlAr: false,
    isControlAp: false,
    isCashBank: false,
    openingBalance: '0.00',
    active: true,
    sortOrder: 80,
  },
  {
    code: '8800-00',
    name: 'PROVISION FOR TAXATION',
    statementType: 'BS',
    accountClass: 'LIABILITY',
    normalBalance: 'CR',
    groupName: 'CURRENT LIABILITIES',
    isControlAr: false,
    isControlAp: false,
    isCashBank: false,
    openingBalance: '0.00',
    active: true,
    sortOrder: 90,
  },
  // Layer 1: LIABILITY -> Layer 2: NON-CURRENT LIABILITIES
  {
    code: '8900-00',
    name: 'TERM LOAN / HIRE PURCHASE',
    statementType: 'BS',
    accountClass: 'LIABILITY',
    normalBalance: 'CR',
    groupName: 'NON-CURRENT LIABILITIES',
    isControlAr: false,
    isControlAp: false,
    isCashBank: false,
    openingBalance: '0.00',
    active: true,
    sortOrder: 100,
  },
  // Layer 1: EQUITY -> Layer 2: EQUITY
  {
    code: '9050-00',
    name: 'SHARE CAPITAL',
    statementType: 'BS',
    accountClass: 'EQUITY',
    normalBalance: 'CR',
    groupName: 'EQUITY',
    isControlAr: false,
    isControlAp: false,
    isCashBank: false,
    openingBalance: '0.00',
    active: true,
    sortOrder: 110,
  },
  {
    code: '9100-00',
    name: 'RETAINED EARNINGS (PROFIT/LOSS B/F)',
    statementType: 'BS',
    accountClass: 'EQUITY',
    normalBalance: 'CR',
    groupName: 'EQUITY',
    isControlAr: false,
    isControlAp: false,
    isCashBank: false,
    openingBalance: '0.00',
    active: true,
    sortOrder: 120,
  },
  // Layer 1: REVENUE -> Layer 2: INCOME
  {
    code: '1100-00',
    name: 'SALES REVENUE',
    statementType: 'PL',
    accountClass: 'REVENUE',
    normalBalance: 'CR',
    groupName: 'INCOME',
    isControlAr: false,
    isControlAp: false,
    isCashBank: false,
    openingBalance: '0.00',
    active: true,
    sortOrder: 130,
  },
  {
    code: '1200-00',
    name: 'OTHER INCOME',
    statementType: 'PL',
    accountClass: 'REVENUE',
    normalBalance: 'CR',
    groupName: 'INCOME',
    isControlAr: false,
    isControlAp: false,
    isCashBank: false,
    openingBalance: '0.00',
    active: true,
    sortOrder: 140,
  },
  // Layer 1: EXPENSE -> Layer 2: COST OF SALES
  {
    code: '2100-00',
    name: 'PURCHASES / COST OF SALES',
    statementType: 'PL',
    accountClass: 'EXPENSE',
    normalBalance: 'DR',
    groupName: 'COST OF SALES',
    isControlAr: false,
    isControlAp: false,
    isCashBank: false,
    openingBalance: '0.00',
    active: true,
    sortOrder: 150,
  },
  // Layer 1: EXPENSE -> Layer 2: ADMINISTRATIVE EXPENSES
  {
    code: '4100-00',
    name: 'SALARIES & WAGES',
    statementType: 'PL',
    accountClass: 'EXPENSE',
    normalBalance: 'DR',
    groupName: 'ADMINISTRATIVE EXPENSES',
    isControlAr: false,
    isControlAp: false,
    isCashBank: false,
    openingBalance: '0.00',
    active: true,
    sortOrder: 160,
  },
  {
    code: '4140-00',
    name: 'BANK CHARGES',
    statementType: 'PL',
    accountClass: 'EXPENSE',
    normalBalance: 'DR',
    groupName: 'ADMINISTRATIVE EXPENSES',
    isControlAr: false,
    isControlAp: false,
    isCashBank: false,
    openingBalance: '0.00',
    active: true,
    sortOrder: 170,
  },
  {
    code: '4200-00',
    name: 'UTILITIES & TELEPHONE',
    statementType: 'PL',
    accountClass: 'EXPENSE',
    normalBalance: 'DR',
    groupName: 'ADMINISTRATIVE EXPENSES',
    isControlAr: false,
    isControlAp: false,
    isCashBank: false,
    openingBalance: '0.00',
    active: true,
    sortOrder: 180,
  },
  {
    code: '4300-00',
    name: 'RENTAL EXPENSE',
    statementType: 'PL',
    accountClass: 'EXPENSE',
    normalBalance: 'DR',
    groupName: 'ADMINISTRATIVE EXPENSES',
    isControlAr: false,
    isControlAp: false,
    isCashBank: false,
    openingBalance: '0.00',
    active: true,
    sortOrder: 190,
  },
  {
    code: '4500-00',
    name: 'OFFICE & SUNDRY EXPENSES',
    statementType: 'PL',
    accountClass: 'EXPENSE',
    normalBalance: 'DR',
    groupName: 'ADMINISTRATIVE EXPENSES',
    isControlAr: false,
    isControlAp: false,
    isCashBank: false,
    openingBalance: '0.00',
    active: true,
    sortOrder: 200,
  },
];

/**
 * Returns the subset of BASIC_COA_TEMPLATES that are still missing from existingAccounts.
 */
export function getMissingBasicCoaTemplates(
  existingAccounts: Account[],
): BasicCoaTemplate[] {
  const existingCodes = new Set(
    existingAccounts.map((a) => a.code.trim().toUpperCase()),
  );
  const hasAr = existingAccounts.some((a) => !a.isCashBank && a.isControlAr);
  const hasAp = existingAccounts.some((a) => !a.isCashBank && a.isControlAp);

  return BASIC_COA_TEMPLATES.filter((tpl) => {
    if (existingCodes.has(tpl.code.toUpperCase())) return false;
    if (tpl.isControlAr && hasAr) return false;
    if (tpl.isControlAp && hasAp) return false;
    return true;
  });
}

/**
 * Adds any missing basic Chart of Accounts entries without modifying or duplicating
 * existing account codes or existing AR/AP control accounts.
 */
export async function seedBasicChartOfAccounts(
  sessionId: string,
  existingAccounts: Account[],
): Promise<number> {
  const missing = getMissingBasicCoaTemplates(existingAccounts);
  let added = 0;
  for (const tpl of missing) {
    await tauriApi.accountSave({
      sessionId,
      input: tpl,
    });
    added++;
  }
  return added;
}
