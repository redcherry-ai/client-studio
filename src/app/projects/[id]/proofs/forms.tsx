'use client';

import { ChecklistFields, submitKeepingValues } from '@/components/checklist';
import type { ChecklistVersion } from '@/lib/checklists';
import { useRouter } from 'next/navigation';
import { useActionState, useState, useTransition } from 'react';
import { removeFileAction } from '@/app/files/actions';
import { FileIcon } from '@/components/file-icon';
import { FileUploader } from '@/components/file-uploader';
import { FormMessage, SubmitButton, type ActionState } from '@/components/form';
import { Notice, buttonStyles, cn, inputStyles } from '@/components/ui';
import type { Captured } from '@/lib/diagnostics';
import { DiagnosticsFields, diagPayload, emptyDiag, type DiagState } from './diagnostics-fields';
import { addAmendmentAction, approveAction, revealStagingAction, submitFeedbackAction } from './actions';

type Attachment = { id: string; name: string; kind: 'annotated_pdf' | 'supporting'; itemKey?: string };
type Item = { key: string; target: string; url: string; description: string; diag: DiagState };
type Page = { id: string; title: string; path: string };

const newKey = () => crypto.randomUUID();

export function FeedbackForm({ projectId, pkgId, versionId, versionNumber, website, pages, stagingOrigin, maxMb, captured }: {
  projectId: string; pkgId: string; versionId: string; versionNumber: number; website: boolean; pages: Page[]; stagingOrigin: string | null; maxMb: number;
  captured?: Captured;
}) {
  const router = useRouter();
  const [kind, setKind] = useState<'change_request' | 'comment'>('change_request');
  const [body, setBody] = useState('');
  const [items, setItems] = useState<Item[]>(website ? [{ key: newKey(), target: pages[0] ? `page:${pages[0].id}` : 'general', url: '', description: '', diag: emptyDiag() }] : []);
  const [files, setFiles] = useState<Attachment[]>([]);
  const [idempotencyKey, setIdempotencyKey] = useState(newKey);
  const [state, setState] = useState<ActionState>(null);
  const [pending, start] = useTransition();
  const [formKey, setFormKey] = useState(0);

  const patchItem = (key: string, p: Partial<Item>) => setItems((all) => all.map((i) => (i.key === key ? { ...i, ...p } : i)));
  const attach = (kind: Attachment['kind'], itemKey?: string) => (id: string, file: File) =>
    setFiles((all) => [...all, { id, name: file.name, kind, itemKey }]);
  const detach = (a: Attachment) => start(async () => {
    await removeFileAction(a.id);
    setFiles((all) => all.filter((f) => f.id !== a.id));
  });

  function submit() {
    const usedItems = website ? items.filter((i) => i.description.trim() || files.some((f) => f.itemKey === i.key)) : [];
    const payload = {
      kind, body, idempotencyKey,
      items: usedItems.map((i) => ({
        description: i.description.trim(),
        ...(i.target.startsWith('page:') ? { page_id: i.target.slice(5) } : i.target === 'url' ? { page_url: i.url.trim() } : { general: true }),
        ...(diagPayload(i.diag) ? { diagnostics: diagPayload(i.diag) } : {}),
      })),
      files: files.map((f) => {
        const idx = f.itemKey ? usedItems.findIndex((i) => i.key === f.itemKey) : -1;
        return { file_id: f.id, kind: f.kind, ...(idx >= 0 ? { item_index: idx + 1 } : {}) };
      }),
    };
    start(async () => {
      const r = await submitFeedbackAction(projectId, pkgId, versionId, payload);
      setState(r);
      if (r?.ok) {
        setBody(''); setFiles([]); setIdempotencyKey(newKey()); setFormKey((k) => k + 1);
        setItems(website ? [{ key: newKey(), target: pages[0] ? `page:${pages[0].id}` : 'general', url: '', description: '', diag: emptyDiag() }] : []);
        router.refresh();
      }
    });
  }

  const fileList = (list: Attachment[]) => list.length > 0 && (
    <ul className="mt-2 space-y-1">
      {list.map((a) => (
        <li key={a.id} className="flex items-center gap-2 text-sm" data-testid="feedback-attachment">
          <FileIcon filename={a.name} />
          <span className="min-w-0 flex-1 truncate">{a.name} <span className="text-ink-faint">· {a.kind === 'annotated_pdf' ? 'Annotated proof' : 'Attachment'}</span></span>
          <button type="button" className={cn(buttonStyles.ghost, 'px-2 py-1 text-xs')} onClick={() => detach(a)} disabled={pending}>Remove</button>
        </li>
      ))}
    </ul>
  );

  return (
    <div className="space-y-5" key={formKey} data-testid="feedback-form">
      <fieldset>
        <legend className="mb-2 text-sm font-medium">What kind of feedback is this?</legend>
        <div className="flex flex-wrap gap-4 text-sm">
          <label className="flex items-center gap-2"><input type="radio" name="kind" checked={kind === 'change_request'} onChange={() => setKind('change_request')} />Request changes</label>
          <label className="flex items-center gap-2"><input type="radio" name="kind" checked={kind === 'comment'} onChange={() => setKind('comment')} />Just a comment</label>
        </div>
        <p className="mt-1 text-xs text-ink-faint">{kind === 'change_request' ? 'Red Cherry will prepare a revised version.' : 'A comment or question — it does not ask for a new version.'}</p>
      </fieldset>

      <div>
        <label htmlFor="feedback-body" className="mb-1.5 block text-sm font-medium">{website ? 'Overall feedback' : 'Your feedback'} {website && <span className="font-normal text-ink-faint">(optional if you add page items)</span>}</label>
        <textarea id="feedback-body" rows={5} maxLength={20000} value={body} onChange={(e) => setBody(e.target.value)} className={inputStyles}
          placeholder={website ? 'Anything that applies to the whole site…' : 'Tell us what to change — be as specific as you can (colours, wording, sizes, positions).'} />
      </div>

      {website && (
        <div className="space-y-3">
          <p className="text-sm font-medium">Page-by-page feedback</p>
          {items.map((it, n) => (
            <div key={it.key} className="space-y-2 rounded-2xl border border-line bg-paper/50 p-4" data-testid="feedback-item">
              <div className="flex items-center justify-between gap-2">
                <p className="text-sm font-semibold">Item {n + 1}</p>
                {items.length > 1 && <button type="button" className={cn(buttonStyles.ghost, 'px-2 py-1 text-xs')} onClick={() => setItems((all) => all.filter((x) => x.key !== it.key))}>Remove item</button>}
              </div>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <div>
                  <label htmlFor={`target-${it.key}`} className="mb-1.5 block text-sm">Which page?</label>
                  <select id={`target-${it.key}`} value={it.target} onChange={(e) => patchItem(it.key, { target: e.target.value })} className={inputStyles}>
                    {pages.map((p) => <option key={p.id} value={`page:${p.id}`}>{p.title} ({p.path})</option>)}
                    <option value="url">Another page (paste its link)</option>
                    <option value="general">The whole site</option>
                  </select>
                </div>
                {it.target === 'url' && (
                  <div>
                    <label htmlFor={`url-${it.key}`} className="mb-1.5 block text-sm">Page link</label>
                    <input id={`url-${it.key}`} type="url" value={it.url} onChange={(e) => patchItem(it.key, { url: e.target.value })} className={inputStyles}
                      placeholder={stagingOrigin ? `${stagingOrigin}/…` : 'https://…'} />
                  </div>
                )}
              </div>
              <div>
                <label htmlFor={`desc-${it.key}`} className="mb-1.5 block text-sm">What should change?</label>
                <textarea id={`desc-${it.key}`} rows={3} maxLength={10000} value={it.description} onChange={(e) => patchItem(it.key, { description: e.target.value })} className={inputStyles} />
              </div>
              {fileList(files.filter((f) => f.itemKey === it.key))}
              <FileUploader projectId={projectId} category="feedback" maxMb={maxMb} imagesOnly testId={`uploader-item-${n + 1}`} label="Add a screenshot"
                hint="JPG, PNG or WEBP. Screenshots are private to your team and Red Cherry." onUploaded={attach('supporting', it.key)} />
              <DiagnosticsFields idp={`diag-${n + 1}`} d={it.diag} onChange={(diag) => patchItem(it.key, { diag })}
                captured={captured ?? { device_type: null, browser: null, os: null }} />
            </div>
          ))}
          <button type="button" className={buttonStyles.secondary}
            onClick={() => setItems((all) => [...all, { key: newKey(), target: pages[0] ? `page:${pages[0].id}` : 'general', url: '', description: '', diag: emptyDiag() }])}>
            Add another page item
          </button>
        </div>
      )}

      {!website && (
        <div>
          <p className="mb-1 text-sm font-medium">Marked-up proof <span className="font-normal text-ink-faint">(optional)</span></p>
          <p className="mb-2 text-xs text-ink-faint">Download the PDF, add comments in your PDF reader (e.g. Acrobat or Preview), then upload it here.</p>
          {fileList(files.filter((f) => f.kind === 'annotated_pdf'))}
          <FileUploader projectId={projectId} category="feedback" maxMb={maxMb} accept=".pdf" testId="uploader-annotated-pdf" label="Upload annotated PDF"
            hint={`PDF, up to ${maxMb} MB. Private to your team and Red Cherry.`} onUploaded={attach('annotated_pdf')} />
        </div>
      )}
      <div>
        <p className="mb-2 text-sm font-medium">Other files <span className="font-normal text-ink-faint">(optional — new copy, photos, logos)</span></p>
        {fileList(files.filter((f) => f.kind === 'supporting' && !f.itemKey))}
        <FileUploader projectId={projectId} category="feedback" maxMb={maxMb} testId="uploader-supporting" label="Add files" onUploaded={attach('supporting')} />
      </div>

      <FormMessage state={state} />
      <button type="button" onClick={submit} disabled={pending} aria-busy={pending} className={buttonStyles.primary}>
        {pending ? 'Sending…' : kind === 'change_request' ? `Send change request on version ${versionNumber}` : `Send comment on version ${versionNumber}`}
      </button>
      <p className="text-xs text-ink-faint">Your feedback is linked to version {versionNumber} and cannot be edited afterwards — you can add to it later.</p>
    </div>
  );
}

