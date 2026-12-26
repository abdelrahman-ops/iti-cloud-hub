'use client';

import React, { useMemo } from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import {
  ArrowRight,
  ArrowUpRight,
  BookOpen,
  Bus,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Code2,
  FolderOpen,
  GraduationCap,
  MapPin,
  PlayCircle,
  Sparkles,
  Terminal,
  Trophy,
  Zap,
} from 'lucide-react';
import { COMMUNITY_LINES, OFFICIAL_ITI_LINKS, getCourseColor } from '@cloudhub/shared';
import { apiFetch } from '@/lib/api';
import { useApp } from '@/components/Providers';
import { ProgressRing } from '@/components/ui/ProgressRing';
import { ArcGauge } from '@/components/ui/ArcGauge';
import { CourseBannerArt } from '@/components/ui/CourseArt';
import { Badge, Skeleton } from '@/components/ui/Badge';
import { AvatarGlyph } from '@/components/ui/AvatarGlyph';

interface HomeData {
  todayName: string;
  scheduleVersion: {
    id: string;
    versionNumber: number;
    weekLabel: string | null;
  } | null;
  todayEvents: Array<{
    id: string;
    title: string;
    eventType: string;
    startTime: string;
    endTime: string;
    location: string | null;
    instructor: string | null;
  }>;
  nextClass: {
    id: string;
    title: string;
    eventType: string;
    dayOfWeek: string;
    eventDate: string | null;
    startTime: string;
    endTime: string;
    instructor: string | null;
    location: string | null;
  } | null;
  totalProblems: number;
  personalProgress: {
    totalProblems: number;
    completedTotal: number;
    inProgress: number;
  } | null;
}

interface RotationPreview {
  todayAssignment: {
    dateLabel: string | null;
    date: string;
    slots: Array<{ id: string; member: { displayName: string; avatar: string } }>;
    videoSubmissions: Array<{ id: string }>;
  } | null;
  recent: Array<{
    dateLabel: string | null;
    date: string;
    slots: Array<{ id: string; member: { displayName: string; avatar: string } }>;
    videoSubmissions: Array<{ id: string }>;
  }>;
  summary: {
    totalCompleted: number;
    totalVideos: number;
    activeMembers: number;
  };
}

interface CourseSummary {
  name: string;
  slug: string;
  sessionCount: number;
  artifactCount: number;
  nextDate: string | null;
}

