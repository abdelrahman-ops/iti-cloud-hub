'use client';

import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Bus, ExternalLink } from 'lucide-react';
import type { BusStatus } from '@cloudhub/shared';
import { apiFetch } from '@/lib/api';
import { useApp } from '@/components/Providers';
import { Badge, Skeleton } from '@/components/ui/Badge';

interface BusRouteItem {
  id: string;
  name: string;
  departurePoint: string;
  destination: string;
  scheduleTimes: string[];
  bookingPortalUrl: string | null;
  bookingDeadlineNote: string | null;
  statusNote: string | null;
  lastConfirmedAt: string | null;
  confirmations: Array<{
    id: string;
    status: BusStatus;
    note: string | null;
    createdAt: string;
    user: { nickname: string };
  }>;
}

export default function BusPage() {
  const { user, openPersonaSheet, toast } = useApp();
  const queryClient = useQueryClient();
  const [noteByRoute, setNoteByRoute] = useState<Record<string, string>>({});

  const query = useQuery({
    queryKey: ['bus', 'routes'],
    queryFn: () => apiFetch<{ routes: BusRouteItem[] }>('/bus/routes'),
  });

  const confirmMutation = useMutation({
    mutationFn: ({ routeId, status }: { routeId: string; status: BusStatus }) =>
      apiFetch(`/bus/routes/${routeId}/confirmations`, {
        method: 'POST',
        json: { status, note: noteByRoute[routeId] || null },
      }),
    onSuccess: async () => {
      toast('Bus confirmation shared!', 'success');
      await queryClient.invalidateQueries({ queryKey: ['bus'] });
    },
    onError: (err: Error) => toast(err.message, 'error'),
  });

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-bold tracking-tight flex items-center gap-2">
          <Bus className="h-5 w-5 text-emerald-400" />
          Bus Information
        </h1>
        <p className="text-xs text-muted mt-0.5">
          Official portal links, known routes, and peer confirmations (no private booking data stored)
        </p>
      </div>

      {query.isLoading ? (
        <Skeleton className="h-44 w-full" />
      ) : (
        <div className="space-y-4">
          {query.data?.routes.map((r) => (
            <article key={r.id} className="rounded-2xl border border-border bg-surface p-4 space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h2 className="text-base font-semibold">{r.name}</h2>
                  <p className="text-xs text-muted mt-0.5">
                    {r.departurePoint} → {r.destination}
                  </p>
                </div>
                {r.bookingPortalUrl && (
                  <a
                    href={r.bookingPortalUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="h-8 px-3 rounded-xl bg-primary text-white text-xs font-semibold inline-flex items-center gap-1 shrink-0"
                  >
                    Booking Portal <ExternalLink className="h-3 w-3" />
                  </a>
                )}
              </div>

              <div className="flex flex-wrap gap-1.5">
                {(r.scheduleTimes ?? []).map((t) => (
                  <Badge key={t} tone="cyan">
                    {t}
                  </Badge>
                ))}
              </div>

              {r.bookingDeadlineNote && (
                <p className="text-xs text-amber-300/90 bg-amber-500/10 border border-amber-500/20 rounded-xl px-3 py-2">
                  {r.bookingDeadlineNote}
                </p>
              )}

              <div className="pt-2 border-t border-border/60 space-y-2">
                <div className="text-xs font-semibold">Quick Peer Confirmation</div>
                <input
                  value={noteByRoute[r.id] ?? ''}
                  onChange={(e) => setNoteByRoute((p) => ({ ...p, [r.id]: e.target.value }))}
                  placeholder="Optional note (e.g. parked near Gate 2)"
                  className="w-full h-9 rounded-xl bg-canvas border border-border px-3 text-xs"
                />
                <div className="flex flex-wrap gap-1.5">
                  {(['SEATS_AVAILABLE', 'FULL', 'DELAYED', 'BOOKING_OPEN'] as BusStatus[]).map(
                    (st) => (
                      <button
                        key={st}
                        type="button"
                        onClick={() =>
                          user
                            ? confirmMutation.mutate({ routeId: r.id, status: st })
                            : openPersonaSheet()
                        }
                        className="h-8 px-2.5 rounded-lg border border-border bg-canvas hover:bg-elevated text-[11px] font-medium"
                      >
                        {st.replace(/_/g, ' ')}
                      </button>
                    ),
                  )}
                </div>

                {r.confirmations.length > 0 && (
                  <div className="space-y-1 pt-1">
                    {r.confirmations.slice(0, 3).map((c) => (
                      <div key={c.id} className="text-[11px] text-muted flex items-center gap-2">
                        <Badge tone="emerald">{c.status.replace(/_/g, ' ')}</Badge>
                        <span>
                          {c.user.nickname}
                          {c.note ? ` — ${c.note}` : ''}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
