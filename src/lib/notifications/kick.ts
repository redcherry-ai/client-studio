import 'server-only';
import { after } from 'next/server';
import { dispatchOutbox } from './dispatcher';

/** Send queued emails straight after the response (the scheduled worker is the safety net). */
export function kickOutbox() {
  after(async () => {
    console.info('[outbox] immediate dispatch starting');
    try {
      // Drain up to 500 due emails so a backlog (e.g. after a provider outage) cannot hold up new ones for long.
      for (let i = 0; i < 10; i++) {
        const { claimed } = await dispatchOutbox(50);
        if (claimed < 50) break;
      }
    } catch (e) {
      console.error('[outbox] immediate dispatch failed; scheduled worker will retry', e);
    }
  });
}
