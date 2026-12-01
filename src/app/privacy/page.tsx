import type { Metadata } from 'next';
import { Logo } from '@/components/ui';
import Link from 'next/link';

export const metadata: Metadata = { title: 'Privacy' };

// Client privacy information. Contact and retention periods confirmed by
// Red Cherry on 1 Dec 2026 — see docs/decisions.md. Review before go-live.
export default function PrivacyPage() {
  return (
    <main className="mx-auto w-full max-w-3xl flex-1 px-4 py-12 sm:px-6">
      <Link href="/"><Logo /></Link>
      <h1 className="mt-10 font-display text-3xl font-semibold">Privacy notice — Red Cherry Client Studio</h1>
      <p className="mt-2 text-sm text-ink-faint">Applies to the Red Cherry Client Studio portal</p>
      <div className="mt-8 space-y-6 leading-relaxed text-ink-soft [&_h2]:mt-8 [&_h2]:font-semibold [&_h2]:text-ink">
        <p>Red Cherry Marketing &amp; Design (“Red Cherry”, “we”) provides this portal so our clients can request creative work, share files, review proofs and approve artwork. We handle personal information in line with the New Zealand Privacy Act 2020.</p>
        <h2>What we collect</h2>
        <p>Your name, work email address, optional phone number, the organisation you represent and your role; the files, messages, feedback and approvals you submit; and security records such as sign-in times, account changes and an audit trail of approvals.</p>
        <h2>Why we collect it</h2>
        <p>To provide your account, deliver and manage design projects, keep a reliable record of artwork approvals, send you service emails about your projects, and keep the portal secure.</p>
        <h2>Who can see it</h2>
        <p>Authorised Red Cherry staff, and people in your own organisation who have access to the relevant project. Other clients can never see your information. Red Cherry internal notes are not visible to clients.</p>
        <h2>Where it is stored</h2>
        <p>Data is stored with our technology providers: Supabase (database, sign-in and file storage), Vercel (web hosting), Resend (email delivery) and Xero (our accounting system, for invoicing). Some of these providers store or process data outside New Zealand; we choose providers with security and privacy protections comparable to New Zealand law.</p>
        <h2>How long we keep it</h2>
        <p>Project files are kept for 24 months after a project is completed and then deleted. Artwork approval records and our security audit log are kept for 7 years. Email delivery logs are kept for 90 days.</p>
        <h2>Your rights</h2>
        <p>You can ask to access or correct your personal information at any time. Please contact Angela Barber at <a className="text-cherry-700 underline" href="mailto:angela@redcherrymarketing.co.nz">angela@redcherrymarketing.co.nz</a>. If you are not satisfied with our response you can contact the Office of the Privacy Commissioner (privacy.org.nz).</p>
      </div>
    </main>
  );
}
