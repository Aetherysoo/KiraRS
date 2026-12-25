import React from 'react';

interface KiraLogoProps {
  size?: number;
  className?: string;
}

export const KiraLogo: React.FC<KiraLogoProps> = ({ size = 28, className = '' }) => (
  <svg
    xmlns="http://www.w3.org/2000/svg"
    viewBox="0 0 128 128"
    width={size}
    height={size}
    className={`shrink-0 ${className}`}
    aria-hidden="true"
  >
    <defs>
      <linearGradient id="kirars-bg" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stopColor="#0f172a" />
        <stop offset="100%" stopColor="#1e3a8a" />
      </linearGradient>
      <linearGradient id="kirars-accent" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stopColor="#34d399" />
        <stop offset="100%" stopColor="#059669" />
      </linearGradient>
    </defs>
    <rect
      x="6"
      y="6"
      width="116"
      height="116"
      rx="26"
      fill="url(#kirars-bg)"
      stroke="#334155"
      strokeWidth="2"
    />
    <line
      x1="26"
      y1="98"
      x2="102"
      y2="98"
      stroke="#334155"
      strokeWidth="2.5"
      strokeLinecap="round"
    />
    <line
      x1="26"
      y1="104"
      x2="102"
      y2="104"
      stroke="#34d399"
      strokeWidth="2.5"
      strokeLinecap="round"
      opacity="0.85"
    />
    <rect x="30" y="28" width="14" height="58" rx="4" fill="#ffffff" />
    <path d="M46 56 L77 28 L94 28 L61 57 Z" fill="url(#kirars-accent)" />
    <path d="M55 53 L96 86 L78 86 L46 60 Z" fill="#ffffff" />
    <circle cx="94" cy="40" r="6" fill="#38bdf8" />
  </svg>
);
