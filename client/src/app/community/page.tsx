'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { MessageSquare, Plus } from 'lucide-react';
import { apiFetch } from '@/lib/api';
import { useApp } from '@/components/Providers';
import { Badge, Skeleton } from '@/components/ui/Badge';
import { BottomSheet } from '@/components/ui/BottomSheet';

interface PostItem {
  id: string;
  category: string;
  title: string;
  body: string;
  createdAt: string;
  author: { nickname: string; title: string };
  _count: { comments: number };
}

export default function CommunityPage() {
  const { user, openPersonaSheet, toast } = useApp();
  const queryClient = useQueryClient();
  const [category, setCategory] = useState('ALL');
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [postCat, setPostCat] = useState('QUESTION');
  const [codeSnippet, setCodeSnippet] = useState('');

  const query = useQuery({
    queryKey: ['community', category],
    queryFn: () =>
      apiFetch<{ posts: PostItem[] }>(
        `/community/posts${category !== 'ALL' ? `?category=${category}` : ''}`,
      ),
  });

  const createPost = useMutation({
    mutationFn: () =>
      apiFetch('/community/posts', {
        method: 'POST',
        json: {
          category: postCat,
          title,
          body,
          codeSnippet: codeSnippet.trim() || null,
        },
      }),
    onSuccess: async () => {
      setOpen(false);
      setTitle('');
      setBody('');
      setCodeSnippet('');
      toast('Post published!', 'success');
      await queryClient.invalidateQueries({ queryKey: ['community'] });
    },
    onError: (err: Error) => toast(err.message, 'error'),
  });

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h1 className="text-xl font-bold tracking-tight flex items-center gap-2">
            <MessageSquare className="h-5 w-5 text-primary" />
            Community
          </h1>
          <p className="text-xs text-muted mt-0.5">
            Technical questions, study tips, shared notes & showcases
          </p>
        </div>
        <button
          type="button"
          onClick={() => (user ? setOpen(true) : openPersonaSheet())}
          className="h-9 px-3 rounded-xl bg-primary text-white text-xs font-semibold inline-flex items-center gap-1.5"
        >
          <Plus className="h-4 w-4" /> New Post
        </button>
      </div>

      <div className="flex gap-1.5 overflow-x-auto no-scrollbar pb-1">
        {['ALL', 'QUESTION', 'STUDY_TIP', 'SHARED_NOTE', 'DISCUSSION', 'SHOWCASE'].map((c) => (
          <button
            key={c}
            type="button"
            onClick={() => setCategory(c)}
            className={`h-8 px-3 rounded-full text-xs font-medium shrink-0 ${
              category === c
                ? 'bg-primary text-white'
                : 'bg-surface border border-border text-muted'
            }`}
          >
            {c === 'ALL' ? 'All' : c.replace(/_/g, ' ')}
          </button>
        ))}
      </div>

      {query.isLoading ? (
        <Skeleton className="h-40 w-full" />
      ) : (
        <div className="space-y-3">
          {query.data?.posts.map((p) => (
            <Link
              key={p.id}
              href={`/community/${p.id}`}
              className="block rounded-2xl border border-border bg-surface hover:border-primary/40 p-4 space-y-2 transition-colors"
            >
              <div className="flex items-center justify-between gap-2">
                <Badge tone="blue">{p.category.replace(/_/g, ' ')}</Badge>
                <span className="text-xs text-muted">{p._count.comments} replies</span>
              </div>
              <h2 className="text-base font-semibold">{p.title}</h2>
              <p className="text-xs text-muted line-clamp-2">{p.body}</p>
              <div className="text-[11px] text-muted">
                {p.author.nickname} · {new Date(p.createdAt).toLocaleDateString()}
              </div>
            </Link>
          ))}
        </div>
      )}

      <BottomSheet open={open} onClose={() => setOpen(false)} title="Share with the Cohort">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            createPost.mutate();
          }}
          className="space-y-3"
        >
          <select
            value={postCat}
            onChange={(e) => setPostCat(e.target.value)}
            className="w-full h-10 rounded-xl bg-canvas border border-border px-3 text-xs"
          >
            <option value="QUESTION">Question</option>
            <option value="STUDY_TIP">Study Tip</option>
            <option value="SHARED_NOTE">Shared Note</option>
            <option value="DISCUSSION">Discussion</option>
            <option value="SHOWCASE">Project Showcase</option>
          </select>
          <input
            required
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Post title"
            className="w-full h-11 rounded-xl bg-canvas border border-border px-3 text-sm"
          />
          <textarea
            required
            rows={4}
            value={body}
            onChange={(e) => setBody(e.target.value)}
            placeholder="Write your question, tip, or note..."
            className="w-full rounded-xl bg-canvas border border-border p-3 text-sm"
          />
          <textarea
            rows={2}
            value={codeSnippet}
            onChange={(e) => setCodeSnippet(e.target.value)}
            placeholder="Optional code/command snippet"
            className="w-full rounded-xl bg-canvas border border-border p-3 font-mono text-xs"
          />
          <button
            type="submit"
            disabled={createPost.isPending}
            className="w-full h-11 rounded-xl bg-primary text-white text-sm font-semibold"
          >
            {createPost.isPending ? 'Publishing...' : 'Publish Post'}
          </button>
        </form>
      </BottomSheet>
    </div>
  );
}
