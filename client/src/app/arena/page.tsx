'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Award,
  CheckCircle2,
  Code2,
  ExternalLink,
  Plus,
  RefreshCw,
  Search,
  Settings2,
  Shield,
  Sparkles,
  Trophy,
} from 'lucide-react';
import { apiFetch } from '@/lib/api';
import { useApp } from '@/components/Providers';
import { Badge, Skeleton } from '@/components/ui/Badge';
import { AvatarGlyph } from '@/components/ui/AvatarGlyph';
import { BottomSheet } from '@/components/ui/BottomSheet';

interface ArenaOverview {
  todayAssignment: {
    id: string;
    date: string;
    slots: Array<{
      id: string;
      slotIndex: number;
      slotStatus: string;
      problemId: string | null;
      problemTitle: string | null;
      problemUrl: string | null;
      member: { id: string; displayName: string; avatar: string };
    }>;
  } | null;
  counts: { totalProblems: number; acceptedProblems: number };
  scoringConfig: {
    acceptedSolutionPoints: number;
    acceptedVideoPoints: number;
    helpfulReviewPoints: number;
    improvementPoints: number;
  };
  topStandings: Array<{
    rank: number;
    points: number;
    user: { id: string; nickname: string; avatar: string; avatarUrl?: string | null; title: string };
  }>;
  myStats: {
    totalPoints: number;
    submissionsCount: number;
    problemsAttempted: number;
    problemsAccepted: number;
    videosAccepted: number;
    reviewsCompleted: number;
    acceptanceRate: number;
  } | null;
}

interface ArenaProblem {
  id: string;
  externalKey: string;
  title: string;
  topic: string | null;
  weekLabel: string | null;
  difficulty: string;
  lifecycleStatus: string;
  externalUrl: string | null;
  _count: { arenaSubmissions: number };
}

interface LeaderboardRow {
  user: { id: string; nickname: string; avatar: string; avatarUrl?: string | null; title: string };
  overallPoints: number;
  weeklyPoints: number;
  solverPoints: number;
  videoPoints: number;
  reviewPoints: number;
  acceptedSolutions: number;
  acceptedVideos: number;
  reviewsCompleted: number;
  acceptanceRate: number;
}

const LIFECYCLE_TONE: Record<string, 'slate' | 'blue' | 'cyan' | 'amber' | 'emerald' | 'rose'> = {
  AVAILABLE: 'slate',
  ASSIGNED: 'blue',
  SOLUTION_SUBMITTED: 'cyan',
  VIDEO_SUBMITTED: 'cyan',
  UNDER_REVIEW: 'amber',
  ACCEPTED: 'emerald',
  NEEDS_CHANGES: 'amber',
  REJECTED: 'rose',
  OVERDUE: 'rose',
  CANCELLED: 'slate',
};

