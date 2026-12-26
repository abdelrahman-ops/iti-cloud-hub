'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Award, Bookmark, LogOut, Save, ShieldCheck, User } from 'lucide-react';
import { FUNNY_TITLES, TECH_STACK_OPTIONS } from '@cloudhub/shared';
import { apiFetch } from '@/lib/api';
import { useApp } from '@/components/Providers';
import { Badge, Skeleton } from '@/components/ui/Badge';
import { AvatarGlyph } from '@/components/ui/AvatarGlyph';
import { CloudinaryUploadZone } from '@/components/ui/CloudinaryUploadZone';

interface ProfileStats {
  progress: Record<string, number>;
  bookmarksCount: number;
  contributionsCount: number;
  achievements: Array<{ code: string; title: string; description: string; emoji: string }>;
  savedResources: Array<{ id: string; title: string; subject: string; fileCategory: string }>;
}

export default function ProfilePage() {
  const { user, openPersonaSheet, refreshAuth, toast } = useApp();
  const queryClient = useQueryClient();

  const [title, setTitle] = useState('');
  const [favoriteTech, setFavoriteTech] = useState('');
  const [bio, setBio] = useState('');
  const [isPublic, setIsPublic] = useState(true);
  const [bootstrapSecret, setBootstrapSecret] = useState('');
  const [bootstrapRole, setBootstrapRole] = useState<'ADMIN' | 'SUPERVISOR' | 'TRACK_LEADER' | 'MODERATOR'>('ADMIN');

  useEffect(() => {
    if (user) {
      setTitle(user.title);
      setFavoriteTech(user.favoriteTech ?? 'Linux');
      setBio(user.bio ?? '');
      setIsPublic(user.isPublic);
    }
  }, [user]);

  const statsQuery = useQuery({
    queryKey: ['users', 'me', 'stats'],
    queryFn: () => apiFetch<ProfileStats>('/users/me/stats'),
    enabled: Boolean(user),
  });

  const saveProfile = useMutation({
    mutationFn: () =>
      apiFetch('/users/me', {
        method: 'PATCH',
        json: { title, favoriteTech: favoriteTech || null, bio: bio || null, isPublic },
      }),
    onSuccess: async () => {
      toast('Profile updated!', 'success');
      await refreshAuth();
    },
    onError: (err: Error) => toast(err.message, 'error'),
  });

  const logout = useMutation({
    mutationFn: () => apiFetch('/auth/logout', { method: 'POST' }),
    onSuccess: async () => {
      await refreshAuth();
      await queryClient.clear();
      toast('Signed out of this browser.', 'info');
    },
  });

  const elevateRole = useMutation({
    mutationFn: () =>
      apiFetch('/auth/elevate', {
        method: 'POST',
        json: { secret: bootstrapSecret.trim(), role: bootstrapRole },
      }),
    onSuccess: async () => {
      setBootstrapSecret('');
      toast(`Role activated: ${bootstrapRole}!`, 'success');
      await refreshAuth();
    },
    onError: (err: Error) => toast(err.message, 'error'),
  });

  if (!user) {
    return (
      <div className="rounded-2xl border border-border bg-surface p-8 text-center space-y-3">
        <User className="h-10 w-10 text-primary mx-auto" />
        <h1 className="text-lg font-bold">No Active Persona</h1>
        <p className="text-xs text-muted max-w-sm mx-auto">
          Create a friendly developer persona or restore an existing one with your recovery code.
        </p>
        <button
          type="button"
          onClick={openPersonaSheet}
          className="h-10 px-4 rounded-xl bg-primary text-white text-sm font-semibold"
        >
          Create or Restore Persona
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <section className="rounded-2xl border border-border bg-surface p-5 flex items-center justify-between gap-4">
        <div className="flex items-center gap-3.5 min-w-0">
          <div className="shrink-0">
            <AvatarGlyph avatarId={user.avatar} avatarUrl={user.avatarUrl} size="lg" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h1 className="text-xl font-bold truncate">{user.nickname}</h1>
              <Badge tone={user.role === 'ADMIN' ? 'rose' : user.role === 'MODERATOR' ? 'cyan' : 'blue'}>
                {user.role}
              </Badge>
            </div>
            <p className="text-xs text-muted mt-0.5">{user.title}</p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => logout.mutate()}
          className="h-9 px-3 rounded-xl border border-border hover:bg-elevated text-xs font-medium inline-flex items-center gap-1.5 shrink-0"
        >
          <LogOut className="h-3.5 w-3.5" />
          Sign Out
        </button>
      </section>

      {statsQuery.isLoading ? (
        <Skeleton className="h-32 w-full" />
      ) : (
        <>
          <section className="grid grid-cols-3 gap-2.5">
            <div className="rounded-2xl border border-border bg-surface p-3.5 text-center">
              <div className="text-xl font-bold text-emerald-400">
                {(statsQuery.data?.progress.SOLVED ?? 0) + (statsQuery.data?.progress.REVIEWED ?? 0)}
              </div>
              <div className="text-[11px] text-muted">Problems Solved</div>
            </div>
            <div className="rounded-2xl border border-border bg-surface p-3.5 text-center">
              <div className="text-xl font-bold text-primary">
                {statsQuery.data?.bookmarksCount ?? 0}
              </div>
              <div className="text-[11px] text-muted">Saved Materials</div>
            </div>
            <div className="rounded-2xl border border-border bg-surface p-3.5 text-center">
              <div className="text-xl font-bold text-accent">
                {statsQuery.data?.contributionsCount ?? 0}
              </div>
              <div className="text-[11px] text-muted">Contributions</div>
            </div>
          </section>

          <section className="rounded-2xl border border-border bg-surface p-4 space-y-3">
            <h2 className="text-sm font-semibold flex items-center gap-2">
              <Award className="h-4 w-4 text-amber-400" />
              Achievements
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {statsQuery.data?.achievements.map((a) => (
                <div
                  key={a.code}
                  className="rounded-xl bg-canvas border border-border p-3 flex items-center gap-3"
                >
                  <div className="h-9 w-9 rounded-xl bg-amber-500/15 text-amber-500 flex items-center justify-center shrink-0">
                    <Award className="h-4 w-4" />
                  </div>
                  <div>
                    <div className="text-xs font-semibold">{a.title}</div>
                    <div className="text-[11px] text-muted">{a.description}</div>
                  </div>
                </div>
              ))}
            </div>
          </section>

          {(statsQuery.data?.savedResources.length ?? 0) > 0 && (
            <section className="rounded-2xl border border-border bg-surface p-4 space-y-2.5">
              <h2 className="text-sm font-semibold flex items-center gap-2">
                <Bookmark className="h-4 w-4 text-primary" />
                Saved Materials
              </h2>
              {statsQuery.data?.savedResources.map((r) => (
                <Link
                  key={r.id}
                  href="/resources"
                  className="block rounded-xl bg-canvas border border-border px-3 py-2 text-xs font-medium hover:border-primary/40"
                >
                  {r.title} <span className="text-muted">({r.subject})</span>
                </Link>
              ))}
            </section>
          )}
        </>
      )}

      <section className="rounded-2xl border border-border bg-surface p-4 space-y-3">
        <h2 className="text-sm font-semibold">Profile Picture (Cloudinary)</h2>
        <div className="flex items-center gap-3">
          <AvatarGlyph avatarId={user.avatar} avatarUrl={user.avatarUrl} size="lg" />
          <div className="flex-1 min-w-0">
            <CloudinaryUploadZone
              category="PROFILE_AVATAR"
              targetId={user.id}
              accept="image/png,image/jpeg,image/webp,image/gif"
              label="Upload a custom avatar image"
              hint="PNG, JPG, WebP, or GIF up to 5 MB"
              compact
              onUploaded={async () => {
                toast('Avatar updated!', 'success');
                await refreshAuth();
              }}
              onError={(msg) => toast(msg, 'error')}
            />
          </div>
        </div>
        {user.avatarUrl && (
          <button
            type="button"
            onClick={async () => {
              await apiFetch('/users/me', {
                method: 'PATCH',
                json: { avatarUrl: null, avatarAssetId: null },
              });
              toast('Reverted to glyph avatar.', 'info');
              await refreshAuth();
            }}
            className="text-xs font-medium text-muted hover:text-foreground underline"
          >
            Remove custom photo & use icon glyph
          </button>
        )}
      </section>

      <section className="rounded-2xl border border-border bg-surface p-4 space-y-3">
        <h2 className="text-sm font-semibold">Edit Persona Settings</h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs text-muted mb-1">Track Title</label>
            <select
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="w-full h-10 rounded-xl bg-canvas border border-border px-3 text-xs"
            >
              {FUNNY_TITLES.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs text-muted mb-1">Favorite Tech</label>
            <select
              value={favoriteTech}
              onChange={(e) => setFavoriteTech(e.target.value)}
              className="w-full h-10 rounded-xl bg-canvas border border-border px-3 text-xs"
            >
              {TECH_STACK_OPTIONS.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
          </div>
        </div>
        <div>
          <label className="block text-xs text-muted mb-1">Bio</label>
          <input
            value={bio}
            onChange={(e) => setBio(e.target.value)}
            className="w-full h-10 rounded-xl bg-canvas border border-border px-3 text-xs"
          />
        </div>
        <label className="flex items-center gap-2 text-xs text-muted">
          <input
            type="checkbox"
            checked={isPublic}
            onChange={(e) => setIsPublic(e.target.checked)}
            className="rounded"
          />
          Allow cohort members to view my public profile (personal problem notes remain private)
        </label>
        <button
          type="button"
          onClick={() => saveProfile.mutate()}
          disabled={saveProfile.isPending}
          className="h-10 px-4 rounded-xl bg-primary text-white text-xs font-semibold inline-flex items-center gap-1.5"
        >
          <Save className="h-3.5 w-3.5" />
          Save Changes
        </button>
      </section>

      <section className="rounded-2xl border border-border bg-surface p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-sm font-semibold flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 text-primary" />
            Admin &amp; Staff Role Activation
          </h2>
          {user.role === 'ADMIN' && (
            <Link
              href="/admin/sync"
              className="text-xs font-semibold text-primary hover:underline"
            >
              Open Admin &amp; Role Console →
            </Link>
          )}
        </div>
        <p className="text-[11px] text-muted">
          Enter your server <code className="font-mono">ADMIN_BOOTSTRAP_SECRET</code> to activate Admin or Staff permissions on this persona. Once Admin, manage Mahmoud and Ahmed Maher&apos;s roles from the Admin Console.
        </p>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
          <input
            type="password"
            value={bootstrapSecret}
            onChange={(e) => setBootstrapSecret(e.target.value)}
            placeholder="Bootstrap secret..."
            className="sm:col-span-2 h-10 rounded-xl bg-canvas border border-border px-3 text-xs"
          />
          <select
            value={bootstrapRole}
            onChange={(e) =>
              setBootstrapRole(e.target.value as 'ADMIN' | 'SUPERVISOR' | 'TRACK_LEADER' | 'MODERATOR')
            }
            className="h-10 rounded-xl bg-canvas border border-border px-3 text-xs"
          >
            <option value="ADMIN">ADMIN</option>
            <option value="SUPERVISOR">SUPERVISOR</option>
            <option value="TRACK_LEADER">TRACK_LEADER</option>
            <option value="MODERATOR">MODERATOR</option>
          </select>
        </div>
        <button
          type="button"
          disabled={!bootstrapSecret.trim() || elevateRole.isPending}
          onClick={() => elevateRole.mutate()}
          className="h-9 px-4 rounded-xl border border-primary/40 bg-primary/10 text-primary hover:bg-primary hover:text-white text-xs font-semibold transition-colors disabled:opacity-50"
        >
          {elevateRole.isPending ? 'Verifying...' : 'Activate Role'}
        </button>
      </section>
    </div>
  );
}
