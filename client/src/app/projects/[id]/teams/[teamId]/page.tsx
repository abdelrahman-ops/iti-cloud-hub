'use client';

import React from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft,
  CalendarDays,
  Crown,
  ExternalLink,
  FolderKanban,
  ListTodo,
  MessageSquare,
  Paperclip,
  Users,
} from 'lucide-react';
import { apiFetch } from '@/lib/api';
import { useApp } from '@/components/Providers';
import { AvatarGlyph } from '@/components/ui/AvatarGlyph';
import { Badge, Skeleton } from '@/components/ui/Badge';

interface TeamWorkspacePayload {
  team: {
    id: string;
    name: string;
    code: string | null;
    notes: string | null;
    leaderMemberId: string | null;
    leader: { id: string; displayName: string; avatar: string } | null;
    project: {
      id: string;
      title: string;
      courseName: string | null;
      dueDate: string | null;
      objectives: string | null;
      resources: Array<{ title: string; url: string }>;
    };
    members: Array<{
      id: string;
      memberId: string;
      member: { id: string; displayName: string; avatar: string };
    }>;
    tasks: Array<{
      id: string;
      title: string;
      description: string | null;
      completionCriteria: string | null;
      status: string;
      priority: string;
      dueDate: string | null;
      attachments: Array<{ id: string; title: string; kind: string; externalUrl: string | null }>;
      comments: Array<{ id: string }>;
    }>;
    progress: { total: number; completed: number; inProgress: number; progressPct: number };
  };
}

