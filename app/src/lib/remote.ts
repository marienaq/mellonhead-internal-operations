/* eslint-disable @typescript-eslint/no-explicit-any */
/* PKCE: the emailed link comes back as ?code=..., which leaves the #page part of the address to the app's router.
 * Supabase: load everything after sign-in, and save changes by comparing each row with what was last saved.
 * Only the publishable key is used here (safe in a browser: row-level security lets only MQ's login in).
 * Nothing is ever deleted: a row that disappears locally (for example, undoing "add idea") is archived. */
import { createClient, type Session, type SupabaseClient } from '@supabase/supabase-js';
import { DEFAULT_CHANNELS, type Data, type Idea, type Persona, type Gut, type Video } from './types';

const env = ((import.meta as unknown as { env?: Record<string, string> }).env) ?? {};
const url = env.VITE_SUPABASE_URL as string | undefined;
const key = env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined;
export const remoteEnabled = !!(url && key);
export const sb = remoteEnabled ? createClient(url!, key!, { db: { schema: 'content' }, auth: { persistSession: true, detectSessionInUrl: true, flowType: 'pkce' } }) : null;

export async function getSession(): Promise<Session | null> { return sb ? (await sb.auth.getSession()).data.session : null; }
/* Where she was going when asked to sign in (a link from Slack to an idea's rounds), so sign-in lands there and not
 * on the home screen. Kept in localStorage because the emailed link can open in a new tab. Only an app route. */
const RETURN_KEY = 'mh.returnTo';
const SAFE_HASH = /^#[A-Za-z0-9-]+(\/[A-Za-z0-9-]+){0,2}$/; // #idea-<id>/<video>/rounds
function rememberWhere() { try { if (SAFE_HASH.test(location.hash)) localStorage.setItem(RETURN_KEY, `${Date.now()} ${location.hash}`); } catch { /* private mode: lands on home */ } }
export function returnToRemembered() {
  try {
    const [at, h] = (localStorage.getItem(RETURN_KEY) ?? '').split(' '); localStorage.removeItem(RETURN_KEY);
    // Only a sign-in started in the last hour: an old one she never finished doesn't move her later.
    if (h && SAFE_HASH.test(h) && Date.now() - Number(at) < 3600_000 && location.hash !== h) location.hash = h;
  } catch { /* nothing remembered */ }
}
export async function sendLink(email: string) {
  rememberWhere();
  const { error } = await sb!.auth.signInWithOtp({ email, options: { shouldCreateUser: false, emailRedirectTo: location.origin + location.pathname } });
  if (error) throw error;
}
/* Google sign-in through Supabase. Only an existing user can get in: sign-ups are off, and the data
 * is limited to the owner row in content.app_users. */
export async function signInWithGoogle() {
  rememberWhere();
  const { error } = await sb!.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: location.origin + location.pathname } });
  if (error) throw error;
}
export async function signOut() { await sb?.auth.signOut(); }

type Row = Record<string, unknown>;
const must = <T,>(r: { data: T | null; error: { message: string; code?: string } | null }) => { if (r.error) throw Object.assign(new Error(r.error.message), { code: r.error.code }); return r.data as T; };
/** The database refused the row's values (a rule or a bad value: Postgres classes 22 and 23). Retrying the same write
 * can't succeed, so it's reported and skipped instead of blocking every save after it. Anything else (signed out,
 * permission, a column the database doesn't have yet, the network) keeps her change and retries. */
const permanent = (e: unknown) => /^(22|23)/.test((e as { code?: string })?.code ?? '');

/* ---------- Load ---------- */
/** When each row was last changed in the database, by table and key. The syncer uses these to notice
 * a row that changed somewhere else (the phone, the laptop, an agent through `mh content`). */
