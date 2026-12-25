import { invoke } from '@tauri-apps/api/core';
import { open, save } from '@tauri-apps/plugin-dialog';
import type {
  Account,
  AccountInput,
  AllocationRecord,
  AllocationRequest,
  AllocationResult,
  CompanyProfile,
  CompanySession,
  CsvExportRequest,
  CsvExportResult,
  DocSequence,
  DocumentFilter,
  DocumentRecord,
  DocumentSummary,
  FiscalYear,
  ImportCommitResult,
  ImportPreview,
  IpcError,
  IsoDate,
  OpenItem,
  Party,
  PartyInput,
  ReportFilter,
  ReportResult,
  UpdateCheckResult,
  YearCloseCommitRequest,
  YearCloseCommitResult,
  YearClosePreview,
} from '../types/ipc';

export class ApiError extends Error {
  readonly code: string;
  readonly fieldErrors: Record<string, string>;

  constructor(ipc: IpcError) {
    super(ipc.message || 'An unexpected error occurred.');
    this.name = 'ApiError';
    this.code = ipc.code || 'UNKNOWN_ERROR';
    this.fieldErrors = ipc.fieldErrors ?? {};
  }
}

export function parseIpcError(err: unknown): IpcError {
  if (err instanceof ApiError) {
    return {
      code: err.code,
      message: err.message,
      fieldErrors: err.fieldErrors,
    };
  }

  if (typeof err === 'object' && err !== null) {
    const rec = err as Record<string, unknown>;
    if (typeof rec.message === 'string' && typeof rec.code === 'string') {
      return {
        code: rec.code,
        message: rec.message,
        fieldErrors:
          typeof rec.fieldErrors === 'object' && rec.fieldErrors !== null
            ? (rec.fieldErrors as Record<string, string>)
            : {},
      };
    }
    if (typeof rec.message === 'string') {
      return { code: 'ERROR', message: rec.message, fieldErrors: {} };
    }
  }

  if (typeof err === 'string') {
    try {
      const parsed = JSON.parse(err) as Partial<IpcError>;
      if (parsed && typeof parsed.message === 'string') {
        return {
          code: parsed.code ?? 'ERROR',
          message: parsed.message,
          fieldErrors: parsed.fieldErrors ?? {},
        };
      }
    } catch {
      // plain string error
    }
    return { code: 'ERROR', message: err, fieldErrors: {} };
  }

  return {
    code: 'UNKNOWN_ERROR',
    message: 'An unexpected error occurred.',
    fieldErrors: {},
  };
}

