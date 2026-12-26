'use client';

import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Bookmark,
  ExternalLink,
  FileText,
  Flag,
  FolderGit2,
  Maximize2,
  Search,
  ShieldAlert,
  Trash2,
  X,
} from 'lucide-react';
import { OFFICIAL_ITI_LINKS } from '@cloudhub/shared';
import { apiFetch } from '@/lib/api';
import {
  deleteStorageAsset,
  fetchAuthorizedAssetUrl,
  formatFileSize,
  listStorageAssets,
} from '@/lib/cloudinaryUpload';
import { useApp } from '@/components/Providers';
import { Badge, Skeleton } from '@/components/ui/Badge';
import { CloudinaryUploadZone } from '@/components/ui/CloudinaryUploadZone';

interface ResourceItem {
  id: string;
  title: string;
  description: string | null;
  fileCategory: string;
  subject: string;
  folderPath: string | null;
  contributor: string | null;
  webViewLink: string;
  embedUrl: string | null;
  embedStatus: 'EMBEDDABLE' | 'RESTRICTED' | 'UNSUPPORTED' | 'MISSING' | 'UNKNOWN';
  embedHint: string | null;
  driveModifiedAt: string | null;
  isBookmarked: boolean;
}

export default function ResourcesPage() {
  const { user, openPersonaSheet, toast } = useApp();
  const queryClient = useQueryClient();
  const [viewMode, setViewMode] = useState<'drive_embed' | 'library'>('drive_embed');
  const [search, setSearch] = useState('');
  const [subject, setSubject] = useState('ALL');
  const [onlyBookmarked, setOnlyBookmarked] = useState(false);
  const [viewerResource, setViewerResource] = useState<ResourceItem | null>(null);

  const uploadedMaterialsQuery = useQuery({
    queryKey: ['storage', 'LEARNING_MATERIAL'],
    queryFn: () => listStorageAssets({ category: 'LEARNING_MATERIAL' }),
    enabled: Boolean(user),
  });

  const query = useQuery({
    queryKey: ['resources', subject, search, onlyBookmarked],
    queryFn: () => {
      const params = new URLSearchParams();
      if (subject !== 'ALL') params.set('subject', subject);
      if (search.trim()) params.set('search', search.trim());
      if (onlyBookmarked) params.set('bookmarked', 'true');
      return apiFetch<{ resources: ResourceItem[]; subjects: string[] }>(
        `/resources?${params.toString()}`,
      );
    },
  });

  const toggleBookmark = useMutation({
    mutationFn: (r: ResourceItem) =>
      apiFetch(`/bookmarks/${r.id}`, { method: r.isBookmarked ? 'DELETE' : 'POST' }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['resources'] });
    },
  });

  const reportBroken = useMutation({
    mutationFn: (id: string) => apiFetch(`/resources/${id}/report-broken`, { method: 'POST' }),
    onSuccess: () => toast('Reported broken link to moderators.', 'info'),
  });

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div className="space-y-1">
          <div className="kicker">{'// knowledge_library'}</div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight">
            Complete ITI Drive
          </h1>
          <p className="text-sm text-muted">
            Browse the official shared folder live inside CloudHub or search synced materials.
          </p>
        </div>
        <a
          href={OFFICIAL_ITI_LINKS.driveFolder.url}
          target="_blank"
          rel="noopener noreferrer"
          className="h-9 px-3.5 rounded-xl bg-sky-500 hover:bg-sky-400 text-[#060A13] text-xs font-bold inline-flex items-center gap-1.5"
        >
          Open in Google Drive
          <ExternalLink className="h-3.5 w-3.5" />
        </a>
      </header>

      {/* Mode Switcher */}
      <div className="inline-flex rounded-xl border border-border bg-surface p-1 gap-1">
        <button
          type="button"
          onClick={() => setViewMode('drive_embed')}
          className={`h-9 px-3.5 rounded-lg text-xs font-semibold transition-colors ${
            viewMode === 'drive_embed'
              ? 'bg-elevated text-sky-400'
              : 'text-muted hover:text-foreground'
          }`}
        >
          Live Drive Explorer
        </button>
        <button
          type="button"
          onClick={() => setViewMode('library')}
          className={`h-9 px-3.5 rounded-lg text-xs font-semibold transition-colors ${
            viewMode === 'library'
              ? 'bg-elevated text-sky-400'
              : 'text-muted hover:text-foreground'
          }`}
        >
          Synced Index ({query.data?.resources.length ?? 0})
        </button>
      </div>

      {viewMode === 'drive_embed' ? (
        <section className="rounded-2xl border border-border bg-surface overflow-hidden shadow-xl shadow-black/25">
          <div className="px-4 py-2.5 border-b border-border bg-canvas/60 flex items-center justify-between gap-2 text-xs">
            <span className="font-mono text-muted inline-flex items-center gap-2 truncate">
              <FolderGit2 className="h-4 w-4 text-sky-400 shrink-0" />
              drive.google.com / ITI Cloud Platform
            </span>
            <span className="text-[11px] text-muted shrink-0">Read-only live view</span>
          </div>
          <div className="w-full h-[68dvh] min-h-[420px] bg-white">
            <iframe
              src={OFFICIAL_ITI_LINKS.driveFolder.embedUrl}
              title="Complete ITI Google Drive"
              className="w-full h-full border-0"
              allow="autoplay"
            />
          </div>
        </section>
      ) : (
        <div className="space-y-4">
          <div className="flex gap-2">
            <div className="relative flex-1">
              <Search className="h-4 w-4 text-muted absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search synced folders, PDFs, slides..."
                className="w-full h-11 rounded-xl bg-surface border border-border pl-10 pr-4 text-sm text-foreground placeholder:text-muted/60 focus:outline-none focus:border-sky-400"
              />
            </div>
            {user && (
              <button
                type="button"
                onClick={() => setOnlyBookmarked((v) => !v)}
                className={`h-11 px-3.5 rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5 ${
                  onlyBookmarked
                    ? 'border-sky-400 bg-sky-400/15 text-sky-400'
                    : 'border-border bg-surface text-muted'
                }`}
              >
                <Bookmark className="h-3.5 w-3.5" />
                Saved
              </button>
            )}
          </div>

          <div className="flex gap-1.5 overflow-x-auto no-scrollbar pb-1">
            {['ALL', ...(query.data?.subjects ?? [])].map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => setSubject(s)}
                className={`h-8 px-3 rounded-full text-xs font-medium shrink-0 ${
                  subject === s
                    ? 'bg-sky-500 text-[#060A13] font-semibold'
                    : 'bg-surface border border-border text-muted hover:text-foreground'
                }`}
              >
                {s === 'ALL' ? 'All Subjects' : s}
              </button>
            ))}
          </div>

          {query.isLoading ? (
            <div className="space-y-3">
              <Skeleton className="h-24 w-full rounded-2xl" />
              <Skeleton className="h-24 w-full rounded-2xl" />
            </div>
          ) : (query.data?.resources.length ?? 0) === 0 ? (
            <div className="rounded-2xl border border-dashed border-border bg-surface p-8 text-center text-sm text-muted">
              No synced Drive items yet. Use the Live Drive Explorer tab above or run Drive sync from the Sync Console.
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {query.data?.resources.map((r) => (
                <article
                  key={r.id}
                  className="rounded-2xl border border-border bg-surface p-4 flex flex-col justify-between gap-3"
                >
                  <div className="space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <Badge tone="cyan">{r.fileCategory}</Badge>
                        <Badge tone="slate">{r.subject}</Badge>
                      </div>
                      <button
                        type="button"
                        aria-label="Toggle bookmark"
                        onClick={() => {
                          if (!user) {
                            openPersonaSheet();
                            return;
                          }
                          toggleBookmark.mutate(r);
                        }}
                        className="h-8 w-8 rounded-lg hover:bg-elevated inline-flex items-center justify-center"
                      >
                        <Bookmark
                          className={`h-4 w-4 ${
                            r.isBookmarked ? 'fill-sky-400 text-sky-400' : 'text-muted'
                          }`}
                        />
                      </button>
                    </div>
                    <h2 className="text-sm font-semibold flex items-start gap-2">
                      <FileText className="h-4 w-4 text-sky-400 shrink-0 mt-0.5" />
                      <span>{r.title}</span>
                    </h2>
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-2 border-t border-border/60">
                    <span className="text-[11px] text-muted truncate">
                      {r.contributor ?? 'ITI Drive'}
                    </span>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => setViewerResource(r)}
                        className="h-8 px-3 rounded-lg bg-sky-500/15 text-sky-400 hover:bg-sky-500/25 text-xs font-semibold inline-flex items-center gap-1"
                      >
                        <Maximize2 className="h-3.5 w-3.5" />
                        Preview
                      </button>
                      <a
                        href={r.webViewLink}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="h-8 px-2.5 rounded-lg border border-border hover:bg-elevated text-xs font-medium inline-flex items-center gap-1"
                      >
                        Drive <ExternalLink className="h-3 w-3" />
                      </a>
                    </div>
                  </div>
                </article>
              ))}
            </div>
          )}

          {user && (
            <section className="rounded-2xl border border-border bg-surface p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-semibold">Cohort Uploaded Materials (Cloudinary)</h2>
                  <p className="text-[11px] text-muted">
                    Share cheat sheets, PDFs, labs, or slides directly without leaving CloudHub.
                  </p>
                </div>
                <Badge tone="cyan">Authenticated</Badge>
              </div>
              <CloudinaryUploadZone
                category="LEARNING_MATERIAL"
                multiple
                compact
                label="Upload a study guide, PDF, or lab archive"
                hint="PDF, Office docs, Markdown, ZIP, or images up to 25 MB"
                onUploaded={async () => {
                  toast('Material uploaded!', 'success');
                  await uploadedMaterialsQuery.refetch();
                }}
                onError={(msg) => toast(msg, 'error')}
              />
              {(uploadedMaterialsQuery.data?.length ?? 0) > 0 && (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 pt-1">
                  {uploadedMaterialsQuery.data!.map((asset) => (
                    <div
                      key={asset.id}
                      className="rounded-xl border border-border bg-canvas p-3 flex items-center justify-between gap-2 text-xs"
                    >
                      <div className="min-w-0">
                        <div className="font-semibold truncate">{asset.originalFilename}</div>
                        <div className="text-[11px] text-muted">
                          {formatFileSize(asset.sizeBytes)} · {asset.uploaderName ?? 'Student'}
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
                              toast(err instanceof Error ? err.message : 'Cannot open material', 'error');
                            }
                          }}
                          className="h-7 px-2.5 rounded-lg bg-sky-500/15 text-sky-400 hover:bg-sky-500/25 font-semibold inline-flex items-center gap-1"
                        >
                          Open <ExternalLink className="h-3 w-3" />
                        </button>
                        {(user.id === asset.uploaderId || user.role === 'ADMIN' || user.role === 'MODERATOR') && (
                          <button
                            type="button"
                            onClick={async () => {
                              await deleteStorageAsset(asset.id);
                              toast('Material removed.', 'info');
                              await uploadedMaterialsQuery.refetch();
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
            </section>
          )}
        </div>
      )}

      {/* Full-Screen Integrated Drive Viewer */}
      {viewerResource && (
        <div
          className="fixed inset-0 z-50 bg-canvas flex flex-col"
          role="dialog"
          aria-modal="true"
          aria-label={viewerResource.title}
        >
          <div className="h-14 border-b border-border bg-surface px-4 flex items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="text-sm font-semibold truncate">{viewerResource.title}</div>
              <div className="text-[11px] text-muted">
                {viewerResource.subject} · {viewerResource.fileCategory}
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {user && (
                <button
                  type="button"
                  onClick={() => reportBroken.mutate(viewerResource.id)}
                  className="h-9 px-2.5 rounded-xl border border-border text-xs text-muted hover:text-rose-400 inline-flex items-center gap-1"
                >
                  <Flag className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">Report</span>
                </button>
              )}
              <a
                href={viewerResource.webViewLink}
                target="_blank"
                rel="noopener noreferrer"
                className="h-9 px-3 rounded-xl bg-sky-500 text-[#060A13] text-xs font-bold inline-flex items-center gap-1.5"
              >
                Open in Google Drive
                <ExternalLink className="h-3.5 w-3.5" />
              </a>
              <button
                type="button"
                onClick={() => setViewerResource(null)}
                aria-label="Close viewer"
                className="h-9 w-9 rounded-xl border border-border inline-flex items-center justify-center hover:bg-elevated"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
          </div>

          <div className="flex-1 flex flex-col items-center justify-center p-4">
            {viewerResource.embedStatus === 'EMBEDDABLE' && viewerResource.embedUrl ? (
              <iframe
                src={viewerResource.embedUrl}
                title={viewerResource.title}
                className="w-full h-full rounded-xl border border-border bg-white"
                allow="autoplay"
              />
            ) : (
              <div className="max-w-md w-full rounded-2xl border border-border bg-surface p-6 text-center space-y-4">
                <div className="h-12 w-12 rounded-2xl bg-amber-500/15 text-amber-400 mx-auto flex items-center justify-center">
                  <ShieldAlert className="h-6 w-6" />
                </div>
                <div className="space-y-1.5">
                  <h2 className="text-base font-semibold">Inline Preview Unavailable</h2>
                  <p className="text-xs text-muted leading-relaxed">
                    {viewerResource.embedHint ??
                      'Google Drive permissions prevent embedding this file inline.'}
                  </p>
                </div>
                <a
                  href={viewerResource.webViewLink}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="w-full h-11 rounded-xl bg-sky-500 text-[#060A13] text-sm font-bold inline-flex items-center justify-center gap-2"
                >
                  Open in Google Drive
                  <ExternalLink className="h-4 w-4" />
                </a>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
