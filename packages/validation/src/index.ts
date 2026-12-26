import { z } from 'zod';

export const safeUrlSchema = z
  .string()
  .trim()
  .url('Must be a valid URL')
  .max(2048)
  .refine(
    (value) => {
      try {
        const u = new URL(value);
        return u.protocol === 'https:' || u.protocol === 'http:';
      } catch {
        return false;
      }
    },
    { message: 'Only http:// and https:// URLs are allowed' },
  );

export const optionalSafeUrlSchema = z
  .union([safeUrlSchema, z.literal(''), z.null(), z.undefined()])
  .transform((val) => (!val ? null : val));

export const paginationQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

// Auth & Persona
export const createPersonaSchema = z.object({
  nickname: z
    .string()
    .trim()
    .min(2, 'Nickname must be at least 2 characters')
    .max(28, 'Nickname must be at most 28 characters')
    .regex(/^[a-zA-Z0-9_.-]+$/, 'Use letters, numbers, underscores, dots, or hyphens only'),
  avatar: z.string().trim().min(1).max(32).default('penguin'),
  title: z.string().trim().min(2).max(60).default('Linux Enthusiast'),
  favoriteTech: z.string().trim().max(40).optional().nullable(),
  bio: z.string().trim().max(240).optional().nullable(),
  isPublic: z.boolean().default(true),
});

export const updateProfileSchema = z.object({
  nickname: z
    .string()
    .trim()
    .min(2)
    .max(28)
    .regex(/^[a-zA-Z0-9_.-]+$/, 'Use letters, numbers, underscores, dots, or hyphens only')
    .optional(),
  avatar: z.string().trim().min(1).max(32).optional(),
  avatarUrl: optionalSafeUrlSchema,
  avatarAssetId: z.string().trim().optional().nullable(),
  title: z.string().trim().min(2).max(60).optional(),
  favoriteTech: z.string().trim().max(40).optional().nullable(),
  bio: z.string().trim().max(240).optional().nullable(),
  isPublic: z.boolean().optional(),
});

export const recoverPersonaSchema = z.object({
  nickname: z.string().trim().min(2).max(28),
  recoveryCode: z.string().trim().min(8).max(128),
});

export const elevateAdminSchema = z.object({
  secret: z.string().trim().min(8).max(256),
});

// Problems & Progress
export const progressStatusSchema = z.enum([
  'NOT_STARTED',
  'IN_PROGRESS',
  'SOLVED',
  'NEED_HELP',
  'REVIEWED',
]);

export const updateProblemProgressSchema = z.object({
  status: progressStatusSchema,
  notes: z.string().trim().max(2000).optional().nullable(),
  solutionUrl: optionalSafeUrlSchema,
  leetcodeUrl: optionalSafeUrlSchema,
});

export const createHelpRequestSchema = z.object({
  message: z.string().trim().min(5, 'Describe where you are stuck (min 5 chars)').max(1000),
});

// Resources
export const createResourceSchema = z.object({
  title: z.string().trim().min(2).max(140),
  description: z.string().trim().max(600).optional().nullable(),
  subject: z.string().trim().min(2).max(60),
  fileCategory: z.string().trim().min(2).max(30).default('LINK'),
  webViewLink: safeUrlSchema,
  folderPath: z.string().trim().max(200).optional().nullable(),
  contributor: z.string().trim().max(80).optional().nullable(),
});

// Exams & Reminders
export const createExamSchema = z.object({
  title: z.string().trim().min(2).max(140),
  subject: z.string().trim().min(2).max(60),
  examType: z.enum(['EXAM', 'QUIZ', 'PROJECT', 'ASSIGNMENT', 'MILESTONE']).default('EXAM'),
  description: z.string().trim().max(1000).optional().nullable(),
  startsAt: z.string().datetime({ offset: true }).or(z.string().datetime()),
  endsAt: z.string().datetime({ offset: true }).or(z.string().datetime()).optional().nullable(),
  location: z.string().trim().max(140).optional().nullable(),
  syllabus: z.string().trim().max(1000).optional().nullable(),
  relatedResourceIds: z.array(z.string().trim()).max(20).default([]),
});

export const createReminderSchema = z.object({
  title: z.string().trim().min(2).max(140).optional(),
  remindAt: z.string().datetime({ offset: true }).or(z.string().datetime()),
});

