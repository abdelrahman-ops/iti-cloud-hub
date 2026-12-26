import { apiFetch } from './api';

export type StorageCategory =
  | 'PROFILE_AVATAR'
  | 'COURSE_IMAGE'
  | 'TASK_ATTACHMENT'
  | 'PROJECT_ATTACHMENT'
  | 'PROJECT_SUBMISSION'
  | 'LEARNING_MATERIAL';

export interface StorageAssetRecord {
  id: string;
  publicId: string;
  resourceType: 'IMAGE' | 'RAW';
  deliveryType: 'PUBLIC' | 'AUTHENTICATED';
  category: StorageCategory;
  originalFilename: string;
  mimeType: string;
  format: string | null;
  sizeBytes: number;
  width: number | null;
  height: number | null;
  secureUrl: string | null;
  status: string;
  uploaderId: string;
  uploaderName?: string;
  createdAt: string;
}

export interface StorageStatus {
  configured: boolean;
  cloudName: string | null;
  reason?: string;
}

interface AuthorizeResponse {
  intentId: string;
  uploadUrl: string;
  cloudName: string;
  apiKey: string;
  signature: string;
  timestamp: number;
  folder: string;
  publicId: string;
  fullPublicId: string;
  resourceType: 'image' | 'raw';
  deliveryType: 'upload' | 'authenticated';
  maxBytes: number;
}

interface RegisterResponse {
  asset: StorageAssetRecord;
  attachment?: unknown;
}

const DISALLOWED_EXTS = new Set(['.svg', '.html', '.htm', '.exe', '.bat', '.cmd', '.msi', '.dll']);

export function formatFileSize(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export async function fetchStorageStatus(): Promise<StorageStatus> {
  return apiFetch<StorageStatus>('/storage/status');
}

export async function uploadToCloudinary(params: {
  file: File;
  category: StorageCategory;
  targetId?: string | null;
  title?: string;
  onProgress?: (pct: number) => void;
}): Promise<RegisterResponse> {
  const { file, category, targetId, title, onProgress } = params;
  const dotIdx = file.name.lastIndexOf('.');
  const ext = dotIdx >= 0 ? file.name.slice(dotIdx).toLowerCase() : '';
  if (DISALLOWED_EXTS.has(ext)) {
    throw new Error(`File type "${ext}" is blocked for security reasons.`);
  }
  if (file.size <= 0) {
    throw new Error('Cannot upload an empty file.');
  }

  onProgress?.(5);

  const auth = await apiFetch<AuthorizeResponse>('/storage/authorize', {
    method: 'POST',
    json: {
      category,
      filename: file.name,
      mimeType: file.type || 'application/octet-stream',
      sizeBytes: file.size,
      targetId: targetId ?? null,
    },
  });

  onProgress?.(12);

  // Upload directly from browser to Cloudinary using server-signed parameters
  await new Promise<void>((resolve, reject) => {
    const form = new FormData();
    form.append('file', file);
    form.append('api_key', auth.apiKey);
    form.append('timestamp', String(auth.timestamp));
    form.append('signature', auth.signature);
    form.append('folder', auth.folder);
    form.append('public_id', auth.publicId);
    form.append('type', auth.deliveryType);

    const xhr = new XMLHttpRequest();
    xhr.open('POST', auth.uploadUrl);

    xhr.upload.onprogress = (ev) => {
      if (ev.lengthComputable && ev.total > 0) {
        const pct = Math.min(90, 12 + Math.round((ev.loaded / ev.total) * 78));
        onProgress?.(pct);
      }
    };

    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        onProgress?.(92);
        resolve();
      } else {
        let msg = `Cloudinary upload failed (${xhr.status}).`;
        try {
          const parsed = JSON.parse(xhr.responseText);
          if (parsed?.error?.message) msg = parsed.error.message;
        } catch {
          // ignore
        }
        reject(new Error(msg));
      }
    };

    xhr.onerror = () => reject(new Error('Network error during direct upload to Cloudinary.'));
    xhr.onabort = () => reject(new Error('Upload was cancelled.'));
    xhr.send(form);
  });

  const registered = await apiFetch<RegisterResponse>('/storage/register', {
    method: 'POST',
    json: {
      intentId: auth.intentId,
      title: title?.trim() || undefined,
    },
  });

  onProgress?.(100);
  return registered;
}

export async function fetchAuthorizedAssetUrl(assetId: string): Promise<{ url: string; expiresInSeconds: number }> {
  return apiFetch<{ url: string; expiresInSeconds: number }>(`/storage/assets/${assetId}/access`);
}

export async function listStorageAssets(params: {
  category?: StorageCategory;
  targetId?: string;
}): Promise<StorageAssetRecord[]> {
  const sp = new URLSearchParams();
  if (params.category) sp.set('category', params.category);
  if (params.targetId) sp.set('targetId', params.targetId);
  const res = await apiFetch<{ assets: StorageAssetRecord[] }>(`/storage/assets?${sp.toString()}`);
  return res.assets;
}

export async function deleteStorageAsset(assetId: string): Promise<void> {
  await apiFetch(`/storage/assets/${assetId}`, { method: 'DELETE' });
}
