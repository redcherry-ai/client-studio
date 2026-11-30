'use client';

import { useFormStatus } from 'react-dom';
import type { ReactNode } from 'react';
import { buttonStyles, cn, Notice } from './ui';

export type ActionState = {
  ok?: boolean;
  message?: string;
  fieldErrors?: Record<string, string | undefined>;
  /** Non-secret values echoed back so a failed submission does not clear them. */
  values?: Record<string, string>;
} | null;

export function SubmitButton({ children, pendingLabel, variant = 'primary', className }: {
  children: ReactNode; pendingLabel?: string; variant?: keyof typeof buttonStyles; className?: string;
}) {
  const { pending } = useFormStatus();
  return (
    <button type="submit" disabled={pending} aria-busy={pending} className={cn(buttonStyles[variant], className)}>
      {pending ? pendingLabel ?? 'Working…' : children}
    </button>
  );
}

export function FormMessage({ state }: { state: ActionState }) {
  if (!state?.message) return null;
  return <Notice tone={state.ok ? 'success' : 'error'}>{state.message}</Notice>;
}