// Announcements
export const createAnnouncementSchema = z.object({
  title: z.string().trim().min(3).max(160),
  body: z.string().trim().min(5).max(4000),
  category: z.string().trim().min(2).max(40).default('General'),
  priority: z.enum(['LOW', 'NORMAL', 'HIGH', 'URGENT']).default('NORMAL'),
  pinned: z.boolean().optional(),
  verification: z.enum(['OFFICIAL', 'MODERATOR_CONFIRMED', 'COMMUNITY_REPORT']).optional(),
});

// Notification preferences
export const updateNotificationPrefsSchema = z.object({
  scheduleChanges: z.boolean().optional(),
  announcements: z.boolean().optional(),
  examReminders: z.boolean().optional(),
  problemDeadlines: z.boolean().optional(),
  communityReplies: z.boolean().optional(),
});

// Bus routes & confirmations
export const createBusRouteSchema = z.object({
  name: z.string().trim().min(2).max(120),
  departurePoint: z.string().trim().min(2).max(120),
  destination: z.string().trim().min(2).max(120),
  scheduleTimes: z.array(z.string().trim().min(1).max(30)).max(20),
  bookingPortalUrl: optionalSafeUrlSchema,
  bookingDeadlineNote: z.string().trim().max(240).optional().nullable(),
  statusNote: z.string().trim().max(240).optional().nullable(),
});

export const createBusConfirmationSchema = z.object({
  status: z.enum(['BOOKING_OPEN', 'SEATS_AVAILABLE', 'FULL', 'DELAYED', 'DEPARTED']),
  note: z.string().trim().max(280).optional().nullable(),
});

// Community
export const createPostSchema = z.object({
  category: z.enum(['QUESTION', 'DISCUSSION', 'STUDY_TIP', 'SHARED_NOTE', 'SHOWCASE']),
  title: z.string().trim().min(4).max(160),
  body: z.string().trim().min(10).max(6000),
  tags: z.array(z.string().trim().min(1).max(24)).max(6).default([]),
  codeSnippet: z.string().max(4000).optional().nullable(),
  externalUrl: optionalSafeUrlSchema,
});

export const createCommentSchema = z.object({
  body: z.string().trim().min(2).max(2000),
});

// Reports
export const createReportSchema = z.object({
  targetType: z.enum(['POST', 'COMMENT', 'RESOURCE', 'ANNOUNCEMENT', 'HELP_REQUEST']),
  targetId: z.string().trim().min(1).max(120),
  reason: z.string().trim().min(3).max(120),
  details: z.string().trim().max(1000).optional().nullable(),
});

export const resolveReportSchema = z.object({
  status: z.enum(['REVIEWED', 'RESOLVED', 'DISMISSED']),
});

// Command vault
export const createCommandSchema = z.object({
  category: z.string().trim().min(2).max(40),
  title: z.string().trim().min(2).max(120),
  command: z.string().trim().min(1).max(600),
  explanation: z.string().trim().min(4).max(1000),
  example: z.string().trim().min(1).max(1000),
  tags: z.array(z.string().trim().min(1).max(24)).max(8).default([]),
});

// Admin & Integrations
export const updateColumnMappingSchema = z.object({
  sourceId: z.string().trim().max(200).optional(),
  sheetName: z.string().trim().max(120).optional().nullable(),
  isEnabled: z.boolean().optional(),
  columnMapping: z.record(z.array(z.string().trim().min(1).max(60))),
});

export const updateUserRoleSchema = z.object({
  role: z.enum([
    'VISITOR',
    'MEMBER',
    'MODERATOR',
    'COURSE_INSTRUCTOR',
    'TRACK_LEADER',
    'SUPERVISOR',
    'ADMIN',
  ]),
  rosterMemberId: z.string().trim().optional().nullable(),
});

// =============================================================================
// Daily Rotation (Code & Explain), Roster & YouTube Video Submissions
// =============================================================================

export const videoReviewStatusSchema = z.enum([
  'NOT_SUBMITTED',
  'SUBMITTED',
  'UNDER_REVIEW',
  'APPROVED',
  'NEEDS_CORRECTION',
]);

