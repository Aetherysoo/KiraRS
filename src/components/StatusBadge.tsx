import React from 'react';

type BadgeVariant =
  | 'DRAFT'
  | 'POSTED'
  | 'VOID'
  | 'INFO'
  | 'WARNING'
  | 'QUARANTINE'
  | 'ACTIVE'
  | 'INACTIVE';

const STYLES: Record<BadgeVariant, string> = {
  DRAFT: 'bg-amber-100 text-amber-800 border-amber-200',
  POSTED: 'bg-emerald-100 text-emerald-800 border-emerald-200',
  VOID: 'bg-slate-200 text-slate-700 border-slate-300 line-through',
  INFO: 'bg-sky-100 text-sky-800 border-sky-200',
  WARNING: 'bg-amber-100 text-amber-800 border-amber-200',
  QUARANTINE: 'bg-red-100 text-red-800 border-red-200',
  ACTIVE: 'bg-emerald-100 text-emerald-800 border-emerald-200',
  INACTIVE: 'bg-slate-100 text-slate-600 border-slate-200',
};

export const StatusBadge: React.FC<{ variant: BadgeVariant; label?: string }> = ({
  variant,
  label,
}) => {
  return (
    <span
      className={`inline-flex items-center rounded border px-1.5 py-0.5 text-[11px] font-semibold tracking-wide ${STYLES[variant]}`}
    >
      {label ?? variant}
    </span>
  );
};