export type Stamps = Record<Table, Record<string, string>>;
export async function loadAll(c: SupabaseClient<any, any, any> = sb as unknown as SupabaseClient<any, any, any>): Promise<Data> {
  return (await loadWithStamps(c)).data;
}
export async function loadWithStamps(c: SupabaseClient<any, any, any> = sb as unknown as SupabaseClient<any, any, any>): Promise<{ data: Data; stamps: Stamps }> {
  const [ideas, videos, takes, stories, versions] = await Promise.all([
    c.from('ideas').select('*').eq('archived', false).order('created_at'),
    c.from('videos').select('*').eq('archived', false).order('created_at'),
    c.from('takes').select('*').eq('archived', false),
    c.from('stories').select('*').eq('archived', false),
    c.from('config_versions').select('*').order('n', { ascending: false }),
  ]).then(rs => rs.map(must)) as [Row[], Row[], Row[], Row[], Row[]];

  const top = versions[0]; if (!top) throw new Error('No config found. Run the import first.');
  const snap = top.snapshot as Pick<Data, 'opts' | 'retired' | 'pillars' | 'config' | 'targets'> & { difficulty?: Data['difficulty'] };
  const d: Data = {
    schema: 3,
    ideas: ideas.map(fromIdeaRow),
    videos: videos.map(fromVideoRow),
    takes: Object.fromEntries(takes.map(t => [t.n as number, { short: t.short as string, text: t.text as string, pillar: t.pillar as string, onCamera: t.on_camera as string }])),
    stories: Object.fromEntries(stories.map(s => [s.key as string, { title: s.title as string, pillar: s.pillar as string, known: s.known as string, missing: s.missing as string, onCamera: s.on_camera as string }])),
    // Lists a config saved before them didn't have start empty (the channel list gets the default one).
    opts: { ...snap.opts, channel: snap.opts.channel ?? [...DEFAULT_CHANNELS], format: snap.opts.format ?? [], action: snap.opts.action ?? [] },
    retired: { ...snap.retired, channel: snap.retired.channel ?? [], format: snap.retired.format ?? [], action: snap.retired.action ?? [] },
    pillars: snap.pillars, config: snap.config, targets: snap.targets, difficulty: snap.difficulty ?? {},
    versions: versions.map(v => ({ n: v.n as number, date: String(v.created_at).slice(0, 10), label: v.label as string, changes: v.changes as Data['versions'][number]['changes'] })),
    prepDone: {},
  };
  for (const v of videos) for (const n of (v.prep_done as number[]) || []) d.prepDone[`${v.id}:${n}`] = true;
  const stamps: Stamps = { ideas: {}, videos: {}, takes: {}, stories: {} };
  for (const r of ideas) stamps.ideas[r.id as string] = r.updated_at as string;
  for (const r of videos) stamps.videos[r.id as string] = r.updated_at as string;
  for (const r of takes) stamps.takes[String(r.n)] = r.updated_at as string;
  for (const r of stories) stamps.stories[r.key as string] = r.updated_at as string;
  return { data: d, stamps };
}

function fromIdeaRow(r: Row): Idea {
  return {
    id: r.id as string, title: r.title as string, status: r.status as Idea['status'],
    summary: r.summary as string, pillar: r.pillar as string, harmHelp: r.harm_help as string,
    take: r.take_n as number | null, story: r.story_key as string | null, noStory: !!r.no_story,
    links: (r.links as Idea['links'] | undefined) ?? [], safety: r.safety as Idea['safety'], origin: r.origin as Idea['origin'], brief: r.brief as string,
    sourceLink: r.source_url ? { label: (r.source_label as string) || (r.source_url as string), url: r.source_url as string } : null,
    notes: r.notes as Idea['notes'], drafted: r.drafted as string[],
    rejectNote: (r.reject_note as string) || undefined, added: Date.parse(r.created_at as string),
  };
}

