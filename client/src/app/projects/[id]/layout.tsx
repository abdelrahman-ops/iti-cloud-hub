import type { Metadata } from 'next';
import type { ReactNode } from 'react';

const API_INTERNAL_URL = process.env.API_INTERNAL_URL || 'http://localhost:4000';
const APP_PUBLIC_URL = process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3001';

interface PublicProjectMeta {
  id: string;
  slug?: string | null;
  title: string;
  description?: string | null;
  courseName?: string | null;
  dueDate?: string | null;
  timezone?: string | null;
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id } = await params;
  try {
    const res = await fetch(
      `${API_INTERNAL_URL}/api/v1/public/projects/${encodeURIComponent(id)}`,
      { next: { revalidate: 60 } },
    );
    if (!res.ok) {
      return {
        title: 'Project Workspace — CloudHub',
        description: 'View project briefs, deliverables, and tasks on CloudHub.',
      };
    }
    const json = (await res.json()) as { ok?: boolean; data?: { project?: PublicProjectMeta } };
    const project = json.ok ? json.data?.project : null;
    if (!project) {
      return {
        title: 'Project Workspace — CloudHub',
        description: 'View project briefs, deliverables, and tasks on CloudHub.',
      };
    }
    const canonicalUrl = `${APP_PUBLIC_URL}/projects/${project.slug || project.id}`;
    const desc = [
      project.courseName ? `[${project.courseName}]` : null,
      project.description?.slice(0, 140) || 'Project brief on CloudHub.',
    ]
      .filter(Boolean)
      .join(' · ');

    return {
      title: `${project.title} — CloudHub`,
      description: desc,
      alternates: { canonical: canonicalUrl },
      openGraph: {
        title: `${project.title} — CloudHub`,
        description: desc,
        url: canonicalUrl,
        siteName: 'CloudHub',
        type: 'article',
        images: [
          {
            url: `${APP_PUBLIC_URL}/illustrations/hero-cloud-dev.jpg`,
            width: 1200,
            height: 630,
            alt: project.title,
          },
        ],
      },
      twitter: {
        card: 'summary_large_image',
        title: `${project.title} — CloudHub`,
        description: desc,
        images: [`${APP_PUBLIC_URL}/illustrations/hero-cloud-dev.jpg`],
      },
    };
  } catch {
    return {
      title: 'Project Workspace — CloudHub',
      description: 'View project briefs, deliverables, and tasks on CloudHub.',
    };
  }
}

export default function ProjectDetailLayout({ children }: { children: ReactNode }) {
  return children;
}
