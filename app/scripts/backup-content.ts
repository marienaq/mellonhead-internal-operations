/* Back up every table in the content schema to one JSON file, archived rows included. Read only.
 * Run before a migration that moves or drops columns:
 *   ../scripts/with-env npx tsx scripts/backup-content.ts <out.json>
 * The file holds her real ideas and notes: keep it out of the public repo (write it under ~/.config or a scratch folder). */
const { createClient } = await import('@supabase/supabase-js');
import { writeFileSync } from 'node:fs';
import { dirname, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const arg = process.argv[2];
if (!arg) { console.error('usage: backup-content.ts <out.json>'); process.exit(2); }
const out = resolve(arg);
const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
// The repo is public: anywhere inside it is refused except the git-ignored .config/.
if ((out + sep).startsWith(repo + sep) && !(out + sep).startsWith(resolve(repo, '.config') + sep)) { console.error(`Refusing to write the backup inside the public repo (${repo}).`); process.exit(2); }
const c = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_SECRET_KEY!, { db: { schema: 'content' }, auth: { persistSession: false } });

const TABLES = ['app_users', 'takes', 'stories', 'ideas', 'videos', 'weeks', 'config_versions', 'prefs', 'posts', 'signals', 'docs', 'jobs', 'skit_rounds'];
const dump: Record<string, unknown[]> = {};
for (const t of TABLES) {
  const rows: unknown[] = [];
  for (let from = 0; ; from += 1000) {
    const r = await c.from(t).select('*').range(from, from + 999);
    if (r.error) {
      // A table this database doesn't have yet (videos before the migration, skit_rounds before it's applied).
      if (r.error.code === '42P01' || /does not exist|schema cache/.test(r.error.message)) break;
      throw new Error(`${t}: ${r.error.message}`);
    }
    rows.push(...r.data);
    if (r.data.length < 1000) break;
  }
  dump[t] = rows;
}
writeFileSync(out, JSON.stringify({ at: new Date().toISOString(), tables: dump }, null, 1), { mode: 0o600 });
console.log(Object.entries(dump).map(([t, rs]) => `${t} ${rs.length}`).join(', '));
console.log(`Saved to ${out}`);
