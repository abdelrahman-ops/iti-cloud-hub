'use client';

import React from 'react';

export function BrandMark({
  size = 40,
  className = '',
}: {
  size?: number;
  className?: string;
}) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 128 128"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={`shrink-0 ${className}`}
      aria-hidden="true"
    >
      <defs>
        <linearGradient id="ch-bg" x1="12" y1="8" x2="116" y2="120" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#312E81" />
          <stop offset="0.52" stopColor="#4F46E5" />
          <stop offset="1" stopColor="#0EA5E9" />
        </linearGradient>
        <linearGradient id="ch-cloud" x1="28" y1="30" x2="102" y2="92" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#FFFFFF" />
          <stop offset="1" stopColor="#DBEAFE" />
        </linearGradient>
      </defs>
      <rect width="128" height="128" rx="30" fill="url(#ch-bg)" />
      <rect
        x="4"
        y="4"
        width="120"
        height="120"
        rx="26"
        stroke="#FFFFFF"
        strokeOpacity="0.18"
        strokeWidth="2"
      />
      <path
        d="M39 89H90.5C100.717 89 109 80.717 109 70.5C109 61.07 101.948 53.285 92.828 52.14C89.51 39.41 77.943 30 64.167 30C47.782 30 34.5 43.282 34.5 59.667C34.5 60.15 34.512 60.63 34.535 61.108C25.676 63.24 19 71.212 19 80.75C19 85.306 22.694 89 27.25 89H39Z"
        fill="url(#ch-cloud)"
      />
      <path
        d="M47 62L57 70L47 78"
        stroke="#1E1B4B"
        strokeWidth="6.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <line
        x1="64"
        y1="78"
        x2="81"
        y2="78"
        stroke="#4F46E5"
        strokeWidth="6.5"
        strokeLinecap="round"
      />
      <circle cx="96" cy="34" r="6" fill="#38BDF8" stroke="#FFFFFF" strokeWidth="2.5" />
    </svg>
  );
}
