'use client';

import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertCircle, CheckCircle, Play, RefreshCw, Shield, Users } from 'lucide-react';
import { apiFetch } from '@/lib/api';
import { useApp } from '@/components/Providers';
import { Badge, Skeleton } from '@/components/ui/Badge';

interface IntegrationStatus {
  googleAuth: { mode: string; configured: boolean; reason: string | null };
  allowFixtureSync: boolean;
  integrations: Array<{
    id: string;
    key: string;
    type: string;
    name: string;
    sourceId: string;
    sheetName: string | null;
    lastSyncAt: string | null;
    lastSuccessAt: string | null;
    lastStatus: string;
    lastError: string | null;
    hasSourceId: boolean;
  }>;
}

interface SyncRunItem {
  id: string;
  trigger: string;
  status: string;
  startedAt: string;
  itemsProcessed: number;
  itemsAdded: number;
  itemsUpdated: number;
  itemsRemoved: number;
  errorMessage: string | null;
  integration: { key: string; name: string };
}

interface AdminUserItem {
  id: string;
  nickname: string;
  avatar: string;
  title: string;
  role: string;
  createdAt: string;
}

export default function AdminSyncPage() {
  const { user, toast } = useApp();
  const queryClient = useQueryClient();
  const [roleDrafts, setRoleDrafts] = useState<Record<string, string>>({});

  const isStaff =
    user &&
    ['ADMIN', 'SUPERVISOR', 'TRACK_LEADER', 'MODERATOR'].includes(user.role);
  const isAdmin = user?.role === 'ADMIN';

  const statusQuery = useQuery({
    queryKey: ['integrations', 'status'],
    queryFn: () => apiFetch<IntegrationStatus>('/integrations/status'),
  });

  const runsQuery = useQuery({
    queryKey: ['integrations', 'runs'],
    queryFn: () => apiFetch<{ runs: SyncRunItem[] }>('/integrations/runs'),
    enabled: Boolean(isStaff),
  });

  const usersQuery = useQuery({
    queryKey: ['admin', 'users'],
    queryFn: () => apiFetch<{ users: AdminUserItem[] }>('/admin/users'),
    enabled: Boolean(isAdmin),
  });

  const updateUserRole = useMutation({
    mutationFn: ({ userId, role }: { userId: string; role: string }) =>
      apiFetch(`/admin/users/${userId}/role`, { method: 'PATCH', json: { role } }),
    onSuccess: async () => {
      toast('User role updated!', 'success');
      await queryClient.invalidateQueries({ queryKey: ['admin', 'users'] });
    },
    onError: (err: Error) => toast(err.message, 'error'),
  });

  const triggerSync = useMutation({
    mutationFn: ({ key, mode }: { key: string; mode?: string }) =>
      apiFetch<{ outcome: { message: string } }>(
        `/integrations/sync/${key}${mode ? `?mode=${mode}` : ''}`,
        { method: 'POST' },
      ),
    onSuccess: async (res) => {
      toast(res.outcome.message, 'success');
      await queryClient.invalidateQueries({ queryKey: ['integrations'] });
      await queryClient.invalidateQueries({ queryKey: ['schedule'] });
      await queryClient.invalidateQueries({ queryKey: ['problems'] });
      await queryClient.invalidateQueries({ queryKey: ['resources'] });
    },
    onError: (err: Error) => toast(err.message, 'error'),
  });

  if (!isStaff) {
    return (
      <div className="rounded-2xl border border-border bg-surface p-8 text-center space-y-2">
        <Shield className="h-8 w-8 text-rose-400 mx-auto" />
        <h1 className="text-base font-bold">Staff Access Required</h1>
        <p className="text-xs text-muted">
          Only Moderators and Admins can manage Google synchronization and moderation queues.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-bold tracking-tight flex items-center gap-2">
          <RefreshCw className="h-5 w-5 text-primary" />
          Google Sync & Admin Console
        </h1>
        <p className="text-xs text-muted mt-0.5">
          Monitor Google Sheets & Drive integrations, trigger syncs, and inspect run logs
        </p>
      </div>

      {statusQuery.isLoading ? (
        <Skeleton className="h-40 w-full" />
      ) : (
        <>
          <div
            className={`rounded-2xl border p-4 flex items-start gap-3 ${
              statusQuery.data?.googleAuth.configured
                ? 'border-emerald-500/30 bg-emerald-500/10'
                : 'border-amber-500/30 bg-amber-500/10'
            }`}
          >
            {statusQuery.data?.googleAuth.configured ? (
              <CheckCircle className="h-5 w-5 text-emerald-400 shrink-0 mt-0.5" />
            ) : (
              <AlertCircle className="h-5 w-5 text-amber-400 shrink-0 mt-0.5" />
            )}
            <div className="text-xs space-y-1">
              <div className="font-semibold">
                Google Auth Mode: {statusQuery.data?.googleAuth.mode} (
                {statusQuery.data?.googleAuth.configured ? 'Configured' : 'Awaiting Credentials'})
              </div>
              {statusQuery.data?.googleAuth.reason && (
                <p className="text-muted">{statusQuery.data.googleAuth.reason}</p>
              )}
            </div>
          </div>

          <div className="space-y-3">
            {statusQuery.data?.integrations.map((integ) => (
              <div
                key={integ.id}
                className="rounded-2xl border border-border bg-surface p-4 space-y-3"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <div className="text-sm font-semibold">{integ.name}</div>
                    <div className="text-[11px] font-mono text-muted mt-0.5">
                      key: {integ.key} · source: {integ.sourceId}
                    </div>
                  </div>
                  <Badge
                    tone={
                      integ.lastStatus === 'SUCCESS'
                        ? 'emerald'
                        : integ.lastStatus === 'AWAITING_CREDENTIALS'
                          ? 'amber'
                          : 'rose'
                    }
                  >
                    {integ.lastStatus}
                  </Badge>
                </div>

                {integ.lastError && (
                  <p className="text-xs text-amber-300/90 bg-canvas rounded-xl p-2.5 border border-border">
                    {integ.lastError}
                  </p>
                )}

                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={triggerSync.isPending}
                    onClick={() => triggerSync.mutate({ key: integ.key })}
                    className="h-9 px-3 rounded-xl bg-primary text-white text-xs font-semibold inline-flex items-center gap-1.5"
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                    Sync Live Now
                  </button>
                  {statusQuery.data?.allowFixtureSync && (
                    <button
                      type="button"
                      disabled={triggerSync.isPending}
                      onClick={() => triggerSync.mutate({ key: integ.key, mode: 'fixture_v2' })}
                      className="h-9 px-3 rounded-xl border border-border bg-elevated text-xs font-medium inline-flex items-center gap-1.5"
                    >
                      <Play className="h-3.5 w-3.5 text-accent" />
                      Simulate V2 Update
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </>
      )}

      <section className="rounded-2xl border border-border bg-surface p-4 space-y-3">
        <h2 className="text-sm font-semibold">Recent Sync Runs</h2>
        {runsQuery.isLoading ? (
          <Skeleton className="h-28 w-full" />
        ) : (
          <div className="space-y-2">
            {runsQuery.data?.runs.map((r) => (
              <div
                key={r.id}
                className="rounded-xl bg-canvas border border-border p-3 flex flex-wrap items-center justify-between gap-2 text-xs"
              >
                <div>
                  <span className="font-semibold">{r.integration.name}</span>
                  <div className="text-[11px] text-muted mt-0.5">
                    {r.trigger} · processed {r.itemsProcessed} (+{r.itemsAdded} / ~{r.itemsUpdated} / -
                    {r.itemsRemoved})
                  </div>
                  {r.errorMessage && <div className="text-[11px] text-rose-400 mt-0.5">{r.errorMessage}</div>}
                </div>
                <Badge
                  tone={
                    r.status === 'SUCCESS'
                      ? 'emerald'
                      : r.status === 'AWAITING_CREDENTIALS'
                        ? 'amber'
                        : 'rose'
                  }
                >
                  {r.status}
                </Badge>
              </div>
            ))}
          </div>
        )}
      </section>

      {isAdmin && (
        <section className="rounded-2xl border border-border bg-surface p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-semibold flex items-center gap-2">
              <Users className="h-4 w-4 text-primary" />
              User &amp; Role Management (Admin)
            </h2>
            <Badge tone="blue">{usersQuery.data?.users.length ?? 0} users</Badge>
          </div>
          <p className="text-[11px] text-muted">
            Assign <strong>SUPERVISOR</strong> (e.g. Ahmed Maher), <strong>TRACK_LEADER</strong> (e.g. Mahmoud), <strong>COURSE_INSTRUCTOR</strong>, or <strong>ADMIN</strong> to registered personas.
          </p>
          {usersQuery.isLoading ? (
            <Skeleton className="h-28 w-full" />
          ) : (
            <div className="space-y-2">
              {(usersQuery.data?.users ?? []).map((u) => {
                const selectedRole = roleDrafts[u.id] ?? u.role;
                return (
                  <div
                    key={u.id}
                    className="rounded-xl bg-canvas border border-border p-3 flex flex-wrap items-center justify-between gap-2 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="font-semibold truncate">{u.nickname}</div>
                      <div className="text-[11px] text-muted">{u.title}</div>
                    </div>
                    <div className="flex items-center gap-2">
                      <select
                        value={selectedRole}
                        onChange={(e) =>
                          setRoleDrafts((prev) => ({ ...prev, [u.id]: e.target.value }))
                        }
                        className="h-8 rounded-lg border border-border bg-surface px-2 text-xs"
                      >
                        <option value="MEMBER">MEMBER</option>
                        <option value="COURSE_INSTRUCTOR">COURSE_INSTRUCTOR</option>
                        <option value="MODERATOR">MODERATOR</option>
                        <option value="TRACK_LEADER">TRACK_LEADER</option>
                        <option value="SUPERVISOR">SUPERVISOR</option>
                        <option value="ADMIN">ADMIN</option>
                      </select>
                      <button
                        type="button"
                        disabled={selectedRole === u.role || updateUserRole.isPending}
                        onClick={() => updateUserRole.mutate({ userId: u.id, role: selectedRole })}
                        className="h-8 px-3 rounded-lg bg-primary text-white text-xs font-semibold disabled:opacity-40"
                      >
                        Save
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}
    </div>
  );
}
