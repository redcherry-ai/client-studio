'use client';

import { useState, type ReactNode } from 'react';
import { cn } from './ui';

/** Side by side from the md breakpoint; on phones, one version at a time with a switch. */
export function CompareSwitcher({ labels, children }: { labels: [string, string]; children: [ReactNode, ReactNode] }) {
  const [shown, setShown] = useState<0 | 1>(1);
  return (
    <div>
      <div className="mb-3 grid grid-cols-2 gap-1 rounded-full border border-line bg-surface p-1 md:hidden" role="tablist" aria-label="Choose a version">
        {labels.map((l, i) => (
          <button key={l} type="button" role="tab" aria-selected={shown === i} onClick={() => setShown(i as 0 | 1)}
            className={cn('rounded-full px-3 py-1.5 text-sm font-medium', shown === i ? 'bg-cherry-700 text-white' : 'text-ink-soft')}>{l}</button>
        ))}
      </div>
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        {children.map((c, i) => <div key={i} className={cn('min-w-0', shown === i ? 'block' : 'hidden md:block')} data-testid={`compare-col-${i}`}>{c}</div>)}
      </div>
    </div>
  );
}
