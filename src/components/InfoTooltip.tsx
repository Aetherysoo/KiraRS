import React, { useRef, useState } from 'react';

interface InfoTooltipProps {
  text: string;
  position?: 'top' | 'bottom' | 'right';
}

const TOOLTIP_WIDTH = 260;
const VIEWPORT_PAD = 10;

/**
 * Small `?` help badge with viewport-clamped fixed tooltip popover.
 * Never overflows window edges or triggers layout/scrollbar flicker.
 * Hidden automatically when printing (.no-print).
 */
export const InfoTooltip: React.FC<InfoTooltipProps> = ({
  text,
  position = 'bottom',
}) => {
  const btnRef = useRef<HTMLButtonElement | null>(null);
  const [coords, setCoords] = useState<{ top: number; left: number } | null>(
    null,
  );

  const show = () => {
    const el = btnRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;

    let left = rect.left + rect.width / 2 - TOOLTIP_WIDTH / 2;
    if (position === 'right') {
      left = rect.right + 8;
    }
    left = Math.max(
      VIEWPORT_PAD,
      Math.min(left, vw - TOOLTIP_WIDTH - VIEWPORT_PAD),
    );

    let top =
      position === 'top'
        ? Math.max(VIEWPORT_PAD, rect.top - 72)
        : rect.bottom + 8;
    if (top + 80 > vh) {
      top = Math.max(VIEWPORT_PAD, rect.top - 76);
    }

    setCoords({ top, left });
  };

  const hide = () => setCoords(null);

  return (
    <span className="no-print relative inline-flex items-center align-middle ml-1">
      <button
        ref={btnRef}
        type="button"
        aria-label={text}
        onMouseEnter={show}
        onMouseLeave={hide}
        onFocus={show}
        onBlur={hide}
        onClick={(e) => {
          e.stopPropagation();
          if (coords) hide();
          else show();
        }}
        className="inline-flex h-4 w-4 items-center justify-center rounded-full border border-slate-300 bg-slate-100 text-[10px] font-bold text-slate-600 hover:border-blue-400 hover:bg-blue-50 hover:text-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-400"
      >
        ?
      </button>
      {coords && (
        <span
          role="tooltip"
          style={{
            position: 'fixed',
            top: coords.top,
            left: coords.left,
            width: TOOLTIP_WIDTH,
          }}
          className="pointer-events-none z-50 rounded-md bg-slate-900 px-2.5 py-2 text-[11px] font-normal leading-snug text-slate-100 shadow-lg ring-1 ring-slate-700"
        >
          {text}
        </span>
      )}
    </span>
  );
};
