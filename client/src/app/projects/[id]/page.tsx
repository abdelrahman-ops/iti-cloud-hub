'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  CalendarDays,
  Crown,
  ExternalLink,
  FileText,
  History,
  ListTodo,
  Lock,
  Pencil,
  Plus,
  Share2,
  Trash2,
  Users,
  Wand2,
} from 'lucide-react';
import { buildProjectShareMessage, canManageProjectsRole } from '@cloudhub/shared';
import { apiFetch } from '@/lib/api';
import {
  deleteStorageAsset,
  fetchAuthorizedAssetUrl,
  formatFileSize,
  listStorageAssets,
} from '@/lib/cloudinaryUpload';
import { useApp } from '@/components/Providers';
import { AvatarGlyph } from '@/components/ui/AvatarGlyph';
import { Badge, Skeleton } from '@/components/ui/Badge';
import { BottomSheet } from '@/components/ui/BottomSheet';
import { CloudinaryUploadZone } from '@/components/ui/CloudinaryUploadZone';
import { ShareModal } from '@/components/ui/ShareModal';
import { CourseBannerArt } from '@/components/ui/CourseArt';
import { FormField } from '@/components/ui/FormField';

interface RosterStudent {
  id: string;
  displayName: string;
  avatar: string;
  assignedTeamId: string | null;
  assignedTeamName: string | null;
}

interface TeamMemberRow {
  id: string;
  memberId: string;
  member: { id: string; displayName: string; avatar: string };
}

interface ProjectTaskItem {
  id: string;
  title: string;
  description: string | null;
  completionCriteria: string | null;
  priority: string;
  status: string;
  dueDate: string | null;
  projectTeamId: string | null;
  projectTeam?: { id: string; name: string } | null;
  _count?: { comments: number; attachments?: number };
  attachments?: Array<{ id: string }>;
}

interface TeamItem {
  id: string;
  name: string;
  code: string | null;
  leaderMemberId: string | null;
  leader: { id: string; displayName: string; avatar: string } | null;
  notes: string | null;
  members: TeamMemberRow[];
  tasks: ProjectTaskItem[];
  progress: { total: number; completed: number; progressPct: number };
}

interface ProjectDetailPayload {
  project: {
    id: string;
    slug?: string | null;
    title: string;
    description: string | null;
    courseName: string | null;
    objectives: string | null;
    instructions?: string | null;
    startDate: string | null;
    dueDate: string | null;
    timezone?: string;
    isPublicShared?: boolean;
    status: string;
    teamSize: number;
    maxTeams: number | null;
    resources: Array<{ title: string; url: string }>;
    createdByName: string;
    teams: TeamItem[];
    tasks: ProjectTaskItem[];
    history: Array<{
      id: string;
      action: string;
      actorName: string;
      createdAt: string;
      team: { id: string; name: string } | null;
      member: { id: string; displayName: string } | null;
      details: Record<string, unknown>;
    }>;
    progress: { total: number; completed: number; inProgress: number; progressPct: number };
  };
  roster: RosterStudent[];
  unassignedStudents: RosterStudent[];
}

