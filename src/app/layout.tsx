import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: { default: 'Red Cherry Client Studio', template: '%s · Red Cherry Client Studio' },
  description: 'Private client collaboration and artwork approval portal for Red Cherry Marketing & Design.',
  robots: { index: false, follow: false },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en-NZ" className="h-full">
      <body className="min-h-full flex flex-col text-ink">{children}</body>
    </html>
  );
}