export default function ProblemArenaPage() {
  const { user, openPersonaSheet, toast } = useApp();
  const queryClient = useQueryClient();
  const [tab, setTab] = useState<'archive' | 'standings' | 'manage'>('archive');
  const [lbTab, setLbTab] = useState<'overall' | 'weekly' | 'solvers' | 'videos' | 'reviews'>('overall');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [weekFilter, setWeekFilter] = useState('ALL');
  const [fromDate, setFromDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [days, setDays] = useState(5);
  const [createOpen, setCreateOpen] = useState(false);
  const [pTitle, setPTitle] = useState('');
  const [pUrl, setPUrl] = useState('');
  const [pDifficulty, setPDifficulty] = useState<'EASY' | 'MEDIUM' | 'HARD' | 'UNKNOWN'>('MEDIUM');
  const [pTopic, setPTopic] = useState('');
  const [pWeek, setPWeek] = useState('');
  const [pAssignDate, setPAssignDate] = useState('');
  const [pMemberId, setPMemberId] = useState('');
  const [pExportSheet, setPExportSheet] = useState(true);
  const [previewData, setPreviewData] = useState<{
    previewDays: Array<{
      date: string;
      slots: Array<{
        slotIndex: number;
        memberName: string;
        priorTurns: number;
        reason: string;
        problem: { id: string; title: string } | null;
      }>;
    }>;
    fairnessSummary: { minTurns: number; maxTurns: number; spread: number; imbalanced: boolean };
  } | null>(null);

  const isStaff =
    user && ['ADMIN', 'SUPERVISOR', 'TRACK_LEADER', 'COURSE_INSTRUCTOR', 'MODERATOR'].includes(user.role);

  const overviewQuery = useQuery({
    queryKey: ['arena', 'overview', user?.id ?? 'anon'],
    queryFn: () => apiFetch<ArenaOverview>('/arena/overview'),
  });

  const problemsQuery = useQuery({
    queryKey: ['arena', 'problems', search, statusFilter, weekFilter],
    queryFn: () => {
      const sp = new URLSearchParams();
      if (search.trim()) sp.set('search', search.trim());
      if (statusFilter !== 'ALL') sp.set('status', statusFilter);
      if (weekFilter !== 'ALL') sp.set('weekLabel', weekFilter);
      return apiFetch<{ problems: ArenaProblem[]; weeks: string[] }>(`/arena/problems?${sp.toString()}`);
    },
  });

  const lbQuery = useQuery({
    queryKey: ['arena', 'leaderboards'],
    queryFn: () =>
      apiFetch<{
        overall: LeaderboardRow[];
        weekly: LeaderboardRow[];
        solvers: LeaderboardRow[];
        videos: LeaderboardRow[];
        reviews: LeaderboardRow[];
      }>('/arena/leaderboards'),
    enabled: tab === 'standings',
  });

  const rosterQuery = useQuery({
    queryKey: ['rotation', 'roster'],
    queryFn: () =>
      apiFetch<{ members: Array<{ id: string; displayName: string; isActive: boolean }> }>(
        '/rotation/roster',
      ),
    enabled: Boolean(isStaff && createOpen),
  });

  const createProblem = useMutation({
    mutationFn: () =>
      apiFetch<{
        problem: { id: string; title: string };
        sheetExport: { exported: boolean; message: string } | null;
      }>('/arena/problems', {
        method: 'POST',
        json: {
          title: pTitle.trim(),
          externalUrl: pUrl.trim() || null,
          difficulty: pDifficulty,
          topic: pTopic.trim() || null,
          weekLabel: pWeek.trim() || null,
          assignmentDate: pAssignDate || null,
          assignedMemberId: pMemberId || null,
          exportToSheet: pExportSheet,
        },
      }),
    onSuccess: async (res) => {
      toast(
        res.sheetExport ? `${res.problem.title} created. ${res.sheetExport.message}` : `Created "${res.problem.title}"!`,
        'success',
      );
      setCreateOpen(false);
      setPTitle('');
      setPUrl('');
      setPTopic('');
      setPAssignDate('');
      setPMemberId('');
      await queryClient.invalidateQueries({ queryKey: ['arena'] });
    },
    onError: (err: Error) => toast(err.message, 'error'),
  });

  const syncDryRun = useMutation({
    mutationFn: () => apiFetch<{ outcome: { message: string } }>('/integrations/sync/problems-main?mode=dry_run', { method: 'POST' }),
    onSuccess: (res) => toast(res.outcome?.message || 'Sync complete', 'success'),
    onError: (err: Error) => toast(err.message, 'error'),
  });

  const syncNow = useMutation({
    mutationFn: () => apiFetch<{ outcome: { message: string } }>('/rotation/sync', { method: 'POST' }),
    onSuccess: async (res) => {
      toast(res.outcome?.message || 'Weekly problem sheet synced!', 'success');
      await queryClient.invalidateQueries({ queryKey: ['arena'] });
    },
    onError: (err: Error) => toast(err.message, 'error'),
  });

  const previewAssign = useMutation({
    mutationFn: () =>
      apiFetch<NonNullable<typeof previewData>>('/arena/assignments/preview', {
        method: 'POST',
        json: { fromDate, days },
      }),
    onSuccess: (data) => setPreviewData(data),
    onError: (err: Error) => toast(err.message, 'error'),
  });

  const publishAssign = useMutation({
    mutationFn: () =>
      apiFetch<{ publishedDates: string[] }>('/arena/assignments/publish', {
        method: 'POST',
        json: { fromDate, days },
      }),
    onSuccess: async (data) => {
      toast(`Published ${data.publishedDates.length} daily assignment(s)!`, 'success');
      setPreviewData(null);
      await queryClient.invalidateQueries({ queryKey: ['arena'] });
    },
    onError: (err: Error) => toast(err.message, 'error'),
  });

  const overview = overviewQuery.data;

  return (
    <div className="space-y-6 max-w-6xl mx-auto">
      {/* Header */}
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-1">
          <div className="kicker">Competitive Problem Solving</div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight flex items-center gap-2.5">
            <Code2 className="h-7 w-7 text-primary" />
            Problem Arena
          </h1>
          <p className="text-xs sm:text-sm text-muted">
            Two daily problems, end-to-end solution + video explanations, peer review, and auditable standings.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {isStaff && (
            <>
              <button
                type="button"
                onClick={() => setCreateOpen(true)}
                className="h-9 px-3.5 rounded-xl bg-primary text-white text-xs font-semibold inline-flex items-center gap-1.5"
              >
                <Plus className="h-3.5 w-3.5" />
                New Problem
              </button>
              <button
                type="button"
                disabled={syncNow.isPending}
                onClick={() => syncNow.mutate()}
                className="h-9 px-3.5 rounded-xl border border-border bg-surface hover:bg-elevated text-xs font-semibold inline-flex items-center gap-1.5"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${syncNow.isPending ? 'animate-spin' : ''}`} />
                Sync Weekly Sheet
              </button>
            </>
          )}
          {!user && (
            <button
              type="button"
              onClick={openPersonaSheet}
              className="h-9 px-4 rounded-xl bg-primary text-white text-xs font-semibold"
            >
              Sign In to Compete
            </button>
          )}
        </div>
      </header>

      {/* Today's 2 Assigned Problems + Personal Stats */}
      {overviewQuery.isLoading ? (
        <Skeleton className="h-44 w-full rounded-3xl" />
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <section className="lg:col-span-7 comfy-card p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-display font-bold text-base flex items-center gap-2">
                <Sparkles className="h-4 w-4 text-primary" />
                Today&apos;s Daily Pair ({overview?.todayAssignment?.date ?? 'Pending'})
              </h2>
              <Badge tone="blue">
                {overview?.counts.acceptedProblems ?? 0} / {overview?.counts.totalProblems ?? 0} accepted
              </Badge>
            </div>

            {!overview?.todayAssignment || overview.todayAssignment.slots.length === 0 ? (
              <p className="text-xs text-muted py-4">
                No published daily pair yet. Supervisors can preview &amp; publish from the Manage tab.
              </p>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {overview.todayAssignment.slots.map((slot) => (
                  <div
                    key={slot.id}
                    className="rounded-2xl border border-border bg-elevated/60 p-4 flex flex-col justify-between gap-3"
                  >
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-bold text-primary">
                          Problem #{slot.slotIndex + 1} · {slot.member.displayName}
                        </span>
                        <Badge tone={slot.slotStatus === 'SOLVED' ? 'emerald' : 'blue'}>
                          {slot.slotStatus}
                        </Badge>
                      </div>
                      <div className="font-semibold text-sm line-clamp-2">
                        {slot.problemTitle || 'Assigned Problem'}
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      {slot.problemId && (
                        <Link
                          href={`/arena/problems/${slot.problemId}`}
                          className="h-8 px-3 rounded-lg bg-primary text-white text-xs font-semibold inline-flex items-center gap-1"
                        >
                          Open Brief &amp; Submit
                        </Link>
                      )}
                      {slot.problemUrl && (
                        <a
                          href={slot.problemUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="h-8 px-2.5 rounded-lg border border-border bg-surface text-xs font-medium inline-flex items-center gap-1"
                        >
                          Source <ExternalLink className="h-3 w-3" />
                        </a>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          <section className="lg:col-span-5 comfy-card p-5 space-y-3">
            <h2 className="font-display font-bold text-base flex items-center gap-2">
              <Award className="h-4 w-4 text-primary" />
              Your Arena Rating &amp; Weights
            </h2>
            {overview?.myStats ? (
              <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-2 gap-2.5 text-xs">
                <div className="rounded-xl bg-elevated p-3">
                  <div className="text-[11px] text-muted">Total Points</div>
                  <div className="text-lg font-bold text-primary">{overview.myStats.totalPoints}</div>
                </div>
                <div className="rounded-xl bg-elevated p-3">
                  <div className="text-[11px] text-muted">Accepted</div>
                  <div className="text-lg font-bold text-emerald-500">
                    {overview.myStats.problemsAccepted}
                  </div>
                </div>
                <div className="rounded-xl bg-elevated p-3">
                  <div className="text-[11px] text-muted">Videos Accepted</div>
                  <div className="text-lg font-bold">{overview.myStats.videosAccepted}</div>
                </div>
                <div className="rounded-xl bg-elevated p-3">
                  <div className="text-[11px] text-muted">Acceptance Rate</div>
                  <div className="text-lg font-bold">{overview.myStats.acceptanceRate}%</div>
                </div>
              </div>
            ) : (
              <p className="text-xs text-muted">Sign in to track your personal Arena points and acceptance rate.</p>
            )}
            <div className="text-[11px] text-muted pt-1 border-t border-border/60 flex flex-wrap gap-x-3 gap-y-1">
              <span>Solution: <strong>+{overview?.scoringConfig.acceptedSolutionPoints ?? 100}</strong></span>
              <span>Video: <strong>+{overview?.scoringConfig.acceptedVideoPoints ?? 50}</strong></span>
              <span>Review: <strong>+{overview?.scoringConfig.helpfulReviewPoints ?? 15}</strong></span>
              <span>Improvement: <strong>+{overview?.scoringConfig.improvementPoints ?? 10}</strong></span>
            </div>
          </section>
        </div>
      )}

      {/* Navigation Tabs */}
      <div className="flex flex-wrap items-center gap-2 border-b border-border pb-2">
        <button
          type="button"
          onClick={() => setTab('archive')}
          className={`h-9 px-4 rounded-full text-xs font-semibold ${
            tab === 'archive' ? 'bg-primary text-white' : 'bg-surface border border-border text-muted'
          }`}
        >
          Problem Archive
        </button>
        <button
          type="button"
          onClick={() => setTab('standings')}
          className={`h-9 px-4 rounded-full text-xs font-semibold inline-flex items-center gap-1.5 ${
            tab === 'standings' ? 'bg-primary text-white' : 'bg-surface border border-border text-muted'
          }`}
        >
          <Trophy className="h-3.5 w-3.5" /> Standings
        </button>
        {isStaff && (
          <button
            type="button"
            onClick={() => setTab('manage')}
            className={`h-9 px-4 rounded-full text-xs font-semibold inline-flex items-center gap-1.5 ${
              tab === 'manage' ? 'bg-primary text-white' : 'bg-surface border border-border text-muted'
            }`}
          >
            <Settings2 className="h-3.5 w-3.5" /> Supervisor Controls
          </button>
        )}
      </div>

      {/* Tab 1: Searchable Problem Archive */}
      {tab === 'archive' && (
        <section className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
            <div className="sm:col-span-6 relative">
              <Search className="h-4 w-4 text-muted absolute left-3 top-3" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search problems by title, key, or topic..."
                className="w-full h-10 rounded-xl border border-border bg-surface pl-9 pr-3 text-xs"
              />
            </div>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="sm:col-span-3 h-10 rounded-xl border border-border bg-surface px-3 text-xs"
            >
              <option value="ALL">All Statuses</option>
              <option value="AVAILABLE">Available</option>
              <option value="ASSIGNED">Assigned</option>
              <option value="SOLUTION_SUBMITTED">Solution Submitted</option>
              <option value="VIDEO_SUBMITTED">Video Submitted</option>
              <option value="UNDER_REVIEW">Under Review</option>
              <option value="ACCEPTED">Accepted</option>
              <option value="NEEDS_CHANGES">Needs Changes</option>
              <option value="REJECTED">Rejected</option>
            </select>
            <select
              value={weekFilter}
              onChange={(e) => setWeekFilter(e.target.value)}
              className="sm:col-span-3 h-10 rounded-xl border border-border bg-surface px-3 text-xs"
            >
              <option value="ALL">All Weeks</option>
              {(problemsQuery.data?.weeks ?? []).map((w) => (
                <option key={w} value={w}>
                  {w}
                </option>
              ))}
            </select>
          </div>

          {problemsQuery.isLoading ? (
            <Skeleton className="h-48 w-full rounded-2xl" />
          ) : (problemsQuery.data?.problems.length ?? 0) === 0 ? (
            <div className="comfy-card p-8 text-center text-xs text-muted">
              No problems match your filters. Try syncing the weekly Google Sheet or clearing filters.
            </div>
          ) : (
            <div className="space-y-2">
              {problemsQuery.data!.problems.map((p) => (
                <div
                  key={p.id}
                  className="comfy-card p-4 flex flex-wrap items-center justify-between gap-3"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      {p.weekLabel && <Badge tone="slate">{p.weekLabel}</Badge>}
                      <Badge tone={LIFECYCLE_TONE[p.lifecycleStatus] ?? 'slate'}>
                        {p.lifecycleStatus.replace(/_/g, ' ')}
                      </Badge>
                      {p.difficulty !== 'UNKNOWN' && <Badge tone="amber">{p.difficulty}</Badge>}
                    </div>
                    <Link
                      href={`/arena/problems/${p.id}`}
                      className="text-sm font-bold hover:text-primary block truncate"
                    >
                      {p.title}
                    </Link>
                    <div className="text-[11px] text-muted">
                      {p.topic || 'Problem Solving'} · {p._count.arenaSubmissions} submission(s)
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <Link
                      href={`/arena/problems/${p.id}`}
                      className="h-8 px-3 rounded-xl bg-primary text-white text-xs font-semibold inline-flex items-center"
                    >
                      Open
                    </Link>
                    {p.externalUrl && (
                      <a
                        href={p.externalUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="h-8 px-2.5 rounded-xl border border-border bg-surface text-xs inline-flex items-center gap-1"
                      >
                        <ExternalLink className="h-3.5 w-3.5" />
                      </a>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* Tab 2: Codeforces-Inspired Multi-Dimension Standings */}
      {tab === 'standings' && (
        <section className="comfy-card p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-display font-bold text-base">Cohort Standings</h2>
            <div className="flex flex-wrap gap-1.5">
              {(['overall', 'weekly', 'solvers', 'videos', 'reviews'] as const).map((k) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => setLbTab(k)}
                  className={`h-8 px-3 rounded-full text-xs font-semibold capitalize ${
                    lbTab === k ? 'bg-primary text-white' : 'bg-elevated text-muted'
                  }`}
                >
                  {k}
                </button>
              ))}
            </div>
          </div>

          {lbQuery.isLoading ? (
            <Skeleton className="h-44 w-full" />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-border text-[11px] text-muted uppercase">
                  <tr>
                    <th className="py-2 pr-3">#</th>
                    <th className="py-2 pr-3">Handle</th>
                    <th className="py-2 pr-3">Points</th>
                    <th className="py-2 pr-3">Accepted</th>
                    <th className="py-2 pr-3">Videos</th>
                    <th className="py-2 pr-3">Reviews</th>
                    <th className="py-2">Accept %</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/50">
                  {(lbQuery.data?.[lbTab] ?? []).map((row, idx) => (
                    <tr key={row.user.id}>
                      <td className="py-2.5 pr-3 font-bold">{idx + 1}</td>
                      <td className="py-2.5 pr-3">
                        <div className="flex items-center gap-2">
                          <AvatarGlyph avatarId={row.user.avatar} avatarUrl={row.user.avatarUrl} size="xs" />
                          <span className="font-semibold">{row.user.nickname}</span>
                        </div>
                      </td>
                      <td className="py-2.5 pr-3 font-bold text-primary">
                        {lbTab === 'weekly'
                          ? row.weeklyPoints
                          : lbTab === 'solvers'
                            ? row.solverPoints
                            : lbTab === 'videos'
                              ? row.videoPoints
                              : lbTab === 'reviews'
                                ? row.reviewPoints
                                : row.overallPoints}
                      </td>
                      <td className="py-2.5 pr-3">{row.acceptedSolutions}</td>
                      <td className="py-2.5 pr-3">{row.acceptedVideos}</td>
                      <td className="py-2.5 pr-3">{row.reviewsCompleted}</td>
                      <td className="py-2.5">{row.acceptanceRate}%</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {/* Tab 3: Supervisor / Admin Fair Assignment Preview & Publish */}
      {tab === 'manage' && isStaff && (
        <section className="comfy-card p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-display font-bold text-base flex items-center gap-2">
                <Shield className="h-4 w-4 text-primary" />
                Fair Daily Assignment Planner (2 problems/day)
              </h2>
              <p className="text-xs text-muted">
                Preview deterministic fair selection before publishing. Never duplicates already-assigned problems.
              </p>
            </div>
            <button
              type="button"
              onClick={() => syncDryRun.mutate()}
              disabled={syncDryRun.isPending}
              className="h-8 px-3 rounded-xl border border-border bg-surface text-xs font-semibold"
            >
              {syncDryRun.isPending ? 'Checking...' : 'Dry-Run Sheet Discovery'}
            </button>
          </div>

          <div className="flex flex-wrap items-end gap-3">
            <div>
              <label className="block text-[11px] text-muted mb-1">Start Date</label>
              <input
                type="date"
                value={fromDate}
                onChange={(e) => setFromDate(e.target.value)}
                className="h-9 rounded-xl border border-border bg-canvas px-3 text-xs"
              />
            </div>
            <div>
              <label className="block text-[11px] text-muted mb-1">Days</label>
              <input
                type="number"
                min={1}
                max={30}
                value={days}
                onChange={(e) => setDays(Number(e.target.value) || 5)}
                className="h-9 w-20 rounded-xl border border-border bg-canvas px-3 text-xs"
              />
            </div>
            <button
              type="button"
              onClick={() => previewAssign.mutate()}
              disabled={previewAssign.isPending}
              className="h-9 px-4 rounded-xl border border-primary/40 bg-primary/10 text-primary text-xs font-semibold"
            >
              Preview Fair Plan
            </button>
            {previewData && (
              <button
                type="button"
                onClick={() => publishAssign.mutate()}
                disabled={publishAssign.isPending}
                className="h-9 px-4 rounded-xl bg-primary text-white text-xs font-semibold inline-flex items-center gap-1.5"
              >
                <CheckCircle2 className="h-3.5 w-3.5" />
                Publish Assignments
              </button>
            )}
          </div>

          {previewData && (
            <div className="space-y-3 pt-2 border-t border-border/60">
              <div className="text-xs flex flex-wrap items-center gap-2">
                <span>
                  Turn spread: <strong>{previewData.fairnessSummary.minTurns}</strong> –{' '}
                  <strong>{previewData.fairnessSummary.maxTurns}</strong>
                </span>
                {previewData.fairnessSummary.imbalanced && (
                  <Badge tone="amber">Fairness imbalance detected</Badge>
                )}
              </div>
              <div className="space-y-2">
                {previewData.previewDays.map((d) => (
                  <div key={d.date} className="rounded-xl bg-canvas border border-border p-3 space-y-1.5 text-xs">
                    <div className="font-bold">{d.date}</div>
                    {d.slots.map((s) => (
                      <div key={s.slotIndex} className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                        <span>
                          <strong>{s.memberName}</strong> ({s.reason})
                        </span>
                        <span className="text-muted">
                          {s.problem ? s.problem.title : 'No unassigned problem available'}
                        </span>
                      </div>
                    ))}
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>
      )}

      <BottomSheet
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        size="lg"
        title="Add Problem to Arena"
        subtitle="Add to the available pool or assign immediately (with optional Google Sheets export)."
        footer={
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setCreateOpen(false)}
              className="h-9 px-4 rounded-xl border border-border text-xs font-semibold"
            >
              Cancel
            </button>
            <button
              type="submit"
              form="create-arena-problem-form"
              disabled={createProblem.isPending}
              className="h-9 px-4 rounded-xl bg-primary text-white text-xs font-semibold"
            >
              {createProblem.isPending ? 'Saving...' : 'Create Problem'}
            </button>
          </div>
        }
      >
        <form
          id="create-arena-problem-form"
          onSubmit={(e) => {
            e.preventDefault();
            createProblem.mutate();
          }}
          className="space-y-3"
        >
          <input
            required
            value={pTitle}
            onChange={(e) => setPTitle(e.target.value)}
            placeholder="Problem title (e.g. LRU Cache)"
            className="w-full h-10 rounded-xl border border-border bg-canvas px-3 text-xs"
          />
          <input
            type="url"
            value={pUrl}
            onChange={(e) => setPUrl(e.target.value)}
            placeholder="Problem URL (https://leetcode.com/problems/...)"
            className="w-full h-10 rounded-xl border border-border bg-canvas px-3 text-xs"
          />
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <select
              value={pDifficulty}
              onChange={(e) => setPDifficulty(e.target.value as 'EASY' | 'MEDIUM' | 'HARD' | 'UNKNOWN')}
              className="h-10 rounded-xl border border-border bg-canvas px-3 text-xs"
            >
              <option value="EASY">Easy</option>
              <option value="MEDIUM">Medium</option>
              <option value="HARD">Hard</option>
              <option value="UNKNOWN">Unknown</option>
            </select>
            <input
              value={pTopic}
              onChange={(e) => setPTopic(e.target.value)}
              placeholder="Topic (e.g. Trees, DP)"
              className="h-10 rounded-xl border border-border bg-canvas px-3 text-xs"
            />
            <input
              value={pWeek}
              onChange={(e) => setPWeek(e.target.value)}
              placeholder="Week label (e.g. Week 3)"
              className="h-10 rounded-xl border border-border bg-canvas px-3 text-xs"
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-2 border-t border-border/60">
            <input
              type="date"
              value={pAssignDate}
              onChange={(e) => setPAssignDate(e.target.value)}
              className="h-10 rounded-xl border border-border bg-canvas px-3 text-xs"
            />
            <select
              value={pMemberId}
              onChange={(e) => setPMemberId(e.target.value)}
              className="h-10 rounded-xl border border-border bg-canvas px-3 text-xs"
            >
              <option value="">Assign later (keep in pool)</option>
              {(rosterQuery.data?.members ?? [])
                .filter((m) => m.isActive)
                .map((m) => (
                  <option key={m.id} value={m.id}>
                    Assign to {m.displayName}
                  </option>
                ))}
            </select>
          </div>
          {pAssignDate && pMemberId && (
            <label className="inline-flex items-center gap-2 text-xs">
              <input
                type="checkbox"
                checked={pExportSheet}
                onChange={(e) => setPExportSheet(e.target.checked)}
              />
              Export assignment row to Google Sheet (requires Service Account / OAuth2)
            </label>
          )}
        </form>
      </BottomSheet>
    </div>
  );
}
