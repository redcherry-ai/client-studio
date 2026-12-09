'use client';

import { useRouter } from 'next/navigation';
import { useActionState, useState, useTransition } from 'react';
import {
  addAssetAction, addColourAction, addMessageAction, addTypefaceAction, deleteBrandRowAction, promoteFileAction, referenceAssetAction,
  removeReferenceAction, replaceAssetAction, setAssetStatusAction, setBrandMemberAction, updateBrandSettingsAction,
} from '@/app/brand/actions';
import { FileUploader } from './file-uploader';
import { FormMessage, SubmitButton, type ActionState } from './form';
import { Field, SelectField, buttonStyles, cn, inputStyles } from './ui';

export function CopyValue({ label, value }: { label: string; value: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button type="button" className="group inline-flex items-center gap-1.5 rounded-md px-1.5 py-0.5 text-left font-mono text-xs hover:bg-cherry-50"
      aria-label={`Copy ${label} ${value}`}
      onClick={async () => {
        try { await navigator.clipboard.writeText(value); setCopied(true); setTimeout(() => setCopied(false), 1500); } catch { /* clipboard unavailable */ }
      }}>
      <span className="text-ink-faint">{label}</span> {value}
      <span className="text-[10px] text-cherry-700 opacity-0 group-hover:opacity-100">{copied ? 'Copied' : 'Copy'}</span>
    </button>
  );
}

const SECTION_OPTIONS = [
  ['logo', 'Logo'], ['guideline', 'Brand guidelines'], ['imagery', 'Photography / imagery'],
  ['approved_creative', 'Approved creative'], ['font', 'Font file'], ['other', 'Other'],
] as const;

export function AddAssetForm({ profileId, maxMb, defaultSection = 'logo', admin }: { profileId: string; maxMb: number; defaultSection?: string; admin: boolean }) {
  const router = useRouter();
  const [section, setSection] = useState(defaultSection);
  const [title, setTitle] = useState('');
  const [variant, setVariant] = useState('');
  const [usage, setUsage] = useState('both');
  const [message, setMessage] = useState<ActionState>(null);
  return (
    <div className="space-y-3 rounded-2xl border border-line bg-paper/50 p-4" data-testid="add-asset-form">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <SelectField label="Section" name="section" value={section} onChange={(e) => setSection(e.target.value)}>
          {SECTION_OPTIONS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
        </SelectField>
        <Field id="asset-title" label="Name" name="title" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} placeholder="e.g. Primary logo" />
        {section === 'logo' && <Field id="asset-variant" label="Variation (optional)" name="variant" value={variant} onChange={(e) => setVariant(e.target.value)} maxLength={100} placeholder="Primary, Icon mark, Monochrome…" />}
        <SelectField label="For" name="usage" value={usage} onChange={(e) => setUsage(e.target.value)}>
          <option value="both">Print and digital</option><option value="print">Print</option><option value="digital">Digital</option>
        </SelectField>
      </div>
      <FileUploader brandProfileId={profileId} category="brand_asset" maxMb={maxMb} label="Choose a file" testId="uploader-brand"
        hint={`Up to ${maxMb} MB. Every file is virus-checked.${admin ? '' : ' Red Cherry checks new assets before marking them approved.'}`}
        onUploaded={async (fileId, file) => {
          const r = await addAssetAction(profileId, fileId, { section, title: title || file.name.replace(/\.[^.]+$/, ''), variant, usage });
          setMessage(r);
          if (r?.ok) { setTitle(''); setVariant(''); }
          router.refresh();
        }} />
      <FormMessage state={message} />
    </div>
  );
}