export function isTauriRuntime(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

function assertTauriRuntime(): void {
  if (!isTauriRuntime()) {
    throw new ApiError({
      code: 'NOT_TAURI_RUNTIME',
      message:
        'Desktop backend is not connected. Please launch the Tauri desktop window (run start-dev.cmd or `npm.cmd run tauri dev`) instead of opening http://localhost:1420 in a regular web browser.',
      fieldErrors: {},
    });
  }
}

async function callIpc<T>(command: string, args?: Record<string, unknown>): Promise<T> {
  assertTauriRuntime();
  try {
    return await invoke<T>(command, args);
  } catch (err) {
    throw new ApiError(parseIpcError(err));
  }
}

export interface FiscalYearInput {
  id?: number;
  label: string;
  startDate: IsoDate;
  endDate: IsoDate;
  closed?: boolean;
  retainedEarningsAccountId?: number | null;
}

export const tauriApi = {
  // Company & Session
  companyCreate(params: {
    dbPath: string;
    profile: CompanyProfile;
    fyStart: IsoDate;
    fyEnd: IsoDate;
  }): Promise<CompanySession> {
    return callIpc<CompanySession>('company_create', params);
  },

  companyOpen(params: { dbPath: string }): Promise<CompanySession> {
    return callIpc<CompanySession>('company_open', params);
  },

  companySaveProfile(params: {
    sessionId: string;
    profile: CompanyProfile;
  }): Promise<CompanyProfile> {
    return callIpc<CompanyProfile>('company_save_profile', params);
  },

  companyDelete(params: { sessionId: string }): Promise<string> {
    return callIpc<string>('company_delete', params);
  },

  // Fiscal Years
  fiscalYearList(params: { sessionId: string }): Promise<FiscalYear[]> {
    return callIpc<FiscalYear[]>('fiscal_year_list', params);
  },

  fiscalYearSave(params: {
    sessionId: string;
    input: FiscalYearInput;
  }): Promise<FiscalYear> {
    return callIpc<FiscalYear>('fiscal_year_save', params);
  },

  // Document Ref No Sequences / Templates
  docSequenceList(params: { sessionId: string }): Promise<DocSequence[]> {
    return callIpc<DocSequence[]>('doc_sequence_list', params);
  },

  docSequenceSave(params: {
    sessionId: string;
    input: DocSequence;
  }): Promise<DocSequence> {
    return callIpc<DocSequence>('doc_sequence_save', params);
  },

  // Chart of Accounts
  accountList(params: { sessionId: string }): Promise<Account[]> {
    return callIpc<Account[]>('account_list', params);
  },

  accountSave(params: {
    sessionId: string;
    input: AccountInput;
  }): Promise<Account> {
    return callIpc<Account>('account_save', params);
  },

  accountDelete(params: { sessionId: string; id: number }): Promise<void> {
    return callIpc<void>('account_delete', params);
  },

  // Parties (Customers & Suppliers)
  partyList(params: { sessionId: string }): Promise<Party[]> {
    return callIpc<Party[]>('party_list', params);
  },

  partySave(params: {
    sessionId: string;
    input: PartyInput;
  }): Promise<Party> {
    return callIpc<Party>('party_save', params);
  },

  partyDelete(params: { sessionId: string; id: number }): Promise<void> {
    return callIpc<void>('party_delete', params);
  },

  // Documents / Vouchers
  documentList(params: {
    sessionId: string;
    filter: DocumentFilter;
  }): Promise<DocumentSummary[]> {
    return callIpc<DocumentSummary[]>('document_list', params);
  },

  documentGet(params: {
    sessionId: string;
    id: number;
  }): Promise<DocumentRecord> {
    return callIpc<DocumentRecord>('document_get', params);
  },

  documentSave(params: {
    sessionId: string;
    doc: DocumentRecord;
  }): Promise<DocumentRecord> {
    return callIpc<DocumentRecord>('document_save', params);
  },

  documentPost(params: {
    sessionId: string;
    id: number;
  }): Promise<DocumentRecord> {
    return callIpc<DocumentRecord>('document_post', params);
  },

  documentReverse(params: {
    sessionId: string;
    id: number;
    reversalDate: IsoDate;
    reason: string;
  }): Promise<DocumentRecord> {
    return callIpc<DocumentRecord>('document_reverse', params);
  },

  documentDelete(params: { sessionId: string; id: number }): Promise<void> {
    return callIpc<void>('document_delete', params);
  },

  // wkacc .DBF Import
  importPreview(params: {
    sessionId: string;
    sourceDir: string;
  }): Promise<ImportPreview> {
    return callIpc<ImportPreview>('import_preview', params);
  },

  importCommit(params: {
    sessionId: string;
    sourceDir: string;
  }): Promise<ImportCommitResult> {
    return callIpc<ImportCommitResult>('import_commit', params);
  },

  // AR/AP Open Items & Knock-Off (Phase 2)
  openItemList(params: {
    sessionId: string;
    partyId?: number | null;
    side?: 'AR' | 'AP' | null;
  }): Promise<OpenItem[]> {
    return callIpc<OpenItem[]>('open_item_list', params);
  },

  allocationApply(params: {
    sessionId: string;
    req: AllocationRequest;
  }): Promise<AllocationResult> {
    return callIpc<AllocationResult>('allocation_apply', params);
  },

  allocationList(params: {
    sessionId: string;
    partyId?: number | null;
    side?: 'AR' | 'AP' | null;
  }): Promise<AllocationRecord[]> {
    return callIpc<AllocationRecord[]>('allocation_list', params);
  },

  allocationUnknock(params: {
    sessionId: string;
    allocationId: number;
  }): Promise<void> {
    return callIpc<void>('allocation_unknock', params);
  },

  // Year-End Closing (Phase 2)
  yearClosePreview(params: {
    sessionId: string;
    fiscalYearId: number;
  }): Promise<YearClosePreview> {
    return callIpc<YearClosePreview>('year_close_preview', params);
  },

  yearCloseCommit(params: {
    sessionId: string;
    req: YearCloseCommitRequest;
  }): Promise<YearCloseCommitResult> {
    return callIpc<YearCloseCommitResult>('year_close_commit', params);
  },

  // Reports
  reportRun(params: {
    sessionId: string;
    filter: ReportFilter;
  }): Promise<ReportResult> {
    return callIpc<ReportResult>('report_run', params);
  },

  // CSV Export
  csvExport(req: CsvExportRequest): Promise<CsvExportResult> {
    return callIpc<CsvExportResult>('csv_export', { req });
  },

  // Binary File Export (Excel .xlsx)
  fileWriteBytes(params: { filePath: string; bytes: number[] }): Promise<string> {
    return callIpc<string>('file_write_bytes', params);
  },

  // Online Auto-Updater (GitHub Releases)
  appGetVersion(): Promise<string> {
    return callIpc<string>('app_get_version');
  },

  appCheckUpdate(params: {
    repo: string;
    token?: string | null;
  }): Promise<UpdateCheckResult> {
    return callIpc<UpdateCheckResult>('app_check_update', params);
  },

  appInstallUpdate(params: {
    assetApiUrl: string;
    assetBrowserUrl?: string | null;
    token?: string | null;
  }): Promise<string> {
    return callIpc<string>('app_install_update', params);
  },
};

// --- Dialog Helpers ---

export async function pickDatabaseFileToOpen(): Promise<string | null> {
  assertTauriRuntime();
  const selected = await open({
    title: 'Open Company Database',
    multiple: false,
    directory: false,
    filters: [{ name: 'SQLite Database', extensions: ['db', 'sqlite', 'sqlite3'] }],
  });
  return typeof selected === 'string' ? selected : null;
}

export async function pickDatabaseFileToCreate(
  defaultName = 'company.db',
): Promise<string | null> {
  assertTauriRuntime();
  const selected = await save({
    title: 'Create New Company Database',
    defaultPath: defaultName,
    filters: [{ name: 'SQLite Database', extensions: ['db'] }],
  });
  return typeof selected === 'string' ? selected : null;
}

export async function pickFolder(title = 'Select Folder'): Promise<string | null> {
  assertTauriRuntime();
  const selected = await open({
    title,
    multiple: false,
    directory: true,
  });
  return typeof selected === 'string' ? selected : null;
}

export async function pickCsvSavePath(
  defaultName: string,
): Promise<string | null> {
  assertTauriRuntime();
  const selected = await save({
    title: 'Export CSV',
    defaultPath: defaultName.endsWith('.csv') ? defaultName : `${defaultName}.csv`,
    filters: [{ name: 'CSV File', extensions: ['csv'] }],
  });
  return typeof selected === 'string' ? selected : null;
}

export async function pickExcelSavePath(
  defaultName: string,
): Promise<string | null> {
  assertTauriRuntime();
  const selected = await save({
    title: 'Export Excel Workbook',
    defaultPath: defaultName.endsWith('.xlsx') ? defaultName : `${defaultName}.xlsx`,
    filters: [{ name: 'Excel Workbook', extensions: ['xlsx'] }],
  });
  return typeof selected === 'string' ? selected : null;
}
