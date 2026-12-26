'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { BookOpen, Calendar, Layers, Search } from 'lucide-react';
import { apiFetch } from '@/lib/api';
import { Badge, Skeleton } from '@/components/ui/Badge';
import { CourseBannerArt } from '@/components/ui/CourseArt';

interface CourseSummary {
  name: string;
  slug: string;
  sessionCount: number;
  artifactCount: number;
  nextDate: string | null;
}

export default function CoursesPage() {
  const [search, setSearch] = useState('');

  const query = useQuery({
    queryKey: ['courses'],
    queryFn: () => apiFetch<{ courses: CourseSummary[] }>('/courses'),
  });

  const list = (query.data?.courses ?? []).filter((c) =>
    c.name.toLowerCase().includes(search.trim().toLowerCase()),
  );

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-1.5">
          <div className="kicker">Learning Spaces</div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight flex items-center gap-2.5">
            <BookOpen className="h-6 w-6 text-primary" />
            Course Directory
          </h1>
          <p className="text-sm text-muted max-w-xl">
            Auto-generated from your live ITI timetable. Each space gathers sessions, shared artifacts, videos, and tasks.
          </p>
        </div>

        <div className="relative w-full sm:w-72">
          <Search className="h-4 w-4 text-muted absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search courses..."
            className="w-full h-11 rounded-full pl-10 pr-4 text-sm"
          />
        </div>
      </header>

      {query.isLoading ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
          <Skeleton className="h-52 rounded-3xl" />
          <Skeleton className="h-52 rounded-3xl" />
          <Skeleton className="h-52 rounded-3xl" />
        </div>
      ) : list.length === 0 ? (
        <div className="comfy-card p-10 text-center text-sm text-muted">
          No courses found yet. Sync your ITI schedule sheet to populate courses automatically.
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
          {list.map((c) => (
            <Link
              key={c.slug}
              href={`/courses/${c.slug}`}
              className="group comfy-card p-3 hover:shadow-float hover:-translate-y-1 transition-all duration-200 flex flex-col gap-3.5"
            >
              <CourseBannerArt courseName={c.name} className="h-28" />
              <div className="px-2 pb-1.5 space-y-3 flex-1 flex flex-col justify-between">
                <h2 className="font-display font-bold text-base leading-snug group-hover:text-primary transition-colors">
                  {c.name}
                </h2>
                <div className="flex items-center justify-between gap-2 text-xs text-muted pt-2 border-t border-border">
                  <div className="flex items-center gap-3">
                    <Badge tone="blue">{c.sessionCount} sessions</Badge>
                    <span className="inline-flex items-center gap-1">
                      <Layers className="h-3.5 w-3.5" /> {c.artifactCount}
                    </span>
                  </div>
                  {c.nextDate && (
                    <span className="inline-flex items-center gap-1 font-mono text-[11px]">
                      <Calendar className="h-3 w-3 text-primary" /> {c.nextDate.slice(5)}
                    </span>
                  )}
                </div>
              </div>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
