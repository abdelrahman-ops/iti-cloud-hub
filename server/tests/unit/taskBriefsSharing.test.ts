import { describe, expect, it, vi } from 'vitest';
import type { PrismaClient } from '@prisma/client';
import {
	buildProjectShareMessage,
	buildTaskShareMessage,
	canManageProjectsRole,
} from '@cloudhub/shared';
import {
	assignCourseInstructorSchema,
	deliveryConfigItemSchema,
	reviewSubmissionSchema,
	shareConfigSchema,
	submitTaskSchema,
	taskRequirementSchema,
} from '@cloudhub/validation';
import { canManageTaskRecord, isCourseInstructorForCourse } from '../../src/lib/auth.js';
import { buildApp } from '../../src/app.js';
import { getEnv } from '../../src/config/index.js';

function makeTestEnv() {
	return getEnv({
		DATABASE_URL: 'postgresql://postgres:postgres@localhost:5432/cloudhub',
		NODE_ENV: 'test',
		SESSION_SECRET: 'test-secret-that-is-long-enough-12345',
		ADMIN_ELEVATION_SECRET: 'admin-secret-123456',
	});
}

describe('Task Briefs, Delivery Config & Share Formatting', () => {
	it('validates structured requirements and multi-method delivery config', () => {
		const req = taskRequirementSchema.parse({
			id: 'req-1',
			title: 'Idempotent script',
			details: 'Running twice must not fail',
			required: true,
		});
		expect(req.required).toBe(true);

		const gh = deliveryConfigItemSchema.parse({
			id: 'del-1',
			method: 'GITHUB_REPO',
			label: 'GitHub Repo',
			required: true,
		});
		const zip = deliveryConfigItemSchema.parse({
			id: 'del-2',
			method: 'FILE_UPLOAD',
			label: 'ZIP Archive',
			required: true,
			acceptedFormats: ['.zip'],
			maxFileSizeMb: 15,
		});
		const video = deliveryConfigItemSchema.parse({
			id: 'del-3',
			method: 'GOOGLE_DRIVE',
			label: 'Demo Video',
			required: false,
		});
		expect([gh.method, zip.method, video.method]).toEqual([
			'GITHUB_REPO',
			'FILE_UPLOAD',
			'GOOGLE_DRIVE',
		]);
	});

	it('generates dynamic WhatsApp/Telegram share summaries for tasks and projects', () => {
		const taskMsg = buildTaskShareMessage({
			title: 'Bash Automation Lab',
			courseName: 'Red Hat System Administration I',
			dueDate: '2026-12-30T21:59:00Z',
			timezone: 'Africa/Cairo',
			assignmentMode: 'TEAM',
			deliveryConfig: [
				{ id: '1', method: 'GITHUB_REPO', label: 'GitHub Repo', required: true },
				{ id: '2', method: 'FILE_UPLOAD', label: 'ZIP Archive', required: true },
				{ id: '3', method: 'GOOGLE_DRIVE', label: 'Demo Video', required: false },
			],
			requirements: [
				{ id: 'r1', title: 'Include README.md', required: true },
				{ id: 'r2', title: 'Pass shellcheck', required: true },
			],
			url: 'https://cloudhub.dev/tasks/bash-automation-lab',
		});

		expect(taskMsg).toContain('Bash Automation Lab');
		expect(taskMsg).toContain('Red Hat System Administration I');
		expect(taskMsg).toContain('Africa/Cairo');
		expect(taskMsg).toContain('Team Task');
		expect(taskMsg).toContain('GitHub Repo (Required)');
		expect(taskMsg).toContain('Demo Video (Optional)');
		expect(taskMsg).toContain('Include README.md');
		expect(taskMsg).toContain('https://cloudhub.dev/tasks/bash-automation-lab');

		const projMsg = buildProjectShareMessage({
			title: 'Cloud Infrastructure Capstone',
			courseName: 'Cloud Computing',
			dueDate: '2027-01-15T21:59:00Z',
			timezone: 'Africa/Cairo',
			teamSize: 3,
			url: 'https://cloudhub.dev/projects/cloud-infrastructure-capstone',
		});
		expect(projMsg).toContain('Cloud Infrastructure Capstone');
		expect(projMsg).toContain('Team Size: 3 students');
	});

	it('validates submission, review, share, and instructor schemas', () => {
		expect(
			submitTaskSchema.safeParse({
				mode: 'SUBMIT',
				entries: [
					{
						requirementId: 'del-1',
						method: 'GITHUB_REPO',
						label: 'GitHub Repo',
						url: 'https://github.com/iti/bash-lab',
					},
				],
			}).success,
		).toBe(true);

		expect(
			reviewSubmissionSchema.safeParse({
				status: 'APPROVED',
				feedback: 'Clean scripts and great README!',
			}).success,
		).toBe(true);

		expect(
			shareConfigSchema.safeParse({ isPublicShared: true, regenerateToken: true }).success,
		).toBe(true);

		expect(
			assignCourseInstructorSchema.safeParse({
				userId: 'user-99',
				courseName: 'Computer Networks',
			}).success,
		).toBe(true);
	});
});

