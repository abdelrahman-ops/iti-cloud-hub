'use client';

import React from 'react';

export function ArcGauge({
  value,
  max = 100,
  label,
  sublabel,
  color = '#FF6B4A',
  size = 176,
}: {
  value: number;
  max?: number;
  label: string;
  sublabel: string;
  color?: string;
  size?: number;
}) {
  const pct = Math.max(0, Math.min(1, max > 0 ? value / max : 0));
  const stroke = 13;
  const r = (size - stroke * 2) / 2;
  const cx = size / 2;
  const cy = size / 2 + 6;
  const arcLen = Math.PI * r;
  const dashOffset = arcLen * (1 - pct);

  return (
    <div className="flex flex-col items-center">
      <svg
        width={size}
        height={size * 0.62}
        viewBox={`0 0 ${size} ${size * 0.62}`}
        className="overflow-visible"
        aria-hidden="true"
      >
        <path
          d={`M ${cx - r} ${cy} A ${r} ${r} 0 0 1 ${cx + r} ${cy}`}
          fill="none"
          stroke="var(--bg-elevated)"
          strokeWidth={stroke}
          strokeLinecap="round"
        />
        <path
          d={`M ${cx - r} ${cy} A ${r} ${r} 0 0 1 ${cx + r} ${cy}`}
          fill="none"
          stroke={color}
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={arcLen}
          strokeDashoffset={dashOffset}
          style={{ transition: 'stroke-dashoffset 600ms cubic-bezier(0.22, 1, 0.36, 1)' }}
        />
      </svg>
      <div className="-mt-12 text-center">
        <div className="text-[11px] font-medium text-muted">{sublabel}</div>
        <div className="font-display text-xl font-bold tracking-tight">{label}</div>
      </div>
    </div>
  );
}
