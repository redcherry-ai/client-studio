'use client';

import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { updateTaskAction, uploadForTaskAction } from '@/app/onboarding/actions';
import { FileUploader } from './file-uploader';
import { Badge, buttonStyles, cn, inputStyles } from './ui';
import { KIND_LABELS, type OnboardingTask } from '@/lib/onboarding';

function TaskRow({ t, canEdit, profileId, maxMb }: { t: OnboardingTask; canEdit: boolean; profileId: string | null; maxMb: number }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [note, setNote] = useState('');
  const [msg, setMsg] = useState<string | null>(null);
  const run = (status: 'open' | 'done' | 'skipped') => start(async () => {
    const r = await updateTaskAction(t.id, status, note);
    setMsg(r?.ok ? null : r?.message ?? null);
    if (r?.ok) setNote('');
    router.refresh();
  });
  return (
    <li className="py-4" data-testid="onboarding-task" data-status={t.status}>
      <div className="flex flex-wrap items-start gap-3">
        <span aria-hidden className={cn('mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border text-xs',
          t.status === 'done' ? 'border-ok-700 bg-ok-700 text-white' : t.status === 'skipped' ? 'border-line bg-paper text-ink-faint' : 'border-line')}>
          {t.status === 'done' ? '✓' : t.status === 'skipped' ? '–' : ''}</span>
        <div className="min-w-0 flex-1">
          <p className="flex flex-wrap items-center gap-2 font-medium">{t.title}
            {!t.required && <Badge tone="muted">Optional</Badge>}
            {t.status === 'skipped' && <Badge tone="muted">Not applicable</Badge>}</p>
          <p className="text-xs text-ink-faint">{KIND_LABELS[t.kind]}</p>
          {t.help_text && <p className="mt-1 text-sm text-ink-soft">{t.help_text}</p>}
          {t.asset && <p className="mt-1 text-sm">Uploaded: <strong>{t.asset.title}</strong> <span className="text-ink-faint">({t.asset.status === 'pending_verification' ? 'in your Brand Hub, awaiting Red Cherry’s check' : 'in your Brand Hub'})</span></p>}
          {t.note && <p className="mt-1 whitespace-pre-wrap rounded-lg bg-paper/60 p-2 text-sm">{t.note}</p>}
          {t.status !== 'open' && t.completer && <p className="mt-1 text-xs text-ink-faint">By {t.completer.full_name ?? t.completer.email}</p>}

          {canEdit && t.status === 'open' && (
            <div className="mt-3 space-y-2">
              {t.kind === 'upload' ? (profileId ? (
                <FileUploader brandProfileId={profileId} category="brand_asset" maxMb={maxMb} label="Upload a file" testId={`uploader-onboarding-${t.sort_order}`}
                  hint={`Up to ${maxMb} MB. It goes into your Brand Hub, privately, and Red Cherry checks it.`}
                  onUploaded={async (fileId, file) => { const r = await uploadForTaskAction(t.id, profileId, fileId, file.name); setMsg(r?.ok ? null : r?.message ?? null); router.refresh(); }} />
              ) : <p className="text-sm text-ink-soft">Red Cherry is setting up your Brand Hub. You can upload here shortly.</p>) : (
                <>
                  {t.kind === 'task' && (
                    <textarea aria-label={`Notes for “${t.title}”`} rows={2} maxLength={2000} value={note} onChange={(e) => setNote(e.target.value)}
                      placeholder="Anything Red Cherry should know (optional)" className={cn(inputStyles, 'text-sm')} />
                  )}
                  <button type="button" disabled={pending} onClick={() => run('done')} className={cn(buttonStyles.secondary, 'text-sm')}>
                    {t.kind === 'confirm' ? 'I’ve read this' : 'Mark as done'}</button>
                </>
              )}
              {!t.required && <button type="button" disabled={pending} onClick={() => run('skipped')} className={cn(buttonStyles.ghost, 'ml-1 text-sm')}>Not applicable</button>}
            </div>
          )}
          {canEdit && t.status !== 'open' && (
            <button type="button" disabled={pending} onClick={() => run('open')} className={cn(buttonStyles.ghost, 'mt-1 px-2 py-1 text-xs')}>Reopen</button>
          )}
          {msg && <p className="mt-1 text-sm text-cherry-700">{msg}</p>}
        </div>
      </div>
    </li>
  );
}

export function OnboardingTasks({ tasks, canEdit, profileId, maxMb }: { tasks: OnboardingTask[]; canEdit: boolean; profileId: string | null; maxMb: number }) {
  return <ul className="divide-y divide-line">{tasks.map((t) => <TaskRow key={t.id} t={t} canEdit={canEdit} profileId={profileId} maxMb={maxMb} />)}</ul>;
}
