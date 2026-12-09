/**
 * Tiny UTC scheduler for the ops container (deploy/server.compose.yml). The container
 * wakes once a minute and runs whichever tasks are due, so no cron daemon (and no
 * environment-variable plumbing into cron) is needed.
 */
export type Schedule =
  | { every: 'minute' }
  | { every: 'hour'; minute: number }
  | { every: 'day'; hour: number; minute: number }
  | { every: 'week'; weekday: number; hour: number; minute: number }; // weekday: 0 = Sunday (UTC)

export function isDue(s: Schedule, now: Date): boolean {
  const m = now.getUTCMinutes();
  switch (s.every) {
    case 'minute':
      return true;
    case 'hour':
      return m === s.minute;
    case 'day':
      return m === s.minute && now.getUTCHours() === s.hour;
    case 'week':
      return m === s.minute && now.getUTCHours() === s.hour && now.getUTCDay() === s.weekday;
  }
}

/** Minute-resolution key, so a task never runs twice in the same minute even if a tick is late or doubled. */
export const minuteKey = (d: Date) => d.toISOString().slice(0, 16);
