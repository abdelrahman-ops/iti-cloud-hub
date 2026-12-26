'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Flag, Send } from 'lucide-react';
import { apiFetch } from '@/lib/api';
import { useApp } from '@/components/Providers';
import { Badge, Skeleton } from '@/components/ui/Badge';

interface PostDetail {
  id: string;
  category: string;
  title: string;
  body: string;
  codeSnippet: string | null;
  createdAt: string;
  author: { nickname: string; title: string };
  comments: Array<{
    id: string;
    body: string;
    createdAt: string;
    author: { nickname: string; title: string };
  }>;
}

export default function CommunityPostPage() {
  const { id } = useParams<{ id: string }>();
  const { user, openPersonaSheet, toast } = useApp();
  const queryClient = useQueryClient();
  const [comment, setComment] = useState('');

  const query = useQuery({
    queryKey: ['community', 'post', id],
    queryFn: () => apiFetch<{ post: PostDetail }>(`/community/posts/${id}`),
  });

  const addComment = useMutation({
    mutationFn: () =>
      apiFetch(`/community/posts/${id}/comments`, { method: 'POST', json: { body: comment } }),
    onSuccess: async () => {
      setComment('');
      toast('Reply added!', 'success');
      await queryClient.invalidateQueries({ queryKey: ['community', 'post', id] });
    },
    onError: (err: Error) => toast(err.message, 'error'),
  });

  const reportPost = useMutation({
    mutationFn: () =>
      apiFetch('/reports', {
        method: 'POST',
        json: { targetType: 'POST', targetId: id, reason: 'Inappropriate or off-topic content' },
      }),
    onSuccess: () => toast('Reported to moderators.', 'info'),
  });

  if (query.isLoading) return <Skeleton className="h-48 w-full" />;
  const p = query.data?.post;
  if (!p) return <p className="text-sm text-muted">Post not found.</p>;

  return (
    <div className="space-y-4">
      <Link
        href="/community"
        className="inline-flex items-center gap-1.5 text-xs font-semibold text-muted hover:text-foreground"
      >
        <ArrowLeft className="h-4 w-4" /> Back to Community
      </Link>

      <article className="rounded-2xl border border-border bg-surface p-4 sm:p-5 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <Badge tone="blue">{p.category.replace(/_/g, ' ')}</Badge>
          {user && (
            <button
              type="button"
              onClick={() => reportPost.mutate()}
              className="text-xs text-muted hover:text-rose-400 inline-flex items-center gap-1"
            >
              <Flag className="h-3.5 w-3.5" /> Report
            </button>
          )}
        </div>
        <h1 className="text-xl font-bold">{p.title}</h1>
        <p className="text-sm text-foreground/90 whitespace-pre-wrap">{p.body}</p>
        {p.codeSnippet && (
          <pre className="rounded-xl bg-canvas border border-border p-3 font-mono text-xs text-accent overflow-x-auto">
            <code>{p.codeSnippet}</code>
          </pre>
        )}
        <div className="text-xs text-muted">
          Posted by <span className="font-semibold text-foreground">{p.author.nickname}</span> (
          {p.author.title}) · {new Date(p.createdAt).toLocaleString()}
        </div>
      </article>

      <section className="rounded-2xl border border-border bg-surface p-4 space-y-3">
        <h2 className="text-sm font-semibold">Replies ({p.comments.length})</h2>
        {user ? (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (comment.trim().length >= 2) addComment.mutate();
            }}
            className="flex gap-2"
          >
            <input
              value={comment}
              onChange={(e) => setComment(e.target.value)}
              placeholder="Write a helpful reply..."
              className="flex-1 h-10 rounded-xl bg-canvas border border-border px-3 text-xs"
            />
            <button
              type="submit"
              disabled={addComment.isPending}
              className="h-10 px-3.5 rounded-xl bg-primary text-white text-xs font-semibold inline-flex items-center gap-1.5"
            >
              <Send className="h-3.5 w-3.5" /> Reply
            </button>
          </form>
        ) : (
          <button
            type="button"
            onClick={openPersonaSheet}
            className="text-xs text-primary font-semibold hover:underline"
          >
            Create a persona to join the discussion →
          </button>
        )}

        <div className="space-y-2">
          {p.comments.map((c) => (
            <div key={c.id} className="rounded-xl bg-canvas border border-border p-3 space-y-1">
              <div className="text-xs font-semibold">
                {c.author.nickname}{' '}
                <span className="font-normal text-muted">· {c.author.title}</span>
              </div>
              <p className="text-xs text-foreground/90">{c.body}</p>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
