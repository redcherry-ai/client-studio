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
  const summary = await dispatchOutbox(50);
  return NextResponse.json(summary);
}

export const GET = POST; // Vercel Cron issues GET requests.
