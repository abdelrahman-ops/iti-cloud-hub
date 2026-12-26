'use client';

import React from 'react';
import Link from 'next/link';
import { Check, Moon, Palette, ShieldCheck, Sun, User } from 'lucide-react';
import { useApp } from '@/components/Providers';

export default function SettingsPage() {
  const { theme, setTheme, user, openPersonaSheet } = useApp();

  return (
    <div className="space-y-6 max-w-2xl">
      <header className="space-y-1">
        <div className="kicker">Preferences</div>
        <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight">Settings</h1>
        <p className="text-sm text-muted">Customize how CloudHub looks and behaves on your device.</p>
      </header>

      {/* Theme Appearance Cards */}
      <section className="comfy-card p-5 space-y-4">
        <h2 className="font-display font-bold text-base flex items-center gap-2">
          <Palette className="h-4 w-4 text-primary" />
          Appearance
        </h2>
        <div className="grid grid-cols-2 gap-3">
          <button
            type="button"
            onClick={() => setTheme('light')}
            className={`rounded-2xl border-2 p-4 text-left space-y-2 transition-all ${
              theme === 'light' ? 'border-primary bg-primary-soft' : 'border-border bg-elevated/50'
            }`}
          >
            <div className="flex items-center justify-between">
              <Sun className="h-5 w-5 text-amber-500" />
              {theme === 'light' && <Check className="h-4 w-4 text-primary" />}
            </div>
            <div className="text-sm font-bold">Comfy Light</div>
            <div className="text-[11px] text-muted">Airy lavender & crisp white surfaces</div>
          </button>

          <button
            type="button"
            onClick={() => setTheme('dark')}
            className={`rounded-2xl border-2 p-4 text-left space-y-2 transition-all ${
              theme === 'dark' ? 'border-primary bg-primary-soft' : 'border-border bg-elevated/50'
            }`}
          >
            <div className="flex items-center justify-between">
              <Moon className="h-5 w-5 text-indigo-400" />
              {theme === 'dark' && <Check className="h-4 w-4 text-primary" />}
            </div>
            <div className="text-sm font-bold">Velvet Dark</div>
            <div className="text-[11px] text-muted">Deep soft slate-indigo for late-night coding</div>
          </button>
        </div>
      </section>

      {/* Identity */}
      <section className="comfy-card p-5 space-y-3">
        <h2 className="font-display font-bold text-base flex items-center gap-2">
          <User className="h-4 w-4 text-primary" />
          Identity & Recovery
        </h2>
        {user ? (
          <div className="flex items-center justify-between gap-3">
            <div className="text-xs text-muted">
              Signed in as <strong className="text-foreground">{user.nickname}</strong> ({user.title}).
            </div>
            <Link href="/profile" className="h-9 px-3.5 rounded-full bg-elevated text-xs font-semibold inline-flex items-center">
              Edit Profile
            </Link>
          </div>
        ) : (
          <button
            type="button"
            onClick={openPersonaSheet}
            className="h-10 px-4 rounded-full bg-primary text-white text-xs font-semibold"
          >
            Create or Restore Persona
          </button>
        )}
      </section>

      {/* Connected Sources */}
      <section className="comfy-card p-5 space-y-2">
        <h2 className="font-display font-bold text-base flex items-center gap-2">
          <ShieldCheck className="h-4 w-4 text-emerald-500" />
          Privacy & ITI Portals
        </h2>
        <p className="text-xs text-muted leading-relaxed">
          CloudHub never collects your ITI password, never books buses automatically, and never modifies your supervisor&apos;s Google Sheets or Drive files.
        </p>
      </section>
    </div>
  );
}
