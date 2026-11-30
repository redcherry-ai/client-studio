import Link from 'next/link';
import type { ComponentProps, ReactNode } from 'react';
import { PROJECT_STATUS_LABELS, statusTone, type ProjectStatus } from '@/lib/labels';

export function cn(...parts: Array<string | false | null | undefined>) {
  return parts.filter(Boolean).join(' ');
}

export function Logo({ className }: { className?: string }) {
  // Placeholder mark until final logo files are supplied.
  return (
    <span className={cn('inline-flex items-center gap-2.5', className)}>
      <svg aria-hidden viewBox="0 0 32 32" className="h-7 w-7">
        <path d="M16 4c-1 3-1 6 1 9" stroke="#2c6b45" strokeWidth="2" fill="none" strokeLinecap="round" />
        <path d="M17 6c3-2 6-2 8 0-3 2-5 2-8 0z" fill="#2c6b45" />
        <circle cx="11" cy="20" r="7" fill="#8c1c3a" />
        <circle cx="21" cy="21" r="6" fill="#6e1530" />
        <circle cx="9" cy="18" r="1.6" fill="#fff" opacity=".55" />
      </svg>
      <span className="leading-tight">
        <span className="block font-display text-[17px] tracking-tight text-ink">Red Cherry</span>
        <span className="block text-[10px] font-medium uppercase tracking-[0.18em] text-ink-faint">Client Studio</span>
      </span>
    </span>
  );
}

export function PageHeader({ eyebrow, title, description, actions }: {
  eyebrow?: string; title: string; description?: ReactNode; actions?: ReactNode;
}) {
  return (
    <div className="mb-8 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
      <div>
        {eyebrow && <p className="mb-2 text-xs font-medium uppercase tracking-[0.16em] text-cherry-700">{eyebrow}</p>}
        <h1 className="font-display text-3xl tracking-tight sm:text-[2.1rem]">{title}</h1>
        {description && <p className="mt-2 max-w-2xl text-ink-soft">{description}</p>}
      </div>
      {actions && <div className="flex shrink-0 gap-3">{actions}</div>}
    </div>
  );
}

export function Card({ className, children, ...rest }: ComponentProps<'section'>) {
  return (
    <section className={cn('min-w-0 rounded-2xl border border-line bg-surface p-5 sm:p-6 shadow-[0_1px_2px_rgba(43,37,35,0.04)]', className)} {...rest}>
      {children}
    </section>
  );
}

export function CardTitle({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <div className="mb-4 flex items-center justify-between gap-3">
      <h2 className="text-base font-semibold">{children}</h2>
      {action}
    </div>
  );
}

const buttonBase =
  'inline-flex items-center justify-center gap-2 rounded-full px-5 py-2.5 text-sm font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-60';
export const buttonStyles = {
  primary: cn(buttonBase, 'bg-cherry-700 text-white hover:bg-cherry-800'),
  secondary: cn(buttonBase, 'border border-line bg-surface text-ink hover:border-cherry-200 hover:bg-cherry-50'),
  ghost: cn(buttonBase, 'px-3 text-ink-soft hover:bg-cherry-50 hover:text-cherry-800'),
  danger: cn(buttonBase, 'border border-cherry-200 bg-surface text-cherry-800 hover:bg-cherry-50'),
};

export function ButtonLink({ variant = 'primary', className, ...props }: ComponentProps<typeof Link> & { variant?: keyof typeof buttonStyles }) {
  return <Link className={cn(buttonStyles[variant], className)} {...props} />;
}

const toneStyles = {
  neutral: 'bg-paper text-ink-soft border-line',
  attention: 'bg-warn-50 text-warn-700 border-[#f1dfbd]',
  progress: 'bg-info-50 text-info-700 border-[#d6e2ee]',
  success: 'bg-ok-50 text-ok-700 border-[#cfe6d8]',
  muted: 'bg-paper text-ink-faint border-line',
  cherry: 'bg-cherry-50 text-cherry-800 border-cherry-100',
};

export function Badge({ tone = 'neutral', children }: { tone?: keyof typeof toneStyles; children: ReactNode }) {
  return (
    <span className={cn('inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 py-0.5 text-xs font-medium', toneStyles[tone])}>
      {children}
    </span>
  );
}

export function StatusBadge({ status }: { status: string }) {
  const tone = statusTone(status);
  return (
    <Badge tone={tone}>
      <span aria-hidden className="h-1.5 w-1.5 rounded-full bg-current opacity-70" />
      {PROJECT_STATUS_LABELS[status as ProjectStatus] ?? status}
    </Badge>
  );
}

export function Stat({ label, value, hint, href }: { label: string; value: number | string; hint?: string; href?: string }) {
  const inner = (
    <>
      <p className="text-sm text-ink-soft">{label}</p>
      <p className="mt-2 font-display text-3xl tracking-tight">{value}</p>
      {hint && <p className="mt-1 text-xs text-ink-faint">{hint}</p>}
    </>
  );
  const cls = 'block rounded-2xl border border-line bg-surface p-5 transition-colors';
  return href ? <Link href={href} className={cn(cls, 'hover:border-cherry-200')}>{inner}</Link> : <div className={cls}>{inner}</div>;
}

export function EmptyState({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="rounded-xl border border-dashed border-line bg-paper/60 px-5 py-8 text-center">
      <p className="font-medium">{title}</p>
      {children && <div className="mt-1 text-sm text-ink-soft">{children}</div>}
    </div>
  );
}

export function Notice({ tone = 'info', children }: { tone?: 'info' | 'error' | 'success'; children: ReactNode }) {
  const styles = {
    info: 'border-[#d6e2ee] bg-info-50 text-info-700',
    error: 'border-cherry-200 bg-cherry-50 text-cherry-800',
    success: 'border-[#cfe6d8] bg-ok-50 text-ok-700',
  };
  return (
    <div role={tone === 'error' ? 'alert' : 'status'} className={cn('rounded-xl border px-4 py-3 text-sm', styles[tone])}>
      {children}
    </div>
  );
}

export const inputStyles =
  'block w-full rounded-xl border border-line bg-surface px-3.5 py-2.5 text-sm text-ink placeholder:text-ink-faint focus:border-cherry-500 focus:outline-none focus:ring-2 focus:ring-cherry-100';

export function Field({ label, name, error, hint, ...props }: ComponentProps<'input'> & { label: string; name: string; error?: string; hint?: string }) {
  const id = props.id ?? name;
  return (
    <div>
      <label htmlFor={id} className="mb-1.5 block text-sm font-medium">{label}</label>
      <input id={id} name={name} aria-invalid={!!error} aria-describedby={error ? `${id}-error` : undefined} className={inputStyles} {...props} />
      {hint && !error && <p className="mt-1.5 text-xs text-ink-faint">{hint}</p>}
      {error && <p id={`${id}-error`} className="mt-1.5 text-xs text-cherry-700">{error}</p>}
    </div>
  );
}

export function SelectField({ label, name, children, ...props }: ComponentProps<'select'> & { label: string; name: string }) {
  return (
    <div>
      <label htmlFor={props.id ?? name} className="mb-1.5 block text-sm font-medium">{label}</label>
      <select id={props.id ?? name} name={name} className={inputStyles} {...props}>{children}</select>
    </div>
  );
}
