'use client';

import React from 'react';
import Link from 'next/link';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Bell, CheckCheck } from 'lucide-react';
import { apiFetch } from '@/lib/api';
import { useApp } from '@/components/Providers';
import { BottomSheet } from '@/components/ui/BottomSheet';

interface NotificationItem {
  id: string;
  type: string;
  title: string;
  body: string;
  link: string | null;
  isRead: boolean;
  createdAt: string;
}

export function NotificationSheet({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const { user, openPersonaSheet, refreshAuth } = useApp();
  const queryClient = useQueryClient();

  const query = useQuery({
    queryKey: ['notifications'],
    queryFn: () => apiFetch<{ notifications: NotificationItem[]; unreadCount: number }>('/notifications'),
    enabled: open && Boolean(user),
  });

  const markRead = useMutation({
    mutationFn: (id: string) => apiFetch(`/notifications/${id}/read`, { method: 'PATCH' }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['notifications'] });
      await refreshAuth();
    },
  });

  const markAllRead = useMutation({
    mutationFn: () => apiFetch('/notifications/read-all', { method: 'POST' }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['notifications'] });
      await refreshAuth();
    },
  });

  return (
    <BottomSheet
      open={open}
      onClose={onClose}
      title="Notifications"
      subtitle="Schedule updates, announcements, and cohort replies"
    >
      {!user ? (
        <div className="text-center py-6 space-y-3">
          <Bell className="h-8 w-8 text-muted mx-auto" />
          <p className="text-sm text-muted">
            Create or restore a persona to receive personalized schedule & deadline notifications.
          </p>
          <button
            type="button"
            onClick={() => {
              onClose();
              openPersonaSheet();
            }}
            className="h-10 px-4 rounded-xl bg-primary text-white text-sm font-semibold"
          >
            Create Persona
          </button>
        </div>
      ) : (
        <div className="space-y-3">
          {(query.data?.unreadCount ?? 0) > 0 && (
            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => markAllRead.mutate()}
                className="text-xs font-medium text-accent hover:underline inline-flex items-center gap-1"
              >
                <CheckCheck className="h-3.5 w-3.5" />
                Mark all as read
              </button>
            </div>
          )}

          {query.isLoading ? (
            <p className="text-sm text-muted py-4 text-center">Loading notifications...</p>
          ) : (query.data?.notifications.length ?? 0) === 0 ? (
            <p className="text-sm text-muted py-6 text-center">
              All caught up! No notifications yet.
            </p>
          ) : (
            <div className="space-y-2">
              {query.data?.notifications.map((n) => (
                <div
                  key={n.id}
                  role="button"
                  tabIndex={0}
                  onClick={() => {
                    if (!n.isRead) markRead.mutate(n.id);
                  }}
                  onKeyDown={(e) => {
                    if ((e.key === 'Enter' || e.key === ' ') && !n.isRead) {
                      e.preventDefault();
                      markRead.mutate(n.id);
                    }
                  }}
                  className={`rounded-xl border p-3.5 transition-colors cursor-pointer ${
                    n.isRead
                      ? 'bg-canvas/50 border-border text-muted'
                      : 'bg-elevated/80 border-primary/40 text-foreground'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <p className="text-sm font-semibold">{n.title}</p>
                    {!n.isRead && <span className="h-2 w-2 rounded-full bg-accent mt-1.5 shrink-0" />}
                  </div>
                  <p className="text-xs text-muted mt-1">{n.body}</p>
                  <div className="flex items-center justify-between mt-2 text-[11px] text-muted">
                    <span>{new Date(n.createdAt).toLocaleString()}</span>
                    {n.link ? (
                      <Link
                        href={n.link}
                        onClick={onClose}
                        className="text-primary font-medium hover:underline"
                      >
                        Open →
                      </Link>
                    ) : null}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </BottomSheet>
  );
}
