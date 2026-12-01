import 'server-only';
import { after } from 'next/server';
import { dispatchOutbox } from './dispatcher';

/** Send queued emails straight after the response (the scheduled worker is the safety net). */
export function kickOutbox() {
  after(async () => {
    console.info('[outbox] immediate dispatch starting');
    try {
      for (let i = 0; i < 5; i++) {
        const { claimed } = await dispatchOutbox(25);
        if (claimed < 25) break;
      }
    } catch (e) {
      console.error('[outbox] immediate dispatch failed; scheduled worker will retry', e);
    }
  });
}
