'use client';

import { useActionState } from 'react';
import { createBrandAction } from '@/app/brand/actions';
import { FormMessage, SubmitButton, type ActionState } from '@/components/form';
import { Field } from '@/components/ui';

export function NewBrandForm({ orgId }: { orgId: string }) {
  const [state, action] = useActionState<ActionState, FormData>(createBrandAction.bind(null, orgId), null);
  return (
    <form action={action} className="space-y-3" key={state?.ok ? state.message : 'new-brand'}>
      <Field id="brand-name" label="Brand name" name="name" maxLength={200} required />
      <Field id="brand-description" label="Description (optional)" name="description" maxLength={2000} />
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="restricted" />Only named people can see it</label>
      <FormMessage state={state} />
      <SubmitButton variant="secondary" pendingLabel="Creating…">Create brand</SubmitButton>
    </form>
  );
}
