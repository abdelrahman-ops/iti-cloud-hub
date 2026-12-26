export type ApiSuccess<T> = {
  ok: true;
  data: T;
  meta?: PaginationMeta;
};

export type ApiError = {
  ok: false;
  error: {
    code: string;
    message: string;
    details?: unknown;
  };
};

export type ApiResponse<T> = ApiSuccess<T> | ApiError;

export interface PaginationMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export type UserRole =
  | 'VISITOR'
  | 'MEMBER'
  | 'MODERATOR'
  | 'COURSE_INSTRUCTOR'
  | 'TRACK_LEADER'
  | 'SUPERVISOR'
  | 'ADMIN';

export function canManageProjectsRole(role?: UserRole | string | null): boolean {
  return (
    role === 'ADMIN' ||
    role === 'SUPERVISOR' ||
    role === 'TRACK_LEADER' ||
    role === 'COURSE_INSTRUCTOR'
  );
}

export function canSyncProblemsRole(role?: UserRole | string | null): boolean {
  return (
    role === 'ADMIN' ||
    role === 'SUPERVISOR' ||
    role === 'TRACK_LEADER' ||
    role === 'MODERATOR'
  );
}
export type ProgressStatus = 'NOT_STARTED' | 'IN_PROGRESS' | 'SOLVED' | 'NEED_HELP' | 'REVIEWED';
export type ProblemDifficulty = 'EASY' | 'MEDIUM' | 'HARD' | 'UNKNOWN';
export type ScheduleEventType = 'LECTURE' | 'LAB' | 'EXAM' | 'WORKSHOP' | 'DEADLINE' | 'EVENT' | 'OTHER';
export type ScheduleChangeType =
  | 'ADDED'
  | 'MOVED_DAY'
  | 'TIME_CHANGED'
  | 'INSTRUCTOR_CHANGED'
  | 'LOCATION_CHANGED'
  | 'TITLE_CHANGED'
  | 'CANCELLED'
  | 'RESTORED'
  | 'UPDATED';
export type SyncStatus = 'IDLE' | 'RUNNING' | 'SUCCESS' | 'PARTIAL' | 'FAILED' | 'AWAITING_CREDENTIALS';
export type SyncTrigger = 'SCHEDULED' | 'MANUAL' | 'FIXTURE';
export type EmbedStatus = 'EMBEDDABLE' | 'RESTRICTED' | 'UNSUPPORTED' | 'MISSING' | 'UNKNOWN';
export type VerificationLevel = 'OFFICIAL' | 'MODERATOR_CONFIRMED' | 'COMMUNITY_REPORT';
export type AnnouncementPriority = 'LOW' | 'NORMAL' | 'HIGH' | 'URGENT';
export type PostCategory = 'QUESTION' | 'DISCUSSION' | 'STUDY_TIP' | 'SHARED_NOTE' | 'SHOWCASE';
export type BusStatus = 'BOOKING_OPEN' | 'SEATS_AVAILABLE' | 'FULL' | 'DELAYED' | 'DEPARTED';
export type ExamType = 'EXAM' | 'QUIZ' | 'PROJECT' | 'ASSIGNMENT' | 'MILESTONE';

export const DAYS_OF_WEEK = [
  'Sunday',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
] as const;

export type DayOfWeek = (typeof DAYS_OF_WEEK)[number];

export interface AvatarPreset {
  id: string;
  label: string;
  emoji: string;
  gradient: string;
}