describe('Course Instructor DB-Backed Authorization', () => {
	it('grants management to assigned COURSE_INSTRUCTOR only for their assigned course', async () => {
		expect(canManageProjectsRole('COURSE_INSTRUCTOR')).toBe(true);

		const findUnique = vi.fn(async ({ where }: { where: { userId_courseSlug: { userId: string; courseSlug: string } } }) => {
			if (
				where.userId_courseSlug.userId === 'inst-1' &&
				where.userId_courseSlug.courseSlug === 'computer-networks'
			) {
				return { id: 'assign-1', userId: 'inst-1', courseSlug: 'computer-networks' };
			}
			return null;
		});

		const prisma = {
			courseInstructorAssignment: { findUnique },
		} as unknown as PrismaClient;

		const instructor = { id: 'inst-1', role: 'COURSE_INSTRUCTOR' };
		const student = { id: 'stu-1', role: 'MEMBER' };

		expect(await isCourseInstructorForCourse(prisma, instructor, 'Computer Networks')).toBe(true);
		expect(await isCourseInstructorForCourse(prisma, instructor, 'Database Fundamentals')).toBe(false);
		expect(await isCourseInstructorForCourse(prisma, student, 'Computer Networks')).toBe(false);

		expect(
			await canManageTaskRecord(prisma, instructor, {
				ownerId: 'someone-else',
				courseName: 'Computer Networks',
			}),
		).toBe(true);

		expect(
			await canManageTaskRecord(prisma, instructor, {
				ownerId: 'someone-else',
				courseName: 'Database Fundamentals',
			}),
		).toBe(false);

		expect(
			await canManageTaskRecord(prisma, student, {
				ownerId: 'someone-else',
				courseName: 'Computer Networks',
			}),
		).toBe(false);
	});
});

describe('Public Task Sharing Privacy & Revocation (HTTP)', () => {
	it('returns sanitized brief when public sharing is enabled and blocks when disabled or revoked', async () => {
		const sampleTask = {
			id: 'task-1',
			slug: 'linux-system-administration',
			ownerId: 'inst-1',
			ownerName: 'Eng. Ahmed',
			visibility: 'COHORT',
			title: 'Linux System Administration',
			summary: 'Configure users, permissions, and systemd services.',
			description: 'Full description',
			instructions: '1. Create user\n2. Enable service',
			completionCriteria: 'Service active',
			taskType: 'LAB',
			courseName: 'Red Hat System Administration I',
			topic: 'Systemd',
			startDate: null,
			dueDate: new Date('2026-12-30T21:59:00Z'),
			timezone: 'Africa/Cairo',
			estimatedMinutes: 90,
			priority: 'HIGH',
			status: 'TODO',
			assignmentMode: 'INDIVIDUAL',
			allowResubmission: true,
			isDraft: false,
			isPublicShared: true,
			shareToken: 'valid-token-123',
			sharedAt: new Date(),
			linkedUrl: null,
			tags: ['linux'],
			requirements: [{ id: 'r1', title: 'Unit file', required: true }],
			deliveryConfig: [{ id: 'd1', method: 'GITHUB_REPO', label: 'GitHub Repo', required: true }],
			project: null,
			attachments: [
				{
					id: 'att-priv',
					kind: 'UPLOAD',
					title: 'Private Upload.pdf',
					filename: 'Private Upload.pdf',
					externalUrl: null,
					mimeType: 'application/pdf',
					sizeBytes: 1000,
				},
				{
					id: 'att-pub',
					kind: 'GITHUB_LINK',
					title: 'Starter Repo',
					filename: null,
					externalUrl: 'https://github.com/iti/starter',
					mimeType: null,
					sizeBytes: null,
				},
			],
			createdAt: new Date(),
			updatedAt: new Date(),
		};

		let currentTask = { ...sampleTask };

		const mockPrisma = {
			task: {
				findFirst: vi.fn(async () => currentTask),
			},
			session: {
				findUnique: vi.fn(async () => null),
			},
		} as unknown as PrismaClient;

		const app = await buildApp({ prisma: mockPrisma, env: makeTestEnv() });

		// 1. Valid public brief
		const res1 = await app.inject({
			method: 'GET',
			url: '/api/v1/public/tasks/linux-system-administration',
		});
		expect(res1.statusCode).toBe(200);
		const body1 = res1.json();
		expect(body1.ok).toBe(true);
		expect(body1.data.task.title).toBe('Linux System Administration');
		// Must never expose private submissions, comments, or uploaded private attachments
		expect(body1.data.task.submissions).toBeUndefined();
		expect(body1.data.task.comments).toBeUndefined();
		expect(body1.data.task.activities).toBeUndefined();
		expect(body1.data.task.publicResources).toHaveLength(1);
		expect(body1.data.task.publicResources[0].title).toBe('Starter Repo');

		// 2. Revoked share token rejected
		const resRevoked = await app.inject({
			method: 'GET',
			url: '/api/v1/public/tasks/linux-system-administration?token=old-token',
		});
		expect(resRevoked.statusCode).toBe(403);

		// 3. Disabled public sharing returns 404
		currentTask = { ...sampleTask, isPublicShared: false };
		const resDisabled = await app.inject({
			method: 'GET',
			url: '/api/v1/public/tasks/linux-system-administration',
		});
		expect(resDisabled.statusCode).toBe(404);

		// 4. Draft task never exposed publicly even if flag is true
		currentTask = { ...sampleTask, isPublicShared: true, isDraft: true };
		const resDraft = await app.inject({
			method: 'GET',
			url: '/api/v1/public/tasks/linux-system-administration',
		});
		expect(resDraft.statusCode).toBe(404);

		await app.close();
	});
});
