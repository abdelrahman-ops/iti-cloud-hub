'use client';

import { useRef, useState } from 'react';
import { Upload, Loader2, CheckCircle2, AlertCircle, RotateCcw } from 'lucide-react';
import {
  uploadToCloudinary,
  formatFileSize,
  type StorageCategory,
  type StorageAssetRecord,
} from '@/lib/cloudinaryUpload';

interface CloudinaryUploadZoneProps {
  category: StorageCategory;
  targetId?: string | null;
  accept?: string;
  label?: string;
  hint?: string;
  multiple?: boolean;
  compact?: boolean;
  disabled?: boolean;
  onUploaded: (result: { asset: StorageAssetRecord; attachment?: unknown }) => void;
  onError?: (message: string) => void;
}

interface UploadItemState {
  id: string;
  file: File;
  progress: number;
  status: 'uploading' | 'done' | 'error';
  error?: string;
}

export function CloudinaryUploadZone({
  category,
  targetId,
  accept,
  label = 'Drop files here or browse',
  hint = 'PDF, Office docs, Markdown, ZIP, or images (direct signed upload)',
  multiple = false,
  compact = false,
  disabled = false,
  onUploaded,
  onError,
}: CloudinaryUploadZoneProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [dragging, setDragging] = useState(false);
  const [items, setItems] = useState<UploadItemState[]>([]);

  async function processFile(file: File, existingId?: string) {
    const id = existingId || `${file.name}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    setItems((prev) => {
      const next = prev.filter((p) => p.id !== id);
      return [...next, { id, file, progress: 0, status: 'uploading' }];
    });

    try {
      const res = await uploadToCloudinary({
        file,
        category,
        targetId,
        onProgress: (pct) => {
          setItems((prev) => prev.map((p) => (p.id === id ? { ...p, progress: pct } : p)));
        },
      });
      setItems((prev) => prev.map((p) => (p.id === id ? { ...p, progress: 100, status: 'done' } : p)));
      onUploaded(res);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Upload failed.';
      setItems((prev) =>
        prev.map((p) => (p.id === id ? { ...p, status: 'error', error: msg } : p)),
      );
      onError?.(msg);
    }
  }

  function handleFiles(fileList: FileList | null) {
    if (!fileList || disabled) return;
    const files = Array.from(fileList);
    const toProcess = multiple ? files : files.slice(0, 1);
    for (const f of toProcess) {
      void processFile(f);
    }
  }

  return (
    <div className="space-y-2.5">
      <div
        role="button"
        tabIndex={disabled ? -1 : 0}
        onClick={() => !disabled && inputRef.current?.click()}
        onKeyDown={(e) => {
          if (!disabled && (e.key === 'Enter' || e.key === ' ')) {
            e.preventDefault();
            inputRef.current?.click();
          }
        }}
        onDragOver={(e) => {
          e.preventDefault();
          if (!disabled) setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          handleFiles(e.dataTransfer.files);
        }}
        className={`flex flex-col items-center justify-center rounded-xl border border-dashed text-center transition-colors ${
          compact ? 'px-4 py-4' : 'px-5 py-6'
        } ${
          disabled
            ? 'cursor-not-allowed border-border bg-canvas/40 opacity-60'
            : dragging
              ? 'cursor-pointer border-primary bg-primary/10'
              : 'cursor-pointer border-border bg-canvas/50 hover:border-primary/60 hover:bg-canvas'
        }`}
      >
        <input
          ref={inputRef}
          type="file"
          accept={accept}
          multiple={multiple}
          disabled={disabled}
          className="hidden"
          onChange={(e) => {
            handleFiles(e.target.files);
            e.target.value = '';
          }}
        />
        <Upload className="mb-2 h-5 w-5 text-primary" />
        <p className="text-xs font-semibold text-foreground">{label}</p>
        <p className="mt-0.5 text-[11px] text-muted">{hint}</p>
      </div>

      {items.length > 0 && (
        <div className="space-y-1.5">
          {items.map((item) => (
            <div
              key={item.id}
              className="flex items-center justify-between gap-3 rounded-lg border border-border bg-surface px-3 py-2 text-xs"
            >
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  {item.status === 'uploading' && (
                    <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-primary" />
                  )}
                  {item.status === 'done' && (
                    <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-500" />
                  )}
                  {item.status === 'error' && (
                    <AlertCircle className="h-3.5 w-3.5 shrink-0 text-rose-500" />
                  )}
                  <span className="truncate font-medium text-foreground">{item.file.name}</span>
                  <span className="shrink-0 text-[11px] text-muted">
                    {formatFileSize(item.file.size)}
                  </span>
                </div>
                {item.status === 'uploading' && (
                  <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-canvas">
                    <div
                      className="h-full rounded-full bg-primary transition-all duration-200"
                      style={{ width: `${item.progress}%` }}
                    />
                  </div>
                )}
                {item.status === 'error' && item.error && (
                  <p className="mt-1 text-[11px] text-rose-500">{item.error}</p>
                )}
              </div>
              {item.status === 'error' && (
                <button
                  type="button"
                  onClick={() => void processFile(item.file, item.id)}
                  className="inline-flex shrink-0 items-center gap-1 rounded-md border border-border px-2 py-1 text-[11px] font-medium text-foreground hover:bg-canvas"
                >
                  <RotateCcw className="h-3 w-3" />
                  Retry
                </button>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