export function AssetActions({ assetId, profileId, status, canEdit, admin, maxMb }: {
  assetId: string; profileId: string; status: string; canEdit: boolean; admin: boolean; maxMb: number;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [replacing, setReplacing] = useState(false);
  const [note, setNote] = useState('');
  const [msg, setMsg] = useState<string | null>(null);
  const act = (s: 'approved' | 'archived') => start(async () => { const r = await setAssetStatusAction(assetId, s); setMsg(r?.ok ? null : r?.message ?? null); router.refresh(); });
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-1">
        {admin && status === 'pending_verification' && <button type="button" disabled={pending} className={cn(buttonStyles.secondary, 'px-2.5 py-1 text-xs')} onClick={() => act('approved')}>Approve asset</button>}
        {admin && status === 'archived' && <button type="button" disabled={pending} className={cn(buttonStyles.ghost, 'px-2 py-1 text-xs')} onClick={() => act('approved')}>Restore</button>}
        {canEdit && status !== 'archived' && <button type="button" className={cn(buttonStyles.ghost, 'px-2 py-1 text-xs')} onClick={() => setReplacing((r) => !r)}>Replace file</button>}
        {canEdit && status !== 'archived' && <button type="button" disabled={pending} className={cn(buttonStyles.ghost, 'px-2 py-1 text-xs')} onClick={() => act('archived')}>Archive</button>}
      </div>
      {replacing && (
        <div className="space-y-2 rounded-xl border border-line p-3">
          <label htmlFor={`note-${assetId}`} className="block text-xs font-medium">What changed? (optional)</label>
          <input id={`note-${assetId}`} value={note} onChange={(e) => setNote(e.target.value)} maxLength={1000} className={inputStyles} />
          <FileUploader brandProfileId={profileId} category="brand_asset" maxMb={maxMb} label="Choose the new file" testId={`uploader-replace-${assetId}`}
            hint="The previous version is kept. Jobs that used it keep pointing at it."
            onUploaded={async (fileId) => { const r = await replaceAssetAction(assetId, fileId, note); setMsg(r?.message ?? null); setReplacing(false); router.refresh(); }} />
        </div>
      )}
      {msg && <p className="text-xs text-ink-soft">{msg}</p>}
    </div>
  );
}

export function AddColourForm({ profileId, orgId }: { profileId: string; orgId: string }) {
  const [state, action] = useActionState<ActionState, FormData>(addColourAction.bind(null, profileId, orgId), null);
  const v = state?.ok ? {} : (state?.values ?? {});
  return (
    <form action={action} className="space-y-3 rounded-2xl border border-line bg-paper/50 p-4" key={state?.ok ? state.message : 'colour'} data-testid="add-colour-form">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <Field id="colour-name" label="Colour name" name="name" defaultValue={v.name} maxLength={100} required />
        <Field id="colour-hex" label="HEX" name="hex" defaultValue={v.hex} placeholder="#C6012B" required />
        <SelectField label="Role" name="role" defaultValue={v.role ?? 'primary'}><option value="primary">Primary</option><option value="secondary">Secondary</option></SelectField>
        <Field id="colour-rgb" label="RGB (optional)" name="rgb" defaultValue={v.rgb} placeholder="198, 1, 43" />
        <Field id="colour-cmyk" label="CMYK (optional)" name="cmyk" defaultValue={v.cmyk} placeholder="0, 100, 78, 22" />
        <Field id="colour-pantone" label="Pantone (optional)" name="pantone" defaultValue={v.pantone} maxLength={60} />
      </div>
      <Field id="colour-usage" label="Usage notes (optional)" name="usage_notes" defaultValue={v.usage_notes} maxLength={1000} />
      <p className="text-xs text-ink-faint">Enter values exactly as your brand guidelines state. We never convert between HEX, CMYK and Pantone automatically.</p>
      <FormMessage state={state} />
      <SubmitButton variant="secondary" pendingLabel="Adding…">Add colour</SubmitButton>
    </form>
  );
}

