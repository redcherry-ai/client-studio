'use client';

import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { postMessageAction } from '@/app/projects/actions';
import { formatDateTime } from '@/lib/labels';
import type { LoadedProject, ProjectFile } from '@/lib/projects';
import { FileIcon } from './file-icon';
import { FileUploader } from './file-uploader';
import { buttonStyles, cn, inputStyles } from './ui';

export function Discussion({ projectId, messages, files, currentUserId, maxMb, canPost }: {
  projectId: string; messages: LoadedProject['messages']; files: ProjectFile[]; currentUserId: string; maxMb: number; canPost: boolean;
}) {
  const router = useRouter();
  const [body, setBody] = useState('');
  const [attachments, setAttachments] = useState<string[]>([]);
  const [key, setKey] = useState(() => crypto.randomUUID());
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const byMessage = (id: string) => files.filter((f) => f.message_id === id);

  return (
    <div className="space-y-4">
      {messages.length === 0 ? <p className="text-sm text-ink-soft">No messages yet. Questions and updates about this project go here.</p> : (
        <ol className="space-y-3" aria-label="Messages">
          {messages.map((m) => {
            const author = m.author as { full_name: string | null; email: string; is_admin: boolean } | null;
            const mine = m.author_id === currentUserId;
            return (
              <li key={m.id} className={cn('max-w-[85%] rounded-2xl border p-3 text-sm', author?.is_admin ? 'border-cherry-100 bg-cherry-50/50' : 'border-line bg-surface', mine && 'ml-auto')}
                data-testid="message">
                <p className="text-xs text-ink-faint">{author?.is_admin ? `${author.full_name ?? 'Red Cherry'} · Red Cherry` : (author?.full_name ?? author?.email)} · {formatDateTime(m.created_at)}</p>
                <p className="mt-1 whitespace-pre-wrap break-words">{m.body}</p>
                {byMessage(m.id).map((f) => (
                  <p key={f.id} className="mt-2 flex items-center gap-2 text-xs">
                    <FileIcon filename={f.original_filename} fileId={f.id} className="h-7 w-7 text-[9px]" />
                    {f.status === 'available' ? <a className="text-cherry-700 underline" href={`/api/files/${f.id}/download`}>{f.original_filename}</a>
                      : <span className="text-ink-faint">{f.original_filename} (security check in progress)</span>}
                  </p>
                ))}
              </li>
            );
          })}
        </ol>
      )}
      {canPost && (
        <form className="space-y-3 border-t border-line pt-4" onSubmit={(e) => {
          e.preventDefault();
          start(async () => {
            const r = await postMessageAction(projectId, body, attachments, key);
            if (!r?.ok) return setError(r?.message ?? 'Your message could not be sent.');
            setBody(''); setAttachments([]); setError(null); setKey(crypto.randomUUID());
            router.refresh();
          });
        }}>
          <label htmlFor="message-body" className="block text-sm font-medium">New message</label>
          <textarea id="message-body" value={body} onChange={(e) => setBody(e.target.value)} rows={3} maxLength={20000} className={inputStyles} />
          <details className="text-sm">
            <summary className="cursor-pointer text-ink-soft">Attach files{attachments.length ? ` (${attachments.length} ready)` : ''}</summary>
            <div className="mt-2">
              <FileUploader key={key} projectId={projectId} category="message_attachment" maxMb={maxMb} label="Choose files"
                onUploaded={(id) => setAttachments((a) => [...a, id])} />
            </div>
          </details>
          {error && <p className="text-sm text-cherry-700">{error}</p>}
          <button className={buttonStyles.primary} disabled={pending || (!body.trim() && attachments.length === 0)}>{pending ? 'Sending…' : 'Send message'}</button>
        </form>
      )}
    </div>
  );
}
