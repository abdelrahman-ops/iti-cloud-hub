'use client';

import React, { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  AVATAR_PRESETS,
  FUNNY_TITLES,
  TECH_STACK_OPTIONS,
  type AuthUser,
} from '@cloudhub/shared';
import { Check, Copy, KeyRound, ShieldAlert, Sparkles, Users } from 'lucide-react';
import { apiFetch, ApiClientError } from '@/lib/api';
import { useApp } from '@/components/Providers';
import { BottomSheet } from '@/components/ui/BottomSheet';
import { Nimbus } from '@/components/mascot/Nimbus';
import { AvatarGlyph } from '@/components/ui/AvatarGlyph';

export function PersonaSheet() {
  const { isPersonaSheetOpen, closePersonaSheet, refreshAuth, toast } = useApp();
  const [tab, setTab] = useState<'create' | 'recover'>('create');

  // Create form state
  const [nickname, setNickname] = useState('');
  const [selectedRosterName, setSelectedRosterName] = useState('');
  const [rosterSearch, setRosterSearch] = useState('');
  const [avatar, setAvatar] = useState('penguin');
  const [title, setTitle] = useState<string>(FUNNY_TITLES[0]);
  const [favoriteTech, setFavoriteTech] = useState('Linux');
  const [bio, setBio] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const rosterQuery = useQuery({
    queryKey: ['rotation', 'roster'],
    queryFn: () =>
      apiFetch<{ members: Array<{ id: string; displayName: string; isActive: boolean }> }>(
        '/rotation/roster',
      ),
    enabled: isPersonaSheetOpen && tab === 'create',
  });

  const filteredRoster = useMemo(() => {
    const q = rosterSearch.trim().toLowerCase();
    return (rosterQuery.data?.members ?? []).filter(
      (m) => m.isActive && (!q || m.displayName.toLowerCase().includes(q)),
    );
  }, [rosterQuery.data, rosterSearch]);

  // Recovery code display after creation
  const [createdRecoveryCode, setCreatedRecoveryCode] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  // Restore form state
  const [recoverNick, setRecoverNick] = useState('');
  const [recoverCode, setRecoverCode] = useState('');

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const res = await apiFetch<{ user: AuthUser; recoveryCode: string }>('/auth/persona', {
        method: 'POST',
        json: {
          nickname: nickname.trim(),
          avatar,
          title,
          favoriteTech: favoriteTech || null,
          bio: bio.trim() || null,
          isPublic: true,
        },
      });
      setCreatedRecoveryCode(res.recoveryCode);
      await refreshAuth();
      toast(`Welcome aboard, ${res.user.nickname}!`, 'success');
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Could not create persona.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleRecover(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const res = await apiFetch<{ user: AuthUser }>('/auth/recover', {
        method: 'POST',
        json: {
          nickname: recoverNick.trim(),
          recoveryCode: recoverCode.trim(),
        },
      });
      await refreshAuth();
      toast(`Welcome back, ${res.user.nickname}!`, 'success');
      handleClose();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Invalid recovery credentials.');
    } finally {
      setSubmitting(false);
    }
  }

  function handleClose() {
    setCreatedRecoveryCode(null);
    setError(null);
    closePersonaSheet();
  }

  async function copyCode() {
    if (!createdRecoveryCode) return;
    await navigator.clipboard.writeText(createdRecoveryCode);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  return (
    <BottomSheet
      open={isPersonaSheetOpen}
      onClose={handleClose}
      title={createdRecoveryCode ? 'Save Your Recovery Code' : 'Your CloudHub Persona'}
      subtitle={
        createdRecoveryCode
          ? 'Keep this code somewhere safe to restore your progress on another device.'
          : 'No email or password needed — just pick your developer identity.'
      }
    >
      {createdRecoveryCode ? (
        <div className="space-y-4">
          <div className="flex items-center gap-3 rounded-2xl bg-emerald-500/10 border border-emerald-500/30 p-4">
            <Nimbus mood="celebrate" size={48} className="shrink-0" />
            <div className="text-sm">
              <p className="font-semibold text-emerald-700 dark:text-emerald-300">Persona created!</p>
              <p className="text-xs text-muted mt-0.5">
                Your session is stored securely in an HttpOnly cookie.
              </p>
            </div>
          </div>

          <div className="rounded-xl bg-canvas border border-border p-3.5 flex items-center justify-between gap-2">
            <code className="font-mono text-sm font-semibold text-accent tracking-wider break-all">
              {createdRecoveryCode}
            </code>
            <button
              type="button"
              onClick={copyCode}
              className="h-9 px-3 rounded-lg bg-elevated hover:bg-primary/20 text-xs font-medium text-foreground inline-flex items-center gap-1.5 shrink-0"
            >
              {copied ? <Check className="h-4 w-4 text-emerald-400" /> : <Copy className="h-4 w-4" />}
              {copied ? 'Copied' : 'Copy'}
            </button>
          </div>

          <div className="rounded-xl bg-amber-500/10 border border-amber-500/25 p-3 flex gap-2.5 text-xs text-amber-800 dark:text-amber-200">
            <ShieldAlert className="h-4 w-4 text-amber-400 shrink-0 mt-0.5" />
            <span>
              Clearing browser cookies or switching phones will require this recovery code to
              reconnect to your personal problem progress and bookmarks.
            </span>
          </div>

          <button
            type="button"
            onClick={handleClose}
            className="w-full h-11 rounded-xl bg-primary hover:bg-primary-hover text-white font-semibold text-sm transition-colors"
          >
            Done, take me in
          </button>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-canvas border border-border">
            <button
              type="button"
              onClick={() => {
                setTab('create');
                setError(null);
              }}
              className={`h-9 rounded-lg text-xs font-semibold transition-colors ${
                tab === 'create' ? 'bg-primary text-white' : 'text-muted hover:text-foreground'
              }`}
            >
              Create Persona
            </button>
            <button
              type="button"
              onClick={() => {
                setTab('recover');
                setError(null);
              }}
              className={`h-9 rounded-lg text-xs font-semibold transition-colors ${
                tab === 'recover' ? 'bg-primary text-white' : 'text-muted hover:text-foreground'
              }`}
            >
              Restore with Code
            </button>
          </div>

          {error ? (
            <div className="rounded-xl bg-rose-500/10 border border-rose-500/30 px-3.5 py-2.5 text-xs text-rose-700 dark:text-rose-300">
              {error}
            </div>
          ) : null}

          {tab === 'create' ? (
            <form onSubmit={handleCreate} className="space-y-4">
              {/* Optional Roster Identity Picker (synced from official Problem-Solving Sheet) */}
              {(rosterQuery.data?.members.length ?? 0) > 0 && (
                <div className="space-y-2 rounded-2xl border border-border bg-elevated p-3.5">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
                    <Users className="h-3.5 w-3.5 text-primary" />
                    Link your ITI roster identity (optional)
                  </div>
                  <input
                    type="search"
                    value={rosterSearch}
                    onChange={(e) => setRosterSearch(e.target.value)}
                    placeholder="Search your name from the sheet..."
                    className="w-full h-9 rounded-xl px-3 text-xs"
                  />
                  <div className="flex flex-wrap gap-1.5 max-h-24 overflow-y-auto">
                    {filteredRoster.map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => {
                          setSelectedRosterName(m.displayName);
                          if (!nickname.trim()) {
                            setNickname(
                              m.displayName
                                .replace(/[^a-zA-Z0-9]+/g, '_')
                                .replace(/^_+|_+$/g, '')
                                .slice(0, 24),
                            );
                          }
                        }}
                        className={`px-2.5 py-1 rounded-full text-[11px] font-medium border transition-colors ${
                          selectedRosterName === m.displayName
                            ? 'bg-primary text-white border-primary'
                            : 'bg-surface border-border text-foreground hover:border-primary/50'
                        }`}
                      >
                        {m.displayName}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <div>
                <label className="block text-xs font-medium text-muted mb-1.5">
                  Nickname <span className="text-rose-400">*</span>
                </label>
                <input
                  type="text"
                  required
                  minLength={2}
                  maxLength={28}
                  placeholder="e.g. sudo_penguin or 404Coffee"
                  value={nickname}
                  onChange={(e) => setNickname(e.target.value)}
                  className="w-full h-11 rounded-xl bg-canvas border border-border px-3.5 text-sm text-foreground placeholder:text-muted/60 focus:outline-none focus:border-primary"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-muted mb-1.5">Pick an Avatar</label>
                <div className="grid grid-cols-4 gap-2">
                  {AVATAR_PRESETS.map((preset) => (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => setAvatar(preset.id)}
                      className={`h-12 rounded-xl border flex flex-col items-center justify-center transition-all ${
                        avatar === preset.id
                          ? 'border-primary bg-primary/15 ring-1 ring-primary'
                          : 'border-border bg-canvas hover:bg-elevated'
                      }`}
                      title={preset.label}
                      aria-label={preset.label}
                      aria-pressed={avatar === preset.id}
                    >
                      <AvatarGlyph avatarId={preset.id} size="sm" />
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-muted mb-1.5">Track Title</label>
                  <select
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    className="w-full h-11 rounded-xl bg-canvas border border-border px-3 text-sm text-foreground focus:outline-none focus:border-primary"
                  >
                    {FUNNY_TITLES.map((t) => (
                      <option key={t} value={t}>
                        {t}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-muted mb-1.5">
                    Favorite Tech
                  </label>
                  <select
                    value={favoriteTech}
                    onChange={(e) => setFavoriteTech(e.target.value)}
                    className="w-full h-11 rounded-xl bg-canvas border border-border px-3 text-sm text-foreground focus:outline-none focus:border-primary"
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
                <label className="block text-xs font-medium text-muted mb-1.5">
                  Short Bio (optional)
                </label>
                <input
                  type="text"
                  maxLength={240}
                  placeholder="Debugging containers one coffee at a time..."
                  value={bio}
                  onChange={(e) => setBio(e.target.value)}
                  className="w-full h-11 rounded-xl bg-canvas border border-border px-3.5 text-sm text-foreground placeholder:text-muted/60 focus:outline-none focus:border-primary"
                />
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="w-full h-11 rounded-xl bg-primary hover:bg-primary-hover disabled:opacity-60 text-white font-semibold text-sm inline-flex items-center justify-center gap-2 transition-colors"
              >
                <Sparkles className="h-4 w-4" />
                {submitting ? 'Creating persona...' : 'Launch My Persona'}
              </button>
            </form>
          ) : (
            <form onSubmit={handleRecover} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-muted mb-1.5">Nickname</label>
                <input
                  type="text"
                  required
                  placeholder="Your existing nickname"
                  value={recoverNick}
                  onChange={(e) => setRecoverNick(e.target.value)}
                  className="w-full h-11 rounded-xl bg-canvas border border-border px-3.5 text-sm text-foreground focus:outline-none focus:border-primary"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-muted mb-1.5">
                  Recovery Code
                </label>
                <input
                  type="text"
                  required
                  placeholder="CLOUD-XXXXXX-XXXXXX-XXXXXX"
                  value={recoverCode}
                  onChange={(e) => setRecoverCode(e.target.value)}
                  className="w-full h-11 rounded-xl bg-canvas border border-border px-3.5 font-mono text-sm text-foreground focus:outline-none focus:border-primary"
                />
              </div>
              <button
                type="submit"
                disabled={submitting}
                className="w-full h-11 rounded-xl bg-primary hover:bg-primary-hover disabled:opacity-60 text-white font-semibold text-sm inline-flex items-center justify-center gap-2 transition-colors"
              >
                <KeyRound className="h-4 w-4" />
                {submitting ? 'Restoring...' : 'Restore Persona'}
              </button>
            </form>
          )}
        </div>
      )}
    </BottomSheet>
  );
}
