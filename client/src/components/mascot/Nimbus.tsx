import React from 'react';

export type NimbusMood = 'wave' | 'radar' | 'celebrate' | 'search' | 'alert';

export function Nimbus({
  mood = 'wave',
  size = 56,
  className = '',
}: {
  mood?: NimbusMood;
  size?: number;
  className?: string;
}) {
  const accentColor =
    mood === 'alert'
      ? '#F59E0B'
      : mood === 'celebrate'
        ? '#10B981'
        : '#22D3EE';

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 80 80"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      <defs>
        <linearGradient id="nimbusBody" x1="12" y1="14" x2="68" y2="68" gradientUnits="userSpaceOnUse">
          <stop stopColor="#3B82F6" />
          <stop offset="1" stopColor="#1D4ED8" />
        </linearGradient>
      </defs>
      {/* Cloud halo */}
      <path
        d="M22 58H58C64.627 58 70 52.627 70 46C70 40.075 65.706 35.154 60.059 34.178C58.292 24.426 49.76 17 39.5 17C29.406 17 20.99 24.19 19.046 33.722C13.895 34.93 10 39.555 10 45.1C10 52.224 15.373 58 22 58Z"
        fill="url(#nimbusBody)"
        stroke="#60A5FA"
        strokeWidth="2"
      />
      {/* Penguin/Developer visor */}
      <rect x="24" y="33" width="32" height="15" rx="7.5" fill="#070B14" stroke={accentColor} strokeWidth="1.8" />
      {/* Eyes */}
      {mood === 'celebrate' ? (
        <>
          <path d="M31 41C32.5 38.5 35.5 38.5 37 41" stroke={accentColor} strokeWidth="2.4" strokeLinecap="round" />
          <path d="M43 41C44.5 38.5 47.5 38.5 49 41" stroke={accentColor} strokeWidth="2.4" strokeLinecap="round" />
        </>
      ) : (
        <>
          <circle cx="34" cy="40.5" r="2.6" fill={accentColor} />
          <circle cx="46" cy="40.5" r="2.6" fill={accentColor} />
        </>
      )}
      {/* Antenna / Radar ping */}
      <line x1="40" y1="17" x2="40" y2="9" stroke={accentColor} strokeWidth="2" strokeLinecap="round" />
      <circle cx="40" cy="8" r="3" fill={accentColor} />
      {mood === 'radar' && (
        <circle cx="40" cy="8" r="6" stroke={accentColor} strokeOpacity="0.45" strokeWidth="1.5" />
      )}
      {/* Subtle beak */}
      <path d="M37 49L40 53L43 49H37Z" fill="#F59E0B" />
    </svg>
  );
}
