import type { ScheduleEventType, ProblemDifficulty, EmbedStatus } from '@cloudhub/shared';

export class MalformedSheetError extends Error {
  public readonly code = 'MALFORMED_SHEET';
  public readonly details?: unknown;

  constructor(message: string, details?: unknown) {
    super(message);
    this.name = 'MalformedSheetError';
    this.details = details;
  }
}

export class MissingCredentialsError extends Error {
  public readonly code = 'AWAITING_CREDENTIALS';

  constructor(message: string) {
    super(message);
    this.name = 'MissingCredentialsError';
  }
}

export class SyncConflictError extends Error {
  public readonly code = 'SYNC_IN_PROGRESS';

  constructor(integrationKey: string) {
    super(`Synchronization for "${integrationKey}" is already running. Please wait a moment.`);
    this.name = 'SyncConflictError';
  }
}

export interface SheetTabInfo {
  sheetId: string;
  title: string;
  index: number;
}

export interface SheetReadResult {
  spreadsheetId: string;
  sheetName: string;
  values: string[][];
}

export interface DriveFileRecord {
  id: string;
  name: string;
  mimeType: string;
  webViewLink: string;
  modifiedTime?: string;
  sizeBytes?: number;
  folderPath?: string;
  description?: string;
  ownerName?: string;
  /** If Google API reports restricted/cannot preview or copy/view limits */
  canEmbed?: boolean;
  embedHint?: string;
}

export interface GoogleSheetsReader {
  readSheet(spreadsheetId: string, sheetName?: string | null): Promise<SheetReadResult>;
  listTabs?(spreadsheetId: string): Promise<SheetTabInfo[]>;
}

export interface GoogleDriveReader {
  listFolderFiles(folderId: string): Promise<DriveFileRecord[]>;
}

export interface NormalizedScheduleEvent {
  externalKey: string;
  sourceRowNumber: number;
  title: string;
  eventType: ScheduleEventType;
  dayOfWeek: string;
  eventDate: string | null;
  startTime: string;
  endTime: string;
  instructor: string | null;
  location: string | null;
  trackOrGroup: string | null;
  notes: string | null;
  isCancelled: boolean;
  rawData: Record<string, string>;
}

export interface ParsedScheduleResult {
  weekLabel: string | null;
  events: NormalizedScheduleEvent[];
  rowErrors: Array<{ rowNumber: number; code: string; message: string }>;
}

export interface NormalizedProblem {
  externalKey: string;
  sourceRowNumber: number;
  sourceSheetName: string;
  problemNumber: string | null;
  title: string;
  statement: string | null;
  description: string | null;
  topic: string | null;
  difficulty: ProblemDifficulty;
  assignedAt: Date | null;
  deadlineAt: Date | null;
  references: string[];
  externalUrl: string | null;
  setTitle: string;
  extraColumns: Record<string, string>;
}

export interface ParsedProblemsResult {
  problems: NormalizedProblem[];
  rowErrors: Array<{ rowNumber: number; code: string; message: string }>;
}

export interface ClassifiedDriveResource {
  fileCategory: string;
  embedUrl: string | null;
  embedStatus: EmbedStatus;
  embedHint: string | null;
}

export interface SyncRunOutcome {
  syncRunId: string;
  integrationKey: string;
  status: 'SUCCESS' | 'PARTIAL' | 'FAILED' | 'AWAITING_CREDENTIALS';
  changed: boolean;
  itemsProcessed: number;
  itemsAdded: number;
  itemsUpdated: number;
  itemsRemoved: number;
  versionNumber?: number;
  diffsCount?: number;
  message: string;
}