export const AVATAR_PRESETS: AvatarPreset[] = [
  { id: 'penguin', label: 'Linux Penguin', emoji: '🐧', gradient: 'from-sky-500 to-indigo-600' },
  { id: 'cloud', label: 'Cloud Core', emoji: '☁️', gradient: 'from-cyan-400 to-blue-600' },
  { id: 'whale', label: 'Container Whale', emoji: '🐳', gradient: 'from-blue-500 to-cyan-500' },
  { id: 'terminal', label: 'Root Shell', emoji: '⚡', gradient: 'from-amber-400 to-orange-500' },
  { id: 'rocket', label: 'CI Rocket', emoji: '🚀', gradient: 'from-violet-500 to-fuchsia-600' },
  { id: 'coffee', label: '404 Coffee', emoji: '☕', gradient: 'from-amber-600 to-yellow-500' },
  { id: 'shield', label: 'SecOps Shield', emoji: '🛡️', gradient: 'from-emerald-500 to-teal-600' },
  { id: 'fox', label: 'Git Fox', emoji: '🦊', gradient: 'from-orange-500 to-rose-500' },
];

export const FUNNY_TITLES = [
  'Linux Enthusiast',
  'Sleep Deprived Engineer',
  'Docker Addict',
  'Bug Hunter',
  'YAML Whisperer',
  'Kubernetes Wrangler',
  'Works On My Machine',
  'Sudo Operator',
  'Cloud Architect in Training',
  'Terraform Applier',
  'SSH Tunnel Nomad',
  'Pipeline Mechanic',
] as const;

export const TECH_STACK_OPTIONS = [
  'Linux',
  'Docker',
  'Kubernetes',
  'AWS',
  'Terraform',
  'Ansible',
  'GitHub Actions',
  'Networking',
  'Python',
  'Bash',
  'Go',
  'PostgreSQL',
] as const;

export const COMMAND_CATEGORIES = [
  'Linux',
  'Git',
  'Bash',
  'Networking',
  'Docker',
  'Kubernetes',
  'AWS',
  'Troubleshooting',
] as const;

export type CommandCategory = (typeof COMMAND_CATEGORIES)[number];

export const ACHIEVEMENT_DEFS: Record<string, { title: string; description: string; emoji: string }> = {
  FIRST_PERSONA: {
    title: 'Hello, World!',
    description: 'Created your CloudHub persona.',
    emoji: '👋',
  },
  FIRST_SOLVE: {
    title: 'Exit Code 0',
    description: 'Marked your first problem as Solved.',
    emoji: '✅',
  },
  FIVE_SOLVED: {
    title: 'On A Roll',
    description: 'Solved 5 cohort problems.',
    emoji: '🔥',
  },
  BOOKMARK_CURATOR: {
    title: 'Knowledge Keeper',
    description: 'Bookmarked your first learning resource.',
    emoji: '🔖',
  },
  COMMUNITY_VOICE: {
    title: 'Peer Mentor',
    description: 'Shared a post or tip with the cohort.',
    emoji: '💬',
  },
  TEAM_PLAYER: {
    title: 'Rubber Duck Ally',
    description: 'Confirmed bus status or asked for help constructively.',
    emoji: '🤝',
  },
};

export interface PublicUserSummary {
  id: string;
  nickname: string;
  avatar: string;
  avatarUrl?: string | null;
  title: string;
  role: UserRole;
  favoriteTech: string | null;
}

export interface AuthUser extends PublicUserSummary {
  bio: string | null;
  isPublic: boolean;
  rosterMemberId?: string | null;
  createdAt: string;
}

export interface ScheduleColumnMapping {
  day?: string[];
  date?: string[];
  startTime?: string[];
  endTime?: string[];
  timeRange?: string[];
  title?: string[];
  type?: string[];
  instructor?: string[];
  location?: string[];
  group?: string[];
  notes?: string[];
  status?: string[];
}

export interface ProblemColumnMapping {
  problemNumber?: string[];
  title?: string[];
  statement?: string[];
  description?: string[];
  topic?: string[];
  difficulty?: string[];
  assignedAt?: string[];
  deadline?: string[];
  references?: string[];
  url?: string[];
  set?: string[];
}

