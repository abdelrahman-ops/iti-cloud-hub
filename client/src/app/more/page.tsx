'use client';

import React from 'react';
import Link from 'next/link';
import {
  BellRing,
  Bus,
  ChevronRight,
  Clock,
  Code2,
  Compass,
  FolderKanban,
  MessageSquare,
  RefreshCw,
  Search,
  Settings,
  Terminal,
  Trophy,
  User,
  Zap,
} from 'lucide-react';
import { useApp } from '@/components/Providers';

const LINKS = [
  { href: '/projects', title: 'Projects & Teams', desc: 'Track projects, team formation & deliverables', icon: FolderKanban, color: 'text-indigo-500 bg-indigo-500/15' },
  { href: '/essentials', title: 'ITI Essentials', desc: 'Bus booking, Grades portal & Drive links', icon: Compass, color: 'text-indigo-500 bg-indigo-500/15' },
  { href: '/leaderboard', title: 'Leaderboard', desc: 'Non-toxic cohort highlights & fairness', icon: Trophy, color: 'text-amber-500 bg-amber-500/15' },
  { href: '/challenges', title: 'Challenges', desc: 'Hands-on Linux, Docker, K8s & AWS quests', icon: Zap, color: 'text-violet-500 bg-violet-500/15' },
  { href: '/problems', title: 'Problem Workspace', desc: 'Track your personal solving progress', icon: Code2, color: 'text-emerald-500 bg-emerald-500/15' },
  { href: '/commands', title: 'Command Vault', desc: 'Copy-ready CLI snippets & cheatsheets', icon: Terminal, color: 'text-sky-500 bg-sky-500/15' },
  { href: '/exams', title: 'Exams & Deadlines', desc: 'Countdowns & personal reminders', icon: Clock, color: 'text-rose-500 bg-rose-500/15' },
  { href: '/announcements', title: 'Announcements', desc: 'Official & community updates', icon: BellRing, color: 'text-amber-500 bg-amber-500/15' },
  { href: '/community', title: 'Community', desc: 'Questions, study tips & notes', icon: MessageSquare, color: 'text-primary bg-primary-soft' },
  { href: '/bus', title: 'Bus Confirmations', desc: 'Peer notes & portal shortcut', icon: Bus, color: 'text-emerald-500 bg-emerald-500/15' },
  { href: '/search', title: 'Global Search', desc: 'Find anything across CloudHub', icon: Search, color: 'text-sky-500 bg-sky-500/15' },
  { href: '/profile', title: 'My Profile', desc: 'Persona, stats & achievements', icon: User, color: 'text-violet-500 bg-violet-500/15' },
  { href: '/settings', title: 'Settings', desc: 'Light/dark theme & preferences', icon: Settings, color: 'text-muted bg-elevated' },
];

export default function MorePage() {
  const { user } = useApp();
  const isStaff = user && (user.role === 'ADMIN' || user.role === 'MODERATOR');

  return (
    <div className="space-y-5">
      <header className="space-y-1">
        <div className="kicker">Explore CloudHub</div>
        <h1 className="font-display text-2xl font-bold tracking-tight">Everything Else</h1>
        <p className="text-sm text-muted">All tools, community spaces, and official ITI links.</p>
      </header>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
        {LINKS.map((item) => {
          const Icon = item.icon;
          return (
            <Link
              key={item.href}
              href={item.href}
              className="comfy-card p-3.5 hover:shadow-float flex items-center justify-between gap-3 transition-shadow"
            >
              <div className="flex items-center gap-3 min-w-0">
                <div className={`h-10 w-10 rounded-2xl flex items-center justify-center shrink-0 ${item.color}`}>
                  <Icon className="h-5 w-5" />
                </div>
                <div className="min-w-0">
                  <div className="text-sm font-semibold truncate">{item.title}</div>
                  <div className="text-xs text-muted truncate">{item.desc}</div>
                </div>
              </div>
              <ChevronRight className="h-4 w-4 text-muted shrink-0" />
            </Link>
          );
        })}

        {isStaff && (
          <Link
            href="/admin/sync"
            className="comfy-card border-primary/30 bg-primary-soft p-3.5 flex items-center justify-between gap-3"
          >
            <div className="flex items-center gap-3 min-w-0">
              <div className="h-10 w-10 rounded-2xl bg-primary text-white flex items-center justify-center shrink-0">
                <RefreshCw className="h-5 w-5" />
              </div>
              <div className="min-w-0">
                <div className="text-sm font-bold">Sync & Admin Console</div>
                <div className="text-xs text-muted truncate">Google sync status & logs</div>
              </div>
            </div>
            <ChevronRight className="h-4 w-4 text-primary shrink-0" />
          </Link>
        )}
      </div>
    </div>
  );
}
