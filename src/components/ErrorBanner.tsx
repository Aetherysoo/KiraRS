import React from 'react';
import { parseIpcError } from '../api/tauri';

interface ErrorBannerProps {
  error: unknown;
  onDismiss?: () => void;
}

export const ErrorBanner: React.FC<ErrorBannerProps> = ({ error, onDismiss }) => {
  if (!error) return null;
  const parsed = parseIpcError(error);
  const fieldEntries = Object.entries(parsed.fieldErrors ?? {});

  return (
    <div
      role="alert"
      className="rounded border border-red-300 bg-red-50 px-3.5 py-2.5 text-sm text-red-900 shadow-xs"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="space-y-1">
          <div className="flex items-center gap-2 font-semibold">
            <span className="inline-block rounded bg-red-200 px-1.5 py-0.5 font-mono text-[11px] uppercase tracking-wide text-red-900">
              {parsed.code}
            </span>
            <span>{parsed.message}</span>
          </div>
          {fieldEntries.length > 0 && (
            <ul className="list-disc pl-5 text-xs text-red-800">
              {fieldEntries.map(([field, msg]) => (
                <li key={field}>
                  <span className="font-mono font-medium">{field}</span>: {msg}
                </li>
              ))}
            </ul>
          )}
        </div>
        {onDismiss && (
          <button
            type="button"
            onClick={onDismiss}
            className="rounded px-1.5 py-0.5 text-xs font-medium text-red-700 hover:bg-red-100"
          >
            Dismiss
          </button>
        )}
      </div>
    </div>
  );
};