export const DEFAULT_SCHEDULE_COLUMN_MAPPING: Required<ScheduleColumnMapping> = {
  day: ['day', 'weekday', 'day of week', 'اليوم'],
  date: ['date', 'session date', 'التاريخ'],
  startTime: ['start time', 'start', 'from', 'begins'],
  endTime: ['end time', 'end', 'to', 'finishes'],
  timeRange: ['time', 'slot', 'hours', 'timing', 'الوقت'],
  title: ['subject', 'course', 'session', 'topic', 'title', 'lecture', 'المادة'],
  type: ['type', 'category', 'format', 'kind'],
  instructor: ['instructor', 'trainer', 'lecturer', 'doctor', 'eng', 'المحاضر'],
  location: ['location', 'room', 'lab', 'hall', 'venue', 'link', 'المكان'],
  group: ['group', 'track', 'cohort', 'section'],
  notes: ['notes', 'remarks', 'comments', 'details', 'ملاحظات'],
  status: ['status', 'state', 'cancelled'],
};

export const DEFAULT_PROBLEM_COLUMN_MAPPING: Required<ProblemColumnMapping> = {
  problemNumber: ['#', 'id', 'no', 'num', 'number', 'problem id', 'problem #'],
  title: ['title', 'name', 'problem', 'problem title', 'task'],
  statement: ['statement', 'problem statement', 'prompt', 'question'],
  description: ['description', 'details', 'summary', 'notes'],
  topic: ['topic', 'category', 'tag', 'subject', 'domain'],
  difficulty: ['difficulty', 'level', 'tier'],
  assignedAt: ['assigned', 'assigned date', 'date assigned', 'posted'],
  deadline: ['deadline', 'due', 'due date', 'submission date'],
  references: ['references', 'reference', 'resources', 'hints', 'docs'],
  url: ['link', 'url', 'problem link', 'leetcode', 'sheet link'],
  set: ['set', 'week', 'sheet', 'problem set', 'sprint'],
};

export const NIMBUS_QUIPS = [
  'No servers were harmed in the rendering of this page.',
  'Remember: chmod 777 is a cry for help.',
  'If it works on your machine, we will ship your machine.',
  'Checking the supervisor sheet so you do not have to.',
  'YAML indentation: one space to rule them all.',
  'Coffee status: 200 OK. Sleep status: 404 Not Found.',
] as const;

