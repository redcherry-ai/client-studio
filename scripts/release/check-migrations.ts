// Usage: node --experimental-strip-types scripts/release/check-migrations.ts <file of applied versions>
// Reports pending migrations, and stops if one deletes or rewrites data without ALLOW_DATA_CHANGES=true.
import { appendFileSync, readdirSync, readFileSync } from 'node:fs';
import { pendingMigrations, riskyStatements } from '../../src/lib/ops/migrations.ts';

const dir = 'supabase/migrations';
const pending = pendingMigrations(readdirSync(dir), readFileSync(process.argv[2], 'utf8').split('\n'));
const lines = [`### Database changes\n`, pending.length ? `${pending.length} to apply:\n` : 'None to apply.\n'];
let risky = 0;
for (const f of pending) {
  const why = riskyStatements(readFileSync(`${dir}/${f}`, 'utf8'));
  if (why.length) risky++;
  lines.push(`- ${f}${why.length ? ` **(${why.join('; ')})**` : ''}`);
}
console.log(lines.join('\n'));
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, lines.join('\n') + '\n');
if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `count=${pending.length}\n`);
if (risky && process.env.ALLOW_DATA_CHANGES !== 'true') {
  console.error(`::error title=Approval needed::${risky} database change(s) delete or rewrite existing data. Nothing was released. Review them, then run the release again with "Allow database changes that delete or rewrite data" ticked.`);
  process.exit(1);
}