export function StagingLogin({ pkgId }: { pkgId: string }) {
  const [creds, setCreds] = useState<{ username?: string; password?: string; message?: string } | null>(null);
  const [pending, start] = useTransition();
  if (creds?.password) {
    return (
      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 rounded-xl bg-paper/60 p-3 text-sm" data-testid="staging-login">
        {creds.username && <><dt className="text-ink-soft">Username</dt><dd className="font-mono">{creds.username}</dd></>}
        <dt className="text-ink-soft">Password</dt><dd className="font-mono">{creds.password}</dd>
      </dl>
    );
  }
  return (
    <div>
      <button type="button" className={buttonStyles.secondary} disabled={pending} onClick={() => start(async () => setCreds(await revealStagingAction(pkgId)))}>
        {pending ? 'Loading…' : 'Show the preview login'}
      </button>
      {creds?.message && <div className="mt-2"><Notice tone="error">{creds.message}</Notice></div>}
    </div>
  );
}

export function AmendmentForm({ projectId, pkgId, feedbackId }: { projectId: string; pkgId: string; feedbackId: string }) {
  const [state, action] = useActionState<ActionState, FormData>(addAmendmentAction.bind(null, projectId, pkgId, feedbackId), null);
  const [open, setOpen] = useState(false);
  if (!open && !state) return <button type="button" className={cn(buttonStyles.ghost, 'px-2 py-1 text-xs')} onClick={() => setOpen(true)}>Add to this feedback</button>;
  return (
    <form action={action} className="mt-2 space-y-2" key={state?.ok ? 'done' : 'form'}>
      <label htmlFor={`amend-${feedbackId}`} className="sr-only">Addition</label>
      <textarea id={`amend-${feedbackId}`} name="body" rows={2} maxLength={20000} className={inputStyles} placeholder="Something you forgot to mention…" />
      <FormMessage state={state} />
      <SubmitButton variant="secondary" pendingLabel="Sending…">Add</SubmitButton>
    </form>
  );
}

