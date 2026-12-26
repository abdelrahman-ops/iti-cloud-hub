'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft,
  CheckCircle2,
  ExternalLink,
  Send,
  ShieldCheck,
  Video,
} from 'lucide-react';
import { apiFetch } from '@/lib/api';
import { useApp } from '@/components/Providers';
import { Badge, Skeleton } from '@/components/ui/Badge';
import { CloudinaryUploadZone } from '@/components/ui/CloudinaryUploadZone';

interface ArenaSubmissionItem {
  id: string;
  userId: string;
  version: number;
  solutionUrl: string | null;
  attachmentAssetId: string | null;
  language: string | null;
  timeComplexity: string | null;
  spaceComplexity: string | null;
  approachSummary: string | null;
  edgeCases: string | null;
  videoUrl: string | null;
  reviewStatus: string;
  reviewerName: string | null;
  reviewFeedback: string | null;
  submittedAt: string | null;
  user: { id: string; nickname: string; avatar: string };
}

interface ArenaProblemDetail {
  problem: {
    id: string;
    externalKey: string;
    title: string;
    description: string | null;
    statement: string | null;
    topic: string | null;
    weekLabel: string | null;
    sourceTabTitle: string | null;
    difficulty: string;
    lifecycleStatus: string;
    externalUrl: string | null;
  };
  assignments: Array<{
    id: string;
    assignment: { date: string };
    member: { id: string; displayName: string };
  }>;
  cohortSolves?: Array<{
    memberId: string;
    memberName: string;
    solved: boolean;
    verificationStatus: string;
    isAssignedSolver: boolean;
  }>;
  submissions: ArenaSubmissionItem[];
  canReview: boolean;
}