export function getSafeExternalUrl(raw: string | null | undefined): string | null {
  if (!raw) return null;
  try {
    const parsed = new URL(raw.trim());
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

export function getAvatarPreset(avatarId: string): AvatarPreset {
  return AVATAR_PRESETS.find((p) => p.id === avatarId) ?? AVATAR_PRESETS[0];
}

// =============================================================================
// Official ITI Links (First-Class Destinations)
// =============================================================================

export const OFFICIAL_ITI_LINKS = {
  busBooking: {
    key: 'bus-booking',
    title: 'Bus Booking',
    shortLabel: 'Bus Portal',
    url: 'https://schedule.iti.gov.eg/login',
    description: 'Reserve your seat on the ITI Smart Village bus. Requires your official ITI login.',
    requiresItiLogin: true,
    category: 'portal' as const,
  },
  driveFolder: {
    key: 'iti-drive',
    title: 'Complete ITI Google Drive',
    shortLabel: 'Full Drive',
    folderId: '1TGoKnQxGAXVnzE0Yqheh4Kek3yqzxyUN',
    url: 'https://drive.google.com/drive/u/0/folders/1TGoKnQxGAXVnzE0Yqheh4Kek3yqzxyUN',
    embedUrl: 'https://drive.google.com/embeddedfolderview?id=1TGoKnQxGAXVnzE0Yqheh4Kek3yqzxyUN#list',
    description: 'Main shared Drive folder containing all track subjects, labs, and previous exams.',
    requiresItiLogin: false,
    category: 'google' as const,
  },
  weeklySchedule: {
    key: 'weekly-schedule',
    title: 'Weekly Schedule Sheet',
    shortLabel: 'Schedule Sheet',
    spreadsheetId: '1OFy4w1f_FMhJKqr5JF5mQQUZUlUAASWt9GkQqztP4vs',
    gid: '683809958',
    url: 'https://docs.google.com/spreadsheets/d/1OFy4w1f_FMhJKqr5JF5mQQUZUlUAASWt9GkQqztP4vs/htmlview#gid=683809958',
    description: 'Supervisor-maintained schedule updated every Wednesday or Thursday.',
    requiresItiLogin: false,
    category: 'google' as const,
  },
  studentPortal: {
    key: 'grades-portal',
    title: 'Grades & Academic Portal',
    shortLabel: 'Grades Portal',
    url: 'https://apps.iti.gov.eg/ManagementSystem/intlogin.aspx?returnURL=https://apps.iti.gov.eg/ManagementSystem/Schedule/StudentView.aspx',
    description: 'Check official grades, attendance, and academic records. Requires ITI login.',
    requiresItiLogin: true,
    category: 'portal' as const,
  },
  problemsSheet: {
    key: 'problems-sheet',
    title: 'Problem-Solving Spreadsheet',
    shortLabel: 'Problems Sheet',
    spreadsheetId: '17R0KEQB9E54bQvfF3RHyz7nCfIKLT39mXrJrWA5h4So',
    gid: '2024562710',
    url: 'https://docs.google.com/spreadsheets/d/17R0KEQB9E54bQvfF3RHyz7nCfIKLT39mXrJrWA5h4So/edit?gid=2024562710#gid=2024562710',
    description: 'Daily problem-solving rotation, cohort completion matrix, and video links.',
    requiresItiLogin: false,
    category: 'google' as const,
  },
} as const;

// =============================================================================
// Daily Rotation & YouTube Helpers
// =============================================================================

export type VideoReviewStatus =
  | 'NOT_SUBMITTED'
  | 'SUBMITTED'
  | 'UNDER_REVIEW'
  | 'APPROVED'
  | 'NEEDS_CORRECTION';

export interface ParsedYouTubeVideo {
  videoId: string;
  normalizedUrl: string;
  embedUrl: string;
  thumbnailUrl: string;
}

/**
 * Validates and extracts a YouTube video ID from standard, short, embed, shorts, or live URLs.
 * Returns null for invalid or non-YouTube URLs.
 */
export function parseYouTubeUrl(raw: string | null | undefined): ParsedYouTubeVideo | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return null;
  }

  const host = parsed.hostname.replace(/^www\./i, '').replace(/^m\./i, '').toLowerCase();
  let candidateId: string | null = null;

  if (host === 'youtu.be') {
    candidateId = parsed.pathname.split('/').filter(Boolean)[0] ?? null;
  } else if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
    if (parsed.pathname === '/watch') {
      candidateId = parsed.searchParams.get('v');
    } else {
      const segments = parsed.pathname.split('/').filter(Boolean);
      if (
        segments.length >= 2 &&
        (segments[0] === 'embed' || segments[0] === 'shorts' || segments[0] === 'live' || segments[0] === 'v')
      ) {
        candidateId = segments[1];
      }
    }
  } else {
    return null;
  }

  if (!candidateId || !/^[a-zA-Z0-9_-]{11}$/.test(candidateId)) {
    return null;
  }

  return {
    videoId: candidateId,
    normalizedUrl: `https://www.youtube.com/watch?v=${candidateId}`,
    embedUrl: `https://www.youtube-nocookie.com/embed/${candidateId}?rel=0&modestbranding=1`,
    thumbnailUrl: `https://i.ytimg.com/vi/${candidateId}/hqdefault.jpg`,
  };
}

export const COMMUNITY_LINES = [
  'Wednesday has spoken. The schedule is updated.',
  'Two humans. A couple of problems. One YouTube video.',
  'Your turn is coming. Better warm up your keyboard.',
  'No problems solved yet. The compiler is waiting.',
  'Someone uploaded a resource. Your future self says thanks.',
  'You survived another week of Cloud Development.',
  'Remember: chmod 777 is a cry for help.',
  'Coffee status: 200 OK. Sleep status: 404 Not Found.',
] as const;