export function ApprovePanel({ projectId, pkgId, versionId, versionNumber, declaration, idempotencyKey, website, summary, checklist }: {
  projectId: string; pkgId: string; versionId: string; versionNumber: number; declaration: { version: string; body: string };
  idempotencyKey: string; website: boolean; checklist?: ChecklistVersion | null;
  summary: { organisation: string; project: string; proof: string; files: string[]; deployment?: string | null };
}) {
  const [state, action, pending] = useActionState<ActionState, FormData>(approveAction.bind(null, projectId, pkgId, versionId, declaration.version, idempotencyKey), null);
  const [open, setOpen] = useState(false);
  const [checked, setChecked] = useState(false);
  const [listDone, setListDone] = useState(!checklist);
  const what = website ? 'website' : 'artwork';
  if (!open) {
    return (
      <div className="space-y-2">
        <p className="text-sm">You are a designated approver for this {what}.</p>
        <button type="button" className={buttonStyles.primary} onClick={() => setOpen(true)}>{website ? 'Approve website' : 'Approve artwork'}</button>
      </div>
    );
  }
  return (
    <form onSubmit={submitKeepingValues(action)} className="space-y-3" data-testid="approve-form">
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 rounded-xl border border-line p-3 text-sm">
        <dt className="text-ink-soft">Client</dt><dd>{summary.organisation}</dd>
        <dt className="text-ink-soft">Project</dt><dd>{summary.project}</dd>
        <dt className="text-ink-soft">Proof</dt><dd>{summary.proof}</dd>
        <dt className="text-ink-soft">Version</dt><dd><strong>Version {versionNumber}</strong> (current)</dd>
        {website && summary.deployment && <><dt className="text-ink-soft">Deployment</dt><dd className="break-all">{summary.deployment}</dd></>}
        {summary.files.length > 0 && <><dt className="text-ink-soft">Files</dt><dd><ul>{summary.files.map((f) => <li key={f} className="break-all">{f}</li>)}</ul></dd></>}
        <dt className="text-ink-soft">Approval type</dt><dd>Client Approval</dd>
      </dl>
      {checklist && <ChecklistFields name={checklist.name} items={checklist.items} onComplete={setListDone} />}
      <blockquote className="rounded-xl bg-paper/70 p-3 text-sm text-ink-soft">{declaration.body}</blockquote>
      <label className="flex items-start gap-2 text-sm">
        <input type="checkbox" name="confirm" value="yes" checked={checked} onChange={(e) => setChecked(e.target.checked)} className="mt-1" />
        <span>I have reviewed version {versionNumber} and agree with the statement above.</span>
      </label>
      <FormMessage state={state} />
      <div className="flex flex-wrap gap-2">
        <button type="submit" disabled={pending} aria-busy={pending} className={cn(buttonStyles.primary, checked && listDone ? '' : 'opacity-60')}>{pending ? 'Approving…' : website ? 'Confirm website approval' : 'Confirm artwork approval'}</button>
        <button type="button" className={buttonStyles.ghost} onClick={() => setOpen(false)}>Cancel</button>
      </div>
    </form>
  );
}
