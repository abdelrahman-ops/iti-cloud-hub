'use client';

import React from 'react';
import { Plus, Trash2 } from 'lucide-react';
import type {
  DeliveryConfigItem,
  DeliveryMethodType,
  TaskRequirementItem,
} from '@cloudhub/shared';

const METHOD_OPTIONS: Array<{ value: DeliveryMethodType; label: string; placeholder: string }> = [
  { value: 'GITHUB_REPO', label: 'GitHub Repository URL', placeholder: 'https://github.com/org/repo' },
  { value: 'FILE_UPLOAD', label: 'File Upload (ZIP, PDF, etc.)', placeholder: 'Upload ZIP archive or PDF report' },
  { value: 'GOOGLE_DRIVE', label: 'Google Drive Link', placeholder: 'https://drive.google.com/...' },
  { value: 'EXTERNAL_FORM', label: 'External Form / Website', placeholder: 'https://forms.gle/...' },
  { value: 'TEXT_OR_URL', label: 'Text or URL Submission', placeholder: 'Paste summary or reference URL' },
  { value: 'IN_PERSON', label: 'In-Person Demo / No Online Upload', placeholder: 'Demonstrate live during lab' },
];

export function RequirementsEditor({
  items,
  onChange,
}: {
  items: TaskRequirementItem[];
  onChange: (next: TaskRequirementItem[]) => void;
}) {
  function addItem() {
    onChange([
      ...items,
      {
        id: `req-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        title: '',
        details: '',
        required: true,
      },
    ]);
  }

  return (
    <div className="space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-semibold">Structured Requirements</span>
        <button
          type="button"
          onClick={addItem}
          className="h-8 px-3 rounded-xl border border-border bg-surface hover:bg-elevated text-xs font-semibold inline-flex items-center gap-1"
        >
          <Plus className="h-3.5 w-3.5" /> Add Requirement
        </button>
      </div>

      {items.length === 0 ? (
        <p className="text-[11px] text-muted">
          Optional: break down what students must satisfy (e.g., &ldquo;Idempotent Bash script&rdquo;, &ldquo;README documentation&rdquo;).
        </p>
      ) : (
        <div className="space-y-2">
          {items.map((item, idx) => (
            <div key={item.id} className="rounded-xl border border-border bg-canvas p-3 space-y-2">
              <div className="flex items-center gap-2">
                <input
                  value={item.title}
                  onChange={(e) => {
                    const next = [...items];
                    next[idx] = { ...item, title: e.target.value };
                    onChange(next);
                  }}
                  placeholder="Requirement title (e.g. Include README.md)"
                  className="flex-1 h-9 rounded-lg border border-border bg-surface px-2.5 text-xs"
                />
                <label className="inline-flex items-center gap-1.5 text-[11px] font-medium shrink-0">
                  <input
                    type="checkbox"
                    checked={item.required}
                    onChange={(e) => {
                      const next = [...items];
                      next[idx] = { ...item, required: e.target.checked };
                      onChange(next);
                    }}
                  />
                  Required
                </label>
                <button
                  type="button"
                  onClick={() => onChange(items.filter((_, i) => i !== idx))}
                  className="h-8 w-8 rounded-lg hover:bg-rose-500/10 text-muted hover:text-rose-500 inline-flex items-center justify-center shrink-0"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
              <input
                value={item.details ?? ''}
                onChange={(e) => {
                  const next = [...items];
                  next[idx] = { ...item, details: e.target.value };
                  onChange(next);
                }}
                placeholder="Explanation or acceptance criteria (optional)"
                className="w-full h-8 rounded-lg border border-border bg-surface px-2.5 text-[11px]"
              />
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export function DeliveryConfigEditor({
  items,
  onChange,
}: {
  items: DeliveryConfigItem[];
  onChange: (next: DeliveryConfigItem[]) => void;
}) {
  function addMethod(method: DeliveryMethodType = 'GITHUB_REPO') {
    const preset = METHOD_OPTIONS.find((m) => m.value === method) ?? METHOD_OPTIONS[0];
    onChange([
      ...items,
      {
        id: `del-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        method,
        label: preset.label,
        description: '',
        required: true,
        acceptedFormats: method === 'FILE_UPLOAD' ? ['.zip', '.pdf'] : [],
        maxFileSizeMb: 15,
        instructions: '',
        example: preset.placeholder,
      },
    ]);
  }

  return (
    <div className="space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-semibold">Delivery Methods</span>
        <button
          type="button"
          onClick={() => addMethod('GITHUB_REPO')}
          className="h-8 px-3 rounded-xl border border-border bg-surface hover:bg-elevated text-xs font-semibold inline-flex items-center gap-1"
        >
          <Plus className="h-3.5 w-3.5" /> Add Deliverable
        </button>
      </div>

      {items.length === 0 ? (
        <p className="text-[11px] text-muted">
          No deliverables configured yet. Add one or more methods (e.g., GitHub Repo + ZIP Archive + Optional Demo Video).
        </p>
      ) : (
        <div className="space-y-2.5">
          {items.map((item, idx) => (
            <div key={item.id} className="rounded-xl border border-border bg-canvas p-3 space-y-2">
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center">
                <select
                  value={item.method}
                  onChange={(e) => {
                    const m = e.target.value as DeliveryMethodType;
                    const preset = METHOD_OPTIONS.find((o) => o.value === m);
                    const next = [...items];
                    next[idx] = {
                      ...item,
                      method: m,
                      label: item.label || preset?.label || m,
                      example: item.example || preset?.placeholder || '',
                    };
                    onChange(next);
                  }}
                  className="sm:col-span-5 h-9 rounded-lg border border-border bg-surface px-2.5 text-xs"
                >
                  {METHOD_OPTIONS.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </select>
                <input
                  value={item.label}
                  onChange={(e) => {
                    const next = [...items];
                    next[idx] = { ...item, label: e.target.value };
                    onChange(next);
                  }}
                  placeholder="Deliverable name (e.g. GitHub Repo)"
                  className="sm:col-span-4 h-9 rounded-lg border border-border bg-surface px-2.5 text-xs"
                />
                <label className="sm:col-span-2 inline-flex items-center gap-1.5 text-[11px] font-medium">
                  <input
                    type="checkbox"
                    checked={item.required}
                    onChange={(e) => {
                      const next = [...items];
                      next[idx] = { ...item, required: e.target.checked };
                      onChange(next);
                    }}
                  />
                  Required
                </label>
                <button
                  type="button"
                  onClick={() => onChange(items.filter((_, i) => i !== idx))}
                  className="sm:col-span-1 h-8 w-8 rounded-lg hover:bg-rose-500/10 text-muted hover:text-rose-500 inline-flex items-center justify-center"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <input
                  value={item.description ?? ''}
                  onChange={(e) => {
                    const next = [...items];
                    next[idx] = { ...item, description: e.target.value };
                    onChange(next);
                  }}
                  placeholder="Instructions / description for students"
                  className="h-8 rounded-lg border border-border bg-surface px-2.5 text-[11px]"
                />
                <input
                  value={item.example ?? ''}
                  onChange={(e) => {
                    const next = [...items];
                    next[idx] = { ...item, example: e.target.value };
                    onChange(next);
                  }}
                  placeholder="Example (e.g. https://github.com/...)"
                  className="h-8 rounded-lg border border-border bg-surface px-2.5 text-[11px]"
                />
              </div>

              {item.method === 'FILE_UPLOAD' && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <input
                    value={(item.acceptedFormats ?? []).join(', ')}
                    onChange={(e) => {
                      const next = [...items];
                      next[idx] = {
                        ...item,
                        acceptedFormats: e.target.value
                          .split(',')
                          .map((s) => s.trim())
                          .filter(Boolean),
                      };
                      onChange(next);
                    }}
                    placeholder="Accepted formats (e.g. .zip, .pdf)"
                    className="h-8 rounded-lg border border-border bg-surface px-2.5 text-[11px]"
                  />
                  <input
                    type="number"
                    min={1}
                    max={50}
                    value={item.maxFileSizeMb ?? 15}
                    onChange={(e) => {
                      const next = [...items];
                      next[idx] = { ...item, maxFileSizeMb: Number(e.target.value) || 15 };
                      onChange(next);
                    }}
                    placeholder="Max MB (e.g. 15)"
                    className="h-8 rounded-lg border border-border bg-surface px-2.5 text-[11px]"
                  />
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
