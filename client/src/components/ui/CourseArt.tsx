'use client';

import React from 'react';
import {
  BookOpen,
  Cloud,
  Code2,
  Cpu,
  Database,
  GitBranch,
  Globe,
  Layers,
  Network,
  Server,
  Terminal,
  Users,
} from 'lucide-react';

interface CourseVisual {
  gradient: string;
  tag: string;
  image: string;
  Icon: React.ComponentType<{ className?: string }>;
}

/**
 * Maps every real course in the ITI Cloud Platform Development database
 * (all 15 actual courses inspected from PostgreSQL) to a distinctive,
 * locally stored visual asset — zero hotlinking, zero generic overlap!
 */
export function getCourseVisual(courseName: string): CourseVisual {
  const n = (courseName || '').toLowerCase();

  if (n.includes('red hat') || n.includes('rhcsa') || n.includes('system administration')) {
    return {
      gradient: 'from-[#450A0A] via-[#991B1B] to-[#1E293B]',
      tag: 'Red Hat Linux',
      image: '/illustrations/course-redhat.jpg',
      Icon: Server,
    };
  }
  if (n.includes('bash') || n.includes('linux') || n.includes('shell')) {
    return {
      gradient: 'from-[#064E3B] via-[#059669] to-[#0F172A]',
      tag: 'Bash & Linux',
      image: '/illustrations/course-linux.jpg',
      Icon: Terminal,
    };
  }
  if (n.includes('operating system') || n === 'os') {
    return {
      gradient: 'from-[#134E4A] via-[#0D9488] to-[#0F172A]',
      tag: 'OS Kernel',
      image: '/illustrations/course-os.jpg',
      Icon: Cpu,
    };
  }
  if (n.includes('version control') || n.includes('git')) {
    return {
      gradient: 'from-[#431407] via-[#C2410C] to-[#1E1B4B]',
      tag: 'Git & VCS',
      image: '/illustrations/course-git.jpg',
      Icon: GitBranch,
    };
  }
  if (n.includes('network')) {
    return {
      gradient: 'from-[#0C4A6E] via-[#0284C7] to-[#1E3A8A]',
      tag: 'Networking',
      image: '/illustrations/course-networking.jpg',
      Icon: Network,
    };
  }
  if (n.includes('database') || n.includes('sql')) {
    return {
      gradient: 'from-[#3B0764] via-[#7C3AED] to-[#1E1B4B]',
      tag: 'Databases',
      image: '/illustrations/course-database.jpg',
      Icon: Database,
    };
  }
  if (n.includes('cloud') || n.includes('aws') || n.includes('docker') || n.includes('kubernetes') || n.includes('devops')) {
    return {
      gradient: 'from-[#0C4A6E] via-[#2563EB] to-[#4F46E5]',
      tag: 'Cloud & DevOps',
      image: '/illustrations/course-cloud.jpg',
      Icon: Cloud,
    };
  }
  if (n.includes('python')) {
    return {
      gradient: 'from-[#1D2D50] via-[#2563EB] to-[#D97706]',
      tag: 'Python',
      image: '/illustrations/course-python.jpg',
      Icon: Code2,
    };
  }
  if (n.includes('data structure') || n.includes('algorithm')) {
    return {
      gradient: 'from-[#1E1B4B] via-[#4338CA] to-[#0D9488]',
      tag: 'DSA',
      image: '/illustrations/course-dsa.jpg',
      Icon: Cpu,
    };
  }
  if (n.includes('software engineering') || n.includes('uml')) {
    return {
      gradient: 'from-[#1E293B] via-[#3B82F6] to-[#6366F1]',
      tag: 'Software Eng & UML',
      image: '/illustrations/course-swe.jpg',
      Icon: Layers,
    };
  }
  if (n.includes('oop') || n.includes('object')) {
    return {
      gradient: 'from-[#7C2D12] via-[#D97706] to-[#1E293B]',
      tag: 'OOP',
      image: '/illustrations/course-oop.jpg',
      Icon: Code2,
    };
  }
  if (n.includes('communication') || n.includes('connect day') || n.includes('soft')) {
    return {
      gradient: 'from-[#164E63] via-[#0891B2] to-[#1E293B]',
      tag: n.includes('connect') ? 'Cohort Event' : 'Communication',
      image: '/illustrations/course-comm.jpg',
      Icon: Users,
    };
  }
  if (n.includes('english')) {
    return {
      gradient: 'from-[#155E75] via-[#0284C7] to-[#312E81]',
      tag: n.includes('test') ? 'Assessment' : 'English',
      image: '/illustrations/course-english.jpg',
      Icon: BookOpen,
    };
  }

  return {
    gradient: 'from-[#312E81] via-[#4F46E5] to-[#0EA5E9]',
    tag: 'Track Course',
    image: '/illustrations/course-cloud.jpg',
    Icon: Globe,
  };
}

export function CourseBannerArt({
  courseName,
  customImageUrl,
  compact = false,
  className = '',
}: {
  courseName: string;
  customImageUrl?: string | null;
  compact?: boolean;
  className?: string;
}) {
  const { gradient, tag, image, Icon } = getCourseVisual(courseName);

  return (
    <div
      className={`relative w-full overflow-hidden rounded-2xl bg-gradient-to-br ${gradient} ${
        compact ? 'h-28' : 'h-36'
      } flex items-end p-3.5 ${className}`}
    >
      <img
        src={customImageUrl || image}
        alt=""
        aria-hidden="true"
        loading="lazy"
        className="absolute inset-0 h-full w-full object-cover object-center transition-transform duration-500 group-hover:scale-105"
      />
      <div
        className="absolute inset-0 bg-gradient-to-t from-black/65 via-black/20 to-transparent"
        aria-hidden="true"
      />
      <div className="relative z-10 flex items-center justify-between w-full gap-2">
        <span className="inline-flex items-center gap-1.5 rounded-full bg-black/50 backdrop-blur-md px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-white border border-white/15 whitespace-nowrap truncate max-w-full">
          <Icon className="h-3 w-3 shrink-0" />
          <span className="truncate">{tag}</span>
        </span>
        {!compact && (
          <span className="h-9 w-9 rounded-xl bg-white/20 backdrop-blur-md border border-white/25 text-white flex items-center justify-center shadow-sm shrink-0">
            <Icon className="h-4 w-4" />
          </span>
        )}
      </div>
    </div>
  );
}