function MiniMonthCalendar() {
  const now = new Date();
  const year = now.getFullYear();
  const month = now.getMonth();
  const today = now.getDate();
  const monthLabel = now.toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
  const firstDay = new Date(year, month, 1).getDay();
  const daysInMonth = new Date(year, month + 1, 0).getDate();

  const cells = useMemo(() => {
    const arr: Array<number | null> = [];
    for (let i = 0; i < firstDay; i += 1) arr.push(null);
    for (let d = 1; d <= daysInMonth; d += 1) arr.push(d);
    return arr;
  }, [firstDay, daysInMonth]);

  return (
    <div className="comfy-card p-5 space-y-3.5">
      <div className="flex items-center justify-between">
        <span className="font-display font-bold text-sm">{monthLabel}</span>
        <div className="flex items-center gap-1 text-muted">
          <Link
            href="/schedule"
            aria-label="Previous month in schedule"
            className="h-7 w-7 rounded-full hover:bg-elevated inline-flex items-center justify-center transition-colors"
          >
            <ChevronLeft className="h-4 w-4" />
          </Link>
          <Link
            href="/schedule"
            aria-label="Next month in schedule"
            className="h-7 w-7 rounded-full hover:bg-elevated inline-flex items-center justify-center transition-colors"
          >
            <ChevronRight className="h-4 w-4" />
          </Link>
        </div>
      </div>

      <div className="grid grid-cols-7 text-center text-[10px] font-semibold text-muted uppercase">
        {['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'].map((d) => (
          <div key={d} className="py-1">
            {d}
          </div>
        ))}
      </div>

      <div className="grid grid-cols-7 gap-y-1 text-center text-xs">
        {cells.map((day, idx) => (
          <div key={idx} className="flex items-center justify-center">
            {day === null ? (
              <span className="h-7 w-7" />
            ) : (
              <Link
                href="/schedule"
                className={`h-7 w-7 rounded-full inline-flex items-center justify-center font-medium transition-all ${
                  day === today
                    ? 'bg-gradient-to-br from-[#5B5FEF] to-[#7478FF] text-white font-bold shadow-md shadow-indigo-500/35'
                    : 'text-foreground hover:bg-elevated'
                }`}
              >
                {day}
              </Link>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

export default function HomePage() {
  const { user, openPersonaSheet } = useApp();

  const homeQuery = useQuery({
    queryKey: ['home'],
    queryFn: () => apiFetch<HomeData>('/home'),
  });

  const rotationQuery = useQuery({
    queryKey: ['rotation', 'today'],
    queryFn: () => apiFetch<RotationPreview>('/rotation/today'),
  });

  const coursesQuery = useQuery({
    queryKey: ['courses'],
    queryFn: () => apiFetch<{ courses: CourseSummary[] }>('/courses'),
  });

  const quip = COMMUNITY_LINES[new Date().getDate() % COMMUNITY_LINES.length];
  const data = homeQuery.data;
  const featuredPair = rotationQuery.data?.todayAssignment ?? rotationQuery.data?.recent[0] ?? null;
  const topCourses = (coursesQuery.data?.courses ?? []).slice(0, 4);
  const maxSessions = Math.max(1, ...topCourses.map((c) => c.sessionCount));
  const timelineEvents = (data?.todayEvents ?? []).slice(0, 4);

  const progressPct =
    data?.personalProgress && data.personalProgress.totalProblems > 0
      ? Math.round((data.personalProgress.completedTotal / data.personalProgress.totalProblems) * 100)
      : 0;

  if (homeQuery.isLoading) {
    return (
      <div className="space-y-5">
        <Skeleton className="h-48 w-full rounded-3xl" />
        <div className="grid grid-cols-3 gap-3">
          <Skeleton className="h-24 rounded-2xl" />
          <Skeleton className="h-24 rounded-2xl" />
          <Skeleton className="h-24 rounded-2xl" />
        </div>
        <Skeleton className="h-56 w-full rounded-3xl" />
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
      {/* Main Art-Directed Companion Feed */}
      <div className="xl:col-span-8 space-y-7">
        {/* 1. Illustrated Hero Banner (inspired by EduSphere & Learnthru) */}
        <section className="relative overflow-hidden rounded-[28px] bg-[#E8EEFF] dark:bg-gradient-to-br dark:from-[#1A2448] dark:via-[#151E36] dark:to-[#11192E] border border-indigo-200/60 dark:border-indigo-500/20 shadow-soft">
          <div className="grid grid-cols-1 md:grid-cols-12 items-center">
            <div className="md:col-span-7 p-6 sm:p-8 space-y-3 z-10">
              <div className="inline-flex items-center gap-1.5 rounded-full bg-white/85 dark:bg-white/10 border border-indigo-200/70 dark:border-white/15 px-3 py-1 text-[11px] font-semibold text-primary dark:text-sky-300 shadow-sm backdrop-blur-sm">
                <Sparkles className="h-3.5 w-3.5" />
                <span>{data?.todayName ?? 'ITI Cloud'} · Track Command Center</span>
              </div>
              <h1 className="font-display text-3xl sm:text-[34px] font-bold tracking-tight leading-[1.12] text-[#11182D] dark:text-white">
                {user ? `Good day, ${user.nickname}!` : 'Welcome to CloudHub!'}
              </h1>
              <p className="text-sm text-[#4B5876] dark:text-slate-300 leading-relaxed max-w-md">
                {quip}
              </p>
              <div className="flex flex-wrap items-center gap-2.5 pt-2">
                <Link
                  href="/rotation"
                  className="h-11 px-5 rounded-full bg-gradient-to-r from-[#5B5FEF] to-[#7478FF] hover:opacity-95 text-white text-xs font-semibold inline-flex items-center gap-1.5 shadow-lg shadow-indigo-500/30 transition-all"
                >
                  Open Daily Grind
                  <ArrowRight className="h-3.5 w-3.5" />
                </Link>
                {!user ? (
                  <button
                    type="button"
                    onClick={openPersonaSheet}
                    className="h-11 px-4 rounded-full bg-white/90 dark:bg-white/10 hover:bg-white dark:hover:bg-white/15 border border-indigo-200/70 dark:border-white/15 text-xs font-semibold text-[#11182D] dark:text-white transition-colors"
                  >
                    Claim Persona
                  </button>
                ) : (
                  <Link
                    href="/tasks"
                    className="h-11 px-4 rounded-full bg-white/90 dark:bg-white/10 hover:bg-white dark:hover:bg-white/15 border border-indigo-200/70 dark:border-white/15 text-xs font-semibold text-[#11182D] dark:text-white inline-flex items-center transition-colors"
                  >
                    My Tasks
                  </Link>
                )}
              </div>
            </div>

            <div className="hidden md:flex md:col-span-5 h-full items-end justify-end relative min-h-[220px]">
              <img
                src="/illustrations/hero-cloud-dev.jpg"
                alt=""
                aria-hidden="true"
                className="w-full h-full object-cover object-center mix-blend-multiply dark:mix-blend-normal dark:rounded-l-3xl"
              />
            </div>
          </div>
        </section>

        {/* 2. Tactile Pastel KPI Row */}
        <section className="grid grid-cols-3 gap-2.5 sm:gap-3.5">
          <Link
            href="/schedule"
            className="group comfy-card p-3.5 sm:p-5 hover:shadow-float hover:-translate-y-0.5 transition-all flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-3.5"
          >
            <div className="h-10 w-10 sm:h-11 sm:w-11 rounded-2xl bg-indigo-500/15 text-indigo-600 dark:text-indigo-300 flex items-center justify-center shrink-0">
              <CalendarDays className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <div className="font-display text-xl sm:text-2xl font-bold leading-none">
                {data?.todayEvents.length ?? 0}
              </div>
              <div className="text-[10.5px] sm:text-[11px] text-muted mt-1 leading-tight">Today</div>
            </div>
          </Link>

          <Link
            href="/problems"
            className="group comfy-card p-3.5 sm:p-5 hover:shadow-float hover:-translate-y-0.5 transition-all flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-3.5"
          >
            <div className="h-10 w-10 sm:h-11 sm:w-11 rounded-2xl bg-emerald-500/15 text-emerald-600 dark:text-emerald-300 flex items-center justify-center shrink-0">
              <Code2 className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <div className="font-display text-xl sm:text-2xl font-bold leading-none">
                {data?.personalProgress?.completedTotal ?? data?.totalProblems ?? 0}
              </div>
              <div className="text-[10.5px] sm:text-[11px] text-muted mt-1 leading-tight">
                {user ? 'Solved' : 'Problems'}
              </div>
            </div>
          </Link>

          <Link
            href="/rotation"
            className="group comfy-card p-3.5 sm:p-5 hover:shadow-float hover:-translate-y-0.5 transition-all flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-3.5"
          >
            <div className="h-10 w-10 sm:h-11 sm:w-11 rounded-2xl bg-amber-500/15 text-amber-600 dark:text-amber-300 flex items-center justify-center shrink-0">
              <PlayCircle className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <div className="font-display text-xl sm:text-2xl font-bold leading-none">
                {rotationQuery.data?.summary.totalVideos ?? 0}
              </div>
              <div className="text-[10.5px] sm:text-[11px] text-muted mt-1 leading-tight">Videos</div>
            </div>
          </Link>
        </section>

        {/* 3. Real 3D Notched Folder-Tab Spaces (inspired by drive. reference!) */}
        <section className="space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-lg font-bold">Your Spaces</h2>
            <Link href="/essentials" className="text-xs font-semibold text-primary hover:underline">
              View all →
            </Link>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-3">
            {/* Solid Electric-Indigo Daily Grind Spotlight Card */}
            <Link
              href="/rotation"
              className="group folder-tab-notch rounded-3xl bg-gradient-to-br from-[#5B5FEF] to-[#4338CA] text-white p-5 shadow-lg shadow-indigo-500/25 hover:-translate-y-1 transition-all flex flex-col justify-between gap-4 overflow-hidden min-h-[156px]"
            >
              <img
                src="/illustrations/daily-grind.jpg"
                alt=""
                aria-hidden="true"
                className="pointer-events-none absolute -right-4 -bottom-4 h-28 w-28 object-cover rounded-2xl opacity-35 group-hover:opacity-55 group-hover:scale-105 transition-all"
              />
              <div className="relative z-10 flex items-center justify-between">
                <div className="flex -space-x-2">
                  {(featuredPair?.slots ?? []).slice(0, 2).map((s) => (
                    <div key={s.id} className="ring-2 ring-[#4F46E5] rounded-full">
                      <AvatarGlyph avatarId={s.member.avatar} size="xs" />
                    </div>
                  ))}
                  {(featuredPair?.slots.length ?? 0) === 0 && (
                    <span className="h-6 w-6 rounded-full bg-white/20 text-[10px] font-bold flex items-center justify-center">
                      2
                    </span>
                  )}
                </div>
                <PlayCircle className="h-5 w-5 text-white/90" />
              </div>
              <div className="relative z-10">
                <div className="text-[10px] font-semibold uppercase tracking-widest text-white/75">
                  Daily Event
                </div>
                <div className="font-display text-lg font-bold leading-snug">The Daily Grind</div>
                <div className="text-[11px] text-white/80 mt-0.5">
                  {featuredPair?.dateLabel ?? '2 students · Video'}
                </div>
              </div>
            </Link>

            <Link
              href="/resources"
              className="group folder-tab-notch comfy-card p-5 hover:-translate-y-1 hover:shadow-float transition-all flex flex-col justify-between gap-4 min-h-[156px]"
            >
              <div className="flex items-center justify-between">
                <span className="h-9 w-9 rounded-xl bg-sky-500/15 text-sky-600 dark:text-sky-400 flex items-center justify-center">
                  <FolderOpen className="h-4.5 w-4.5" />
                </span>
                <ArrowUpRight className="h-4 w-4 text-muted group-hover:text-primary transition-colors" />
              </div>
              <div>
                <div className="text-[10px] font-semibold uppercase tracking-widest text-muted">
                  Folder
                </div>
                <div className="font-display text-lg font-bold">ITI Drive</div>
                <div className="text-[11px] text-muted mt-0.5">All synced modules & labs</div>
              </div>
            </Link>

            <Link
              href="/commands"
              className="group folder-tab-notch comfy-card p-5 hover:-translate-y-1 hover:shadow-float transition-all flex flex-col justify-between gap-4 min-h-[156px]"
            >
              <div className="flex items-center justify-between">
                <span className="h-9 w-9 rounded-xl bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 flex items-center justify-center">
                  <Terminal className="h-4.5 w-4.5" />
                </span>
                <ArrowUpRight className="h-4 w-4 text-muted group-hover:text-primary transition-colors" />
              </div>
              <div>
                <div className="text-[10px] font-semibold uppercase tracking-widest text-muted">
                  Toolbox
                </div>
                <div className="font-display text-lg font-bold">Command Vault</div>
                <div className="text-[11px] text-muted mt-0.5">Linux, Docker, K8s CLI</div>
              </div>
            </Link>
          </div>
        </section>

        {/* 4. Rich Illustrated Course Thumbnails with Progress Bars (inspired by EduSphere!) */}
        {topCourses.length > 0 && (
          <section className="space-y-3.5">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-lg font-bold">Current Track Courses</h2>
              <Link href="/courses" className="text-xs font-semibold text-primary hover:underline">
                View all →
              </Link>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
              {topCourses.map((course) => {
                const barPct = Math.max(18, Math.round((course.sessionCount / maxSessions) * 100));
                return (
                  <Link
                    key={course.slug}
                    href={`/courses/${course.slug}`}
                    className="group comfy-card p-2.5 flex flex-col gap-3 hover:shadow-float hover:-translate-y-0.5 transition-all"
                  >
                    <CourseBannerArt courseName={course.name} compact />
                    <div className="px-1 pb-1 space-y-2">
                      <div className="font-display font-bold text-sm leading-tight truncate">
                        {course.name}
                      </div>
                      <div className="space-y-1">
                        <div className="h-1.5 w-full rounded-full bg-elevated overflow-hidden">
                          <div
                            className="h-full rounded-full bg-gradient-to-r from-[#5B5FEF] to-[#38BDF8]"
                            style={{ width: `${barPct}%` }}
                          />
                        </div>
                        <div className="flex items-center justify-between text-[10.5px] text-muted font-medium">
                          <span>{course.sessionCount} sessions</span>
                          <span>{course.artifactCount} files</span>
                        </div>
                      </div>
                    </div>
                  </Link>
                );
              })}
            </div>
          </section>
        )}

        {/* 5. Color-Coded Pastel Timetable Timeline (root-cause flex min-w-0 & aligned header spacing!) */}
        <section className="grid grid-cols-1 md:grid-cols-12 gap-4 items-stretch">
          <div className="md:col-span-7 comfy-card p-5 sm:p-6 flex flex-col gap-4 min-w-0 overflow-hidden">
            <div className="flex items-center justify-between gap-3 pb-3 border-b border-border/70">
              <div className="min-w-0">
                <h2 className="font-display font-bold text-base leading-tight text-foreground">
                  Today&apos;s Timetable
                </h2>
                <p className="text-xs text-muted mt-0.5 truncate">
                  {data?.todayName ?? 'Live schedule'}
                </p>
              </div>
              <Link
                href="/schedule"
                className="h-8 px-3 rounded-full bg-elevated hover:bg-primary-soft text-xs font-semibold text-primary inline-flex items-center gap-1 shrink-0 transition-colors"
              >
                Full week →
              </Link>
            </div>

            {timelineEvents.length === 0 ? (
              <p className="text-xs text-muted py-6 text-center">
                No classes scheduled today. Good time to review the Problem Library!
              </p>
            ) : (
              <div className="space-y-2.5 min-w-0">
                {timelineEvents.map((ev) => {
                  const palette = getCourseColor(ev.title);
                  return (
                    <Link
                      key={ev.id}
                      href="/schedule"
                      className="flex items-center gap-3 group min-w-0 w-full"
                    >
                      <span className="font-mono text-[11px] font-medium text-muted w-12 shrink-0 tabular-nums">
                        {ev.startTime.slice(0, 5)}
                      </span>
                      <div
                        className={`flex-1 min-w-0 overflow-hidden rounded-2xl px-3.5 py-2.5 border ${palette.bg} ${palette.border} flex items-center justify-between gap-2.5 transition-colors group-hover:border-primary/40`}
                      >
                        <div className="min-w-0 flex-1">
                          <div className={`text-xs font-bold truncate ${palette.text}`} title={ev.title}>
                            {ev.title}
                          </div>
                          <div className="text-[10.5px] text-muted truncate mt-0.5">
                            {ev.startTime}–{ev.endTime} · {ev.eventType}
                          </div>
                        </div>
                        {ev.location && (
                          <span className="text-[10px] font-semibold px-2.5 py-0.5 rounded-full bg-surface/85 border border-border text-foreground shrink-0 max-w-[96px] truncate">
                            {ev.location}
                          </span>
                        )}
                      </div>
                    </Link>
                  );
                })}
              </div>
            )}
          </div>

          <div className="md:col-span-5 comfy-card p-5 flex flex-col justify-between gap-4">
            <div className="flex items-center gap-4">
              <ProgressRing
                value={user ? progressPct : 0}
                size={84}
                stroke={8}
                color="#10B981"
                label={user ? `${progressPct}%` : '—'}
                sublabel="solved"
              />
              <div className="min-w-0 space-y-1">
                <div className="font-display font-bold text-sm">Learning Progress</div>
                <p className="text-[11px] text-muted leading-snug">
                  {user && data?.personalProgress
                    ? `${data.personalProgress.completedTotal} of ${data.personalProgress.totalProblems} problems solved.`
                    : 'Claim a persona to track your personal progress privately.'}
                </p>
              </div>
            </div>

            <div className="rounded-2xl bg-amber-500/10 border border-amber-500/20 px-3.5 py-2.5 flex items-center gap-2.5">
              <Trophy className="h-4 w-4 text-amber-600 dark:text-amber-400 shrink-0" />
              <span className="text-[11px] font-medium text-foreground">
                {user ? 'Your streak is alive — keep deploying!' : 'Join the 22-person cohort leaderboard.'}
              </span>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <Link
                href="/leaderboard"
                className="h-9 rounded-xl bg-elevated hover:bg-primary-soft text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors"
              >
                <Trophy className="h-3.5 w-3.5 text-amber-500" /> Ranks
              </Link>
              <Link
                href="/challenges"
                className="h-9 rounded-xl bg-elevated hover:bg-primary-soft text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors"
              >
                <Zap className="h-3.5 w-3.5 text-violet-500" /> Quests
              </Link>
            </div>
          </div>
        </section>
      </div>

      {/* Right Companion Rail (matches Learnthru + astrum + EduSphere!) */}
      <div className="xl:col-span-4 space-y-5">
        <MiniMonthCalendar />

        {/* Half-Arc Cohort Coverage Gauge (inspired by astrum!) */}
        <div className="comfy-card p-5 flex flex-col items-center gap-2">
          <div className="w-full flex items-center justify-between mb-1">
            <span className="font-display font-bold text-sm">Rotation Coverage</span>
            <Badge tone="cyan">Live Sheet</Badge>
          </div>
          <ArcGauge
            value={rotationQuery.data?.summary.totalCompleted ?? 0}
            max={Math.max(1, rotationQuery.data?.summary.activeMembers ?? 23)}
            label={`${rotationQuery.data?.summary.totalCompleted ?? 0} / ${rotationQuery.data?.summary.activeMembers ?? 23}`}
            sublabel="sessions completed"
            color="#5B5FEF"
          />
        </div>

        {/* Next Up Session Card */}
        <div className="comfy-card p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="font-display font-bold text-sm">Next Up</h2>
            <Link href="/schedule" className="text-xs font-semibold text-primary hover:underline">
              Schedule
            </Link>
          </div>
          {data?.nextClass ? (
            <div className="rounded-2xl bg-elevated p-4 space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <Badge tone="blue">{data.nextClass.eventType}</Badge>
                <span className="font-mono text-[11px] text-muted">
                  {data.nextClass.startTime}–{data.nextClass.endTime}
                </span>
              </div>
              <div className="font-display font-bold text-base pt-1">{data.nextClass.title}</div>
              {data.nextClass.location && (
                <div className="text-xs text-muted flex items-center gap-1">
                  <MapPin className="h-3.5 w-3.5" />
                  {data.nextClass.location}
                </div>
              )}
            </div>
          ) : (
            <p className="text-xs text-muted">No upcoming session found.</p>
          )}
        </div>

        {/* Official ITI Quick Links */}
        <div className="comfy-card p-5 space-y-3">
          <h2 className="font-display font-bold text-sm">Official Quick Links</h2>
          <div className="grid grid-cols-2 gap-2.5">
            <a
              href={OFFICIAL_ITI_LINKS.busBooking.url}
              target="_blank"
              rel="noopener noreferrer"
              className="rounded-2xl bg-amber-500/10 border border-amber-500/25 p-3.5 hover:bg-amber-500/15 transition-colors flex flex-col gap-2"
            >
              <div className="flex items-center justify-between text-amber-600 dark:text-amber-400">
                <Bus className="h-4 w-4" />
                <ArrowUpRight className="h-3.5 w-3.5" />
              </div>
              <span className="text-xs font-semibold">Bus Booking</span>
            </a>

            <a
              href={OFFICIAL_ITI_LINKS.studentPortal.url}
              target="_blank"
              rel="noopener noreferrer"
              className="rounded-2xl bg-rose-500/10 border border-rose-500/25 p-3.5 hover:bg-rose-500/15 transition-colors flex flex-col gap-2"
            >
              <div className="flex items-center justify-between text-rose-600 dark:text-rose-400">
                <GraduationCap className="h-4 w-4" />
                <ArrowUpRight className="h-3.5 w-3.5" />
              </div>
              <span className="text-xs font-semibold">Grades Portal</span>
            </a>
          </div>
          <Link
            href="/community"
            className="w-full h-10 rounded-xl bg-elevated hover:bg-primary-soft text-xs font-semibold text-foreground inline-flex items-center justify-center gap-1.5 transition-colors"
          >
            <BookOpen className="h-3.5 w-3.5 text-primary" /> Open Community Hub
          </Link>
        </div>
      </div>
    </div>
  );
}
