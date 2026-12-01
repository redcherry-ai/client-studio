'use client';

import { useRouter } from 'next/navigation';
import { useTransition } from 'react';
import { removeFileAction } from '@/app/files/actions';
import { buttonStyles, cn } from './ui';

export function RemoveFileButton({ fileId, filename }: { fileId: string; filename: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <button type="button" disabled={pending} className={cn(buttonStyles.ghost, 'px-2 py-1 text-xs text-cherry-700')}
      aria-label={`Remove ${filename}`}
      onClick={() => confirm(`Remove ${filename}?`) && start(async () => { await removeFileAction(fileId); router.refresh(); })}>
      {pending ? 'Removing…' : 'Remove'}
    </button>
  );
}
