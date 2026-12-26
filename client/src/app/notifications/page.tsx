'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Bell, BellOff, BellRing, CheckCheck, ShieldAlert } from 'lucide-react';
import { apiFetch } from '@/lib/api';
import { useApp } from '@/components/Providers';
import { Badge, Skeleton } from '@/components/ui/Badge';

interface NotificationItem {
  id: string;
  type: string;
  title: string;
  body: string;
  link: string | null;
  isRead: boolean;
  createdAt: string;
}

interface PushStatus {
  vapidConfigured: boolean;
  publicKey: string | null;
  reason?: string | null;
  subscribedDevices: number;
  pendingJobs?: number;
}

function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const buffer = new ArrayBuffer(rawData.length);
  const outputArray = new Uint8Array(buffer);
  for (let i = 0; i < rawData.length; i += 1) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

export default function NotificationsPage() {
  const { user, openPersonaSheet, refreshAuth, toast } = useApp();
  const queryClient = useQueryClient();
  const [permission, setPermission] = useState<string>('default');
  const [deviceEndpoint, setDeviceEndpoint] = useState<string | null>(null);
  const [isSecureContextOk, setIsSecureContextOk] = useState<boolean>(true);
  const [pushSupported, setPushSupported] = useState<boolean>(true);
  const [busy, setBusy] = useState<boolean>(false);
  const [testPushResult, setTestPushResult] = useState<string | null>(null);
  const isAdminOrSupervisor = user && (user.role === 'ADMIN' || user.role === 'SUPERVISOR');

  async function sendTestPush() {
    setBusy(true);
    setTestPushResult(null);
    try {
      const res = await apiFetch<{
        subscribedDevices: number;
        jobsQueued: number;
        delivery: { sent: number; failed: number; expired: number; retried: number };
      }>('/push/test', { method: 'POST' });
      const msg = `Sent: ${res.delivery.sent} · Retried: ${res.delivery.retried} · Failed: ${res.delivery.failed} · Expired cleaned: ${res.delivery.expired}`;
      setTestPushResult(msg);
      toast(res.delivery.sent > 0 ? 'Test push delivered!' : 'Test push queued/attempted — see status.', res.delivery.sent > 0 ? 'success' : 'info');
      await queryClient.invalidateQueries({ queryKey: ['notifications'] });
      await queryClient.invalidateQueries({ queryKey: ['push', 'status'] });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Test push failed.';
      setTestPushResult(`Delivery failed: ${msg}`);
      toast(msg, 'error');
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const supported =
      'serviceWorker' in navigator && 'Notification' in window && 'PushManager' in window;
    setPushSupported(supported);
    setIsSecureContextOk(window.isSecureContext);
    if ('Notification' in window) {
      setPermission(Notification.permission);
    } else {
      setPermission('unsupported');
    }

    if (supported) {
      navigator.serviceWorker
        .getRegistration('/sw.js')
        .then((reg) => reg?.pushManager.getSubscription() ?? null)
        .then((sub) => setDeviceEndpoint(sub?.endpoint ?? null))
        .catch(() => setDeviceEndpoint(null));
    }
  }, []);

  const notifQuery = useQuery({
    queryKey: ['notifications'],
    queryFn: () =>
      apiFetch<{ notifications: NotificationItem[]; unreadCount: number }>('/notifications'),
    enabled: Boolean(user),
  });

  const pushQuery = useQuery({
    queryKey: ['push', 'status'],
    queryFn: () => apiFetch<PushStatus>('/push/status'),
  });

  const markAllRead = useMutation({
    mutationFn: () => apiFetch('/notifications/read-all', { method: 'POST' }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['notifications'] });
      await refreshAuth();
      toast('All notifications marked read', 'success');
    },
  });

  async function subscribeThisDevice() {
    if (!user) {
      openPersonaSheet();
      return;
    }
    if (!pushSupported) {
      toast('This browser does not support Web Push notifications.', 'error');
      return;
    }
    if (!isSecureContextOk) {
      toast('Web Push requires HTTPS (or localhost).', 'error');
      return;
    }

    setBusy(true);
    try {
      let currentPerm = Notification.permission;
      if (currentPerm !== 'granted') {
        currentPerm = await Notification.requestPermission();
        setPermission(currentPerm);
      }
      if (currentPerm !== 'granted') {
        toast('Notification permission was denied in your browser settings.', 'error');
        return;
      }

      if (!pushQuery.data?.vapidConfigured || !pushQuery.data.publicKey) {
        toast(
          'Browser permission granted, but VAPID keys are not configured on the server yet. In-app notifications remain active.',
          'info',
        );
        return;
      }

      await navigator.serviceWorker.register('/sw.js');
      const reg = await navigator.serviceWorker.ready;
      let sub = await reg.pushManager.getSubscription();
      if (!sub) {
        sub = await reg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: urlBase64ToUint8Array(pushQuery.data.publicKey),
        });
      }

      const json = sub.toJSON();
      if (!json.endpoint || !json.keys?.p256dh || !json.keys?.auth) {
        throw new Error('Browser returned an incomplete push subscription.');
      }

      // Only report success after server confirms persistence
      await apiFetch('/push/subscribe', {
        method: 'POST',
        json: { endpoint: json.endpoint, keys: json.keys },
      });

      setDeviceEndpoint(json.endpoint);
      await queryClient.invalidateQueries({ queryKey: ['push', 'status'] });
      toast('Push notifications enabled for this device!', 'success');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not enable push notifications.';
      if (msg.toLowerCase().includes('push service error')) {
        toast(
          'Browser push service failed. In Brave, enable "Use Google services for push messaging" in brave://settings/privacy and relaunch.',
          'error',
        );
      } else {
        toast(msg, 'error');
      }
    } finally {
      setBusy(false);
    }
  }

  async function unsubscribeThisDevice() {
    setBusy(true);
    try {
      const reg = await navigator.serviceWorker.getRegistration('/sw.js');
      const sub = await reg?.pushManager.getSubscription();
      const endpoint = sub?.endpoint ?? deviceEndpoint ?? undefined;

      if (user) {
        await apiFetch('/push/unsubscribe', {
          method: 'DELETE',
          json: endpoint ? { endpoint } : {},
        });
      }
      if (sub) {
        await sub.unsubscribe();
      }
      setDeviceEndpoint(null);
      await queryClient.invalidateQueries({ queryKey: ['push', 'status'] });
      toast('Push notifications disabled for this device.', 'info');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Could not unsubscribe.', 'error');
    } finally {
      setBusy(false);
    }
  }

  async function simulateLocalNotification() {
    if (typeof window === 'undefined' || !('Notification' in window)) {
      toast('Notifications are not supported in this browser.', 'error');
      return;
    }
    setBusy(true);
    try {
      let currentPerm = Notification.permission;
      if (currentPerm !== 'granted') {
        currentPerm = await Notification.requestPermission();
        setPermission(currentPerm);
      }
      if (currentPerm !== 'granted') {
        toast('Notification permission is denied in your browser settings.', 'error');
        return;
      }

      const title = 'CloudHub Push Simulation';
      const options: NotificationOptions = {
        body: `Simulated notification at ${new Date().toLocaleTimeString()} — Service Worker display check.`,
        icon: '/icon.svg',
        badge: '/icon.svg',
        data: { url: '/notifications' },
      };

      if ('serviceWorker' in navigator) {
        await navigator.serviceWorker.register('/sw.js');
        const reg = await navigator.serviceWorker.ready;
        await reg.showNotification(title, options);
      } else {
        new Notification(title, options);
      }
      toast('Simulated notification triggered! Check your OS/browser notification tray.', 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Could not trigger simulated notification.', 'error');
    } finally {
      setBusy(false);
    }
  }

  const isSubscribedLocally = Boolean(deviceEndpoint);
  const canSubscribe =
    pushSupported &&
    isSecureContextOk &&
    permission !== 'denied' &&
    !isSubscribedLocally;

  return (
    <div className="space-y-6 max-w-3xl">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div className="space-y-1">
          <div className="kicker">Stay In Sync</div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight flex items-center gap-2">
            <Bell className="h-6 w-6 text-primary" />
            Notifications
          </h1>
        </div>
        <div className="flex items-center gap-2">
          {user?.role === 'ADMIN' && (
            <a
              href="/admin/push-test"
              className="h-9 px-3.5 rounded-full border border-border bg-surface hover:bg-elevated text-xs font-semibold inline-flex items-center gap-1.5"
            >
              Push Test Tool
            </a>
          )}
          {user && (notifQuery.data?.unreadCount ?? 0) > 0 && (
            <button
              type="button"
              onClick={() => markAllRead.mutate()}
              className="h-9 px-3.5 rounded-full bg-elevated text-xs font-semibold inline-flex items-center gap-1.5"
            >
              <CheckCheck className="h-4 w-4 text-primary" /> Mark all read
            </button>
          )}
        </div>
      </header>

      {/* Push Notifications Onboarding Card */}
      <section className="comfy-card p-5 flex flex-col gap-4 border-primary/25 bg-primary-soft/50">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="h-11 w-11 rounded-2xl bg-primary text-white flex items-center justify-center shrink-0">
              {permission === 'denied' || !pushSupported ? (
                <BellOff className="h-5 w-5" />
              ) : (
                <BellRing className="h-5 w-5" />
              )}
            </div>
            <div className="space-y-1">
              <div className="font-display font-bold text-sm">
                Never miss a schedule change or exam update
              </div>
              <p className="text-xs text-muted">
                Browser permission: <strong className="text-foreground capitalize">{permission}</strong>{' '}
                · This device:{' '}
                <strong className="text-foreground">
                  {isSubscribedLocally ? 'Subscribed' : 'Not subscribed'}
                </strong>
              </p>
              <p className="text-xs text-muted">
                {pushQuery.data?.vapidConfigured
                  ? `Push server ready (${pushQuery.data.subscribedDevices} device(s) registered)`
                  : 'In-app notifications active. Add VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, and VAPID_SUBJECT on the server for background Web Push.'}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {pushSupported && (
              <button
                type="button"
                disabled={busy}
                onClick={simulateLocalNotification}
                className="h-10 px-4 rounded-full border border-border bg-surface hover:bg-elevated text-xs font-semibold disabled:opacity-50"
              >
                Simulate Notification
              </button>
            )}
            {isAdminOrSupervisor && isSubscribedLocally && pushQuery.data?.vapidConfigured && (
              <button
                type="button"
                disabled={busy}
                onClick={sendTestPush}
                className="h-10 px-4 rounded-full border border-primary/40 bg-surface hover:bg-elevated text-primary text-xs font-semibold disabled:opacity-50"
              >
                Send Test Push
              </button>
            )}
            {isSubscribedLocally ? (
              <button
                type="button"
                disabled={busy}
                onClick={unsubscribeThisDevice}
                className="h-10 px-4 rounded-full border border-border bg-surface hover:bg-elevated text-xs font-semibold disabled:opacity-50"
              >
                {busy ? 'Working...' : 'Disable Push'}
              </button>
            ) : canSubscribe ? (
              <button
                type="button"
                disabled={busy}
                onClick={subscribeThisDevice}
                className="h-10 px-4 rounded-full bg-primary hover:bg-primary-hover text-white text-xs font-semibold disabled:opacity-50"
              >
                {busy
                  ? 'Enabling...'
                  : permission === 'granted'
                    ? 'Subscribe This Device'
                    : 'Enable Notifications'}
              </button>
            ) : null}
          </div>
        </div>

        {!isSecureContextOk && (
          <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-800 dark:text-amber-200 flex items-center gap-2">
            <ShieldAlert className="h-4 w-4 shrink-0" />
            <span>
              Web Push requires HTTPS in production (localhost is allowed during development).
            </span>
          </div>
        )}
            {!pushSupported && (
          <div className="rounded-xl border border-border bg-surface px-3 py-2 text-xs text-muted">
            Your browser does not support Web Push. On iOS Safari, add CloudHub to your Home Screen first. In-app notifications will still work normally.
          </div>
        )}
        {testPushResult && (
          <div className="rounded-xl border border-border bg-surface px-3 py-2 text-xs font-medium text-foreground">
            Test Push Result: {testPushResult}
          </div>
        )}
      </section>

      {!user ? (
        <div className="comfy-card p-8 text-center space-y-3">
          <p className="text-sm text-muted">
            Create or restore your persona to see personal notifications.
          </p>
          <button
            type="button"
            onClick={openPersonaSheet}
            className="h-10 px-4 rounded-full bg-primary text-white text-xs font-semibold"
          >
            Claim Persona
          </button>
        </div>
      ) : notifQuery.isLoading ? (
        <Skeleton className="h-44 w-full rounded-3xl" />
      ) : (notifQuery.data?.notifications.length ?? 0) === 0 ? (
        <div className="comfy-card p-8 text-center text-sm text-muted">
          You&apos;re all caught up! No notifications yet.
        </div>
      ) : (
        <div className="space-y-2.5">
          {notifQuery.data?.notifications.map((n) => (
            <div
              key={n.id}
              className={`comfy-card p-4 ${n.isRead ? 'opacity-75' : 'border-primary/40'}`}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="font-semibold text-sm">{n.title}</div>
                {!n.isRead && <Badge tone="cyan">New</Badge>}
              </div>
              <p className="text-xs text-muted mt-1">{n.body}</p>
              <div className="flex items-center justify-between text-[11px] text-muted mt-2">
                <span>{new Date(n.createdAt).toLocaleString()}</span>
                {n.link && (
                  <Link href={n.link} className="text-primary font-semibold hover:underline">
                    Open →
                  </Link>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
