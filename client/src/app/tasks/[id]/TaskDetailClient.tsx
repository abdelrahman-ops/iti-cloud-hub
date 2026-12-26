'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Activity,
  ArrowLeft,
  CalendarDays,
  CheckCircle2,
  Circle,
  Clock,
  Download,
  ExternalLink,
  FileText,
  FolderKanban,
  Globe,
  Link2,
  ListChecks,
  Lock,
  MessageSquare,
  Paperclip,
  Pencil,
  Send,
  Share2,
  ShieldCheck,
  Trash2,
  Users,
} from 'lucide-react';
import {
  buildTaskShareMessage,
  formatDeliveryMethodLabel,
  getCourseColor,
  type DeliveryConfigItem,
  type SubmissionEntryItem,
  type SubmissionReviewStatus,
  type TaskRequirementItem,
} from '@cloudhub/shared';
import { apiFetch } from '@/lib/api';
import { useApp } from '@/components/Providers';
import { Badge, Skeleton } from '@/components/ui/Badge';
import { BottomSheet } from '@/components/ui/BottomSheet';
import { CloudinaryUploadZone } from '@/components/ui/CloudinaryUploadZone';
import { ShareModal } from '@/components/ui/ShareModal';
import {
  DeliveryConfigEditor,
  RequirementsEditor,
} from '@/components/tasks/DeliveryConfigEditor';

interface TaskAttachment {
  id: string;
  kind: string;
  title: string;
  filename: string | null;
  mimeType: string | null;
  sizeBytes: number | null;
  externalUrl: string | null;
  uploaderId?: string;
  uploaderName?: string;
}

interface TaskActivityItem {
  id: string;
  actorName: string;
  eventType: string;
  summary: string;
  createdAt: string;
}

interface TaskSubmissionItem {
  id: string;
  submitterId: string;
  submitterName: string;
  projectTeamId: string | null;
  projectTeam?: { id: string; name: string; code: string | null } | null;
  version: number;
  status: SubmissionReviewStatus;
  isLate: boolean;
  entries: SubmissionEntryItem[];
  notes: string | null;
  feedback: string | null;
  reviewerName: string | null;
  reviewedAt: string | null;
  submittedAt: string | null;
  createdAt: string;
}

interface TaskDetail {
  id: string;
  slug?: string | null;
  ownerId: string;
  ownerName: string;
  visibility: 'COHORT' | 'PERSONAL';
  title: string;
  summary?: string | null;
  description: string | null;
  instructions?: string | null;
  completionCriteria: string | null;
  taskType: string;
  courseName: string | null;
  topic: string | null;
  startDate: string | null;
  dueDate: string | null;
  timezone?: string;
  estimatedMinutes: number | null;
  priority: string;
  status: string;
  assignmentMode?: 'INDIVIDUAL' | 'TEAM';
  allowResubmission?: boolean;
  isDraft?: boolean;
  isPublicShared?: boolean;
  shareToken?: string | null;
  linkedUrl: string | null;
  tags: string[];
  checklist: Array<{ text: string; done: boolean }>;
  requirements?: TaskRequirementItem[];
  deliveryConfig?: DeliveryConfigItem[];
  project: {
    id: string;
    slug?: string | null;
    title: string;
    courseName: string | null;
    instructions?: string | null;
    timezone?: string;
  } | null;
  projectTeam: {
    id: string;
    name: string;
    members: Array<{ member: { id: string; displayName: string } }>;
  } | null;
  attachments?: TaskAttachment[];
  publicResources?: TaskAttachment[];
  comments?: Array<{ id: string; authorName: string; body: string; createdAt: string }>;
  activities?: TaskActivityItem[];
  createdAt: string;
  updatedAt: string;
}

