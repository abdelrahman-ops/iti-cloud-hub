'use client';

import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Calendar,
  CheckCircle2,
  ExternalLink,
  Play,
  PlayCircle,
  Plus,
  RefreshCw,
  Shield,
  Users,
  Video,
  X,
} from 'lucide-react';
import {
  OFFICIAL_ITI_LINKS,
  canSyncProblemsRole,
  parseYouTubeUrl,
} from '@cloudhub/shared';
import { apiFetch } from '@/lib/api';
import { useApp } from '@/components/Providers';
import { Badge, Skeleton } from '@/components/ui/Badge';
import { BottomSheet } from '@/components/ui/BottomSheet';
import { AvatarGlyph } from '@/components/ui/AvatarGlyph';

interface CohortMember {
  id: string;
  displayName: string;
  nickname: string | null;
  avatar: string;
  isActive: boolean;
}

interface VideoSubmission {
  id: string;
  youtubeUrl: string | null;
  videoId: string | null;
  thumbnailUrl: string | null;
  embedUrl: string | null;
  title: string;
  description: string | null;
  reviewStatus: 'NOT_SUBMITTED' | 'SUBMITTED' | 'UNDER_REVIEW' | 'APPROVED' | 'NEEDS_CORRECTION';
  reviewNote: string | null;
  slotId: string | null;
  submittedAt: string;
}

interface AssignmentSlot {
  id: string;
  slotIndex: number;
  slotStatus?: string;
  problemId?: string | null;
  problemTitle: string | null;
  problemUrl: string | null;
  member: CohortMember;
  solves: Array<{
    memberId: string;
    solved: boolean;
    submissionUrl?: string | null;
    verificationStatus?: string;
    solvedAt?: string | null;
    markedByUserId?: string | null;
  }>;
}

interface DailyAssignment {
  id: string;
  date: string;
  dateLabel: string | null;
  source: string;
  status: string;
  slots: AssignmentSlot[];
  videoSubmissions: VideoSubmission[];
}

interface RotationTodayPayload {
  today: string;
  todayAssignment: DailyAssignment | null;
  upcoming: DailyAssignment[];
  recent: DailyAssignment[];
  integration?: {
    lastSyncAt: string | null;
    lastSuccessAt: string | null;
    lastStatus: string;
    lastError: string | null;
  } | null;
  latestRun?: {
    id: string;
    trigger: string;
    status: string;
    startedAt: string;
    itemsProcessed: number;
    triggeredBy?: { id: string; nickname: string; role: string } | null;
  } | null;
  summary: {
    activeMembers: number;
    totalCompleted: number;
    totalVideos: number;
    pendingReviews: number;
  };
}

interface RotationStatsPayload {
  completedSessions: number;
  videosSubmitted: number;
  videosApproved: number;
  videosAwaitingReview: number;
  fairnessSpread: number;
  activeMembersWithTurn: number;
  activeMembersTotal: number;
  distribution: Array<{
    id: string;
    displayName: string;
    avatar: string;
    isActive: boolean;
    turns: number;
    videos: number;
    lastDate: string | null;
  }>;
}

const REVIEW_BADGE: Record<string, { label: string; tone: 'emerald' | 'amber' | 'cyan' | 'rose' | 'slate' }> = {
  NOT_SUBMITTED: { label: 'Not Submitted', tone: 'slate' },
  SUBMITTED: { label: 'Submitted', tone: 'cyan' },
  UNDER_REVIEW: { label: 'Under Review', tone: 'amber' },
  APPROVED: { label: 'Approved', tone: 'emerald' },
  NEEDS_CORRECTION: { label: 'Needs Fix', tone: 'rose' },
};