function fromVideoRow(r: Row): Video {
  const chosen = r.chosen === null ? null : r.chosen === 'own' ? 'own' : Number(r.chosen);
  return {
    id: r.id as string, ideaId: r.idea_id as string, label: r.label as string, status: r.status as Video['status'],
    workDate: r.work_date as string | null, postDate: r.post_date as string | null, filmOrder: r.film_order as number | null,
    format: r.format as string, action: r.action as string, ctaLink: (r.cta_link as string) || undefined,
    type: r.type as string, style: r.style as string, voice: r.voice as string, feeling: r.feeling as string,
    series: r.series as string, ep: r.ep as number | null,
    channels: (r.channels as string[] | undefined) ?? [], innerWorld: (r.inner_world as Video['innerWorld'] | undefined) ?? [],
    hooks: r.hooks as Video['hooks'], chosen, ownHook: (r.own_hook as string) || undefined, rehook: r.rehook as Video['rehook'],
    beats: r.beats as Video['beats'], gut: r.gut as Partial<Record<Persona, Gut>>, tips: r.tips as Video['tips'],
    script: r.script as Video['script'], prep: r.prep as string[], slate: r.slate as string, look: r.look as Video['look'],
    filmed: !!r.filmed, drafted: r.drafted as string[], added: Date.parse(r.created_at as string),
  };
}

/* ---------- Rows from the app's data ---------- */
export function rowsOf(d: Data) {
  const ideas: Record<string, Row> = {};
  for (const i of d.ideas) ideas[i.id] = {
    id: i.id, title: i.title, status: i.status, summary: i.summary, pillar: i.pillar, harm_help: i.harmHelp,
    take_n: i.take, story_key: i.story, no_story: i.noStory, safety: i.safety, origin: i.origin, brief: i.brief, links: i.links,
    source_label: i.sourceLink?.label ?? null, source_url: i.sourceLink?.url ?? null,
    notes: i.notes, drafted: i.drafted, reject_note: i.rejectNote ?? null, archived: false,
  };
  const videos: Record<string, Row> = {};
  for (const v of d.videos) videos[v.id] = {
    id: v.id, idea_id: v.ideaId, label: v.label, status: v.status, work_date: v.workDate, post_date: v.postDate, film_order: v.filmOrder,
    format: v.format, action: v.action, cta_link: v.ctaLink ?? null, type: v.type, style: v.style, voice: v.voice, feeling: v.feeling,
    series: v.series, ep: v.ep, channels: v.channels, inner_world: v.innerWorld, hooks: v.hooks,
    chosen: v.chosen === null ? null : String(v.chosen), own_hook: v.ownHook ?? null, rehook: v.rehook, beats: v.beats, gut: v.gut, tips: v.tips,
    script: v.script, prep: v.prep, prep_done: v.prep.map((_, n) => n).filter(n => d.prepDone[`${v.id}:${n}`]),
    filmed: v.filmed, slate: v.slate, look: v.look, drafted: v.drafted, archived: false,
  };
  const takes: Record<string, Row> = {};
  for (const [n, t] of Object.entries(d.takes)) takes[n] = { n: Number(n), short: t.short, text: t.text, pillar: t.pillar, on_camera: t.onCamera, archived: false };
  const stories: Record<string, Row> = {};
  for (const [k, s] of Object.entries(d.stories)) stories[k] = { key: k, title: s.title, pillar: s.pillar, known: s.known, missing: s.missing, on_camera: s.onCamera, archived: false };
  const snapshot = { opts: d.opts, retired: d.retired, pillars: d.pillars, config: d.config, targets: d.targets, difficulty: d.difficulty };
  return { ideas, videos, takes, stories, snapshot };
}

