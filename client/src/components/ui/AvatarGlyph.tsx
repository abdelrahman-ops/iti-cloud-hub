'use client';

import React from 'react';
import {
  Cloud,
  Code2,
  Container,
  Cpu,
  Flame,
  Rocket,
  Shield,
  Terminal,
} from 'lucide-react';

const GLYPH_MAP: Record<
  string,
  { icon: React.ComponentType<{ className?: string }>; gradient: string }
> = {
  penguin: { icon: Terminal, gradient: 'from-sky-500 to-indigo-600' },
  cloud: { icon: Cloud, gradient: 'from-indigo-500 to-cyan-400' },
  whale: { icon: Container, gradient: 'from-cyan-500 to-blue-600' },
  terminal: { icon: Cpu, gradient: 'from-amber-500 to-orange-600' },
  rocket: { icon: Rocket, gradient: 'from-violet-500 to-fuchsia-500' },
  coffee: { icon: Flame, gradient: 'from-orange-500 to-rose-500' },
  shield: { icon: Shield, gradient: 'from-emerald-500 to-teal-600' },
  fox: { icon: Code2, gradient: 'from-rose-500 to-amber-500' },
};

/**
 * Crisp SVG Avatar badge — replaces emoji avatars for a cohesive 2030 developer aesthetic.
 */
export function AvatarGlyph({
  avatarId,
  avatarUrl,
  size = 'md',
}: {
  avatarId: string;
  avatarUrl?: string | null;
  size?: 'xs' | 'sm' | 'md' | 'lg';
}) {
  const entry = GLYPH_MAP[avatarId] ?? GLYPH_MAP.cloud;
  const Icon = entry.icon;
  const sizeClass =
    size === 'xs'
      ? 'h-5 w-5 rounded-md'
      : size === 'sm'
        ? 'h-7 w-7 rounded-lg'
        : size === 'lg'
          ? 'h-12 w-12 rounded-2xl'
          : 'h-9 w-9 rounded-xl';
  const iconClass =
    size === 'xs'
      ? 'h-3 w-3'
      : size === 'sm'
        ? 'h-3.5 w-3.5'
        : size === 'lg'
          ? 'h-6 w-6'
          : 'h-4 w-4';

  if (avatarUrl) {
    return (
      <img
        src={avatarUrl}
        alt=""
        className={`${sizeClass} object-cover shadow-sm shrink-0 border border-border`}
      />
    );
  }

  return (
    <span
      className={`${sizeClass} bg-gradient-to-br ${entry.gradient} text-white inline-flex items-center justify-center shadow-sm shrink-0`}
    >
      <Icon className={iconClass} />
    </span>
  );
}
