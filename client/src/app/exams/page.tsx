'use client';

import React from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { BellPlus, Check, Clock, MapPin } from 'lucide-react';
import { apiFetch } from '@/lib/api';
import { useApp } from '@/components/Providers';
import { Badge, Skeleton } from '@/components/ui/Badge';

interface ExamItem {
  id: string;
  title: string;
  subject: string;
  examType: string;
  description: string | null;
  startsAt: string;
  location: string | null;
  syllabus: string | null;
  hasReminder: boolean;
}

export default function ExamsPage() {
  const { user, openPersonaSheet, toast } = useApp();
  const queryClient = useQueryClient();

  const query = useQuery({
    queryKey: ['exams'],
    queryFn: () => apiFetch<{ exams: ExamItem[] }>('/exams'),
  });

  const setReminder = useMutation({
    mutationFn: (exam: ExamItem) => {
      const remindAt = new Date(new Date(exam.startsAt).getTime() - 24 * 60 * 60 * 1000).toISOString();
      return apiFetch(`/exams/${exam.id}/reminders`, {
        method: 'POST',
        json: { title: `24h Reminder: ${exam.title}`, remindAt },
      });
    },
    onSuccess: async () => {
      toast('Personal reminder scheduled (24h before)!', 'success');
      await queryClient.invalidateQueries({ queryKey: ['exams'] });
    },
    onError: (err: Error) => toast(err.message, 'error'),
  });

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-bold tracking-tight flex items-center gap-2">
          <Clock className="h-5 w-5 text-rose-400" />
          Exams & Deadlines
        </h1>
        <p className="text-xs text-muted mt-0.5">Upcoming assessments, quizzes, and project milestones</p>
      </div>

      {query.isLoading ? (
        <Skeleton className="h-40 w-full" />
      ) : (
        <div className="space-y-3">
          {query.data?.exams.map((exam) => {
            const daysLeft = Math.ceil(
              (new Date(exam.startsAt).getTime() - Date.now()) / (1000 * 60 * 60 * 24),
            );
            return (
              <article key={exam.id} className="rounded-2xl border border-border bg-surface p-4 space-y-2.5">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2">
                      <Badge tone={exam.examType === 'EXAM' ? 'rose' : 'blue'}>
                        {exam.examType}
                      </Badge>
                      <Badge tone="slate">{exam.subject}</Badge>
                    </div>
                    <h2 className="text-base font-semibold mt-1.5">{exam.title}</h2>
                  </div>
                  <Badge tone={daysLeft <= 3 ? 'rose' : 'cyan'}>
                    {daysLeft <= 0 ? 'Today' : `In ${daysLeft}d`}
                  </Badge>
                </div>

                {exam.description && <p className="text-xs text-muted">{exam.description}</p>}
                {exam.syllabus && (
                  <p className="text-xs bg-canvas border border-border rounded-xl p-2.5 text-foreground/90">
                    <span className="font-semibold text-accent">Syllabus: </span>
                    {exam.syllabus}
                  </p>
                )}

                <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs text-muted">
                  <div className="flex items-center gap-3">
                    <span>{new Date(exam.startsAt).toLocaleString()}</span>
                    {exam.location && (
                      <span className="inline-flex items-center gap-1">
                        <MapPin className="h-3.5 w-3.5" />
                        {exam.location}
                      </span>
                    )}
                  </div>
                  <button
                    type="button"
                    disabled={exam.hasReminder || setReminder.isPending}
                    onClick={() => (user ? setReminder.mutate(exam) : openPersonaSheet())}
                    className={`h-8 px-3 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 ${
                      exam.hasReminder
                        ? 'bg-emerald-500/15 text-emerald-400'
                        : 'bg-elevated hover:bg-primary/20 text-foreground'
                    }`}
                  >
                    {exam.hasReminder ? (
                      <>
                        <Check className="h-3.5 w-3.5" /> Reminder Set
                      </>
                    ) : (
                      <>
                        <BellPlus className="h-3.5 w-3.5" /> Remind Me
                      </>
                    )}
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
