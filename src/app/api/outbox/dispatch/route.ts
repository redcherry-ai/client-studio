import { timingSafeEqual } from 'node:crypto';
import { NextResponse, type NextRequest } from 'next/server';
import { serverEnv } from '@/lib/env';
import { dispatchOutbox } from '@/lib/notifications/dispatcher';

/**
 * Outbox worker endpoint. Called by a scheduler (Vercel Cron / Supabase
 * pg_cron) with `Authorization: Bearer <OUTBOX_DISPATCH_SECRET>`, and kicked
 * immediately after actions that enqueue email.
 */
export async function POST(request: NextRequest) {
  const expected = Buffer.from(`Bearer ${serverEnv().OUTBOX_DISPATCH_SECRET}`);
  const given = Buffer.from(request.headers.get('authorization') ?? '');
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) {
    return NextResponse.json({ error: 'unauthorised' }, { status: 401 });
  }
  // Drain up to 500 due emails per call, so a backlog (retries, a provider
  // outage) cannot hold back a newly queued email until the next scheduled run.
  const total = { claimed: 0, sent: 0, failed: 0 };
  for (let i = 0; i < 10; i++) {
    const batch = await dispatchOutbox(50);
    total.claimed += batch.claimed; total.sent += batch.sent; total.failed += batch.failed;
    if (batch.claimed < 50) break;
  }
  return NextResponse.json(total);
}

export const GET = POST; // Vercel Cron issues GET requests.