export default function ArenaProblemDetailPage() {
  const { id } = useParams<{ id: string }>();
  const { user, openPersonaSheet, toast } = useApp();
  const queryClient = useQueryClient();

  const [solutionUrl, setSolutionUrl] = useState('');
  const [attachmentAssetId, setAttachmentAssetId] = useState<string | null>(null);
  const [language, setLanguage] = useState('Python');
  const [timeComplexity, setTimeComplexity] = useState('O(n)');
  const [spaceComplexity, setSpaceComplexity] = useState('O(1)');
  const [approachSummary, setApproachSummary] = useState('');
  const [edgeCases, setEdgeCases] = useState('');
  const [videoUrl, setVideoUrl] = useState('');

  const [reviewId, setReviewId] = useState<string | null>(null);
  const [reviewStatus, setReviewStatus] = useState<'UNDER_REVIEW' | 'NEEDS_CHANGES' | 'ACCEPTED' | 'REJECTED'>('ACCEPTED');
  const [reviewFeedback, setReviewFeedback] = useState('');

  const query = useQuery({
    queryKey: ['arena', 'problem', id, user?.id ?? 'anon'],
    queryFn: () => apiFetch<ArenaProblemDetail>(`/arena/problems/${id}`),
  });

  const submitSolution = useMutation({
    mutationFn: (isDraft: boolean) =>
      apiFetch(`/arena/problems/${id}/submissions`, {
        method: 'POST',
        json: {
          solutionUrl: solutionUrl.trim() || null,
          attachmentAssetId,
          language,
          timeComplexity: timeComplexity.trim() || null,
          spaceComplexity: spaceComplexity.trim() || null,
          approachSummary: approachSummary.trim(),
          edgeCases: edgeCases.trim() || null,
          videoUrl: videoUrl.trim() || null,
          isDraft,
        },
      }),
    onSuccess: async (_res, isDraft) => {
      toast(isDraft ? 'Draft saved!' : 'Solution submitted for review!', 'success');
      setApproachSummary('');
      setEdgeCases('');
      setSolutionUrl('');
      setVideoUrl('');
      setAttachmentAssetId(null);
      await queryClient.invalidateQueries({ queryKey: ['arena', 'problem', id] });
    },
    onError: (err: Error) => toast(err.message, 'error'),
  });

  const submitReview = useMutation({
    mutationFn: (subId: string) =>
      apiFetch(`/arena/submissions/${subId}/review`, {
        method: 'PATCH',
        json: { status: reviewStatus, feedback: reviewFeedback.trim() || null },
      }),
    onSuccess: async () => {
      toast('Review saved & points ledger updated!', 'success');
      setReviewId(null);
      setReviewFeedback('');
      await queryClient.invalidateQueries({ queryKey: ['arena', 'problem', id] });
      await queryClient.invalidateQueries({ queryKey: ['arena', 'overview'] });
    },
    onError: (err: Error) => toast(err.message, 'error'),
  });

  if (query.isLoading) return <Skeleton className="h-64 w-full rounded-3xl" />;
  const data = query.data;
  if (!data) return <div className="text-sm text-muted">Problem not found.</div>;

  const { problem, assignments, cohortSolves = [], submissions, canReview } = data;

  return (
    <div className="space-y-6 max-w-4xl mx-auto">
      <Link
        href="/arena"
        className="inline-flex items-center gap-1.5 text-xs font-semibold text-muted hover:text-foreground"
      >
        <ArrowLeft className="h-4 w-4" /> Back to Problem Arena
      </Link>

      <header className="comfy-card p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            {problem.weekLabel && <Badge tone="slate">{problem.weekLabel}</Badge>}
            <Badge tone={problem.lifecycleStatus === 'ACCEPTED' ? 'emerald' : 'blue'}>
              {problem.lifecycleStatus.replace(/_/g, ' ')}
            </Badge>
            {problem.difficulty !== 'UNKNOWN' && <Badge tone="amber">{problem.difficulty}</Badge>}
          </div>
          {problem.externalUrl && (
            <a
              href={problem.externalUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="h-9 px-3.5 rounded-xl bg-primary text-white text-xs font-semibold inline-flex items-center gap-1.5"
            >
              Open Original Problem <ExternalLink className="h-3.5 w-3.5" />
            </a>
          )}
        </div>

        <h1 className="font-display text-2xl font-bold">{problem.title}</h1>
        {(problem.statement || problem.description) && (
          <p className="text-xs sm:text-sm text-foreground/85 whitespace-pre-wrap">
            {problem.statement || problem.description}
          </p>
        )}
        <div className="text-[11px] text-muted">
          Source: {problem.sourceTabTitle || problem.weekLabel || 'Weekly Sheet'} · Key:{' '}
          <code className="font-mono">{problem.externalKey}</code>
          {assignments.length > 0 &&
            ` · Assigned to: ${assignments.map((a) => `${a.member.displayName} (${a.assignment.date})`).join(', ')}`}
        </div>
      </header>

      {/* Cohort Solve Matrix (Per-Student Status from Sheet & CloudHub) */}
      {cohortSolves.length > 0 && (
        <section className="comfy-card p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-display font-bold text-base">
              Cohort Solve Matrix ({cohortSolves.filter((s) => s.solved).length} / {cohortSolves.length} solved)
            </h2>
            <span className="text-[11px] text-muted">
              Assigned solver + independent cohort participation
            </span>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {cohortSolves.map((s) => (
              <span
                key={`${s.memberId}-${s.isAssignedSolver ? 'a' : 'p'}`}
                className={`px-2.5 py-1 rounded-full text-[11px] font-semibold border ${
                  s.solved
                    ? 'bg-emerald-500/10 text-emerald-500 border-emerald-500/30'
                    : 'bg-surface text-muted border-border'
                }`}
              >
                {s.memberName}
                {s.isAssignedSolver ? ' (Assigned)' : ''}
                {s.solved ? ' ✓' : ''}
              </span>
            ))}
          </div>
        </section>
      )}

      {/* Structured Solution & Video Submission Form */}
      <section className="comfy-card p-5 space-y-4">
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-display font-bold text-base">Submit Solution &amp; Explanation</h2>
          {!user && (
            <button
              type="button"
              onClick={openPersonaSheet}
              className="h-9 px-3.5 rounded-xl bg-primary text-white text-xs font-semibold"
            >
              Sign In to Submit
            </button>
          )}
        </div>

        {user && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              submitSolution.mutate(false);
            }}
            className="space-y-3"
          >
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <input
                value={language}
                onChange={(e) => setLanguage(e.target.value)}
                placeholder="Language (e.g. Python, C++)"
                className="h-10 rounded-xl border border-border bg-canvas px-3 text-xs"
              />
              <input
                value={timeComplexity}
                onChange={(e) => setTimeComplexity(e.target.value)}
                placeholder="Time complexity (e.g. O(n log n))"
                className="h-10 rounded-xl border border-border bg-canvas px-3 text-xs"
              />
              <input
                value={spaceComplexity}
                onChange={(e) => setSpaceComplexity(e.target.value)}
                placeholder="Space complexity (e.g. O(n))"
                className="h-10 rounded-xl border border-border bg-canvas px-3 text-xs"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <input
                type="url"
                value={solutionUrl}
                onChange={(e) => setSolutionUrl(e.target.value)}
                placeholder="Solution link (GitHub / LeetCode submission URL)"
                className="h-10 rounded-xl border border-border bg-canvas px-3 text-xs"
              />
              <input
                type="url"
                value={videoUrl}
                onChange={(e) => setVideoUrl(e.target.value)}
                placeholder="Explanation video URL (YouTube / Drive)"
                className="h-10 rounded-xl border border-border bg-canvas px-3 text-xs"
              />
            </div>

            <textarea
              required
              rows={3}
              value={approachSummary}
              onChange={(e) => setApproachSummary(e.target.value)}
              placeholder="Explain your approach, key insight, and why it works..."
              className="w-full rounded-xl border border-border bg-canvas p-3 text-xs"
            />

            <textarea
              rows={2}
              value={edgeCases}
              onChange={(e) => setEdgeCases(e.target.value)}
              placeholder="Edge cases & test cases considered (optional)..."
              className="w-full rounded-xl border border-border bg-canvas p-3 text-xs"
            />

            <CloudinaryUploadZone
              category="LEARNING_MATERIAL"
              compact
              label="Optional: attach code file or solution PDF via Cloudinary"
              hint="Uploaded securely via signed direct upload"
              onUploaded={({ asset }) => {
                setAttachmentAssetId(asset.id);
                toast(`Attached ${asset.originalFilename}`, 'success');
              }}
              onError={(msg) => toast(msg, 'error')}
            />

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={submitSolution.isPending}
                onClick={() => submitSolution.mutate(true)}
                className="h-10 px-4 rounded-xl border border-border bg-surface text-xs font-semibold"
              >
                Save Draft
              </button>
              <button
                type="submit"
                disabled={submitSolution.isPending}
                className="h-10 px-5 rounded-xl bg-primary text-white text-xs font-semibold inline-flex items-center gap-1.5"
              >
                <Send className="h-3.5 w-3.5" />
                {submitSolution.isPending ? 'Submitting...' : 'Submit for Review'}
              </button>
            </div>
          </form>
        )}
      </section>

      {/* Submission & Review History (Preserves Rejected & Needs Changes Versions) */}
      <section className="comfy-card p-5 space-y-3">
        <h2 className="font-display font-bold text-base flex items-center gap-2">
          <ShieldCheck className="h-4 w-4 text-primary" />
          Submission History ({submissions.length})
        </h2>

        {submissions.length === 0 ? (
          <p className="text-xs text-muted">No submissions recorded for this problem yet.</p>
        ) : (
          <div className="space-y-3">
            {submissions.map((sub) => (
              <div key={sub.id} className="rounded-2xl border border-border bg-canvas p-4 space-y-2 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-bold">{sub.user.nickname}</span>
                    <Badge tone="slate">v{sub.version}</Badge>
                    <Badge tone={sub.reviewStatus === 'ACCEPTED' ? 'emerald' : sub.reviewStatus === 'REJECTED' ? 'rose' : 'amber'}>
                      {sub.reviewStatus.replace(/_/g, ' ')}
                    </Badge>
                    {sub.language && <Badge tone="cyan">{sub.language}</Badge>}
                    {sub.timeComplexity && <span className="text-[11px] text-muted">Time: {sub.timeComplexity}</span>}
                  </div>
                  <div className="flex items-center gap-2">
                    {sub.solutionUrl && (
                      <a href={sub.solutionUrl} target="_blank" rel="noopener noreferrer" className="text-primary hover:underline inline-flex items-center gap-1">
                        Code <ExternalLink className="h-3 w-3" />
                      </a>
                    )}
                    {sub.videoUrl && (
                      <a href={sub.videoUrl} target="_blank" rel="noopener noreferrer" className="text-emerald-500 hover:underline inline-flex items-center gap-1">
                        <Video className="h-3 w-3" /> Video
                      </a>
                    )}
                  </div>
                </div>

                {sub.approachSummary && <p className="text-foreground/90 whitespace-pre-wrap">{sub.approachSummary}</p>}
                {sub.edgeCases && <p className="text-[11px] text-muted">Edge cases: {sub.edgeCases}</p>}

                {sub.reviewFeedback && (
                  <div className="rounded-xl bg-primary/5 border border-primary/20 p-2.5 text-xs">
                    <strong>Reviewer Feedback ({sub.reviewerName || 'Reviewer'}):</strong> {sub.reviewFeedback}
                  </div>
                )}

                {canReview && sub.reviewStatus !== 'DRAFT' && (
                  <div className="pt-1">
                    {reviewId === sub.id ? (
                      <div className="space-y-2 rounded-xl bg-surface p-3 border border-border">
                        <div className="flex flex-wrap gap-2">
                          <select
                            value={reviewStatus}
                            onChange={(e) =>
                              setReviewStatus(e.target.value as 'UNDER_REVIEW' | 'NEEDS_CHANGES' | 'ACCEPTED' | 'REJECTED')
                            }
                            className="h-8 rounded-lg border border-border bg-canvas px-2 text-xs"
                          >
                            <option value="UNDER_REVIEW">Under Review</option>
                            <option value="NEEDS_CHANGES">Needs Changes</option>
                            <option value="ACCEPTED">Accepted (Awards Points)</option>
                            <option value="REJECTED">Rejected</option>
                          </select>
                          <input
                            value={reviewFeedback}
                            onChange={(e) => setReviewFeedback(e.target.value)}
                            placeholder="Write constructive feedback..."
                            className="flex-1 h-8 rounded-lg border border-border bg-canvas px-2.5 text-xs"
                          />
                        </div>
                        <div className="flex gap-2">
                          <button
                            type="button"
                            onClick={() => submitReview.mutate(sub.id)}
                            className="h-8 px-3 rounded-lg bg-primary text-white text-xs font-semibold inline-flex items-center gap-1"
                          >
                            <CheckCircle2 className="h-3.5 w-3.5" /> Save Review
                          </button>
                          <button
                            type="button"
                            onClick={() => setReviewId(null)}
                            className="h-8 px-3 rounded-lg border border-border text-xs"
                          >
                            Cancel
                          </button>
                        </div>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          setReviewId(sub.id);
                          setReviewFeedback(sub.reviewFeedback ?? '');
                        }}
                        className="text-[11px] font-semibold text-primary hover:underline"
                      >
                        Review &amp; Score Submission
                      </button>
                    )}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
