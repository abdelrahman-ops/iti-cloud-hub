'use client';

import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Check, Copy, Search, Terminal } from 'lucide-react';
import { COMMAND_CATEGORIES } from '@cloudhub/shared';
import { apiFetch } from '@/lib/api';
import { Badge, Skeleton } from '@/components/ui/Badge';

interface CommandItem {
  id: string;
  category: string;
  title: string;
  command: string;
  explanation: string;
  example: string;
}

export default function CommandsPage() {
  const [category, setCategory] = useState('ALL');
  const [search, setSearch] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const query = useQuery({
    queryKey: ['commands', category, search],
    queryFn: () => {
      const params = new URLSearchParams();
      if (category !== 'ALL') params.set('category', category);
      if (search.trim()) params.set('search', search.trim());
      return apiFetch<{ commands: CommandItem[] }>(`/commands?${params.toString()}`);
    },
  });

  async function copyCommand(id: string, cmd: string) {
    await navigator.clipboard.writeText(cmd);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 1800);
  }

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-bold tracking-tight flex items-center gap-2">
          <Terminal className="h-5 w-5 text-accent" />
          Command Vault
        </h1>
        <p className="text-xs text-muted mt-0.5">
          Battle-tested CLI snippets for Linux, Docker, Kubernetes, AWS & Git
        </p>
      </div>

      <div className="relative">
        <Search className="h-4 w-4 text-muted absolute left-3.5 top-1/2 -translate-y-1/2" />
        <input
          type="search"
          aria-label="Search commands"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search commands (e.g. ss, kubectl, rebase, awk)..."
          className="w-full h-11 rounded-xl bg-surface border border-border pl-10 pr-4 text-sm"
        />
      </div>

      <div className="flex gap-1.5 overflow-x-auto no-scrollbar pb-1">
        {['ALL', ...COMMAND_CATEGORIES].map((cat) => (
          <button
            key={cat}
            type="button"
            onClick={() => setCategory(cat)}
            className={`h-8 px-3 rounded-full text-xs font-medium shrink-0 ${
              category === cat
                ? 'bg-primary text-white'
                : 'bg-surface border border-border text-muted'
            }`}
          >
            {cat === 'ALL' ? 'All' : cat}
          </button>
        ))}
      </div>

      {query.isLoading ? (
        <Skeleton className="h-40 w-full" />
      ) : (
        <div className="space-y-3">
          {query.data?.commands.map((c) => (
            <article key={c.id} className="comfy-card overflow-hidden hover:shadow-float transition-shadow">
              <div className="px-4 py-2.5 bg-elevated border-b border-border flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <div className="flex items-center gap-1.5 shrink-0" aria-hidden="true">
                    <span className="h-2.5 w-2.5 rounded-full bg-rose-400" />
                    <span className="h-2.5 w-2.5 rounded-full bg-amber-400" />
                    <span className="h-2.5 w-2.5 rounded-full bg-emerald-400" />
                  </div>
                  <h2 className="text-sm font-display font-bold truncate ml-1">{c.title}</h2>
                </div>
                <Badge tone="cyan">{c.category}</Badge>
              </div>
              <div className="p-4 space-y-3">
                <div className="rounded-xl bg-[#0B1120] border border-slate-800 p-3.5 flex items-center justify-between gap-3">
                  <code className="font-mono text-xs text-sky-300 break-all">
                    <span className="text-emerald-400 select-none mr-2">$</span>
                    {c.command}
                  </code>
                  <button
                    type="button"
                    onClick={() => copyCommand(c.id, c.command)}
                    className="h-8 px-3 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-100 text-xs font-medium inline-flex items-center gap-1.5 shrink-0 transition-colors"
                  >
                    {copiedId === c.id ? (
                      <Check className="h-3.5 w-3.5 text-emerald-400" />
                    ) : (
                      <Copy className="h-3.5 w-3.5" />
                    )}
                    {copiedId === c.id ? 'Copied' : 'Copy'}
                  </button>
                </div>
                <p className="text-xs text-muted leading-relaxed">{c.explanation}</p>
                <div className="text-[11px] font-mono text-foreground bg-elevated rounded-lg px-3 py-2">
                  <span className="text-primary font-semibold">Example: </span>
                  {c.example}
                </div>
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