export default function ProjectDetailPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const { user, toast } = useApp();
  const queryClient = useQueryClient();
  const [shareOpen, setShareOpen] = useState(false);
  const canManage = canManageProjectsRole(user?.role);

  const [activeTab, setActiveTab] = useState<'teams' | 'tasks' | 'brief'>('teams');

  // Team create/edit modal state
  const [teamModalOpen, setTeamModalOpen] = useState(false);
  const [editingTeam, setEditingTeam] = useState<TeamItem | null>(null);
  const [teamName, setTeamName] = useState('');
  const [selectedMemberIds, setSelectedMemberIds] = useState<string[]>([]);
  const [leaderMemberId, setLeaderMemberId] = useState('');
  const [teamNotes, setTeamNotes] = useState('');

  // Project Task modal state (creates a real Task in the Tasks module!)
  const [taskModalOpen, setTaskModalOpen] = useState(false);
  const [taskTitle, setTaskTitle] = useState('');
  const [taskTeamId, setTaskTeamId] = useState('');
  const [taskPriority, setTaskPriority] = useState('HIGH');
  const [taskDueDate, setTaskDueDate] = useState('');
  const [taskDesc, setTaskDesc] = useState('');
  const [taskCriteria, setTaskCriteria] = useState('');

  // Edit Project modal state
  const [editProjectOpen, setEditProjectOpen] = useState(false);
  const [editTitle, setEditTitle] = useState('');
  const [editCourseName, setEditCourseName] = useState('');
  const [editStatus, setEditStatus] = useState<'PLANNING' | 'ACTIVE' | 'IN_REVIEW' | 'COMPLETED' | 'ARCHIVED'>('ACTIVE');
  const [editTeamSize, setEditTeamSize] = useState('2');
  const [editStartDate, setEditStartDate] = useState('');
  const [editDueDate, setEditDueDate] = useState('');
  const [editDescription, setEditDescription] = useState('');
  const [editObjectives, setEditObjectives] = useState('');
  const [editInstructions, setEditInstructions] = useState('');

  const query = useQuery({
    queryKey: ['project', id],
    queryFn: () => apiFetch<ProjectDetailPayload>(`/projects/${id}`),
  });

  const attachmentsQuery = useQuery({
    queryKey: ['storage', 'PROJECT_ATTACHMENT', id],
    queryFn: () => listStorageAssets({ category: 'PROJECT_ATTACHMENT', targetId: id }),
    enabled: Boolean(user),
  });

  const submissionsQuery = useQuery({
    queryKey: ['storage', 'PROJECT_SUBMISSION', id],
    queryFn: () => listStorageAssets({ category: 'PROJECT_SUBMISSION', targetId: id }),
    enabled: Boolean(user),
  });

  function openNewTeamModal() {
    const nextNum = (query.data?.project.teams.length ?? 0) + 1;
    setEditingTeam(null);
    setTeamName(`Team ${String(nextNum).padStart(2, '0')}`);
    setSelectedMemberIds([]);
    setLeaderMemberId('');
    setTeamNotes('');
    setTeamModalOpen(true);
  }

  function openEditTeamModal(team: TeamItem) {
    setEditingTeam(team);
    setTeamName(team.name);
    setSelectedMemberIds(team.members.map((m) => m.memberId));
    setLeaderMemberId(team.leaderMemberId ?? '');
    setTeamNotes(team.notes ?? '');
    setTeamModalOpen(true);
  }

  const saveTeam = useMutation({
    mutationFn: () => {
      const validLeader =
        leaderMemberId && selectedMemberIds.includes(leaderMemberId)
          ? leaderMemberId
          : selectedMemberIds[0] ?? null;
      if (editingTeam) {
        return apiFetch(`/projects/${id}/teams/${editingTeam.id}`, {
          method: 'PATCH',
          json: {
            name: teamName.trim(),
            memberIds: selectedMemberIds,
            leaderMemberId: validLeader,
            notes: teamNotes.trim() || null,
          },
        });
      }
      return apiFetch(`/projects/${id}/teams`, {
        method: 'POST',
        json: {
          name: teamName.trim(),
          memberIds: selectedMemberIds,
          leaderMemberId: validLeader,
          notes: teamNotes.trim() || null,
        },
      });
    },
    onSuccess: async () => {
      toast(editingTeam ? 'Team updated!' : 'Team created!', 'success');
      setTeamModalOpen(false);
      await queryClient.invalidateQueries({ queryKey: ['project', id] });
      await queryClient.invalidateQueries({ queryKey: ['projects'] });
    },
    onError: (err: Error) => toast(err.message, 'error'),
  });

  const autoFormTeams = useMutation({
    mutationFn: () =>
      apiFetch<{ createdCount: number }>(`/projects/${id}/teams/auto-form`, {
        method: 'POST',
        json: {},
      }),
    onSuccess: async (res) => {
      toast(`Formed ${res.createdCount} team(s) from unassigned students!`, 'success');
      await queryClient.invalidateQueries({ queryKey: ['project', id] });
      await queryClient.invalidateQueries({ queryKey: ['projects'] });
    },
    onError: (err: Error) => toast(err.message, 'error'),
  });

  const deleteTeam = useMutation({
    mutationFn: (teamId: string) =>
      apiFetch(`/projects/${id}/teams/${teamId}`, { method: 'DELETE' }),
    onSuccess: async () => {
      toast('Team removed; students returned to unassigned pool.', 'info');
      await queryClient.invalidateQueries({ queryKey: ['project', id] });
      await queryClient.invalidateQueries({ queryKey: ['projects'] });
    },
    onError: (err: Error) => toast(err.message, 'error'),
  });

  const createProjectTask = useMutation({
    mutationFn: () =>
      apiFetch('/tasks', {
        method: 'POST',
        json: {
          title: taskTitle.trim(),
          description: taskDesc.trim() || null,
          completionCriteria: taskCriteria.trim() || null,
          projectId: id,
          projectTeamId: taskTeamId || null,
          courseName: query.data?.project.courseName ?? null,
          taskType: 'PROJECT',
          visibility: 'COHORT',
          priority: taskPriority,
          dueDate: taskDueDate || query.data?.project.dueDate?.slice(0, 10) || null,
        },
      }),
    onSuccess: async () => {
      toast('Project task assigned and synced to Tasks & Calendar!', 'success');
      setTaskModalOpen(false);
      setTaskTitle('');
      setTaskDesc('');
      setTaskCriteria('');
      await queryClient.invalidateQueries({ queryKey: ['project', id] });
      await queryClient.invalidateQueries({ queryKey: ['projects'] });
      await queryClient.invalidateQueries({ queryKey: ['tasks'] });
    },
    onError: (err: Error) => toast(err.message, 'error'),
  });

  const updateTaskStatus = useMutation({
    mutationFn: ({ taskId, status }: { taskId: string; status: string }) =>
      apiFetch(`/tasks/${taskId}`, { method: 'PATCH', json: { status } }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['project', id] });
      await queryClient.invalidateQueries({ queryKey: ['projects'] });
      await queryClient.invalidateQueries({ queryKey: ['tasks'] });
    },
    onError: (err: Error) => toast(err.message, 'error'),
  });

  const deleteProject = useMutation({
    mutationFn: () => apiFetch(`/projects/${id}`, { method: 'DELETE' }),
    onSuccess: async () => {
      toast('Project deleted', 'info');
      await queryClient.invalidateQueries({ queryKey: ['projects'] });
      router.push('/projects');
    },
    onError: (err: Error) => toast(err.message, 'error'),
  });

  const editProject = useMutation({
    mutationFn: () =>
      apiFetch(`/projects/${id}`, {
        method: 'PATCH',
        json: {
          title: editTitle.trim(),
          courseName: editCourseName.trim() || null,
          status: editStatus,
          teamSize: Number(editTeamSize) || 2,
          startDate: editStartDate || null,
          dueDate: editDueDate || null,
          description: editDescription.trim() || null,
          objectives: editObjectives.trim() || null,
          instructions: editInstructions.trim() || null,
        },
      }),
    onSuccess: async () => {
      toast('Project updated!', 'success');
      setEditProjectOpen(false);
      await queryClient.invalidateQueries({ queryKey: ['project', id] });
      await queryClient.invalidateQueries({ queryKey: ['projects'] });
    },
    onError: (err: Error) => toast(err.message, 'error'),
  });

  function openEditProjectModal() {
    const p = query.data?.project;
    if (!p) return;
    setEditTitle(p.title);
    setEditCourseName(p.courseName ?? '');
    setEditStatus(
      (['PLANNING', 'ACTIVE', 'IN_REVIEW', 'COMPLETED', 'ARCHIVED'].includes(p.status)
        ? p.status
        : 'ACTIVE') as typeof editStatus,
    );
    setEditTeamSize(String(p.teamSize || 2));
    setEditStartDate(p.startDate ? p.startDate.slice(0, 10) : '');
    setEditDueDate(p.dueDate ? p.dueDate.slice(0, 10) : '');
    setEditDescription(p.description ?? '');
    setEditObjectives(p.objectives ?? '');
    setEditInstructions(p.instructions ?? '');
    setEditProjectOpen(true);
  }

  if (query.isLoading) return <Skeleton className="h-72 w-full rounded-3xl" />;
  const data = query.data;
  if (!data) return <p className="text-sm text-muted">Project not found.</p>;

  const { project, roster, unassignedStudents } = data;

  return (
    <div className="space-y-6">
      <Link
        href="/projects"
        className="inline-flex items-center gap-1.5 text-xs font-semibold text-muted hover:text-foreground"
      >
        <ArrowLeft className="h-4 w-4" /> Back to Projects
      </Link>

      {/* Project Hero Card */}
      <section className="comfy-card p-5 sm:p-6 space-y-5">
        <CourseBannerArt courseName={project.courseName ?? project.title} compact />

        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-2 max-w-2xl">
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone="blue">{project.status}</Badge>
              <Badge tone="cyan">Teams of {project.teamSize}</Badge>
              {project.courseName && <Badge tone="slate">{project.courseName}</Badge>}
              {project.dueDate && (
                <span className="text-xs font-mono text-muted inline-flex items-center gap-1">
                  <CalendarDays className="h-3.5 w-3.5" />
                  Deadline: {project.dueDate.slice(0, 10)}
                </span>
              )}
            </div>
            <h1 className="font-display text-2xl sm:text-3xl font-bold">{project.title}</h1>
            {project.description && (
              <p className="text-sm text-muted leading-relaxed">{project.description}</p>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setShareOpen(true)}
              className="h-9 px-3.5 rounded-full border border-border bg-surface hover:bg-elevated text-xs font-semibold inline-flex items-center gap-1.5"
            >
              <Share2 className="h-3.5 w-3.5 text-primary" /> Share
            </button>
            {canManage && (
              <>
                <button
                  type="button"
                  onClick={openNewTeamModal}
                  className="h-9 px-3.5 rounded-full border border-border bg-surface hover:bg-elevated text-xs font-semibold inline-flex items-center gap-1.5"
                >
                  <Users className="h-3.5 w-3.5" /> Add Team
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setTaskTeamId(project.teams[0]?.id ?? '');
                    setTaskDueDate(project.dueDate ? project.dueDate.slice(0, 10) : '');
                    setTaskModalOpen(true);
                  }}
                  className="h-9 px-4 rounded-full bg-primary hover:bg-primary-hover text-white text-xs font-semibold inline-flex items-center gap-1.5"
                >
                  <Plus className="h-3.5 w-3.5" /> Assign Project Task
                </button>
                <button
                  type="button"
                  onClick={openEditProjectModal}
                  aria-label="Edit project"
                  className="h-9 px-3.5 rounded-full border border-border bg-surface hover:bg-elevated text-xs font-semibold inline-flex items-center gap-1.5"
                >
                  <Pencil className="h-3.5 w-3.5" /> Edit
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (window.confirm(`Delete project "${project.title}" and all its teams?`)) {
                      deleteProject.mutate();
                    }
                  }}
                  aria-label="Delete project"
                  className="h-9 w-9 rounded-full border border-rose-500/30 text-rose-500 hover:bg-rose-500/10 inline-flex items-center justify-center"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </>
            )}
          </div>
        </div>

        {/* Live Task-Derived Project Progress Bar */}
        <div className="rounded-2xl bg-elevated/70 p-4 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-semibold">
            <span>
              Overall Project Progress ({project.progress.completed} of {project.progress.total}{' '}
              tasks completed)
            </span>
            <span className="text-primary">{project.progress.progressPct}%</span>
          </div>
          <div className="h-2.5 w-full rounded-full bg-surface overflow-hidden">
            <div
              className="h-full rounded-full bg-gradient-to-r from-[#5B5FEF] to-[#10B981] transition-all"
              style={{ width: `${project.progress.progressPct}%` }}
            />
          </div>
        </div>
      </section>

      {/* Unassigned Students Alert Banner for Authorized Managers */}
      {unassignedStudents.length > 0 && (
        <section className="comfy-card border-amber-500/35 bg-amber-500/10 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="space-y-1">
            <div className="text-xs font-bold text-amber-800 dark:text-amber-200 flex items-center gap-1.5">
              <AlertCircle className="h-4 w-4 shrink-0" />
              {unassignedStudents.length} Unassigned Student{unassignedStudents.length === 1 ? '' : 's'}
            </div>
            <div className="flex flex-wrap gap-1.5 pt-0.5">
              {unassignedStudents.map((s) => (
                <span
                  key={s.id}
                  className="inline-flex items-center gap-1 rounded-full bg-surface/90 border border-border px-2.5 py-0.5 text-[11px] font-medium"
                >
                  {s.displayName}
                </span>
              ))}
            </div>
          </div>
          {canManage && (
            <button
              type="button"
              disabled={autoFormTeams.isPending}
              onClick={() => autoFormTeams.mutate()}
              className="h-9 px-4 rounded-full bg-amber-500 hover:bg-amber-600 text-[#080D1A] text-xs font-bold inline-flex items-center gap-1.5 shrink-0"
            >
              <Wand2 className="h-3.5 w-3.5" />
              {autoFormTeams.isPending
                ? 'Forming...'
                : `Auto-Form Teams of ${project.teamSize}`}
            </button>
          )}
        </section>
      )}

      {/* Workspace Tabs */}
      <div className="inline-flex rounded-full bg-surface border border-border p-1 gap-1 overflow-x-auto max-w-full">
        <button
          type="button"
          onClick={() => setActiveTab('teams')}
          className={`h-8 px-4 rounded-full text-xs font-semibold shrink-0 ${
            activeTab === 'teams' ? 'bg-primary text-white' : 'text-muted hover:text-foreground'
          }`}
        >
          Teams ({project.teams.length})
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('tasks')}
          className={`h-8 px-4 rounded-full text-xs font-semibold shrink-0 ${
            activeTab === 'tasks' ? 'bg-primary text-white' : 'text-muted hover:text-foreground'
          }`}
        >
          Project Tasks ({project.tasks.length})
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('brief')}
          className={`h-8 px-4 rounded-full text-xs font-semibold shrink-0 ${
            activeTab === 'brief' ? 'bg-primary text-white' : 'text-muted hover:text-foreground'
          }`}
        >
          Brief, Resources & History
        </button>
      </div>

      {/* TAB 1: TEAMS */}
      {activeTab === 'teams' && (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {project.teams.length === 0 ? (
            <div className="comfy-card p-8 text-center text-sm text-muted col-span-full">
              No teams formed yet.{' '}
              {canManage && 'Use "Auto-Form Teams" or "Add Team" to divide the cohort.'}
            </div>
          ) : (
            project.teams.map((team) => (
              <div
                key={team.id}
                className="comfy-card p-4 flex flex-col justify-between gap-4 hover:shadow-float transition-shadow"
              >
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="font-display font-bold text-base">{team.name}</div>
                    <div className="flex items-center gap-1">
                      <Badge tone={team.members.length < project.teamSize ? 'amber' : 'blue'}>
                        {team.members.length}/{project.teamSize} members
                      </Badge>
                      {canManage && (
                        <>
                          <button
                            type="button"
                            onClick={() => openEditTeamModal(team)}
                            aria-label={`Edit ${team.name}`}
                            className="h-7 w-7 rounded-full hover:bg-elevated inline-flex items-center justify-center text-muted hover:text-foreground"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => deleteTeam.mutate(team.id)}
                            aria-label={`Delete ${team.name}`}
                            className="h-7 w-7 rounded-full hover:bg-rose-500/10 inline-flex items-center justify-center text-muted hover:text-rose-500"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </>
                      )}
                    </div>
                  </div>

                  {/* Members */}
                  <div className="flex flex-wrap gap-1.5">
                    {team.members.map((tm) => {
                      const isLeader = team.leaderMemberId === tm.memberId;
                      return (
                        <span
                          key={tm.id}
                          className={`inline-flex items-center gap-1.5 rounded-full pl-1 pr-2.5 py-1 text-xs font-medium border ${
                            isLeader
                              ? 'bg-amber-500/10 border-amber-500/35 text-foreground'
                              : 'bg-elevated border-border text-foreground'
                          }`}
                        >
                          <AvatarGlyph avatarId={tm.member.avatar} size="xs" />
                          {tm.member.displayName}
                          {isLeader && <Crown className="h-3 w-3 text-amber-500" />}
                        </span>
                      );
                    })}
                  </div>

                  {/* Team Deliverables Preview */}
                  <div className="space-y-1.5 pt-1">
                    {team.tasks.slice(0, 3).map((t) => (
                      <Link
                        key={t.id}
                        href={`/tasks/${t.id}`}
                        className="block rounded-xl bg-elevated/70 px-3 py-2 text-xs hover:bg-primary-soft transition-colors"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold truncate">{t.title}</span>
                          <Badge tone={t.status === 'COMPLETED' ? 'emerald' : 'cyan'}>
                            {t.status.replace(/_/g, ' ')}
                          </Badge>
                        </div>
                      </Link>
                    ))}
                  </div>
                </div>

                <div className="pt-2.5 border-t border-border/70 flex items-center justify-between text-xs">
                  <span className="text-muted font-medium">
                    {team.progress.completed}/{team.progress.total} tasks ({team.progress.progressPct}%)
                  </span>
                  <Link
                    href={`/projects/${project.id}/teams/${team.id}`}
                    className="font-semibold text-primary inline-flex items-center gap-1 hover:underline"
                  >
                    Team Workspace <ArrowRight className="h-3.5 w-3.5" />
                  </Link>
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {/* TAB 2: PROJECT TASKS */}
      {activeTab === 'tasks' && (
        <section className="comfy-card divide-y divide-border overflow-hidden">
          {project.tasks.length === 0 ? (
            <div className="p-8 text-center text-sm text-muted">
              No tasks assigned to this project yet.
            </div>
          ) : (
            project.tasks.map((t) => (
              <div
                key={t.id}
                className="p-4 flex flex-wrap items-center justify-between gap-3 hover:bg-elevated/40 transition-colors"
              >
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <Link
                      href={`/tasks/${t.id}`}
                      className="font-semibold text-sm hover:text-primary"
                    >
                      {t.title}
                    </Link>
                    <Badge tone={t.projectTeam ? 'emerald' : 'blue'}>
                      {t.projectTeam ? t.projectTeam.name : 'All Teams'}
                    </Badge>
                    <Badge tone="slate">{t.priority}</Badge>
                  </div>
                  {t.description && (
                    <p className="text-xs text-muted line-clamp-1">{t.description}</p>
                  )}
                </div>

                <div className="flex items-center gap-2.5 shrink-0">
                  {t.dueDate && (
                    <span className="text-xs font-mono text-muted">{t.dueDate.slice(0, 10)}</span>
                  )}
                  {user ? (
                    <select
                      value={t.status}
                      aria-label={`Status for ${t.title}`}
                      onChange={(e) =>
                        updateTaskStatus.mutate({ taskId: t.id, status: e.target.value })
                      }
                      className="h-8 rounded-full px-3 text-xs font-semibold"
                    >
                      {[
                        'BACKLOG',
                        'TODO',
                        'IN_PROGRESS',
                        'BLOCKED',
                        'IN_REVIEW',
                        'COMPLETED',
                        'CANCELLED',
                      ].map((s) => (
                        <option key={s} value={s}>
                          {s.replace(/_/g, ' ')}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <Badge tone="cyan">{t.status}</Badge>
                  )}
                  <Link
                    href={`/tasks/${t.id}`}
                    className="h-8 px-3 rounded-full border border-border bg-surface hover:bg-elevated text-xs font-semibold inline-flex items-center gap-1"
                  >
                    <ListTodo className="h-3.5 w-3.5" /> Details
                  </Link>
                </div>
              </div>
            ))
          )}
        </section>
      )}

      {/* TAB 3: BRIEF, RESOURCES & ASSIGNMENT HISTORY */}
      {activeTab === 'brief' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="lg:col-span-7 space-y-4">
            <div className="comfy-card p-5 space-y-2.5">
              <h2 className="font-display font-bold text-base">Objectives & Instructions</h2>
              <p className="text-xs sm:text-sm text-foreground/90 whitespace-pre-wrap leading-relaxed">
                {project.objectives || project.description || 'No detailed instructions added yet.'}
              </p>
            </div>

            <div className="comfy-card p-5 space-y-2.5">
              <h2 className="font-display font-bold text-base">Reference Resources</h2>
              {(project.resources ?? []).length === 0 ? (
                <p className="text-xs text-muted">No reference links attached.</p>
              ) : (
                <div className="space-y-2">
                  {project.resources.map((r, i) => (
                    <a
                      key={`${r.url}-${i}`}
                      href={r.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="rounded-xl bg-elevated p-3 flex items-center justify-between gap-2 text-xs font-semibold hover:text-primary"
                    >
                      <span className="truncate">{r.title}</span>
                      <ExternalLink className="h-3.5 w-3.5 shrink-0" />
                    </a>
                  ))}
                </div>
              )}
            </div>

            <div className="comfy-card p-5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="font-display font-bold text-base flex items-center gap-2">
                  <FileText className="h-4 w-4 text-primary" />
                  Project Brief Files (Cloudinary)
                </h2>
                <Badge tone="slate">Authenticated</Badge>
              </div>
              {canManage && (
                <CloudinaryUploadZone
                  category="PROJECT_ATTACHMENT"
                  targetId={id}
                  multiple
                  compact
                  label="Attach project brief or starter files"
                  hint="PDF, DOCX, ZIP, or images up to 20 MB"
                  onUploaded={async () => {
                    toast('Project file uploaded!', 'success');
                    await attachmentsQuery.refetch();
                  }}
                  onError={(msg) => toast(msg, 'error')}
                />
              )}
              {(attachmentsQuery.data?.length ?? 0) === 0 ? (
                <p className="text-xs text-muted">No project files uploaded yet.</p>
              ) : (
                <div className="space-y-2">
                  {attachmentsQuery.data!.map((asset) => (
                    <div
                      key={asset.id}
                      className="rounded-xl bg-elevated p-3 flex items-center justify-between gap-2 text-xs"
                    >
                      <div className="min-w-0">
                        <div className="font-semibold truncate">{asset.originalFilename}</div>
                        <div className="text-[11px] text-muted">
                          {formatFileSize(asset.sizeBytes)} · {asset.uploaderName ?? 'Member'}
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              const { url } = await fetchAuthorizedAssetUrl(asset.id);
                              window.open(url, '_blank', 'noopener,noreferrer');
                            } catch (err) {
                              toast(err instanceof Error ? err.message : 'Cannot open file', 'error');
                            }
                          }}
                          className="h-7 px-2.5 rounded-lg border border-border bg-surface hover:border-primary/40 font-semibold inline-flex items-center gap-1"
                        >
                          Open <ExternalLink className="h-3 w-3" />
                        </button>
                        {user && (user.id === asset.uploaderId || canManage) && (
                          <button
                            type="button"
                            onClick={async () => {
                              await deleteStorageAsset(asset.id);
                              toast('Attachment removed.', 'info');
                              await attachmentsQuery.refetch();
                            }}
                            className="h-7 w-7 rounded-lg hover:bg-rose-500/10 text-muted hover:text-rose-500 inline-flex items-center justify-center"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="comfy-card p-5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="font-display font-bold text-base flex items-center gap-2">
                  <Lock className="h-4 w-4 text-primary" />
                  Team Submissions
                </h2>
                <Badge tone="cyan">Private to Team & Staff</Badge>
              </div>
              {user && (
                <CloudinaryUploadZone
                  category="PROJECT_SUBMISSION"
                  targetId={id}
                  multiple
                  compact
                  label="Upload team submission (ZIP, PDF, report)"
                  hint="Only your assigned project team & staff can view these files"
                  onUploaded={async () => {
                    toast('Submission uploaded!', 'success');
                    await submissionsQuery.refetch();
                  }}
                  onError={(msg) => toast(msg, 'error')}
                />
              )}
              {(submissionsQuery.data?.length ?? 0) === 0 ? (
                <p className="text-xs text-muted">No submissions uploaded yet.</p>
              ) : (
                <div className="space-y-2">
                  {submissionsQuery.data!.map((asset) => (
                    <div
                      key={asset.id}
                      className="rounded-xl bg-elevated p-3 flex items-center justify-between gap-2 text-xs"
                    >
                      <div className="min-w-0">
                        <div className="font-semibold truncate">{asset.originalFilename}</div>
                        <div className="text-[11px] text-muted">
                          {formatFileSize(asset.sizeBytes)} · by {asset.uploaderName ?? 'Student'}
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              const { url } = await fetchAuthorizedAssetUrl(asset.id);
                              window.open(url, '_blank', 'noopener,noreferrer');
                            } catch (err) {
                              toast(err instanceof Error ? err.message : 'Access denied', 'error');
                            }
                          }}
                          className="h-7 px-2.5 rounded-lg border border-border bg-surface hover:border-primary/40 font-semibold inline-flex items-center gap-1"
                        >
                          Open <ExternalLink className="h-3 w-3" />
                        </button>
                        {user && (user.id === asset.uploaderId || canManage) && (
                          <button
                            type="button"
                            onClick={async () => {
                              await deleteStorageAsset(asset.id);
                              toast('Submission removed.', 'info');
                              await submissionsQuery.refetch();
                            }}
                            className="h-7 w-7 rounded-lg hover:bg-rose-500/10 text-muted hover:text-rose-500 inline-flex items-center justify-center"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          <div className="lg:col-span-5 comfy-card p-5 space-y-3">
            <h2 className="font-display font-bold text-base flex items-center gap-2">
              <History className="h-4 w-4 text-primary" />
              Team Assignment History
            </h2>
            <div className="space-y-2 max-h-[420px] overflow-y-auto custom-scrollbar pr-1">
              {project.history.map((h) => (
                <div key={h.id} className="rounded-xl bg-elevated/60 p-3 text-xs space-y-0.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold">
                      {h.action.replace(/_/g, ' ')}
                      {h.member ? ` · ${h.member.displayName}` : ''}
                      {h.team ? ` (${h.team.name})` : ''}
                    </span>
                    <span className="text-[10px] text-muted">
                      {new Date(h.createdAt).toLocaleDateString()}
                    </span>
                  </div>
                  <div className="text-[11px] text-muted">by {h.actorName}</div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Team Builder Modal — Visibly Disables Students Already on Another Team in This Project */}
      <BottomSheet
        open={teamModalOpen}
        onClose={() => setTeamModalOpen(false)}
        size="lg"
        title={editingTeam ? `Edit ${editingTeam.name}` : 'Create Project Team'}
        subtitle={`Target size: ${project.teamSize} students. Students already assigned to another team in "${project.title}" are locked.`}
        footer={
          <div className="flex items-center justify-end gap-2.5">
            <button
              type="button"
              onClick={() => setTeamModalOpen(false)}
              className="h-10 px-4 rounded-full border border-border bg-surface hover:bg-elevated text-xs font-semibold"
            >
              Cancel
            </button>
            <button
              type="submit"
              form="team-builder-form"
              disabled={saveTeam.isPending}
              className="h-10 px-5 rounded-full bg-primary hover:bg-primary-hover text-white text-xs font-semibold"
            >
              {saveTeam.isPending ? 'Saving...' : editingTeam ? 'Save Team' : 'Create Team'}
            </button>
          </div>
        }
      >
        <form
          id="team-builder-form"
          onSubmit={(e) => {
            e.preventDefault();
            saveTeam.mutate();
          }}
          className="space-y-4"
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <FormField label="Team Name" required>
              <input
                required
                value={teamName}
                onChange={(e) => setTeamName(e.target.value)}
                placeholder="e.g. Team 01"
                className="w-full h-10 rounded-xl px-3 text-xs"
              />
            </FormField>
            <FormField label="Team Leader (optional)">
              <select
                value={leaderMemberId}
                onChange={(e) => setLeaderMemberId(e.target.value)}
                className="w-full h-10 rounded-xl px-3 text-xs"
              >
                <option value="">First selected member</option>
                {roster
                  .filter((s) => selectedMemberIds.includes(s.id))
                  .map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.displayName}
                    </option>
                  ))}
              </select>
            </FormField>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold">
                Select Students ({selectedMemberIds.length} selected · target {project.teamSize})
              </span>
              <span className="text-muted">1 team per student per project</span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-64 overflow-y-auto custom-scrollbar p-1">
              {roster.map((student) => {
                const lockedByOtherTeam = Boolean(
                  student.assignedTeamId && student.assignedTeamId !== editingTeam?.id,
                );
                const selected = selectedMemberIds.includes(student.id);
                return (
                  <button
                    key={student.id}
                    type="button"
                    disabled={lockedByOtherTeam}
                    onClick={() => {
                      setSelectedMemberIds((prev) =>
                        prev.includes(student.id)
                          ? prev.filter((x) => x !== student.id)
                          : [...prev, student.id],
                      );
                    }}
                    className={`rounded-xl border px-3 py-2 text-left text-xs flex items-center justify-between gap-2 transition-all ${
                      lockedByOtherTeam
                        ? 'opacity-45 cursor-not-allowed bg-canvas border-border'
                        : selected
                          ? 'border-primary bg-primary-soft text-primary font-semibold ring-1 ring-primary'
                          : 'border-border bg-surface hover:bg-elevated'
                    }`}
                  >
                    <span className="inline-flex items-center gap-2 min-w-0">
                      <AvatarGlyph avatarId={student.avatar} size="xs" />
                      <span className="truncate">{student.displayName}</span>
                    </span>
                    {lockedByOtherTeam ? (
                      <span className="text-[10px] font-mono text-muted shrink-0">
                        in {student.assignedTeamName}
                      </span>
                    ) : selected ? (
                      <Badge tone="blue">Selected</Badge>
                    ) : null}
                  </button>
                );
              })}
            </div>
          </div>

          <FormField label="Team Notes (optional)">
            <input
              value={teamNotes}
              onChange={(e) => setTeamNotes(e.target.value)}
              placeholder="Assigned focus or repository URL..."
              className="w-full h-10 rounded-xl px-3 text-xs"
            />
          </FormField>
        </form>
      </BottomSheet>

      {/* Assign Project Task Modal */}
      <BottomSheet
        open={taskModalOpen}
        onClose={() => setTaskModalOpen(false)}
        size="lg"
        title="Assign Project Task"
        subtitle="Creates a real task in the Tasks module and syncs its deadline to the calendar."
        footer={
          <div className="flex items-center justify-end gap-2.5">
            <button
              type="button"
              onClick={() => setTaskModalOpen(false)}
              className="h-10 px-4 rounded-full border border-border bg-surface hover:bg-elevated text-xs font-semibold"
            >
              Cancel
            </button>
            <button
              type="submit"
              form="project-task-form"
              disabled={createProjectTask.isPending}
              className="h-10 px-5 rounded-full bg-primary hover:bg-primary-hover text-white text-xs font-semibold"
            >
              {createProjectTask.isPending ? 'Assigning...' : 'Assign Task'}
            </button>
          </div>
        }
      >
        <form
          id="project-task-form"
          onSubmit={(e) => {
            e.preventDefault();
            createProjectTask.mutate();
          }}
          className="space-y-4"
        >
          <FormField label="Task Title" required>
            <input
              required
              value={taskTitle}
              onChange={(e) => setTaskTitle(e.target.value)}
              placeholder="e.g. Create a backup automation script"
              className="w-full h-11 rounded-xl px-3.5 text-sm"
            />
          </FormField>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <FormField label="Assigned Team">
              <select
                value={taskTeamId}
                onChange={(e) => setTaskTeamId(e.target.value)}
                className="w-full h-10 rounded-xl px-3 text-xs"
              >
                <option value="">All Teams (Project-wide)</option>
                {project.teams.map((tm) => (
                  <option key={tm.id} value={tm.id}>
                    {tm.name}
                  </option>
                ))}
              </select>
            </FormField>
            <FormField label="Priority">
              <select
                value={taskPriority}
                onChange={(e) => setTaskPriority(e.target.value)}
                className="w-full h-10 rounded-xl px-3 text-xs"
              >
                <option value="LOW">Low</option>
                <option value="MEDIUM">Medium</option>
                <option value="HIGH">High</option>
                <option value="URGENT">Urgent</option>
              </select>
            </FormField>
            <FormField label="Deadline">
              <input
                type="date"
                value={taskDueDate}
                onChange={(e) => setTaskDueDate(e.target.value)}
                className="w-full h-10 rounded-xl px-2.5 text-xs"
              />
            </FormField>
          </div>

          <FormField label="Instructions">
            <textarea
              rows={3}
              value={taskDesc}
              onChange={(e) => setTaskDesc(e.target.value)}
              placeholder="Technical specification, CLI flags, edge cases..."
              className="w-full rounded-xl p-3 text-xs"
            />
          </FormField>

          <FormField label="Completion Criteria">
            <input
              value={taskCriteria}
              onChange={(e) => setTaskCriteria(e.target.value)}
              placeholder="e.g. Passes shellcheck + includes systemd timer unit"
              className="w-full h-10 rounded-xl px-3 text-xs"
            />
          </FormField>
        </form>
      </BottomSheet>

      <BottomSheet
        open={editProjectOpen}
        onClose={() => setEditProjectOpen(false)}
        size="xl"
        title="Edit Project"
        subtitle="Update project metadata, team size, status, dates, or brief."
        footer={
          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => setEditProjectOpen(false)}
              className="h-9 px-4 rounded-full border border-border bg-surface text-xs font-semibold"
            >
              Cancel
            </button>
            <button
              type="submit"
              form="edit-project-form"
              disabled={editProject.isPending || !editTitle.trim()}
              className="h-9 px-5 rounded-full bg-primary text-white text-xs font-semibold disabled:opacity-60"
            >
              {editProject.isPending ? 'Saving...' : 'Save Project'}
            </button>
          </div>
        }
      >
        <form
          id="edit-project-form"
          onSubmit={(e) => {
            e.preventDefault();
            editProject.mutate();
          }}
          className="space-y-4"
        >
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
            <FormField label="Project Title" required>
              <input
                required
                value={editTitle}
                onChange={(e) => setEditTitle(e.target.value)}
                className="w-full h-10 rounded-xl px-3 text-sm"
              />
            </FormField>
            <FormField label="Course Name">
              <input
                value={editCourseName}
                onChange={(e) => setEditCourseName(e.target.value)}
                placeholder="e.g. Red Hat System Administration I"
                className="w-full h-10 rounded-xl px-3 text-sm"
              />
            </FormField>
          </div>

          <div className="grid grid-cols-2 md:grid-cols-4 gap-3.5">
            <FormField label="Status">
              <select
                value={editStatus}
                onChange={(e) => setEditStatus(e.target.value as typeof editStatus)}
                className="w-full h-10 rounded-xl px-3 text-xs"
              >
                <option value="PLANNING">Planning</option>
                <option value="ACTIVE">Active</option>
                <option value="IN_REVIEW">In Review</option>
                <option value="COMPLETED">Completed</option>
                <option value="ARCHIVED">Archived</option>
              </select>
            </FormField>
            <FormField label="Team Size">
              <input
                type="number"
                min={1}
                max={22}
                value={editTeamSize}
                onChange={(e) => setEditTeamSize(e.target.value)}
                className="w-full h-10 rounded-xl px-3 text-xs"
              />
            </FormField>
            <FormField label="Start Date">
              <input
                type="date"
                value={editStartDate}
                onChange={(e) => setEditStartDate(e.target.value)}
                className="w-full h-10 rounded-xl px-3 text-xs"
              />
            </FormField>
            <FormField label="Due Date">
              <input
                type="date"
                value={editDueDate}
                onChange={(e) => setEditDueDate(e.target.value)}
                className="w-full h-10 rounded-xl px-3 text-xs"
              />
            </FormField>
          </div>

          <FormField label="Description">
            <textarea
              rows={3}
              value={editDescription}
              onChange={(e) => setEditDescription(e.target.value)}
              className="w-full rounded-xl p-3 text-xs"
            />
          </FormField>
          <FormField label="Objectives">
            <textarea
              rows={2}
              value={editObjectives}
              onChange={(e) => setEditObjectives(e.target.value)}
              className="w-full rounded-xl p-3 text-xs"
            />
          </FormField>
          <FormField label="Instructions">
            <textarea
              rows={3}
              value={editInstructions}
              onChange={(e) => setEditInstructions(e.target.value)}
              className="w-full rounded-xl p-3 text-xs"
            />
          </FormField>
        </form>
      </BottomSheet>

      <ShareModal
        open={shareOpen}
        onClose={() => setShareOpen(false)}
        title={project.title}
        shareUrl={
          typeof window !== 'undefined'
            ? `${window.location.origin}/projects/${project.slug || project.id}`
            : `/projects/${project.slug || project.id}`
        }
        shareMessage={buildProjectShareMessage({
          title: project.title,
          courseName: project.courseName,
          dueDate: project.dueDate,
          timezone: project.timezone || 'Africa/Cairo',
          teamSize: project.teamSize,
          url:
            typeof window !== 'undefined'
              ? `${window.location.origin}/projects/${project.slug || project.id}`
              : `/projects/${project.slug || project.id}`,
        })}
        isPublicShared={Boolean(project.isPublicShared)}
        canManage={Boolean(canManage)}
        toast={toast}
        onTogglePublic={async (enabled) => {
          await apiFetch(`/projects/${project.id}/share`, {
            method: 'POST',
            json: { isPublicShared: enabled },
          });
          toast(enabled ? 'Public sharing enabled!' : 'Public sharing disabled.', 'success');
          await queryClient.invalidateQueries({ queryKey: ['project', id] });
        }}
        onRegenerateLink={async () => {
          await apiFetch(`/projects/${project.id}/share`, {
            method: 'POST',
            json: { isPublicShared: true, regenerateToken: true },
          });
          toast('Old share link revoked and new link generated!', 'success');
          await queryClient.invalidateQueries({ queryKey: ['project', id] });
        }}
      />
    </div>
  );
}
