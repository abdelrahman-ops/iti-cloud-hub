'use client';

import React, { useEffect, useState } from 'react';
import { CheckCircle2, Clock, Sparkles, Zap } from 'lucide-react';
import { Badge } from '@/components/ui/Badge';

interface Quest {
  id: string;
  title: string;
  category: string;
  difficulty: 'EASY' | 'MEDIUM' | 'HARD';
  xp: number;
  eta: string;
  description: string;
}

const QUESTS: Quest[] = [
  {
    id: 'linux-perms',
    title: 'Master Linux File Permissions',
    category: 'Linux',
    difficulty: 'EASY',
    xp: 50,
    eta: '20 min',
    description: 'Practice chmod, chown, umask, and find files with SUID bits inside a safe scratch directory.',
  },
  {
    id: 'docker-slim',
    title: 'Shrink a Node.js Image Below 180MB',
    category: 'Docker',
    difficulty: 'MEDIUM',
    xp: 120,
    eta: '35 min',
    description: 'Convert a single-stage Dockerfile into a non-root multi-stage alpine build and compare image sizes.',
  },
  {
    id: 'k8s-probe',
    title: 'Zero-Downtime Rolling Update',
    category: 'Kubernetes',
    difficulty: 'HARD',
    xp: 200,
    eta: '45 min',
    description: 'Add readinessProbe and maxUnavailable=0 to a Deployment and curl continuously during rollout.',
  },
  {
    id: 'git-rebase',
    title: 'Clean History with Interactive Rebase',
    category: 'Git',
    difficulty: 'EASY',
    xp: 60,
    eta: '15 min',
    description: 'Squash 3 messy WIP commits into one clean commit with a descriptive message.',
  },
  {
    id: 'aws-iam',
    title: 'Least-Privilege S3 Bucket Policy',
    category: 'AWS',
    difficulty: 'MEDIUM',
    xp: 140,
    eta: '30 min',
    description: 'Write an IAM policy granting read-only access to a single prefix without wildcard Resource access.',
  },
  {
    id: 'net-dns',
    title: 'Trace a Full HTTP Request',
    category: 'Networking',
    difficulty: 'MEDIUM',
    xp: 100,
    eta: '25 min',
    description: 'Inspect DNS with dig, TCP handshake with curl -v, and open sockets with ss -tulnp.',
  },
];

export default function ChallengesPage() {
  const [completed, setCompleted] = useState<string[]>([]);
  const [filter, setFilter] = useState('ALL');

  useEffect(() => {
    try {
      const saved = localStorage.getItem('cloudhub-completed-quests');
      if (saved) setCompleted(JSON.parse(saved));
    } catch {
      // ignore
    }
  }, []);

  function toggleQuest(id: string) {
    setCompleted((prev) => {
      const next = prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id];
      try {
        localStorage.setItem('cloudhub-completed-quests', JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });
  }

  const totalXp = QUESTS.filter((q) => completed.includes(q.id)).reduce((acc, q) => acc + q.xp, 0);
  const categories = ['ALL', 'Linux', 'Docker', 'Kubernetes', 'Git', 'AWS', 'Networking'];
  const visible = QUESTS.filter((q) => filter === 'ALL' || q.category === filter);

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div className="space-y-1">
          <div className="kicker">Skill Quests</div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight flex items-center gap-2">
            <Zap className="h-6 w-6 text-primary" />
            Challenges
          </h1>
          <p className="text-sm text-muted">
            Bite-sized hands-on labs to level up your Cloud Platform skills. (Progress saved locally in this browser.)
          </p>
        </div>
        <div className="comfy-card px-4 py-2.5 flex items-center gap-2">
          <Sparkles className="h-4 w-4 text-amber-500" />
          <span className="font-display font-bold text-sm">{totalXp} XP</span>
          <span className="text-xs text-muted">earned</span>
        </div>
      </header>

      <div className="flex gap-1.5 overflow-x-auto no-scrollbar pb-1">
        {categories.map((c) => (
          <button
            key={c}
            type="button"
            onClick={() => setFilter(c)}
            className={`h-8 px-3.5 rounded-full text-xs font-semibold shrink-0 transition-all ${
              filter === c ? 'bg-primary text-white' : 'bg-surface border border-border text-muted'
            }`}
          >
            {c}
          </button>
        ))}
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {visible.map((q) => {
          const done = completed.includes(q.id);
          return (
            <article
              key={q.id}
              className={`comfy-card p-5 flex flex-col justify-between gap-4 transition-all ${
                done ? 'border-emerald-500/40 bg-emerald-500/5' : ''
              }`}
            >
              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <Badge tone="blue">{q.category}</Badge>
                    <Badge
                      tone={q.difficulty === 'EASY' ? 'emerald' : q.difficulty === 'MEDIUM' ? 'amber' : 'rose'}
                    >
                      {q.difficulty}
                    </Badge>
                  </div>
                  <span className="font-mono text-xs font-bold text-primary">+{q.xp} XP</span>
                </div>
                <h2 className="font-display font-bold text-base">{q.title}</h2>
                <p className="text-xs text-muted leading-relaxed">{q.description}</p>
              </div>

              <div className="flex items-center justify-between gap-2 pt-2 border-t border-border">
                <span className="text-xs text-muted inline-flex items-center gap-1">
                  <Clock className="h-3.5 w-3.5" /> {q.eta}
                </span>
                <button
                  type="button"
                  onClick={() => toggleQuest(q.id)}
                  className={`h-9 px-3.5 rounded-full text-xs font-semibold inline-flex items-center gap-1.5 transition-all ${
                    done
                      ? 'bg-emerald-500 text-white'
                      : 'bg-elevated hover:bg-primary hover:text-white text-foreground'
                  }`}
                >
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  {done ? 'Completed' : 'Mark Complete'}
                </button>
              </div>
            </article>
          );
        })}
      </div>
    </div>
  );
}
