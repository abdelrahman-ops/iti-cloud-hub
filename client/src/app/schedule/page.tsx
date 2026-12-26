'use client';

import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  BookOpen,
  Calendar,
  ChevronLeft,
  ChevronRight,
  Download,
  ExternalLink,
  Globe,
  GraduationCap,
  History,
  Lock,
  MapPin,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import { OFFICIAL_ITI_LINKS, getCourseColor, slugifyCourse } from '@cloudhub/shared';
import { apiFetch } from '@/lib/api';
import { useApp } from '@/components/Providers';
import { Badge, Skeleton } from '@/components/ui/Badge';
import { BottomSheet } from '@/components/ui/BottomSheet';

type ViewMode = 'week' | 'day' | 'month' | 'agenda' | 'courses';

interface OfficialScheduleEvent {
  id: string;
  externalKey: string;
  title: string;
  eventType: string;
  dayOfWeek: string;
  eventDate: string | null;
  startTime: string;
  endTime: string;
  instructor: string | null;
  location: string | null;
  notes: string | null;
  isCancelled: boolean;
}

interface CustomCalendarEvent {
  id: string;
  ownerId: string;
  ownerName: string;
  visibility: 'OFFICIAL' | 'COHORT' | 'PERSONAL';
  title: string;
  description: string | null;
  eventType: string;
  courseName: string | null;
  date: string;
  startTime: string | null;
  endTime: string | null;
  isAllDay: boolean;
  location: string | null;
  url: string | null;
}

interface TaskDueItem {
  id: string;
  title: string;
  visibility: 'COHORT' | 'PERSONAL';
  courseName: string | null;
  dueDate: string | null;
  priority: string;
  status: string;
  ownerId: string;
  ownerName: string;
}

interface UnifiedEvent {
  id: string;
  source: 'official_sheet' | 'custom';
  visibility: 'OFFICIAL' | 'COHORT' | 'PERSONAL';
  title: string;
  courseName: string;
  eventType: string;
  date: string; // YYYY-MM-DD
  startTime: string;
  endTime: string;
  isAllDay?: boolean;
  instructor?: string | null;
  location?: string | null;
  notes?: string | null;
  url?: string | null;
  ownerId?: string;
  ownerName?: string;
  isCancelled?: boolean;
}

interface ScheduleResponse {
  version: {
    id: string;
    versionNumber: number;
    weekLabel: string | null;
    changesSummary: { isInitialImport?: boolean; total?: number; added?: number; updated?: number; cancelled?: number };
    createdAt: string;
    events: OfficialScheduleEvent[];
    diffs: Array<{ id: string; externalKey: string; changeType: string; eventTitle: string }>;
  } | null;
  integration: {
    lastSyncAt?: string | null;
    lastSuccessAt: string | null;
    lastStatus: string;
    lastError: string | null;
  } | null;
  syncState?: 'IDLE' | 'SYNCING' | 'SYNCED' | 'FAILED' | 'STALE';
  isUpToDate?: boolean;
}

function toIsoDate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function getWeekStart(date: Date): Date {
  const copy = new Date(date);
  copy.setHours(0, 0, 0, 0);
  // Saturday start (Sat -> Fri)
  const diffFromSat = (copy.getDay() + 1) % 7;
  copy.setDate(copy.getDate() - diffFromSat);
  return copy;
}

function addDays(date: Date, days: number): Date {
  const copy = new Date(date);
  copy.setDate(copy.getDate() + days);
  return copy;
}

