import { PortalFrame } from '@/components/portal-frame';
import { requireAdmin } from '@/lib/auth/dal';

// Layout gate for UX only — every admin page and action re-checks requireAdmin().
export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const user = await requireAdmin();
  return <PortalFrame user={user}>{children}</PortalFrame>;
}
