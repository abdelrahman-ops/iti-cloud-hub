'use client';

import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { BellRing, CheckCircle, Plus, ShieldCheck } from 'lucide-react';
import { apiFetch } from '@/lib/api';
import { useApp } from '@/components/Providers';
import { Badge, Skeleton } from '@/components/ui/Badge';
import { BottomSheet } from '@/components/ui/BottomSheet';

interface AnnouncementItem {
  id: string;
  title: string;
  body: string;
  category: string;
  verification: 'OFFICIAL' | 'MODERATOR_CONFIRMED' | 'COMMUNITY_REPORT';
  priority: string;
  pinned: boolean;
  createdAt: string;
  author: { nickname: string; title: string; role: string };
}

export default function AnnouncementsPage() {
  const { user, openPersonaSheet, toast } = useApp();
  const queryClient = useQueryClient();
  const [filter, setFilter] = useState('ALL');
  const [composerOpen, setComposerOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [category, setCategory] = useState('General');
  const [priority, setPriority] = useState('NORMAL');

  const query = useQuery({
    queryKey: ['announcements', filter],
    queryFn: () =>
      apiFetch<{ announcements: AnnouncementItem[] }>(
        `/announcements${filter !== 'ALL' ? `?verification=${filter}` : ''}`,
      ),
  });

  const createMutation = useMutation({
    mutationFn: () =>
      apiFetch('/announcements', {
        method: 'POST',
        json: { title, body, category, priority },
      }),
    onSuccess: async () => {
      setComposerOpen(false);
      setTitle('');
      setBody('');
      toast('Announcement posted!', 'success');
      await queryClient.invalidateQueries({ queryKey: ['announcements'] });
    },
    onError: (err: Error) => toast(err.message, 'error'),
  });

  const confirmMutation = useMutation({
    mutationFn: (id: string) => apiFetch(`/announcements/${id}/confirm`, { method: 'PATCH' }),
    onSuccess: async () => {
      toast('Announcement confirmed!', 'success');
      await queryClient.invalidateQueries({ queryKey: ['announcements'] });
    },
  });

  const isStaff = user && (user.role === 'ADMIN' || user.role === 'MODERATOR');

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h1 className="text-xl font-bold tracking-tight flex items-center gap-2">
            <BellRing className="h-5 w-5 text-amber-400" />
            Announcements
          </h1>
          <p className="text-xs text-muted mt-0.5">
            Official updates are clearly separated from unverified community reports
          </p>
        </div>
        <button
          type="button"
          onClick={() => (user ? setComposerOpen(true) : openPersonaSheet())}
          className="h-9 px-3 rounded-xl bg-primary text-white text-xs font-semibold inline-flex items-center gap-1.5"
        >
          <Plus className="h-4 w-4" />
          Post
        </button>
      </div>

      <div className="flex gap-1.5 overflow-x-auto no-scrollbar pb-1">
        {(
          [
            ['ALL', 'All'],
            ['OFFICIAL', 'Official'],
            ['MODERATOR_CONFIRMED', 'Mod Confirmed'],
            ['COMMUNITY_REPORT', 'Community Reports'],
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => setFilter(key)}
            className={`h-8 px-3 rounded-full text-xs font-medium shrink-0 ${
              filter === key
                ? 'bg-primary text-white'
                : 'bg-surface border border-border text-muted'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {query.isLoading ? (
        <Skeleton className="h-40 w-full" />
      ) : (
        <div className="space-y-3">
          {query.data?.announcements.map((a) => (
            <article key={a.id} className="rounded-2xl border border-border bg-surface p-4 space-y-2">
              <div className="flex items-start justify-between gap-2">
                <h2 className="text-base font-semibold">{a.title}</h2>
                <Badge
                  tone={
                    a.verification === 'OFFICIAL'
                      ? 'blue'
                      : a.verification === 'MODERATOR_CONFIRMED'
                        ? 'emerald'
                        : 'amber'
                  }
                >
                  {a.verification === 'OFFICIAL' && <ShieldCheck className="h-3 w-3" />}
                  {a.verification === 'OFFICIAL'
                    ? 'Official'
                    : a.verification === 'MODERATOR_CONFIRMED'
                      ? 'Mod Confirmed'
                      : 'Community Report'}
                </Badge>
              </div>
              <p className="text-sm text-foreground/90 whitespace-pre-wrap">{a.body}</p>
              <div className="flex items-center justify-between gap-2 pt-1 text-xs text-muted">
                <span>
                  By {a.author.nickname} · {new Date(a.createdAt).toLocaleDateString()}
                </span>
                {isStaff && a.verification === 'COMMUNITY_REPORT' && (
                  <button
                    type="button"
                    onClick={() => confirmMutation.mutate(a.id)}
                    className="text-emerald-400 font-semibold inline-flex items-center gap-1 hover:underline"
                  >
                    <CheckCircle className="h-3.5 w-3.5" />
                    Verify
                  </button>
                )}
              </div>
            </article>
          ))}
        </div>
      )}

      <BottomSheet
        open={composerOpen}
        onClose={() => setComposerOpen(false)}
        title="Post Announcement"
        subtitle={
          isStaff
            ? 'Your staff role will mark this as verified.'
            : 'Member posts are labeled Community Report until a moderator verifies them.'
        }
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            createMutation.mutate();
          }}
          className="space-y-3"
        >
          <input
            required
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Headline"
            className="w-full h-11 rounded-xl bg-canvas border border-border px-3 text-sm"
          />
          <textarea
            required
            rows={4}
            value={body}
            onChange={(e) => setBody(e.target.value)}
            placeholder="Details for the cohort..."
            className="w-full rounded-xl bg-canvas border border-border p-3 text-sm"
          />
          <div className="grid grid-cols-2 gap-2">
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className="h-10 rounded-xl bg-canvas border border-border px-3 text-xs"
            >
              <option value="General">General</option>
              <option value="Schedule">Schedule</option>
              <option value="Exams">Exams</option>
              <option value="Campus">Campus</option>
            </select>
            <select
              value={priority}
              onChange={(e) => setPriority(e.target.value)}
              className="h-10 rounded-xl bg-canvas border border-border px-3 text-xs"
            >
              <option value="NORMAL">Normal Priority</option>
              <option value="HIGH">High Priority</option>
              <option value="URGENT">Urgent</option>
            </select>
          </div>
          <button
            type="submit"
            disabled={createMutation.isPending}
            className="w-full h-11 rounded-xl bg-primary text-white text-sm font-semibold"
          >
            {createMutation.isPending ? 'Posting...' : 'Publish'}
          </button>
        </form>
      </BottomSheet>
    </div>
  );
}