function formatBytes(bytes: number | null): string {
  if (!bytes) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatDateInTz(iso: string | null, tz = 'Africa/Cairo'): string {
  if (!iso) return 'No deadline';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return `${d.toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: tz,
  })} (${tz})`;
}

const REVIEW_BADGE_TONE: Record<SubmissionReviewStatus, 'slate' | 'blue' | 'amber' | 'rose' | 'emerald'> = {
  DRAFT: 'slate',
  SUBMITTED: 'blue',
  UNDER_REVIEW: 'amber',
  NEEDS_REVISION: 'rose',
  APPROVED: 'emerald',
};

export default function TaskDetailClient({ idOrSlug }: { idOrSlug: string }) {
  const router = useRouter();
  const { user, openPersonaSheet, toast } = useApp();
  const queryClient = useQueryClient();

  const [comment, setComment] = useState('');
  const [linkTitle, setLinkTitle] = useState('');
  const [linkUrl, setLinkUrl] = useState('');
  const [shareOpen, setShareOpen] = useState(false);

  // Submission state
  const [entriesMap, setEntriesMap] = useState<Record<string, SubmissionEntryItem>>({});
  const [submissionNotes, setSubmissionNotes] = useState('');
  const [reviewingId, setReviewingId] = useState<string | null>(null);
  const [reviewStatus, setReviewStatus] = useState<'UNDER_REVIEW' | 'NEEDS_REVISION' | 'APPROVED'>('APPROVED');
  const [reviewFeedback, setReviewFeedback] = useState('');

  // Edit Task modal state
  const [editOpen, setEditOpen] = useState(false);
  const [eTitle, setETitle] = useState('');
  const [eSummary, setESummary] = useState('');
  const [eDesc, setEDesc] = useState('');
  const [eInstructions, setEInstructions] = useState('');
  const [eCriteria, setECriteria] = useState('');
  const [eType, setEType] = useState('ASSIGNMENT');
  const [ePriority, setEPriority] = useState('MEDIUM');
  const [eCourse, setECourse] = useState('');
  const [eTopic, setETopic] = useState('');
  const [eStart, setEStart] = useState('');
  const [eDue, setEDue] = useState('');
  const [eTimezone, setETimezone] = useState('Africa/Cairo');
  const [eEst, setEEst] = useState('');
  const [eTags, setETags] = useState('');
  const [eAssignMode, setEAssignMode] = useState<'INDIVIDUAL' | 'TEAM'>('INDIVIDUAL');
  const [eAllowResubmit, setEAllowResubmit] = useState(true);
  const [eIsDraft, setEIsDraft] = useState(false);
  const [eRequirements, setERequirements] = useState<TaskRequirementItem[]>([]);
  const [eDeliveryConfig, setEDeliveryConfig] = useState<DeliveryConfigItem[]>([]);

  // Try authenticated/cohort endpoint first; fall back cleanly to public shared brief
  const query = useQuery({
    queryKey: ['task', idOrSlug, user?.id ?? 'anon'],
    queryFn: async () => {
      try {
        const res = await apiFetch<{ task: TaskDetail; canManage?: boolean }>(`/tasks/${idOrSlug}`);
        return { task: res.task, canManage: Boolean(res.canManage), isPublicView: false };
      } catch {
        const pub = await apiFetch<{ task: TaskDetail }>(`/public/tasks/${idOrSlug}`);
        return { task: pub.task, canManage: false, isPublicView: true };
      }
    },
    retry: false,
  });

  const task = query.data?.task;
  const isPublicView = query.data?.isPublicView ?? false;
  const canManage = query.data?.canManage ?? false;

  const submissionsQuery = useQuery({
    queryKey: ['task-submissions', task?.id, user?.id],
    queryFn: () =>
      apiFetch<{ submissions: TaskSubmissionItem[]; canReview: boolean }>(
        `/tasks/${task!.id}/submissions`,
      ),
    enabled: Boolean(user && task && !isPublicView),
  });

  // Pre-fill submission form from latest draft/submission when loaded
  useEffect(() => {
    const subs = submissionsQuery.data?.submissions;
    if (!subs || subs.length === 0 || !user) return;
    const mine = subs.find((s) => s.submitterId === user.id || s.projectTeamId === task?.projectTeam?.id);
    if (!mine) return;
    const nextMap: Record<string, SubmissionEntryItem> = {};
    for (const e of mine.entries ?? []) {
      nextMap[e.requirementId] = e;
    }
    setEntriesMap(nextMap);
    if (mine.notes) setSubmissionNotes(mine.notes);
  }, [submissionsQuery.data?.submissions, user, task?.projectTeam?.id]);

  const updateTask = useMutation({
    mutationFn: (payload: Record<string, unknown>) =>
      apiFetch(`/tasks/${task!.id}`, { method: 'PATCH', json: payload }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['task', idOrSlug] });
      await queryClient.invalidateQueries({ queryKey: ['tasks'] });
    },
    onError: (err: Error) => toast(err.message, 'error'),
  });

  const deleteTask = useMutation({
    mutationFn: () => apiFetch(`/tasks/${task!.id}`, { method: 'DELETE' }),
    onSuccess: () => {
      toast('Task deleted', 'info');
      router.push('/tasks');
    },
  });

  const addComment = useMutation({
    mutationFn: () =>
      apiFetch(`/tasks/${task!.id}/comments`, { method: 'POST', json: { body: comment.trim() } }),
    onSuccess: async () => {
      setComment('');
      await queryClient.invalidateQueries({ queryKey: ['task', idOrSlug] });
    },
  });

  const addLink = useMutation({
    mutationFn: () =>
      apiFetch(`/tasks/${task!.id}/attachments/link`, {
        method: 'POST',
        json: { title: linkTitle.trim() || linkUrl.trim(), url: linkUrl.trim() },
      }),
    onSuccess: async () => {
      setLinkTitle('');
      setLinkUrl('');
      toast('Resource link attached!', 'success');
      await queryClient.invalidateQueries({ queryKey: ['task', idOrSlug] });
    },
    onError: (err: Error) => toast(err.message, 'error'),
  });

  const removeAttachment = useMutation({
    mutationFn: (attId: string) =>
      apiFetch(`/tasks/attachments/${attId}`, { method: 'DELETE' }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['task', idOrSlug] });
    },
  });

  const submitWork = useMutation({
    mutationFn: (mode: 'DRAFT' | 'SUBMIT') => {
      const config = task?.deliveryConfig ?? [];
      const entries: SubmissionEntryItem[] = config.map((cfg) => {
        const current = entriesMap[cfg.id];
        return (
          current ?? {
            requirementId: cfg.id,
            method: cfg.method,
            label: cfg.label,
            url: null,
            textValue: null,
            assetIds: [],
            confirmedInPerson: false,
          }
        );
      });
      return apiFetch(`/tasks/${task!.id}/submissions`, {
        method: 'POST',
        json: {
          mode,
          projectTeamId: task?.projectTeam?.id ?? null,
          notes: submissionNotes.trim() || null,
          entries,
        },
      });
    },
    onSuccess: async (_res, mode) => {
      toast(
        mode === 'DRAFT' ? 'Draft saved!' : 'Submission received!',
        'success',
      );
      await queryClient.invalidateQueries({ queryKey: ['task-submissions', task?.id] });
      await queryClient.invalidateQueries({ queryKey: ['task', idOrSlug] });
    },
    onError: (err: Error) => toast(err.message, 'error'),
  });

  const reviewSubmission = useMutation({
    mutationFn: (subId: string) =>
      apiFetch(`/tasks/${task!.id}/submissions/${subId}/review`, {
        method: 'PATCH',
        json: { status: reviewStatus, feedback: reviewFeedback.trim() || null },
      }),
    onSuccess: async () => {
      toast('Review & feedback saved!', 'success');
      setReviewingId(null);
      setReviewFeedback('');
      await queryClient.invalidateQueries({ queryKey: ['task-submissions', task?.id] });
      await queryClient.invalidateQueries({ queryKey: ['task', idOrSlug] });
    },
    onError: (err: Error) => toast(err.message, 'error'),
  });

  if (query.isLoading) return <Skeleton className="h-72 w-full rounded-3xl" />;
  if (!task) {
    return (
      <div className="comfy-card p-8 text-center space-y-3">
        <Lock className="h-8 w-8 text-muted mx-auto" />
        <h1 className="font-display text-lg font-bold">Task Unavailable</h1>
        <p className="text-xs text-muted max-w-md mx-auto">
          This task is private or public sharing has been disabled. Sign in with your CloudHub account if you belong to this cohort.
        </p>
        {!user && (
          <button
            type="button"
            onClick={openPersonaSheet}
            className="h-10 px-4 rounded-xl bg-primary text-white text-xs font-semibold"
          >
            Sign In / Create Persona
          </button>
        )}
      </div>
    );
  }

  const courseStyle = getCourseColor(task.courseName || 'Other');
  const tz = task.timezone || 'Africa/Cairo';
  const attachments = isPublicView ? task.publicResources ?? [] : task.attachments ?? [];
  const requirements = task.requirements ?? [];
  const deliveryConfig = task.deliveryConfig ?? [];
  const sharePath = `/tasks/${task.slug || task.id}`;
  const shareUrl =
    typeof window !== 'undefined' ? `${window.location.origin}${sharePath}` : sharePath;

  const shareMessage = buildTaskShareMessage({
    title: task.title,
    courseName: task.courseName,
    dueDate: task.dueDate,
    timezone: tz,
    assignmentMode: task.assignmentMode,
    deliveryConfig,
    requirements,
    url: shareUrl,
  });

  function openEditModal() {
    if (!task) return;
    setETitle(task.title);
    setESummary(task.summary ?? '');
    setEDesc(task.description ?? '');
    setEInstructions(task.instructions ?? '');
    setECriteria(task.completionCriteria ?? '');
    setEType(task.taskType);
    setEPriority(task.priority);
    setECourse(task.courseName ?? '');
    setETopic(task.topic ?? '');
    setEStart(task.startDate ? task.startDate.slice(0, 10) : '');
    setEDue(task.dueDate ? task.dueDate.slice(0, 10) : '');
    setETimezone(task.timezone || 'Africa/Cairo');
    setEEst(task.estimatedMinutes ? String(task.estimatedMinutes) : '');
    setETags((task.tags ?? []).join(', '));
    setEAssignMode(task.assignmentMode ?? 'INDIVIDUAL');
    setEAllowResubmit(task.allowResubmission ?? true);
    setEIsDraft(task.isDraft ?? false);
    setERequirements(task.requirements ?? []);
    setEDeliveryConfig(task.deliveryConfig ?? []);
    setEditOpen(true);
  }

  function updateEntry(req: DeliveryConfigItem, patch: Partial<SubmissionEntryItem>) {
    setEntriesMap((prev) => {
      const existing = prev[req.id] ?? {
        requirementId: req.id,
        method: req.method,
        label: req.label,
        url: '',
        textValue: '',
        assetIds: [],
        confirmedInPerson: false,
      };
      return { ...prev, [req.id]: { ...existing, ...patch } };
    });
  }

  return (
    <div className="space-y-6 max-w-5xl mx-auto">
      <div className="flex items-center justify-between gap-2">
        <Link
          href="/tasks"
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-muted hover:text-foreground"
        >
          <ArrowLeft className="h-4 w-4" /> Back to Tasks
        </Link>
        {isPublicView && (
          <Badge tone="emerald">
            <Globe className="h-3 w-3" /> Public Task Brief
          </Badge>
        )}
      </div>

      {/* Header Brief Card */}
      <header className="comfy-card p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-2 min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-1.5">
              {task.courseName && (
                <span className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold border ${courseStyle.bg} ${courseStyle.text} ${courseStyle.border}`}>
                  {task.courseName}
                </span>
              )}
              <Badge tone="slate">{task.taskType.replace(/_/g, ' ')}</Badge>
              <Badge tone={task.assignmentMode === 'TEAM' ? 'cyan' : 'blue'}>
                <Users className="h-3 w-3" /> {task.assignmentMode === 'TEAM' ? 'Team Task' : 'Individual'}
              </Badge>
              {task.isDraft && <Badge tone="amber">Draft</Badge>}
              {task.isPublicShared && (
                <Badge tone="emerald">
                  <Globe className="h-3 w-3" /> Shared Publicly
                </Badge>
              )}
              {task.project && (
                <Link
                  href={`/projects/${task.project.slug || task.project.id}`}
                  className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-primary/10 text-primary border border-primary/25 inline-flex items-center gap-1"
                >
                  <FolderKanban className="h-3 w-3" /> {task.project.title}
                </Link>
              )}
            </div>

            <h1 className="font-display text-2xl sm:text-3xl font-bold">{task.title}</h1>
            {task.summary && <p className="text-sm text-foreground/85">{task.summary}</p>}
            <p className="text-xs text-muted">
              Created by <span className="font-semibold text-foreground">{task.ownerName}</span> · Updated{' '}
              {new Date(task.updatedAt).toLocaleDateString()}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setShareOpen(true)}
              className="h-9 px-3.5 rounded-xl border border-border bg-surface hover:bg-elevated text-xs font-semibold inline-flex items-center gap-1.5"
            >
              <Share2 className="h-3.5 w-3.5 text-primary" /> Share
            </button>

            {!isPublicView && user && (
              <select
                value={task.status}
                onChange={(e) => updateTask.mutate({ status: e.target.value })}
                className="h-9 rounded-xl px-3 text-xs font-semibold border border-border bg-surface"
              >
                <option value="BACKLOG">Backlog</option>
                <option value="TODO">To Do</option>
                <option value="IN_PROGRESS">In Progress</option>
                <option value="BLOCKED">Blocked</option>
                <option value="IN_REVIEW">In Review</option>
                <option value="COMPLETED">Completed</option>
                <option value="CANCELLED">Cancelled</option>
              </select>
            )}

            {canManage && !isPublicView && (
              <>
                <button
                  type="button"
                  onClick={openEditModal}
                  className="h-9 px-3 rounded-xl border border-border bg-surface hover:bg-elevated text-xs font-semibold inline-flex items-center gap-1.5"
                >
                  <Pencil className="h-3.5 w-3.5" /> Edit
                </button>
                <button
                  type="button"
                  onClick={() => deleteTask.mutate()}
                  className="h-9 w-9 rounded-xl border border-border hover:bg-rose-500/10 text-muted hover:text-rose-500 inline-flex items-center justify-center"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </>
            )}
          </div>
        </div>

        {/* Key Metadata Strip */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-2 border-t border-border/60 text-xs">
          <div className="rounded-xl bg-elevated/70 p-3 flex items-center gap-2.5">
            <CalendarDays className="h-4 w-4 text-primary shrink-0" />
            <div className="min-w-0">
              <div className="text-[10px] uppercase tracking-wider text-muted font-semibold">Deadline</div>
              <div className="font-semibold truncate">{formatDateInTz(task.dueDate, tz)}</div>
            </div>
          </div>
          <div className="rounded-xl bg-elevated/70 p-3 flex items-center gap-2.5">
            <Clock className="h-4 w-4 text-primary shrink-0" />
            <div className="min-w-0">
              <div className="text-[10px] uppercase tracking-wider text-muted font-semibold">Priority &amp; Effort</div>
              <div className="font-semibold truncate">
                {task.priority}{task.estimatedMinutes ? ` · ~${task.estimatedMinutes} min` : ''}
              </div>
            </div>
          </div>
          <div className="rounded-xl bg-elevated/70 p-3 flex items-center gap-2.5">
            <ShieldCheck className="h-4 w-4 text-primary shrink-0" />
            <div className="min-w-0">
              <div className="text-[10px] uppercase tracking-wider text-muted font-semibold">Deliverables</div>
              <div className="font-semibold truncate">
                {deliveryConfig.length > 0
                  ? `${deliveryConfig.filter((d) => d.required).length} required · ${deliveryConfig.length} total`
                  : 'Standard checklist / notes'}
              </div>
            </div>
          </div>
        </div>
      </header>

      {/* Description & Structured Instructions */}
      {(task.description || task.instructions || task.completionCriteria) && (
        <section className="comfy-card p-5 space-y-4">
          {task.description && (
            <div className="space-y-1.5">
              <h2 className="font-display font-bold text-base">Overview &amp; Context</h2>
              <p className="text-sm text-foreground/90 whitespace-pre-wrap leading-relaxed">
                {task.description}
              </p>
            </div>
          )}

          {task.instructions && (
            <div className="space-y-2 pt-3 border-t border-border/60">
              <h2 className="font-display font-bold text-base">Step-by-Step Instructions</h2>
              <div className="rounded-2xl bg-canvas border border-border p-4 text-xs sm:text-sm font-mono whitespace-pre-wrap leading-relaxed">
                {task.instructions}
              </div>
            </div>
          )}

          {task.completionCriteria && (
            <div className="rounded-2xl bg-emerald-500/5 border border-emerald-500/20 p-3.5 text-xs space-y-1">
              <div className="font-bold text-emerald-500">Definition of Done</div>
              <p className="text-foreground/90 whitespace-pre-wrap">{task.completionCriteria}</p>
            </div>
          )}
        </section>
      )}

      {/* Structured Requirements */}
      {requirements.length > 0 && (
        <section className="comfy-card p-5 space-y-3">
          <h2 className="font-display font-bold text-base flex items-center gap-2">
            <ListChecks className="h-4 w-4 text-primary" />
            Requirements ({requirements.length})
          </h2>
          <div className="space-y-2">
            {requirements.map((req, idx) => (
              <div key={req.id} className="rounded-xl bg-elevated p-3.5 flex items-start justify-between gap-3">
                <div className="space-y-0.5 min-w-0">
                  <div className="text-sm font-semibold">
                    {idx + 1}. {req.title}
                  </div>
                  {req.details && <p className="text-xs text-muted">{req.details}</p>}
                </div>
                <Badge tone={req.required ? 'rose' : 'slate'}>
                  {req.required ? 'Required' : 'Optional'}
                </Badge>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Delivery Configuration & Submission Workspace */}
      <section className="comfy-card p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-display font-bold text-base">Deliverables &amp; Submission</h2>
            <p className="text-xs text-muted">
              {task.assignmentMode === 'TEAM'
                ? 'Team task: one submission counts for your entire assigned project team.'
                : 'Individual task: submit your deliverables below.'}
            </p>
          </div>
          {!isPublicView && !user && (
            <button
              type="button"
              onClick={openPersonaSheet}
              className="h-9 px-3.5 rounded-xl bg-primary text-white text-xs font-semibold"
            >
              Sign in to Submit
            </button>
          )}
        </div>

        {deliveryConfig.length > 0 && (
          <div className="space-y-3">
            {deliveryConfig.map((cfg) => {
              const entry = entriesMap[cfg.id];
              return (
                <div key={cfg.id} className="rounded-2xl border border-border bg-elevated/60 p-4 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="text-sm font-semibold">{cfg.label}</div>
                      {cfg.description && <p className="text-xs text-muted">{cfg.description}</p>}
                    </div>
                    <div className="flex items-center gap-1.5">
                      <Badge tone="cyan">{formatDeliveryMethodLabel(cfg.method)}</Badge>
                      <Badge tone={cfg.required ? 'rose' : 'slate'}>
                        {cfg.required ? 'Required' : 'Optional'}
                      </Badge>
                    </div>
                  </div>

                  {!isPublicView && user && (
                    <div className="pt-1">
                      {(cfg.method === 'GITHUB_REPO' ||
                        cfg.method === 'GOOGLE_DRIVE' ||
                        cfg.method === 'EXTERNAL_FORM') && (
                        <input
                          type="url"
                          value={entry?.url ?? ''}
                          onChange={(e) => updateEntry(cfg, { url: e.target.value })}
                          placeholder={cfg.example || 'https://...'}
                          className="w-full h-10 rounded-xl border border-border bg-surface px-3 text-xs"
                        />
                      )}

                      {cfg.method === 'TEXT_OR_URL' && (
                        <textarea
                          rows={2}
                          value={entry?.textValue ?? ''}
                          onChange={(e) => updateEntry(cfg, { textValue: e.target.value })}
                          placeholder={cfg.example || 'Paste your answer, summary, or link...'}
                          className="w-full rounded-xl border border-border bg-surface p-3 text-xs"
                        />
                      )}

                      {cfg.method === 'FILE_UPLOAD' && (
                        <div className="space-y-2">
                          <CloudinaryUploadZone
                            category="TASK_ATTACHMENT"
                            targetId={task.id}
                            multiple
                            compact
                            accept={(cfg.acceptedFormats ?? []).join(',') || undefined}
                            label={`Upload for ${cfg.label}`}
                            hint={`Max ${cfg.maxFileSizeMb ?? 15} MB${
                              (cfg.acceptedFormats?.length ?? 0) > 0
                                ? ` · Formats: ${cfg.acceptedFormats!.join(', ')}`
                                : ''
                            }`}
                            onUploaded={({ asset }) => {
                              const nextIds = Array.from(new Set([...(entry?.assetIds ?? []), asset.id]));
                              updateEntry(cfg, { assetIds: nextIds });
                              toast(`Attached ${asset.originalFilename}`, 'success');
                            }}
                            onError={(msg) => toast(msg, 'error')}
                          />
                          {(entry?.assetIds?.length ?? 0) > 0 && (
                            <p className="text-[11px] text-emerald-500 font-medium">
                              {entry!.assetIds!.length} file(s) attached to this deliverable.
                            </p>
                          )}
                        </div>
                      )}

                      {cfg.method === 'IN_PERSON' && (
                        <label className="flex items-center gap-2 text-xs font-medium">
                          <input
                            type="checkbox"
                            checked={Boolean(entry?.confirmedInPerson)}
                            onChange={(e) => updateEntry(cfg, { confirmedInPerson: e.target.checked })}
                          />
                          I confirm this work is ready for in-person demonstration.
                        </label>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {!isPublicView && user && (
          <div className="space-y-3 pt-2 border-t border-border/60">
            <textarea
              rows={2}
              value={submissionNotes}
              onChange={(e) => setSubmissionNotes(e.target.value)}
              placeholder="Optional submission notes for the reviewer..."
              className="w-full rounded-xl border border-border bg-canvas p-3 text-xs"
            />
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={submitWork.isPending}
                onClick={() => submitWork.mutate('DRAFT')}
                className="h-10 px-4 rounded-xl border border-border bg-surface hover:bg-elevated text-xs font-semibold"
              >
                Save Draft
              </button>
              <button
                type="button"
                disabled={submitWork.isPending}
                onClick={() => submitWork.mutate('SUBMIT')}
                className="h-10 px-5 rounded-xl bg-primary hover:bg-primary-hover text-white text-xs font-semibold"
              >
                {submitWork.isPending ? 'Submitting...' : 'Submit Work'}
              </button>
            </div>
          </div>
        )}

        {isPublicView && (
          <div className="rounded-xl border border-dashed border-border bg-canvas p-4 flex flex-wrap items-center justify-between gap-3">
            <span className="text-xs text-muted">
              Viewing public brief. Sign in to CloudHub to submit deliverables or view cohort feedback.
            </span>
            <button
              type="button"
              onClick={openPersonaSheet}
              className="h-9 px-3.5 rounded-xl bg-primary text-white text-xs font-semibold"
            >
              Sign In
            </button>
          </div>
        )}

        {/* Submission History & Instructor Review (Authenticated Only, Never in Public View) */}
        {!isPublicView && (submissionsQuery.data?.submissions.length ?? 0) > 0 && (
          <div className="space-y-2.5 pt-3 border-t border-border/60">
            <h3 className="text-xs font-bold uppercase tracking-wider text-muted">
              Submission History ({submissionsQuery.data!.submissions.length})
            </h3>
            {submissionsQuery.data!.submissions.map((sub) => (
              <div key={sub.id} className="rounded-2xl border border-border bg-canvas p-3.5 space-y-2 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-semibold">
                      {sub.projectTeam ? `${sub.projectTeam.name} (${sub.submitterName})` : sub.submitterName}
                    </span>
                    <Badge tone="slate">v{sub.version}</Badge>
                    <Badge tone={REVIEW_BADGE_TONE[sub.status]}>{sub.status.replace(/_/g, ' ')}</Badge>
                    {sub.isLate && <Badge tone="rose">Late</Badge>}
                  </div>
                  <span className="text-[11px] text-muted">
                    {sub.submittedAt
                      ? `Submitted ${new Date(sub.submittedAt).toLocaleString()}`
                      : 'Saved draft'}
                  </span>
                </div>

                {sub.notes && <p className="text-foreground/85">{sub.notes}</p>}

                {(sub.entries ?? []).map((en) => (
                  <div key={en.requirementId} className="rounded-lg bg-surface p-2 text-[11px] flex flex-wrap items-center justify-between gap-2">
                    <span className="font-semibold">{en.label}</span>
                    {en.url && (
                      <a
                        href={en.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-primary hover:underline inline-flex items-center gap-1"
                      >
                        {en.url} <ExternalLink className="h-3 w-3" />
                      </a>
                    )}
                    {en.textValue && <span className="text-muted">{en.textValue}</span>}
                    {(en.assetIds?.length ?? 0) > 0 && (
                      <span className="text-emerald-500">{en.assetIds!.length} uploaded file(s)</span>
                    )}
                    {en.confirmedInPerson && <span className="text-emerald-500">In-person demo ready</span>}
                  </div>
                ))}

                {sub.feedback && (
                  <div className="rounded-xl bg-primary/5 border border-primary/20 p-2.5 text-xs">
                    <span className="font-semibold text-primary">
                      Feedback{sub.reviewerName ? ` (${sub.reviewerName})` : ''}:
                    </span>{' '}
                    {sub.feedback}
                  </div>
                )}

                {canManage && sub.status !== 'DRAFT' && (
                  <div className="pt-1">
                    {reviewingId === sub.id ? (
                      <div className="space-y-2 rounded-xl bg-surface p-2.5 border border-border">
                        <div className="flex flex-wrap gap-2">
                          <select
                            value={reviewStatus}
                            onChange={(e) =>
                              setReviewStatus(e.target.value as 'UNDER_REVIEW' | 'NEEDS_REVISION' | 'APPROVED')
                            }
                            className="h-8 rounded-lg border border-border bg-canvas px-2 text-xs"
                          >
                            <option value="UNDER_REVIEW">Under Review</option>
                            <option value="NEEDS_REVISION">Needs Revision</option>
                            <option value="APPROVED">Approved</option>
                          </select>
                          <input
                            value={reviewFeedback}
                            onChange={(e) => setReviewFeedback(e.target.value)}
                            placeholder="Write feedback for student/team..."
                            className="flex-1 h-8 rounded-lg border border-border bg-canvas px-2.5 text-xs"
                          />
                        </div>
                        <div className="flex gap-2">
                          <button
                            type="button"
                            onClick={() => reviewSubmission.mutate(sub.id)}
                            className="h-8 px-3 rounded-lg bg-primary text-white text-xs font-semibold"
                          >
                            Save Review
                          </button>
                          <button
                            type="button"
                            onClick={() => setReviewingId(null)}
                            className="h-8 px-3 rounded-lg border border-border text-xs"
                          >
                            Cancel
                          </button>
                        </div>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          setReviewingId(sub.id);
                          setReviewFeedback(sub.feedback ?? '');
                        }}
                        className="text-[11px] font-semibold text-primary hover:underline"
                      >
                        Provide Feedback / Update Review Status
                      </button>
                    )}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Resources & Attachments */}
      <section className="comfy-card p-5 space-y-4">
        <h2 className="font-display font-bold text-base flex items-center gap-2">
          <Paperclip className="h-4 w-4 text-primary" />
          Resources &amp; Reference Files ({attachments.length})
        </h2>

        {!isPublicView && user && (
          <CloudinaryUploadZone
            category="TASK_ATTACHMENT"
            targetId={task.id}
            multiple
            compact
            label="Drop assignment files or click to attach"
            hint="PDF, Office docs, Markdown, ZIP, or images up to 15 MB (private signed upload)"
            onUploaded={async () => {
              toast('File uploaded to Cloudinary!', 'success');
              await queryClient.invalidateQueries({ queryKey: ['task', idOrSlug] });
            }}
            onError={(msg) => toast(msg, 'error')}
          />
        )}

        <div className="space-y-2">
          {attachments.map((att) => (
            <div key={att.id} className="rounded-2xl bg-elevated p-3.5 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="h-10 w-10 rounded-xl bg-surface border border-border flex items-center justify-center text-primary shrink-0">
                  {att.kind === 'UPLOAD' ? <FileText className="h-5 w-5" /> : <Link2 className="h-5 w-5" />}
                </div>
                <div className="min-w-0">
                  <div className="text-sm font-semibold truncate">{att.title}</div>
                  <div className="text-[11px] text-muted">
                    {att.kind === 'UPLOAD'
                      ? `Uploaded file · ${formatBytes(att.sizeBytes)}`
                      : att.kind.replace(/_/g, ' ')}
                    {att.uploaderName ? ` · by ${att.uploaderName}` : ''}
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {att.kind === 'UPLOAD' ? (
                  <a
                    href={`/api/v1/tasks/attachments/${att.id}/file`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="h-8 px-3 rounded-full bg-surface border border-border text-xs font-semibold inline-flex items-center gap-1"
                  >
                    <Download className="h-3.5 w-3.5" /> Open
                  </a>
                ) : att.externalUrl ? (
                  <a
                    href={att.externalUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="h-8 px-3 rounded-full bg-surface border border-border text-xs font-semibold inline-flex items-center gap-1"
                  >
                    Open <ExternalLink className="h-3 w-3" />
                  </a>
                ) : null}
                {!isPublicView && canManage && (
                  <button
                    type="button"
                    onClick={() => removeAttachment.mutate(att.id)}
                    className="h-8 w-8 rounded-full hover:bg-rose-500/10 text-muted hover:text-rose-500 inline-flex items-center justify-center"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>

        {!isPublicView && user && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (linkUrl.trim()) addLink.mutate();
            }}
            className="grid grid-cols-1 sm:grid-cols-12 gap-2 pt-2 border-t border-border"
          >
            <input
              value={linkTitle}
              onChange={(e) => setLinkTitle(e.target.value)}
              placeholder="Resource title (e.g. GitHub starter repo)"
              className="sm:col-span-4 h-9 rounded-xl px-3 text-xs border border-border bg-canvas"
            />
            <input
              type="url"
              required
              value={linkUrl}
              onChange={(e) => setLinkUrl(e.target.value)}
              placeholder="https://drive.google.com/... or github.com/..."
              className="sm:col-span-6 h-9 rounded-xl px-3 text-xs border border-border bg-canvas"
            />
            <button
              type="submit"
              className="sm:col-span-2 h-9 rounded-xl bg-elevated border border-border hover:bg-primary hover:text-white text-xs font-semibold"
            >
              Add Link
            </button>
          </form>
        )}
      </section>

      {/* Checklist */}
      {!isPublicView && (task.checklist ?? []).length > 0 && (
        <section className="comfy-card p-5 space-y-3">
          <h2 className="font-display font-bold text-base">Checklist</h2>
          <div className="space-y-2">
            {task.checklist.map((item, idx) => (
              <button
                key={idx}
                type="button"
                onClick={() => {
                  const next = task.checklist.map((c, i) => (i === idx ? { ...c, done: !c.done } : c));
                  updateTask.mutate({ checklist: next });
                }}
                className="w-full flex items-center gap-2.5 text-left text-sm p-2 rounded-xl hover:bg-elevated"
              >
                {item.done ? (
                  <CheckCircle2 className="h-4 w-4 text-emerald-500 shrink-0" />
                ) : (
                  <Circle className="h-4 w-4 text-muted shrink-0" />
                )}
                <span className={item.done ? 'line-through text-muted' : ''}>{item.text}</span>
              </button>
            ))}
          </div>
        </section>
      )}

      {/* Discussion & Task Activity (Authenticated Only) */}
      {!isPublicView && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <section className="lg:col-span-7 comfy-card p-5 space-y-3">
            <h2 className="font-display font-bold text-base flex items-center gap-2">
              <MessageSquare className="h-4 w-4 text-primary" /> Discussion ({(task.comments ?? []).length})
            </h2>
            <div className="space-y-2">
              {(task.comments ?? []).map((c) => (
                <div key={c.id} className="rounded-xl bg-elevated p-3 text-xs space-y-1">
                  <div className="font-semibold">{c.authorName}</div>
                  <p className="text-foreground/90">{c.body}</p>
                </div>
              ))}
            </div>
            {user && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (comment.trim()) addComment.mutate();
                }}
                className="flex gap-2 pt-2 border-t border-border"
              >
                <input
                  value={comment}
                  onChange={(e) => setComment(e.target.value)}
                  placeholder="Ask a question or post an update..."
                  className="flex-1 h-10 rounded-xl px-3 text-xs border border-border bg-canvas"
                />
                <button
                  type="submit"
                  className="h-10 px-4 rounded-xl bg-primary text-white text-xs font-semibold inline-flex items-center gap-1"
                >
                  <Send className="h-3.5 w-3.5" /> Post
                </button>
              </form>
            )}
          </section>

          <section className="lg:col-span-5 comfy-card p-5 space-y-3">
            <h2 className="font-display font-bold text-base flex items-center gap-2">
              <Activity className="h-4 w-4 text-primary" /> Task Activity
            </h2>
            {(task.activities?.length ?? 0) === 0 ? (
              <p className="text-xs text-muted">No recorded events yet.</p>
            ) : (
              <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
                {task.activities!.map((act) => (
                  <div key={act.id} className="rounded-xl bg-elevated/60 p-2.5 text-xs space-y-0.5">
                    <div className="font-medium">{act.summary}</div>
                    <div className="text-[10px] text-muted">
                      {new Date(act.createdAt).toLocaleString()}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      )}

      {/* Share Modal */}
      <ShareModal
        open={shareOpen}
        onClose={() => setShareOpen(false)}
        title={task.title}
        shareUrl={shareUrl}
        shareMessage={shareMessage}
        isPublicShared={Boolean(task.isPublicShared)}
        canManage={canManage && !isPublicView}
        toast={toast}
        onTogglePublic={async (enabled) => {
          await apiFetch(`/tasks/${task.id}/share`, {
            method: 'POST',
            json: { isPublicShared: enabled },
          });
          toast(enabled ? 'Public sharing enabled!' : 'Public sharing disabled.', 'success');
          await queryClient.invalidateQueries({ queryKey: ['task', idOrSlug] });
        }}
        onRegenerateLink={async () => {
          await apiFetch(`/tasks/${task.id}/share`, {
            method: 'POST',
            json: { isPublicShared: true, regenerateToken: true },
          });
          toast('Old share link revoked and new link generated!', 'success');
          await queryClient.invalidateQueries({ queryKey: ['task', idOrSlug] });
        }}
      />

      {/* Edit Task Modal */}
      <BottomSheet
        open={editOpen}
        onClose={() => setEditOpen(false)}
        size="xl"
        title="Edit Task Brief"
        subtitle="Update instructions, requirements, delivery methods, deadline, and sharing settings."
        footer={
          <div className="flex justify-end gap-2.5">
            <button
              type="button"
              onClick={() => setEditOpen(false)}
              className="h-10 px-4 rounded-full border border-border bg-surface text-xs font-semibold"
            >
              Cancel
            </button>
            <button
              type="submit"
              form="edit-task-form"
              disabled={updateTask.isPending}
              className="h-10 px-5 rounded-full bg-primary text-white text-xs font-semibold"
            >
              {updateTask.isPending ? 'Saving...' : 'Save Changes'}
            </button>
          </div>
        }
      >
        <form
          id="edit-task-form"
          onSubmit={(e) => {
            e.preventDefault();
            updateTask.mutate(
              {
                title: eTitle.trim(),
                summary: eSummary.trim() || null,
                description: eDesc.trim() || null,
                instructions: eInstructions.trim() || null,
                completionCriteria: eCriteria.trim() || null,
                taskType: eType,
                priority: ePriority,
                courseName: eCourse.trim() || null,
                topic: eTopic.trim() || null,
                startDate: eStart || null,
                dueDate: eDue || null,
                timezone: eTimezone.trim() || 'Africa/Cairo',
                estimatedMinutes: eEst ? Number(eEst) : null,
                assignmentMode: eAssignMode,
                allowResubmission: eAllowResubmit,
                isDraft: eIsDraft,
                tags: eTags.split(',').map((t) => t.trim()).filter(Boolean),
                requirements: eRequirements.filter((r) => r.title.trim()),
                deliveryConfig: eDeliveryConfig.filter((d) => d.label.trim()),
              },
              {
                onSuccess: () => {
                  toast('Task brief updated!', 'success');
                  setEditOpen(false);
                },
              },
            );
          }}
          className="space-y-4"
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <input
              required
              value={eTitle}
              onChange={(e) => setETitle(e.target.value)}
              placeholder="Task title"
              className="h-10 rounded-xl border border-border bg-canvas px-3 text-xs"
            />
            <input
              value={eSummary}
              onChange={(e) => setESummary(e.target.value)}
              placeholder="Short summary (1 sentence)"
              className="h-10 rounded-xl border border-border bg-canvas px-3 text-xs"
            />
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            <select
              value={eType}
              onChange={(e) => setEType(e.target.value)}
              className="h-10 rounded-xl border border-border bg-canvas px-2.5 text-xs"
            >
              <option value="ASSIGNMENT">Assignment</option>
              <option value="LAB">Lab</option>
              <option value="PRACTICAL">Practical</option>
              <option value="PROJECT">Project</option>
              <option value="RESEARCH">Research</option>
              <option value="EXAM_PREP">Exam Prep</option>
              <option value="READING">Reading</option>
              <option value="PRESENTATION">Presentation</option>
              <option value="PERSONAL">Personal</option>
              <option value="OTHER">Other</option>
            </select>
            <select
              value={ePriority}
              onChange={(e) => setEPriority(e.target.value)}
              className="h-10 rounded-xl border border-border bg-canvas px-2.5 text-xs"
            >
              <option value="LOW">Low</option>
              <option value="MEDIUM">Medium</option>
              <option value="HIGH">High</option>
              <option value="URGENT">Urgent</option>
            </select>
            <select
              value={eAssignMode}
              onChange={(e) => setEAssignMode(e.target.value as 'INDIVIDUAL' | 'TEAM')}
              className="h-10 rounded-xl border border-border bg-canvas px-2.5 text-xs"
            >
              <option value="INDIVIDUAL">Individual</option>
              <option value="TEAM">Team Task</option>
            </select>
            <input
              value={eCourse}
              onChange={(e) => setECourse(e.target.value)}
              placeholder="Course"
              className="h-10 rounded-xl border border-border bg-canvas px-3 text-xs"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5">
            <input
              type="date"
              value={eStart}
              onChange={(e) => setEStart(e.target.value)}
              className="h-10 rounded-xl border border-border bg-canvas px-3 text-xs"
            />
            <input
              type="date"
              value={eDue}
              onChange={(e) => setEDue(e.target.value)}
              className="h-10 rounded-xl border border-border bg-canvas px-3 text-xs"
            />
            <input
              value={eTimezone}
              onChange={(e) => setETimezone(e.target.value)}
              placeholder="Timezone (Africa/Cairo)"
              className="h-10 rounded-xl border border-border bg-canvas px-3 text-xs"
            />
            <input
              type="number"
              value={eEst}
              onChange={(e) => setEEst(e.target.value)}
              placeholder="Est. minutes"
              className="h-10 rounded-xl border border-border bg-canvas px-3 text-xs"
            />
          </div>

          <textarea
            rows={3}
            value={eDesc}
            onChange={(e) => setEDesc(e.target.value)}
            placeholder="Full description..."
            className="w-full rounded-xl border border-border bg-canvas p-3 text-xs"
          />

          <textarea
            rows={4}
            value={eInstructions}
            onChange={(e) => setEInstructions(e.target.value)}
            placeholder="Step-by-step instructions, commands, or code snippets..."
            className="w-full rounded-xl border border-border bg-canvas p-3 text-xs font-mono"
          />

          <RequirementsEditor items={eRequirements} onChange={setERequirements} />
          <DeliveryConfigEditor items={eDeliveryConfig} onChange={setEDeliveryConfig} />

          <div className="flex flex-wrap gap-4 text-xs">
            <label className="inline-flex items-center gap-2">
              <input
                type="checkbox"
                checked={eAllowResubmit}
                onChange={(e) => setEAllowResubmit(e.target.checked)}
              />
              Allow resubmissions
            </label>
            <label className="inline-flex items-center gap-2">
              <input
                type="checkbox"
                checked={eIsDraft}
                onChange={(e) => setEIsDraft(e.target.checked)}
              />
              Keep as draft (hidden from students)
            </label>
          </div>
        </form>
      </BottomSheet>
    </div>
  );
}