/* ---------- Save: write only the fields that changed ----------
 * Each row is compared with what was last saved, column by column, and only changed columns are written,
 * so two places changing different fields of the same idea both keep their change.
 *
 * Writes are guarded by the row's updated_at. When the guard misses (the row changed elsewhere since this
 * tab loaded it), the row is read back and merged:
 *   - list-like columns merge: ticks (prep_done, general_prep_done) keep both sides' adds and removes;
 *     notes keep everyone's entries.
 *   - any other column this tab changed is written; if the other side changed that same column too,
 *     that's a real clash and she's told her change replaced theirs.
 * Then the app reloads so she sees the other side's changes.
 *
 * Progress is recorded row by row, so a save that fails halfway retries only what's left, and the
 * syncer stays "dirty" (not idle) until it succeeds: a refresh never replaces unsaved edits. */
const PK = { ideas: 'id', videos: 'id', takes: 'n', stories: 'key' } as const;
type Table = keyof typeof PK;
const TABLES: Table[] = ['takes', 'stories', 'ideas', 'videos']; // in reference order: ideas point at takes and stories, videos at ideas
const SET_COLS = new Set(['prep_done']);
// Merged item by item with the database's copy, so two places adding to them both keep their adds.
// `drafted` too: an agent marking a field drafted while she confirms another keeps both.
const APPEND_COLS = new Set(['notes', 'channels', 'links', 'inner_world', 'drafted']);
/** Objects merged key by key: an agent's outfit survives her editing the setup. */
const KEYED_COLS = new Set(['look']);
/** Columns that are one fact together: written together, so a merge can't combine one side's half with the other's. */
const COUPLED: string[][] = [['story_key', 'no_story']];
/** A column whose value only means something against another: a hook pick is an index into the hooks. If the other
 * column changed elsewhere since this tab loaded it (an agent or the app's backend wrote new hooks), her write to
 * this one is dropped and she's told, so a pick never lands on a different hook than the one she tapped. */
const DEPENDS: Record<string, string> = { chosen: 'hooks' };

/** JSON with object keys sorted, so jsonb from Postgres (which reorders keys) compares equal to the same value here. */
export function canon(v: unknown): string {
  return JSON.stringify(v, (_k, x) => (x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.keys(x).sort().map(k => [k, (x as Row)[k]])) : x));
}
const same = (a: unknown, b: unknown) => canon(a) === canon(b);
const isPlain = (x: unknown): x is Row => !!x && typeof x === 'object' && !Array.isArray(x);

/** Merge a list column: start from theirs, apply what this tab added and removed since its base. */
function mergeList(col: string, base: unknown, mine: unknown, theirs: unknown): unknown[] {
  const b = Array.isArray(base) ? base : [], m = Array.isArray(mine) ? mine : [], t = Array.isArray(theirs) ? theirs : [];
  const key = (x: unknown) => canon(x);
  const bk = new Set(b.map(key)), mk = new Set(m.map(key));
  const added = m.filter(x => !bk.has(key(x)));
  const removed = new Set(b.filter(x => !mk.has(key(x))).map(key));
  const out = t.filter(x => !removed.has(key(x)));
  const have = new Set(out.map(key));
  for (const x of added) if (!have.has(key(x))) { out.push(x); have.add(key(x)); }
  if (SET_COLS.has(col)) return (out as number[]).sort((x, y) => x - y);
  return out;
}

export type SyncHooks = {
  onVersions: (v: Data['versions']) => void;
  onError: (msg: string) => void;
  /** Rows changed elsewhere were merged; reload to show them. `clash` names rows where her change replaced someone else's. */
  onConflict: (clash: string | null) => void;
  /** The database refused these rows' values; her change to them is dropped and the screen reloads to what's saved. */
  onRefused: (msg: string) => void;
  /** A new take's number was already used in the database (another device, an agent, or an archived take): it was saved as `to`. */
  onRenumberTake: (from: number, to: number) => void;
};