export default function RotationPage() {
  const { user, openPersonaSheet, toast } = useApp();
  const queryClient = useQueryClient();
  const canSync = canSyncProblemsRole(user?.role);
  const isStaff = canSync;

  const [tab, setTab] = useState<'daily' | 'weekly' | 'students'>('daily');
  const [solveFilter, setSolveFilter] = useState<'ALL' | 'SOLVED' | 'UNSOLVED'>('ALL');
  const [syncErrorMsg, setSyncErrorMsg] = useState<string | null>(null);

  // Honest LeetCode / Slot completion drawer state
  const [leetcodeSlot, setLeetcodeSlot] = useState<{
    slot: AssignmentSlot;
    dateLabel: string;
  } | null>(null);
  const [lcSlotStatus, setLcSlotStatus] = useState<'SCHEDULED' | 'IN_PROGRESS' | 'SOLVED' | 'SKIPPED' | 'REASSIGNED'>('SOLVED');
  const [lcProblemUrl, setLcProblemUrl] = useState('');
  const [lcSubmissionUrl, setLcSubmissionUrl] = useState('');

  const [playerVideo, setPlayerVideo] = useState<VideoSubmission | null>(null);
  const [submitTarget, setSubmitTarget] = useState<DailyAssignment | null>(null);
  const [youtubeUrl, setYoutubeUrl] = useState('');
  const [videoTitle, setVideoTitle] = useState('');
  const [videoDesc, setVideoDesc] = useState('');
  const [selectedSlotId, setSelectedSlotId] = useState<string>('');
  const [staffOpen, setStaffOpen] = useState(false);
  const [genFrom, setGenFrom] = useState(() => new Date().toISOString().slice(0, 10));

  const todayQuery = useQuery({
    queryKey: ['rotation', 'today'],
    queryFn: () => apiFetch<RotationTodayPayload>('/rotation/today'),
  });

  const statsQuery = useQuery({
    queryKey: ['rotation', 'stats'],
    queryFn: () => apiFetch<RotationStatsPayload>('/rotation/stats'),
  });

  const submitVideo = useMutation({
    mutationFn: () =>
      apiFetch(`/rotation/assignments/${submitTarget!.id}/videos`, {
        method: 'POST',
        json: {
          youtubeUrl: youtubeUrl.trim(),
          title: videoTitle.trim(),
          description: videoDesc.trim() || null,
          slotId: selectedSlotId || null,
          problemIds: [],
        },
      }),
    onSuccess: async () => {
      toast('YouTube explanation submitted for review!', 'success');
      setSubmitTarget(null);
      setYoutubeUrl('');
      setVideoTitle('');
      setVideoDesc('');
      await queryClient.invalidateQueries({ queryKey: ['rotation'] });
    },
    onError: (err: Error) => toast(err.message, 'error'),
  });

  const reviewVideo = useMutation({
    mutationFn: ({ id, status }: { id: string; status: 'APPROVED' | 'NEEDS_CORRECTION' }) =>
      apiFetch(`/rotation/videos/${id}/review`, { method: 'PATCH', json: { status } }),
    onSuccess: async () => {
      toast('Review status updated', 'success');
      await queryClient.invalidateQueries({ queryKey: ['rotation'] });
    },
    onError: (err: Error) => toast(err.message, 'error'),
  });

  const generateRotation = useMutation({
    mutationFn: () =>
      apiFetch<{ createdCount: number }>('/rotation/generate', {
        method: 'POST',
        json: { fromDate: genFrom, days: 14 },
      }),
    onSuccess: async (res) => {
      toast(`Generated ${res.createdCount} upcoming training day(s).`, 'success');
      setStaffOpen(false);
      await queryClient.invalidateQueries({ queryKey: ['rotation'] });
    },
    onError: (err: Error) => toast(err.message, 'error'),
  });

  const syncSheet = useMutation({
    mutationFn: () =>
      apiFetch<{ outcome: { message: string } }>('/rotation/sync', {
        method: 'POST',
      }),
    onSuccess: async (res) => {
      setSyncErrorMsg(null);
      toast(res.outcome.message, 'success');
      await queryClient.invalidateQueries({ queryKey: ['rotation'] });
      await queryClient.invalidateQueries({ queryKey: ['problems'] });
    },
    onError: (err: Error) => {
      setSyncErrorMsg(err.message);
      toast(err.message, 'error');
    },
  });

  const saveLeetcodeProgress = useMutation({
    mutationFn: () =>
      apiFetch(`/rotation/slots/${leetcodeSlot!.slot.id}/progress`, {
        method: 'PATCH',
        json: {
          slotStatus: lcSlotStatus,
          solved: lcSlotStatus === 'SOLVED',
          problemUrl: lcProblemUrl.trim() || null,
          submissionUrl: lcSubmissionUrl.trim() || null,
        },
      }),
    onSuccess: async () => {
      toast(
        lcSubmissionUrl.trim()
          ? 'Progress saved with LeetCode submission evidence!'
          : 'Self-reported LeetCode completion recorded!',
        'success',
      );
      setLeetcodeSlot(null);
      await queryClient.invalidateQueries({ queryKey: ['rotation'] });
      await queryClient.invalidateQueries({ queryKey: ['problems'] });
    },
    onError: (err: Error) => toast(err.message, 'error'),
  });

  const parsedPreview = parseYouTubeUrl(youtubeUrl);
  const featured = todayQuery.data?.todayAssignment ?? todayQuery.data?.recent[0] ?? null;
  const isFeaturedToday = Boolean(todayQuery.data?.todayAssignment);

  return (
    <div className="space-y-7">
      {/* Header with Sync Status & Authorized Manual Sync */}
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div className="space-y-1.5">
          <div className="kicker">{'// code_and_explain'}</div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight">
            Daily Problem Rotation
          </h1>
          <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
            <span className="inline-flex items-center gap-1.5 font-medium text-foreground">
              <span
                className={`h-2 w-2 rounded-full ${
                  syncSheet.isPending
                    ? 'bg-sky-500 animate-ping'
                    : syncErrorMsg || todayQuery.data?.integration?.lastStatus === 'FAILED'
                      ? 'bg-rose-500'
                      : 'bg-emerald-500'
                }`}
              />
              {syncSheet.isPending
                ? 'Syncing sheet...'
                : syncErrorMsg || todayQuery.data?.integration?.lastStatus === 'FAILED'
                  ? 'Sync failed'
                  : 'Auto-synced (Daily & Saturday)'}
            </span>
            {todayQuery.data?.integration?.lastSuccessAt && (
              <>
                <span>·</span>
                <span>
                  Last synced{' '}
                  {new Date(todayQuery.data.integration.lastSuccessAt).toLocaleString('en-US', {
                    month: 'short',
                    day: 'numeric',
                    hour: 'numeric',
                    minute: '2-digit',
                  })}
                </span>
              </>
            )}
            {todayQuery.data?.latestRun?.triggeredBy && (
              <>
                <span>·</span>
                <span>by {todayQuery.data.latestRun.triggeredBy.nickname}</span>
              </>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <a
            href={OFFICIAL_ITI_LINKS.problemsSheet.url}
            target="_blank"
            rel="noopener noreferrer"
            className="h-9 px-3 rounded-xl border border-border bg-surface hover:bg-elevated text-xs font-medium inline-flex items-center gap-1.5"
          >
            Sheet <ExternalLink className="h-3.5 w-3.5" />
          </a>
          {canSync && (
            <>
              <button
                type="button"
                disabled={syncSheet.isPending}
                onClick={() => syncSheet.mutate()}
                className={`h-9 px-3.5 rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-60 ${
                  syncErrorMsg
                    ? 'border-rose-500/40 bg-rose-500/10 text-rose-600 dark:text-rose-300'
                    : 'border-border bg-surface hover:bg-elevated'
                }`}
              >
                <RefreshCw className={`h-3.5 w-3.5 ${syncSheet.isPending ? 'animate-spin' : ''}`} />
                {syncSheet.isPending
                  ? 'Syncing...'
                  : syncErrorMsg
                    ? 'Retry Sync'
                    : 'Sync Problem-Solving Schedule'}
              </button>
              <button
                type="button"
                onClick={() => setStaffOpen(true)}
                className="h-9 px-3 rounded-xl bg-sky-500 hover:bg-sky-400 text-[#060A13] text-xs font-bold inline-flex items-center gap-1.5"
              >
                <Shield className="h-3.5 w-3.5" />
                Manage
              </button>
            </>
          )}
        </div>
      </header>

      {syncErrorMsg && (
        <div className="comfy-card border-rose-500/35 bg-rose-500/10 px-4 py-3 flex items-center justify-between gap-3 text-xs">
          <span className="text-rose-700 dark:text-rose-300 font-medium">{syncErrorMsg}</span>
          {canSync && (
            <button
              type="button"
              onClick={() => syncSheet.mutate()}
              className="font-semibold text-rose-700 dark:text-rose-200 underline shrink-0"
            >
              Retry
            </button>
          )}
        </div>
      )}

      {/* View Switcher: Daily Rotation / Weekly Schedule & LeetCode Tracker / Student Progress */}
      <div className="inline-flex rounded-full bg-surface border border-border p-1 gap-1 overflow-x-auto max-w-full">
        {(
          [
            { id: 'daily', label: 'Daily Assignments' },
            { id: 'weekly', label: 'Weekly Schedule & LeetCode' },
            { id: 'students', label: 'Individual Progress' },
          ] as const
        ).map((v) => (
          <button
            key={v.id}
            type="button"
            onClick={() => setTab(v.id)}
            className={`h-8 px-4 rounded-full text-xs font-semibold transition-all shrink-0 ${
              tab === v.id ? 'bg-primary text-white shadow-sm' : 'text-muted hover:text-foreground'
            }`}
          >
            {v.label}
          </button>
        ))}
      </div>

      {tab === 'weekly' && (
        <section className="comfy-card p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-display font-bold text-base">
                Weekly Problem-Solving Schedule & LeetCode Tracker
              </h2>
              <p className="text-xs text-muted">
                LeetCode has no public unauthenticated verification API for private accounts — CloudHub transparently distinguishes self-reported solves from linked submission URLs.
              </p>
            </div>
            <div className="inline-flex rounded-full bg-elevated p-1 gap-1">
              {(['ALL', 'SOLVED', 'UNSOLVED'] as const).map((f) => (
                <button
                  key={f}
                  type="button"
                  onClick={() => setSolveFilter(f)}
                  className={`h-7 px-3 rounded-full text-[11px] font-semibold ${
                    solveFilter === f ? 'bg-primary text-white' : 'text-muted hover:text-foreground'
                  }`}
                >
                  {f === 'ALL' ? 'All' : f === 'SOLVED' ? 'Solved' : 'Unsolved'}
                </button>
              ))}
            </div>
          </div>

          <div className="divide-y divide-border">
            {[
              ...(todayQuery.data?.todayAssignment ? [todayQuery.data.todayAssignment] : []),
              ...(todayQuery.data?.upcoming ?? []),
              ...(todayQuery.data?.recent ?? []),
            ]
              .flatMap((day) =>
                day.slots.map((slot) => ({
                  day,
                  slot,
                  presenterSolve: slot.solves.find((s) => s.memberId === slot.member.id),
                })),
              )
              .filter(({ slot, presenterSolve }) => {
                const isSolved =
                  slot.slotStatus === 'SOLVED' || Boolean(presenterSolve?.solved);
                if (solveFilter === 'SOLVED') return isSolved;
                if (solveFilter === 'UNSOLVED') return !isSolved;
                return true;
              })
              .map(({ day, slot, presenterSolve }) => {
                const isSolved =
                  slot.slotStatus === 'SOLVED' || Boolean(presenterSolve?.solved);
                const verif = presenterSolve?.verificationStatus ?? 'SHEET_SYNCED';
                return (
                  <div
                    key={slot.id}
                    className="py-3.5 flex flex-wrap items-center justify-between gap-3 text-xs"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <span className="font-mono text-[11px] text-primary w-20 shrink-0">
                        {day.dateLabel ?? day.date}
                      </span>
                      <AvatarGlyph avatarId={slot.member.avatar} size="xs" />
                      <div className="min-w-0">
                        <div className="font-semibold truncate">
                          {slot.problemTitle ?? 'Scheduled Problem'}
                        </div>
                        <div className="text-muted">
                          Assigned: <strong className="text-foreground">{slot.member.displayName}</strong>
                          {' · '}
                          {slot.solves.filter((s) => s.solved).length} cohort solves
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <Badge tone={isSolved ? 'emerald' : 'amber'}>
                        {slot.slotStatus ?? (isSolved ? 'SOLVED' : 'SCHEDULED')}
                      </Badge>
                      {isSolved && (
                        <Badge tone={verif === 'EVIDENCE_LINKED' ? 'cyan' : 'slate'}>
                          {verif === 'EVIDENCE_LINKED'
                            ? 'Submission Linked'
                            : verif === 'SELF_REPORTED'
                              ? 'Self-Reported'
                              : 'Sheet Record'}
                        </Badge>
                      )}
                      {slot.problemUrl && (
                        <a
                          href={slot.problemUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="h-8 px-2.5 rounded-xl border border-border bg-surface hover:bg-elevated font-semibold inline-flex items-center gap-1"
                        >
                          LeetCode <ExternalLink className="h-3 w-3" />
                        </a>
                      )}
                      {presenterSolve?.submissionUrl && (
                        <a
                          href={presenterSolve.submissionUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="h-8 px-2.5 rounded-xl border border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 font-semibold inline-flex items-center gap-1"
                        >
                          Solution <ExternalLink className="h-3 w-3" />
                        </a>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          if (!user) {
                            openPersonaSheet();
                            return;
                          }
                          setLcSlotStatus(
                            (slot.slotStatus as typeof lcSlotStatus) ||
                              (isSolved ? 'SOLVED' : 'IN_PROGRESS'),
                          );
                          setLcProblemUrl(slot.problemUrl ?? '');
                          setLcSubmissionUrl(presenterSolve?.submissionUrl ?? '');
                          setLeetcodeSlot({ slot, dateLabel: day.dateLabel ?? day.date });
                        }}
                        className="h-8 px-3 rounded-xl bg-primary/15 text-primary hover:bg-primary/25 font-semibold"
                      >
                        Track Progress
                      </button>
                    </div>
                  </div>
                );
              })}
          </div>
        </section>
      )}

      {tab === 'students' && statsQuery.data && (
        <section className="comfy-card p-5 space-y-3">
          <h2 className="font-display font-bold text-base">Individual Student Rotation & Video Progress</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
            {statsQuery.data.distribution.map((m) => (
              <div
                key={m.id}
                className="rounded-2xl border border-border bg-elevated/60 p-3.5 flex items-center justify-between gap-2"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <AvatarGlyph avatarId={m.avatar} size="sm" />
                  <div className="min-w-0">
                    <div className="text-xs font-bold truncate">{m.displayName}</div>
                    <div className="text-[11px] text-muted">
                      {m.lastDate ? `Last: ${m.lastDate}` : 'Awaiting turn'}
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <Badge tone="blue">{m.turns} turns</Badge>
                  <Badge tone={m.videos > 0 ? 'emerald' : 'slate'}>{m.videos} vid</Badge>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Event Poster Hero — Today's (or Latest) Pair */}
      {todayQuery.isLoading ? (
        <Skeleton className="h-64 w-full rounded-3xl" />
      ) : featured ? (
        <section className="rounded-3xl border border-sky-500/30 bg-gradient-to-br from-sky-500/10 via-surface to-indigo-500/10 dark:from-[#0E1930] dark:via-surface dark:to-surface p-5 sm:p-6 space-y-5 shadow-soft dark:shadow-xl dark:shadow-black/30">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="h-2 w-2 rounded-full bg-sky-500 dark:bg-sky-400 animate-pulse" />
              <span className="font-mono text-xs uppercase tracking-widest text-sky-700 dark:text-sky-400">
                {isFeaturedToday ? "Today's Problem Warriors" : 'Latest Completed Session'}
              </span>
            </div>
            <Badge tone="cyan">
              <Calendar className="h-3 w-3" />
              {featured.dateLabel ?? featured.date}
            </Badge>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            {featured.slots.map((slot) => {
              const slotVideo = featured.videoSubmissions.find((v) => v.slotId === slot.id);
              const solvedCount = slot.solves.filter((s) => s.solved).length;
              return (
                <div
                  key={slot.id}
                  className="rounded-2xl border border-border bg-elevated p-4 flex flex-col justify-between gap-3"
                >
                  <div className="flex items-center gap-3">
                    <AvatarGlyph avatarId={slot.member.avatar} size="lg" />
                    <div className="min-w-0">
                      <div className="font-display text-lg font-bold truncate">
                        {slot.member.displayName}
                      </div>
                      <div className="font-mono text-[10.5px] text-muted">
                        {solvedCount > 0 ? `${solvedCount} cohort members solved` : 'Presenter slot'}
                      </div>
                    </div>
                  </div>

                  {slot.problemTitle && (
                    <div className="rounded-xl bg-surface border border-border px-3 py-2 text-xs flex items-center justify-between gap-2">
                      <span className="font-medium truncate">{slot.problemTitle}</span>
                      {slot.problemUrl && (
                        <a
                          href={slot.problemUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-sky-400 shrink-0 hover:underline inline-flex items-center gap-0.5"
                        >
                          Open <ExternalLink className="h-3 w-3" />
                        </a>
                      )}
                    </div>
                  )}

                  {slotVideo ? (
                    <div className="flex items-center justify-between gap-2 pt-1">
                      <Badge tone={REVIEW_BADGE[slotVideo.reviewStatus]?.tone ?? 'cyan'}>
                        {REVIEW_BADGE[slotVideo.reviewStatus]?.label ?? slotVideo.reviewStatus}
                      </Badge>
                      <button
                        type="button"
                        onClick={() => setPlayerVideo(slotVideo)}
                        className="h-8 px-3 rounded-xl bg-sky-500/15 text-sky-400 hover:bg-sky-500/25 text-xs font-semibold inline-flex items-center gap-1"
                      >
                        <Play className="h-3.5 w-3.5 fill-current" />
                        Watch
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        if (!user) {
                          openPersonaSheet();
                          return;
                        }
                        setSelectedSlotId(slot.id);
                        setSubmitTarget(featured);
                      }}
                      className="h-9 rounded-xl border border-dashed border-sky-400/40 hover:bg-sky-500/10 text-sky-400 text-xs font-semibold inline-flex items-center justify-center gap-1.5"
                    >
                      <Video className="h-3.5 w-3.5" />
                      Submit YouTube Video
                    </button>
                  )}
                </div>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-border/60">
            <span className="text-xs text-muted">
              Your turn is coming. Better warm up your keyboard.
            </span>
            <button
              type="button"
              onClick={() => {
                if (!user) {
                  openPersonaSheet();
                  return;
                }
                setSelectedSlotId(featured.slots[0]?.id ?? '');
                setSubmitTarget(featured);
              }}
              className="h-9 px-3.5 rounded-xl bg-elevated hover:bg-sky-500/20 text-xs font-semibold inline-flex items-center gap-1.5"
            >
              <Plus className="h-3.5 w-3.5" />
              Add Video Link
            </button>
          </div>
        </section>
      ) : (
        <section className="rounded-3xl border border-dashed border-border bg-surface p-8 text-center space-y-3">
          <PlayCircle className="h-10 w-10 text-sky-400 mx-auto" />
          <h2 className="font-display text-lg font-bold">No rotation data synced yet</h2>
          <p className="text-xs text-muted max-w-md mx-auto">
            Sync the ITI Problem-Solving spreadsheet from the Sync Console (or import your roster) to populate daily pairs, completion tracking, and YouTube explanations.
          </p>
        </section>
      )}

      {/* Compact Non-Toxic Cohort Stats */}
      {statsQuery.data && (
        <section className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
          {[
            { label: 'Completed Days', value: statsQuery.data.completedSessions, tone: 'text-emerald-400' },
            { label: 'Videos Submitted', value: statsQuery.data.videosSubmitted, tone: 'text-sky-400' },
            { label: 'Awaiting Review', value: statsQuery.data.videosAwaitingReview, tone: 'text-amber-400' },
            {
              label: 'Rotation Coverage',
              value: `${statsQuery.data.activeMembersWithTurn}/${statsQuery.data.activeMembersTotal}`,
              tone: 'text-violet-400',
            },
          ].map((stat) => (
            <div key={stat.label} className="rounded-2xl border border-border bg-surface p-3.5">
              <div className={`font-display text-2xl font-bold ${stat.tone}`}>{stat.value}</div>
              <div className="font-mono text-[10px] uppercase tracking-wider text-muted mt-1">
                {stat.label}
              </div>
            </div>
          ))}
        </section>
      )}

      {/* Upcoming Pairs */}
      {(todayQuery.data?.upcoming.length ?? 0) > 0 && (
        <section className="space-y-3">
          <h2 className="font-mono text-xs uppercase tracking-widest text-muted">
            Up Next in the Rotation
          </h2>
          <div className="divide-y divide-border rounded-2xl border border-border bg-surface overflow-hidden">
            {todayQuery.data!.upcoming.map((day) => (
              <div key={day.id} className="p-3.5 flex items-center justify-between gap-3">
                <div className="font-mono text-xs text-sky-400 w-24 shrink-0">
                  {day.dateLabel ?? day.date}
                </div>
                <div className="flex flex-wrap items-center gap-2 flex-1 min-w-0">
                  {day.slots.map((s) => (
                    <span
                      key={s.id}
                      className="inline-flex items-center gap-1.5 rounded-full bg-elevated border border-border pl-1 pr-2.5 py-0.5 text-xs font-medium"
                    >
                      <AvatarGlyph avatarId={s.member.avatar} size="xs" />
                      {s.member.displayName}
                    </span>
                  ))}
                </div>
                <Badge tone="slate">{day.source}</Badge>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Recent Sessions Video Strip */}
      {(todayQuery.data?.recent.length ?? 0) > 0 && (
        <section className="space-y-3">
          <h2 className="font-mono text-xs uppercase tracking-widest text-muted">
            Previous Daily Sessions
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {todayQuery.data!.recent.map((day) => (
              <article key={day.id} className="rounded-2xl border border-border bg-surface p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-xs font-semibold text-sky-400">
                    {day.dateLabel ?? day.date}
                  </span>
                  <Badge tone={day.videoSubmissions.length > 0 ? 'emerald' : 'slate'}>
                    {day.videoSubmissions.length} video{day.videoSubmissions.length === 1 ? '' : 's'}
                  </Badge>
                </div>

                <div className="space-y-2">
                  {day.slots.map((s) => {
                    const vid = day.videoSubmissions.find((v) => v.slotId === s.id);
                    return (
                      <div key={s.id} className="flex items-center justify-between gap-2 text-xs">
                        <div className="min-w-0">
                          <span className="font-semibold">{s.member.displayName}</span>
                          {s.problemTitle && (
                            <span className="text-muted"> · {s.problemTitle}</span>
                          )}
                        </div>
                        {vid && (
                          <button
                            type="button"
                            onClick={() => setPlayerVideo(vid)}
                            className="text-sky-400 font-semibold shrink-0 hover:underline inline-flex items-center gap-1"
                          >
                            <Play className="h-3 w-3 fill-current" /> Play
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              </article>
            ))}
          </div>
        </section>
      )}

      {/* Rotation Fairness Overview */}
      {statsQuery.data && statsQuery.data.distribution.length > 0 && (
        <section className="rounded-2xl border border-border bg-surface p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-mono text-xs uppercase tracking-widest text-muted flex items-center gap-1.5">
              <Users className="h-3.5 w-3.5" />
              Rotation Fairness ({statsQuery.data.activeMembersTotal} active)
            </h2>
            <Badge tone={statsQuery.data.fairnessSpread <= 1 ? 'emerald' : 'amber'}>
              Spread: ±{statsQuery.data.fairnessSpread} turn
            </Badge>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {statsQuery.data.distribution.map((m) => (
              <span
                key={m.id}
                className={`inline-flex items-center gap-1.5 rounded-lg border px-2 py-1 text-[11px] ${
                  m.turns > 0
                    ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                    : 'border-border bg-canvas text-muted'
                }`}
              >
                <span className="font-medium">{m.displayName}</span>
                <span className="font-mono opacity-80">{m.turns}×</span>
              </span>
            ))}
          </div>
        </section>
      )}

      {/* Full-Screen / Mobile-Friendly YouTube Player Modal */}
      {playerVideo && (
        <div
          className="fixed inset-0 z-50 bg-black/90 backdrop-blur-md flex flex-col justify-center p-4"
          role="dialog"
          aria-modal="true"
          onClick={() => setPlayerVideo(null)}
        >
          <div
            className="w-full max-w-3xl mx-auto rounded-2xl border border-border bg-surface overflow-hidden shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-3 px-4 py-3 border-b border-border">
              <div className="min-w-0">
                <div className="text-sm font-semibold truncate">{playerVideo.title}</div>
                <div className="text-[11px] text-muted">
                  Review status: {REVIEW_BADGE[playerVideo.reviewStatus]?.label ?? playerVideo.reviewStatus}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setPlayerVideo(null)}
                aria-label="Close video"
                className="h-9 w-9 rounded-xl border border-border inline-flex items-center justify-center hover:bg-elevated"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="aspect-video bg-black w-full">
              {playerVideo.embedUrl ? (
                <iframe
                  src={playerVideo.embedUrl}
                  title={playerVideo.title}
                  className="w-full h-full"
                  allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                  allowFullScreen
                />
              ) : (
                <div className="w-full h-full flex items-center justify-center text-sm text-muted p-6 text-center">
                  Inline embed unavailable for this link. Open it directly on YouTube below.
                </div>
              )}
            </div>

            <div className="px-4 py-3 flex flex-wrap items-center justify-between gap-2 border-t border-border">
              {playerVideo.youtubeUrl && (
                <a
                  href={playerVideo.youtubeUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="h-9 px-3.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-semibold inline-flex items-center gap-1.5"
                >
                  Open on YouTube <ExternalLink className="h-3.5 w-3.5" />
                </a>
              )}
              {isStaff && (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => reviewVideo.mutate({ id: playerVideo.id, status: 'APPROVED' })}
                    className="h-9 px-3 rounded-xl bg-emerald-500/20 text-emerald-400 text-xs font-semibold inline-flex items-center gap-1"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" /> Approve
                  </button>
                  <button
                    type="button"
                    onClick={() => reviewVideo.mutate({ id: playerVideo.id, status: 'NEEDS_CORRECTION' })}
                    className="h-9 px-3 rounded-xl bg-rose-500/20 text-rose-400 text-xs font-semibold"
                  >
                    Needs Fix
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Submit YouTube Video Bottom Sheet */}
      <BottomSheet
        open={Boolean(submitTarget)}
        onClose={() => setSubmitTarget(null)}
        title="Submit YouTube Explanation"
        subtitle={submitTarget ? `Session: ${submitTarget.dateLabel ?? submitTarget.date}` : undefined}
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            submitVideo.mutate();
          }}
          className="space-y-3.5"
        >
          {submitTarget && submitTarget.slots.length > 0 && (
            <div>
              <label className="block text-xs text-muted mb-1">Presenter Slot</label>
              <select
                value={selectedSlotId}
                onChange={(e) => setSelectedSlotId(e.target.value)}
                className="w-full h-10 rounded-xl bg-canvas border border-border px-3 text-xs"
              >
                {submitTarget.slots.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.member.displayName}{s.problemTitle ? ` — ${s.problemTitle}` : ''}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div>
            <label className="block text-xs text-muted mb-1">YouTube Video URL</label>
            <input
              type="url"
              required
              value={youtubeUrl}
              onChange={(e) => setYoutubeUrl(e.target.value)}
              placeholder="https://www.youtube.com/watch?v=... or https://youtu.be/..."
              className="w-full h-11 rounded-xl bg-canvas border border-border px-3 text-sm"
            />
            {parsedPreview && (
              <div className="mt-2 rounded-xl overflow-hidden border border-border bg-canvas flex items-center gap-3 p-2">
                <img
                  src={parsedPreview.thumbnailUrl}
                  alt="YouTube preview"
                  className="w-24 aspect-video object-cover rounded-lg"
                />
                <div className="text-[11px] font-mono text-emerald-400">
                  Valid YouTube ID: {parsedPreview.videoId}
                </div>
              </div>
            )}
          </div>

          <div>
            <label className="block text-xs text-muted mb-1">Video Title</label>
            <input
              type="text"
              required
              minLength={3}
              value={videoTitle}
              onChange={(e) => setVideoTitle(e.target.value)}
              placeholder="e.g. LeetCode 110 — Balanced Binary Tree Explained"
              className="w-full h-11 rounded-xl bg-canvas border border-border px-3 text-sm"
            />
          </div>

          <div>
            <label className="block text-xs text-muted mb-1">Notes (optional)</label>
            <textarea
              rows={2}
              value={videoDesc}
              onChange={(e) => setVideoDesc(e.target.value)}
              placeholder="Time complexity, key trick, timestamps..."
              className="w-full rounded-xl bg-canvas border border-border p-3 text-xs"
            />
          </div>

          <button
            type="submit"
            disabled={submitVideo.isPending || !parsedPreview}
            className="w-full h-11 rounded-xl bg-sky-500 hover:bg-sky-400 disabled:opacity-50 text-[#060A13] text-sm font-bold"
          >
            {submitVideo.isPending ? 'Submitting...' : 'Submit for Review'}
          </button>
        </form>
      </BottomSheet>

      {/* Staff Rotation Generator Sheet */}
      <BottomSheet
        open={staffOpen}
        onClose={() => setStaffOpen(false)}
        title="Manage Rotation"
        subtitle="Generate fair upcoming pairs without overwriting published history"
      >
        <div className="space-y-4">
          <div className="space-y-2">
            <label className="block text-xs text-muted">Generate next 14 days starting from</label>
            <input
              type="date"
              value={genFrom}
              onChange={(e) => setGenFrom(e.target.value)}
              className="w-full h-11 rounded-xl bg-canvas border border-border px-3 text-sm"
            />
            <button
              type="button"
              disabled={generateRotation.isPending}
              onClick={() => generateRotation.mutate()}
              className="w-full h-11 rounded-xl bg-sky-500 hover:bg-sky-400 text-[#060A13] text-sm font-bold"
            >
              {generateRotation.isPending ? 'Generating...' : 'Generate Fair Rotation'}
            </button>
          </div>
          <p className="text-xs text-muted leading-relaxed">
            The fairness queue selects 2 distinct active, non-absent members per training day based on fewest total turns and longest wait since their last session.
          </p>
        </div>
      </BottomSheet>
      {/* Honest LeetCode Completion & Submission Drawer */}
      <BottomSheet
        open={Boolean(leetcodeSlot)}
        onClose={() => setLeetcodeSlot(null)}
        title="Track LeetCode Problem Progress"
        subtitle={
          leetcodeSlot
            ? `${leetcodeSlot.dateLabel} · ${leetcodeSlot.slot.problemTitle ?? 'Assigned Problem'}`
            : ''
        }
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            saveLeetcodeProgress.mutate();
          }}
          className="space-y-4 text-xs"
        >
          <div className="rounded-xl bg-elevated border border-border p-3 text-muted leading-relaxed">
            CloudHub never asks for your LeetCode password or scrapes private accounts. Attach your LeetCode submission or GitHub solution link to mark completion as <strong className="text-foreground">Submission Linked</strong>, or save without a link as <strong className="text-foreground">Self-Reported</strong>.
          </div>

          <div>
            <label className="block font-semibold text-foreground mb-1.5">Problem Status</label>
            <select
              value={lcSlotStatus}
              onChange={(e) => setLcSlotStatus(e.target.value as typeof lcSlotStatus)}
              className="w-full h-10 rounded-xl px-3 text-xs"
            >
              <option value="SCHEDULED">Scheduled</option>
              <option value="IN_PROGRESS">In Progress</option>
              <option value="SOLVED">Solved</option>
              <option value="SKIPPED">Skipped</option>
              <option value="REASSIGNED">Reassigned</option>
            </select>
          </div>

          <div>
            <label className="block font-semibold text-foreground mb-1.5">
              LeetCode Problem URL
            </label>
            <input
              type="url"
              value={lcProblemUrl}
              onChange={(e) => setLcProblemUrl(e.target.value)}
              placeholder="https://leetcode.com/problems/..."
              className="w-full h-10 rounded-xl px-3 text-xs"
            />
          </div>

          <div>
            <label className="block font-semibold text-foreground mb-1.5">
              LeetCode Submission or GitHub Solution URL (evidence)
            </label>
            <input
              type="url"
              value={lcSubmissionUrl}
              onChange={(e) => setLcSubmissionUrl(e.target.value)}
              placeholder="https://leetcode.com/problems/.../submissions/... or GitHub URL"
              className="w-full h-10 rounded-xl px-3 text-xs"
            />
          </div>

          <button
            type="submit"
            disabled={saveLeetcodeProgress.isPending}
            className="w-full h-11 rounded-full bg-primary hover:bg-primary-hover text-white font-semibold text-sm"
          >
            {saveLeetcodeProgress.isPending ? 'Saving...' : 'Save LeetCode Progress'}
          </button>
        </form>
      </BottomSheet>
    </div>
  );
}
