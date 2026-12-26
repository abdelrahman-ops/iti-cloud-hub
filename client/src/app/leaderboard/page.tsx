'use client';

import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Info, Medal, Sparkles, Trophy } from 'lucide-react';
import { apiFetch } from '@/lib/api';
import { Badge, Skeleton } from '@/components/ui/Badge';
import { AvatarGlyph } from '@/components/ui/AvatarGlyph';

interface RotationStats {
  completedSessions: number;
  videosSubmitted: number;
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

const CATEGORIES = [
  'Participation',
  'Videos Submitted',
  'Consistency',
];

export default function LeaderboardPage() {
  const [category, setCategory] = useState('Participation');

  const query = useQuery({
    queryKey: ['rotation', 'stats'],
    queryFn: () => apiFetch<RotationStats>('/rotation/stats'),
  });

  const ranked = [...(query.data?.distribution ?? [])]
    .filter((m) => m.isActive)
    .sort((a, b) => {
      if (category === 'Videos Submitted') return b.videos - a.videos || b.turns - a.turns;
      return b.turns - a.turns || b.videos - a.videos || a.displayName.localeCompare(b.displayName);
    });

  const top3 = ranked.slice(0, 3);

  return (
    <div className="space-y-6">
      <header className="space-y-1.5">
        <div className="kicker">Community Recognition</div>
        <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight flex items-center gap-2">
          <Trophy className="h-6 w-6 text-amber-500" />
          Cohort Highlights
        </h1>
        <p className="text-sm text-muted">
          Healthy, non-toxic recognition celebrating consistency, clear explanations, and showing up for each other.
        </p>
      </header>

      <div className="flex gap-2 overflow-x-auto no-scrollbar pb-1">
        {CATEGORIES.map((cat) => (
          <button
            key={cat}
            type="button"
            onClick={() => setCategory(cat)}
            className={`h-9 px-4 rounded-full text-xs font-semibold shrink-0 transition-all ${
              category === cat
                ? 'bg-primary text-white shadow-sm'
                : 'bg-surface border border-border text-muted hover:text-foreground'
            }`}
          >
            {cat}
          </button>
        ))}
      </div>

      {query.isLoading ? (
        <Skeleton className="h-56 w-full rounded-3xl" />
      ) : ranked.length === 0 ? (
        <div className="comfy-card p-8 text-center space-y-2">
          <Sparkles className="h-8 w-8 text-primary mx-auto" />
          <p className="text-sm font-semibold">No cohort stats yet</p>
          <p className="text-xs text-muted">
            Once the problem-solving rotation sheet syncs, real participation highlights appear here automatically.
          </p>
        </div>
      ) : (
        <>
          {/* Friendly Podium */}
          <section className="grid grid-cols-3 gap-3 items-end pt-2">
            {[top3[1], top3[0], top3[2]].map((item, i) => {
              if (!item) return <div key={i} />;
              const place = i === 1 ? 1 : i === 0 ? 2 : 3;
              return (
                <div
                  key={item.id}
                  className={`comfy-card p-4 text-center flex flex-col items-center gap-2 ${
                    place === 1 ? 'border-amber-400/50 pb-6 -mt-2 shadow-float' : ''
                  }`}
                >
                  <Badge tone={place === 1 ? 'amber' : place === 2 ? 'cyan' : 'slate'}>
                    <Medal className="h-3 w-3" /> #{place}
                  </Badge>
                  <AvatarGlyph avatarId={item.avatar} size="lg" />
                  <div className="font-display font-bold text-xs sm:text-sm truncate w-full">
                    {item.displayName}
                  </div>
                  <div className="font-mono text-[11px] text-primary font-semibold">
                    {category === 'Videos Submitted' ? `${item.videos} videos` : `${item.turns} turns`}
                  </div>
                </div>
              );
            })}
          </section>

          {/* Full List */}
          <section className="comfy-card divide-y divide-border overflow-hidden">
            {ranked.map((m, idx) => (
              <div key={m.id} className="px-4 py-3 flex items-center justify-between gap-3 hover:bg-elevated/40 transition-colors">
                <div className="flex items-center gap-3 min-w-0">
                  <span className="font-mono text-xs font-bold text-muted w-6 text-center">
                    {idx + 1}
                  </span>
                  <AvatarGlyph avatarId={m.avatar} size="md" />
                  <div className="min-w-0">
                    <div className="text-sm font-semibold truncate">{m.displayName}</div>
                    <div className="text-[11px] text-muted">
                      {m.lastDate ? `Last session ${m.lastDate}` : 'Upcoming turn'}
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <Badge tone="blue">{m.turns} turns</Badge>
                  <Badge tone="emerald">{m.videos} vid</Badge>
                </div>
              </div>
            ))}
          </section>
        </>
      )}

      {/* How XP / Recognition Works */}
      <section className="comfy-card p-5 flex gap-3 items-start">
        <Info className="h-5 w-5 text-primary shrink-0 mt-0.5" />
        <div className="text-xs text-muted space-y-1 leading-relaxed">
          <p className="font-semibold text-foreground">Built for fairness, not toxicity</p>
          <p>
            Participation counts come directly from the synchronized rotation sheet and submitted YouTube explanations. The rotation engine ensures every active student gets equal turns before anyone repeats.
          </p>
        </div>
      </section>
    </div>
  );
}
