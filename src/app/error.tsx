'use client';

import { ErrorState } from '@/components/states';

// Route error boundary. `error.digest` is a server-side reference only; the
// message itself is never shown (it could contain internal details).
export default function RouteError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <main className="flex flex-1 items-center px-4 py-16">
      <ErrorState onRetry={reset} reference={error.digest} />
    </main>
  );
}
