'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Check, ExternalLink, HelpCircle, Save } from 'lucide-react';
import type { ProgressStatus } from '@cloudhub/shared';
import { apiFetch } from '@/lib/api';
import { useApp } from '@/components/Providers';
import { Badge, Skeleton } from '@/components/ui/Badge';

interface ProblemDetail {
  id: string;
  problemNumber: string | null;
  title: string;
  statement: string | null;
  description: string | null;
  topic: string | null;
  difficulty: string;
  deadlineAt: string | null;
  references: string[];
  externalUrl: string | null;
  extraColumns: Record<string, string>;
  myProgress: {
    status: ProgressStatus;
    notes: string | null;
    solutionUrl: string | null;
    leetcodeUrl?: string | null;
    verificationStatus?: string;
    solvedAt?: string | null;
  };
  helpRequests: Array<{
    id: string;
    message: string;
    isResolved: boolean;
    createdAt: string;
    user: { id: string; nickname: string; avatar: string; title: string };
  }>;
}

export default function ProblemDetailPage() {
  const { id } = useParams<{ id: string }>();
  const { user, openPersonaSheet, toast } = useApp();
  const queryClient = useQueryClient();

  const [status, setStatus] = useState<ProgressStatus>('NOT_STARTED');
  const [notes, setNotes] = useState('');
  const [solutionUrl, setSolutionUrl] = useState('');
  const [leetcodeUrl, setLeetcodeUrl] = useState('');
  const [helpMsg, setHelpMsg] = useState('');

  const query = useQuery({
    queryKey: ['problem', id],
    queryFn: () => apiFetch<{ problem: ProblemDetail }>(`/problems/${id}`),
  });

  useEffect(() => {
    if (query.data?.problem) {
      setStatus(query.data.problem.myProgress.status);
      setNotes(query.data.problem.myProgress.notes ?? '');
      setSolutionUrl(query.data.problem.myProgress.solutionUrl ?? '');
      setLeetcodeUrl(
        query.data.problem.myProgress.leetcodeUrl ?? query.data.problem.externalUrl ?? '',
      );
    }
  }, [query.data]);

  const saveProgress = useMutation({
    mutationFn: () =>
      apiFetch(`/problems/${id}/progress`, {
        method: 'PUT',
        json: {
          status,
          notes: notes || null,
          solutionUrl: solutionUrl || null,
          leetcodeUrl: leetcodeUrl || null,
        },
      }),
    onSuccess: async () => {
      toast('Personal progress saved!', 'success');
      await queryClient.invalidateQueries({ queryKey: ['problem', id] });
      await queryClient.invalidateQueries({ queryKey: ['problems'] });
    },
    onError: (err: Error) => toast(err.message, 'error'),
  });

  const postHelp = useMutation({
    mutationFn: () =>
      apiFetch(`/problems/${id}/help`, { method: 'POST', json: { message: helpMsg } }),
    onSuccess: async () => {
      setHelpMsg('');
      toast('Help request posted to cohort!', 'success');
      await queryClient.invalidateQueries({ queryKey: ['problem', id] });
    },
    onError: (err: Error) => toast(err.message, 'error'),
  });

  const resolveHelp = useMutation({
    mutationFn: (helpId: string) =>
      apiFetch(`/problems/help/${helpId}/resolve`, { method: 'PATCH' }),
    onSuccess: async () => {
      toast('Marked resolved', 'success');
      await queryClient.invalidateQueries({ queryKey: ['problem', id] });
    },
  });

  if (query.isLoading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-10 w-32" />
        <Skeleton className="h-48 w-full" />
      </div>
    );
  }

  const p = query.data?.problem;
  if (!p) {
    return <p className="text-sm text-muted">Problem not found.</p>;
  }

  return (
    <div className="space-y-5">
      <Link
        href="/problems"
        className="inline-flex items-center gap-1.5 text-xs font-semibold text-muted hover:text-foreground"
      >
        <ArrowLeft className="h-4 w-4" />
        Back to Problems
      </Link>

      {/* Shared Supervisor Problem Definition */}
      <section className="rounded-2xl border border-border bg-surface p-4 sm:p-5 space-y-3">
        <div className="flex items-center gap-2 flex-wrap">
          {p.problemNumber && (
            <span className="font-mono text-xs font-bold text-accent">{p.problemNumber}</span>
          )}
          {p.topic && <Badge tone="blue">{p.topic}</Badge>}
          <Badge tone="slate">{p.difficulty}</Badge>
          {p.deadlineAt && (
            <Badge tone="amber">Due {new Date(p.deadlineAt).toLocaleDateString()}</Badge>
          )}
        </div>

        <h1 className="text-xl font-bold">{p.title}</h1>
        {p.statement && <p className="text-sm text-foreground/90 whitespace-pre-wrap">{p.statement}</p>}
        {p.description && <p className="text-xs text-muted">{p.description}</p>}

        {Object.keys(p.extraColumns ?? {}).length > 0 && (
          <div className="rounded-xl bg-canvas border border-border p-3 space-y-1 text-xs">
            {Object.entries(p.extraColumns).map(([k, v]) => (
              <div key={k}>
                <span className="font-semibold text-muted">{k}: </span>
                <span>{v}</span>
              </div>
            ))}
          </div>
        )}

        <div className="flex flex-wrap gap-3 pt-1">
          {p.externalUrl && (
            <a
              href={p.externalUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="h-9 px-3.5 rounded-xl bg-elevated hover:bg-primary/20 text-xs font-semibold inline-flex items-center gap-1.5"
            >
              Open Problem Link <ExternalLink className="h-3.5 w-3.5" />
            </a>
          )}
        </div>
      </section>

      {/* Personal Progress & Honest LeetCode Evidence Editor */}
      <section className="rounded-2xl border border-border bg-surface p-4 sm:p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-semibold">Your Personal Progress & LeetCode Tracking</h2>
          {(p.myProgress.status === 'SOLVED' || p.myProgress.status === 'REVIEWED') && (
            <Badge tone={p.myProgress.verificationStatus === 'EVIDENCE_LINKED' ? 'emerald' : 'slate'}>
              {p.myProgress.verificationStatus === 'EVIDENCE_LINKED'
                ? 'Submission URL Linked'
                : 'Self-Reported Completion'}
            </Badge>
          )}
        </div>
        {!user ? (
          <div className="text-xs text-muted space-y-2">
            <p>Create a persona to save your status, private notes, and GitHub solution link.</p>
            <button
              type="button"
              onClick={openPersonaSheet}
              className="h-9 px-3.5 rounded-xl bg-primary text-white font-semibold"
            >
              Create Persona
            </button>
          </div>
        ) : (
          <div className="space-y-3">
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-1.5">
              {(
                ['NOT_STARTED', 'IN_PROGRESS', 'SOLVED', 'NEED_HELP', 'REVIEWED'] as ProgressStatus[]
              ).map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setStatus(st)}
                  className={`h-9 rounded-xl border text-xs font-semibold transition-colors ${
                    status === st
                      ? 'border-primary bg-primary text-white'
                      : 'border-border bg-canvas text-muted hover:text-foreground'
                  }`}
                >
                  {st.replace(/_/g, ' ')}
                </button>
              ))}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-muted mb-1">
                  LeetCode Problem URL (optional)
                </label>
                <input
                  type="url"
                  value={leetcodeUrl}
                  onChange={(e) => setLeetcodeUrl(e.target.value)}
                  placeholder="https://leetcode.com/problems/..."
                  className="w-full h-10 rounded-xl bg-canvas border border-border px-3 text-xs text-foreground"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-muted mb-1">
                  LeetCode Submission / GitHub Solution Link (evidence)
                </label>
                <input
                  type="url"
                  value={solutionUrl}
                  onChange={(e) => setSolutionUrl(e.target.value)}
                  placeholder="https://leetcode.com/.../submissions/... or GitHub URL"
                  className="w-full h-10 rounded-xl bg-canvas border border-border px-3 text-xs text-foreground"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-muted mb-1">Personal Notes</label>
              <textarea
                rows={3}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Approach, edge cases, commands used..."
                className="w-full rounded-xl bg-canvas border border-border p-3 text-xs text-foreground"
              />
            </div>

            <button
              type="button"
              disabled={saveProgress.isPending}
              onClick={() => saveProgress.mutate()}
              className="h-10 px-4 rounded-xl bg-primary hover:bg-primary-hover text-white text-xs font-semibold inline-flex items-center gap-1.5"
            >
              <Save className="h-4 w-4" />
              {saveProgress.isPending ? 'Saving...' : 'Save Personal Progress'}
            </button>
          </div>
        )}
      </section>

      {/* Cohort Help Requests */}
      <section className="rounded-2xl border border-border bg-surface p-4 sm:p-5 space-y-3">
        <h2 className="text-sm font-semibold flex items-center gap-2">
          <HelpCircle className="h-4 w-4 text-amber-400" />
          Cohort Help Requests
        </h2>

        {user && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (helpMsg.trim().length >= 5) postHelp.mutate();
            }}
            className="flex gap-2"
          >
            <input
              type="text"
              value={helpMsg}
              onChange={(e) => setHelpMsg(e.target.value)}
              placeholder="Stuck on a test case or command? Ask the track..."
              className="flex-1 h-10 rounded-xl bg-canvas border border-border px-3 text-xs text-foreground"
            />
            <button
              type="submit"
              disabled={postHelp.isPending || helpMsg.trim().length < 5}
              className="h-10 px-3.5 rounded-xl bg-amber-500 hover:bg-amber-600 disabled:opacity-50 text-[#070B14] text-xs font-semibold shrink-0"
            >
              Ask Help
            </button>
          </form>
        )}

        <div className="space-y-2">
          {p.helpRequests.length === 0 ? (
            <p className="text-xs text-muted">No help requests yet.</p>
          ) : (
            p.helpRequests.map((h) => (
              <div
                key={h.id}
                className="rounded-xl bg-canvas border border-border p-3 flex items-start justify-between gap-2"
              >
                <div className="space-y-1">
                  <div className="text-xs font-semibold">
                    {h.user.nickname}{' '}
                    <span className="text-muted font-normal">· {h.user.title}</span>
                  </div>
                  <p className="text-xs text-foreground/90">{h.message}</p>
                </div>
                {h.isResolved ? (
                  <Badge tone="emerald">Resolved</Badge>
                ) : (
                  user &&
                  (user.id === h.user.id || user.role === 'ADMIN' || user.role === 'MODERATOR') && (
                    <button
                      type="button"
                      onClick={() => resolveHelp.mutate(h.id)}
                      className="h-7 px-2.5 rounded-lg bg-emerald-500/15 text-emerald-400 text-[11px] font-semibold inline-flex items-center gap-1 shrink-0"
                    >
                      <Check className="h-3 w-3" /> Resolve
                    </button>
                  )
                )}
              </div>
            ))
          )}
        </div>
      </section>
    </div>
  );
}