export default function SchedulePage() {
  const { user, openPersonaSheet, toast } = useApp();
  const queryClient = useQueryClient();

  const [view, setView] = useState<ViewMode>('week');
  const [cursorDate, setCursorDate] = useState<Date>(() => new Date());
  const [search, setSearch] = useState('');
  const [showCohort, setShowCohort] = useState(true);
  const [showPersonal, setShowPersonal] = useState(true);
  const [courseFilter, setCourseFilter] = useState('ALL');
  const [selectedEvent, setSelectedEvent] = useState<UnifiedEvent | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);

  // Create event form state
  const [evTitle, setEvTitle] = useState('');
  const [evVisibility, setEvVisibility] = useState<'PERSONAL' | 'COHORT' | 'OFFICIAL'>('PERSONAL');
  const [evType, setEvType] = useState('STUDY_SESSION');
  const [evCourse, setEvCourse] = useState('');
  const [evDate, setEvDate] = useState(() => toIsoDate(new Date()));
  const [evStart, setEvStart] = useState('18:00');
  const [evEnd, setEvEnd] = useState('20:00');
  const [evLocation, setEvLocation] = useState('');
  const [evUrl, setEvUrl] = useState('');
  const [evNotes, setEvNotes] = useState('');

  const scheduleQuery = useQuery({
    queryKey: ['schedule', 'current'],
    queryFn: () => apiFetch<ScheduleResponse>('/schedule/current'),
  });

  const customEventsQuery = useQuery({
    queryKey: ['events', showCohort, showPersonal],
    queryFn: () =>
      apiFetch<{ events: CustomCalendarEvent[] }>(
        `/events?includeCohort=${showCohort}&includePersonal=${showPersonal}`,
      ),
  });

  const tasksQuery = useQuery({
    queryKey: ['tasks'],
    queryFn: () => apiFetch<{ tasks: TaskDueItem[] }>('/tasks'),
  });

  const [lastSyncFeedback, setLastSyncFeedback] = useState<{
    kind: 'success' | 'error';
    text: string;
  } | null>(null);

  const syncNow = useMutation({
    mutationFn: () =>
      apiFetch<{ outcome: { message: string; changed?: boolean } }>('/schedule/sync', {
        method: 'POST',
      }),
    onSuccess: async (res) => {
      setLastSyncFeedback({ kind: 'success', text: res.outcome.message });
      toast(res.outcome.message, 'success');
      await queryClient.invalidateQueries({ queryKey: ['schedule'] });
      await queryClient.invalidateQueries({ queryKey: ['home'] });
    },
    onError: (err: Error) => {
      setLastSyncFeedback({ kind: 'error', text: err.message });
      toast(err.message, 'error');
      void queryClient.invalidateQueries({ queryKey: ['schedule'] });
    },
  });

  const createEvent = useMutation({
    mutationFn: () =>
      apiFetch('/events', {
        method: 'POST',
        json: {
          title: evTitle.trim(),
          visibility: evVisibility,
          eventType: evType,
          courseName: evCourse.trim() || null,
          date: evDate,
          startTime: evStart || null,
          endTime: evEnd || null,
          location: evLocation.trim() || null,
          url: evUrl.trim() || null,
          description: evNotes.trim() || null,
        },
      }),
    onSuccess: async () => {
      toast(
        evVisibility === 'PERSONAL' ? 'Private event added!' : 'Shared with the cohort!',
        'success',
      );
      setCreateOpen(false);
      setEvTitle('');
      setEvNotes('');
      setEvUrl('');
      await queryClient.invalidateQueries({ queryKey: ['events'] });
    },
    onError: (err: Error) => toast(err.message, 'error'),
  });

  const deleteEvent = useMutation({
    mutationFn: (id: string) => apiFetch(`/events/${id}`, { method: 'DELETE' }),
    onSuccess: async () => {
      toast('Event removed', 'info');
      setSelectedEvent(null);
      await queryClient.invalidateQueries({ queryKey: ['events'] });
    },
    onError: (err: Error) => toast(err.message, 'error'),
  });

  const allEvents = useMemo<UnifiedEvent[]>(() => {
    const list: UnifiedEvent[] = [];
    for (const ev of scheduleQuery.data?.version?.events ?? []) {
      if (!ev.eventDate || !/^\d{4}-\d{2}-\d{2}$/.test(ev.eventDate)) continue;
      list.push({
        id: ev.id,
        source: 'official_sheet',
        visibility: 'OFFICIAL',
        title: ev.title,
        courseName: ev.title,
        eventType: ev.eventType,
        date: ev.eventDate,
        startTime: ev.startTime,
        endTime: ev.endTime,
        instructor: ev.instructor,
        location: ev.location,
        notes: ev.notes,
        isCancelled: ev.isCancelled,
      });
    }
    for (const ce of customEventsQuery.data?.events ?? []) {
      list.push({
        id: ce.id,
        source: 'custom',
        visibility: ce.visibility,
        title: ce.title,
        courseName: ce.courseName ?? ce.title,
        eventType: ce.eventType,
        date: ce.date,
        startTime: ce.startTime ?? '00:00',
        endTime: ce.endTime ?? '',
        isAllDay: ce.isAllDay,
        location: ce.location,
        notes: ce.description,
        url: ce.url,
        ownerId: ce.ownerId,
        ownerName: ce.ownerName,
      });
    }
    for (const t of tasksQuery.data?.tasks ?? []) {
      if (!t.dueDate || t.status === 'CANCELLED') continue;
      if (t.visibility === 'COHORT' && !showCohort) continue;
      if (t.visibility === 'PERSONAL' && !showPersonal) continue;
      list.push({
        id: `task-${t.id}`,
        source: 'official_sheet',
        visibility: t.visibility,
        title: `Task: ${t.title}`,
        courseName: t.courseName ?? 'Tasks',
        eventType: 'DEADLINE',
        date: t.dueDate.slice(0, 10),
        startTime: '23:59',
        endTime: '',
        isAllDay: true,
        notes: `Priority: ${t.priority} · Status: ${t.status}`,
        ownerId: t.ownerId,
        ownerName: t.ownerName,
      });
    }
    return list.sort((a, b) => a.date.localeCompare(b.date) || a.startTime.localeCompare(b.startTime));
  }, [scheduleQuery.data, customEventsQuery.data, tasksQuery.data, showCohort, showPersonal]);

  const courseNames = useMemo(() => {
    const s = new Set<string>();
    for (const e of allEvents) s.add(e.courseName);
    return Array.from(s).sort();
  }, [allEvents]);

  const filteredEvents = useMemo(() => {
    const q = search.trim().toLowerCase();
    return allEvents.filter((e) => {
      if (courseFilter !== 'ALL' && e.courseName !== courseFilter) return false;
      if (q && !`${e.title} ${e.courseName} ${e.instructor ?? ''} ${e.location ?? ''}`.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [allEvents, courseFilter, search]);

  const todayIso = toIsoDate(new Date());
  const selectedIso = toIsoDate(cursorDate);
  const weekStart = getWeekStart(cursorDate);
  const weekDays = Array.from({ length: 7 }, (_, i) => addDays(weekStart, i));

  const nextThree = useMemo(
    () => allEvents.filter((e) => !e.isCancelled && e.date >= todayIso).slice(0, 3),
    [allEvents, todayIso],
  );

  // Month grid
  const monthDays = useMemo(() => {
    const y = cursorDate.getFullYear();
    const m = cursorDate.getMonth();
    const first = (new Date(y, m, 1).getDay() + 1) % 7;
    const count = new Date(y, m + 1, 0).getDate();
    const arr: Array<Date | null> = [];
    for (let i = 0; i < first; i += 1) arr.push(null);
    for (let d = 1; d <= count; d += 1) arr.push(new Date(y, m, d));
    return arr;
  }, [cursorDate]);

  const isStaff = user && (user.role === 'ADMIN' || user.role === 'MODERATOR');
  const diffs = scheduleQuery.data?.version?.diffs ?? [];
  const isInitialImport =
    scheduleQuery.data?.version?.changesSummary?.isInitialImport === true ||
    scheduleQuery.data?.version?.versionNumber === 1;
  const meaningfulDiffs = isInitialImport ? [] : diffs;

  function stepDate(direction: -1 | 1) {
    if (view === 'month') {
      const next = new Date(cursorDate);
      next.setMonth(next.getMonth() + direction);
      setCursorDate(next);
    } else if (view === 'day') {
      setCursorDate(addDays(cursorDate, direction));
    } else {
      setCursorDate(addDays(cursorDate, direction * 7));
    }
  }

  function renderEventCard(ev: UnifiedEvent, compact = false) {
    const palette = getCourseColor(ev.courseName);
    return (
      <button
        key={`${ev.source}-${ev.id}`}
        type="button"
        onClick={() => setSelectedEvent(ev)}
        className={`w-full text-left rounded-2xl border ${palette.border} ${palette.bg} ${
          compact ? 'px-2.5 py-2' : 'p-3.5'
        } transition-all hover:shadow-soft ${ev.isCancelled ? 'opacity-55 line-through' : ''}`}
      >
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <div className={`text-[10.5px] font-mono font-semibold ${palette.text}`}>
              {ev.isAllDay ? 'All day' : `${ev.startTime}${ev.endTime ? `–${ev.endTime}` : ''}`}
            </div>
            <div className={`font-semibold text-foreground truncate ${compact ? 'text-xs' : 'text-sm mt-0.5'}`}>
              {ev.title}
            </div>
          </div>
          {ev.visibility === 'PERSONAL' ? (
            <Lock className="h-3.5 w-3.5 text-muted shrink-0 mt-0.5" aria-label="Personal" />
          ) : ev.visibility === 'COHORT' ? (
            <Globe className="h-3.5 w-3.5 text-emerald-500 shrink-0 mt-0.5" aria-label="Shared Cohort" />
          ) : null}
        </div>
        {!compact && (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-muted mt-1.5">
            <span>{ev.eventType}</span>
            {ev.location && <span>· {ev.location}</span>}
            {ev.instructor && <span>· {ev.instructor}</span>}
          </div>
        )}
      </button>
    );
  }

  return (
    <div className="space-y-5">
      {/* Clean Calendar Header with Explicit Sync Status & Sync Now Action */}
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div className="space-y-1.5">
          <div className="kicker">Unified Calendar</div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight flex items-center gap-2">
            <Calendar className="h-6 w-6 text-primary" />
            Schedule
          </h1>
          {(() => {
            const rawState = syncNow.isPending
              ? 'SYNCING'
              : lastSyncFeedback?.kind === 'error'
                ? 'FAILED'
                : (scheduleQuery.data?.syncState ?? 'IDLE');
            const dotClass =
              rawState === 'SYNCING'
                ? 'bg-sky-500 animate-ping'
                : rawState === 'SYNCED'
                  ? 'bg-emerald-500'
                  : rawState === 'FAILED'
                    ? 'bg-rose-500'
                    : rawState === 'STALE'
                      ? 'bg-amber-500'
                      : 'bg-slate-400';
            const stateLabel =
              rawState === 'SYNCING'
                ? 'Syncing Google Sheet...'
                : rawState === 'SYNCED'
                  ? 'Up to date'
                  : rawState === 'FAILED'
                    ? 'Sync failed (showing last valid schedule)'
                    : rawState === 'STALE'
                      ? 'Stale data (>24h old)'
                      : 'Idle';
            const lastSuccess = scheduleQuery.data?.integration?.lastSuccessAt;

            return (
              <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
                <span className="inline-flex items-center gap-1.5 font-medium text-foreground">
                  <span className={`h-2 w-2 rounded-full ${dotClass}`} />
                  {stateLabel}
                </span>
                {lastSuccess && (
                  <>
                    <span>·</span>
                    <span>
                      Last synced{' '}
                      {new Date(lastSuccess).toLocaleString('en-US', {
                        month: 'short',
                        day: 'numeric',
                        hour: 'numeric',
                        minute: '2-digit',
                      })}
                    </span>
                  </>
                )}
                <span>·</span>
                <button
                  type="button"
                  onClick={() => setHistoryOpen(true)}
                  className="hover:text-primary font-medium inline-flex items-center gap-1"
                >
                  <History className="h-3.5 w-3.5" />
                  {meaningfulDiffs.length > 0 ? `${meaningfulDiffs.length} updates` : 'Updates'}
                </button>
                <span>·</span>
                <a
                  href={OFFICIAL_ITI_LINKS.weeklySchedule.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="hover:text-primary inline-flex items-center gap-0.5"
                >
                  Source <ExternalLink className="h-3 w-3" />
                </a>
              </div>
            );
          })()}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={syncNow.isPending || scheduleQuery.data?.syncState === 'SYNCING'}
            onClick={() => {
              if (!user) {
                openPersonaSheet();
                return;
              }
              syncNow.mutate();
            }}
            className={`h-9 px-3.5 rounded-full border text-xs font-semibold inline-flex items-center gap-1.5 transition-colors disabled:opacity-60 ${
              lastSyncFeedback?.kind === 'error' || scheduleQuery.data?.syncState === 'FAILED'
                ? 'border-rose-500/40 bg-rose-500/10 text-rose-600 dark:text-rose-300 hover:bg-rose-500/20'
                : 'border-border bg-surface hover:bg-elevated text-foreground'
            }`}
          >
            <RefreshCw className={`h-3.5 w-3.5 ${syncNow.isPending ? 'animate-spin text-primary' : ''}`} />
            {syncNow.isPending
              ? 'Syncing...'
              : lastSyncFeedback?.kind === 'error' || scheduleQuery.data?.syncState === 'FAILED'
                ? 'Retry Sync'
                : 'Sync Now'}
          </button>
          <a
            href="/api/v1/schedule/export.ics"
            className="h-9 px-3 rounded-full border border-border bg-surface hover:bg-elevated text-xs font-semibold inline-flex items-center gap-1.5"
          >
            <Download className="h-3.5 w-3.5" />
            .ICS
          </a>
          <button
            type="button"
            onClick={() => (user ? setCreateOpen(true) : openPersonaSheet())}
            className="h-9 px-4 rounded-full bg-primary hover:bg-primary-hover text-white text-xs font-semibold inline-flex items-center gap-1.5 shadow-sm"
          >
            <Plus className="h-4 w-4" />
            Add Event
          </button>
        </div>
      </header>

      {lastSyncFeedback?.kind === 'error' && (
        <div className="comfy-card border-rose-500/35 bg-rose-500/10 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="text-xs font-medium text-rose-700 dark:text-rose-300">
            {lastSyncFeedback.text}
          </div>
          <button
            type="button"
            disabled={syncNow.isPending}
            onClick={() => syncNow.mutate()}
            className="text-xs font-semibold text-rose-700 dark:text-rose-200 underline shrink-0"
          >
            Retry now
          </button>
        </div>
      )}

      {/* Only show change banner when real subsequent updates exist (NEVER 115 initial ADDED rows!) */}
      {meaningfulDiffs.length > 0 && (
        <div className="comfy-card border-amber-500/35 bg-amber-500/10 px-4 py-3 flex items-center justify-between gap-3">
          <div className="text-xs font-semibold text-amber-700 dark:text-amber-300">
            Schedule updated · {meaningfulDiffs.length} change{meaningfulDiffs.length === 1 ? '' : 's'} detected
          </div>
          <button
            type="button"
            onClick={() => setHistoryOpen(true)}
            className="text-xs font-semibold text-primary hover:underline shrink-0"
          >
            View summary →
          </button>
        </div>
      )}

      {/* Compact Controls Row: View Switcher + Prev/Today/Next */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex rounded-full bg-surface border border-border p-1 gap-0.5 overflow-x-auto no-scrollbar max-w-full">
          {(['week', 'day', 'month', 'agenda', 'courses'] as ViewMode[]).map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => setView(m)}
              className={`h-8 px-3.5 rounded-full text-xs font-semibold capitalize transition-all shrink-0 ${
                view === m ? 'bg-primary text-white shadow-sm' : 'text-muted hover:text-foreground'
              }`}
            >
              {m}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => stepDate(-1)}
            aria-label="Previous"
            className="h-8 w-8 rounded-full border border-border bg-surface hover:bg-elevated inline-flex items-center justify-center"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => setCursorDate(new Date())}
            className="h-8 px-3 rounded-full border border-border bg-surface hover:bg-elevated text-xs font-semibold"
          >
            Today
          </button>
          <button
            type="button"
            onClick={() => stepDate(1)}
            aria-label="Next"
            className="h-8 w-8 rounded-full border border-border bg-surface hover:bg-elevated inline-flex items-center justify-center"
          >
            <ChevronRight className="h-4 w-4" />
          </button>
          <span className="text-xs font-display font-bold pl-1.5">
            {cursorDate.toLocaleDateString('en-US', { month: 'long', year: 'numeric' })}
          </span>
        </div>
      </div>

      {/* Filters & Search */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative flex-1 min-w-[180px] max-w-xs">
          <Search className="h-3.5 w-3.5 text-muted absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter classes..."
            className="w-full h-9 rounded-full bg-surface border border-border pl-8 pr-3 text-xs focus:outline-none focus:border-primary"
          />
        </div>
        <select
          value={courseFilter}
          onChange={(e) => setCourseFilter(e.target.value)}
          className="h-9 rounded-full bg-surface border border-border px-3 text-xs font-medium"
        >
          <option value="ALL">All Courses</option>
          {courseNames.map((c) => (
            <option key={c} value={c}>{c}</option>
          ))}
        </select>
        <button
          type="button"
          onClick={() => setShowCohort((v) => !v)}
          className={`h-9 px-3 rounded-full border text-xs font-semibold inline-flex items-center gap-1 ${
            showCohort ? 'bg-emerald-500/15 border-emerald-500/30 text-emerald-700 dark:text-emerald-300' : 'bg-surface border-border text-muted'
          }`}
        >
          <Globe className="h-3.5 w-3.5" /> Cohort
        </button>
        {user && (
          <button
            type="button"
            onClick={() => setShowPersonal((v) => !v)}
            className={`h-9 px-3 rounded-full border text-xs font-semibold inline-flex items-center gap-1 ${
              showPersonal ? 'bg-primary-soft border-primary/30 text-primary' : 'bg-surface border-border text-muted'
            }`}
          >
            <Lock className="h-3.5 w-3.5" /> Personal
          </button>
        )}
      </div>

      {/* Main Calendar Canvas */}
      {scheduleQuery.isLoading ? (
        <Skeleton className="h-96 w-full rounded-3xl" />
      ) : view === 'week' ? (
        <div className="space-y-4">
          {/* Mobile horizontal day selector */}
          <div className="grid grid-cols-7 gap-1.5 md:hidden">
            {weekDays.map((d) => {
              const iso = toIsoDate(d);
              const hasEvents = filteredEvents.some((e) => e.date === iso);
              const active = iso === selectedIso;
              const isToday = iso === todayIso;
              return (
                <button
                  key={iso}
                  type="button"
                  onClick={() => setCursorDate(d)}
                  className={`rounded-2xl py-2.5 flex flex-col items-center gap-1 transition-all border ${
                    active
                      ? 'bg-primary text-white border-primary shadow-sm'
                      : isToday
                        ? 'bg-primary-soft text-primary border-primary/30'
                        : 'bg-surface border-border text-foreground'
                  }`}
                >
                  <span className="text-[10px] font-medium opacity-80">
                    {d.toLocaleDateString('en-US', { weekday: 'short' })}
                  </span>
                  <span className="text-sm font-bold">{d.getDate()}</span>
                  <span className={`h-1.5 w-1.5 rounded-full ${hasEvents ? (active ? 'bg-white' : 'bg-primary') : 'bg-transparent'}`} />
                </button>
              );
            })}
          </div>

          {/* Mobile Full-Week Stacked View (Sat -> Fri) */}
          <div className="md:hidden space-y-3">
            {weekDays.map((d) => {
              const iso = toIsoDate(d);
              const dayEvents = filteredEvents.filter((e) => e.date === iso);
              const isToday = iso === todayIso;
              const isSelected = iso === selectedIso;
              return (
                <div
                  key={iso}
                  className={`comfy-card p-3 space-y-2 ${
                    isToday ? 'ring-2 ring-primary/40' : isSelected ? 'border-primary/40' : ''
                  }`}
                >
                  <div className="flex items-center justify-between border-b border-border pb-1.5">
                    <span className="text-xs font-bold">
                      {d.toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric' })}
                    </span>
                    <span className="text-[11px] font-semibold text-muted">
                      {dayEvents.length} {dayEvents.length === 1 ? 'session' : 'sessions'}
                    </span>
                  </div>
                  {dayEvents.length === 0 ? (
                    <p className="text-xs text-muted py-1">Free day</p>
                  ) : (
                    <div className="space-y-1.5">
                      {dayEvents.map((ev) => renderEventCard(ev))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {/* Desktop 7-day Week Columns */}
          <div className="hidden md:grid md:grid-cols-7 gap-2.5">
            {weekDays.map((d) => {
              const iso = toIsoDate(d);
              const dayEvents = filteredEvents.filter((e) => e.date === iso);
              const isToday = iso === todayIso;
              return (
                <div
                  key={iso}
                  className={`comfy-card p-2.5 min-h-[240px] flex flex-col gap-2 ${
                    isToday ? 'ring-2 ring-primary/40' : ''
                  }`}
                >
                  <div className="flex items-center justify-between px-1 pb-1.5 border-b border-border">
                    <span className="text-[11px] font-semibold text-muted">
                      {d.toLocaleDateString('en-US', { weekday: 'short' })}
                    </span>
                    <span
                      className={`h-6 w-6 rounded-full inline-flex items-center justify-center text-xs font-bold ${
                        isToday ? 'bg-primary text-white' : 'text-foreground'
                      }`}
                    >
                      {d.getDate()}
                    </span>
                  </div>
                  <div className="space-y-1.5 flex-1">
                    {dayEvents.map((ev) => renderEventCard(ev, true))}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      ) : view === 'day' ? (
        <div className="comfy-card p-5 space-y-3">
          <h2 className="font-display font-bold text-lg">
            {cursorDate.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })}
          </h2>
          {filteredEvents.filter((e) => e.date === selectedIso).length === 0 ? (
            <p className="text-sm text-muted py-6 text-center">No events on this day.</p>
          ) : (
            <div className="space-y-2.5">
              {filteredEvents.filter((e) => e.date === selectedIso).map((ev) => renderEventCard(ev))}
            </div>
          )}
        </div>
      ) : view === 'month' ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
          <div className="lg:col-span-8 comfy-card p-3 sm:p-4">
            <div className="grid grid-cols-7 text-center text-[11px] font-semibold text-muted pb-2">
              {['Sat', 'Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri'].map((d) => (
                <div key={d}>{d}</div>
              ))}
            </div>
            <div className="grid grid-cols-7 gap-1 sm:gap-1.5">
              {monthDays.map((d, idx) => {
                if (!d) return <div key={idx} className="min-h-[68px] sm:min-h-[96px]" />;
                const iso = toIsoDate(d);
                const dayEvents = filteredEvents.filter((e) => e.date === iso);
                const isToday = iso === todayIso;
                const isSelected = iso === selectedIso;
                return (
                  <button
                    key={iso}
                    type="button"
                    onClick={() => setCursorDate(d)}
                    className={`min-h-[68px] sm:min-h-[96px] rounded-xl border p-1.5 text-left flex flex-col gap-1 transition-all overflow-hidden ${
                      isSelected
                        ? 'border-primary ring-2 ring-primary/25 bg-primary-soft'
                        : isToday
                          ? 'border-primary/50 bg-primary-soft'
                          : 'border-border bg-elevated hover:border-primary/40'
                    }`}
                  >
                    <span
                      className={`text-[11px] font-bold leading-none mb-0.5 ${
                        isToday || isSelected ? 'text-primary' : 'text-foreground'
                      }`}
                    >
                      {d.getDate()}
                    </span>
                    <div className="space-y-0.5 w-full hidden sm:block">
                      {dayEvents.slice(0, 2).map((ev) => {
                        const p = getCourseColor(ev.courseName);
                        return (
                          <div
                            key={`${ev.source}-${ev.id}`}
                            className={`text-[10px] leading-tight font-medium px-1.5 py-0.5 rounded-md truncate flex items-center gap-1 ${p.bg} ${p.text}`}
                          >
                            <span className={`h-1.5 w-1.5 rounded-full shrink-0 ${p.dot}`} />
                            <span className="truncate">{ev.title}</span>
                          </div>
                        );
                      })}
                      {dayEvents.length > 2 && (
                        <div className="text-[10px] font-semibold text-primary px-1">
                          +{dayEvents.length - 2} more
                        </div>
                      )}
                    </div>
                    <div className="flex flex-wrap gap-1 sm:hidden">
                      {dayEvents.slice(0, 3).map((ev) => (
                        <span
                          key={`${ev.source}-${ev.id}`}
                          className={`h-1.5 w-1.5 rounded-full ${getCourseColor(ev.courseName).dot}`}
                        />
                      ))}
                      {dayEvents.length > 3 && (
                        <span className="text-[9px] font-bold text-primary">+{dayEvents.length - 3}</span>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Selected Day Details Panel (updates live when clicking any date!) */}
          <div className="lg:col-span-4 comfy-card p-4 space-y-3">
            <div className="flex items-center justify-between gap-2 pb-2 border-b border-border">
              <div>
                <div className="text-[10px] font-semibold uppercase tracking-wider text-muted">
                  Selected Day
                </div>
                <div className="font-display font-bold text-base">
                  {cursorDate.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })}
                </div>
              </div>
              <Badge tone="blue">
                {filteredEvents.filter((e) => e.date === selectedIso).length} items
              </Badge>
            </div>
            {filteredEvents.filter((e) => e.date === selectedIso).length === 0 ? (
              <p className="text-xs text-muted py-4 text-center">No classes or deadlines on this date.</p>
            ) : (
              <div className="space-y-2 max-h-[380px] overflow-y-auto pr-0.5">
                {filteredEvents.filter((e) => e.date === selectedIso).map((ev) => renderEventCard(ev))}
              </div>
            )}
          </div>
        </div>
      ) : view === 'agenda' ? (
        <div className="space-y-3">
          {filteredEvents.filter((e) => e.date >= todayIso).length === 0 ? (
            <div className="comfy-card p-8 text-center text-sm text-muted">No upcoming events found.</div>
          ) : (
            filteredEvents
              .filter((e) => e.date >= todayIso)
              .slice(0, 40)
              .map((ev) => (
                <div key={`${ev.source}-${ev.id}`} className="flex gap-3 items-start">
                  <div className="w-20 shrink-0 text-right pt-2 font-mono text-xs text-muted">
                    {ev.date.slice(5)}
                  </div>
                  <div className="flex-1 min-w-0">{renderEventCard(ev)}</div>
                </div>
              ))
          )}
        </div>
      ) : (
        /* Courses Grouped View */
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
          {courseNames.map((course) => {
            const palette = getCourseColor(course);
            const sessions = filteredEvents.filter((e) => e.courseName === course);
            const upcoming = sessions.filter((e) => e.date >= todayIso).length;
            return (
              <Link
                key={course}
                href={`/courses/${slugifyCourse(course)}`}
                className="comfy-card p-5 hover:shadow-float transition-all space-y-3"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className={`h-3 w-3 rounded-full shrink-0 ${palette.dot}`} />
                    <h3 className="font-display font-bold text-base truncate">{course}</h3>
                  </div>
                  <Badge tone="blue">{sessions.length} sessions</Badge>
                </div>
                <div className="text-xs text-muted flex items-center justify-between">
                  <span>{upcoming} upcoming</span>
                  <span className="text-primary font-semibold inline-flex items-center gap-1">
                    <BookOpen className="h-3.5 w-3.5" /> Open space →
                  </span>
                </div>
              </Link>
            );
          })}
        </div>
      )}

      {/* Compact Next Up Strip */}
      {nextThree.length > 0 && (
        <section className="comfy-card p-4 space-y-2.5">
          <div className="text-xs font-semibold text-muted uppercase tracking-wider">Next Up</div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            {nextThree.map((ev) => renderEventCard(ev, true))}
          </div>
        </section>
      )}

      {/* Event Detail Sheet */}
      <BottomSheet
        open={Boolean(selectedEvent)}
        onClose={() => setSelectedEvent(null)}
        title={selectedEvent?.title ?? 'Event'}
        subtitle={
          selectedEvent
            ? `${selectedEvent.date} · ${selectedEvent.isAllDay ? 'All day' : `${selectedEvent.startTime}–${selectedEvent.endTime}`}`
            : undefined
        }
      >
        {selectedEvent && (
          <div className="space-y-4">
            <div className="flex flex-wrap gap-2">
              <Badge tone={selectedEvent.visibility === 'OFFICIAL' ? 'blue' : selectedEvent.visibility === 'COHORT' ? 'emerald' : 'slate'}>
                {selectedEvent.visibility === 'OFFICIAL' ? (
                  <>
                    <ShieldCheck className="h-3 w-3" /> Official ITI
                  </>
                ) : selectedEvent.visibility === 'COHORT' ? (
                  <>
                    <Globe className="h-3 w-3" /> Shared by {selectedEvent.ownerName}
                  </>
                ) : (
                  <>
                    <Lock className="h-3 w-3" /> Only me
                  </>
                )}
              </Badge>
              <Badge tone="cyan">{selectedEvent.eventType}</Badge>
            </div>

            {selectedEvent.location && (
              <div className="text-sm flex items-center gap-2 text-muted">
                <MapPin className="h-4 w-4 text-primary" /> {selectedEvent.location}
              </div>
            )}
            {selectedEvent.instructor && (
              <div className="text-sm flex items-center gap-2 text-muted">
                <GraduationCap className="h-4 w-4 text-emerald-500" /> {selectedEvent.instructor}
              </div>
            )}
            {selectedEvent.notes && (
              <p className="text-sm bg-elevated/60 rounded-2xl p-3.5 text-foreground/90 whitespace-pre-wrap">
                {selectedEvent.notes}
              </p>
            )}
            {selectedEvent.url && (
              <a
                href={selectedEvent.url}
                target="_blank"
                rel="noopener noreferrer"
                className="w-full h-10 rounded-full bg-primary text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5"
              >
                Open Link <ExternalLink className="h-3.5 w-3.5" />
              </a>
            )}
            {selectedEvent.source === 'custom' &&
              user &&
              (user.id === selectedEvent.ownerId || isStaff) && (
                <button
                  type="button"
                  onClick={() => deleteEvent.mutate(selectedEvent.id)}
                  className="w-full h-10 rounded-full border border-rose-500/30 text-rose-500 text-xs font-semibold inline-flex items-center justify-center gap-1.5 hover:bg-rose-500/10"
                >
                  <Trash2 className="h-3.5 w-3.5" /> Delete Event
                </button>
              )}
          </div>
        )}
      </BottomSheet>

      {/* Create Event Sheet (Clear Visibility Picker!) */}
      <BottomSheet
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Add Calendar Event"
        subtitle="Official ITI timetable entries cannot be edited by students."
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (evStart && evEnd && evEnd <= evStart) {
              toast('End time must be after start time.', 'error');
              return;
            }
            createEvent.mutate();
          }}
          className="space-y-4"
        >
          <div>
            <label className="block text-xs font-semibold mb-1.5">Who can see this?</label>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setEvVisibility('PERSONAL')}
                className={`h-11 rounded-2xl border text-xs font-semibold inline-flex items-center justify-center gap-1.5 ${
                  evVisibility === 'PERSONAL' ? 'border-primary bg-primary-soft text-primary' : 'border-border bg-elevated/40 text-muted'
                }`}
              >
                <Lock className="h-3.5 w-3.5" /> Only me
              </button>
              <button
                type="button"
                onClick={() => setEvVisibility('COHORT')}
                className={`h-11 rounded-2xl border text-xs font-semibold inline-flex items-center justify-center gap-1.5 ${
                  evVisibility === 'COHORT' ? 'border-emerald-500 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300' : 'border-border bg-elevated/40 text-muted'
                }`}
              >
                <Globe className="h-3.5 w-3.5" /> Everyone in cohort
              </button>
            </div>
          </div>

          <div>
            <label htmlFor="ev-title" className="block text-xs font-semibold mb-1.5">
              Event title <span className="text-rose-500">*</span>
            </label>
            <input
              id="ev-title"
              required
              value={evTitle}
              onChange={(e) => setEvTitle(e.target.value)}
              placeholder="Event title (e.g. Docker Study Session)"
              className="w-full h-11 rounded-2xl bg-elevated/60 border border-border px-3.5 text-sm"
            />
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label htmlFor="ev-type" className="block text-xs font-semibold mb-1.5">Type</label>
              <select id="ev-type" value={evType} onChange={(e) => setEvType(e.target.value)} className="w-full h-10 rounded-xl bg-elevated/60 border border-border px-3 text-xs">
                <option value="STUDY_SESSION">Study Session</option>
                <option value="EXAM">Exam</option>
                <option value="DEADLINE">Deadline</option>
                <option value="ASSIGNMENT">Assignment</option>
                <option value="PROJECT">Project</option>
                <option value="MEETING">Meeting</option>
                <option value="WORKSHOP">Workshop</option>
              </select>
            </div>
            <div>
              <label htmlFor="ev-course" className="block text-xs font-semibold mb-1.5">Course</label>
              <input
                id="ev-course"
                value={evCourse}
                onChange={(e) => setEvCourse(e.target.value)}
                placeholder="Course (optional)"
                className="w-full h-10 rounded-xl bg-elevated/60 border border-border px-3 text-xs"
              />
            </div>
          </div>

          <div className="grid grid-cols-3 gap-2">
            <div>
              <label htmlFor="ev-date" className="block text-xs font-semibold mb-1.5">Date</label>
              <input id="ev-date" type="date" required value={evDate} onChange={(e) => setEvDate(e.target.value)} className="w-full h-10 rounded-xl bg-elevated/60 border border-border px-2.5 text-xs" />
            </div>
            <div>
              <label htmlFor="ev-start" className="block text-xs font-semibold mb-1.5">Start</label>
              <input id="ev-start" type="time" value={evStart} onChange={(e) => setEvStart(e.target.value)} className="w-full h-10 rounded-xl bg-elevated/60 border border-border px-2.5 text-xs" />
            </div>
            <div>
              <label htmlFor="ev-end" className="block text-xs font-semibold mb-1.5">End</label>
              <input id="ev-end" type="time" value={evEnd} onChange={(e) => setEvEnd(e.target.value)} className="w-full h-10 rounded-xl bg-elevated/60 border border-border px-2.5 text-xs" />
            </div>
          </div>

          <div>
            <label htmlFor="ev-location" className="block text-xs font-semibold mb-1.5">Location / Meeting link</label>
            <input
              id="ev-location"
              value={evLocation}
              onChange={(e) => setEvLocation(e.target.value)}
              placeholder="Location or meeting link (optional)"
              className="w-full h-10 rounded-xl bg-elevated/60 border border-border px-3 text-xs"
            />
          </div>
          <div>
            <label htmlFor="ev-url" className="block text-xs font-semibold mb-1.5">Related URL</label>
            <input
              id="ev-url"
              type="url"
              value={evUrl}
              onChange={(e) => setEvUrl(e.target.value)}
              placeholder="Related URL (optional)"
              className="w-full h-10 rounded-xl bg-elevated/60 border border-border px-3 text-xs"
            />
          </div>
          <div>
            <label htmlFor="ev-notes" className="block text-xs font-semibold mb-1.5">Notes</label>
            <textarea
              id="ev-notes"
              rows={2}
              value={evNotes}
              onChange={(e) => setEvNotes(e.target.value)}
              placeholder="Notes..."
              className="w-full rounded-xl bg-elevated/60 border border-border p-3 text-xs"
            />
          </div>
          <button
            type="submit"
            disabled={createEvent.isPending}
            className="w-full h-11 rounded-full bg-primary text-white text-sm font-semibold"
          >
            {createEvent.isPending ? 'Saving...' : 'Save Event'}
          </button>
        </form>
      </BottomSheet>

      {/* Clean Grouped Update History Sheet */}
      <BottomSheet
        open={historyOpen}
        onClose={() => setHistoryOpen(false)}
        title="Schedule Sync History"
        subtitle="Initial imports are summarized cleanly without spamming 115 alerts."
      >
        <div className="space-y-3 text-sm">
          {isInitialImport ? (
            <div className="rounded-2xl bg-emerald-500/10 border border-emerald-500/25 p-4 space-y-1">
              <div className="font-semibold text-emerald-600 dark:text-emerald-300">
                Schedule imported successfully
              </div>
              <p className="text-xs text-muted">
                {scheduleQuery.data?.version?.events.length ?? 0} sessions imported from the official ITI spreadsheet. Future updates from the supervisor will appear grouped here.
              </p>
            </div>
          ) : meaningfulDiffs.length === 0 ? (
            <p className="text-xs text-muted py-4 text-center">No recent schedule modifications.</p>
          ) : (
            <div className="space-y-2">
              {meaningfulDiffs.map((d) => (
                <div key={d.id} className="rounded-xl bg-elevated/60 p-3 flex items-center justify-between gap-2 text-xs">
                  <span className="font-medium truncate">{d.eventTitle}</span>
                  <Badge tone={d.changeType === 'CANCELLED' ? 'rose' : 'amber'}>
                    {d.changeType.replace(/_/g, ' ')}
                  </Badge>
                </div>
              ))}
            </div>
          )}
        </div>
      </BottomSheet>
    </div>
  );
}
