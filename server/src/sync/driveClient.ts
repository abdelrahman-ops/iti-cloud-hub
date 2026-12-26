import { google } from 'googleapis';
import type { GoogleAuthClient } from './googleAuth.js';
import type { ClassifiedDriveResource, DriveFileRecord, GoogleDriveReader } from './types.js';
import { getSafeExternalUrl } from '@cloudhub/shared';

const FOLDER_MIME = 'application/vnd.google-apps.folder';

export function classifyDriveFile(file: DriveFileRecord): ClassifiedDriveResource {
  const mime = (file.mimeType || '').toLowerCase();
  const id = file.id;

  let fileCategory = 'OTHER';
  let embedUrl: string | null = null;
  let embedStatus: ClassifiedDriveResource['embedStatus'] = 'UNSUPPORTED';
  let embedHint: string | null = null;

  if (mime === FOLDER_MIME) {
    fileCategory = 'FOLDER';
    embedUrl = `https://drive.google.com/embeddedfolderview?id=${encodeURIComponent(id)}#list`;
    embedStatus = file.canEmbed === false ? 'RESTRICTED' : 'EMBEDDABLE';
    embedHint =
      file.canEmbed === false
        ? (file.embedHint ?? 'This folder requires Google Drive sign-in or permission to browse.')
        : null;
    return { fileCategory, embedUrl, embedStatus, embedHint };
  }

  if (mime === 'application/vnd.google-apps.document') {
    fileCategory = 'DOC';
    embedUrl = `https://docs.google.com/document/d/${encodeURIComponent(id)}/preview`;
    embedStatus = 'EMBEDDABLE';
  } else if (mime === 'application/vnd.google-apps.spreadsheet') {
    fileCategory = 'SHEET';
    embedUrl = `https://docs.google.com/spreadsheets/d/${encodeURIComponent(id)}/preview`;
    embedStatus = 'EMBEDDABLE';
  } else if (mime === 'application/vnd.google-apps.presentation') {
    fileCategory = 'SLIDES';
    embedUrl = `https://docs.google.com/presentation/d/${encodeURIComponent(id)}/preview`;
    embedStatus = 'EMBEDDABLE';
  } else if (mime === 'application/pdf') {
    fileCategory = 'PDF';
    embedUrl = `https://drive.google.com/file/d/${encodeURIComponent(id)}/preview`;
    embedStatus = 'EMBEDDABLE';
  } else if (mime.startsWith('image/')) {
    fileCategory = 'IMAGE';
    embedUrl = `https://drive.google.com/file/d/${encodeURIComponent(id)}/preview`;
    embedStatus = 'EMBEDDABLE';
  } else if (mime.startsWith('video/')) {
    fileCategory = 'VIDEO';
    embedUrl = `https://drive.google.com/file/d/${encodeURIComponent(id)}/preview`;
    embedStatus = 'EMBEDDABLE';
  } else if (mime.startsWith('text/')) {
    fileCategory = 'DOC';
    embedUrl = `https://drive.google.com/file/d/${encodeURIComponent(id)}/preview`;
    embedStatus = 'EMBEDDABLE';
  } else {
    fileCategory = 'ARCHIVE';
    embedUrl = null;
    embedStatus = 'UNSUPPORTED';
    embedHint = 'Inline preview is not supported for this file type. Open it in Google Drive.';
  }

  if (file.canEmbed === false) {
    embedStatus = 'RESTRICTED';
    embedUrl = null;
    embedHint =
      file.embedHint ??
      'This file has restricted Google Drive permissions and cannot be embedded. Open it directly in Google Drive.';
  }

  return {
    fileCategory,
    embedUrl: getSafeExternalUrl(embedUrl),
    embedStatus,
    embedHint,
  };
}

export class LiveGoogleDriveReader implements GoogleDriveReader {
  private readonly auth: GoogleAuthClient;
  private readonly maxDepth: number;

  constructor(auth: GoogleAuthClient, maxDepth = 2) {
    this.auth = auth;
    this.maxDepth = maxDepth;
  }

  async listFolderFiles(folderId: string): Promise<DriveFileRecord[]> {
    const drive = google.drive({ version: 'v3', auth: this.auth });
    const collected: DriveFileRecord[] = [];
    await this.walkFolder(drive, folderId, '', 0, collected);
    return collected;
  }

