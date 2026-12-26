'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, Code2, ExternalLink, HelpCircle, Search } from 'lucide-react';
import type { ProgressStatus } from '@cloudhub/shared';
import { apiFetch } from '@/lib/api';
import { useApp } from '@/components/Providers';
import { Badge, Skeleton } from '@/components/ui/Badge';
import { BottomSheet } from '@/components/ui/BottomSheet';

interface ProblemItem {
  id: string;
  problemNumber: string | null;
  title: string;
  statement: string | null;
  topic: string | null;
  difficulty: string;
  deadlineAt: string | null;
  externalUrl: string | null;
  openHelpCount: number;
  myProgress: {
    status: ProgressStatus;
    notes: string | null;
    solutionUrl: string | null;
  };
}

const STATUS_META: Record<
  ProgressStatus,
  { label: string; tone: 'slate' | 'amber' | 'emerald' | 'rose' | 'cyan' }
> = {
  NOT_STARTED: { label: 'Not Started', tone: 'slate' },
  IN_PROGRESS: { label: 'In Progress', tone: 'amber' },
  SOLVED: { label: 'Solved', tone: 'emerald' },
  NEED_HELP: { label: 'Need Help', tone: 'rose' },
  REVIEWED: { label: 'Reviewed', tone: 'cyan' },
};

