'use client';

import React, { useState } from 'react';
import {
  Check,
  Copy,
  Globe,
  Lock,
  MessageCircle,
  RefreshCw,
  Send,
  Share2,
} from 'lucide-react';
import { BottomSheet } from '@/components/ui/BottomSheet';
import { Badge } from '@/components/ui/Badge';

interface ShareModalProps {
  open: boolean;
  onClose: () => void;
  title: string;
  shareUrl: string;
  shareMessage: string;
  isPublicShared: boolean;
  canManage: boolean;
  onTogglePublic?: (enabled: boolean) => Promise<void>;
  onRegenerateLink?: () => Promise<void>;
  toast: (msg: string, tone?: 'success' | 'error' | 'info') => void;
}

export function ShareModal({
  open,
  onClose,
  title,
  shareUrl,
  shareMessage,
  isPublicShared,
  canManage,
  onTogglePublic,
  onRegenerateLink,
  toast,
}: ShareModalProps) {
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);

  async function handleCopyLink() {
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      toast('Link copied to clipboard!', 'success');
      setTimeout(() => setCopied(false), 2000);
    } catch {
      toast('Could not copy link automatically.', 'error');
    }
  }

  async function handleNativeShare() {
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share({
          title,
          text: shareMessage,
          url: shareUrl,
        });
      } catch {
        // user cancelled share sheet
      }
    } else {
      await handleCopyLink();
    }
  }

  const whatsappHref = `https://wa.me/?text=${encodeURIComponent(shareMessage)}`;
  const telegramHref = `https://t.me/share/url?url=${encodeURIComponent(shareUrl)}&text=${encodeURIComponent(shareMessage)}`;

  return (
    <BottomSheet
      open={open}
      onClose={onClose}
      size="md"
      title={`Share: ${title}`}
      subtitle="Share this brief with teammates or external viewers via link, WhatsApp, or Telegram."
    >
      <div className="space-y-4">
        <div className="rounded-2xl border border-border bg-elevated p-3.5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              {isPublicShared ? (
                <Globe className="h-4 w-4 text-emerald-500" />
              ) : (
                <Lock className="h-4 w-4 text-amber-500" />
              )}
              <div>
                <div className="text-xs font-semibold">
                  {isPublicShared ? 'Public brief enabled' : 'Private (cohort members only)'}
                </div>
                <div className="text-[11px] text-muted">
                  {isPublicShared
                    ? 'Anyone with the link can view the brief. Submissions, grades, and private comments stay hidden.'
                    : 'Only signed-in cohort members can view this page.'}
                </div>
              </div>
            </div>
            <Badge tone={isPublicShared ? 'emerald' : 'amber'}>
              {isPublicShared ? 'Public' : 'Private'}
            </Badge>
          </div>

          {canManage && onTogglePublic && (
            <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-border/70">
              <button
                type="button"
                disabled={busy}
                onClick={async () => {
                  setBusy(true);
                  try {
                    await onTogglePublic(!isPublicShared);
                  } finally {
                    setBusy(false);
                  }
                }}
                className={`h-8 px-3 rounded-xl text-xs font-semibold border transition-colors ${
                  isPublicShared
                    ? 'border-rose-500/30 bg-rose-500/10 text-rose-500 hover:bg-rose-500/20'
                    : 'border-emerald-500/30 bg-emerald-500/10 text-emerald-500 hover:bg-emerald-500/20'
                }`}
              >
                {isPublicShared ? 'Disable Public Sharing' : 'Enable Public Sharing'}
              </button>

              {isPublicShared && onRegenerateLink && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={async () => {
                    setBusy(true);
                    try {
                      await onRegenerateLink();
                    } finally {
                      setBusy(false);
                    }
                  }}
                  className="h-8 px-3 rounded-xl border border-border bg-surface hover:bg-canvas text-xs font-semibold inline-flex items-center gap-1.5"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  Revoke &amp; Regenerate Link
                </button>
              )}
            </div>
          )}
        </div>

        <div className="space-y-1.5">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-muted">
            Direct Link
          </div>
          <div className="flex items-center gap-2">
            <input
              readOnly
              value={shareUrl}
              className="flex-1 h-10 rounded-xl border border-border bg-canvas px-3 text-xs font-mono text-muted"
            />
            <button
              type="button"
              onClick={handleCopyLink}
              className="h-10 px-3.5 rounded-xl bg-primary text-white text-xs font-semibold inline-flex items-center gap-1.5 shrink-0"
            >
              {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
              {copied ? 'Copied' : 'Copy'}
            </button>
          </div>
        </div>

        <div className="space-y-1.5">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-muted">
            Share Message Preview
          </div>
          <pre className="rounded-xl border border-border bg-canvas p-3 text-[11px] whitespace-pre-wrap font-sans text-foreground/90 max-h-40 overflow-y-auto">
            {shareMessage}
          </pre>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-1">
          <a
            href={whatsappHref}
            target="_blank"
            rel="noopener noreferrer"
            className="h-10 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5"
          >
            <MessageCircle className="h-4 w-4" />
            WhatsApp
          </a>
          <a
            href={telegramHref}
            target="_blank"
            rel="noopener noreferrer"
            className="h-10 rounded-xl bg-sky-600 hover:bg-sky-500 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5"
          >
            <Send className="h-4 w-4" />
            Telegram
          </a>
          <button
            type="button"
            onClick={handleNativeShare}
            className="h-10 rounded-xl border border-border bg-surface hover:bg-elevated text-xs font-semibold inline-flex items-center justify-center gap-1.5"
          >
            <Share2 className="h-4 w-4" />
            Device Share
          </button>
        </div>
      </div>
    </BottomSheet>
  );
}