// =============================================================================
// Consistent Course Color Identities & Slug Helpers
// =============================================================================

export interface CourseColorPalette {
  bg: string;
  text: string;
  border: string;
  dot: string;
  hex: string;
}

const COURSE_PALETTES: CourseColorPalette[] = [
  { bg: 'bg-blue-500/12', text: 'text-blue-600 dark:text-blue-300', border: 'border-blue-500/30', dot: 'bg-blue-500', hex: '#3B82F6' },
  { bg: 'bg-purple-500/12', text: 'text-purple-600 dark:text-purple-300', border: 'border-purple-500/30', dot: 'bg-purple-500', hex: '#A855F7' },
  { bg: 'bg-emerald-500/12', text: 'text-emerald-600 dark:text-emerald-300', border: 'border-emerald-500/30', dot: 'bg-emerald-500', hex: '#10B981' },
  { bg: 'bg-orange-500/12', text: 'text-orange-600 dark:text-orange-300', border: 'border-orange-500/30', dot: 'bg-orange-500', hex: '#F97316' },
  { bg: 'bg-cyan-500/12', text: 'text-cyan-600 dark:text-cyan-300', border: 'border-cyan-500/30', dot: 'bg-cyan-500', hex: '#06B6D4' },
  { bg: 'bg-indigo-500/12', text: 'text-indigo-600 dark:text-indigo-300', border: 'border-indigo-500/30', dot: 'bg-indigo-500', hex: '#6366F1' },
  { bg: 'bg-rose-500/12', text: 'text-rose-600 dark:text-rose-300', border: 'border-rose-500/30', dot: 'bg-rose-500', hex: '#F43F5E' },
  { bg: 'bg-amber-500/12', text: 'text-amber-600 dark:text-amber-300', border: 'border-amber-500/30', dot: 'bg-amber-500', hex: '#F59E0B' },
];

export function getCourseColor(courseName: string): CourseColorPalette {
  const n = (courseName || '').toLowerCase();
  if (n.includes('network')) return COURSE_PALETTES[0];
  if (n.includes('database') || n.includes('sql')) return COURSE_PALETTES[1];
  if (n.includes('linux') || n.includes('red hat') || n.includes('bash') || n.includes('os') || n.includes('operating')) return COURSE_PALETTES[2];
  if (n.includes('oop') || n.includes('data structure') || n.includes('python') || n.includes('algorithm')) return COURSE_PALETTES[3];
  if (n.includes('english') || n.includes('communication')) return COURSE_PALETTES[4];
  if (n.includes('cloud') || n.includes('aws') || n.includes('docker') || n.includes('kubernetes')) return COURSE_PALETTES[5];
  if (n.includes('exam') || n.includes('test') || n.includes('quiz')) return COURSE_PALETTES[6];

  let hash = 0;
  for (let i = 0; i < n.length; i += 1) {
    hash = (hash * 31 + n.charCodeAt(i)) >>> 0;
  }
  return COURSE_PALETTES[hash % COURSE_PALETTES.length];
}