export function AddTypefaceForm({ profileId, orgId }: { profileId: string; orgId: string }) {
  const [state, action] = useActionState<ActionState, FormData>(addTypefaceAction.bind(null, profileId, orgId), null);
  const v = state?.ok ? {} : (state?.values ?? {});
  return (
    <form action={action} className="space-y-3 rounded-2xl border border-line bg-paper/50 p-4" key={state?.ok ? state.message : 'type'}>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <Field id="type-family" label="Typeface" name="family" defaultValue={v.family} maxLength={120} required />
        <SelectField label="Role" name="role" defaultValue={v.role ?? 'primary'}><option value="primary">Primary</option><option value="secondary">Secondary</option><option value="other">Other</option></SelectField>
        <Field id="type-weights" label="Weights and styles" name="weights" defaultValue={v.weights} maxLength={200} placeholder="Regular, Medium, Bold" />
      </div>
      <Field id="type-usage" label="How to use it (optional)" name="usage_notes" defaultValue={v.usage_notes} maxLength={1000} />
      <Field id="type-url" label="Licensed source link (optional)" name="source_url" type="url" defaultValue={v.source_url} placeholder="https://fonts.google.com/…" />
      <FormMessage state={state} />
      <SubmitButton variant="secondary" pendingLabel="Adding…">Add typeface</SubmitButton>
    </form>
  );
}

export function AddMessageForm({ profileId, orgId }: { profileId: string; orgId: string }) {
  const [state, action] = useActionState<ActionState, FormData>(addMessageAction.bind(null, profileId, orgId), null);
  const v = state?.ok ? {} : (state?.values ?? {});
  return (
    <form action={action} className="space-y-3 rounded-2xl border border-line bg-paper/50 p-4" key={state?.ok ? `m-${state.message}` : 'msg'}>
      <SelectField label="Type" name="kind" defaultValue={v.kind ?? 'tagline'}>
        <option value="tagline">Tagline</option><option value="description">Approved description</option><option value="tone">Tone of voice</option>
        <option value="key_message">Key message</option><option value="preferred_language">Preferred language</option><option value="avoid_terms">Terms to avoid</option>
      </SelectField>
      <div>
        <label htmlFor="msg-body" className="mb-1.5 block text-sm font-medium">Wording</label>
        <textarea id="msg-body" name="body" rows={3} maxLength={4000} defaultValue={v.body} className={inputStyles} required />
      </div>
      <FormMessage state={state} />
      <SubmitButton variant="secondary" pendingLabel="Adding…">Add</SubmitButton>
    </form>
  );
}

export function DeleteRowButton({ table, id, label }: { table: 'brand_colours' | 'brand_typography' | 'brand_messaging'; id: string; label: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <button type="button" disabled={pending} aria-label={`Remove ${label}`} className={cn(buttonStyles.ghost, 'px-2 py-1 text-xs')}
      onClick={() => start(async () => { await deleteBrandRowAction(table, id); router.refresh(); })}>Remove</button>
  );
}

export function BrandSettingsForm({ profileId, restricted, clientsCanEdit }: { profileId: string; restricted: boolean; clientsCanEdit: boolean }) {
  const [state, action] = useActionState<ActionState, FormData>(updateBrandSettingsAction.bind(null, profileId), null);
  return (
    <form action={action} className="space-y-2 text-sm">
      <label className="flex items-center gap-2"><input type="checkbox" name="clients_can_edit" defaultChecked={clientsCanEdit} />Client managers can add and update assets</label>
      <label className="flex items-center gap-2"><input type="checkbox" name="restricted" defaultChecked={restricted} />Only named people can see this brand</label>
      <FormMessage state={state} />
      <SubmitButton variant="secondary" pendingLabel="Saving…">Save brand settings</SubmitButton>
    </form>
  );
}

export function BrandMemberToggle({ profileId, orgId, userId, name, member }: { profileId: string; orgId: string; userId: string; name: string; member: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <label className="flex items-center gap-2 text-sm">
      <input type="checkbox" checked={member} disabled={pending} onChange={(e) => start(async () => { await setBrandMemberAction(profileId, orgId, userId, e.target.checked); router.refresh(); })} />{name}
    </label>
  );
}

