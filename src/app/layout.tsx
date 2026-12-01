import type { Metadata } from 'next';
import { DM_Sans } from 'next/font/google';
import './globals.css';

// Self-hosted at build time by next/font (no request to Google from the browser).
const dmSans = DM_Sans({ subsets: ['latin'], variable: '--font-dm-sans', display: 'swap' });

export const metadata: Metadata = {
  title: { default: 'Red Cherry Client Studio', template: '%s · Red Cherry Client Studio' },
  description: 'Private client collaboration and artwork approval portal for Red Cherry Marketing & Design.',
  robots: { index: false, follow: false },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en-NZ" className={`h-full ${dmSans.variable}`}>
      <body className="min-h-full flex flex-col text-ink">{children}</body>
    </html>
  );
}
