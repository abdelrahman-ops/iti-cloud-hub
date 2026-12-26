import type { PrismaClient, Prisma, SyncTrigger } from '@prisma/client';
import type { AppEnv } from '../config/index.js';
import { NotificationService } from '../lib/notifications.js';
import type { ProblemColumnMapping, ScheduleColumnMapping } from '@cloudhub/shared';
import { classifyDriveFile } from './driveClient.js';
import { createGoogleAuthClient } from './googleAuth.js';
import { isWeeklyTabTitle, LiveGoogleSheetsReader, PublicCsvSheetsReader } from './sheetsClient.js';
import { parseProblemRows } from './problemParser.js';
import { isItiRotationSheet, parseRotationSheet } from './rotationSheetParser.js';
import { computeScheduleChecksum, diffScheduleEvents } from './scheduleDiff.js';
import { parseScheduleRows } from './scheduleParser.js';
import { AVATAR_PRESETS, parseYouTubeUrl } from '@cloudhub/shared';
import {
  MalformedSheetError,
  MissingCredentialsError,
  SyncConflictError,
  type GoogleDriveReader,
  type GoogleSheetsReader,
  type SyncRunOutcome,
} from './types.js';

const activeSyncLocks = new Set<string>();
const STALE_SYNC_LOCK_MS = 5 * 60 * 1000;

export function buildSheetsReader(env: AppEnv): GoogleSheetsReader {
  if (env.GOOGLE_AUTH_MODE === 'public_csv') {
    return new PublicCsvSheetsReader();
  }
  if (env.GOOGLE_AUTH_MODE === 'api_key') {
    return new LiveGoogleSheetsReader(env.GOOGLE_API_KEY);
  }
  return new LiveGoogleSheetsReader(createGoogleAuthClient(env));
}

function inferSubjectFromFolder(folderPath: string | undefined, fileName: string): string {
  if (folderPath) {
    const first = folderPath.split('/')[0]?.trim();
    if (first) return first;
  }
  const lower = fileName.toLowerCase();
  if (lower.includes('linux') || lower.includes('bash')) return 'Linux';
  if (lower.includes('docker')) return 'Docker';
  if (lower.includes('kubernetes') || lower.includes('k8s')) return 'Kubernetes';
  if (lower.includes('aws') || lower.includes('iam') || lower.includes('vpc')) return 'AWS';
  if (lower.includes('terraform')) return 'Terraform';
  if (lower.includes('git')) return 'Git';
  if (lower.includes('network')) return 'Networking';
  if (lower.includes('exam') || lower.includes('midterm') || lower.includes('quiz')) return 'Exams';
  return 'General';
}

export class SyncService {
  constructor(private readonly prisma: PrismaClient) {}

  private async acquireLock(integrationId: string, integrationKey: string): Promise<void> {
    if (activeSyncLocks.has(integrationKey)) {
      throw new SyncConflictError(integrationKey);
    }
    const staleCutoff = new Date(Date.now() - STALE_SYNC_LOCK_MS);
    const activeDbRun = await this.prisma.syncRun.findFirst({
      where: {
        integrationId,
        status: 'RUNNING',
        startedAt: { gt: staleCutoff },
      },
      select: { id: true },
    });
    if (activeDbRun) {
      throw new SyncConflictError(integrationKey);
    }
    activeSyncLocks.add(integrationKey);
  }

  private releaseLock(integrationKey: string): void {
    activeSyncLocks.delete(integrationKey);
  }

  async syncSchedule(params: {
    integrationKey: string;
    reader: GoogleSheetsReader;
    trigger: SyncTrigger;
    triggeredByUserId?: string;
    notifyUsers?: boolean;
  }): Promise<SyncRunOutcome> {
    const integration = await this.prisma.externalIntegration.findUnique({
      where: { key: params.integrationKey },
    });
    if (!integration) {
      throw new Error(`Integration "${params.integrationKey}" not found.`);
    }

    await this.acquireLock(integration.id, integration.key);
    try {
      return await this.runSyncScheduleInner(integration, params);
    } finally {
      this.releaseLock(integration.key);
    }
  }

