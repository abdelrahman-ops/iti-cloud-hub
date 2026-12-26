'use client';

import React, { useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  CalendarDays,
  CheckSquare,
  Columns3,
  FolderKanban,
  Globe,
  Link2,
  List,
  ListTodo,
  Lock,
  MessageSquare,
  Paperclip,
  Plus,
  Search,
  Trash2,
  Upload,
  Users,
  X,
} from 'lucide-react';
import {
  getCourseColor,
  type DeliveryConfigItem,
  type TaskRequirementItem,
} from '@cloudhub/shared';
import { apiFetch } from '@/lib/api';
import { uploadToCloudinary } from '@/lib/cloudinaryUpload';
import { useApp } from '@/components/Providers';
import { Badge, Skeleton } from '@/components/ui/Badge';
import { BottomSheet } from '@/components/ui/BottomSheet';
import { FormField } from '@/components/ui/FormField';
import {
  DeliveryConfigEditor,
  RequirementsEditor,
} from '@/components/tasks/DeliveryConfigEditor';

type TaskStatus =
  | 'BACKLOG'
  | 'TODO'
  | 'IN_PROGRESS'
  | 'BLOCKED'
  | 'IN_REVIEW'
  | 'COMPLETED'
  | 'CANCELLED';

interface TaskAttachment {
  id: string;
  kind: string;
  title: string;
  filename: string | null;
  sizeBytes: number | null;
  externalUrl: string | null;
}

interface TaskItem {
  id: string;
  ownerId: string;
  ownerName: string;
  visibility: 'COHORT' | 'PERSONAL';
  title: string;
  description: string | null;
  taskType: string;
  courseName: string | null;
  topic: string | null;
  startDate: string | null;
  dueDate: string | null;
  priority: 'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT';
  status: TaskStatus;
  tags: string[];
  checklist: Array<{ text: string; done: boolean }>;
  group: { id: string; name: string } | null;
  project?: { id: string; title: string; courseName: string | null } | null;
  projectTeam?: { id: string; name: string; code: string | null } | null;
  attachments: TaskAttachment[];
  _count: { comments: number };
}

interface ProjectOption {
  id: string;
  title: string;
  courseName: string | null;
  teams: Array<{ id: string; name: string }>;
}

interface GroupItem {
  id: string;
  name: string;
  courseName: string | null;
  _count: { tasks: number };
}

const KANBAN_COLS: Array<{ status: TaskStatus; label: string; color: string }> = [
  { status: 'BACKLOG', label: 'Backlog', color: 'border-t-slate-400' },
  { status: 'TODO', label: 'To Do', color: 'border-t-blue-500' },
  { status: 'IN_PROGRESS', label: 'In Progress', color: 'border-t-indigo-500' },
  { status: 'BLOCKED', label: 'Blocked', color: 'border-t-rose-500' },
  { status: 'IN_REVIEW', label: 'In Review', color: 'border-t-amber-500' },
  { status: 'COMPLETED', label: 'Completed', color: 'border-t-emerald-500' },
];

const PRIORITY_TONE: Record<string, 'slate' | 'blue' | 'amber' | 'rose'> = {
  LOW: 'slate',
  MEDIUM: 'blue',
  HIGH: 'amber',
  URGENT: 'rose',
};