/** Pick Brand Hub assets for a job request or project. Pins the current version. */
export function BrandAssetPicker({ target, path, options, selected }: {
  target: { jobRequestId?: string; projectId?: string }; path: string;
  options: Array<{ id: string; label: string; pending: boolean }>;
  selected: Array<{ referenceId: string; label: string; removable: boolean }>;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [choice, setChoice] = useState('');
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="space-y-3" data-testid="brand-picker">
      {selected.length > 0 && (
        <ul className="space-y-1 text-sm">
          {selected.map((s) => (
            <li key={s.referenceId} className="flex items-center justify-between gap-2" data-testid="brand-reference">
              <span>{s.label}</span>
              {s.removable && <button type="button" disabled={pending} className={cn(buttonStyles.ghost, 'px-2 py-1 text-xs')}
                onClick={() => start(async () => { const r = await removeReferenceAction(s.referenceId, path); setError(r?.ok ? null : r?.message ?? null); router.refresh(); })}>Remove</button>}
            </li>
          ))}
        </ul>
      )}
      {options.length > 0 ? (
        <div className="flex flex-wrap items-end gap-2">
          <div className="min-w-0 flex-1">
            <label htmlFor="brand-pick" className="mb-1.5 block text-sm font-medium">Use an asset from your Brand Hub</label>
            <select id="brand-pick" value={choice} onChange={(e) => setChoice(e.target.value)} className={inputStyles}>
              <option value="">Choose…</option>
              {options.map((o) => <option key={o.id} value={o.id}>{o.label}{o.pending ? ' (awaiting Red Cherry check)' : ''}</option>)}
            </select>
          </div>
          <button type="button" disabled={!choice || pending} className={buttonStyles.secondary}
            onClick={() => start(async () => { const r = await referenceAssetAction(choice, target, path); setError(r?.ok ? null : r?.message ?? null); setChoice(''); router.refresh(); })}>Attach asset</button>
        </div>
      ) : <p className="text-sm text-ink-soft">Your Brand Hub has no assets yet.</p>}
      {error && <p className="text-sm text-cherry-700">{error}</p>}
    </div>
  );
}

/** Red Cherry: add a delivered file to the client's Brand Hub (the file is referenced, not copied). */
export function PromoteFileForm({ files, profiles, path }: { files: Array<{ id: string; name: string }>; profiles: Array<{ id: string; name: string }>; path: string }) {
  const [fileId, setFileId] = useState(files[0]?.id ?? '');
  const [state, action] = useActionState<ActionState, FormData>(
    (prev: ActionState, fd: FormData) => promoteFileAction(String(fd.get('file') ?? ''), String(fd.get('profile') ?? ''), path, prev, fd), null);
  if (files.length === 0 || profiles.length === 0) return null;
  return (
    <form action={action} className="space-y-3" data-testid="promote-form" key={state?.ok ? state.message : 'promote'}>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <SelectField label="File" name="file" value={fileId} onChange={(e) => setFileId(e.target.value)}>
          {files.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
        </SelectField>
        {profiles.length > 1
          ? <SelectField label="Brand" name="profile" defaultValue={profiles[0].id}>{profiles.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</SelectField>
          : <input type="hidden" name="profile" value={profiles[0].id} />}
        <SelectField label="Section" name="section" defaultValue="approved_creative">
          {SECTION_OPTIONS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
        </SelectField>
        <Field id="promote-title" label="Name in the Brand Hub" name="title" maxLength={200} required defaultValue={files.find((f) => f.id === fileId)?.name.replace(/\.[^.]+$/, '')} key={fileId} />
      </div>
      <FormMessage state={state} />
      <SubmitButton variant="secondary" pendingLabel="Adding…">Add to Brand Hub</SubmitButton>
    </form>
  );
}
