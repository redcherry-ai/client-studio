import { LoadingState } from '@/components/states';

// Inside the admin layout, so requireAdmin() has already run (non-admins get a
// real 404 before any streaming starts).

export default function AdminLoading() {
  return <LoadingState label="Loading administration…" rows={6} />;
}
