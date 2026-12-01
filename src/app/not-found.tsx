import { ButtonLink, Logo } from '@/components/ui';

export default function NotFound() {
  return (
    <main className="flex flex-1 flex-col items-center justify-center gap-6 px-4 py-20 text-center">
      <Logo />
      <div>
        <h1 className="font-display text-3xl font-semibold">Page not found</h1>
        <p className="mt-2 text-ink-soft">This page does not exist, or you do not have access to it.</p>
      </div>
      <ButtonLink href="/" variant="secondary">Return to your dashboard</ButtonLink>
    </main>
  );
}