  private async runSyncScheduleInner(
    integration: {
      id: string;
      key: string;
      sourceId: string;
      sheetName: string | null;
      columnMapping: Prisma.JsonValue;
    },
    params: {
      integrationKey: string;
      reader: GoogleSheetsReader;
      trigger: SyncTrigger;
      triggeredByUserId?: string;
      notifyUsers?: boolean;
    },
  ): Promise<SyncRunOutcome> {

    const syncRun = await this.prisma.syncRun.create({
      data: {
        integrationId: integration.id,
        trigger: params.trigger,
        triggeredByUserId: params.triggeredByUserId ?? null,
        status: 'RUNNING',
      },
    });

    await this.prisma.externalIntegration.update({
      where: { id: integration.id },
      data: { lastSyncAt: new Date(), lastStatus: 'RUNNING' },
    });

    try {
      const sheetResult = await params.reader.readSheet(
        integration.sourceId,
        integration.sheetName,
      );
      const parsed = parseScheduleRows(
        sheetResult.values,
        integration.columnMapping as ScheduleColumnMapping,
      );
      const checksum = computeScheduleChecksum(parsed.events);

      const currentVersion = await this.prisma.scheduleVersion.findFirst({
        where: { integrationId: integration.id, isCurrent: true },
        include: { events: true },
      });

      // Idempotent no-op when content checksum is identical
      if (currentVersion && currentVersion.sourceChecksum === checksum) {
        await this.prisma.syncRun.update({
          where: { id: syncRun.id },
          data: {
            status: 'SUCCESS',
            finishedAt: new Date(),
            itemsProcessed: parsed.events.length,
            checksum,
            summary: { message: 'No changes detected', versionNumber: currentVersion.versionNumber },
          },
        });
        await this.prisma.externalIntegration.update({
          where: { id: integration.id },
          data: {
            lastStatus: 'SUCCESS',
            lastSuccessAt: new Date(),
            lastError: null,
          },
        });
        return {
          syncRunId: syncRun.id,
          integrationKey: integration.key,
          status: 'SUCCESS',
          changed: false,
          itemsProcessed: parsed.events.length,
          itemsAdded: 0,
          itemsUpdated: 0,
          itemsRemoved: 0,
          versionNumber: currentVersion.versionNumber,
          diffsCount: 0,
          message: 'Schedule is already up to date — no duplicate notifications sent.',
        };
      }

      const isInitialImport = !currentVersion;
      const diffs = currentVersion
        ? diffScheduleEvents(currentVersion.events, parsed.events)
        : [];

      const nextVersionNumber = (currentVersion?.versionNumber ?? 0) + 1;
      const added = isInitialImport
        ? parsed.events.length
        : diffs.filter((d) => d.changeType === 'ADDED').length;
      const removed = diffs.filter((d) => d.changeType === 'CANCELLED').length;
      const updated = isInitialImport ? 0 : diffs.length - added - removed;

      const createdVersion = await this.prisma.$transaction(async (tx) => {
        if (currentVersion) {
          await tx.scheduleVersion.update({
            where: { id: currentVersion.id },
            data: { isCurrent: false },
          });
        }

        const version = await tx.scheduleVersion.create({
          data: {
            integrationId: integration.id,
            syncRunId: syncRun.id,
            versionNumber: nextVersionNumber,
            weekLabel: parsed.weekLabel ?? sheetResult.sheetName,
            sourceChecksum: checksum,
            isCurrent: true,
            changesSummary: isInitialImport
              ? { isInitialImport: true, total: 0, totalSessions: parsed.events.length, added: 0, updated: 0, cancelled: 0 }
              : {
                  isInitialImport: false,
                  total: diffs.length,
                  added,
                  updated,
                  cancelled: removed,
                },
          },
        });

        await tx.scheduleEvent.createMany({
          data: parsed.events.map((e) => ({
            versionId: version.id,
            externalKey: e.externalKey,
            sourceRowNumber: e.sourceRowNumber,
            title: e.title,
            eventType: e.eventType,
            dayOfWeek: e.dayOfWeek,
            eventDate: e.eventDate,
            startTime: e.startTime,
            endTime: e.endTime,
            instructor: e.instructor,
            location: e.location,
            trackOrGroup: e.trackOrGroup,
            notes: e.notes,
            isCancelled: e.isCancelled,
            rawData: e.rawData as Prisma.InputJsonValue,
          })),
        });

        if (diffs.length > 0) {
          await tx.scheduleDiff.createMany({
            data: diffs.map((d) => ({
              fromVersionId: currentVersion?.id ?? null,
              toVersionId: version.id,
              externalKey: d.externalKey,
              changeType: d.changeType,
              eventTitle: d.eventTitle,
              fieldChanges: d.fieldChanges as unknown as Prisma.InputJsonValue,
            })),
          });
        }

        return version;
      },
      { maxWait: 15_000, timeout: 120_000 });

      if (parsed.rowErrors.length > 0) {
        await this.prisma.syncError.createMany({
          data: parsed.rowErrors.map((e) => ({
            syncRunId: syncRun.id,
            rowReference: `Row ${e.rowNumber}`,
            code: e.code,
            message: e.message,
          })),
        });
      }

      // Fan out notifications for meaningful schedule updates (never on initial imports)
      if (params.notifyUsers !== false && currentVersion && diffs.length > 0) {
        const notifications = new NotificationService(this.prisma);
        await notifications.dispatchToCohort({
          type: 'SCHEDULE_CHANGE',
          title: `Schedule updated (v${createdVersion.versionNumber})`,
          body: `${diffs.length} change${diffs.length === 1 ? '' : 's'} detected (${added} added, ${updated} updated, ${removed} cancelled).`,
          link: '/schedule',
          dedupeKeyPrefix: `schedule_version:${createdVersion.id}`,
          metadata: {
            versionId: createdVersion.id,
            versionNumber: createdVersion.versionNumber,
            diffsCount: diffs.length,
          },
        });
      }

      const finalStatus = parsed.rowErrors.length > 0 ? 'PARTIAL' : 'SUCCESS';
      await this.prisma.syncRun.update({
        where: { id: syncRun.id },
        data: {
          status: finalStatus,
          finishedAt: new Date(),
          itemsProcessed: parsed.events.length,
          itemsAdded: added,
          itemsUpdated: updated,
          itemsRemoved: removed,
          checksum,
          summary: {
            versionNumber: createdVersion.versionNumber,
            weekLabel: createdVersion.weekLabel,
            diffsCount: diffs.length,
            rowErrors: parsed.rowErrors.length,
          },
        },
      });

      await this.prisma.externalIntegration.update({
        where: { id: integration.id },
        data: {
          lastStatus: finalStatus,
          lastSuccessAt: new Date(),
          lastError: null,
        },
      });

      return {
        syncRunId: syncRun.id,
        integrationKey: integration.key,
        status: finalStatus,
        changed: true,
        itemsProcessed: parsed.events.length,
        itemsAdded: added,
        itemsUpdated: updated,
        itemsRemoved: removed,
        versionNumber: createdVersion.versionNumber,
        diffsCount: diffs.length,
        message: `Synchronized schedule v${createdVersion.versionNumber} with ${diffs.length} detected change(s).`,
      };
    } catch (err) {
      return this.recordFailure(syncRun.id, integration.id, integration.key, err);
    }
  }

