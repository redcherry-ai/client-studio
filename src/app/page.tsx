import { redirect } from 'next/navigation';
import { getCurrentUser } from '@/lib/auth/dal';

export default async function Home({ searchParams }: { searchParams: Promise<{ welcome?: string }> }) {
  const user = await getCurrentUser();
  const { welcome } = await searchParams;
  if (!user) redirect('/login');
  const suffix = welcome ? '?welcome=1' : '';
  redirect(user.isAdmin ? `/admin${suffix}` : `/dashboard${suffix}`);
}
