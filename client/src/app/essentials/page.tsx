'use client';

import React from 'react';
import Link from 'next/link';
import {
  ArrowUpRight,
  BellRing,
  Bus,
  CalendarDays,
  ChevronRight,
  Clock,
  Code2,
  ExternalLink,
  FolderGit2,
  GraduationCap,
  MessageSquare,
  PlayCircle,
  RefreshCw,
  ShieldCheck,
  Table2,
  Terminal,
  User,
} from 'lucide-react';
import { OFFICIAL_ITI_LINKS } from '@cloudhub/shared';
import { useApp } from '@/components/Providers';

export default function EssentialsPage() {
  const { user } = useApp();
  const isStaff = user && (user.role === 'ADMIN' || user.role === 'MODERATOR');

  return (
    <div className="space-y-8">
      <header className="space-y-1.5">
        <div className="kicker">{'// iti_essentials'}</div>
        <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight">
          Quick Access Launcher
        </h1>
        <p className="text-sm text-muted">
          Official ITI portals, live Google sources, and native CloudHub tools — zero digging through WhatsApp.
        </p>
      </header>

      {/* 1. Official ITI Portals (require ITI Login — visually distinct!) */}
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="font-mono text-xs uppercase tracking-widest text-muted">
            Official ITI Portals
          </h2>
          <span className="inline-flex items-center gap-1 text-[11px] font-mono text-amber-700 dark:text-amber-400">
            <ShieldCheck className="h-3.5 w-3.5" />
            ITI Login Required
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <a
            href={OFFICIAL_ITI_LINKS.busBooking.url}
            target="_blank"
            rel="noopener noreferrer"
            className="group relative rounded-2xl border border-amber-500/30 bg-gradient-to-br from-surface to-amber-500/10 dark:to-amber-950/20 p-5 flex flex-col justify-between gap-4 hover:border-amber-500/60 transition-all"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="h-12 w-12 rounded-2xl bg-amber-500/15 border border-amber-500/30 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
                <Bus className="h-6 w-6" />
              </div>
              <ArrowUpRight className="h-5 w-5 text-amber-600 dark:text-amber-400 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 transition-transform" />
            </div>
            <div className="space-y-1">
              <div className="font-display text-lg font-bold flex items-center gap-2">
                {OFFICIAL_ITI_LINKS.busBooking.title}
              </div>
              <p className="text-xs text-muted leading-relaxed">
                {OFFICIAL_ITI_LINKS.busBooking.description}
              </p>
            </div>
            <div className="font-mono text-[10.5px] text-amber-700 dark:text-amber-300 flex items-center gap-1.5">
              <span>schedule.iti.gov.eg</span>
              <ExternalLink className="h-3 w-3" />
            </div>
          </a>

          <a
            href={OFFICIAL_ITI_LINKS.studentPortal.url}
            target="_blank"
            rel="noopener noreferrer"
            className="group relative rounded-2xl border border-rose-500/30 bg-gradient-to-br from-surface to-rose-500/10 dark:to-rose-950/20 p-5 flex flex-col justify-between gap-4 hover:border-rose-500/60 transition-all"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="h-12 w-12 rounded-2xl bg-rose-500/15 border border-rose-500/30 text-rose-600 dark:text-rose-400 flex items-center justify-center shrink-0">
                <GraduationCap className="h-6 w-6" />
              </div>
              <ArrowUpRight className="h-5 w-5 text-rose-600 dark:text-rose-400 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 transition-transform" />
            </div>
            <div className="space-y-1">
              <div className="font-display text-lg font-bold">
                {OFFICIAL_ITI_LINKS.studentPortal.title}
              </div>
              <p className="text-xs text-muted leading-relaxed">
                Official grades, attendance & student records. Opens directly in ITI — CloudHub never asks for your ITI password.
              </p>
            </div>
            <div className="font-mono text-[10.5px] text-rose-700 dark:text-rose-300 flex items-center gap-1.5">
              <span>apps.iti.gov.eg</span>
              <ExternalLink className="h-3 w-3" />
            </div>
          </a>
        </div>
      </section>

      {/* 2. Original Google Sources */}
      <section className="space-y-3">
        <h2 className="font-mono text-xs uppercase tracking-widest text-muted">
          Synced Google Sources (Read-Only Originals)
        </h2>

        <div className="divide-y divide-border rounded-2xl border border-border bg-surface overflow-hidden">
          {[
            {
              title: OFFICIAL_ITI_LINKS.driveFolder.title,
              desc: 'Main shared Drive folder containing all track modules, labs & previous exams.',
              url: OFFICIAL_ITI_LINKS.driveFolder.url,
              host: 'drive.google.com',
              icon: FolderGit2,
              accent: 'text-sky-400',
              internalHref: '/resources',
            },
            {
              title: OFFICIAL_ITI_LINKS.weeklySchedule.title,
              desc: 'Supervisor schedule updated every Wednesday or Thursday.',
              url: OFFICIAL_ITI_LINKS.weeklySchedule.url,
              host: 'docs.google.com · gid=683809958',
              icon: CalendarDays,
              accent: 'text-emerald-400',
              internalHref: '/schedule',
            },
            {
              title: OFFICIAL_ITI_LINKS.problemsSheet.title,
              desc: 'Daily problem-solving rotation, completion matrix & video links.',
              url: OFFICIAL_ITI_LINKS.problemsSheet.url,
              host: 'docs.google.com · gid=2024562710',
              icon: Table2,
              accent: 'text-violet-400',
              internalHref: '/rotation',
            },
          ].map((item) => {
            const Icon = item.icon;
            return (
              <div
                key={item.url}
                className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-elevated/40 transition-colors"
              >
                <div className="flex items-start gap-3.5 min-w-0">
                  <div className={`h-10 w-10 rounded-xl bg-canvas border border-border flex items-center justify-center shrink-0 ${item.accent}`}>
                    <Icon className="h-5 w-5" />
                  </div>
                  <div className="min-w-0">
                    <div className="text-sm font-semibold">{item.title}</div>
                    <p className="text-xs text-muted mt-0.5">{item.desc}</p>
                    <div className="font-mono text-[10px] text-muted mt-1">{item.host}</div>
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0 pl-13 sm:pl-0">
                  <Link
                    href={item.internalHref}
                    className="h-9 px-3 rounded-xl bg-elevated hover:bg-sky-500/20 text-xs font-semibold text-foreground inline-flex items-center gap-1"
                  >
                    Open in App
                  </Link>
                  <a
                    href={item.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="h-9 px-3 rounded-xl border border-border hover:border-sky-400/40 text-xs font-medium text-muted hover:text-foreground inline-flex items-center gap-1"
                  >
                    Source <ExternalLink className="h-3 w-3" />
                  </a>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* 3. Native CloudHub Modules */}
      <section className="space-y-3">
        <h2 className="font-mono text-xs uppercase tracking-widest text-muted">
          CloudHub Modules
        </h2>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
          {[
            { href: '/rotation', title: 'Code & Explain', desc: 'Daily pair rotation & videos', icon: PlayCircle, color: 'text-sky-400' },
            { href: '/problems', title: 'Problem Workspace', desc: 'Track your personal progress', icon: Code2, color: 'text-indigo-400' },
            { href: '/commands', title: 'Command Vault', desc: 'Linux, Docker, K8s & AWS', icon: Terminal, color: 'text-cyan-400' },
            { href: '/exams', title: 'Exams & Deadlines', desc: 'Countdowns & reminders', icon: Clock, color: 'text-rose-400' },
            { href: '/announcements', title: 'Announcements', desc: 'Official & peer updates', icon: BellRing, color: 'text-amber-400' },
            { href: '/community', title: 'Community', desc: 'Q&A, tips & shared notes', icon: MessageSquare, color: 'text-emerald-400' },
            { href: '/bus', title: 'Bus Confirmations', desc: 'Peer status notes', icon: Bus, color: 'text-amber-300' },
            { href: '/profile', title: 'My Persona', desc: 'Avatar, stats & recovery', icon: User, color: 'text-violet-400' },
            ...(isStaff
              ? [{ href: '/admin/sync', title: 'Sync Console', desc: 'Google sync logs & roster', icon: RefreshCw, color: 'text-sky-300' }]
              : []),
          ].map((m) => {
            const Icon = m.icon;
            return (
              <Link
                key={m.href}
                href={m.href}
                className="rounded-xl border border-border bg-surface hover:bg-elevated p-3.5 flex items-center justify-between gap-3 transition-colors"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <Icon className={`h-5 w-5 shrink-0 ${m.color}`} />
                  <div className="min-w-0">
                    <div className="text-sm font-semibold truncate">{m.title}</div>
                    <div className="text-[11px] text-muted truncate">{m.desc}</div>
                  </div>
                </div>
                <ChevronRight className="h-4 w-4 text-muted shrink-0" />
              </Link>
            );
          })}
        </div>
      </section>
    </div>
  );
}
