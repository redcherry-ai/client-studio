/**
 * Release safety check: which migrations are still to be applied, and do any of them
 * delete or rewrite existing data? Those need an explicit yes before a release.
 * This is a tripwire for review, not a full SQL parser.
 */
const RISKY: Array<[RegExp, string]> = [
  [/\bdrop\s+(table|schema|materialized\s+view|type)\b/i, 'drops a table, schema or type'],
  [/\bdrop\s+column\b/i, 'drops a column'],
  [/(^|;|\bbegin\b|\bthen\b)\s*truncate\b/i, 'empties a table'],
  [/\bdelete\s+from\b/i, 'deletes rows'],
  [/\bupdate\s+(only\s+)?[\w."]+(\s+(as\s+)?\w+)?\s+set\b/i, 'rewrites rows'],
  [/\balter\s+column\s+[\w"]+\s+(set\s+data\s+)?type\b/i, 'changes a column type'],
];

/** Removes comments, string literals and function bodies (which run later, not during the migration). DO blocks run now, so they stay. */
export function executedSql(sql: string): string {
  const noComments = sql.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/--[^\n]*/g, ' ');
  const noBodies = noComments.replace(/(\bdo\s+(?:language\s+\w+\s+)?)?(\$\w*\$)([\s\S]*?)\2/gi, (_m, isDo: string | undefined, _tag, body: string) => (isDo ? ` ${body} ` : ' '));
  return noBodies.replace(/'(?:[^']|'')*'/g, "''");
}

export function riskyStatements(sql: string): string[] {
  const s = executedSql(sql);
  return RISKY.filter(([re]) => re.test(s)).map(([, why]) => why);
}

export function pendingMigrations(files: string[], applied: string[]): string[] {
  const done = new Set(applied.map((v) => v.trim()).filter(Boolean));
  return files.filter((f) => /^\d+_.+\.sql$/.test(f) && !done.has(f.split('_')[0])).sort();
}
