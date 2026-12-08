'use client';

import { useRouter } from 'next/navigation';
import { useCallback, useRef, useState } from 'react';
import * as tus from 'tus-js-client';
import { removeFileAction } from '@/app/files/actions';
import { isAllowedUpload } from '@/lib/files/types';
import { formatBytes } from '@/lib/labels';
import { getBrowserClient } from '@/lib/supabase/browser';
import { SUPABASE_PUBLISHABLE_KEY, SUPABASE_URL } from '@/lib/supabase/public-env';
import { FileIcon } from './file-icon';
import { buttonStyles, cn } from './ui';

type Status = 'preparing' | 'uploading' | 'complete' | 'failed' | 'rejected' | 'removed';
type Item = { key: string; file: File; status: Status; progress: number; message?: string; fileId?: string; upload?: tus.Upload };

const RASTER = /\.(jpe?g|png|webp)$/i;
const ERRORS: Record<string, string> = {
  upload_type_not_allowed: 'This file type is not accepted.',
  upload_too_large: 'This file is larger than the upload limit. Please split it into smaller files or ask Red Cherry for a secure transfer link.',
  upload_category_not_allowed: 'You cannot upload this kind of file here.',
  not_authorised: 'You do not have permission to upload here.',
  project_closed: 'This project is closed to new uploads.',
};

export type UploaderProps = {
  /** Exactly one of these. */
  projectId?: string;
  jobRequestId?: string;
  /** Brand Hub upload (category is ignored; the file becomes a brand_asset of this profile). */
  brandProfileId?: string;
  category: 'source' | 'request_attachment' | 'message_attachment' | 'moodboard_image' | 'working_file' | 'client_document' | 'deliverable' | 'proof' | 'feedback' | 'brand_asset';
  /** Overrides the input's data-testid (default `uploader-<category>`) when a page has several uploaders. */
  testId?: string;
  /** Restricts the file picker, e.g. ".pdf". The server rules still apply. */
  accept?: string;
  maxMb: number;
  label?: string;
  hint?: string;
  imagesOnly?: boolean;
  clientVisible?: boolean;
  /** Called with the new file id once the upload is complete (before scanning finishes). */
  onUploaded?: (fileId: string, file: File) => void | Promise<void>;
};

/**
 * Resumable uploader: browser → Supabase Storage (TUS, 6 MB chunks) directly
 * into the user's own quarantine slot. Progress, automatic retry, manual retry
 * (resumes where it stopped), cancel and remove. The server-side rules
 * (create_upload_slot, storage policy, bucket limit, scan) remain the authority.
 */
