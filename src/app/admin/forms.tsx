'use client';

import { useActionState, useState } from 'react';
import { FormMessage, SubmitButton } from '@/components/form';
import { Field, SelectField } from '@/components/ui';
import { slugify } from '@/lib/validation';
import { createOrganisationAction, grantApproverAction, inviteUserAction, updateOrganisationAction } from './actions';

export function CreateOrganisationForm() {
  const [state, action] = useActionState(createOrganisationAction, null);
  const [name, setName] = useState('');
  const [slug, setSlug] = useState('');
  const [touched, setTouched] = useState(false);
  return (
    <form action={action} className="space-y-4">
      <Field label="Organisation name" name="name" value={name} required
        onChange={(e) => { setName(e.target.value); if (!touched) setSlug(slugify(e.target.value)); }} />
      <Field label="Short name" name="slug" value={slug} required hint="Used internally. Lowercase letters, numbers and hyphens."
        onChange={(e) => { setTouched(true); setSlug(e.target.value); }} />
      <FormMessage state={state} />
      <SubmitButton pendingLabel="Creating…">Create organisation</SubmitButton>
    </form>
  );
}

export function EditOrganisationForm({ org }: { org: { id: string; name: string; slug: string; status: string } }) {
  const [state, action] = useActionState(updateOrganisationAction, null);
  return (
    <form action={action} className="space-y-4">
      <input type="hidden" name="organisationId" value={org.id} />
      <Field label="Organisation name" name="name" defaultValue={org.name} required />
      <Field label="Short name" name="slug" defaultValue={org.slug} required />
      <SelectField label="Status" name="status" defaultValue={org.status}>
        <option value="active">Active</option>
        <option value="archived">Archived — all client access suspended</option>
      </SelectField>
      <FormMessage state={state} />
      <SubmitButton variant="secondary" pendingLabel="Saving…">Save changes</SubmitButton>
    </form>
  );
}

export function InviteForm({ organisationId }: { organisationId: string }) {
  const [state, action] = useActionState(inviteUserAction, null);
  return (
    <form action={action} className="space-y-4" key={state?.ok ? state.message : 'invite'}>
      <input type="hidden" name="organisationId" value={organisationId} />
      <Field label="Email address" name="email" type="email" required autoComplete="off" />
      <SelectField label="Role" name="role" defaultValue="client_contributor">
        <option value="client_contributor">Client Contributor — assigned projects only</option>
        <option value="client_manager">Client Manager — all organisation projects, job requests</option>
      </SelectField>
      <p className="text-xs text-ink-faint">Approval authority is granted separately after the person accepts.</p>
      <FormMessage state={state} />
      <SubmitButton pendingLabel="Sending…">Send invitation</SubmitButton>
    </form>
  );
}

export function GrantApproverForm({ organisationId, members, projects }: {
  organisationId: string;
  members: Array<{ userId: string; label: string }>;
  projects: Array<{ id: string; label: string }>;
}) {
  const [state, action] = useActionState(grantApproverAction, null);
  if (members.length === 0) return <p className="text-sm text-ink-soft">Invite and activate members before granting approval authority.</p>;
  return (
    <form action={action} className="space-y-4">
      <input type="hidden" name="organisationId" value={organisationId} />
      <SelectField label="Member" name="userId" required defaultValue="">
        <option value="" disabled>Choose a member…</option>
        {members.map((m) => <option key={m.userId} value={m.userId}>{m.label}</option>)}
      </SelectField>
      <SelectField label="Scope" name="projectId" defaultValue="">
        <option value="">All projects for this organisation</option>
        {projects.map((p) => <option key={p.id} value={p.id}>Only: {p.label}</option>)}
      </SelectField>
      <FormMessage state={state} />
      <SubmitButton pendingLabel="Granting…">Grant approval authority</SubmitButton>
    </form>
  );
}
