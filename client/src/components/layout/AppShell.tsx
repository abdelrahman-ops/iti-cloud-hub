'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  Bell,
  BookOpen,
  CalendarDays,
  Code2,
  Compass,
  FolderKanban,
  FolderOpen,
  Home,
  ListTodo,
  MessageSquare,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  PlayCircle,
  RefreshCw,
  Search,
  Settings,
  Sun,
  Terminal,
  Trophy,
  UserPlus,
  Zap,
} from 'lucide-react';
import { AvatarGlyph } from '@/components/ui/AvatarGlyph';
import { BrandMark } from '@/components/ui/BrandMark';
import { useApp } from '@/components/Providers';
import { PersonaSheet } from '@/components/auth/PersonaSheet';
import { NotificationSheet } from '@/components/notifications/NotificationSheet';

const SIDEBAR_MAIN = [
  { href: '/', label: 'Home', icon: Home },
  { href: '/schedule', label: 'Calendar', icon: CalendarDays },
  { href: '/projects', label: 'Projects & Teams', icon: FolderKanban },
  { href: '/tasks', label: 'My Tasks', icon: ListTodo },
  { href: '/rotation', label: 'Daily Grind', icon: PlayCircle },
  { href: '/arena', label: 'Problem Arena', icon: Code2 },
  { href: '/courses', label: 'Courses', icon: BookOpen },
  { href: '/problems', label: 'Problems', icon: Code2 },
  { href: '/resources', label: 'ITI Drive', icon: FolderOpen },
];

const SIDEBAR_COMMUNITY = [
  { href: '/leaderboard', label: 'Leaderboard', icon: Trophy },
  { href: '/challenges', label: 'Challenges', icon: Zap },
  { href: '/community', label: 'Community', icon: MessageSquare },
  { href: '/commands', label: 'Command Vault', icon: Terminal },
  { href: '/notifications', label: 'Notifications', icon: Bell },
  { href: '/essentials', label: 'ITI Essentials', icon: Compass },
];

