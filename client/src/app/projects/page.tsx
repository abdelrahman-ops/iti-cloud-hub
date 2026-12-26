'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowRight,
  CalendarDays,
  FolderKanban,
  Link2,
  Plus,
  Sparkles,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { canManageProjectsRole } from '@cloudhub/shared';
import { apiFetch } from '@/lib/api';
import { useApp } from '@/components/Providers';
import { Badge, Skeleton } from '@/components/ui/Badge';
import { BottomSheet } from '@/components/ui/BottomSheet';
import { CourseBannerArt } from '@/components/ui/CourseArt';
import { FormField } from '@/components/ui/FormField';

interface ProjectListItem {
  id: string;
  title: string;
  description: string | null;
  courseName: string | null;
  status: 'PLANNING' | 'ACTIVE' | 'IN_REVIEW' | 'COMPLETED' | 'ARCHIVED';
  teamSize: number;
  maxTeams: number | null;
  startDate: string | null;
  dueDate: string | null;
  createdByName: string;
  teams: Array<{ id: string; name: string }>;
  progress: {
    total: number;
    completed: number;
    inProgress: number;
    blocked: number;
    progressPct: number;
  };
  assignedStudents: number;
  totalActiveStudents: number;
  unassignedStudentsCount: number;
}

const STATUS_TONE: Record<string, 'blue' | 'emerald' | 'amber' | 'cyan' | 'slate'> = {
  PLANNING: 'cyan',
  ACTIVE: 'blue',
  IN_REVIEW: 'amber',
  COMPLETED: 'emerald',
  ARCHIVED: 'slate',
};

