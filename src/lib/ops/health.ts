/**
 * Server health checks for the one-server setup. Pure functions over the text of
 * /proc/meminfo and `df -Pk`, so they are unit-tested without a server.
 */
export type Problem = { key: string; message: string };

export function memoryFromMeminfo(text: string): { totalMb: number; availableMb: number; swapUsedMb: number } {
  const kb = (name: string) => Number(new RegExp(`^${name}:\\s+(\\d+) kB`, 'm').exec(text)?.[1] ?? 0);
  return {
    totalMb: Math.round(kb('MemTotal') / 1024),
    availableMb: Math.round(kb('MemAvailable') / 1024),
    swapUsedMb: Math.round((kb('SwapTotal') - kb('SwapFree')) / 1024),
  };
}

/** Parses the data line of `df -Pk <path>`: Filesystem 1024-blocks Used Available Capacity Mounted-on. */
export function diskFromDf(text: string): { usedPct: number; availableGb: number } {
  const line = text.trim().split('\n').at(-1) ?? '';
  const cols = line.split(/\s+/);
  const used = Number(cols[2]);
  const avail = Number(cols[3]);
  if (!Number.isFinite(used) || !Number.isFinite(avail) || used + avail === 0) throw new Error(`Unexpected df output: ${line}`);
  return { usedPct: Math.round((used / (used + avail)) * 100), availableGb: Math.round((avail / 1024 / 1024) * 10) / 10 };
}

export type HealthInput = {
  now: Date;
  meminfo: string;
  df: string;
  lastDbBackup: string | null; // ISO time of the last successful backup
  lastFilesBackup: string | null;
  backupsEnabled: boolean;
};

const HOUR = 3_600_000;

export function checkHealth(i: HealthInput): Problem[] {
  const problems: Problem[] = [];
  const mem = memoryFromMeminfo(i.meminfo);
  if (mem.totalMb > 0 && mem.availableMb / mem.totalMb < 0.1)
    problems.push({ key: 'memory', message: `Memory is low: ${mem.availableMb} MB of ${mem.totalMb} MB free. Consider resizing the server to 4 GB.` });
  if (mem.swapUsedMb > 768)
    problems.push({ key: 'swap', message: `The server is leaning on swap (${mem.swapUsedMb} MB in use), which slows it down. Consider resizing to 4 GB.` });
  const disk = diskFromDf(i.df);
  if (disk.usedPct >= 85) problems.push({ key: 'disk', message: `Disk is ${disk.usedPct}% full (${disk.availableGb} GB left).` });
  if (!i.backupsEnabled) problems.push({ key: 'backup-off', message: 'Off-server backups are not set up (BACKUP_* settings are missing).' });
  else {
    const age = (iso: string | null) => (iso ? i.now.getTime() - Date.parse(iso) : Infinity);
    if (age(i.lastDbBackup) > 36 * HOUR) problems.push({ key: 'backup-db', message: 'No successful database backup in the last 36 hours.' });
    if (age(i.lastFilesBackup) > 8 * 24 * HOUR) problems.push({ key: 'backup-files', message: 'No successful file backup in the last 8 days.' });
  }
  return problems;
}

/** One email per problem per 12 hours, so a lasting problem doesn't flood the inbox. */
export function shouldAlert(lastSent: string | undefined, now: Date, quietHours = 12): boolean {
  return !lastSent || now.getTime() - Date.parse(lastSent) >= quietHours * HOUR;
}