export function makeSyncer(initial: Data, initialStamps: Stamps, hooks: SyncHooks, client?: SupabaseClient<any, any, any>) {
  const db = (client ?? sb) as SupabaseClient<any, any, any>; // a stand-in client in tests
  type Saved = { rows: Record<Table, Record<string, Row>>; config: string };
  const snapshotOf = (d: Data): Saved => { const r = rowsOf(d); return { rows: { ideas: r.ideas, videos: r.videos, takes: r.takes, stories: r.stories }, config: canon(r.snapshot) }; };
  let saved = snapshotOf(initial);
  let stamps: Stamps = structuredClone(initialStamps);
  let savedMaxN = initial.versions[0]?.n ?? 0;
  const savedVersionKeys = new Set<string>();
  /** Rows merged with another place's changes that her screen doesn't show yet (until the refresh). Every
   * write to them reads and merges first, so a later edit can't silently overwrite the other side. */
  const unseen = new Set<string>();
  let pending: Data | null = null;
  let failed: Data | null = null; // the last data a failed save was trying to write; retried until it lands
  let timer: ReturnType<typeof setTimeout> | undefined;
  let retryTimer: ReturnType<typeof setTimeout> | undefined;
  let running = Promise.resolve();
  let inFlight = 0;
  let seq = 0; // bumps on every queued change: a refresh compares it before and after loading

  const label = (t: Table, k: string, row: Row) => t === 'ideas' ? `"${row.title as string}"` : t === 'videos' ? `video ${k}` : t === 'takes' ? `take ${k}` : `story "${row.title as string}"`;

  /** Write one row. Returns the row as it now stands in the database (as far as this tab's columns go). */
  async function writeRow(t: Table, k: string, cols: Row, base: Row | undefined, row: Row, out: { merged: boolean; clashes: string[] }): Promise<Row> {
    const stamp = stamps[t][k];
    if (!stamp) {
      // New here. Insert; if the key is already taken, it isn't new after all.
      const ins = await db.from(t).insert({ ...row }).select('updated_at');
      if (!ins.error) { stamps[t][k] = (ins.data as Row[])[0]?.updated_at as string; return row; }
      if ((ins.error as { code?: string }).code !== '23505') throw Object.assign(new Error(ins.error.message), { code: (ins.error as { code?: string }).code });
      if (t === 'takes') throw Object.assign(new Error('take number taken'), { takeTaken: true });
      // A new idea or video whose id is already used (an archived row this tab never loaded): never merge into it,
      // which would revive that row and hand it her fields. Refuse it (23505 is a class-23 refusal) and reload.
      if (t === 'ideas' || t === 'videos') throw Object.assign(new Error(`${label(t, k, row)}: that id is already used`), { code: '23505' });
      // Another device or an agent created the same key: merge into theirs below, with no base.
    }
    // List columns (ticks, notes) always merge with what's in the database now, so another place's
    // items survive even when this tab's copy of the row is current.
    const hasList = Object.keys(cols).some(c => SET_COLS.has(c) || APPEND_COLS.has(c));
    const guarded = stamp && !hasList && !unseen.has(`${t}:${k}`) ? must(await db.from(t).update(cols).eq(PK[t], k).eq('updated_at', stamp).select('updated_at')) as Row[] : [];
    if (guarded.length) { stamps[t][k] = guarded[0].updated_at as string; return row; }

    // Changed elsewhere since this tab loaded it (or created elsewhere), or a list column. Read it and merge;
    // the write is guarded by the stamp just read, and goes again if another write slipped in between.
    for (let attempt = 0; ; attempt++) {
    const cur = must(await db.from(t).select('*').eq(PK[t], k).maybeSingle()) as Row | null;
    if (!cur) throw new Error(`${label(t, k, row)} is missing from the database`);
    const final: Row = {};
    let clash = false;
    for (const c of Object.keys(cols)) {
      const dep = DEPENDS[c];
      if (dep && base && !same(cur[dep], base[dep]) && !same(cols[c], cur[c])) {
        final[c] = cur[c];
        hooks.onRefused(`Your hook pick on ${label(t, k, row)} didn't save: the hooks changed while you picked. Pick again`);
        continue;
      }
      if (SET_COLS.has(c) || APPEND_COLS.has(c)) final[c] = mergeList(c, base?.[c], cols[c], cur[c]);
      else if (KEYED_COLS.has(c) && isPlain(cols[c]) && isPlain(cur[c])) {
        const b = isPlain(base?.[c]) ? base![c] as Row : {}, m = cols[c] as Row, th = cur[c] as Row;
        const merged: Row = { ...th };
        for (const key of Object.keys(m)) if (!same(m[key], b[key])) {
          if (base && !same(th[key], b[key]) && !same(th[key], m[key])) clash = true;
          merged[key] = m[key];
        }
        final[c] = merged;
      } else {
        final[c] = cols[c];
        if (!same(cur[c], cols[c]) && (!base || !same(cur[c], base[c]))) clash = true; // they changed this column too
      }
    }
    const changes = Object.keys(final).some(c => !same(final[c], cur[c]));
    if (changes) {
      const forced = must(await db.from(t).update(final).eq(PK[t], k).eq('updated_at', cur.updated_at).select('updated_at')) as Row[];
      if (!forced.length) { if (attempt < 4) continue; throw new Error(`${label(t, k, row)} kept changing while saving. Try again.`); }
      stamps[t][k] = forced[0].updated_at as string;
    } else stamps[t][k] = cur.updated_at as string;
    // Did the other side change anything this tab doesn't have? Then reload to show it.
    out.merged = out.merged || Object.keys(cur).some(c => c !== 'updated_at' && c !== 'updated_by' && c !== 'created_at' && c in row && !same(cur[c], c in final ? final[c] : row[c]));
    if (clash) out.clashes.push(label(t, k, row));
    if (Object.keys(cur).some(c => c in row && c !== 'updated_at' && !same(cur[c], c in final ? final[c] : row[c]))) unseen.add(`${t}:${k}`);
    // Record what THIS tab has, not the merged row: the next save then writes only her next changes
    // (list columns merge again against the database), and an undo diffs only her own columns.
    // The refresh that follows brings the other side's values onto her screen.
    return row;
    }
  }

  /** Free in the database (archived takes too) and not used by any take this tab has. */
  async function nextFreeTake(local: Iterable<string>): Promise<number> {
    const top = must(await db.from('takes').select('n').order('n', { ascending: false }).limit(1)) as Row[];
    return Math.max((top[0]?.n as number) ?? 0, ...[...local].map(Number), ...Object.keys(saved.rows.takes).map(Number)) + 1;
  }

  async function flush(d: Data) {
    const next = snapshotOf(d);
    const out = { merged: false, clashes: [] as string[] };
    const refused: string[] = [];
    const takeMap = new Map<number, number>();
    for (const t of TABLES) {
      for (const [k, row0] of Object.entries(next.rows[t])) {
        let row = row0;
        if (t === 'ideas' && takeMap.has(row.take_n as number)) row = { ...row, take_n: takeMap.get(row.take_n as number) };
        const base = saved.rows[t][k];
        const cols: Row = {};
        if (base) {
          for (const c of Object.keys(row)) if (!same(row[c], base[c])) cols[c] = row[c];
          if (!Object.keys(cols).length) continue;
          for (const g of COUPLED) if (g.some(c => c in cols)) for (const c of g) if (c in row) cols[c] = row[c];
        }
        try {
          saved.rows[t][k] = await writeRow(t, k, base ? cols : row, base, row, out);
        } catch (e) {
          if (permanent(e)) {
            // Skip it, and reload so her screen shows what the database actually has.
            refused.push(`${label(t, k, row)} (${(e as Error).message})`); saved.rows[t][k] = row; unseen.add(`${t}:${k}`); out.merged = true; continue;
          }
          if (!(e as { takeTaken?: boolean }).takeTaken) throw e;
          const to = await nextFreeTake([...Object.keys(next.rows.takes), ...takeMap.values()].map(String));
          const moved = { ...row, n: to };
          const ins = must(await db.from('takes').insert(moved).select('updated_at')) as Row[];
          stamps.takes[String(to)] = ins[0]?.updated_at as string;
          takeMap.set(Number(k), to);
          saved.rows.takes[String(to)] = moved;
          hooks.onRenumberTake(Number(k), to);
        }
      }
      // Gone locally (an undo): archive, never delete.
      for (const k of Object.keys(saved.rows[t])) if (!(k in next.rows[t]) && !(t === 'takes' && [...takeMap.values()].includes(Number(k)))) {
          // Never reached the database (its insert was refused): nothing to archive.
          if (stamps[t][k]) {
            try { await writeRow(t, k, { archived: true }, saved.rows[t][k], { ...saved.rows[t][k], archived: true }, out); }
            catch (e) { if (!permanent(e)) throw e; refused.push(label(t, k, saved.rows[t][k])); out.merged = true; }
          }
          delete saved.rows[t][k];
        }
    }
    if (next.config !== saved.config) await saveConfig(d, JSON.parse(next.config), out);
    if (refused.length) hooks.onRefused(`The database refused your change to ${refused.slice(0, 2).join(' and ')}${refused.length > 2 ? ` and ${refused.length - 2} more` : ''}. Showing what's saved`);
    if (out.clashes.length || out.merged) hooks.onConflict(out.clashes.length ? out.clashes.slice(0, 2).join(' and ') + (out.clashes.length > 2 ? ` and ${out.clashes.length - 2} more` : '') : null);
  }

  /** Every config change is a new, immutable version. Her changes since her last save are laid over the
   * latest version in the database (whoever saved it), key by key inside each section, and numbered after it.
   * So a change saved elsewhere is never reverted by her next save. */
  async function saveConfig(d: Data, mine: Row, out: { merged: boolean; clashes: string[] }) {
    const base = JSON.parse(saved.config) as Row;
    const pendingVersions = d.versions.filter(v => v.key && !savedVersionKeys.has(v.key)).reverse();
    const fresh = pendingVersions.length ? pendingVersions : [{ label: 'Undo: back to the earlier setting', changes: [] as Data['versions'][number]['changes'], key: undefined as string | undefined }];
    const OBJ = new Set(['config', 'opts', 'retired', 'targets', 'difficulty']); // merged key by key; anything else (pillars) as a whole
    for (let attempt = 0; attempt < 4; attempt++) {
      const top = must(await db.from('config_versions').select('n,label,changes,snapshot').order('n', { ascending: false }).limit(fresh.length)) as Row[];
      const topN = (top[0]?.n as number) ?? 0;
      const theirs = (top[0]?.snapshot ?? base) as Row;
      const someoneElse = topN > savedMaxN;
      const snap: Row = structuredClone(theirs);
      for (const sec of new Set([...Object.keys(mine), ...Object.keys(base)])) {
        if (OBJ.has(sec)) {
          const m = (mine[sec] ?? {}) as Row, bs = (base[sec] ?? {}) as Row, th = (theirs[sec] ?? {}) as Row;
          const merged: Row = { ...th };
          for (const f of new Set([...Object.keys(m), ...Object.keys(bs)])) if (!same(m[f], bs[f])) {
            // Option lists merge item by item (her adds and removes over theirs); other values are taken whole.
            // A list missing from theirs (a config saved before it existed) starts from her base, not from empty.
            if ((sec === 'opts' || sec === 'retired') && Array.isArray(m[f])) { merged[f] = mergeList(f, bs[f], m[f], f in th ? th[f] : bs[f]); continue; }
            // Objects inside config (the inner world, the gut-check people) merge one level down, field by field.
            if (sec === 'config' && isPlain(m[f])) {
              const mf = m[f] as Row, bf = (isPlain(bs[f]) ? bs[f] : {}) as Row, tf = (isPlain(th[f]) ? th[f] : {}) as Row;
              const inner: Row = { ...tf };
              for (const g of new Set([...Object.keys(mf), ...Object.keys(bf)])) if (!same(mf[g], bf[g])) {
                if (g in mf) inner[g] = mf[g]; else delete inner[g];
                if (someoneElse && !same(tf[g], bf[g]) && !same(tf[g], mf[g])) out.clashes.push(`config: ${f}.${g}`);
              }
              merged[f] = inner; continue;
            }
            if (f in m) merged[f] = m[f]; else delete merged[f];
            if (someoneElse && !same(th[f], bs[f]) && !same(th[f], m[f])) out.clashes.push(`config: ${f}`);
          }
          snap[sec] = merged;
        } else if (!same(mine[sec], base[sec])) {
          snap[sec] = mine[sec];
          if (someoneElse && !same(theirs[sec], base[sec]) && !same(theirs[sec], mine[sec])) out.clashes.push(`config: ${sec}`);
        }
      }
      if (someoneElse) out.merged = true;
      // A retry after a lost response: if the newest versions are already this save, don't insert them twice.
      const already = someoneElse && top.length >= fresh.length && fresh.every((v, j) => {
        const r = top[fresh.length - 1 - j];
        return r && r.label === v.label && same(r.changes, v.changes) && same(r.snapshot, snap);
      });
      if (!already) {
        const rows = fresh.map((v, j) => ({ n: topN + 1 + j, label: v.label, changes: v.changes, snapshot: snap }));
        const ins = await db.from('config_versions').insert(rows);
        if (ins.error && (ins.error as { code?: string }).code === '23505') continue; // numbered at the same moment as another save: go again
        if (ins.error) throw new Error(ins.error.message);
        savedMaxN = topN + rows.length;
      } else savedMaxN = topN;
      for (const v of fresh) if (v.key) savedVersionKeys.add(v.key);
      saved.config = canon(mine); // what she has; her next change is laid over the latest version again
      const all = must(await db.from('config_versions').select('n,label,changes,created_at').order('n', { ascending: false })) as Row[];
      hooks.onVersions(all.map(v => ({ n: v.n as number, date: String(v.created_at).slice(0, 10), label: v.label as string, changes: v.changes as Data['versions'][number]['changes'] })));
      return;
    }
    throw new Error('Config kept changing elsewhere while saving. Try again.');
  }

  function schedule(d: Data, wait: number) {
    clearTimeout(timer);
    timer = setTimeout(() => {
      const d2 = pending ?? d; pending = null; inFlight++;
      running = running.then(async () => {
        try { await flush(d2); failed = null; } // a later save covers earlier ones: it compares with what was last saved
        catch (e) {
          failed = d2;
          hooks.onError(e instanceof Error ? e.message : String(e));
          clearTimeout(retryTimer);
          retryTimer = setTimeout(() => { if (!pending && failed) { const f = failed; pending = f; schedule(f, 0); } }, 8000);
        } finally { inFlight--; }
      });
    }, wait);
  }

  return {
    /** Save soon; rapid changes (typing, dragging) fold into one save. */
    queue(d: Data) { pending = d; seq++; schedule(d, 400); },
    /** Nothing waiting, nothing saving, nothing failed: safe to replace the data with a fresh load. */
    idle: () => !pending && inFlight === 0 && !failed,
    /** Changes queued so far; a refresh that saw this change during its load must not apply. */
    seq: () => seq,
    /** Is this locally made config version saved yet? */
    versionSaved: (key: string) => savedVersionKeys.has(key),
    /** After a fresh load: compare future changes with what's in the database now. */
    rebase(d: Data, s: Stamps) { saved = snapshotOf(d); stamps = structuredClone(s); savedMaxN = d.versions[0]?.n ?? 0; unseen.clear(); },
  };
}