export const youtubeUrlSchema = z
  .string()
  .trim()
  .url('Enter a valid YouTube URL')
  .max(512)
  .refine(
    (value) => {
      try {
        const u = new URL(value);
        if (u.protocol !== 'https:' && u.protocol !== 'http:') return false;
        const host = u.hostname.replace(/^www\./i, '').replace(/^m\./i, '').toLowerCase();
        if (host === 'youtu.be') {
          const id = u.pathname.split('/').filter(Boolean)[0];
          return Boolean(id && /^[a-zA-Z0-9_-]{11}$/.test(id));
        }
        if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
          if (u.pathname === '/watch') {
            const id = u.searchParams.get('v');
            return Boolean(id && /^[a-zA-Z0-9_-]{11}$/.test(id));
          }
          const parts = u.pathname.split('/').filter(Boolean);
          return (
            parts.length >= 2 &&
            ['embed', 'shorts', 'live', 'v'].includes(parts[0]) &&
            /^[a-zA-Z0-9_-]{11}$/.test(parts[1])
          );
        }
        return false;
      } catch {
        return false;
      }
    },
    { message: 'Must be a valid YouTube video URL (youtube.com/watch?v=..., youtu.be/..., or /shorts/...)' },
  );

export const cohortMemberCreateSchema = z.object({
  displayName: z.string().trim().min(2).max(60),
  nickname: z.string().trim().max(40).optional().nullable(),
  avatar: z.string().trim().min(1).max(32).default('penguin'),
  isActive: z.boolean().default(true),
  githubUrl: optionalSafeUrlSchema,
  youtubeChannelUrl: optionalSafeUrlSchema,
  sortOrder: z.number().int().min(0).max(500).optional(),
});

export const cohortMemberUpdateSchema = cohortMemberCreateSchema.partial();

export const cohortImportSchema = z.object({
  members: z.array(cohortMemberCreateSchema).min(1).max(100),
});

export const rotationSettingsSchema = z.object({
  activeWeekdays: z.array(z.number().int().min(0).max(6)).min(1).max(7),
  studentsPerDay: z.number().int().min(1).max(4).default(2),
  timezone: z.string().trim().min(2).max(64).default('Africa/Cairo'),
  submissionDeadlineHour: z.number().int().min(0).max(23).default(23),
  rotationStartDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().nullable(),
});

export const trainingDayOverrideSchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD format'),
  isTrainingDay: z.boolean(),
  reason: z.string().trim().max(200).optional().nullable(),
});

export const rotationAbsenceSchema = z.object({
  memberId: z.string().trim().min(1),
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD format'),
  endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD format'),
  reason: z.string().trim().max(240).optional().nullable(),
});

export const generateRotationSchema = z.object({
  fromDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD format'),
  days: z.number().int().min(1).max(60).default(14),
});

export const reassignSlotSchema = z.object({
  newMemberId: z.string().trim().min(1),
  reason: z.string().trim().min(3).max(240),
});

export const videoSubmissionSchema = z.object({
  youtubeUrl: youtubeUrlSchema,
  title: z.string().trim().min(3).max(180),
  description: z.string().trim().max(1500).optional().nullable(),
  slotId: z.string().trim().optional().nullable(),
  problemIds: z.array(z.string().trim()).max(10).default([]),
});

export const videoReviewSchema = z.object({
  status: z.enum(['UNDER_REVIEW', 'APPROVED', 'NEEDS_CORRECTION']),
  reviewNote: z.string().trim().max(600).optional().nullable(),
});

// =============================================================================
// Unified Calendar Events, Tasks, Course Artifacts & Web Push
// =============================================================================

export const visibilitySchema = z.enum(['OFFICIAL', 'COHORT', 'PERSONAL']);

export const createCalendarEventSchema = z.object({
  title: z.string().trim().min(2).max(160),
  description: z.string().trim().max(1500).optional().nullable(),
  eventType: z
    .enum(['EXAM', 'ASSIGNMENT', 'DEADLINE', 'STUDY_SESSION', 'PROJECT', 'WORKSHOP', 'MEETING', 'PERSONAL_TASK', 'RESOURCE', 'OTHER'])
    .default('STUDY_SESSION'),
  visibility: visibilitySchema.default('PERSONAL'),
  courseName: z.string().trim().max(100).optional().nullable(),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD format'),
  startTime: z.string().trim().max(10).optional().nullable(),
  endTime: z.string().trim().max(10).optional().nullable(),
  isAllDay: z.boolean().default(false),
  location: z.string().trim().max(160).optional().nullable(),
  url: optionalSafeUrlSchema,
  tags: z.array(z.string().trim().min(1).max(30)).max(8).default([]),
});

