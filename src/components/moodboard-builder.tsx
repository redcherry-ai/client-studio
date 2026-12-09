'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState, useTransition } from 'react';
import {
  addImageItemAction, addLinkItemAction, ensureMoodboardAction, removeItemAction, reorderItemsAction,
  sendMoodboardChangesAction, updateItemAction,
} from '@/app/requests/moodboard-actions';
import type { BoardItem } from '@/lib/requests';
import { FileUploader } from './file-uploader';
import { Badge, Notice, buttonStyles, cn, inputStyles } from './ui';

type Props = {
  boardId: string | null;
  boardStatus: 'draft' | 'submitted' | 'archived' | null;
  items: BoardItem[];
  editable: boolean;
  /** Upload target for new images: the project once accepted, otherwise the request. */
  requestId?: string;
  projectId?: string | null;
  submittedAt: string | null;
  lastRevisedAt: string | null;
  maxMb: number;
  revalidate?: string;
  /** Administrators also see removed items. */
  showRemoved?: boolean;
};

function hostOf(url: string) {
  try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return url; }
}

function changeFlag(item: BoardItem, since: string | null): 'new' | 'edited' | 'removed' | null {
  if (!since) return null;
  if (item.removed_at && item.removed_at > since) return 'removed';
  if (item.created_at > since) return 'new';
  if (item.updated_at > since) return 'edited';
  return null;
}