const MOBILE_TABS = [
  { href: '/', label: 'Home', icon: Home },
  { href: '/schedule', label: 'Calendar', icon: CalendarDays },
  { href: '/tasks', label: 'Tasks', icon: ListTodo, featured: true },
  { href: '/projects', label: 'Projects', icon: FolderKanban },
  { href: '/more', label: 'More', icon: Compass },
];

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { user, unreadNotifications, openPersonaSheet, theme, setTheme } = useApp();
  const [notifOpen, setNotifOpen] = useState(false);
  const [searchText, setSearchText] = useState('');
  const [collapsed, setCollapsed] = useState(false);

  React.useEffect(() => {
    try {
      if (localStorage.getItem('cloudhub-sidebar-collapsed') === '1') {
        setCollapsed(true);
      }
    } catch {
      // ignore
    }
  }, []);

  function toggleSidebar() {
    setCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('cloudhub-sidebar-collapsed', next ? '1' : '0');
      } catch {
        // ignore
      }
      return next;
    });
  }

  const isStaff =
    user &&
    ['ADMIN', 'SUPERVISOR', 'TRACK_LEADER', 'MODERATOR'].includes(user.role);

  function handleSearchSubmit(e: React.FormEvent) {
    e.preventDefault();
    const q = searchText.trim();
    router.push(q ? `/search?q=${encodeURIComponent(q)}` : '/search');
  }

  return (
    <div className="min-h-dvh bg-canvas text-foreground">
      {/* Viewport-Pinned Desktop Sidebar: never scrolls off-screen, never leaves blank white space below,
          and overscroll-contain guarantees scrolling the sidebar never moves the main page! */}
      <aside
        className={`hidden lg:flex lg:flex-col lg:fixed lg:inset-y-0 lg:left-0 lg:z-40 bg-sidebar text-white border-r border-white/10 transition-[width,padding] duration-200 ${
          collapsed ? 'lg:w-[78px] p-3' : 'lg:w-64 p-4'
        }`}
      >
        {/* Pinned Brand Header */}
        <div className="shrink-0 pb-3">
          <div className={`flex items-center ${collapsed ? 'justify-center' : 'justify-between'} gap-2`}>
            <Link href="/" className="flex items-center gap-2.5 min-w-0" title="CloudHub">
              <BrandMark size={40} className="rounded-2xl shadow-lg shadow-indigo-500/30" />
              {!collapsed && (
                <div className="min-w-0">
                  <div className="font-display font-bold text-lg tracking-tight leading-none text-white truncate">
                    CloudHub
                  </div>
                  <div className="text-[11px] text-slate-400 mt-0.5 truncate">
                    Learn · Deploy · Together
                  </div>
                </div>
              )}
            </Link>
            {!collapsed && (
              <button
                type="button"
                onClick={toggleSidebar}
                aria-label="Collapse sidebar"
                title="Collapse sidebar"
                className="h-8 w-8 rounded-xl text-slate-400 hover:text-white hover:bg-white/10 inline-flex items-center justify-center shrink-0 transition-colors"
              >
                <PanelLeftClose className="h-4 w-4" />
              </button>
            )}
          </div>

          {collapsed && (
            <button
              type="button"
              onClick={toggleSidebar}
              aria-label="Expand sidebar"
              title="Expand sidebar"
              className="mt-2 w-full h-9 rounded-xl text-slate-400 hover:text-white hover:bg-white/10 inline-flex items-center justify-center transition-colors"
            >
              <PanelLeftOpen className="h-4 w-4" />
            </button>
          )}
        </div>

        {/* Independently Scrollable Navigation Region */}
        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain sidebar-scrollbar space-y-5 pr-0.5 py-1">
          {/* Primary Nav */}
          <nav className="space-y-1" aria-label="Main navigation">
            {!collapsed && (
              <div className="px-3 pb-1 text-[10px] font-semibold uppercase tracking-widest text-slate-400/80">
                Track
              </div>
            )}
            {SIDEBAR_MAIN.map((item) => {
              const Icon = item.icon;
              const active =
                item.href === '/' ? pathname === '/' : pathname.startsWith(item.href);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  title={item.label}
                  className={`flex items-center ${
                    collapsed ? 'justify-center px-0' : 'gap-3 px-3.5'
                  } py-2.5 rounded-2xl text-sm font-medium transition-all ${
                    active
                      ? 'bg-gradient-to-r from-[#5B5FEF] to-[#7478FF] text-white shadow-lg shadow-indigo-500/35'
                      : 'text-slate-300 hover:text-white hover:bg-white/10'
                  }`}
                >
                  <Icon className="h-4 w-4 shrink-0" />
                  {!collapsed && <span className="truncate">{item.label}</span>}
                </Link>
              );
            })}
          </nav>

          {/* Community Nav */}
          <nav className="space-y-1" aria-label="Community navigation">
            {!collapsed && (
              <div className="px-3 pb-1 text-[10px] font-semibold uppercase tracking-widest text-slate-400/80">
                Community
              </div>
            )}
            {SIDEBAR_COMMUNITY.map((item) => {
              const Icon = item.icon;
              const active = pathname.startsWith(item.href);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  title={item.label}
                  className={`flex items-center ${
                    collapsed ? 'justify-center px-0' : 'gap-3 px-3.5'
                  } py-2.5 rounded-2xl text-sm font-medium transition-all ${
                    active
                      ? 'bg-white/15 text-white font-semibold'
                      : 'text-slate-300 hover:text-white hover:bg-white/10'
                  }`}
                >
                  <Icon className="h-4 w-4 shrink-0" />
                  {!collapsed && <span className="truncate">{item.label}</span>}
                </Link>
              );
            })}
            {isStaff && (
              <Link
                href="/admin/sync"
                title="Sync Console"
                className={`flex items-center ${
                  collapsed ? 'justify-center px-0' : 'gap-3 px-3.5'
                } py-2.5 rounded-2xl text-sm font-medium transition-all ${
                  pathname.startsWith('/admin')
                    ? 'bg-amber-500/20 text-amber-300 font-semibold'
                    : 'text-slate-300 hover:text-white hover:bg-white/10'
                }`}
              >
                <RefreshCw className="h-4 w-4 shrink-0" />
                {!collapsed && <span className="truncate">Sync Console</span>}
              </Link>
            )}
          </nav>

          {/* Bottom-left 3D Books Inspiration Card */}
          {!collapsed && (
            <div className="rounded-2xl bg-gradient-to-b from-white/10 to-white/5 border border-white/10 p-3 text-center space-y-2 overflow-hidden">
              <div className="relative h-20 w-full rounded-xl overflow-hidden bg-[#11192E]">
                <img
                  src="/illustrations/sidebar-books.jpg"
                  alt=""
                  aria-hidden="true"
                  className="h-full w-full object-cover object-center"
                />
              </div>
              <p className="text-[11px] font-medium text-slate-200 leading-snug">
                Small steps deploy big systems!
              </p>
            </div>
          )}
        </div>

        {/* Pinned Footer Companion Card */}
        <div className="shrink-0 pt-3 border-t border-white/10 space-y-2">
          <Link
            href="/settings"
            title="Settings"
            className={`flex items-center ${
              collapsed ? 'justify-center px-0' : 'gap-3 px-3.5'
            } py-2 rounded-2xl text-sm font-medium transition-colors ${
              pathname.startsWith('/settings')
                ? 'bg-white/15 text-white font-semibold'
                : 'text-slate-300 hover:text-white hover:bg-white/10'
            }`}
          >
            <Settings className="h-4 w-4 shrink-0" />
            {!collapsed && <span>Settings</span>}
          </Link>
          {user ? (
            <Link
              href="/profile"
              title={user.nickname}
              className={`flex items-center ${
                collapsed ? 'justify-center p-1.5' : 'gap-3 p-2.5'
              } rounded-2xl transition-all ${
                pathname.startsWith('/profile')
                  ? 'bg-white/15 ring-1 ring-indigo-400/50'
                  : 'bg-white/10 hover:bg-white/15'
              }`}
            >
              <AvatarGlyph avatarId={user.avatar} size="md" />
              {!collapsed && (
                <div className="min-w-0">
                  <div className="text-sm font-semibold text-white truncate">{user.nickname}</div>
                  <div className="text-[11px] text-slate-300 truncate">{user.title}</div>
                </div>
              )}
            </Link>
          ) : (
            <button
              type="button"
              onClick={openPersonaSheet}
              title="Create Persona"
              className="w-full h-11 rounded-2xl bg-gradient-to-r from-[#5B5FEF] to-[#7478FF] hover:opacity-95 text-white text-xs font-semibold inline-flex items-center justify-center gap-2 shadow-lg shadow-indigo-500/25 transition-all"
            >
              <UserPlus className="h-4 w-4 shrink-0" />
              {!collapsed && <span>Create Persona</span>}
            </button>
          )}
        </div>
      </aside>

      {/* Main Content Wrapper (offset cleanly by fixed sidebar width on lg+) */}
      <div
        className={`min-h-dvh flex flex-col min-w-0 transition-[padding] duration-200 ${
          collapsed ? 'lg:pl-[78px]' : 'lg:pl-64'
        }`}
      >
        {/* Top Bar with Search + Segmented Light/Dark Switcher */}
        <header className="sticky top-0 z-30 h-16 glass-surface border-b border-border px-4 lg:px-7 flex items-center justify-between gap-3">
          {/* Mobile Brand */}
          <Link href="/" className="flex items-center gap-2 lg:hidden shrink-0">
            <BrandMark size={36} className="rounded-xl shadow-soft" />
            <span className="font-display font-bold text-base tracking-tight">CloudHub</span>
          </Link>

          {/* Global Search Bar */}
          <form onSubmit={handleSearchSubmit} className="hidden sm:flex flex-1 max-w-md relative">
            <Search className="h-4 w-4 text-muted absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              aria-label="Global search"
              value={searchText}
              onChange={(e) => setSearchText(e.target.value)}
              placeholder="Search schedule, problems, Drive, commands..."
              className="w-full h-10 rounded-full bg-elevated/80 border border-transparent focus:border-primary/40 focus:bg-surface pl-10 pr-4 text-xs sm:text-sm text-foreground placeholder:text-muted focus:outline-none transition-all"
            />
          </form>

          {/* Right Controls */}
          <div className="flex items-center gap-2 shrink-0">
            <Link
              href="/search"
              aria-label="Search"
              className="sm:hidden h-9 w-9 rounded-full bg-elevated inline-flex items-center justify-center text-muted hover:text-foreground"
            >
              <Search className="h-4 w-4" />
            </Link>

            {/* Segmented Light / Dark Mode Switcher */}
            <div
              className="inline-flex items-center rounded-full bg-elevated p-1 border border-border"
              role="group"
              aria-label="Theme switcher"
            >
              <button
                type="button"
                onClick={() => setTheme('light')}
                aria-label="Light mode"
                aria-pressed={theme === 'light'}
                className={`h-7 px-2.5 rounded-full text-[11px] font-semibold inline-flex items-center gap-1 transition-all ${
                  theme === 'light'
                    ? 'bg-primary text-white shadow-sm'
                    : 'text-muted hover:text-foreground'
                }`}
              >
                <Sun className="h-3.5 w-3.5" />
                <span className="hidden md:inline">Light</span>
              </button>
              <button
                type="button"
                onClick={() => setTheme('dark')}
                aria-label="Dark mode"
                aria-pressed={theme === 'dark'}
                className={`h-7 px-2.5 rounded-full text-[11px] font-semibold inline-flex items-center gap-1 transition-all ${
                  theme === 'dark'
                    ? 'bg-primary text-white shadow-sm'
                    : 'text-muted hover:text-foreground'
                }`}
              >
                <Moon className="h-3.5 w-3.5" />
                <span className="hidden md:inline">Dark</span>
              </button>
            </div>

            <button
              type="button"
              onClick={() => setNotifOpen(true)}
              aria-label="Notifications"
              className="relative h-9 w-9 rounded-full bg-elevated hover:bg-primary-soft inline-flex items-center justify-center text-muted hover:text-primary transition-colors"
            >
              <Bell className="h-4 w-4" />
              {unreadNotifications > 0 && (
                <span className="absolute -top-0.5 -right-0.5 min-w-[18px] h-[18px] px-1 rounded-full bg-rose-500 text-white text-[10px] font-bold flex items-center justify-center">
                  {unreadNotifications > 9 ? '9+' : unreadNotifications}
                </span>
              )}
            </button>

            {user ? (
              <Link
                href="/profile"
                className="h-9 pl-1.5 pr-3 rounded-full bg-elevated hover:bg-primary-soft inline-flex items-center gap-2 text-xs font-semibold transition-colors"
              >
                <AvatarGlyph avatarId={user.avatar} size="sm" />
                <span className="hidden sm:inline max-w-[96px] truncate">{user.nickname}</span>
              </Link>
            ) : (
              <button
                type="button"
                onClick={openPersonaSheet}
                className="h-9 px-3.5 rounded-full bg-primary hover:bg-primary-hover text-white text-xs font-semibold inline-flex items-center gap-1.5 shadow-sm transition-colors"
              >
                <UserPlus className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Join</span>
              </button>
            )}
          </div>
        </header>

        <main className="flex-1 w-full max-w-[1280px] mx-auto px-4 lg:px-7 pt-6 pb-28 lg:pb-12">
          {children}
        </main>
      </div>

      {/* Floating Mobile Bottom Navigation */}
      <nav
        aria-label="Mobile navigation"
        className="lg:hidden fixed bottom-0 left-0 right-0 z-40 px-3 pb-safe pointer-events-none"
      >
        <div className="pointer-events-auto mx-auto max-w-md rounded-3xl border border-border glass-surface shadow-float grid grid-cols-5 items-center h-16 px-1.5">
          {MOBILE_TABS.map((item) => {
            const Icon = item.icon;
            const active =
              item.href === '/' ? pathname === '/' : pathname.startsWith(item.href);

            if (item.featured) {
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className="flex flex-col items-center justify-center -mt-4"
                >
                  <div
                    className={`h-12 w-12 rounded-2xl flex items-center justify-center shadow-lg transition-transform active:scale-95 ${
                      active
                        ? 'bg-gradient-to-br from-[#5B5FEF] to-[#38BDF8] text-white shadow-indigo-500/35'
                        : 'bg-surface border border-border text-primary shadow-soft'
                    }`}
                  >
                    <Icon className="h-5 w-5 stroke-[2.2]" />
                  </div>
                  <span
                    className={`text-[10px] font-semibold mt-1 leading-none ${
                      active ? 'text-primary' : 'text-muted'
                    }`}
                  >
                    {item.label}
                  </span>
                </Link>
              );
            }

            return (
              <Link
                key={item.href}
                href={item.href}
                className={`flex flex-col items-center justify-center gap-1 h-12 rounded-2xl transition-colors ${
                  active ? 'text-primary' : 'text-muted hover:text-foreground'
                }`}
              >
                <Icon className={`h-5 w-5 ${active ? 'stroke-[2.3]' : ''}`} />
                <span className="text-[10px] font-medium leading-none">{item.label}</span>
              </Link>
            );
          })}
        </div>
      </nav>

      <PersonaSheet />
      <NotificationSheet open={notifOpen} onClose={() => setNotifOpen(false)} />
    </div>
  );
}