export const updateCalendarEventSchema = createCalendarEventSchema.partial();

export const createTaskSchema = z.object({
  title: z.string().trim().min(2).max(160),
  description: z.string().trim().max(1500).optional().nullable(),
  courseName: z.string().trim().max(100).optional().nullable(),
  visibility: z.enum(['COHORT', 'PERSONAL']).default('PERSONAL'),
  dueDate: z.string().datetime({ offset: true }).or(z.string().regex(/^\d{4}-\d{2}-\d{2}$/)).optional().nullable(),
  priority: z.enum(['LOW', 'MEDIUM', 'HIGH', 'URGENT']).default('MEDIUM'),
  status: z.enum(['TODO', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED']).default('TODO'),
  linkedUrl: optionalSafeUrlSchema,
  checklist: z.array(z.object({ text: z.string().trim().min(1).max(160), done: z.boolean() })).max(20).default([]),
});

export const updateTaskSchema = createTaskSchema.partial();

export const createArtifactSchema = z.object({
  courseName: z.string().trim().min(2).max(100),
  title: z.string().trim().min(2).max(160),
  url: safeUrlSchema,
  description: z.string().trim().max(800).optional().nullable(),
  category: z.enum(['DRIVE', 'DOC', 'SHEET', 'PDF', 'VIDEO', 'GITHUB', 'ARTICLE', 'COURSE', 'CODE', 'LINK']).default('LINK'),
  visibility: z.enum(['COHORT', 'PERSONAL']).default('COHORT'),
  tags: z.array(z.string().trim().min(1).max(30)).max(8).default([]),
});

export const pushSubscriptionSchema = z.object({
  endpoint: safeUrlSchema,
  keys: z.object({
    p256dh: z.string().min(10).max(500),
    auth: z.string().min(8).max(200),
  }),
});

// =============================================================================
// Problem-Solving Slot Progress & LeetCode Tracking
// =============================================================================

export const slotStatusSchema = z.enum([
  'SCHEDULED',
  'IN_PROGRESS',
  'SOLVED',
  'SKIPPED',
  'REASSIGNED',
]);

export const updateSlotProgressSchema = z.object({
  slotStatus: slotStatusSchema.optional(),
  solved: z.boolean().optional(),
  problemUrl: optionalSafeUrlSchema,
  submissionUrl: optionalSafeUrlSchema,
  memberId: z.string().trim().optional(),
});

// =============================================================================
// Projects & Project Teams
// =============================================================================

export const projectStatusSchema = z.enum([
  'PLANNING',
  'ACTIVE',
  'IN_REVIEW',
  'COMPLETED',
  'ARCHIVED',
]);

export const projectResourceItemSchema = z.object({
  title: z.string().trim().min(1).max(160),
  url: safeUrlSchema,
  kind: z.string().trim().max(40).default('LINK'),
});

export const createProjectSchema = z.object({
  title: z.string().trim().min(3).max(180),
  description: z.string().trim().max(4000).optional().nullable(),
  courseName: z.string().trim().max(120).optional().nullable(),
  objectives: z.string().trim().max(6000).optional().nullable(),
  instructions: z.string().trim().max(12000).optional().nullable(),
  startDate: z.string().optional().nullable(),
  dueDate: z.string().optional().nullable(),
  timezone: z.string().trim().min(2).max(64).default('Africa/Cairo'),
  status: projectStatusSchema.default('ACTIVE'),
  teamSize: z.coerce.number().int().min(1).max(22).default(2),
  maxTeams: z.coerce.number().int().min(1).max(30).optional().nullable(),
  resources: z.array(projectResourceItemSchema).max(20).default([]),
  isPublicShared: z.boolean().default(false),
});

export const updateProjectSchema = createProjectSchema.partial();

export const createProjectTeamSchema = z.object({
  name: z.string().trim().min(2).max(80),
  code: z.string().trim().max(24).optional().nullable(),
  memberIds: z.array(z.string().trim().min(1)).max(25).default([]),
  leaderMemberId: z.string().trim().optional().nullable(),
  notes: z.string().trim().max(1000).optional().nullable(),
});

export const updateProjectTeamSchema = z.object({
  name: z.string().trim().min(2).max(80).optional(),
  memberIds: z.array(z.string().trim().min(1)).max(25).optional(),
  leaderMemberId: z.string().trim().optional().nullable(),
  notes: z.string().trim().max(1000).optional().nullable(),
  reason: z.string().trim().max(240).optional().nullable(),
});

export const autoFormTeamsSchema = z.object({
  teamSize: z.coerce.number().int().min(1).max(22).optional(),
  prefix: z.string().trim().min(2).max(40).default('Team'),
});

// =============================================================================
// Centralized Cloudinary Storage (Signed Direct Upload + Asset Registry)
// =============================================================================

export const storageCategorySchema = z.enum([
  'PROFILE_AVATAR',
  'COURSE_IMAGE',
  'TASK_ATTACHMENT',
  'PROJECT_ATTACHMENT',
  'PROJECT_SUBMISSION',
  'LEARNING_MATERIAL',
]);

export const storageAuthorizeSchema = z.object({
  category: storageCategorySchema,
  filename: z.string().trim().min(1).max(220),
  mimeType: z.string().trim().min(3).max(120),
  sizeBytes: z.coerce.number().int().min(1).max(50 * 1024 * 1024),
  targetId: z.string().trim().max(120).optional().nullable(),
});

export const storageRegisterSchema = z.object({
  intentId: z.string().trim().min(1).max(120),
  title: z.string().trim().min(1).max(180).optional().nullable(),
});

// =============================================================================
// Task Briefs, Flexible Delivery Config, Submissions, Sharing & Instructors
// =============================================================================

export const taskRequirementSchema = z.object({
  id: z.string().trim().min(1).max(64),
  title: z.string().trim().min(1).max(180),
  details: z.string().trim().max(1200).optional().default(''),
  required: z.boolean().default(true),
  completed: z.boolean().optional().default(false),
});

export const deliveryMethodTypeSchema = z.enum([
  'GITHUB_REPO',
  'FILE_UPLOAD',
  'GOOGLE_DRIVE',
  'EXTERNAL_FORM',
  'TEXT_OR_URL',
  'IN_PERSON',
]);

export const deliveryConfigItemSchema = z.object({
  id: z.string().trim().min(1).max(64),
  method: deliveryMethodTypeSchema,
  label: z.string().trim().min(1).max(160),
  description: z.string().trim().max(800).optional().default(''),
  required: z.boolean().default(true),
  acceptedFormats: z.array(z.string().trim().min(1).max(20)).max(20).optional().default([]),
  maxFileSizeMb: z.coerce.number().int().min(1).max(50).optional().default(15),
  instructions: z.string().trim().max(1000).optional().default(''),
  example: z.string().trim().max(300).optional().default(''),
});

export const submissionEntrySchema = z.object({
  requirementId: z.string().trim().min(1).max(64),
  method: deliveryMethodTypeSchema,
  label: z.string().trim().min(1).max(160),
  url: optionalSafeUrlSchema,
  textValue: z.string().trim().max(8000).optional().nullable(),
  assetIds: z.array(z.string().trim().min(1).max(120)).max(15).optional().default([]),
  confirmedInPerson: z.boolean().optional().default(false),
});

export const submitTaskSchema = z.object({
  mode: z.enum(['DRAFT', 'SUBMIT']).default('SUBMIT'),
  projectTeamId: z.string().trim().optional().nullable(),
  notes: z.string().trim().max(4000).optional().nullable(),
  entries: z.array(submissionEntrySchema).max(25).default([]),
});

export const reviewSubmissionSchema = z.object({
  status: z.enum(['UNDER_REVIEW', 'NEEDS_REVISION', 'APPROVED']),
  feedback: z.string().trim().max(4000).optional().nullable(),
});

export const shareConfigSchema = z.object({
  isPublicShared: z.boolean().optional(),
  regenerateToken: z.boolean().optional().default(false),
});

export const assignCourseInstructorSchema = z.object({
  userId: z.string().trim().min(1),
  courseName: z.string().trim().min(2).max(120),
});