export function MoodboardBuilder(props: Props) {
  const { items, editable, submittedAt, lastRevisedAt, maxMb, revalidate, showRemoved, requestId, projectId } = props;
  const router = useRouter();
  const [boardId, setBoardId] = useState(props.boardId);
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [link, setLink] = useState('');
  const [linkCaption, setLinkCaption] = useState('');
  // Optimistic local order, discarded as soon as the server's order changes.
  const sig = items.map((i) => `${i.id}:${i.sort_order}`).join(',');
  const [local, setLocal] = useState<{ sig: string; ids: string[] } | null>(null);
  const order = local && local.sig === sig ? local.ids : items.map((i) => i.id);
  const setOrder = (ids: string[]) => setLocal({ sig, ids });
  const [dragId, setDragId] = useState<string | null>(null);
  const [lightbox, setLightbox] = useState<number | null>(null);
  const [summary, setSummary] = useState('');
  const [sent, setSent] = useState(false);

  const byId = new Map(items.map((i) => [i.id, i]));
  const active = order.map((id) => byId.get(id)!).filter((i) => i && !i.removed_at);
  const removed = items.filter((i) => i.removed_at);
  const images = active.filter((i) => i.item_type === 'uploaded_image' && i.file?.status === 'available');
  const since = lastRevisedAt ?? submittedAt;
  const hasUnsentChanges = !!since && items.some((i) => changeFlag(i, since) !== null);

  async function ensureBoard(): Promise<string | null> {
    if (boardId) return boardId;
    if (!requestId) return null;
    const r = await ensureMoodboardAction(requestId);
    if (!r.ok || !r.id) { setError(r.message ?? 'The mood board could not be created.'); return null; }
    setBoardId(r.id);
    return r.id;
  }

  const run = (fn: () => Promise<{ ok: boolean; message?: string }>) => start(async () => {
    setError(null);
    const r = await fn();
    if (!r.ok) setError(r.message ?? 'Something went wrong.');
    router.refresh();
  });

  function move(id: string, delta: number) {
    const idx = order.indexOf(id);
    const target = idx + delta;
    if (target < 0 || target >= order.length) return;
    const next = [...order];
    [next[idx], next[target]] = [next[target], next[idx]];
    setOrder(next);
    if (boardId) run(() => reorderItemsAction(boardId, next, revalidate));
  }

  function dropOn(targetId: string) {
    if (!dragId || dragId === targetId) return;
    const next = order.filter((i) => i !== dragId);
    next.splice(next.indexOf(targetId), 0, dragId);
    setOrder(next);
    setDragId(null);
    if (boardId) run(() => reorderItemsAction(boardId, next, revalidate));
  }

  return (
    <div className="space-y-5">
      {error && <Notice tone="error">{error}</Notice>}

      {active.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-line bg-paper/60 px-5 py-8 text-center text-sm text-ink-soft">
          {editable ? 'Add images you love, or links to examples on websites or Pinterest. Pictures often say more than words!' : 'No inspiration items.'}
        </div>
      ) : (
        <ol className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3" aria-label="Mood board items">
          {active.map((item, idx) => (
            <li key={item.id}
              draggable={editable}
              onDragStart={() => setDragId(item.id)}
              onDragOver={(e) => editable && e.preventDefault()}
              onDrop={() => dropOn(item.id)}
              className={cn('flex flex-col overflow-hidden rounded-2xl border border-line bg-surface', dragId === item.id && 'opacity-50')}
              data-testid="moodboard-item">
              <ItemMedia item={item} onOpen={() => setLightbox(images.findIndex((i) => i.id === item.id))} />
              <div className="flex flex-1 flex-col gap-2 p-3">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-xs text-ink-faint">#{idx + 1}</span>
                  {(() => {
                    const f = changeFlag(item, since);
                    return f && <Badge tone={f === 'new' ? 'success' : 'attention'}>{f === 'new' ? 'New since submission' : 'Edited since submission'}</Badge>;
                  })()}
                </div>
                {editable ? (
                  <ItemNotes item={item} onSave={(fields) => run(() => updateItemAction(item.id, fields, revalidate))} disabled={pending} />
                ) : (
                  <ItemNotesView item={item} />
                )}
                {editable && (
                  <div className="mt-auto flex flex-wrap gap-1 border-t border-line pt-2">
                    <button type="button" className={cn(buttonStyles.ghost, 'px-2 py-1 text-xs')} disabled={idx === 0 || pending}
                      onClick={() => move(item.id, -1)} aria-label={`Move item ${idx + 1} earlier`}>← Earlier</button>
                    <button type="button" className={cn(buttonStyles.ghost, 'px-2 py-1 text-xs')} disabled={idx === active.length - 1 || pending}
                      onClick={() => move(item.id, 1)} aria-label={`Move item ${idx + 1} later`}>Later →</button>
                    <button type="button" className={cn(buttonStyles.ghost, 'ml-auto px-2 py-1 text-xs text-cherry-700')} disabled={pending}
                      onClick={() => { if (confirm('Remove this item from the mood board?')) run(() => removeItemAction(item.id, revalidate)); }}>Remove</button>
                  </div>
                )}
              </div>
            </li>
          ))}
        </ol>
      )}

      {showRemoved && removed.length > 0 && (
        <details className="rounded-xl border border-line bg-paper/60 p-3 text-sm">
          <summary className="cursor-pointer text-ink-soft">Removed by the client ({removed.length})</summary>
          <ul className="mt-2 space-y-1 text-ink-soft">
            {removed.map((i) => <li key={i.id} className="line-through">{i.caption ?? i.external_url ?? i.file?.original_filename ?? 'Image'}</li>)}
          </ul>
        </details>
      )}

      {editable && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <div className="rounded-2xl border border-line bg-surface p-4">
            <p className="mb-3 text-sm font-medium">Add inspiration images</p>
            <FileUploader category="moodboard_image" imagesOnly maxMb={maxMb}
              projectId={projectId ?? undefined} jobRequestId={projectId ? undefined : requestId}
              label="Choose images" hint={`JPG, PNG or WEBP, up to ${maxMb} MB each. Images appear once their security check finishes.`}
              onUploaded={async (fileId) => {
                const id = await ensureBoard();
                if (id) { const r = await addImageItemAction(id, fileId, revalidate); if (!r.ok) setError(r.message ?? null); }
              }} />
          </div>
          <form className="rounded-2xl border border-line bg-surface p-4" onSubmit={(e) => {
            e.preventDefault();
            start(async () => {
              setError(null);
              const id = await ensureBoard();
              if (!id) return;
              const r = await addLinkItemAction(id, link, linkCaption, revalidate);
              if (!r.ok) return setError(r.message ?? 'That link could not be added.');
              setLink(''); setLinkCaption('');
              router.refresh();
            });
          }}>
            <p className="mb-3 text-sm font-medium">Add a link (website, Pinterest, Behance…)</p>
            <label htmlFor="mb-link" className="mb-1 block text-xs text-ink-soft">Web address</label>
            <input id="mb-link" type="url" required placeholder="https://" value={link} onChange={(e) => setLink(e.target.value)} className={inputStyles} />
            <label htmlFor="mb-link-caption" className="mb-1 mt-3 block text-xs text-ink-soft">What do you like about it? (optional)</label>
            <input id="mb-link-caption" value={linkCaption} maxLength={300} onChange={(e) => setLinkCaption(e.target.value)} className={inputStyles} />
            <button className={cn(buttonStyles.secondary, 'mt-3')} disabled={pending}>Add link</button>
            <p className="mt-2 text-xs text-ink-faint">We only store the link — we never copy pictures from other websites.</p>
          </form>
        </div>
      )}

      {editable && props.boardStatus === 'submitted' && boardId && (
        <div className="rounded-2xl border border-cherry-100 bg-cherry-50/60 p-4">
          {sent ? <p className="text-sm text-ok-700">Thanks — Red Cherry has been told about your changes.</p> : (
            <>
              <p className="text-sm font-medium">Changed your mind about something?</p>
              <p className="mt-1 text-sm text-ink-soft">Your original submission is kept. When you have finished updating the board, let Red Cherry know what changed.</p>
              <label htmlFor="mb-summary" className="mb-1 mt-3 block text-xs text-ink-soft">What has changed? (optional)</label>
              <textarea id="mb-summary" value={summary} onChange={(e) => setSummary(e.target.value)} maxLength={1000} rows={2} className={inputStyles} />
              <button type="button" className={cn(buttonStyles.primary, 'mt-3')} disabled={pending || !hasUnsentChanges}
                onClick={() => start(async () => {
                  const r = await sendMoodboardChangesAction(boardId, summary, revalidate);
                  if (!r.ok) return setError(r.message ?? null);
                  setSent(true); setSummary(''); router.refresh();
                })}>Send changes to Red Cherry</button>
              {!hasUnsentChanges && <p className="mt-2 text-xs text-ink-faint">No unsent changes.</p>}
            </>
          )}
        </div>
      )}

      {lightbox !== null && images[lightbox] && (
        <Lightbox item={images[lightbox]} index={lightbox} total={images.length}
          onClose={() => setLightbox(null)}
          onPrev={() => setLightbox((lightbox - 1 + images.length) % images.length)}
          onNext={() => setLightbox((lightbox + 1) % images.length)} />
      )}
    </div>
  );
}