export default function TeamWorkspacePage() {
  const { id: projectId, teamId } = useParams<{ id: string; teamId: string }>();
  const { user, openPersonaSheet, toast } = useApp();
  const queryClient = useQueryClient();

  const query = useQuery({
    queryKey: ['project-team', projectId, teamId],
    queryFn: () =>
      apiFetch<TeamWorkspacePayload>(`/projects/${projectId}/teams/${teamId}`),
    enabled: Boolean(user),
  });

  const updateStatus = useMutation({
    mutationFn: ({ taskId, status }: { taskId: string; status: string }) =>
      apiFetch(`/tasks/${taskId}`, { method: 'PATCH', json: { status } }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['project-team', projectId, teamId] });
      await queryClient.invalidateQueries({ queryKey: ['project', projectId] });
      await queryClient.invalidateQueries({ queryKey: ['tasks'] });
    },
    onError: (err: Error) => toast(err.message, 'error'),
  });

  if (!user) {
    return (
      <div className="comfy-card p-8 text-center space-y-3">
        <Users className="h-9 w-9 text-primary mx-auto" />
        <h1 className="font-display text-lg font-bold">Sign in to access Team Workspace</h1>
        <p className="text-xs text-muted">
          Team deliverables, attachments, and discussions require an active CloudHub persona.
        </p>
        <button
          type="button"
          onClick={openPersonaSheet}
          className="h-10 px-4 rounded-full bg-primary text-white text-xs font-semibold"
        >
          Claim Persona
        </button>
      </div>
    );
  }

  if (query.isLoading) return <Skeleton className="h-72 w-full rounded-3xl" />;
  const team = query.data?.team;
  if (!team) return <p className="text-sm text-muted">Team workspace not found.</p>;

  return (
    <div className="space-y-6 max-w-5xl">
      <div className="flex flex-wrap items-center gap-2 text-xs font-semibold text-muted">
        <Link href={`/projects/${projectId}`} className="inline-flex items-center gap-1.5 hover:text-foreground">
          <ArrowLeft className="h-4 w-4" /> Back to {team.project.title}
        </Link>
      </div>

      {/* Team Workspace Header */}
      <header className="comfy-card p-6 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone="emerald">
                <FolderKanban className="h-3 w-3" /> {team.project.title}
              </Badge>
              {team.project.courseName && <Badge tone="blue">{team.project.courseName}</Badge>}
              {team.project.dueDate && (
                <span className="text-xs font-mono text-muted inline-flex items-center gap-1">
                  <CalendarDays className="h-3.5 w-3.5" />
                  Due {team.project.dueDate.slice(0, 10)}
                </span>
              )}
            </div>
            <h1 className="font-display text-2xl sm:text-3xl font-bold">{team.name}</h1>
            {team.notes && <p className="text-xs text-muted">{team.notes}</p>}
          </div>

          <div className="flex flex-wrap gap-2">
            {team.members.map((m) => {
              const isLeader = team.leaderMemberId === m.memberId;
              return (
                <span
                  key={m.id}
                  className={`inline-flex items-center gap-2 rounded-full pl-1.5 pr-3 py-1 text-xs font-semibold border ${
                    isLeader
                      ? 'bg-amber-500/10 border-amber-500/35'
                      : 'bg-elevated border-border'
                  }`}
                >
                  <AvatarGlyph avatarId={m.member.avatar} size="xs" />
                  {m.member.displayName}
                  {isLeader && <Crown className="h-3.5 w-3.5 text-amber-500" />}
                </span>
              );
            })}
          </div>
        </div>

        <div className="rounded-2xl bg-elevated/70 p-4 space-y-2">
          <div className="flex items-center justify-between text-xs font-semibold">
            <span>
              Team Deliverables ({team.progress.completed}/{team.progress.total} completed)
            </span>
            <span className="text-primary">{team.progress.progressPct}%</span>
          </div>
          <div className="h-2.5 w-full rounded-full bg-surface overflow-hidden">
            <div
              className="h-full rounded-full bg-gradient-to-r from-[#5B5FEF] to-[#10B981]"
              style={{ width: `${team.progress.progressPct}%` }}
            />
          </div>
        </div>
      </header>

      {/* Assigned Team Tasks */}
      <section className="space-y-3">
        <h2 className="font-display text-lg font-bold">Assigned Team Tasks</h2>
        {team.tasks.length === 0 ? (
          <div className="comfy-card p-8 text-center text-xs text-muted">
            No tasks have been assigned to {team.name} yet.
          </div>
        ) : (
          <div className="space-y-3">
            {team.tasks.map((t) => (
              <div key={t.id} className="comfy-card p-4 space-y-3">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-1">
                    <Link
                      href={`/tasks/${t.id}`}
                      className="font-display font-bold text-base hover:text-primary"
                    >
                      {t.title}
                    </Link>
                    {t.description && (
                      <p className="text-xs text-muted leading-relaxed">{t.description}</p>
                    )}
                    {t.completionCriteria && (
                      <div className="text-[11px] text-emerald-700 dark:text-emerald-300 font-medium">
                        Criteria: {t.completionCriteria}
                      </div>
                    )}
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <select
                      value={t.status}
                      aria-label={`Status for ${t.title}`}
                      onChange={(e) =>
                        updateStatus.mutate({ taskId: t.id, status: e.target.value })
                      }
                      className="h-9 rounded-full px-3 text-xs font-semibold"
                    >
                      {[
                        'BACKLOG',
                        'TODO',
                        'IN_PROGRESS',
                        'BLOCKED',
                        'IN_REVIEW',
                        'COMPLETED',
                        'CANCELLED',
                      ].map((s) => (
                        <option key={s} value={s}>
                          {s.replace(/_/g, ' ')}
                        </option>
                      ))}
                    </select>
                    <Link
                      href={`/tasks/${t.id}`}
                      className="h-9 px-3.5 rounded-full bg-primary text-white text-xs font-semibold inline-flex items-center gap-1.5"
                    >
                      <ListTodo className="h-3.5 w-3.5" /> Open Task & Upload
                    </Link>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-4 text-[11px] text-muted pt-2 border-t border-border/70">
                  <Badge tone="slate">{t.priority}</Badge>
                  {t.dueDate && <span>Due {t.dueDate.slice(0, 10)}</span>}
                  <span className="inline-flex items-center gap-1">
                    <Paperclip className="h-3 w-3" /> {t.attachments.length} attachment(s)
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <MessageSquare className="h-3 w-3" /> {t.comments.length} comment(s)
                  </span>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Shared Project Resources */}
      {(team.project.resources ?? []).length > 0 && (
        <section className="comfy-card p-5 space-y-2.5">
          <h2 className="font-display font-bold text-base">Shared Project Resources</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {team.project.resources.map((r, i) => (
              <a
                key={`${r.url}-${i}`}
                href={r.url}
                target="_blank"
                rel="noopener noreferrer"
                className="rounded-xl bg-elevated p-3 flex items-center justify-between gap-2 text-xs font-semibold hover:text-primary"
              >
                <span className="truncate">{r.title}</span>
                <ExternalLink className="h-3.5 w-3.5 shrink-0" />
              </a>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
