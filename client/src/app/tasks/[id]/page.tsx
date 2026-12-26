import type { Metadata } from 'next';
import TaskDetailClient from './TaskDetailClient';

const API_INTERNAL_URL = process.env.API_INTERNAL_URL || 'http://localhost:4000';
const APP_PUBLIC_URL = process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3001';

interface PublicTaskMeta {
  id: string;
  slug?: string | null;
  title: string;
  summary?: string | null;
  description?: string | null;
  courseName?: string | null;
  dueDate?: string | null;
  timezone?: string | null;
}

async function fetchPublicTaskMeta(idOrSlug: string): Promise<PublicTaskMeta | null> {
  try {
    const res = await fetch(
      `${API_INTERNAL_URL}/api/v1/public/tasks/${encodeURIComponent(idOrSlug)}`,
      { next: { revalidate: 60 } },
    );
    if (!res.ok) return null;
    const json = (await res.json()) as { ok?: boolean; data?: { task?: PublicTaskMeta } };
    return json.ok && json.data?.task ? json.data.task : null;
  } catch {
    return null;
  }
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id } = await params;
  const task = await fetchPublicTaskMeta(id);

  if (!task) {
    return {
      title: 'Task Brief — CloudHub',
      description: 'View learning task briefs, requirements, and submission details on CloudHub.',
    };
  }

  const canonicalPath = `/tasks/${task.slug || task.id}`;
  const canonicalUrl = `${APP_PUBLIC_URL}${canonicalPath}`;
  const descriptionParts = [
    task.courseName ? `[${task.courseName}]` : null,
    task.summary || task.description?.slice(0, 140) || 'Learning task brief on CloudHub.',
    task.dueDate
      ? `Due ${new Date(task.dueDate).toLocaleDateString('en-US', {
          month: 'short',
          day: 'numeric',
          timeZone: task.timezone || 'Africa/Cairo',
        })} (${task.timezone || 'Africa/Cairo'})`
      : null,
  ].filter(Boolean);

  const description = descriptionParts.join(' · ');

  return {
    title: `${task.title} — CloudHub`,
    description,
    alternates: { canonical: canonicalUrl },
    openGraph: {
      title: `${task.title} — CloudHub`,
      description,
      url: canonicalUrl,
      siteName: 'CloudHub',
      type: 'article',
      images: [
        {
          url: `${APP_PUBLIC_URL}/illustrations/hero-cloud-dev.jpg`,
          width: 1200,
          height: 630,
          alt: task.title,
        },
      ],
    },
    twitter: {
      card: 'summary_large_image',
      title: `${task.title} — CloudHub`,
      description,
      images: [`${APP_PUBLIC_URL}/illustrations/hero-cloud-dev.jpg`],
    },
  };
}

export default async function TaskDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <TaskDetailClient idOrSlug={id} />;
}