function ItemMedia({ item, onOpen }: { item: BoardItem; onOpen: () => void }) {
  if (item.item_type === 'external_link' && item.external_url) {
    return (
      <a href={item.external_url} target="_blank" rel="noopener noreferrer nofollow"
        className="flex aspect-[4/3] flex-col items-center justify-center gap-1 bg-paper p-4 text-center hover:bg-cherry-50">
        <span aria-hidden className="text-2xl">↗</span>
        <span className="text-sm font-medium text-cherry-800">{hostOf(item.external_url)}</span>
        <span className="line-clamp-2 break-all text-xs text-ink-faint">{item.external_url}</span>
        <span className="text-[11px] text-ink-faint">Opens an external website</span>
      </a>
    );
  }
  const status = item.file?.status;
  if (status === 'available') {
    return (
      <button type="button" onClick={onOpen} className="block aspect-[4/3] overflow-hidden bg-paper" aria-label={`Enlarge ${item.caption ?? 'image'}`}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={`/api/files/${item.project_file_id}/preview`} alt={item.caption ?? item.file?.original_filename ?? 'Inspiration image'}
          className="h-full w-full object-cover" loading="lazy" />
      </button>
    );
  }
  return (
    <div className="flex aspect-[4/3] items-center justify-center bg-paper p-4 text-center text-xs text-ink-faint">
      {status === 'rejected' ? 'This image failed the security check and was removed.' : 'Checking image… it will appear shortly.'}
    </div>
  );
}