export default function ProblemsPage() {
  const { user, openPersonaSheet, toast } = useApp();
  const queryClient = useQueryClient();
  const [search, setSearch] = useState('');
  const [topic, setTopic] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [activeProblem, setActiveProblem] = useState<ProblemItem | null>(null);

  const query = useQuery({
    queryKey: ['problems', topic, statusFilter, search],
    queryFn: () => {
      const params = new URLSearchParams();
      if (topic !== 'ALL') params.set('topic', topic);
      if (statusFilter !== 'ALL') params.set('status', statusFilter);
      if (search.trim()) params.set('search', search.trim());
      return apiFetch<{ problems: ProblemItem[]; topics: string[] }>(
        `/problems?${params.toString()}`,
      );
    },
  });

  const statsQuery = useQuery({
    queryKey: ['problems', 'stats'],
    queryFn: () =>
      apiFetch<{
        total: number;
        completionRate: number;
        solvedThisWeek: number;
        byStatus: Record<string, number>;
      }>('/problems/stats'),
    enabled: Boolean(user),
  });

  const updateStatus = useMutation({
    mutationFn: ({ id, status }: { id: string; status: ProgressStatus }) =>
      apiFetch(`/problems/${id}/progress`, { method: 'PUT', json: { status } }),
    onSuccess: async () => {
      setActiveProblem(null);
      toast('Progress updated!', 'success');
      await queryClient.invalidateQueries({ queryKey: ['problems'] });
      await queryClient.invalidateQueries({ queryKey: ['home'] });
    },
    onError: (err: Error) => toast(err.message, 'error'),
  });

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-bold tracking-tight flex items-center gap-2">
          <Code2 className="h-5 w-5 text-primary" />
          Problem Solving
        </h1>
        <p className="text-xs text-muted mt-0.5">
          Shared supervisor problem sets with your private personal progress
        </p>
      </div>

      {/* Personal progress bar */}
      {user && statsQuery.data && (
        <div className="rounded-2xl border border-border bg-surface p-4 space-y-2">
          <div className="flex items-center justify-between text-xs">
            <span className="font-semibold">
              Your Completion: {statsQuery.data.completionRate}%
            </span>
            <span className="text-muted">
              {statsQuery.data.solvedThisWeek} solved this week
            </span>
          </div>
          <div className="h-2 w-full rounded-full bg-elevated overflow-hidden">
            <div
              className="h-full rounded-full bg-gradient-to-r from-primary to-emerald-400"
              style={{ width: `${statsQuery.data.completionRate}%` }}
            />
          </div>
        </div>
      )}

      {/* Search & Filter chips */}
      <div className="space-y-2.5">
        <div className="relative">
          <Search className="h-4 w-4 text-muted absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search problems by title, #ID, or topic..."
            className="w-full h-11 rounded-xl bg-surface border border-border pl-10 pr-4 text-sm text-foreground placeholder:text-muted/60 focus:outline-none focus:border-primary"
          />
        </div>

        <div className="flex gap-1.5 overflow-x-auto no-scrollbar pb-1">
          {['ALL', ...(query.data?.topics ?? [])].map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => setTopic(t)}
              className={`h-8 px-3 rounded-full text-xs font-medium shrink-0 transition-colors ${
                topic === t
                  ? 'bg-primary text-white'
                  : 'bg-surface border border-border text-muted hover:text-foreground'
              }`}
            >
              {t === 'ALL' ? 'All Topics' : t}
            </button>
          ))}
        </div>

        {user && (
          <div className="flex gap-1.5 overflow-x-auto no-scrollbar pb-1">
            {(['ALL', 'NOT_STARTED', 'IN_PROGRESS', 'SOLVED', 'NEED_HELP', 'REVIEWED'] as const).map(
              (st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setStatusFilter(st)}
                  className={`h-8 px-3 rounded-full text-xs font-medium shrink-0 transition-colors ${
                    statusFilter === st
                      ? 'bg-accent text-[#070B14] font-semibold'
                      : 'bg-surface border border-border text-muted hover:text-foreground'
                  }`}
                >
                  {st === 'ALL' ? 'All Statuses' : STATUS_META[st].label}
                </button>
              ),
            )}
          </div>
        )}
      </div>

      {/* Problem List */}
      {query.isLoading ? (
        <div className="space-y-3">
          <Skeleton className="h-28 w-full" />
          <Skeleton className="h-28 w-full" />
        </div>
      ) : (query.data?.problems.length ?? 0) === 0 ? (
        <div className="rounded-2xl border border-border bg-surface p-8 text-center text-sm text-muted">
          No problems match your filters.
        </div>
      ) : (
        <div className="space-y-3">
          {query.data?.problems.map((p) => {
            const meta = STATUS_META[p.myProgress.status] ?? STATUS_META.NOT_STARTED;
            return (
              <article
                key={p.id}
                className="rounded-2xl border border-border bg-surface p-4 space-y-2.5"
              >
                <div className="flex items-start justify-between gap-2">
                  <Link href={`/problems/${p.id}`} className="min-w-0 flex-1 group">
                    <div className="flex items-center gap-2 flex-wrap">
                      {p.problemNumber && (
                        <span className="font-mono text-xs font-semibold text-accent">
                          {p.problemNumber}
                        </span>
                      )}
                      {p.topic && <Badge tone="blue">{p.topic}</Badge>}
                      <Badge
                        tone={
                          p.difficulty === 'EASY'
                            ? 'emerald'
                            : p.difficulty === 'MEDIUM'
                              ? 'amber'
                              : p.difficulty === 'HARD'
                                ? 'rose'
                                : 'slate'
                        }
                      >
                        {p.difficulty}
                      </Badge>
                    </div>
                    <h2 className="text-base font-semibold mt-1 group-hover:text-primary transition-colors">
                      {p.title}
                    </h2>
                  </Link>

                  <button
                    type="button"
                    onClick={() => {
                      if (!user) {
                        openPersonaSheet();
                        return;
                      }
                      setActiveProblem(p);
                    }}
                    className="shrink-0"
                  >
                    <Badge tone={meta.tone}>{meta.label} ▾</Badge>
                  </button>
                </div>

                {p.statement && (
                  <p className="text-xs text-muted line-clamp-2">{p.statement}</p>
                )}

                <div className="flex items-center justify-between gap-2 pt-1 text-xs text-muted">
                  <div className="flex items-center gap-3">
                    {p.deadlineAt && (
                      <span>Due {new Date(p.deadlineAt).toLocaleDateString()}</span>
                    )}
                    {p.openHelpCount > 0 && (
                      <span className="inline-flex items-center gap-1 text-amber-400">
                        <HelpCircle className="h-3.5 w-3.5" />
                        {p.openHelpCount} help
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-3">
                    {p.externalUrl && (
                      <a
                        href={p.externalUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 hover:text-foreground"
                      >
                        Link <ExternalLink className="h-3 w-3" />
                      </a>
                    )}
                    <Link href={`/problems/${p.id}`} className="text-primary font-semibold">
                      Details →
                    </Link>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Quick Status Bottom Sheet */}
      <BottomSheet
        open={Boolean(activeProblem)}
        onClose={() => setActiveProblem(null)}
        title={activeProblem?.title ?? 'Update Status'}
        subtitle="Only your personal progress is updated — never affects other students."
      >
        <div className="space-y-2">
          {(Object.keys(STATUS_META) as ProgressStatus[]).map((statusKey) => {
            const meta = STATUS_META[statusKey];
            const isCurrent = activeProblem?.myProgress.status === statusKey;
            return (
              <button
                key={statusKey}
                type="button"
                disabled={updateStatus.isPending}
                onClick={() =>
                  activeProblem && updateStatus.mutate({ id: activeProblem.id, status: statusKey })
                }
                className={`w-full h-12 px-4 rounded-xl border flex items-center justify-between text-sm font-medium transition-colors ${
                  isCurrent
                    ? 'border-primary bg-primary/15 text-foreground'
                    : 'border-border bg-canvas hover:bg-elevated'
                }`}
              >
                <span>{meta.label}</span>
                {isCurrent && <CheckCircle2 className="h-4 w-4 text-primary" />}
              </button>
            );
          })}
        </div>
      </BottomSheet>
    </div>
  );
}