export function slugifyCourse(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

export function slugifyTitle(title: string): string {
  const base = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
  return base || 'item';
}

export type DeliveryMethodType =
  | 'GITHUB_REPO'
  | 'FILE_UPLOAD'
  | 'GOOGLE_DRIVE'
  | 'EXTERNAL_FORM'
  | 'TEXT_OR_URL'
  | 'IN_PERSON';

export type SubmissionReviewStatus =
  | 'DRAFT'
  | 'SUBMITTED'
  | 'UNDER_REVIEW'
  | 'NEEDS_REVISION'
  | 'APPROVED';

export interface TaskRequirementItem {
  id: string;
  title: string;
  details?: string;
  required: boolean;
  completed?: boolean;
}

export interface DeliveryConfigItem {
  id: string;
  method: DeliveryMethodType;
  label: string;
  description?: string;
  required: boolean;
  acceptedFormats?: string[];
  maxFileSizeMb?: number;
  instructions?: string;
  example?: string;
}

export interface SubmissionEntryItem {
  requirementId: string;
  method: DeliveryMethodType;
  label: string;
  url?: string | null;
  textValue?: string | null;
  assetIds?: string[];
  confirmedInPerson?: boolean;
}

const DELIVERY_METHOD_LABELS: Record<DeliveryMethodType, string> = {
  GITHUB_REPO: 'GitHub Repo',
  FILE_UPLOAD: 'File Upload',
  GOOGLE_DRIVE: 'Google Drive',
  EXTERNAL_FORM: 'External Form / Site',
  TEXT_OR_URL: 'Text / URL',
  IN_PERSON: 'In-Person Demo',
};

export function formatDeliveryMethodLabel(method: DeliveryMethodType): string {
  return DELIVERY_METHOD_LABELS[method] ?? method;
}

export function buildTaskShareMessage(params: {
  title: string;
  courseName?: string | null;
  dueDate?: string | null;
  timezone?: string | null;
  assignmentMode?: string | null;
  deliveryConfig?: DeliveryConfigItem[];
  requirements?: TaskRequirementItem[];
  url: string;
}): string {
  const lines: string[] = [`📌 *${params.title}*`];
  if (params.courseName) lines.push(`📚 Course: ${params.courseName}`);
  if (params.dueDate) {
    const d = new Date(params.dueDate);
    const formatted = Number.isNaN(d.getTime())
      ? params.dueDate
      : d.toLocaleString('en-US', {
          month: 'short',
          day: 'numeric',
          year: 'numeric',
          hour: '2-digit',
          minute: '2-digit',
          timeZone: params.timezone || 'Africa/Cairo',
        });
    lines.push(`⏰ Deadline: ${formatted} (${params.timezone || 'Africa/Cairo'})`);
  }
  lines.push(`👥 Assignment: ${params.assignmentMode === 'TEAM' ? 'Team Task' : 'Individual Task'}`);

  const methods = (params.deliveryConfig ?? []).map(
    (d) => `${d.label} (${d.required ? 'Required' : 'Optional'})`,
  );
  if (methods.length > 0) {
    lines.push(`📦 Delivery: ${methods.join(', ')}`);
  }

  const keyReqs = (params.requirements ?? [])
    .filter((r) => r.required)
    .slice(0, 3)
    .map((r) => `• ${r.title}`);
  if (keyReqs.length > 0) {
    lines.push(`✅ Key Requirements:\n${keyReqs.join('\n')}`);
  }

  lines.push(`🔗 Open Brief: ${params.url}`);
  return lines.join('\n');
}

export function buildProjectShareMessage(params: {
  title: string;
  courseName?: string | null;
  dueDate?: string | null;
  timezone?: string | null;
  teamSize?: number | null;
  url: string;
}): string {
  const lines: string[] = [`🚀 *Project: ${params.title}*`];
  if (params.courseName) lines.push(`📚 Course: ${params.courseName}`);
  if (params.dueDate) {
    const d = new Date(params.dueDate);
    const formatted = Number.isNaN(d.getTime())
      ? params.dueDate
      : d.toLocaleString('en-US', {
          month: 'short',
          day: 'numeric',
          year: 'numeric',
          timeZone: params.timezone || 'Africa/Cairo',
        });
    lines.push(`⏰ Target Deadline: ${formatted} (${params.timezone || 'Africa/Cairo'})`);
  }
  if (params.teamSize) lines.push(`👥 Team Size: ${params.teamSize} students`);
  lines.push(`🔗 Open Project Brief: ${params.url}`);
  return lines.join('\n');
}