export default function ProjectsPage() {
  const { user, toast } = useApp();
  const queryClient = useQueryClient();
  const canManage = canManageProjectsRole(user?.role);

  const [createOpen, setCreateOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [courseName, setCourseName] = useState('');
  const [description, setDescription] = useState('');
  const [objectives, setObjectives] = useState('');
  const [teamSize, setTeamSize] = useState('2');
  const [maxTeams, setMaxTeams] = useState('');
  const [startDate, setStartDate] = useState('');
  const [dueDate, setDueDate] = useState('');
  const [resTitle, setResTitle] = useState('');
  const [resUrl, setResUrl] = useState('');
  const [resources, setResources] = useState<Array<{ title: string; url: string }>>([]);

  const projectsQuery = useQuery({
    queryKey: ['projects'],
    queryFn: () => apiFetch<{ projects: ProjectListItem[] }>('/projects'),
  });

  const coursesQuery = useQuery({
    queryKey: ['courses'],
    queryFn: () => apiFetch<{ courses: Array<{ name: string; slug: string }> }>('/courses'),
  });

  const createProject = useMutation({
    mutationFn: () => {
      const allResources = [...resources];
      if (resUrl.trim()) {
        allResources.push({
          title: resTitle.trim() || resUrl.trim(),
          url: resUrl.trim(),
        });
      }
      return apiFetch<{ project: { id: string } }>('/projects', {
        method: 'POST',
        json: {
          title: title.trim(),
          courseName: courseName || null,
          description: description.trim() || null,
          objectives: objectives.trim() || null,
          teamSize: Number(teamSize) || 2,
          maxTeams: maxTeams ? Number(maxTeams) : null,
          startDate: startDate || null,
          dueDate: dueDate || null,
          resources: allResources,
        },
      });
    },
    onSuccess: async () => {
      toast('Project created! Now form teams or assign deliverables.', 'success');
      setCreateOpen(false);
      setTitle('');
      setDescription('');
      setObjectives('');
      setResTitle('');
      setResUrl('');
      setResources([]);
      await queryClient.invalidateQueries({ queryKey: ['projects'] });
    },
    onError: (err: Error) => toast(err.message, 'error'),
  });

  const deleteProject = useMutation({
    mutationFn: (projectId: string) =>
      apiFetch(`/projects/${projectId}`, { method: 'DELETE' }),
    onSuccess: async () => {
      toast('Project deleted.', 'info');
      await queryClient.invalidateQueries({ queryKey: ['projects'] });
    },
    onError: (err: Error) => toast(err.message, 'error'),
  });

  const projects = projectsQuery.data?.projects ?? [];

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div className="space-y-1">
          <div className="kicker">Collaborative Engineering</div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight flex items-center gap-2">
            <FolderKanban className="h-6 w-6 text-primary" />
            Projects & Project Teams
          </h1>
          <p className="text-sm text-muted">
            Structured track projects, conflict-free team formation across our cohort, and live deliverable tracking.
          </p>
        </div>

        {canManage && (
          <button
            type="button"
            onClick={() => setCreateOpen(true)}
            className="h-10 px-4 rounded-full bg-primary hover:bg-primary-hover text-white text-xs font-semibold inline-flex items-center gap-1.5 shadow-sm"
          >
            <Plus className="h-4 w-4" />
            New Project
          </button>
        )}
      </header>

      {projectsQuery.isLoading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <Skeleton className="h-64 rounded-3xl" />
          <Skeleton className="h-64 rounded-3xl" />
        </div>
      ) : projects.length === 0 ? (
        <div className="comfy-card p-10 text-center space-y-3">
          <Sparkles className="h-9 w-9 text-primary mx-auto" />
          <h2 className="font-display text-lg font-bold">No active track projects yet</h2>
          <p className="text-xs text-muted max-w-md mx-auto">
            {canManage
              ? 'Create your first project (e.g., Bash Automation Project with teams of 2) to organize students and assign team deliverables.'
              : 'When the Supervisor or Track Leader publishes a cohort project and forms teams, your workspace will appear here.'}
          </p>
          {canManage && (
            <button
              type="button"
              onClick={() => setCreateOpen(true)}
              className="h-10 px-5 rounded-full bg-primary text-white text-xs font-semibold inline-flex items-center gap-1.5"
            >
              <Plus className="h-4 w-4" /> Create First Project
            </button>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          {projects.map((p) => (
            <div
              key={p.id}
              className="group comfy-card p-4 flex flex-col justify-between gap-4 hover:shadow-float hover:-translate-y-0.5 transition-all"
            >
              <div className="space-y-3.5">
                <Link href={`/projects/${p.id}`} className="block">
                  <CourseBannerArt courseName={p.courseName ?? p.title} compact />
                </Link>

                <div className="px-1 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Badge tone={STATUS_TONE[p.status] ?? 'blue'}>{p.status}</Badge>
                      <Badge tone="slate">Teams of {p.teamSize}</Badge>
                      {p.unassignedStudentsCount > 0 && canManage && (
                        <Badge tone="amber">{p.unassignedStudentsCount} unassigned</Badge>
                      )}
                    </div>
                    <div className="flex items-center gap-2">
                      {p.dueDate && (
                        <span className="text-[11px] font-mono text-muted inline-flex items-center gap-1">
                          <CalendarDays className="h-3.5 w-3.5" />
                          Due {p.dueDate.slice(0, 10)}
                        </span>
                      )}
                      {canManage && (
                        <button
                          type="button"
                          aria-label={`Delete ${p.title}`}
                          onClick={() => {
                            if (window.confirm(`Delete project "${p.title}" and its teams?`)) {
                              deleteProject.mutate(p.id);
                            }
                          }}
                          disabled={deleteProject.isPending}
                          className="h-7 w-7 rounded-lg text-muted hover:text-rose-500 hover:bg-rose-500/10 inline-flex items-center justify-center transition-colors"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>

                  <Link href={`/projects/${p.id}`} className="block">
                    <h2 className="font-display text-xl font-bold group-hover:text-primary transition-colors">
                      {p.title}
                    </h2>
                  </Link>
                  {p.courseName && (
                    <div className="text-xs font-semibold text-primary">{p.courseName}</div>
                  )}
                  {p.description && (
                    <p className="text-xs text-muted line-clamp-2 leading-relaxed">
                      {p.description}
                    </p>
                  )}
                </div>
              </div>

              <div className="px-1 pt-2 border-t border-border/70 space-y-2.5">
                <div className="space-y-1">
                  <div className="flex items-center justify-between text-[11px] font-semibold">
                    <span className="text-muted">
                      Deliverables: {p.progress.completed}/{p.progress.total} completed
                    </span>
                    <span className="text-primary">{p.progress.progressPct}%</span>
                  </div>
                  <div className="h-2 w-full rounded-full bg-elevated overflow-hidden">
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-[#5B5FEF] to-[#10B981] transition-all"
                      style={{ width: `${p.progress.progressPct}%` }}
                    />
                  </div>
                </div>

                <div className="flex items-center justify-between text-xs">
                  <span className="text-muted inline-flex items-center gap-1.5">
                    <Users className="h-3.5 w-3.5 text-primary" />
                    {p.teams.length} team{p.teams.length === 1 ? '' : 's'} · {p.assignedStudents}/
                    {p.totalActiveStudents} students
                  </span>
                  <Link href={`/projects/${p.id}`} className="font-semibold text-primary inline-flex items-center gap-1">
                    Open Workspace <ArrowRight className="h-3.5 w-3.5" />
                  </Link>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Wide Create Project Modal (Admin / Supervisor / Track Leader) */}
      <BottomSheet
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        size="xl"
        title="Create Track Project"
        subtitle="Configure project brief, team size, deadlines, and reference materials."
        footer={
          <div className="flex items-center justify-end gap-2.5">
            <button
              type="button"
              onClick={() => setCreateOpen(false)}
              className="h-10 px-4 rounded-full border border-border bg-surface hover:bg-elevated text-xs font-semibold"
            >
              Cancel
            </button>
            <button
              type="submit"
              form="create-project-form"
              disabled={createProject.isPending}
              className="h-10 px-5 rounded-full bg-primary hover:bg-primary-hover text-white text-xs font-semibold"
            >
              {createProject.isPending ? 'Creating...' : 'Create Project'}
            </button>
          </div>
        }
      >
        <form
          id="create-project-form"
          onSubmit={(e) => {
            e.preventDefault();
            createProject.mutate();
          }}
          className="space-y-4"
        >
          <div className="grid grid-cols-1 md:grid-cols-12 gap-4">
            <div className="md:col-span-7">
              <FormField label="Project Title" required>
                <input
                  required
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="e.g. Bash Automation Project"
                  className="w-full h-11 rounded-xl px-3.5 text-sm"
                />
              </FormField>
            </div>
            <div className="md:col-span-5">
              <FormField label="Course / Technical Topic">
                <select
                  value={courseName}
                  onChange={(e) => setCourseName(e.target.value)}
                  className="w-full h-11 rounded-xl px-3 text-xs"
                >
                  <option value="">General Track Project</option>
                  {(coursesQuery.data?.courses ?? []).map((c) => (
                    <option key={c.slug} value={c.name}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </FormField>
            </div>
          </div>

          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            <FormField label="Students per Team" required>
              <input
                type="number"
                min={1}
                max={22}
                required
                value={teamSize}
                onChange={(e) => setTeamSize(e.target.value)}
                className="w-full h-10 rounded-xl px-3 text-xs"
              />
            </FormField>
            <FormField label="Max Teams (optional)">
              <input
                type="number"
                min={1}
                max={30}
                value={maxTeams}
                onChange={(e) => setMaxTeams(e.target.value)}
                placeholder="Auto"
                className="w-full h-10 rounded-xl px-3 text-xs"
              />
            </FormField>
            <FormField label="Start Date">
              <input
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className="w-full h-10 rounded-xl px-2.5 text-xs"
              />
            </FormField>
            <FormField label="Deadline">
              <input
                type="date"
                value={dueDate}
                onChange={(e) => setDueDate(e.target.value)}
                className="w-full h-10 rounded-xl px-2.5 text-xs"
              />
            </FormField>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <FormField label="Summary Description">
              <textarea
                rows={3}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Overview of what teams will build..."
                className="w-full rounded-xl p-3 text-xs"
              />
            </FormField>
            <FormField label="Instructions & Objectives">
              <textarea
                rows={3}
                value={objectives}
                onChange={(e) => setObjectives(e.target.value)}
                placeholder="Evaluation criteria, submission format, required scripts..."
                className="w-full rounded-xl p-3 text-xs"
              />
            </FormField>
          </div>

          <div className="rounded-2xl bg-elevated/60 border border-border p-3.5 space-y-2.5">
            <div className="text-xs font-semibold">Reference Links & Specifications (optional)</div>
            <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
              <input
                value={resTitle}
                onChange={(e) => setResTitle(e.target.value)}
                placeholder="Resource title (e.g. Starter Repo)"
                className="sm:col-span-4 h-9 rounded-xl px-3 text-xs"
              />
              <div className="sm:col-span-6 relative">
                <Link2 className="h-3.5 w-3.5 text-muted absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="url"
                  value={resUrl}
                  onChange={(e) => setResUrl(e.target.value)}
                  placeholder="https://..."
                  className="w-full h-9 rounded-xl pl-8 pr-3 text-xs"
                />
              </div>
              <button
                type="button"
                onClick={() => {
                  if (!resUrl.trim()) return;
                  setResources((prev) => [
                    ...prev,
                    { title: resTitle.trim() || resUrl.trim(), url: resUrl.trim() },
                  ]);
                  setResTitle('');
                  setResUrl('');
                }}
                className="sm:col-span-2 h-9 rounded-xl bg-surface border border-border hover:bg-primary hover:text-white text-xs font-semibold"
              >
                Add
              </button>
            </div>
            {resources.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {resources.map((r, idx) => (
                  <span
                    key={`${r.url}-${idx}`}
                    className="inline-flex items-center gap-1.5 rounded-full bg-surface border border-border px-2.5 py-1 text-[11px]"
                  >
                    {r.title}
                    <button
                      type="button"
                      onClick={() => setResources((prev) => prev.filter((_, i) => i !== idx))}
                      className="text-muted hover:text-rose-500"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </span>
                ))}
              </div>
            )}
          </div>
        </form>
      </BottomSheet>
    </div>
  );
}
