'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft,
  Calendar,
  ExternalLink,
  Globe,
  Link2,
  Lock,
  Plus,
  Trash2,
} from 'lucide-react';
import { apiFetch } from '@/lib/api';
import { useApp } from '@/components/Providers';
import { Badge, Skeleton } from '@/components/ui/Badge';
import { BottomSheet } from '@/components/ui/BottomSheet';
import { CourseBannerArt } from '@/components/ui/CourseArt';
import { CloudinaryUploadZone } from '@/components/ui/CloudinaryUploadZone';

interface CourseDetail {
  name: string;
  slug: string;
  customImageUrl?: string | null;
  sessions: Array<{
    id: string;
    dayOfWeek: string;
    eventDate: string | null;
    startTime: string;
    endTime: string;
    eventType: string;
    instructor: string | null;
    location: string | null;
  }>;
  artifacts: Array<{
    id: string;
    ownerId: string;
    ownerName: string;
    visibility: 'COHORT' | 'PERSONAL';
    title: string;
    url: string;
    description: string | null;
    category: string;
  }>;
}

export default function CourseDetailPage() {
  const { slug } = useParams<{ slug: string }>();
  const { user, openPersonaSheet, toast } = useApp();
  const queryClient = useQueryClient();

  const [addOpen, setAddOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [url, setUrl] = useState('');
  const [category, setCategory] = useState('LINK');
  const [visibility, setVisibility] = useState<'COHORT' | 'PERSONAL'>('COHORT');
  const [description, setDescription] = useState('');

  const query = useQuery({
    queryKey: ['course', slug],
    queryFn: () => apiFetch<{ course: CourseDetail }>(`/courses/${slug}`),
  });

  const course = query.data?.course;

  const addArtifact = useMutation({
    mutationFn: () =>
      apiFetch('/artifacts', {
        method: 'POST',
        json: {
          courseName: course!.name,
          title: title.trim(),
          url: url.trim(),
          category,
          visibility,
          description: description.trim() || null,
        },
      }),
    onSuccess: async () => {
      toast(visibility === 'COHORT' ? 'Shared with cohort!' : 'Saved privately!', 'success');
      setAddOpen(false);
      setTitle('');
      setUrl('');
      setDescription('');
      await queryClient.invalidateQueries({ queryKey: ['course', slug] });
    },
    onError: (err: Error) => toast(err.message, 'error'),
  });

  const deleteArtifact = useMutation({
    mutationFn: (id: string) => apiFetch(`/artifacts/${id}`, { method: 'DELETE' }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['course', slug] });
    },
  });

  if (query.isLoading) return <Skeleton className="h-64 w-full rounded-3xl" />;
  if (!course) return <div className="text-sm text-muted">Course not found.</div>;

  const isStaff = user && (user.role === 'ADMIN' || user.role === 'MODERATOR');

  return (
    <div className="space-y-6">
      <Link href="/courses" className="inline-flex items-center gap-1.5 text-xs font-semibold text-muted hover:text-foreground">
        <ArrowLeft className="h-4 w-4" /> All Courses
      </Link>

      <header className="comfy-card p-3 space-y-4">
        <CourseBannerArt
          courseName={course.name}
          customImageUrl={course.customImageUrl}
          className="h-32 sm:h-40"
        />
        <div className="px-2 pb-2 flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1">
            <Badge tone="blue">{course.sessions.length} sessions</Badge>
            <h1 className="font-display text-2xl sm:text-3xl font-bold">{course.name}</h1>
          </div>
          <button
            type="button"
            onClick={() => (user ? setAddOpen(true) : openPersonaSheet())}
            className="h-10 px-4 rounded-full bg-primary hover:bg-primary-hover text-white text-xs font-semibold inline-flex items-center gap-1.5 shadow-sm"
          >
            <Plus className="h-4 w-4" /> Share Artifact
          </button>
        </div>
        {isStaff && (
          <div className="px-2 pb-2">
            <CloudinaryUploadZone
              category="COURSE_IMAGE"
              targetId={course.slug}
              accept="image/png,image/jpeg,image/webp"
              label="Update course banner image"
              hint="PNG, JPG, or WebP up to 8 MB (Staff only)"
              compact
              onUploaded={async () => {
                toast('Course cover image updated!', 'success');
                await queryClient.invalidateQueries({ queryKey: ['course', slug] });
              }}
              onError={(msg) => toast(msg, 'error')}
            />
          </div>
        )}
      </header>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Shared & Personal Artifacts */}
        <section className="lg:col-span-7 space-y-3">
          <h2 className="font-display font-bold text-base">Shared Links, Videos & Repos</h2>
          {course.artifacts.length === 0 ? (
            <div className="comfy-card p-6 text-center text-xs text-muted">
              No artifacts yet. Share a YouTube tutorial, GitHub repo, Drive folder, or study notes with the cohort!
            </div>
          ) : (
            <div className="space-y-2.5">
              {course.artifacts.map((a) => (
                <div key={a.id} className="comfy-card p-4 flex items-start justify-between gap-3">
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Badge tone="cyan">{a.category}</Badge>
                      <Badge tone={a.visibility === 'COHORT' ? 'emerald' : 'slate'}>
                        {a.visibility === 'COHORT' ? <><Globe className="h-3 w-3" /> Cohort</> : <><Lock className="h-3 w-3" /> Private</>}
                      </Badge>
                    </div>
                    <a
                      href={a.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-sm font-semibold text-foreground hover:text-primary inline-flex items-center gap-1"
                    >
                      <Link2 className="h-3.5 w-3.5 shrink-0" />
                      <span className="truncate">{a.title}</span>
                      <ExternalLink className="h-3 w-3 shrink-0" />
                    </a>
                    {a.description && <p className="text-xs text-muted">{a.description}</p>}
                    <div className="text-[11px] text-muted">Added by {a.ownerName}</div>
                  </div>
                  {user && (user.id === a.ownerId || isStaff) && (
                    <button
                      type="button"
                      onClick={() => deleteArtifact.mutate(a.id)}
                      className="h-8 w-8 rounded-full hover:bg-rose-500/10 text-muted hover:text-rose-500 inline-flex items-center justify-center shrink-0"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Course Sessions */}
        <section className="lg:col-span-5 space-y-3">
          <h2 className="font-display font-bold text-base">Sessions</h2>
          <div className="comfy-card divide-y divide-border overflow-hidden max-h-[520px] overflow-y-auto">
            {course.sessions.map((s) => (
              <div key={s.id} className="p-3.5 flex items-center justify-between gap-2 text-xs">
                <div>
                  <div className="font-semibold flex items-center gap-1.5">
                    <Calendar className="h-3.5 w-3.5 text-primary" />
                    {s.dayOfWeek} · {s.eventDate}
                  </div>
                  <div className="text-muted mt-0.5">
                    {s.startTime}–{s.endTime} {s.location ? `· ${s.location}` : ''}
                  </div>
                </div>
                <Badge tone="slate">{s.eventType}</Badge>
              </div>
            ))}
          </div>
        </section>
      </div>

      <BottomSheet open={addOpen} onClose={() => setAddOpen(false)} title={`Share in ${course.name}`}>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            addArtifact.mutate();
          }}
          className="space-y-3.5"
        >
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setVisibility('COHORT')}
              className={`h-11 rounded-2xl border text-xs font-semibold inline-flex items-center justify-center gap-1.5 ${
                visibility === 'COHORT' ? 'border-emerald-500 bg-emerald-500/12 text-emerald-600 dark:text-emerald-300' : 'border-border bg-elevated/40 text-muted'
              }`}
            >
              <Globe className="h-3.5 w-3.5" /> Share with cohort
            </button>
            <button
              type="button"
              onClick={() => setVisibility('PERSONAL')}
              className={`h-11 rounded-2xl border text-xs font-semibold inline-flex items-center justify-center gap-1.5 ${
                visibility === 'PERSONAL' ? 'border-primary bg-primary-soft text-primary' : 'border-border bg-elevated/40 text-muted'
              }`}
            >
              <Lock className="h-3.5 w-3.5" /> Save privately
            </button>
          </div>
          <input required value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Title" className="w-full h-11 rounded-2xl bg-elevated/60 border border-border px-3.5 text-sm" />
          <input required type="url" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://..." className="w-full h-11 rounded-2xl bg-elevated/60 border border-border px-3.5 text-sm" />
          <select value={category} onChange={(e) => setCategory(e.target.value)} className="w-full h-10 rounded-xl bg-elevated/60 border border-border px-3 text-xs">
            <option value="DRIVE">Google Drive</option>
            <option value="VIDEO">YouTube Video</option>
            <option value="GITHUB">GitHub Repo</option>
            <option value="DOC">Google Doc</option>
            <option value="PDF">PDF</option>
            <option value="ARTICLE">Article</option>
            <option value="LINK">Link</option>
          </select>
          <textarea rows={2} value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Why is this useful?" className="w-full rounded-xl bg-elevated/60 border border-border p-3 text-xs" />
          <button type="submit" disabled={addArtifact.isPending} className="w-full h-11 rounded-full bg-primary text-white text-sm font-semibold">
            {addArtifact.isPending ? 'Saving...' : 'Save Artifact'}
          </button>
        </form>
      </BottomSheet>
    </div>
  );
}
