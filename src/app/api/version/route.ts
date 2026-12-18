import { NextResponse } from 'next/server';

// Which release is running. The release workflow polls this to confirm that a change
// really is live. A commit id reveals nothing sensitive; nothing else is returned.
export const dynamic = 'force-dynamic';

export function GET() {
  return NextResponse.json({ commit: process.env.RELEASE_COMMIT || 'unknown' }, { headers: { 'Cache-Control': 'no-store' } });
}
