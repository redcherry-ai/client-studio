import { test as setup } from '@playwright/test';
import { drainOutbox } from './helpers';

// Runs once before all browser journeys (after the web server is up): send any
// email backlog left by the API test suite, as the scheduled worker would.
setup('clear email backlog', async () => {
  setup.setTimeout(180_000);
  await drainOutbox();
});
