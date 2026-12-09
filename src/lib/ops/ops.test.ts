import { describe, expect, it } from 'vitest';
import { backupKey, curlUploadArgs, pgDumpArgs, s3TargetFromEnv } from './backup';
import { checkHealth, diskFromDf, memoryFromMeminfo, shouldAlert } from './health';
import { isDue, minuteKey } from './schedule';

const MEMINFO = (totalKb: number, availKb: number, swapTotal = 2097148, swapFree = 2097148) =>
  `MemTotal:       ${totalKb} kB\nMemFree:          123456 kB\nMemAvailable:   ${availKb} kB\nSwapTotal:      ${swapTotal} kB\nSwapFree:       ${swapFree} kB\n`;
const DF = (used: number, avail: number) => `Filesystem     1024-blocks     Used Available Capacity Mounted on\noverlay           ${used + avail} ${used} ${avail}      50% /\n`;
const now = new Date('2026-12-09T03:05:00Z');

describe('ops schedule (UTC)', () => {
  it('runs minute, hourly, daily and weekly tasks only at their time', () => {
    expect(isDue({ every: 'minute' }, now)).toBe(true);
    expect(isDue({ every: 'hour', minute: 5 }, now)).toBe(true);
    expect(isDue({ every: 'hour', minute: 6 }, now)).toBe(false);
    expect(isDue({ every: 'day', hour: 15, minute: 30 }, new Date('2026-12-09T15:30:40Z'))).toBe(true);
    expect(isDue({ every: 'day', hour: 15, minute: 30 }, new Date('2026-12-09T16:30:00Z'))).toBe(false);
    expect(isDue({ every: 'week', weekday: 0, hour: 16, minute: 0 }, new Date('2026-12-13T16:00:00Z'))).toBe(true); // a Sunday
    expect(isDue({ every: 'week', weekday: 0, hour: 16, minute: 0 }, new Date('2026-12-14T16:00:00Z'))).toBe(false);
    expect(minuteKey(new Date('2026-12-09T03:05:59Z'))).toBe(minuteKey(new Date('2026-12-09T03:05:01Z')));
  });
});

describe('ops health checks', () => {
  const ok = { now, meminfo: MEMINFO(2_000_000, 800_000), df: DF(10_000_000, 40_000_000), lastDbBackup: '2026-12-08T15:30:00Z', lastFilesBackup: '2026-12-06T16:00:00Z', backupsEnabled: true };
  it('parses meminfo and df', () => {
    expect(memoryFromMeminfo(MEMINFO(2_048_000, 1_024_000, 2_097_152, 1_048_576))).toEqual({ totalMb: 2000, availableMb: 1000, swapUsedMb: 1024 });
    expect(diskFromDf(DF(45_000_000, 5_000_000))).toEqual({ usedPct: 90, availableGb: 4.8 });
    expect(() => diskFromDf('garbage')).toThrow();
  });
  it('reports nothing when all is well', () => expect(checkHealth(ok)).toEqual([]));
  it('flags low memory, heavy swap, a full disk and stale backups', () => {
    const keys = checkHealth({ ...ok, meminfo: MEMINFO(2_000_000, 150_000, 2_097_152, 1_000_000), df: DF(45_000_000, 5_000_000), lastDbBackup: '2026-12-07T10:00:00Z', lastFilesBackup: null }).map((p) => p.key);
    expect(keys).toEqual(['memory', 'swap', 'disk', 'backup-db', 'backup-files']);
  });
  it('nags when backups are not set up at all', () => {
    expect(checkHealth({ ...ok, backupsEnabled: false }).map((p) => p.key)).toEqual(['backup-off']);
  });
  it('sends one alert per problem per 12 hours', () => {
    expect(shouldAlert(undefined, now)).toBe(true);
    expect(shouldAlert('2026-12-08T20:00:00Z', now)).toBe(false);
    expect(shouldAlert('2026-12-08T15:00:00Z', now)).toBe(true);
  });
});

describe('ops backups', () => {
  it('names backups by time and kind', () => {
    expect(backupKey('db', new Date('2026-12-09T15:30:00.123Z'))).toBe('db/20261209T153000Z.dump.age');
    expect(backupKey('files', new Date('2026-12-13T16:00:00Z'))).toBe('files/20261213T160000Z.tar.age');
  });
  it('dumps the application, login and file-metadata schemas without owners or grants', () => {
    expect(pgDumpArgs()).toEqual(['--format=custom', '--no-owner', '--no-privileges', '--schema=public', '--schema=private', '--schema=auth', '--schema=storage']);
  });
  it('signs uploads for any S3-compatible bucket, and needs every setting', () => {
    const t = s3TargetFromEnv({ BACKUP_S3_ENDPOINT: 'https://acct.r2.cloudflarestorage.com/', BACKUP_S3_BUCKET: 'rc-backups', BACKUP_S3_ACCESS_KEY_ID: 'AK', BACKUP_S3_SECRET_ACCESS_KEY: 'SK' })!;
    expect(t.region).toBe('auto');
    const args = curlUploadArgs(t, 'db/20261209T153000Z.dump.age', '/tmp/ops/x.age');
    expect(args).toContain('aws:amz:auto:s3');
    expect(args.at(-1)).toBe('https://acct.r2.cloudflarestorage.com/rc-backups/db/20261209T153000Z.dump.age');
    expect(s3TargetFromEnv({ BACKUP_S3_ENDPOINT: 'x', BACKUP_S3_BUCKET: 'b', BACKUP_S3_ACCESS_KEY_ID: 'a' })).toBeNull();
  });
});
