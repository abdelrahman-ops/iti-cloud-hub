'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  Bell,
  BellRing,
  CheckCircle2,
  Loader2,
  Lock,
  RefreshCw,
  Send,
  ShieldAlert,
  Smartphone,
  XCircle,
} from 'lucide-react';
import { apiFetch } from '@/lib/api';
import { useApp } from '@/components/Providers';
import { Badge, Skeleton } from '@/components/ui/Badge';

interface AdminPushStatusResponse {
  vapidConfigured: boolean;
  publicKey: string | null;
  subjectConfigured: boolean;
  reason: string | null;
  subscribedDevices: number;
  devices: Array<{ id: string; host: string; createdAt: string }>;
}

interface AdminPushAttempt {
  host: string;
  outcome: 'SENT' | 'EXPIRED_REMOVED' | 'FAILED';
  statusCode?: number;
  error?: string;
}

interface AdminPushTestResponse {
  testId: string;
  timestamp: string;
  attempted: number;
  sent: number;
  failed: number;
  expiredRemoved: number;
  attempts: AdminPushAttempt[];
}

function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const buffer = new ArrayBuffer(rawData.length);
  const outputArray = new Uint8Array(buffer);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

export default function AdminPushTestPage() {
  const { user, isAuthLoading: userLoading, openPersonaSheet } = useApp();
  const queryClient = useQueryClient();

  const [supported, setSupported] = useState(false);
  const [secureContext, setSecureContext] = useState(true);
  const [permission, setPermission] = useState<NotificationPermission | 'unsupported'>('default');
  const [swRegistered, setSwRegistered] = useState(false);
  const [deviceEndpoint, setDeviceEndpoint] = useState<string | null>(null);
  const [enabling, setEnabling] = useState(false);
  const [enableError, setEnableError] = useState<string | null>(null);

  const [phaseState, setPhaseState] = useState<
    'IDLE' | 'SUBMITTING' | 'SERVER_ACCEPTED' | 'FAILED'
  >('IDLE');
  const [testResult, setTestResult] = useState<AdminPushTestResponse | null>(null);
  const [testError, setTestError] = useState<string | null>(null);

  const isAdmin = user?.role === 'ADMIN';

  const statusQuery = useQuery({
    queryKey: ['admin', 'push-test', 'status', user?.id ?? 'anon'],
    queryFn: () => apiFetch<AdminPushStatusResponse>('/admin/push-test/status'),
    enabled: Boolean(isAdmin),
    retry: false,
  });

  const inspectBrowserState = useCallback(async () => {
    if (typeof window === 'undefined') return;
    setSecureContext(window.isSecureContext);
    const hasSupport =
      'Notification' in window && 'serviceWorker' in navigator && 'PushManager' in window;
    setSupported(hasSupport);
    if (!hasSupport) {
      setPermission('unsupported');
      setSwRegistered(false);
      setDeviceEndpoint(null);
      return;
    }

    setPermission(Notification.permission);
    try {
      const existingReg = await navigator.serviceWorker.getRegistration('/sw.js');
      const reg = existingReg ?? (await navigator.serviceWorker.getRegistration());
      if (reg) {
        setSwRegistered(true);
        const sub = await reg.pushManager.getSubscription();
        setDeviceEndpoint(sub ? sub.endpoint : null);
      } else {
        setSwRegistered(false);
        setDeviceEndpoint(null);
      }
    } catch {
      setSwRegistered(false);
      setDeviceEndpoint(null);
    }
  }, []);

  useEffect(() => {
    void inspectBrowserState();
  }, [inspectBrowserState]);

  async function handleEnablePush() {
    if (!supported) {
      setEnableError('This browser does not support Web Push notifications.');
      return;
    }
    if (!secureContext) {
      setEnableError('Web Push requires HTTPS (or localhost during local development).');
      return;
    }
    const status = statusQuery.data;
    if (!status?.vapidConfigured || !status.publicKey) {
      setEnableError(
        status?.reason || 'Server VAPID keys are not configured yet. Configure VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, and VAPID_SUBJECT.',
      );
      return;
    }

    setEnabling(true);
    setEnableError(null);
    try {
      let currentPerm = Notification.permission;
      if (currentPerm !== 'granted') {
        currentPerm = await Notification.requestPermission();
        setPermission(currentPerm);
      }
      if (currentPerm !== 'granted') {
        setEnableError(
          'Notification permission is not granted. Open your browser site settings (lock icon in the address bar) and allow Notifications for this site.',
        );
        return;
      }

      await navigator.serviceWorker.register('/sw.js');
      const reg = await navigator.serviceWorker.ready;
      setSwRegistered(true);

      let sub = await reg.pushManager.getSubscription();
      if (!sub) {
        sub = await reg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: urlBase64ToUint8Array(status.publicKey),
        });
      }

      const json = sub.toJSON();
      if (!json.endpoint || !json.keys?.p256dh || !json.keys?.auth) {
        throw new Error('Browser returned an incomplete push subscription.');
      }

      await apiFetch('/push/subscribe', {
        method: 'POST',
        json: { endpoint: json.endpoint, keys: json.keys },
      });

      setDeviceEndpoint(json.endpoint);
      await queryClient.invalidateQueries({ queryKey: ['admin', 'push-test', 'status'] });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to subscribe this device.';
      if (msg.toLowerCase().includes('push service error')) {
        setEnableError(
          'Browser push service rejected registration ("push service error"). If you are using Brave, open brave://settings/privacy, enable "Use Google services for push messaging", relaunch Brave, and try again (or test in Chrome/Edge/Firefox).',
        );
      } else {
        setEnableError(msg);
      }
    } finally {
      setEnabling(false);
    }
  }

  const sendTestMutation = useMutation({
    mutationFn: async () => {
      setPhaseState('SUBMITTING');
      setTestError(null);
      setTestResult(null);
      return apiFetch<AdminPushTestResponse>('/admin/push-test', {
        method: 'POST',
        json: deviceEndpoint ? { endpoint: deviceEndpoint } : {},
      });
    },
    onSuccess: async (data) => {
      setPhaseState('SERVER_ACCEPTED');
      setTestResult(data);
      await queryClient.invalidateQueries({ queryKey: ['admin', 'push-test', 'status'] });
    },
    onError: async (err: Error) => {
      setPhaseState('FAILED');
      setTestError(err.message);
      await queryClient.invalidateQueries({ queryKey: ['admin', 'push-test', 'status'] });
      await inspectBrowserState();
    },
  });

  if (userLoading) {
    return <Skeleton className="h-64 w-full max-w-3xl mx-auto rounded-3xl" />;
  }

  if (!user) {
    return (
      <div className="max-w-2xl mx-auto comfy-card p-6 sm:p-8 text-center space-y-4">
        <Lock className="h-9 w-9 text-primary mx-auto" />
        <h1 className="font-display text-2xl font-bold">Push Notification Test</h1>
        <p className="text-sm text-muted">
          Administrator sign-in is required to access this isolated Web Push diagnostic tool.
        </p>
        <button
          type="button"
          onClick={openPersonaSheet}
          className="h-10 px-5 rounded-full bg-primary text-white text-xs font-semibold"
        >
          Sign in with Persona
        </button>
      </div>
    );
  }

  if (!isAdmin) {
    return (
      <div className="max-w-2xl mx-auto comfy-card p-6 sm:p-8 text-center space-y-3">
        <ShieldAlert className="h-9 w-9 text-rose-500 mx-auto" />
        <h1 className="font-display text-2xl font-bold">Push Notification Test</h1>
        <p className="text-sm text-muted">
          Access denied. Only platform administrators (<code>ADMIN</code>) can trigger real Web Push diagnostics.
        </p>
      </div>
    );
  }

  const status = statusQuery.data;
  const vapidReady = Boolean(status?.vapidConfigured);
  const canSend =
    supported &&
    secureContext &&
    permission === 'granted' &&
    Boolean(deviceEndpoint) &&
    vapidReady &&
    (status?.subscribedDevices ?? 0) > 0 &&
    !sendTestMutation.isPending;

  return (
    <div className="max-w-3xl mx-auto space-y-5">
      <header className="comfy-card p-5 sm:p-6 space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Badge tone="amber">Temporary Diagnostic Utility</Badge>
          <button
            type="button"
            onClick={() => {
              void inspectBrowserState();
              void statusQuery.refetch();
            }}
            className="h-8 px-3 rounded-full border border-border bg-surface hover:bg-elevated text-xs font-semibold inline-flex items-center gap-1.5"
          >
            <RefreshCw className="h-3.5 w-3.5" /> Refresh Status
          </button>
        </div>
        <h1 className="font-display text-2xl sm:text-3xl font-bold">Push Notification Test</h1>
        <p className="text-sm text-muted">
          Sends a real Web Push notification from the CloudHub backend through your configured VAPID keys to this browser&apos;s Service Worker. Completely isolated from Problem Arena, tasks, announcements, and normal notification queues.
        </p>
      </header>

      {/* Readiness Checklist */}
      <section className="comfy-card p-5 sm:p-6 space-y-4">
        <h2 className="font-display font-bold text-base">Environment &amp; Device Readiness</h2>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
          <div className="rounded-2xl border border-border bg-elevated/40 p-3.5 space-y-1">
            <div className="text-muted font-semibold">Browser Permission</div>
            <div className="flex items-center gap-2 font-bold">
              {permission === 'granted' ? (
                <>
                  <CheckCircle2 className="h-4 w-4 text-emerald-500" />
                  <span>Granted</span>
                </>
              ) : permission === 'denied' ? (
                <>
                  <XCircle className="h-4 w-4 text-rose-500" />
                  <span>Denied (blocked in browser)</span>
                </>
              ) : permission === 'unsupported' ? (
                <>
                  <AlertTriangle className="h-4 w-4 text-amber-500" />
                  <span>Unsupported in this browser</span>
                </>
              ) : (
                <>
                  <Bell className="h-4 w-4 text-amber-500" />
                  <span>Not granted yet ({permission})</span>
                </>
              )}
            </div>
          </div>

          <div className="rounded-2xl border border-border bg-elevated/40 p-3.5 space-y-1">
            <div className="text-muted font-semibold">Device Push Subscription</div>
            <div className="flex items-center gap-2 font-bold">
              {deviceEndpoint ? (
                <>
                  <CheckCircle2 className="h-4 w-4 text-emerald-500" />
                  <span>Active on this browser</span>
                </>
              ) : (
                <>
                  <Smartphone className="h-4 w-4 text-amber-500" />
                  <span>Not subscribed on this browser</span>
                </>
              )}
            </div>
            <div className="text-[11px] text-muted">
              SW: {swRegistered ? 'Registered (/sw.js)' : 'Not registered'} · DB devices for your account:{' '}
              {status?.subscribedDevices ?? 0}
            </div>
          </div>

          <div className="rounded-2xl border border-border bg-elevated/40 p-3.5 space-y-1 sm:col-span-2">
            <div className="text-muted font-semibold">Server VAPID Configuration</div>
            {statusQuery.isLoading ? (
              <div className="text-muted">Checking server VAPID status...</div>
            ) : vapidReady ? (
              <div className="flex items-center gap-2 font-bold text-emerald-600 dark:text-emerald-400">
                <CheckCircle2 className="h-4 w-4" />
                <span>Configured (VAPID public/private keys &amp; subject present)</span>
              </div>
            ) : (
              <div className="space-y-1">
                <div className="flex items-center gap-2 font-bold text-rose-500">
                  <XCircle className="h-4 w-4" />
                  <span>Not configured</span>
                </div>
                <p className="text-[11px] text-muted">
                  {status?.reason ||
                    'Set VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, and VAPID_SUBJECT in your server environment.'}
                </p>
              </div>
            )}
          </div>
        </div>

        {!secureContext && (
          <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-amber-700 dark:text-amber-300">
            Web Push requires a secure HTTPS origin (or <code>localhost</code>). Deploy or open via HTTPS to subscribe.
          </div>
        )}

        {permission === 'denied' && (
          <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 p-3 text-xs text-rose-600 dark:text-rose-300">
            Notifications are blocked in your browser. Click the site settings/lock icon next to the URL, change <strong>Notifications</strong> to <strong>Allow</strong>, reload this page, and then click Enable Push.
          </div>
        )}

        {enableError && (
          <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 p-3 text-xs text-rose-600 dark:text-rose-300">
            {enableError}
          </div>
        )}

        {/* Action Buttons */}
        <div className="flex flex-wrap items-center gap-3 pt-1">
          {(!deviceEndpoint || permission !== 'granted') && (
            <button
              type="button"
              onClick={handleEnablePush}
              disabled={enabling || !supported || !secureContext || !vapidReady}
              className="h-11 px-5 rounded-full border border-border bg-surface hover:bg-elevated text-xs font-semibold inline-flex items-center gap-2 disabled:opacity-50"
            >
              {enabling ? <Loader2 className="h-4 w-4 animate-spin" /> : <BellRing className="h-4 w-4 text-primary" />}
              {enabling ? 'Registering Browser...' : 'Enable Push'}
            </button>
          )}

          <button
            type="button"
            onClick={() => sendTestMutation.mutate()}
            disabled={!canSend}
            className="h-11 px-6 rounded-full bg-primary hover:bg-primary-hover text-white text-sm font-semibold inline-flex items-center gap-2 shadow-sm disabled:opacity-50"
          >
            {sendTestMutation.isPending ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Send className="h-4 w-4" />
            )}
            {sendTestMutation.isPending ? 'Sending Real Push...' : 'Send Test Push'}
          </button>
        </div>

        {!deviceEndpoint && permission === 'granted' && vapidReady && (
          <p className="text-xs text-muted">
            Permission is granted, but this browser does not have an active push subscription yet. Click <strong>Enable Push</strong> first.
          </p>
        )}
      </section>

      {/* Delivery Verification Result */}
      <section className="comfy-card p-5 sm:p-6 space-y-3">
        <h2 className="font-display font-bold text-base">Delivery Verification</h2>

        {phaseState === 'IDLE' && (
          <p className="text-xs text-muted">
            Click <strong>Send Test Push</strong> above to test the complete server-to-browser Web Push pipeline.
          </p>
        )}

        {phaseState === 'SUBMITTING' && (
          <div className="flex items-center gap-2 text-xs font-semibold text-primary">
            <Loader2 className="h-4 w-4 animate-spin" />
            Request submitted — waiting for server Web Push delivery attempt...
          </div>
        )}

        {phaseState === 'FAILED' && (
          <div className="rounded-2xl border border-rose-500/40 bg-rose-500/10 p-4 space-y-2 text-xs">
            <div className="font-bold text-rose-500 flex items-center gap-1.5">
              <XCircle className="h-4 w-4" /> Push Delivery Failed
            </div>
            <p className="text-foreground/90">{testError}</p>
            <p className="text-muted">
              If your browser subscription expired (HTTP 404/410), click <strong>Enable Push</strong> to register a fresh subscription and retry.
            </p>
          </div>
        )}

        {phaseState === 'SERVER_ACCEPTED' && testResult && (
          <div className="space-y-3">
            <div className="rounded-2xl border border-emerald-500/40 bg-emerald-500/10 p-4 space-y-2 text-xs">
              <div className="font-bold text-emerald-600 dark:text-emerald-400 flex items-center gap-1.5">
                <CheckCircle2 className="h-4 w-4" />
                Server Accepted &amp; Push Provider Delivery Attempted
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1 font-mono text-[11px]">
                <div>Test ID: {testResult.testId.slice(0, 8)}</div>
                <div>Attempted: {testResult.attempted}</div>
                <div>Sent: {testResult.sent}</div>
                <div>Expired Removed: {testResult.expiredRemoved}</div>
              </div>
              <div className="text-[11px] text-muted">Timestamp: {testResult.timestamp}</div>
            </div>

            <div className="rounded-2xl border border-border bg-elevated/40 p-3.5 text-xs space-y-1.5">
              <div className="font-semibold">What this proves vs. OS display:</div>
              <p className="text-muted leading-relaxed">
                The push service (FCM / Mozilla / Apple) accepted the encrypted Web Push payload from the CloudHub server. However, server acceptance does not guarantee OS-level banner visibility — check your desktop/mobile notification tray for <strong>&ldquo;CloudHub Push Test&rdquo;</strong>. If you do not see it, check OS Focus / Do Not Disturb mode or browser notification permissions. Clicking the notification will open CloudHub.
              </p>
            </div>

            {testResult.attempts.length > 0 && (
              <div className="space-y-1.5">
                <div className="text-xs font-semibold text-muted">Device Attempt Log</div>
                {testResult.attempts.map((a, idx) => (
                  <div
                    key={`${a.host}-${idx}`}
                    className="flex items-center justify-between rounded-xl border border-border px-3 py-2 text-xs"
                  >
                    <span className="font-mono">{a.host}</span>
                    <span className="font-semibold">
                      {a.outcome}
                      {a.statusCode ? ` (HTTP ${a.statusCode})` : ''}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </section>
    </div>
  );
}
