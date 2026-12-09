import { cn } from './ui';

/** Reusable loading placeholder (used by route-level loading.tsx files). */
export function LoadingState({ label = 'Loading…', rows = 3, className }: { label?: string; rows?: number; className?: string }) {
  return (
    <div role="status" aria-live="polite" className={cn('animate-pulse space-y-6', className)}>
      <span className="sr-only">{label}</span>
      <div className="space-y-3">
        <div className="h-3 w-32 rounded-full bg-cherry-100" />
        <div className="h-8 w-72 max-w-full rounded-lg bg-line" />
      </div>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        {Array.from({ length: 3 }, (_, i) => <div key={i} className="h-24 rounded-2xl border border-line bg-surface" />)}
      </div>
      <div className="space-y-3 rounded-2xl border border-line bg-surface p-6">
        {Array.from({ length: rows }, (_, i) => <div key={i} className="h-4 rounded-full bg-paper" style={{ width: `${90 - i * 12}%` }} />)}
      </div>
    </div>
  );
}

/** Reusable error panel. Never shows internal error details to the user. */
export function ErrorState({ title = 'Something went wrong', message, onRetry, reference }: {
  title?: string; message?: string; onRetry?: () => void; reference?: string;
}) {
  return (
    <div role="alert" className="mx-auto max-w-lg rounded-2xl border border-cherry-100 bg-surface p-8 text-center">
      <p className="text-sm font-semibold uppercase tracking-[0.14em] text-cherry-700">Error</p>
      <h1 className="mt-2 text-2xl font-semibold">{title}</h1>
      <p className="mt-2 text-ink-soft">{message ?? 'Please try again. If it keeps happening, contact Red Cherry.'}</p>
      {reference && <p className="mt-3 text-xs text-ink-faint">Reference: {reference}</p>}
      {onRetry && (
        <button type="button" onClick={onRetry} className="mt-6 rounded-full bg-cherry-700 px-5 py-2.5 text-sm font-medium text-white hover:bg-cherry-800">
          Try again
        </button>
      )}
    </div>
  );
}
