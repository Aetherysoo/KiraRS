import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { Account, Party } from '../types/ipc';

interface ComboboxOption {
  value: string;
  label: string;
  group: string;
  searchText: string;
  badge?: string;
  badgeClass?: string;
}

interface AccountPartyComboboxProps {
  value: string;
  accounts: Account[];
  customers: Party[];
  suppliers: Party[];
  disabled?: boolean;
  onChange: (value: string) => void;
}

export const AccountPartyCombobox: React.FC<AccountPartyComboboxProps> = ({
  value,
  accounts,
  customers,
  suppliers,
  disabled = false,
  onChange,
}) => {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [tabPreviewLabel, setTabPreviewLabel] = useState<string | null>(null);
  const [highlightIdx, setHighlightIdx] = useState(0);
  const [coords, setCoords] = useState<{ top: number; left: number; width: number }>({
    top: 0,
    left: 0,
    width: 320,
  });

  const inputRef = useRef<HTMLInputElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const itemRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const options = useMemo<ComboboxOption[]>(() => {
    const list: ComboboxOption[] = [];
    for (const a of accounts) {
      const label = `${a.code} — ${a.name}${!a.active ? ' (Inactive)' : ''}`;
      let badge: string | undefined;
      let badgeClass: string | undefined;
      if (a.isCashBank) {
        badge = 'BANK/CASH';
        badgeClass = 'bg-blue-100 text-blue-800';
      } else if (a.isControlAr) {
        badge = 'AR';
        badgeClass = 'bg-purple-100 text-purple-800';
      } else if (a.isControlAp) {
        badge = 'AP';
        badgeClass = 'bg-orange-100 text-orange-800';
      }
      list.push({
        value: `acct:${a.id}`,
        label,
        group: 'Chart of Accounts',
        searchText: `${a.code} ${a.name} ${a.groupName} ${a.accountClass}`.toLowerCase(),
        badge,
        badgeClass,
      });
    }
    for (const c of customers) {
      list.push({
        value: `party:${c.id}`,
        label: `[Customer] ${c.code} — ${c.name}`,
        group: 'Customers (Debtors)',
        searchText: `customer debtor ${c.code} ${c.name}`.toLowerCase(),
        badge: 'CUS',
        badgeClass: 'bg-purple-100 text-purple-800',
      });
    }
    for (const s of suppliers) {
      list.push({
        value: `party:${s.id}`,
        label: `[Supplier] ${s.code} — ${s.name}`,
        group: 'Suppliers (Creditors)',
        searchText: `supplier creditor ${s.code} ${s.name}`.toLowerCase(),
        badge: 'SUP',
        badgeClass: 'bg-orange-100 text-orange-800',
      });
    }
    return list;
  }, [accounts, customers, suppliers]);

  const selectedOption = useMemo(
    () => options.find((o) => o.value === value) ?? null,
    [options, value],
  );

  const filtered = useMemo(() => {
    const terms = query
      .trim()
      .toLowerCase()
      .split(/\s+/)
      .filter(Boolean);
    if (terms.length === 0) return options;
    return options.filter((opt) => terms.every((t) => opt.searchText.includes(t)));
  }, [options, query]);

  useEffect(() => {
    setHighlightIdx(0);
    setTabPreviewLabel(null);
  }, [query, open]);

  useEffect(() => {
    if (!open) return;
    itemRefs.current[highlightIdx]?.scrollIntoView({ block: 'nearest' });
  }, [highlightIdx, open]);

  const updatePosition = () => {
    const rect = inputRef.current?.getBoundingClientRect();
    if (!rect) return;
    const menuHeight = 260;
    const openUp = rect.bottom + menuHeight + 8 > window.innerHeight;
    setCoords({
      top: openUp ? Math.max(8, rect.top - menuHeight - 4) : rect.bottom + 2,
      left: Math.max(8, rect.left),
      width: Math.max(rect.width, 320),
    });
  };

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent) => {
      if (
        menuRef.current?.contains(e.target as Node) ||
        inputRef.current?.contains(e.target as Node)
      ) {
        return;
      }
      setOpen(false);
      setQuery('');
    };
    const onScroll = (e: Event) => {
      if (menuRef.current?.contains(e.target as Node)) return;
      updatePosition();
    };
    document.addEventListener('mousedown', onPointerDown);
    window.addEventListener('scroll', onScroll, true);
    window.addEventListener('resize', updatePosition);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('resize', updatePosition);
    };
  }, [open]);

  const handleSelect = (opt: ComboboxOption) => {
    onChange(opt.value);
    setOpen(false);
    setQuery('');
    setTabPreviewLabel(null);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (!open && (e.key === 'ArrowDown' || e.key === 'Enter')) {
      updatePosition();
      setOpen(true);
      return;
    }
    if (!open) return;

    if (e.key === 'ArrowDown' || (e.key === 'Tab' && !e.shiftKey)) {
      if (filtered.length > 0) {
        e.preventDefault();
        const cur = filtered[highlightIdx];
        const nextIdx =
          cur && value !== cur.value
            ? highlightIdx
            : (highlightIdx + 1) % filtered.length;
        const chosen = filtered[nextIdx];
        setHighlightIdx(nextIdx);
        setTabPreviewLabel(chosen.label);
        onChange(chosen.value);
      }
    } else if (e.key === 'ArrowUp' || (e.key === 'Tab' && e.shiftKey)) {
      if (filtered.length > 0) {
        e.preventDefault();
        const nextIdx = (highlightIdx - 1 + filtered.length) % filtered.length;
        const chosen = filtered[nextIdx];
        setHighlightIdx(nextIdx);
        setTabPreviewLabel(chosen.label);
        onChange(chosen.value);
      }
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (filtered[highlightIdx]) {
        handleSelect(filtered[highlightIdx]);
      }
    } else if (e.key === 'Escape') {
      e.preventDefault();
      setOpen(false);
      setQuery('');
      setTabPreviewLabel(null);
      inputRef.current?.blur();
    }
  };

  // Group filtered items while preserving flat index for keyboard highlight
  const grouped = useMemo(() => {
    const groups: { name: string; items: { opt: ComboboxOption; flatIdx: number }[] }[] = [];
    const byName = new Map<string, { opt: ComboboxOption; flatIdx: number }[]>();
    filtered.forEach((opt, flatIdx) => {
      let arr = byName.get(opt.group);
      if (!arr) {
        arr = [];
        byName.set(opt.group, arr);
        groups.push({ name: opt.group, items: arr });
      }
      arr.push({ opt, flatIdx });
    });
    return groups;
  }, [filtered]);

  return (
    <div className="relative">
      <div className="relative flex items-center">
        <input
          ref={inputRef}
          type="text"
          disabled={disabled}
          value={open ? (tabPreviewLabel ?? query) : selectedOption?.label ?? ''}
          placeholder={
            open
              ? 'Type code or name to filter...'
              : 'Type or click to select Account / Customer / Supplier...'
          }
          onFocus={() => {
            if (disabled) return;
            updatePosition();
            setQuery('');
            setTabPreviewLabel(null);
            setOpen(true);
          }}
          onClick={() => {
            if (disabled || open) return;
            updatePosition();
            setQuery('');
            setTabPreviewLabel(null);
            setOpen(true);
          }}
          onChange={(e) => {
            if (!open) {
              updatePosition();
              setOpen(true);
            }
            setTabPreviewLabel(null);
            setQuery(e.target.value);
          }}
          onKeyDown={handleKeyDown}
          className="w-full rounded border border-slate-300 pl-2 pr-7 py-1 text-xs bg-white focus:border-blue-500 focus:outline-none disabled:bg-slate-100"
        />
        {!disabled && (
          <button
            type="button"
            tabIndex={-1}
            onMouseDown={(e) => {
              e.preventDefault();
              if (open) {
                setOpen(false);
                setQuery('');
              } else {
                updatePosition();
                setQuery('');
                setOpen(true);
                inputRef.current?.focus();
              }
            }}
            className="absolute right-1.5 text-slate-400 hover:text-slate-700 text-[10px] px-0.5"
            aria-label="Toggle list"
          >
            {open ? '▴' : '▾'}
          </button>
        )}
      </div>

      {open && !disabled && (
        <div
          ref={menuRef}
          style={{ top: coords.top, left: coords.left, width: coords.width }}
          className="fixed z-50 max-h-64 overflow-y-auto rounded-md border border-slate-300 bg-white shadow-lg text-xs"
        >
          {grouped.length === 0 ? (
            <div className="px-3 py-3 text-center text-slate-400">
              No matching account, customer, or supplier.
            </div>
          ) : (
            grouped.map((g) => (
              <div key={g.name}>
                <div className="sticky top-0 bg-slate-100 px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-slate-600 border-b border-slate-200">
                  {g.name}
                </div>
                {g.items.map(({ opt, flatIdx }) => {
                  const isSelected = opt.value === value;
                  const isHighlighted = flatIdx === highlightIdx;
                  return (
                    <button
                      key={opt.value}
                      ref={(el) => {
                        itemRefs.current[flatIdx] = el;
                      }}
                      type="button"
                      onMouseEnter={() => setHighlightIdx(flatIdx)}
                      onMouseDown={(e) => {
                        e.preventDefault();
                        handleSelect(opt);
                      }}
                      className={`w-full px-2.5 py-1.5 text-left flex items-center justify-between gap-2 ${
                        isHighlighted
                          ? 'bg-blue-600 text-white'
                          : isSelected
                            ? 'bg-blue-50 text-blue-900 font-semibold'
                            : 'text-slate-800 hover:bg-slate-50'
                      }`}
                    >
                      <span className="truncate">{opt.label}</span>
                      {opt.badge && (
                        <span
                          className={`shrink-0 rounded px-1.5 py-0.5 text-[9px] font-bold ${
                            isHighlighted
                              ? 'bg-white/20 text-white'
                              : opt.badgeClass ?? 'bg-slate-100 text-slate-700'
                          }`}
                        >
                          {opt.badge}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
};