  async syncProblems(params: {
    integrationKey: string;
    reader: GoogleSheetsReader;
    trigger: SyncTrigger;
    triggeredByUserId?: string;
    reconciliationMode?: 'DAILY' | 'WEEKLY_SATURDAY' | 'MANUAL';
    notifyUsers?: boolean;
    dryRun?: boolean;
  }): Promise<SyncRunOutcome> {
    const integration = await this.prisma.externalIntegration.findUnique({
      where: { key: params.integrationKey },
    });
    if (!integration) {
      throw new Error(`Integration "${params.integrationKey}" not found.`);
    }

    await this.acquireLock(integration.id, integration.key);
    try {
      return await this.runSyncProblemsInner(integration, params);
    } finally {
      this.releaseLock(integration.key);
    }
  }

  private async runSyncProblemsInner(
    integration: {
      id: string;
      key: string;
      sourceId: string;
      sheetName: string | null;
      columnMapping: Prisma.JsonValue;
    },
    params: {
      integrationKey: string;
      reader: GoogleSheetsReader;
      trigger: SyncTrigger;
      triggeredByUserId?: string;
      reconciliationMode?: 'DAILY' | 'WEEKLY_SATURDAY' | 'MANUAL';
      notifyUsers?: boolean;
      dryRun?: boolean;
    },
  ): Promise<SyncRunOutcome> {

    const syncRun = await this.prisma.syncRun.create({
      data: {
        integrationId: integration.id,
        trigger: params.trigger,
        triggeredByUserId: params.triggeredByUserId ?? null,
        status: 'RUNNING',
      },
    });

    await this.prisma.externalIntegration.update({
      where: { id: integration.id },
      data: { lastSyncAt: new Date(), lastStatus: 'RUNNING' },
    });

    try {
      // 1. Dynamically discover weekly tabs via Sheets API / HTML metadata + merge configured GIDs
      const configuredRefs = (integration.sheetName ?? '')
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);

      const discoveredTabs = params.reader.listTabs
        ? await params.reader.listTabs(integration.sourceId).catch(() => [])
        : [];
      const weeklyDiscovered = discoveredTabs.filter((t) => isWeeklyTabTitle(t.title));

      const tabTargets: Array<{ ref: string; label: string; tabId?: string; tabTitle?: string }> = [];
      const seenRefs = new Set<string>();

      for (const t of weeklyDiscovered) {
        if (!seenRefs.has(t.sheetId)) {
          seenRefs.add(t.sheetId);
          tabTargets.push({ ref: t.sheetId, label: t.title, tabId: t.sheetId, tabTitle: t.title });
        }
      }
      for (let i = 0; i < configuredRefs.length; i += 1) {
        const ref = configuredRefs[i];
        if (!seenRefs.has(ref)) {
          seenRefs.add(ref);
          const matched = discoveredTabs.find((d) => d.sheetId === ref || d.title === ref);
          tabTargets.push({
            ref,
            label: matched?.title ?? `Week ${tabTargets.length + 1}`,
            tabId: matched?.sheetId ?? ref,
            tabTitle: matched?.title ?? `Week ${tabTargets.length + 1}`,
          });
        }
      }
      if (tabTargets.length === 0) {
        tabTargets.push({ ref: '', label: 'Week 1' });
      }

      if (params.dryRun) {
        let previewEntries = 0;
        const previewTabs: Array<{ label: string; ref: string; rows: number }> = [];
        for (const target of tabTargets) {
          const tabResult = await params.reader.readSheet(integration.sourceId, target.ref);
          previewEntries += tabResult.values.length;
          previewTabs.push({ label: target.label, ref: target.ref, rows: tabResult.values.length });
        }
        await this.prisma.syncRun.update({
          where: { id: syncRun.id },
          data: {
            status: 'SUCCESS',
            finishedAt: new Date(),
            itemsProcessed: previewEntries,
            summary: { dryRun: true, discoveredTabs: previewTabs },
          },
        });
        await this.prisma.externalIntegration.update({
          where: { id: integration.id },
          data: { lastStatus: 'SUCCESS', lastError: null },
        });
        return {
          syncRunId: syncRun.id,
          integrationKey: integration.key,
          status: 'SUCCESS',
          changed: false,
          itemsProcessed: previewEntries,
          itemsAdded: 0,
          itemsUpdated: 0,
          itemsRemoved: 0,
          message: `Dry run complete: discovered ${previewTabs.length} tab(s) (${previewTabs.map((t) => t.label).join(', ')}).`,
        };
      }

      if (tabTargets.length > 1 || (tabTargets.length === 1 && tabTargets[0].tabId)) {
        let totalProcessed = 0;
        let totalAdded = 0;
        let totalUpdated = 0;
        const tabSummaries: string[] = [];

        for (let tIdx = 0; tIdx < tabTargets.length; tIdx += 1) {
          const target = tabTargets[tIdx];
          const tabResult = await params.reader.readSheet(integration.sourceId, target.ref);
          if (isItiRotationSheet(tabResult.values)) {
            const sub = await this.syncItiRotationSheetData({
              syncRunId: syncRun.id,
              integration: { ...integration, sheetName: target.ref },
              sheetResult: tabResult,
              tabLabel: target.label,
              tabId: target.tabId,
            });
            totalProcessed += sub.itemsProcessed;
            totalAdded += sub.itemsAdded;
            totalUpdated += sub.itemsUpdated;
            tabSummaries.push(`${target.label}: ${sub.itemsProcessed}`);
          }
        }

        if (tabSummaries.length > 0) {
          const mode = params.reconciliationMode ?? (params.trigger === 'MANUAL' ? 'MANUAL' : 'DAILY');
          const msg = `Synced ${tabSummaries.length} tab(s) (${tabSummaries.join(', ')}) — ${totalProcessed} total problem entries (${mode}).`;
          await this.prisma.syncRun.update({
            where: { id: syncRun.id },
            data: {
              status: 'SUCCESS',
              finishedAt: new Date(),
              itemsProcessed: totalProcessed,
              itemsAdded: totalAdded,
              itemsUpdated: totalUpdated,
              summary: {
                tabs: tabSummaries,
                discoveredTabs: tabTargets.map((t) => ({ ref: t.ref, label: t.label })),
                totalProcessed,
                reconciliationMode: mode,
              },
            },
          });
          await this.prisma.externalIntegration.update({
            where: { id: integration.id },
            data: { lastStatus: 'SUCCESS', lastSuccessAt: new Date(), lastError: null },
          });
          if (params.notifyUsers !== false && totalAdded > 0) {
            const notifications = new NotificationService(this.prisma);
            await notifications.dispatchToCohort({
              type: 'DAILY_GRIND',
              title: 'Problem-solving schedule updated',
              body: `${totalAdded} new problem assignment(s) imported from the ITI spreadsheet.`,
              link: '/rotation',
              dedupeKeyPrefix: `problems_sync:${syncRun.id}`,
            });
          }
          return {
            syncRunId: syncRun.id,
            integrationKey: integration.key,
            status: 'SUCCESS',
            changed: totalAdded > 0 || totalUpdated > 0,
            itemsProcessed: totalProcessed,
            itemsAdded: totalAdded,
            itemsUpdated: totalUpdated,
            itemsRemoved: 0,
            message: msg,
          };
        }
      }

      const sheetResult = await params.reader.readSheet(
        integration.sourceId,
        tabTargets[0]?.ref || null,
      );

      // Auto-detect real ITI Problem-Solving Rotation sheet (gid=2024562710 / 1575318058)
      if (isItiRotationSheet(sheetResult.values)) {
        return await this.syncItiRotationSheetData({
          syncRunId: syncRun.id,
          integration,
          sheetResult,
        });
      }

      const parsed = parseProblemRows(
        sheetResult.values,
        sheetResult.sheetName,
        sheetResult.spreadsheetId,
        integration.columnMapping as ProblemColumnMapping,
      );

      let added = 0;
      let updated = 0;
      let archived = 0;
      const seenExternalKeys = new Set<string>();

      const sheetUrl =
        sheetResult.spreadsheetId.startsWith('fixture-')
          ? null
          : `https://docs.google.com/spreadsheets/d/${encodeURIComponent(sheetResult.spreadsheetId)}`;

      await this.prisma.$transaction(async (tx) => {
        const setCache = new Map<string, string>();
        for (const p of parsed.problems) {
          seenExternalKeys.add(p.externalKey);
          const setKey = `${integration.id}:${p.setTitle.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;
          let problemSetId = setCache.get(setKey);
          if (!problemSetId) {
            const set = await tx.problemSet.upsert({
              where: { externalKey: setKey },
              update: { title: p.setTitle, sourceSheetUrl: sheetUrl, isArchived: false },
              create: {
                integrationId: integration.id,
                externalKey: setKey,
                title: p.setTitle,
                weekLabel: p.setTitle,
                sourceSheetUrl: sheetUrl,
              },
            });
            problemSetId = set.id;
            setCache.set(setKey, problemSetId);
          }

          const existing = await tx.problem.findUnique({
            where: { externalKey: p.externalKey },
          });

          if (!existing) {
            added += 1;
            await tx.problem.create({
              data: {
                problemSetId,
                externalKey: p.externalKey,
                sourceRowNumber: p.sourceRowNumber,
                sourceSheetName: p.sourceSheetName,
                problemNumber: p.problemNumber,
                title: p.title,
                statement: p.statement,
                description: p.description,
                topic: p.topic,
                difficulty: p.difficulty,
                assignedAt: p.assignedAt,
                deadlineAt: p.deadlineAt,
                references: p.references as Prisma.InputJsonValue,
                externalUrl: p.externalUrl,
                extraColumns: p.extraColumns as Prisma.InputJsonValue,
                isArchived: false,
                lastSyncedAt: new Date(),
              },
            });
          } else {
            // Update shared problem definition ONLY — NEVER delete or touch ProblemProgress!
            await tx.problem.update({
              where: { id: existing.id },
              data: {
                problemSetId,
                sourceRowNumber: p.sourceRowNumber,
                sourceSheetName: p.sourceSheetName,
                problemNumber: p.problemNumber,
                title: p.title,
                statement: p.statement,
                description: p.description,
                topic: p.topic,
                difficulty: p.difficulty,
                assignedAt: p.assignedAt,
                deadlineAt: p.deadlineAt,
                references: p.references as Prisma.InputJsonValue,
                externalUrl: p.externalUrl,
                extraColumns: p.extraColumns as Prisma.InputJsonValue,
                isArchived: false,
                lastSyncedAt: new Date(),
              },
            });
            updated += 1;
          }
        }

        // Soft-archive problems removed from the supervisor's sheet so student progress stays intact
        const existingProblems = await tx.problem.findMany({
          where: {
            problemSet: { integrationId: integration.id },
            isArchived: false,
          },
          select: { id: true, externalKey: true },
        });
        for (const ep of existingProblems) {
          if (!seenExternalKeys.has(ep.externalKey)) {
            await tx.problem.update({
              where: { id: ep.id },
              data: { isArchived: true, lastSyncedAt: new Date() },
            });
            archived += 1;
          }
        }
      },
      { maxWait: 15_000, timeout: 120_000 });

      if (parsed.rowErrors.length > 0) {
        await this.prisma.syncError.createMany({
          data: parsed.rowErrors.map((e) => ({
            syncRunId: syncRun.id,
            rowReference: `Row ${e.rowNumber}`,
            code: e.code,
            message: e.message,
          })),
        });
      }

      const finalStatus = parsed.rowErrors.length > 0 ? 'PARTIAL' : 'SUCCESS';
      await this.prisma.syncRun.update({
        where: { id: syncRun.id },
        data: {
          status: finalStatus,
          finishedAt: new Date(),
          itemsProcessed: parsed.problems.length,
          itemsAdded: added,
          itemsUpdated: updated,
          itemsRemoved: archived,
          summary: {
            added,
            updated,
            archived,
            rowErrors: parsed.rowErrors.length,
          },
        },
      });

      await this.prisma.externalIntegration.update({
        where: { id: integration.id },
        data: {
          lastStatus: finalStatus,
          lastSuccessAt: new Date(),
          lastError: null,
        },
      });

      return {
        syncRunId: syncRun.id,
        integrationKey: integration.key,
        status: finalStatus,
        changed: added > 0 || updated > 0 || archived > 0,
        itemsProcessed: parsed.problems.length,
        itemsAdded: added,
        itemsUpdated: updated,
        itemsRemoved: archived,
        message: `Synced ${parsed.problems.length} problems (${added} added, ${updated} updated, ${archived} archived). Student progress preserved.`,
      };
    } catch (err) {
      return this.recordFailure(syncRun.id, integration.id, integration.key, err);
    }
  }

  async syncDrive(params: {
    integrationKey: string;
    reader: GoogleDriveReader;
    trigger: SyncTrigger;
    triggeredByUserId?: string;
  }): Promise<SyncRunOutcome> {
    const integration = await this.prisma.externalIntegration.findUnique({
      where: { key: params.integrationKey },
    });
    if (!integration) {
      throw new Error(`Integration "${params.integrationKey}" not found.`);
    }

    const syncRun = await this.prisma.syncRun.create({
      data: {
        integrationId: integration.id,
        trigger: params.trigger,
        triggeredByUserId: params.triggeredByUserId ?? null,
        status: 'RUNNING',
      },
    });

    await this.prisma.externalIntegration.update({
      where: { id: integration.id },
      data: { lastSyncAt: new Date(), lastStatus: 'RUNNING' },
    });

    try {
      const files = await params.reader.listFolderFiles(integration.sourceId);
      let added = 0;
      let updated = 0;
      let missing = 0;
      const seenDriveIds = new Set<string>();

      await this.prisma.$transaction(async (tx) => {
        for (const f of files) {
          seenDriveIds.add(f.id);
          const classified = classifyDriveFile(f);
          const subject = inferSubjectFromFolder(f.folderPath, f.name);
          const existing = await tx.resource.findUnique({
            where: { driveFileId: f.id },
          });

          const data = {
            sourceType: 'GOOGLE_DRIVE' as const,
            driveFileId: f.id,
            integrationId: integration.id,
            title: f.name,
            description: f.description ?? null,
            mimeType: f.mimeType,
            fileCategory: classified.fileCategory,
            subject,
            folderPath: f.folderPath ?? null,
            contributor: f.ownerName ?? 'ITI Drive',
            webViewLink: f.webViewLink,
            embedUrl: classified.embedUrl,
            embedStatus: classified.embedStatus,
            embedHint: classified.embedHint,
            driveModifiedAt: f.modifiedTime ? new Date(f.modifiedTime) : null,
            sizeBytes: f.sizeBytes ?? null,
            isMissing: false,
            lastSyncedAt: new Date(),
          };

          if (!existing) {
            await tx.resource.create({ data });
            added += 1;
          } else {
            await tx.resource.update({ where: { id: existing.id }, data });
            updated += 1;
          }
        }

        // Soft-mark missing files so user bookmarks are preserved
        const existingDriveResources = await tx.resource.findMany({
          where: {
            integrationId: integration.id,
            sourceType: 'GOOGLE_DRIVE',
            isMissing: false,
          },
          select: { id: true, driveFileId: true },
        });
        for (const r of existingDriveResources) {
          if (r.driveFileId && !seenDriveIds.has(r.driveFileId)) {
            await tx.resource.update({
              where: { id: r.id },
              data: { isMissing: true, embedStatus: 'MISSING', lastSyncedAt: new Date() },
            });
            missing += 1;
          }
        }
      },
      { maxWait: 15_000, timeout: 120_000 });

      await this.prisma.syncRun.update({
        where: { id: syncRun.id },
        data: {
          status: 'SUCCESS',
          finishedAt: new Date(),
          itemsProcessed: files.length,
          itemsAdded: added,
          itemsUpdated: updated,
          itemsRemoved: missing,
          summary: { added, updated, missing },
        },
      });

      await this.prisma.externalIntegration.update({
        where: { id: integration.id },
        data: {
          lastStatus: 'SUCCESS',
          lastSuccessAt: new Date(),
          lastError: null,
        },
      });

      return {
        syncRunId: syncRun.id,
        integrationKey: integration.key,
        status: 'SUCCESS',
        changed: added > 0 || updated > 0 || missing > 0,
        itemsProcessed: files.length,
        itemsAdded: added,
        itemsUpdated: updated,
        itemsRemoved: missing,
        message: `Synced ${files.length} Drive resources (${added} added, ${updated} updated, ${missing} missing).`,
      };
    } catch (err) {
      return this.recordFailure(syncRun.id, integration.id, integration.key, err);
    }
  }

  private async syncItiRotationSheetData(params: {
    syncRunId: string;
    integration: { id: string; key: string; sourceId: string; sheetName: string | null };
    sheetResult: { spreadsheetId: string; sheetName: string; values: string[][] };
    tabLabel?: string;
    tabId?: string;
  }): Promise<SyncRunOutcome> {
    const parsed = parseRotationSheet(params.sheetResult.values, params.sheetResult.spreadsheetId);
    const sheetUrl = `https://docs.google.com/spreadsheets/d/${encodeURIComponent(params.sheetResult.spreadsheetId)}/edit`;

    let added = 0;
    let updated = 0;

    await this.prisma.$transaction(async (tx) => {
      // 1. Upsert CohortMember roster from sheet columns (preserving edits/deactivations)
      const memberByName = new Map<string, string>();
      for (let idx = 0; idx < parsed.studentNames.length; idx += 1) {
        const displayName = parsed.studentNames[idx];
        const avatar = AVATAR_PRESETS[idx % AVATAR_PRESETS.length].id;
        const member = await tx.cohortMember.upsert({
          where: { displayName },
          update: { sourceColumnName: displayName },
          create: {
            displayName,
            avatar,
            isActive: true,
            sortOrder: idx,
            sourceColumnName: displayName,
          },
        });
        memberByName.set(displayName, member.id);
      }

      // 2. Ensure ProblemSet exists for rotation sheet
      const setKey = `${params.integration.id}:daily-rotation`;
      const problemSet = await tx.problemSet.upsert({
        where: { externalKey: setKey },
        update: { sourceSheetUrl: sheetUrl, isArchived: false },
        create: {
          integrationId: params.integration.id,
          externalKey: setKey,
          title: 'Daily Code & Explain Rotation',
          description: 'Synchronized from the ITI problem-solving rotation spreadsheet.',
          sourceSheetUrl: sheetUrl,
        },
      });

      // 3. Group entries by date and upsert DailyAssignment, AssignmentSlot, Problem, CohortSolve, VideoSubmission
      const byDate = new Map<string, typeof parsed.entries>();
      for (const entry of parsed.entries) {
        const list = byDate.get(entry.date) ?? [];
        list.push(entry);
        byDate.set(entry.date, list);
      }

      for (const [date, entries] of byDate.entries()) {
        const existingAssignment = await tx.dailyAssignment.findUnique({ where: { date } });
        const hasAnyVideo = entries.some((e) => Boolean(e.videoUrl || e.videoTitleHint));
        const assignment = await tx.dailyAssignment.upsert({
          where: { date },
          update: {
            dateLabel: entries[0]?.dateLabel ?? date,
            // Only promote status if sheet shows video submissions; never erase manual edits
            status:
              existingAssignment?.status === 'COMPLETED' || hasAnyVideo
                ? 'COMPLETED'
                : existingAssignment?.status ?? 'SCHEDULED',
          },
          create: {
            date,
            dateLabel: entries[0]?.dateLabel ?? date,
            source: 'SHEET',
            status: hasAnyVideo ? 'COMPLETED' : 'SCHEDULED',
            isPublished: true,
          },
        });

        for (let slotIdx = 0; slotIdx < entries.length; slotIdx += 1) {
          const entry = entries[slotIdx];
          const memberId = memberByName.get(entry.presenterName);
          // Stable per-tab key so Week 1 & Week 2 never collide and unassigned rows (blank presenter) are preserved
          const problemKey = params.tabLabel
            ? `${entry.problemExternalKey}:${params.tabLabel.toLowerCase().replace(/\s+/g, '-')}:r${entry.sourceRowNumber}`
            : entry.problemExternalKey;

          // Upsert shared Problem definition (NEVER touches ProblemProgress or awards achievements!)
          const existingProblem = await tx.problem.findUnique({
            where: { externalKey: problemKey },
          });
          let savedProblemId: string;
          if (!existingProblem) {
            const createdProb = await tx.problem.create({
              data: {
                problemSetId: problemSet.id,
                externalKey: problemKey,
                sourceRowNumber: entry.sourceRowNumber,
                sourceSheetName: params.tabLabel ?? params.sheetResult.sheetName,
                problemNumber: entry.dateLabel,
                title: entry.problemTitle,
                statement: entry.problemUrl
                  ? `Solve and explain: ${entry.problemTitle}`
                  : entry.problemTitle,
                topic: params.tabLabel ?? 'Daily Rotation',
                assignedAt: new Date(`${entry.date}T09:00:00Z`),
                externalUrl: entry.problemUrl,
                extraColumns: {
                  ...(entry.presenterName ? { presenter: entry.presenterName } : { presenter: 'Unassigned' }),
                  ...(params.tabLabel ? { week: params.tabLabel } : {}),
                },
                isArchived: false,
                lastSyncedAt: new Date(),
              },
            });
            savedProblemId = createdProb.id;
            added += 1;
          } else {
            await tx.problem.update({
              where: { id: existingProblem.id },
              data: {
                title: entry.problemTitle,
                externalUrl: entry.problemUrl,
                sourceSpreadsheetId: params.sheetResult.spreadsheetId,
                sourceTabId: params.tabId ?? params.integration.sheetName ?? null,
                sourceTabTitle: params.tabLabel ?? params.sheetResult.sheetName,
                weekLabel: params.tabLabel ?? null,
                sourceRowNumber: entry.sourceRowNumber,
                sourceSheetName: params.tabLabel ?? params.sheetResult.sheetName,
                topic: params.tabLabel ?? 'Daily Rotation',
                extraColumns: {
                  ...(entry.presenterName ? { presenter: entry.presenterName } : { presenter: 'Unassigned' }),
                  ...(params.tabLabel ? { week: params.tabLabel } : {}),
                },
                isArchived: false,
                lastSyncedAt: new Date(),
              },
            });
            savedProblemId = existingProblem.id;
            updated += 1;
          }

          if (!memberId) continue;

          // Match or create slot by (assignmentId, memberId) — preserve existing slotStatus!
          const slot = await tx.assignmentSlot.upsert({
            where: {
              assignmentId_memberId: { assignmentId: assignment.id, memberId },
            },
            update: {
              problemId: savedProblemId,
              problemTitle: entry.problemTitle,
              problemUrl: entry.problemUrl,
              problemExternalKey: entry.problemExternalKey,
            },
            create: {
              assignmentId: assignment.id,
              memberId,
              slotIndex: slotIdx,
              slotStatus: hasAnyVideo ? 'SOLVED' : 'SCHEDULED',
              problemId: savedProblemId,
              problemTitle: entry.problemTitle,
              problemUrl: entry.problemUrl,
              problemExternalKey: entry.problemExternalKey,
            },
          });

          // Upsert per-student CohortSolve matrix from TRUE/FALSE columns WITHOUT overwriting user-marked completions!
          const existingSolves = await tx.cohortSolve.findMany({
            where: { slotId: slot.id },
          });
          const solveByMember = new Map(existingSolves.map((s) => [s.memberId, s]));
          const solvesToCreate: Array<{
            slotId: string;
            memberId: string;
            solved: boolean;
            verificationStatus: 'SHEET_SYNCED';
          }> = [];

          for (const [studentName, solved] of Object.entries(entry.solves)) {
            if (solved === null) continue; // Never overwrite or create confirmed status from blank cell
            const sMemberId = memberByName.get(studentName);
            if (!sMemberId) continue;
            const existingSolve = solveByMember.get(sMemberId);
            if (!existingSolve) {
              solvesToCreate.push({
                slotId: slot.id,
                memberId: sMemberId,
                solved,
                verificationStatus: 'SHEET_SYNCED',
              });
            } else if (!existingSolve.markedByUserId && existingSolve.solved !== solved) {
              // Only update from sheet if student hasn't manually recorded completion/evidence in CloudHub
              await tx.cohortSolve.update({
                where: { id: existingSolve.id },
                data: { solved },
              });
            }
          }

          if (solvesToCreate.length > 0) {
            await tx.cohortSolve.createMany({
              data: solvesToCreate,
              skipDuplicates: true,
            });
          }

          // Upsert video record if the sheet has a real URL or title hint
          if (entry.videoUrl) {
            const yt = parseYouTubeUrl(entry.videoUrl);
            const existingVideo = await tx.videoSubmission.findUnique({
              where: { assignmentId_slotId: { assignmentId: assignment.id, slotId: slot.id } },
            });
            if (!existingVideo) {
              await tx.videoSubmission.create({
                data: {
                  assignmentId: assignment.id,
                  slotId: slot.id,
                  youtubeUrl: yt?.normalizedUrl ?? entry.videoUrl,
                  videoId: yt?.videoId ?? null,
                  thumbnailUrl: yt?.thumbnailUrl ?? null,
                  embedUrl: yt?.embedUrl ?? null,
                  title: entry.videoTitleHint ?? `${entry.presenterName} — ${entry.problemTitle}`,
                  problemKeys: [entry.problemExternalKey],
                  reviewStatus: 'SUBMITTED',
                  source: 'SHEET',
                },
              });
            } else if (existingVideo.source === 'SHEET' && existingVideo.youtubeUrl !== (yt?.normalizedUrl ?? entry.videoUrl)) {
              await tx.videoSubmission.update({
                where: { id: existingVideo.id },
                data: {
                  youtubeUrl: yt?.normalizedUrl ?? entry.videoUrl,
                  videoId: yt?.videoId ?? null,
                  thumbnailUrl: yt?.thumbnailUrl ?? null,
                  embedUrl: yt?.embedUrl ?? null,
                },
              });
            }
          }
        }
      }
    },
    { maxWait: 15_000, timeout: 120_000 });

    await this.prisma.syncRun.update({
      where: { id: params.syncRunId },
      data: {
        status: 'SUCCESS',
        finishedAt: new Date(),
        itemsProcessed: parsed.entries.length,
        itemsAdded: added,
        itemsUpdated: updated,
        summary: {
          mode: 'rotation_sheet',
          students: parsed.studentNames.length,
          days: parsed.dates.length,
          entries: parsed.entries.length,
        },
      },
    });

    await this.prisma.externalIntegration.update({
      where: { id: params.integration.id },
      data: {
        lastStatus: 'SUCCESS',
        lastSuccessAt: new Date(),
        lastError: null,
      },
    });

    return {
      syncRunId: params.syncRunId,
      integrationKey: params.integration.key,
      status: 'SUCCESS',
      changed: added > 0 || updated > 0,
      itemsProcessed: parsed.entries.length,
      itemsAdded: added,
      itemsUpdated: updated,
      itemsRemoved: 0,
      message: `Synced ${parsed.entries.length} rotation entries across ${parsed.dates.length} day(s) and ${parsed.studentNames.length} cohort members.`,
    };
  }

  private async recordFailure(
    syncRunId: string,
    integrationId: string,
    integrationKey: string,
    err: unknown,
  ): Promise<SyncRunOutcome> {
    const isMissingCreds = err instanceof MissingCredentialsError;
    const isMalformed = err instanceof MalformedSheetError;
    const status = isMissingCreds ? 'AWAITING_CREDENTIALS' : 'FAILED';
    const code = isMissingCreds
      ? 'AWAITING_CREDENTIALS'
      : isMalformed
        ? 'MALFORMED_SHEET'
        : 'SYNC_ERROR';
    const message = err instanceof Error ? err.message : 'Unexpected synchronization error';

    await this.prisma.syncError.create({
      data: {
        syncRunId,
        code,
        message,
        details: (isMalformed ? err.details ?? {} : {}) as Prisma.InputJsonValue,
      },
    });

    await this.prisma.syncRun.update({
      where: { id: syncRunId },
      data: {
        status,
        finishedAt: new Date(),
        errorMessage: message,
      },
    });

    // Preserve previous valid data & lastSuccessAt untouched!
    await this.prisma.externalIntegration.update({
      where: { id: integrationId },
      data: {
        lastStatus: status,
        lastError: message,
      },
    });

    return {
      syncRunId,
      integrationKey,
      status,
      changed: false,
      itemsProcessed: 0,
      itemsAdded: 0,
      itemsUpdated: 0,
      itemsRemoved: 0,
      message,
    };
  }
}