function ItemNotesView({ item }: { item: BoardItem }) {
  return (
    <div className="space-y-1.5 text-sm">
      {item.caption && <p className="font-medium">{item.caption}</p>}
      {item.likes_notes && <p><span className="text-ink-faint">Likes: </span>{item.likes_notes}</p>}
      {item.dislikes_notes && <p><span className="text-ink-faint">Avoid: </span>{item.dislikes_notes}</p>}
    </div>
  );
}

function ItemNotes({ item, onSave, disabled }: { item: BoardItem; onSave: (f: { caption: string; likes_notes: string; dislikes_notes: string }) => void; disabled: boolean }) {
  const [caption, setCaption] = useState(item.caption ?? '');
  const [likes, setLikes] = useState(item.likes_notes ?? '');
  const [dislikes, setDislikes] = useState(item.dislikes_notes ?? '');
  const dirty = caption !== (item.caption ?? '') || likes !== (item.likes_notes ?? '') || dislikes !== (item.dislikes_notes ?? '');
  const id = item.id.slice(0, 8);
  return (
    <div className="space-y-2 text-sm">
      <label className="block text-xs text-ink-soft" htmlFor={`cap-${id}`}>Caption</label>
      <input id={`cap-${id}`} value={caption} maxLength={300} onChange={(e) => setCaption(e.target.value)} className={cn(inputStyles, 'py-1.5')} />
      <label className="block text-xs text-ink-soft" htmlFor={`like-${id}`}>What do you love about this example?</label>
      <textarea id={`like-${id}`} value={likes} maxLength={2000} rows={2} placeholder="The colour, layout, typography or overall feel?" onChange={(e) => setLikes(e.target.value)} className={cn(inputStyles, 'py-1.5')} />
      <label className="block text-xs text-ink-soft" htmlFor={`dis-${id}`}>Anything you&apos;d prefer we avoid?</label>
      <textarea id={`dis-${id}`} value={dislikes} maxLength={2000} rows={2} onChange={(e) => setDislikes(e.target.value)} className={cn(inputStyles, 'py-1.5')} />
      {dirty && <button type="button" disabled={disabled} className={cn(buttonStyles.secondary, 'px-3 py-1.5 text-xs')}
        onClick={() => onSave({ caption, likes_notes: likes, dislikes_notes: dislikes })}>Save notes</button>}
    </div>
  );
}

function Lightbox({ item, index, total, onClose, onPrev, onNext }: { item: BoardItem; index: number; total: number; onClose: () => void; onPrev: () => void; onNext: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { ref.current?.showModal(); }, []);
  return (
    <dialog ref={ref} onClose={onClose} onKeyDown={(e) => { if (e.key === 'ArrowLeft') onPrev(); if (e.key === 'ArrowRight') onNext(); }}
      className="m-auto max-h-[92vh] w-[min(1100px,94vw)] rounded-2xl bg-surface p-0 backdrop:bg-ink/70" aria-label="Enlarged inspiration image">
      <div className="flex items-center justify-between border-b border-line px-4 py-2 text-sm">
        <span className="text-ink-soft">{index + 1} of {total}</span>
        <div className="flex gap-1">
          <button type="button" className={buttonStyles.ghost} onClick={onPrev} aria-label="Previous image">←</button>
          <button type="button" className={buttonStyles.ghost} onClick={onNext} aria-label="Next image">→</button>
          <button type="button" className={buttonStyles.ghost} onClick={() => ref.current?.close()}>Close</button>
        </div>
      </div>
      <div className="grid grid-cols-1 gap-4 p-4 md:grid-cols-[1fr_260px]">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={`/api/files/${item.project_file_id}/preview`} alt={item.caption ?? 'Inspiration image'} className="max-h-[75vh] w-full rounded-lg object-contain bg-paper" />
        <ItemNotesView item={item} />
      </div>
    </dialog>
  );
}
