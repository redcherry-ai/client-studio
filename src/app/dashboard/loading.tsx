import { LoadingState } from '@/components/states';

// Lives inside this segment (not at the app root) so access checks in parent
// layouts complete before streaming starts and can still return 404/redirects.
export default function Loading() {
  return <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-10 sm:px-6"><LoadingState /></main>;
}