export default function TasksPage() {
  const { user, openPersonaSheet, toast } = useApp();
  const queryClient = useQueryClient();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [view, setView] = useState<'kanban' | 'list' | 'groups'>('kanban');
  const [search, setSearch] = useState('');
  const [scope, setScope] = useState<'ALL' | 'MINE' | 'COHORT'>('ALL');
  const [courseFilter, setCourseFilter] = useState('ALL');
  const [priorityFilter, setPriorityFilter] = useState('ALL');

  // Create Task sheet state
  const [createOpen, setCreateOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [summary, setSummary] = useState('');
  const [description, setDescription] = useState('');
  const [instructions, setInstructions] = useState('');
  const [taskType, setTaskType] = useState('ASSIGNMENT');
  const [visibility, setVisibility] = useState<'PERSONAL' | 'COHORT'>('PERSONAL');
  const [groupId, setGroupId] = useState('');
  const [projectId, setProjectId] = useState('');
  const [projectTeamId, setProjectTeamId] = useState('');
  const [courseName, setCourseName] = useState('');
  const [topic, setTopic] = useState('');
  const [priority, setPriority] = useState<'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT'>('MEDIUM');
  const [startDate, setStartDate] = useState('');
  const [dueDate, setDueDate] = useState('');
  const [timezone, setTimezone] = useState('Africa/Cairo');
  const [estimatedMinutes, setEstimatedMinutes] = useState('');
  const [assignmentMode, setAssignmentMode] = useState<'INDIVIDUAL' | 'TEAM'>('INDIVIDUAL');
  const [allowResubmission, setAllowResubmission] = useState(true);
  const [isDraft, setIsDraft] = useState(false);
  const [isPublicShared, setIsPublicShared] = useState(false);
  const [requirements, setRequirements] = useState<TaskRequirementItem[]>([]);
  const [deliveryConfig, setDeliveryConfig] = useState<DeliveryConfigItem[]>([]);
  const [showAdvancedBrief, setShowAdvancedBrief] = useState(false);
  const [tagsRaw, setTagsRaw] = useState('');
  const [checklistRaw, setChecklistRaw] = useState('');
  const [linkTitle, setLinkTitle] = useState('');
  const [linkUrl, setLinkUrl] = useState('');
  const [pendingFiles, setPendingFiles] = useState<File[]>([]);
  const [creating, setCreating] = useState(false);

  // Create Group sheet state
  const [groupSheetOpen, setGroupSheetOpen] = useState(false);
  const [newGroupName, setNewGroupName] = useState('');
  const [newGroupCourse, setNewGroupCourse] = useState('');

  const tasksQuery = useQuery({
    queryKey: ['tasks'],
    queryFn: () => apiFetch<{ tasks: TaskItem[] }>('/tasks'),
  });

  const coursesQuery = useQuery({
    queryKey: ['courses'],
    queryFn: () => apiFetch<{ courses: Array<{ name: string; slug: string }> }>('/courses'),
  });

  const groupsQuery = useQuery({
    queryKey: ['groups'],
    queryFn: () => apiFetch<{ groups: GroupItem[] }>('/groups'),
  });

  const projectsQuery = useQuery({
    queryKey: ['projects'],
    queryFn: () => apiFetch<{ projects: ProjectOption[] }>('/projects'),
  });

  const moveStatus = useMutation({
    mutationFn: ({ id, status }: { id: string; status: TaskStatus }) =>
      apiFetch(`/tasks/${id}`, { method: 'PATCH', json: { status } }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['tasks'] });
    },
    onError: (err: Error) => toast(err.message, 'error'),
  });

  const deleteTask = useMutation({
    mutationFn: (id: string) => apiFetch(`/tasks/${id}`, { method: 'DELETE' }),
    onSuccess: async () => {
      toast('Task deleted.', 'info');
      await queryClient.invalidateQueries({ queryKey: ['tasks'] });
      await queryClient.invalidateQueries({ queryKey: ['projects'] });
      await queryClient.invalidateQueries({ queryKey: ['schedule'] });
    },
    onError: (err: Error) => toast(err.message, 'error'),
  });

  function canDeleteTask(t: TaskItem): boolean {
    if (!user) return false;
    return (
      t.ownerId === user.id ||
      ['ADMIN', 'SUPERVISOR', 'TRACK_LEADER', 'MODERATOR'].includes(user.role)
    );
  }

  const createGroup = useMutation({
    mutationFn: () =>
      apiFetch('/groups', {
        method: 'POST',
        json: { name: newGroupName.trim(), courseName: newGroupCourse.trim() || null },
      }),
    onSuccess: async () => {
      toast('Group created!', 'success');
      setGroupSheetOpen(false);
      setNewGroupName('');
      setNewGroupCourse('');
      await queryClient.invalidateQueries({ queryKey: ['groups'] });
    },
    onError: (err: Error) => toast(err.message, 'error'),
  });

  async function handleCreateTask(e: React.FormEvent) {
    e.preventDefault();
    if (startDate && dueDate && dueDate < startDate) {
      toast('Due date must be on or after the start date.', 'error');
      return;
    }
    setCreating(true);
    try {
      const checklist = checklistRaw
        .split('\n')
        .map((line) => line.trim())
        .filter(Boolean)
        .map((text) => ({ text, done: false }));
      const tags = tagsRaw
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean);

      const res = await apiFetch<{ task: { id: string } }>('/tasks', {
        method: 'POST',
        json: {
          title: title.trim(),
          summary: summary.trim() || null,
          description: description.trim() || null,
          instructions: instructions.trim() || null,
          taskType,
          visibility: projectId ? 'COHORT' : visibility,
          groupId: groupId || null,
          projectId: projectId || null,
          projectTeamId: projectId && projectTeamId ? projectTeamId : null,
          courseName: courseName || null,
          topic: topic.trim() || null,
          priority,
          startDate: startDate || null,
          dueDate: dueDate || null,
          timezone: timezone.trim() || 'Africa/Cairo',
          estimatedMinutes: estimatedMinutes ? Number(estimatedMinutes) : null,
          assignmentMode,
          allowResubmission,
          isDraft,
          isPublicShared: isDraft ? false : isPublicShared,
          requirements: requirements.filter((r) => r.title.trim()),
          deliveryConfig: deliveryConfig.filter((d) => d.label.trim()),
          tags,
          checklist,
          linkedUrl: linkUrl.trim() || null,
        },
      });

      const taskId = res.task.id;

      // Upload attached files directly to Cloudinary via signed direct upload
      for (const file of pendingFiles) {
        await uploadToCloudinary({
          file,
          category: 'TASK_ATTACHMENT',
          targetId: taskId,
          title: file.name,
        });
      }

      // Attach external link if supplied
      if (linkUrl.trim()) {
        await apiFetch(`/tasks/${taskId}/attachments/link`, {
          method: 'POST',
          json: {
            title: linkTitle.trim() || linkUrl.trim(),
            url: linkUrl.trim(),
          },
        });
      }

      toast('Task workspace created with all attachments!', 'success');
      setCreateOpen(false);
      setTitle('');
      setDescription('');
      setTopic('');
      setTagsRaw('');
      setChecklistRaw('');
      setLinkTitle('');
      setLinkUrl('');
      setPendingFiles([]);
      setProjectId('');
      setProjectTeamId('');
      await queryClient.invalidateQueries({ queryKey: ['tasks'] });
      await queryClient.invalidateQueries({ queryKey: ['projects'] });
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Failed to create task.', 'error');
    } finally {
      setCreating(false);
    }
  }

  const allTasks = useMemo(() => tasksQuery.data?.tasks ?? [], [tasksQuery.data]);
  const todayIso = new Date().toISOString().slice(0, 10);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return allTasks.filter((t) => {
      if (scope === 'MINE' && user && t.ownerId !== user.id) return false;
      if (scope === 'COHORT' && t.visibility !== 'COHORT') return false;
      if (courseFilter !== 'ALL' && t.courseName !== courseFilter) return false;
      if (priorityFilter !== 'ALL' && t.priority !== priorityFilter) return false;
      if (q && !`${t.title} ${t.description ?? ''} ${t.courseName ?? ''} ${t.topic ?? ''}`.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [allTasks, scope, courseFilter, priorityFilter, search, user]);

  function renderTaskCard(t: TaskItem) {
    const doneChecks = (t.checklist ?? []).filter((c) => c.done).length;
    const totalChecks = (t.checklist ?? []).length;
    const isOverdue = Boolean(
      t.dueDate && t.status !== 'COMPLETED' && t.status !== 'CANCELLED' && t.dueDate.slice(0, 10) < todayIso,
    );
    const palette = getCourseColor(t.courseName ?? 'Tasks');

    return (
      <div key={t.id} className="comfy-card p-3.5 space-y-2.5 hover:shadow-float transition-shadow">
        <div className="flex items-start justify-between gap-2">
          <div className="flex flex-wrap gap-1">
            <Badge tone={PRIORITY_TONE[t.priority] ?? 'blue'}>{t.priority}</Badge>
            <Badge tone={t.visibility === 'COHORT' ? 'emerald' : 'slate'}>
              {t.visibility === 'COHORT' ? <><Globe className="h-2.5 w-2.5" /> Cohort</> : <><Lock className="h-2.5 w-2.5" /> Private</>}
            </Badge>
            {t.project && (
              <Link
                href={
                  t.projectTeam
                    ? `/projects/${t.project.id}/teams/${t.projectTeam.id}`
                    : `/projects/${t.project.id}`
                }
                className="inline-flex items-center gap-1 rounded-full bg-indigo-500/15 border border-indigo-500/30 px-2 py-0.5 text-[10px] font-semibold text-primary hover:underline"
              >
                <FolderKanban className="h-2.5 w-2.5" />
                {t.projectTeam ? `${t.project.title} · ${t.projectTeam.name}` : t.project.title}
              </Link>
            )}
          </div>
          <div className="flex items-center gap-1">
            {isOverdue && <Badge tone="rose">Overdue</Badge>}
            {canDeleteTask(t) && (
              <button
                type="button"
                aria-label={`Delete ${t.title}`}
                onClick={() => {
                  if (window.confirm(`Delete task "${t.title}"? This cannot be undone.`)) {
                    deleteTask.mutate(t.id);
                  }
                }}
                disabled={deleteTask.isPending}
                className="h-6 w-6 rounded-lg text-muted hover:text-rose-500 hover:bg-rose-500/10 inline-flex items-center justify-center transition-colors"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>

        <Link href={`/tasks/${t.id}`} className="block group">
          <div className="font-display font-bold text-sm group-hover:text-primary transition-colors line-clamp-2">
            {t.title}
          </div>
          {t.courseName && (
            <div className={`text-[11px] font-semibold mt-0.5 ${palette.text}`}>
              {t.courseName}
            </div>
          )}
        </Link>

        <div className="flex flex-wrap items-center gap-3 text-[11px] text-muted pt-1 border-t border-border">
          {t.dueDate && (
            <span className="inline-flex items-center gap-1">
              <CalendarDays className="h-3 w-3" /> {t.dueDate.slice(0, 10)}
            </span>
          )}
          {t.attachments.length > 0 && (
            <span className="inline-flex items-center gap-1">
              <Paperclip className="h-3 w-3" /> {t.attachments.length}
            </span>
          )}
          {totalChecks > 0 && (
            <span className="inline-flex items-center gap-1">
              <CheckSquare className="h-3 w-3" /> {doneChecks}/{totalChecks}
            </span>
          )}
          {t._count.comments > 0 && (
            <span className="inline-flex items-center gap-1">
              <MessageSquare className="h-3 w-3" /> {t._count.comments}
            </span>
          )}
        </div>

        {user && (
          <select
            value={t.status}
            aria-label="Change task status"
            onChange={(e) => moveStatus.mutate({ id: t.id, status: e.target.value as TaskStatus })}
            className="w-full h-8 rounded-lg px-2 text-[11px] font-semibold"
          >
            {KANBAN_COLS.map((c) => (
              <option key={c.status} value={c.status}>
                {c.label}
              </option>
            ))}
          </select>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div className="space-y-1">
          <div className="kicker">Connected Workspace</div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight flex items-center gap-2">
            <ListTodo className="h-6 w-6 text-primary" />
            Tasks & Projects
          </h1>
          <p className="text-sm text-muted">
            Upload PDFs, DOCX, Markdown, code, or link Drive & GitHub repos — synced straight to your calendar.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => (user ? setGroupSheetOpen(true) : openPersonaSheet())}
            className="h-10 px-3.5 rounded-full border border-border bg-surface hover:bg-elevated text-xs font-semibold inline-flex items-center gap-1.5"
          >
            <Users className="h-4 w-4" /> New Group
          </button>
          <button
            type="button"
            onClick={() => (user ? setCreateOpen(true) : openPersonaSheet())}
            className="h-10 px-4 rounded-full bg-primary hover:bg-primary-hover text-white text-xs font-semibold inline-flex items-center gap-1.5 shadow-sm"
          >
            <Plus className="h-4 w-4" /> Create Task
          </button>
        </div>
      </header>

      {/* View Switcher + Filters */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex rounded-full bg-surface border border-border p-1 gap-1">
          <button
            type="button"
            onClick={() => setView('kanban')}
            className={`h-8 px-3.5 rounded-full text-xs font-semibold inline-flex items-center gap-1.5 ${
              view === 'kanban' ? 'bg-primary text-white' : 'text-muted hover:text-foreground'
            }`}
          >
            <Columns3 className="h-3.5 w-3.5" /> Board
          </button>
          <button
            type="button"
            onClick={() => setView('list')}
            className={`h-8 px-3.5 rounded-full text-xs font-semibold inline-flex items-center gap-1.5 ${
              view === 'list' ? 'bg-primary text-white' : 'text-muted hover:text-foreground'
            }`}
          >
            <List className="h-3.5 w-3.5" /> List
          </button>
          <button
            type="button"
            onClick={() => setView('groups')}
            className={`h-8 px-3.5 rounded-full text-xs font-semibold inline-flex items-center gap-1.5 ${
              view === 'groups' ? 'bg-primary text-white' : 'text-muted hover:text-foreground'
            }`}
          >
            <Users className="h-3.5 w-3.5" /> Groups ({groupsQuery.data?.groups.length ?? 0})
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="h-3.5 w-3.5 text-muted absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search tasks..."
              className="h-9 rounded-full pl-8 pr-3 text-xs w-44"
            />
          </div>
          <select value={scope} onChange={(e) => setScope(e.target.value as typeof scope)} className="h-9 rounded-full px-3 text-xs">
            <option value="ALL">All Tasks</option>
            <option value="MINE">My Tasks</option>
            <option value="COHORT">Cohort Shared</option>
          </select>
          <select value={courseFilter} onChange={(e) => setCourseFilter(e.target.value)} className="h-9 rounded-full px-3 text-xs">
            <option value="ALL">All Courses</option>
            {(coursesQuery.data?.courses ?? []).map((c) => (
              <option key={c.slug} value={c.name}>{c.name}</option>
            ))}
          </select>
          <select value={priorityFilter} onChange={(e) => setPriorityFilter(e.target.value)} className="h-9 rounded-full px-3 text-xs">
            <option value="ALL">All Priorities</option>
            <option value="URGENT">Urgent</option>
            <option value="HIGH">High</option>
            <option value="MEDIUM">Medium</option>
            <option value="LOW">Low</option>
          </select>
        </div>
      </div>

      {tasksQuery.isLoading ? (
        <Skeleton className="h-72 w-full rounded-3xl" />
      ) : view === 'kanban' ? (
        <div className="flex gap-3 overflow-x-auto pb-3 snap-x">
          {KANBAN_COLS.map((col) => {
            const colTasks = filtered.filter((t) => t.status === col.status);
            return (
              <section
                key={col.status}
                className={`min-w-[270px] max-w-[290px] flex-1 snap-start rounded-2xl bg-elevated/60 border border-border border-t-4 ${col.color} p-3 flex flex-col gap-2.5`}
              >
                <div className="flex items-center justify-between px-1">
                  <h2 className="text-xs font-bold uppercase tracking-wider text-foreground">
                    {col.label}
                  </h2>
                  <span className="text-[11px] font-mono font-bold text-muted">{colTasks.length}</span>
                </div>
                <div className="space-y-2.5 min-h-[120px]">
                  {colTasks.length === 0 ? (
                    <div className="rounded-xl border border-dashed border-border p-4 text-center text-[11px] text-muted">
                      Empty
                    </div>
                  ) : (
                    colTasks.map(renderTaskCard)
                  )}
                </div>
              </section>
            );
          })}
        </div>
      ) : view === 'list' ? (
        <div className="comfy-card divide-y divide-border overflow-hidden">
          {filtered.length === 0 ? (
            <div className="p-8 text-center text-sm text-muted">No tasks match your filters.</div>
          ) : (
            filtered.map((t) => (
              <div
                key={t.id}
                className="p-4 flex flex-wrap items-center justify-between gap-3 hover:bg-elevated/50 transition-colors"
              >
                <Link href={`/tasks/${t.id}`} className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold text-sm hover:text-primary transition-colors">{t.title}</span>
                    <Badge tone={PRIORITY_TONE[t.priority] ?? 'blue'}>{t.priority}</Badge>
                    <Badge tone="cyan">{t.status.replace(/_/g, ' ')}</Badge>
                  </div>
                  <div className="text-xs text-muted flex flex-wrap gap-3">
                    {t.courseName && <span>{t.courseName}</span>}
                    <span>{t.taskType}</span>
                    {t.attachments.length > 0 && <span>{t.attachments.length} attachment(s)</span>}
                  </div>
                </Link>
                <div className="flex items-center gap-3">
                  <div className="text-xs font-mono text-muted">
                    {t.dueDate ? t.dueDate.slice(0, 10) : 'No due date'}
                  </div>
                  {canDeleteTask(t) && (
                    <button
                      type="button"
                      aria-label={`Delete ${t.title}`}
                      onClick={() => {
                        if (window.confirm(`Delete task "${t.title}"? This cannot be undone.`)) {
                          deleteTask.mutate(t.id);
                        }
                      }}
                      disabled={deleteTask.isPending}
                      className="h-8 w-8 rounded-lg border border-border text-muted hover:text-rose-500 hover:border-rose-500/40 inline-flex items-center justify-center transition-colors"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </div>
            ))
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {(groupsQuery.data?.groups ?? []).map((g) => (
            <div key={g.id} className="comfy-card p-5 space-y-2">
              <div className="flex items-center justify-between">
                <Users className="h-5 w-5 text-primary" />
                <Badge tone="blue">{g._count.tasks} tasks</Badge>
              </div>
              <div className="font-display font-bold text-base">{g.name}</div>
              {g.courseName && <div className="text-xs text-muted">{g.courseName}</div>}
            </div>
          ))}
          {(groupsQuery.data?.groups.length ?? 0) === 0 && (
            <div className="comfy-card p-8 text-center text-sm text-muted col-span-full">
              No study or project groups yet. Create one to organize group deliverables!
            </div>
          )}
        </div>
      )}

      {/* Wide Two-Column Desktop Create Task Modal (ZERO fields removed, sticky Save/Cancel footer!) */}
      <BottomSheet
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        size="xl"
        title="Create Task Workspace"
        subtitle="Attach PDFs, docs, code, or external links — automatically synced to your calendar."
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
              form="create-task-form"
              disabled={creating}
              className="h-10 px-5 rounded-full bg-primary hover:bg-primary-hover text-white text-xs font-semibold shadow-sm disabled:opacity-60"
            >
              {creating ? 'Creating & uploading...' : 'Create Task Workspace'}
            </button>
          </div>
        }
      >
        <form id="create-task-form" onSubmit={handleCreateTask} className="space-y-5">
          {/* Section 1: Identity, Visibility & Classification */}
          <div className="grid grid-cols-1 md:grid-cols-12 gap-4">
            <div className="md:col-span-7 space-y-3.5">
              <FormField label="Task Title" required>
                <input
                  required
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="e.g. Docker Compose Lab Assignment"
                  className="w-full h-11 rounded-xl px-3.5 text-sm"
                />
              </FormField>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <FormField label="Course (from schedule)">
                  <select
                    value={courseName}
                    onChange={(e) => setCourseName(e.target.value)}
                    className="w-full h-10 rounded-xl px-3 text-xs"
                  >
                    <option value="">General / None</option>
                    {(coursesQuery.data?.courses ?? []).map((c) => (
                      <option key={c.slug} value={c.name}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </FormField>
                <FormField label="Topic / Module">
                  <input
                    value={topic}
                    onChange={(e) => setTopic(e.target.value)}
                    placeholder="e.g. Bash Scripting, VPC"
                    className="w-full h-10 rounded-xl px-3 text-xs"
                  />
                </FormField>
              </div>
            </div>

            <div className="md:col-span-5 space-y-3.5">
              <div className="space-y-1.5">
                <span className="block text-xs font-semibold text-foreground">Visibility</span>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    disabled={Boolean(projectId)}
                    onClick={() => setVisibility('PERSONAL')}
                    className={`h-11 rounded-xl border text-xs font-semibold inline-flex items-center justify-center gap-1.5 disabled:opacity-50 ${
                      !projectId && visibility === 'PERSONAL'
                        ? 'border-primary bg-primary-soft text-primary'
                        : 'border-border bg-elevated text-muted'
                    }`}
                  >
                    <Lock className="h-3.5 w-3.5" /> Private
                  </button>
                  <button
                    type="button"
                    onClick={() => setVisibility('COHORT')}
                    className={`h-11 rounded-xl border text-xs font-semibold inline-flex items-center justify-center gap-1.5 ${
                      projectId || visibility === 'COHORT'
                        ? 'border-emerald-500 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                        : 'border-border bg-elevated text-muted'
                    }`}
                  >
                    <Globe className="h-3.5 w-3.5" /> Cohort
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <FormField label="Type">
                  <select
                    value={taskType}
                    onChange={(e) => setTaskType(e.target.value)}
                    className="w-full h-10 rounded-xl px-3 text-xs"
                  >
                    <option value="ASSIGNMENT">Assignment</option>
                    <option value="LAB">Lab</option>
                    <option value="PRACTICAL">Practical Exercise</option>
                    <option value="PROJECT">Project</option>
                    <option value="RESEARCH">Research</option>
                    <option value="EXAM_PREP">Exam Preparation</option>
                    <option value="READING">Reading</option>
                    <option value="PRESENTATION">Presentation</option>
                    <option value="PERSONAL">Personal Task</option>
                    <option value="OTHER">Other</option>
                  </select>
                </FormField>
                <FormField label="Priority">
                  <select
                    value={priority}
                    onChange={(e) => setPriority(e.target.value as typeof priority)}
                    className="w-full h-10 rounded-xl px-3 text-xs"
                  >
                    <option value="LOW">Low</option>
                    <option value="MEDIUM">Medium</option>
                    <option value="HIGH">High</option>
                    <option value="URGENT">Urgent</option>
                  </select>
                </FormField>
              </div>
            </div>
          </div>

          {/* Section 2: Schedule, Group & Project Team Linkage */}
          <div className="rounded-2xl bg-elevated/60 border border-border p-4 grid grid-cols-1 sm:grid-cols-2 md:grid-cols-6 gap-3">
            <div className="md:col-span-2">
              <FormField label="Start Date">
                <input
                  type="date"
                  value={startDate}
                  onChange={(e) => setStartDate(e.target.value)}
                  className="w-full h-10 rounded-xl px-2.5 text-xs"
                />
              </FormField>
            </div>
            <div className="md:col-span-2">
              <FormField label="Due Date">
                <input
                  type="date"
                  value={dueDate}
                  onChange={(e) => setDueDate(e.target.value)}
                  className="w-full h-10 rounded-xl px-2.5 text-xs"
                />
              </FormField>
            </div>
            <div className="md:col-span-2">
              <FormField label="Est. mins">
                <input
                  type="number"
                  min={1}
                  value={estimatedMinutes}
                  onChange={(e) => setEstimatedMinutes(e.target.value)}
                  placeholder="60"
                  className="w-full h-10 rounded-xl px-2.5 text-xs"
                />
              </FormField>
            </div>

            <div className="md:col-span-2">
              <FormField label="Group (optional)">
                <select
                  value={groupId}
                  onChange={(e) => setGroupId(e.target.value)}
                  className="w-full h-10 rounded-xl px-3 text-xs"
                >
                  <option value="">Individual</option>
                  {(groupsQuery.data?.groups ?? []).map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.name}
                    </option>
                  ))}
                </select>
              </FormField>
            </div>
            <div className="md:col-span-2">
              <FormField label="Project (optional)">
                <select
                  value={projectId}
                  onChange={(e) => {
                    setProjectId(e.target.value);
                    setProjectTeamId('');
                  }}
                  className="w-full h-10 rounded-xl px-3 text-xs"
                >
                  <option value="">None</option>
                  {(projectsQuery.data?.projects ?? []).map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.title}
                    </option>
                  ))}
                </select>
              </FormField>
            </div>
            <div className="md:col-span-2">
              <FormField label="Assigned Team">
                <select
                  value={projectTeamId}
                  disabled={!projectId}
                  onChange={(e) => setProjectTeamId(e.target.value)}
                  className="w-full h-10 rounded-xl px-3 text-xs disabled:opacity-50"
                >
                  <option value="">All / Project-wide</option>
                  {(
                    projectsQuery.data?.projects.find((p) => p.id === projectId)?.teams ?? []
                  ).map((tm) => (
                    <option key={tm.id} value={tm.id}>
                      {tm.name}
                    </option>
                  ))}
                </select>
              </FormField>
            </div>
          </div>

          {/* Section 3: Two-Column Brief, Checklist & Tags */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <FormField label="Instructions / Description">
              <textarea
                rows={4}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Assignment brief, notes, Markdown supported..."
                className="w-full rounded-xl p-3 text-xs"
              />
            </FormField>

            <div className="space-y-3">
              <FormField label="Checklist (one item per line)">
                <textarea
                  rows={2}
                  value={checklistRaw}
                  onChange={(e) => setChecklistRaw(e.target.value)}
                  placeholder={'Read lab brief\nBuild container\nPush to GitHub'}
                  className="w-full rounded-xl p-2.5 text-xs"
                />
              </FormField>
              <FormField label="Tags (comma-separated)">
                <input
                  value={tagsRaw}
                  onChange={(e) => setTagsRaw(e.target.value)}
                  placeholder="docker, lab3, linux"
                  className="w-full h-9 rounded-xl px-3 text-xs"
                />
              </FormField>
            </div>
          </div>

          {/* Section 5: Progressive Disclosure — Delivery Methods, Requirements & Sharing */}
          <div className="rounded-2xl border border-border bg-elevated/40 p-3.5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div>
                <div className="text-xs font-semibold">
                  Flexible Deliverables, Requirements &amp; Sharing
                </div>
                <div className="text-[11px] text-muted">
                  Configure GitHub/Drive/Upload/In-person delivery methods, team mode, or public brief sharing.
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowAdvancedBrief((v) => !v)}
                className="h-8 px-3 rounded-xl border border-border bg-surface text-xs font-semibold shrink-0"
              >
                {showAdvancedBrief ? 'Hide Options' : 'Configure Brief'}
              </button>
            </div>

            {showAdvancedBrief && (
              <div className="space-y-4 pt-2 border-t border-border/60">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <FormField label="Short Summary">
                    <input
                      value={summary}
                      onChange={(e) => setSummary(e.target.value)}
                      placeholder="1-line overview for cards & social previews"
                      className="w-full h-9 rounded-xl px-3 text-xs"
                    />
                  </FormField>
                  <FormField label="Assignment Mode">
                    <select
                      value={assignmentMode}
                      onChange={(e) => setAssignmentMode(e.target.value as 'INDIVIDUAL' | 'TEAM')}
                      className="w-full h-9 rounded-xl px-3 text-xs"
                    >
                      <option value="INDIVIDUAL">Individual</option>
                      <option value="TEAM">Team Submission</option>
                    </select>
                  </FormField>
                  <FormField label="Timezone">
                    <input
                      value={timezone}
                      onChange={(e) => setTimezone(e.target.value)}
                      placeholder="Africa/Cairo"
                      className="w-full h-9 rounded-xl px-3 text-xs"
                    />
                  </FormField>
                </div>

                <FormField label="Step-by-Step Instructions & Code Snippets">
                  <textarea
                    rows={3}
                    value={instructions}
                    onChange={(e) => setInstructions(e.target.value)}
                    placeholder="1. Clone repo&#10;2. Run docker compose up&#10;3. Push your solution"
                    className="w-full rounded-xl p-2.5 text-xs font-mono"
                  />
                </FormField>

                <RequirementsEditor items={requirements} onChange={setRequirements} />
                <DeliveryConfigEditor items={deliveryConfig} onChange={setDeliveryConfig} />

                <div className="flex flex-wrap gap-4 text-xs pt-1">
                  <label className="inline-flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={allowResubmission}
                      onChange={(e) => setAllowResubmission(e.target.checked)}
                    />
                    Allow resubmission
                  </label>
                  <label className="inline-flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={isDraft}
                      onChange={(e) => setIsDraft(e.target.checked)}
                    />
                    Save as draft
                  </label>
                  <label className="inline-flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={isPublicShared}
                      onChange={(e) => setIsPublicShared(e.target.checked)}
                    />
                    Enable public shareable link
                  </label>
                </div>
              </div>
            )}
          </div>

          {/* Section 4: Two-Column Direct File Upload + External Link */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-start">
            <div className="space-y-2">
              <label className="block text-xs font-semibold text-foreground">
                Upload Assignment Files (up to 15 MB each)
              </label>
              <input
                ref={fileInputRef}
                type="file"
                multiple
                className="hidden"
                onChange={(e) => {
                  if (e.target.files) {
                    setPendingFiles((prev) => [...prev, ...Array.from(e.target.files!)]);
                  }
                }}
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="w-full rounded-2xl border-2 border-dashed border-border hover:border-primary/50 p-3.5 text-center text-xs text-muted flex flex-col items-center gap-1 transition-colors"
              >
                <Upload className="h-4 w-4 text-primary" />
                <span className="font-semibold text-foreground">
                  Click to attach PDF, DOCX, MD, XLSX, ZIP, images, code
                </span>
              </button>
              {pendingFiles.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {pendingFiles.map((f, i) => (
                    <span
                      key={`${f.name}-${i}`}
                      className="inline-flex items-center gap-1.5 rounded-full bg-elevated border border-border px-2.5 py-1 text-[11px]"
                    >
                      <Paperclip className="h-3 w-3 text-primary" />
                      <span className="max-w-[140px] truncate">{f.name}</span>
                      <button
                        type="button"
                        aria-label={`Remove ${f.name}`}
                        onClick={() =>
                          setPendingFiles((prev) => prev.filter((_, idx) => idx !== i))
                        }
                        className="text-muted hover:text-rose-500"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </span>
                  ))}
                </div>
              )}
            </div>

            <div className="space-y-2.5">
              <FormField label="External Link Title (Drive/GitHub/YT)">
                <input
                  value={linkTitle}
                  onChange={(e) => setLinkTitle(e.target.value)}
                  placeholder="e.g. Lab Repo on GitHub"
                  className="w-full h-10 rounded-xl px-3 text-xs"
                />
              </FormField>
              <FormField label="URL">
                <div className="relative">
                  <Link2 className="h-3.5 w-3.5 text-muted absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="url"
                    value={linkUrl}
                    onChange={(e) => setLinkUrl(e.target.value)}
                    placeholder="https://..."
                    className="w-full h-10 rounded-xl pl-8 pr-3 text-xs"
                  />
                </div>
              </FormField>
            </div>
          </div>
        </form>
      </BottomSheet>

      {/* Create Group Sheet */}
      <BottomSheet open={groupSheetOpen} onClose={() => setGroupSheetOpen(false)} title="Create Study / Project Group">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            createGroup.mutate();
          }}
          className="space-y-3.5"
        >
          <FormField label="Group Name" required>
            <input required value={newGroupName} onChange={(e) => setNewGroupName(e.target.value)} placeholder="e.g. Docker Team A" className="w-full h-11 rounded-xl px-3.5 text-sm" />
          </FormField>
          <FormField label="Course (optional)">
            <select value={newGroupCourse} onChange={(e) => setNewGroupCourse(e.target.value)} className="w-full h-10 rounded-xl px-3 text-xs">
              <option value="">Any course</option>
              {(coursesQuery.data?.courses ?? []).map((c) => (
                <option key={c.slug} value={c.name}>{c.name}</option>
              ))}
            </select>
          </FormField>
          <button type="submit" disabled={createGroup.isPending} className="w-full h-11 rounded-full bg-primary text-white text-sm font-semibold">
            {createGroup.isPending ? 'Creating...' : 'Create Group'}
          </button>
        </form>
      </BottomSheet>
    </div>
  );
}
