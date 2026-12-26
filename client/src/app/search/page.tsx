'use client';

import React, { Suspense, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { Code2, FolderOpen, MessageSquare, Search, Terminal } from 'lucide-react';
import { apiFetch } from '@/lib/api';
import { Badge } from '@/components/ui/Badge';

function SearchContent() {
  const params = useSearchParams();
  const [q, setQ] = useState(params.get('q') ?? '');

  const term = q.trim();

  const commandsQuery = useQuery({
    queryKey: ['search', 'commands', term],
    queryFn: () => apiFetch<{ commands: Array<{ id: string; title: string; command: string; category: string }> }>(`/commands?search=${encodeURIComponent(term)}`),
    enabled: term.length >= 2,
  });

  const resourcesQuery = useQuery({
    queryKey: ['search', 'resources', term],
    queryFn: () => apiFetch<{ resources: Array<{ id: string; title: string; subject: string }> }>(`/resources?search=${encodeURIComponent(term)}`),
    enabled: term.length >= 2,
  });

  const problemsQuery = useQuery({
    queryKey: ['search', 'problems', term],
    queryFn: () => apiFetch<{ problems: Array<{ id: string; title: string; topic: string | null }> }>(`/problems?search=${encodeURIComponent(term)}`),
    enabled: term.length >= 2,
  });

  const postsQuery = useQuery({
    queryKey: ['search', 'posts', term],
    queryFn: () => apiFetch<{ posts: Array<{ id: string; title: string; category: string }> }>(`/community/posts?search=${encodeURIComponent(term)}`),
    enabled: term.length >= 2,
  });

  return (
    <div className="space-y-6">
      <header className="space-y-1">
        <div className="kicker">Global Discovery</div>
        <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight">Search CloudHub</h1>
      </header>

      <div className="relative">
        <Search className="h-5 w-5 text-muted absolute left-4 top-1/2 -translate-y-1/2" />
        <input
          type="search"
          autoFocus
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Search commands, problems, Drive materials, or discussions..."
          className="w-full h-13 py-3.5 rounded-2xl bg-surface border border-border shadow-soft pl-12 pr-4 text-sm focus:outline-none focus:border-primary"
        />
      </div>

      {term.length < 2 ? (
        <div className="comfy-card p-8 text-center text-sm text-muted">
          Type at least 2 characters to search across problems, resources, commands, and community posts.
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <section className="comfy-card p-4 space-y-2.5">
            <h2 className="font-display font-bold text-sm flex items-center gap-2">
              <Terminal className="h-4 w-4 text-primary" /> Commands ({commandsQuery.data?.commands.length ?? 0})
            </h2>
            {(commandsQuery.data?.commands ?? []).slice(0, 5).map((c) => (
              <Link key={c.id} href="/commands" className="block rounded-xl bg-elevated/60 p-3 hover:bg-elevated">
                <div className="text-xs font-semibold">{c.title}</div>
                <code className="text-[11px] font-mono text-primary">{c.command}</code>
              </Link>
            ))}
          </section>

          <section className="comfy-card p-4 space-y-2.5">
            <h2 className="font-display font-bold text-sm flex items-center gap-2">
              <Code2 className="h-4 w-4 text-emerald-500" /> Problems ({problemsQuery.data?.problems.length ?? 0})
            </h2>
            {(problemsQuery.data?.problems ?? []).slice(0, 5).map((p) => (
              <Link key={p.id} href={`/problems/${p.id}`} className="flex items-center justify-between gap-2 rounded-xl bg-elevated/60 p-3 hover:bg-elevated">
                <span className="text-xs font-semibold truncate">{p.title}</span>
                {p.topic && <Badge tone="blue">{p.topic}</Badge>}
              </Link>
            ))}
          </section>

          <section className="comfy-card p-4 space-y-2.5">
            <h2 className="font-display font-bold text-sm flex items-center gap-2">
              <FolderOpen className="h-4 w-4 text-sky-500" /> Resources ({resourcesQuery.data?.resources.length ?? 0})
            </h2>
            {(resourcesQuery.data?.resources ?? []).slice(0, 5).map((r) => (
              <Link key={r.id} href="/resources" className="flex items-center justify-between gap-2 rounded-xl bg-elevated/60 p-3 hover:bg-elevated">
                <span className="text-xs font-semibold truncate">{r.title}</span>
                <Badge tone="slate">{r.subject}</Badge>
              </Link>
            ))}
          </section>

          <section className="comfy-card p-4 space-y-2.5">
            <h2 className="font-display font-bold text-sm flex items-center gap-2">
              <MessageSquare className="h-4 w-4 text-amber-500" /> Community ({postsQuery.data?.posts.length ?? 0})
            </h2>
            {(postsQuery.data?.posts ?? []).slice(0, 5).map((p) => (
              <Link key={p.id} href={`/community/${p.id}`} className="block rounded-xl bg-elevated/60 p-3 hover:bg-elevated">
                <div className="text-xs font-semibold">{p.title}</div>
              </Link>
            ))}
          </section>
        </div>
      )}
    </div>
  );
}

export default function SearchPage() {
  return (
    <Suspense fallback={<div className="text-sm text-muted">Loading search...</div>}>
      <SearchContent />
    </Suspense>
  );
}