  private async walkFolder(
    drive: ReturnType<typeof google.drive>,
    folderId: string,
    currentPath: string,
    depth: number,
    out: DriveFileRecord[],
  ): Promise<void> {
    let pageToken: string | undefined;
    do {
      const res = await drive.files.list({
        q: `'${folderId.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}' in parents and trashed = false`,
        fields:
          'nextPageToken, files(id, name, mimeType, webViewLink, modifiedTime, size, description, owners(displayName), capabilities(canDownload), shared)',
        pageSize: 100,
        pageToken,
        supportsAllDrives: true,
        includeItemsFromAllDrives: true,
      });

      const files = res.data.files ?? [];
      for (const f of files) {
        if (!f.id || !f.name) continue;
        const mimeType = f.mimeType ?? 'application/octet-stream';
        const webViewLink =
          getSafeExternalUrl(f.webViewLink) ??
          `https://drive.google.com/file/d/${encodeURIComponent(f.id)}/view`;
        const sizeNum = f.size ? Number.parseInt(f.size, 10) : undefined;
        // Guard against Int32 overflow in PostgreSQL Int column
        const safeSizeBytes =
          sizeNum && Number.isFinite(sizeNum) && sizeNum > 0 && sizeNum < 2_000_000_000
            ? sizeNum
            : undefined;

        out.push({
          id: f.id,
          name: f.name,
          mimeType,
          webViewLink,
          modifiedTime: f.modifiedTime ?? undefined,
          sizeBytes: safeSizeBytes,
          folderPath: currentPath || undefined,
          description: f.description ?? undefined,
          ownerName: f.owners?.[0]?.displayName ?? undefined,
          canEmbed: f.shared === false ? false : true,
          embedHint:
            f.shared === false
              ? 'This Drive file is not broadly shared. Sign in to Google Drive with an authorized account to view it.'
              : undefined,
        });

        if (mimeType === FOLDER_MIME && depth < this.maxDepth) {
          const nextPath = currentPath ? `${currentPath}/${f.name}` : f.name;
          await this.walkFolder(drive, f.id, nextPath, depth + 1, out);
        }
      }

      pageToken = res.data.nextPageToken ?? undefined;
    } while (pageToken);
  }
}

/**
 * Fallback read-only Drive folder reader for link-shared folders when no Google API key
 * or service account is configured. Reads the public embeddedfolderview index.
 */
export class PublicDriveFolderReader implements GoogleDriveReader {
  async listFolderFiles(folderId: string): Promise<DriveFileRecord[]> {
    const url = `https://drive.google.com/embeddedfolderview?id=${encodeURIComponent(folderId)}#list`;
    const res = await fetch(url, {
      headers: { 'User-Agent': 'CloudHub-Sync/1.0' },
      signal: AbortSignal.timeout(25_000),
    });
    if (!res.ok) {
      throw new Error(`Drive embeddedfolderview returned HTTP ${res.status}`);
    }
    const html = await res.text();
    if (html.includes('accounts.google.com/ServiceLogin')) {
      throw new Error('Drive folder requires sign-in. Configure GOOGLE_API_KEY or Service Account.');
    }

    const records: DriveFileRecord[] = [];
    const entryRegex = /<div class="flip-entry"[^>]*id="entry-([^"]+)"[\s\S]*?<a href="([^"]+)"[\s\S]*?flip-entry-title">([^<]+)</g;
    let match: RegExpExecArray | null;
    while ((match = entryRegex.exec(html)) !== null) {
      const id = match[1].trim();
      const rawHref = match[2].replace(/&amp;/g, '&').trim();
      const name = match[3]
        .replace(/&amp;/g, '&')
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&#39;/g, "'")
        .replace(/&quot;/g, '"')
        .trim();
      const safeHref = getSafeExternalUrl(rawHref);
      if (!id || !name || !safeHref) continue;

      const isFolder = safeHref.includes('/folders/');
      records.push({
        id,
        name,
        mimeType: isFolder ? FOLDER_MIME : 'application/octet-stream',
        webViewLink: safeHref,
        ownerName: 'ITI Shared Drive',
        canEmbed: true,
      });
    }
    return records;
  }
}