export function FileUploader({ projectId, jobRequestId, brandProfileId, category, maxMb, label = 'Add files', hint, imagesOnly, clientVisible, onUploaded, testId, accept }: UploaderProps) {
  const router = useRouter();
  const [items, setItems] = useState<Item[]>([]);
  const [dragOver, setDragOver] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const patch = useCallback((key: string, p: Partial<Item>) => setItems((all) => all.map((i) => (i.key === key ? { ...i, ...p } : i))), []);

  const finish = useCallback(async (item: Item, fileId: string) => {
    const supabase = getBrowserClient();
    const { error } = await supabase.rpc('complete_upload', { p_file_id: fileId });
    if (error) return patch(item.key, { status: 'failed', message: 'Upload could not be confirmed. Please retry.' });
    patch(item.key, { status: 'complete', progress: 100, message: 'Uploaded — security check in progress' });
    await onUploaded?.(fileId, item.file);
    router.refresh();
  }, [onUploaded, patch, router]);

  const startTus = useCallback(async (item: Item, objectPath: string, fileId: string) => {
    const { data } = await getBrowserClient().auth.getSession();
    const token = data.session?.access_token;
    if (!token) return patch(item.key, { status: 'failed', message: 'Your session has ended. Please sign in again.' });
    const upload = new tus.Upload(item.file, {
      endpoint: `${SUPABASE_URL}/storage/v1/upload/resumable`,
      retryDelays: [0, 1000, 3000, 5000, 10000, 20000],
      headers: { authorization: `Bearer ${token}`, apikey: SUPABASE_PUBLISHABLE_KEY, 'x-upsert': 'false' },
      uploadDataDuringCreation: true,
      removeFingerprintOnSuccess: true,
      chunkSize: 6 * 1024 * 1024, // required by Supabase resumable uploads
      metadata: { bucketName: 'quarantine', objectName: objectPath, contentType: item.file.type || 'application/octet-stream', cacheControl: '3600' },
      onProgress: (sent, total) => patch(item.key, { progress: Math.round((sent / total) * 100) }),
      onError: () => patch(item.key, { status: 'failed', message: 'Upload interrupted. Retry to continue from where it stopped.' }),
      onSuccess: () => void finish(item, fileId),
    });
    patch(item.key, { upload, status: 'uploading', fileId });
    const previous = await upload.findPreviousUploads();
    if (previous.length) upload.resumeFromPreviousUpload(previous[0]);
    upload.start();
  }, [finish, patch]);

  const begin = useCallback(async (file: File) => {
    const key = `${file.name}-${file.size}-${crypto.randomUUID()}`;
    const item: Item = { key, file, status: 'preparing', progress: 0 };
    setItems((all) => [...all, item]);
    if (!isAllowedUpload(file.name) || (imagesOnly && !RASTER.test(file.name))) {
      return patch(key, { status: 'rejected', message: imagesOnly ? 'Please use JPG, PNG or WEBP images.' : ERRORS.upload_type_not_allowed });
    }
    if (file.size === 0) return patch(key, { status: 'rejected', message: 'This file is empty.' });
    if (file.size > maxMb * 1024 * 1024) return patch(key, { status: 'rejected', message: `Files can be up to ${maxMb} MB each. Please split it into smaller files (for example a ZIP in parts), reduce the resolution, or ask Red Cherry for a secure transfer link.` });
    const { data, error } = brandProfileId
      ? await getBrowserClient().rpc('create_brand_upload_slot', {
          p_brand_profile_id: brandProfileId, p_filename: file.name, p_size_bytes: file.size, p_mime_type: file.type || undefined,
        })
      : await getBrowserClient().rpc('create_upload_slot', {
          p_category: category, p_filename: file.name, p_size_bytes: file.size, p_mime_type: file.type || undefined,
          p_project_id: projectId, p_job_request_id: jobRequestId, p_client_visible: clientVisible,
        });
    if (error || !data?.[0]) return patch(key, { status: 'rejected', message: ERRORS[error?.message ?? ''] ?? 'Upload could not be started.' });
    await startTus(item, data[0].object_path, data[0].file_id);
  }, [brandProfileId, category, clientVisible, imagesOnly, jobRequestId, maxMb, patch, projectId, startTus]);

  const addFiles = (list: FileList | null) => Array.from(list ?? []).forEach((f) => void begin(f));

  async function remove(item: Item) {
    item.upload?.abort(true).catch(() => {});
    if (item.fileId) {
      const r = await removeFileAction(item.fileId);
      if (!r.ok) return patch(item.key, { message: r.message });
    }
    patch(item.key, { status: 'removed' });
    router.refresh();
  }

  const visible = items.filter((i) => i.status !== 'removed' && i.status !== 'complete');
  return (
    <div>
      <div
        onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
        onDragLeave={() => setDragOver(false)}
        onDrop={(e) => { e.preventDefault(); setDragOver(false); addFiles(e.dataTransfer.files); }}
        className={cn('rounded-2xl border-2 border-dashed px-5 py-6 text-center transition-colors', dragOver ? 'border-cherry-500 bg-cherry-50' : 'border-line bg-paper/60')}
      >
        <p className="text-sm text-ink-soft">Drag files here, or</p>
        <button type="button" onClick={() => inputRef.current?.click()} className={cn(buttonStyles.secondary, 'mt-2')}>{label}</button>
        <input ref={inputRef} type="file" multiple className="sr-only" accept={imagesOnly ? '.jpg,.jpeg,.png,.webp' : accept}
          aria-label={label} data-testid={testId ?? `uploader-${category}`} onChange={(e) => { addFiles(e.target.files); e.target.value = ''; }} />
        <p className="mt-2 text-xs text-ink-faint">{hint ?? `Up to ${maxMb} MB per file. Every file is virus-checked before anyone can download it.`}</p>
      </div>
      {visible.length > 0 && (
        <ul className="mt-3 space-y-2" aria-live="polite">
          {visible.map((i) => (
            <li key={i.key} className="flex items-center gap-3 rounded-xl border border-line bg-surface p-3">
              <FileIcon filename={i.file.name} />
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium">{i.file.name} <span className="font-normal text-ink-faint">· {formatBytes(i.file.size)}</span></p>
                {i.status === 'uploading' || i.status === 'preparing' ? (
                  <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-paper" role="progressbar" aria-valuenow={i.progress} aria-valuemin={0} aria-valuemax={100} aria-label={`Uploading ${i.file.name}`}>
                    <div className="h-full rounded-full bg-cherry-600 transition-all" style={{ width: `${i.progress}%` }} />
                  </div>
                ) : null}
                {i.message && <p className={cn('mt-1 text-xs', i.status === 'failed' || i.status === 'rejected' ? 'text-cherry-700' : 'text-ink-faint')}>{i.message}</p>}
              </div>
              <span className="text-xs tabular-nums text-ink-faint">{i.status === 'uploading' ? `${i.progress}%` : ''}</span>
              {i.status === 'failed' && <button type="button" className={buttonStyles.ghost} onClick={() => { patch(i.key, { status: 'uploading', message: undefined }); i.upload?.start(); }}>Retry</button>}
              {i.status !== 'rejected' && <button type="button" className={buttonStyles.ghost} onClick={() => void remove(i)}>{i.status === 'uploading' ? 'Cancel' : 'Remove'}</button>}
              {i.status === 'rejected' && <button type="button" className={buttonStyles.ghost} onClick={() => patch(i.key, { status: 'removed' })}>Dismiss</button>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
