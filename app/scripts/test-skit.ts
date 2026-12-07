/* Tests for skit rounds: the pure rules (src/lib/skit.ts) and the writer's run (netlify/lib/skit.ts), with a fake
 * database (including the round guard and add_skit_round) and a fake Claude. No network, no cost.
 * Run: npx tsx scripts/test-skit.ts */
import { cutOf, isEmpty, isHer, isSkit, labelOf, linesFor, openBeats, scriptToText, settle, speakersOf, teleprompterText, textToScript, turnsOf, versionOf, type Choices, type Round, type RoundBody } from '../src/lib/skit';
import { buildRound, cantWrite, CRAFT, historyOf, kindOf, runSkit, SKILL_SKIT, skitPrompt, skitSystem, startSkit, type SkitContext } from '../netlify/lib/skit';
import { type Row } from '../netlify/lib/story';

let failures = 0;
const check = (name: string, ok: boolean, got: unknown = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : '  ' + JSON.stringify(got)}`); if (!ok) failures++; };

/* ---------- A fake of the supabase-js calls skit.ts makes ---------- */
const KEYS: Record<string, string> = { ideas: 'id', videos: 'id', docs: 'path', jobs: 'id', takes: 'n', stories: 'key', skit_rounds: 'id' };
const OPEN = ['with_her', 'with_writer'];
const MOVES: Record<string, string[]> = { with_her: ['with_writer', 'settled'], with_writer: ['with_her', 'closed'], settled: ['with_her'], closed: [] };
class FakeDb {
  t: Record<string, Row[]> = { ideas: [], videos: [], docs: [], jobs: [], takes: [], stories: [], skit_rounds: [] };
  clock = 0;
  before: ((db: FakeDb) => void) | null = null; // runs before the next rpc: stands in for MQ acting meanwhile
  stamp() { return new Date(Date.now() + ++this.clock).toISOString(); }
  from(table: string) { return new Q(this, table); }
  /** content.add_skit_round, as in the migration. */
  async rpc(name: string, a: { p_video: string; p_prev: string | null; p_body: RoundBody; p_prev_stamp?: string | null }) {
    if (this.before) { const f = this.before; this.before = null; f(this); }
    if (name !== 'add_skit_round') return { data: null, error: { message: 'no such function' } };
    const rs = this.t.skit_rounds;
    // The last round is the newest live one (20261129120000): an archived round is never the base.
    const last = rs.filter(r => r.video_id === a.p_video && !r.archived).sort((x, y) => Number(y.n) - Number(x.n))[0];
    if (a.p_prev === null) {
      if (last) return { data: null, error: { message: 'round 1 exists' } };
    } else {
      if (!last || last.id !== a.p_prev) return { data: null, error: { message: 'not with the writer' } };
      if (a.p_prev_stamp && last.updated_at !== a.p_prev_stamp) return { data: null, error: { message: 'the round changed since the writer read it' } };
      if (last.state === 'with_writer') last.state = 'closed';
      else if (last.state !== 'closed') return { data: null, error: { message: 'not with the writer' } };
    }
    const n = (last ? Number(last.n) : 0) + 1;
    if (rs.some(r => r.video_id === a.p_video && !r.archived && r.n === n)) return { data: null, error: { message: 'duplicate key', code: '23505' } };
    const id = crypto.randomUUID();
    rs.push({ id, video_id: a.p_video, n, made_by: 'writer', state: 'with_her', body: structuredClone(a.p_body), choices: {}, archived: false, updated_at: this.stamp() });
    return { data: id, error: null };
  }
}
class Q implements PromiseLike<{ data: unknown; error: { message: string; code?: string } | null }> {
  op: 'select' | 'insert' | 'update' = 'select'; payload: Row = {}; filters: ((r: Row) => boolean)[] = [];
  one = false; lim = 0; ord: [string, boolean] | null = null;
  constructor(public db: FakeDb, public table: string) {}
  select() { return this; }
  insert(row: Row) { this.op = 'insert'; this.payload = row; return this; }
  update(cols: Row) { this.op = 'update'; this.payload = cols; return this; }
  eq(c: string, v: unknown) { this.filters.push(r => (r[c] ?? (c === 'archived' ? false : undefined)) === v); return this; }
  in(c: string, vs: unknown[]) { this.filters.push(r => vs.includes(r[c])); return this; }
  lt(c: string, v: string) { this.filters.push(r => Date.parse(String(r[c])) < Date.parse(v)); return this; }
  order(c: string, o: { ascending: boolean }) { this.ord = [c, o.ascending]; return this; }
  limit(n: number) { this.lim = n; return this; }
  maybeSingle() { this.one = true; return this; }
  single() { this.one = true; return this; }
  then<A, B>(ok?: ((v: { data: unknown; error: { message: string; code?: string } | null }) => A | PromiseLike<A>) | null, bad?: ((e: unknown) => B | PromiseLike<B>) | null) {
    return Promise.resolve(this.run()).then(ok, bad);
  }
  run(): { data: unknown; error: { message: string; code?: string } | null } {
    const rows = this.db.t[this.table];
    const clone = <T,>(x: T): T => structuredClone(x);
    if (this.op === 'insert') {
      const row = { archived: false, ...clone(this.payload), updated_at: this.db.stamp() } as Row;
      if (this.table === 'jobs') {
        row.id ??= crypto.randomUUID(); row.step ??= 'queued';
        if (rows.some(r => r.video_id === row.video_id && r.kind === row.kind && ['queued', 'hooks', 'storyboard', 'writing'].includes(String(r.step)))) return { data: null, error: { message: 'duplicate', code: '23505' } };
      }
      rows.push(row);
      return { data: this.one ? clone(row) : [clone(row)], error: null };
    }
    if (this.op === 'update') {
      const hit = rows.filter(r => this.filters.every(f => f(r)));
      for (const r of hit) {
        if (this.table === 'skit_rounds') { // the round guard trigger
          if ('body' in this.payload) return { data: null, error: { message: "a round's options are not changed once written" } };
          if ('choices' in this.payload && r.state !== 'with_her') return { data: null, error: { message: 'choices change only while the round is with her' } };
          if ('state' in this.payload && this.payload.state !== r.state && !MOVES[String(r.state)].includes(String(this.payload.state))) return { data: null, error: { message: `a round can't go from ${r.state} to ${this.payload.state}` } };
        }
        Object.assign(r, clone(this.payload), { updated_at: this.db.stamp() });
      }
      return { data: clone(hit), error: null };
    }
    let out = rows.filter(r => this.filters.every(f => f(r)));
    if (this.ord) { const [c, asc] = this.ord; out = [...out].sort((a, b) => (a[c]! < b[c]! ? -1 : 1) * (asc ? 1 : -1)); }
    if (this.lim) out = out.slice(0, this.lim);
    if (this.one) return { data: out[0] ? clone(out[0]) : null, error: null };
    return { data: clone(out), error: null };
  }
}

const REFS = [CRAFT, 'marketing/tiktok/story-formats/shared-standards.md', 'writing-guide.md', SKILL_SKIT];
function freshDb(idea: Row = {}, withDocs = true) {
  const db = new FakeDb();
  if (withDocs) for (const p of REFS) db.t.docs.push({ path: p, kind: p.includes('SKILL') ? 'skill' : 'reference', title: p, body: `body of ${p}`, archived: false });
  // `idea` overrides go on the video (how it's made); the idea keeps what it says.
  db.t.ideas.push({
    id: 'ai-court', title: 'AI Court', status: 'accepted', summary: 'Two coworkers sue over who wrote the AI draft. my take: say what you used.',
    links: [], brief: '', take_n: null, story_key: null, safety: 'clear', drafted: [], notes: [], archived: false, updated_at: db.stamp(),
  });
  db.t.videos.push({
    id: 'ai-court-1', idea_id: 'ai-court', status: 'on deck', style: 'skit', format: 'skit', channels: ['TikTok'],
    hooks: [], chosen: null, beats: [], script: [], drafted: [], archived: false, updated_at: db.stamp(), ...idea,
  });
  return db;
}
const sb = (db: FakeDb) => db as unknown as Parameters<typeof runSkit>[0];
const U = { input: 1000, output: 800, cacheWrite: 20000, cacheRead: 0, cents: 21, models: ['claude-opus-5-5'] };
const fakeAsk = (answers: unknown[]) => {
  const calls: { system: string; prompt: string }[] = [];
  const f = (async (_c: unknown, sys: { text: string }[], prompt: string) => {
    calls.push({ system: sys.map(s => s.text).join('\n'), prompt });
    const a = answers.shift();
    if (a instanceof Error) throw a;
    return a;
  }) as unknown as Parameters<typeof runSkit>[2];
  return { f, calls };
};
const L = (who: string, t: string, placeholder: string | null = null) => ({ who, t, placeholder });
const cast = [{ name: 'PLAINTIFF', straight: true, want: 'credit', obstacle: 'the AI wrote it', talks: 'precise' }];
const ROUND1 = {
  stop: null, base: 'A small claims court for office disputes.', cast, needs: 'Pick a game, mix two, or bring your own.', summary: 'Round 1: 3 ways to play it.', note: '',
  beats: [{
    name: 'The game', keep: [],
    options: ['A', 'B', 'C'].map(g => ({
      pitch: `Game ${g}`, cast,
      lines: [L('PLAINTIFF', `${g} one`), L('DEFENDANT', `${g} two`), L('JUDGE', `${g} three`)],
      buttons: [L('JUDGE', `${g} button a`), L('JUDGE', `${g} button b`)],
    })),
  }],
};
const job = (db: FakeDb) => db.t.jobs.at(-1)!;
const rounds = (db: FakeDb) => db.t.skit_rounds as unknown as Round[];
const fakeClient = {} as never;

/* ---------- The pure rules ---------- */
{
  check('isSkit by style or format', isSkit({ style: 'skit' }) && isSkit({ format: 'Skit' }) && !isSkit({ style: 'listicle', format: 'talking to camera' }));
  check('isHer: any label for her as herself', ['MQ', 'me', 'MQ (as herself)', 'Mariena (to camera)', 'You', 'herself'].every(isHer) && !['JUDGE', 'PLAINTIFF', 'Meredith', 'Youth pastor'].some(isHer));
  const body = buildRound(ROUND1, 1, [], 'first');
  check('round 1 ids: games lettered, lines numbered, buttons lettered', body.beats[0].options.map(o => o.id).join() === 'r1.A,r1.B,r1.C'
    && body.beats[0].options[0].lines.map(l => l.id).join() === 'r1.A1,r1.A2,r1.A3' && body.beats[0].options[0].buttons[1].id === 'r1.Ab', body.beats[0].options[0]);
  check('labels drop the round', labelOf('r1.A2') === 'A2' && labelOf('r3.2b.1') === '2b.1');
  check('every drafted line is marked drafted', body.beats[0].options.every(o => [...o.lines, ...o.buttons].every(l => l.d)));

  // Keep game A whole, cut A2, keep button Ab, add her own line, edit A3.
  const c: Choices = { marks: { 'r1.A': 'keep', 'r1.A2': 'cut', 'r1.Ab': 'keep', 'r1.B': 'cut', 'r1.C1': 'keep' }, edits: { 'r1.A3': 'A three, sharper' },
    mine: { 'r1.1': [{ id: 'm.x', who: 'DEFENDANT', t: 'Mine!', d: false }] } };
  const v = versionOf(body.beats[0], c);
  check('version: kept game minus a cut line, a single line from another, a button, her line', v.map(l => l.id).join() === 'r1.A1,r1.A3,r1.Ab,r1.C1,m.x', v.map(l => l.id));
  check('version: her edit makes it hers', v.find(l => l.id === 'r1.A3')!.t === 'A three, sharper' && v.find(l => l.id === 'r1.A3')!.d === false);
  check('version: her order wins', versionOf(body.beats[0], { ...c, order: { 'r1.1': ['m.x', 'r1.A1'] } }).map(l => l.id).slice(0, 2).join() === 'm.x,r1.A1');
  const cut = cutOf({ body, choices: c }).map(l => l.id);
  check('cut: a cut line and a cut game (but not a line she kept from it)', cut.includes('r1.A2') && cut.includes('r1.B1') && cut.includes('r1.Bb') && !cut.includes('r1.A1'), cut);
  check('isEmpty: nothing chosen', isEmpty({}) && isEmpty({ notes: { round: '  ' }, mine: { x: [] } }) && !isEmpty({ notes: { round: 'calmer' } }) && !isEmpty(c));
  check('openBeats: a beat she touched is not open', openBeats({ body, choices: c }).length === 0 && openBeats({ body, choices: {} }).length === 1);

  // Settle.
  const s = settle({ body, choices: c });
  check('settle: script in order with speakers and drafted marks', s.script.map(l => `${l.who}:${l.d ? 'd' : 'h'}`).join() === 'PLAINTIFF:d,JUDGE:h,JUDGE:d,PLAINTIFF:d,DEFENDANT:h', s.script);
  check('settle: one beat per beat with lines', s.beats.length === 1 && s.beats[0].t === 'The game');
  check('settle: look puts the straight character center and films by character', s.look.setup.includes('PLAINTIFF center') && !!s.look.edit, s.look);
  const withHole: RoundBody = { ...body, beats: [{ id: 'r2.1', name: 'Ruling', kept: [{ id: 'r1.x', who: 'MQ', t: '', d: true, g: 'the ruling' }], options: [] }] };
  const s2 = settle({ body: withHole, choices: {} });
  check('settle: her placeholder becomes her gap (not waitingOn, which is for others), not a script line', s2.beats[0].gap === 'the ruling' && s2.beats[0].waitingOn === undefined && s2.script.length === 0, s2);
  const s3 = settle({ body: withHole, choices: { edits: { 'r1.x': 'I rule for the defendant.' } } });
  check('settle: a placeholder she wrote is her line, and no longer a gap', s3.script[0]?.t === 'I rule for the defendant.' && s3.script[0].d === false && s3.script[0].who === 'MQ' && !s3.beats[0].gap, s3);
}

/* ---------- Building a round from Claude's answer ---------- */
{
  const r1 = { id: 'R1', video_id: 'ai-court-1', n: 1, made_by: 'writer', state: 'with_writer', body: buildRound(ROUND1, 1, [], 'first'), state_at: '', created_at: '',
    choices: { marks: { 'r1.A': 'keep', 'r1.A2': 'cut', 'r1.B': 'cut' } } } as Round;
  const ans = {
    ...ROUND1, beats: [
      { name: 'Opening', keep: ['r1.A1', 'bogus', 'r1.A1'], options: [{ pitch: '', cast: [], lines: [L('JUDGE', 'Order!')], buttons: [] }, { pitch: '', cast: [], lines: [L('JUDGE', 'B one')], buttons: [] }, { pitch: '', cast: [], lines: [L('JUDGE', 'Court is in session.')], buttons: [] }] },
      { name: 'Ruling', keep: [], options: [{ pitch: '', cast: [], lines: [L('MQ', 'I rule for the plaintiff because...'), L('JUDGE', 'So ordered')], buttons: [] }, { pitch: '', cast: [], lines: [L('Mariena', '', 'your ruling and its condition'), L('JUDGE', 'Next case')], buttons: [] }] },
    ],
  };
  const b = buildRound(ans, 2, [r1], 'next');
  check('next round: ids by beat and option', b.beats[0].options.map(o => o.id).join() === 'r2.1a,r2.1b' && b.beats[0].options[0].lines[0].id === 'r2.1a.1', b.beats[0].options.map(o => o.id));
  check('next round: kept line carried verbatim, once, bogus id ignored', b.beats[0].kept.length === 1 && b.beats[0].kept[0].t === 'A one' && b.beats[0].kept[0].id === 'r1.A1');
  check('next round: a line she cut (B one, from the cut game) never comes back', !JSON.stringify(b).includes('"B one"'));
  check('next round: the writer never writes her lines; they become placeholders', b.beats[1].options.every(o => o.lines[0].who === 'MQ' && o.lines[0].t === '' && !!o.lines[0].g), b.beats[1].options.map(o => o.lines[0]));
  const sneaky = buildRound({ ...ans, beats: [{ name: 'X', keep: [], options: [{ pitch: '', cast: [], lines: [L('MQ (to camera)', 'My whole verdict, written for me')], buttons: [] }, { pitch: '', cast: [], lines: [L('JUDGE', 'ok', 'x'.repeat(500))], buttons: [] }] }] }, 2, [r1], 'next');
  check('next round: a labelled variant of her is still a placeholder, and a long placeholder is cut short', sneaky.beats[0].options[0].lines[0].t === '' && sneaky.beats[0].options[1].lines[0].g!.length <= 120, sneaky.beats[0].options);
  check('next round: her kept A3 was not placed, so it lands in "Kept, not placed yet"', b.beats.at(-1)!.name === 'Kept, not placed yet' && b.beats.at(-1)!.kept.map(l => l.id).join() === 'r1.A3', b.beats.at(-1));
  let thin = '';
  try { buildRound({ ...ans, beats: [{ name: 'Only', keep: [], options: [{ pitch: '', cast: [], lines: [L('JUDGE', 'x')], buttons: [] }] }] }, 2, [r1], 'next'); } catch (e) { thin = (e as Error).message; }
  check('next round: one way to play a beat is refused (never one finished draft)', thin.includes('only one way'), thin);
  check('kindOf', kindOf([]) === 'first' && kindOf([r1]) === 'next' && kindOf([{ ...r1, choices: {} }]) === 'start over' && kindOf([{ ...r1, choices: { ask: 'more like this' } }]) === 'more like this');
  const h = historyOf([r1]);
  check('history: her version with ids, and what she cut', h.includes('[r1.A1] PLAINTIFF: "A one"') && h.includes('never bring these back') && h.includes('B one'), h);
}

/* ---------- Starting ---------- */
await (async () => {
  const launched: string[] = [];
  const launch = async (id: string) => { launched.push(id); return true; };
  let db = freshDb({ style: 'listicle', format: 'talking to camera' });
  check('start: not a skit is refused', (await startSkit(sb(db), 'ai-court-1', launch)).status === 400);
  db = freshDb({}, false);
  const nr = await startSkit(sb(db), 'ai-court-1', launch);
  check('start: no skill in the docs table says Riff is not set up (503)', nr.status === 503 && String(nr.body.error).includes("isn't set up"), nr);
  db = freshDb();
  const ok = await startSkit(sb(db), 'ai-court-1', launch);
  check('start: round 1 starts a skit job', ok.status === 202 && job(db).kind === 'skit' && (job(db).options as Row).round === 1 && launched.length === 1, ok);
  check('start: a second tap while it runs is refused', (await startSkit(sb(db), 'ai-court-1', launch)).status === 409);
  db = freshDb();
  db.t.skit_rounds.push({ id: 'R1', video_id: 'ai-court-1', n: 1, state: 'with_her', body: buildRound(ROUND1, 1, [], 'first'), choices: {}, archived: false });
  const withHer = await startSkit(sb(db), 'ai-court-1', launch);
  check('start: refused while the round is with her', withHer.status === 400 && String(withHer.body.error).includes('with you'), withHer);
  db = freshDb();
  const bad = await startSkit(sb(db), 'ai-court-1', async () => false);
  check('start: a worker that will not start marks the job failed', bad.status === 502 && job(db).step === 'failed');
})();

/* ---------- The run ---------- */
await (async () => {
  // Round 1.
  const db = freshDb();
  db.t.jobs.push({ id: 'J1', kind: 'skit', video_id: 'ai-court-1', step: 'queued', options: { round: 1 }, updated_at: db.stamp() });
  const a = fakeAsk([{ out: ROUND1, refused: null, usage: U }]);
  await runSkit(sb(db), 'J1', a.f, fakeClient);
  check('run: round 1 added, with her', rounds(db).length === 1 && rounds(db)[0].n === 1 && rounds(db)[0].state === 'with_her', job(db));
  check('run: job done, with the cost and the Slack summary', job(db).step === 'done' && String(job(db).message).includes('21¢') && (job(db).options as Row).summary === 'Round 1: 3 ways to play it.', job(db));
  check('run: the system prompt has the craft, the standards and the guide (cached), the skill is in the message', a.calls[0].system.includes(`body of ${CRAFT}`) && !a.calls[0].system.includes(`body of ${SKILL_SKIT}`) && a.calls[0].prompt.includes(`body of ${SKILL_SKIT}`));
  check('run: the prompt carries the premise and asks for round 1', a.calls[0].prompt.includes('Two coworkers sue') && a.calls[0].prompt.includes('This is round 1'));
  check('run: a repeated call does nothing', await runSkit(sb(db), 'J1', fakeAsk([]).f, fakeClient).then(() => rounds(db).length === 1));

  // She chooses and sends it back; round 2.
  const r1 = db.t.skit_rounds[0];
  r1.choices = { marks: { 'r1.A': 'keep', 'r1.B': 'cut' }, notes: { round: 'Calmer plaintiff' } };
  r1.state = 'with_writer';
  db.t.jobs.push({ id: 'J2', kind: 'skit', video_id: 'ai-court-1', step: 'queued', options: { round: 2 }, updated_at: db.stamp() });
  const ans2 = { ...ROUND1, summary: 'Round 2: 2 versions of 2 beats, 3 buttons.', beats: [
    { name: 'Opening', keep: ['r1.A1', 'r1.A2', 'r1.A3'], options: [{ pitch: '', cast: [], lines: [L('JUDGE', 'one way')], buttons: [] }, { pitch: '', cast: [], lines: [L('JUDGE', 'another way')], buttons: [] }] },
    { name: 'Button', keep: [], options: ['x', 'y', 'z'].map(k => ({ pitch: '', cast: [], lines: [L('JUDGE', `button ${k}`)], buttons: [] })) },
  ] };
  const a2 = fakeAsk([{ out: ans2, refused: null, usage: U }]);
  await runSkit(sb(db), 'J2', a2.f, fakeClient);
  check('run: round 2 added and round 1 closed', rounds(db).length === 2 && rounds(db)[0].state === 'closed' && rounds(db)[1].state === 'with_her' && rounds(db)[1].n === 2, rounds(db).map(r => r.state));
  check('run: round 2 prompt carries her version, her note and the cut game', a2.calls[0].prompt.includes('[r1.A1]') && a2.calls[0].prompt.includes('Calmer plaintiff') && a2.calls[0].prompt.includes('B one') && a2.calls[0].prompt.includes('This is round 2'));
  check('run: the cached system part is the same for both rounds', a.calls[0].system === a2.calls[0].system);

  // She takes it back while Riff writes round 3.
  const r2 = db.t.skit_rounds[1];
  r2.choices = { marks: { 'r2.1a': 'keep' } }; r2.state = 'with_writer';
  db.t.jobs.push({ id: 'J3', kind: 'skit', video_id: 'ai-court-1', step: 'queued', options: {}, updated_at: db.stamp() });
  db.before = d => { d.t.skit_rounds[1].state = 'with_her'; };
  await runSkit(sb(db), 'J3', fakeAsk([{ out: ans2, refused: null, usage: U }]).f, fakeClient);
  check('run: taken back meanwhile, so no round is added and it says why', rounds(db).length === 2 && job(db).step === 'stopped' && String(job(db).message).includes('took back'), job(db));

  // Stale choices: she took it back, changed her picks and sent it back while the old job still ran.
  r2.state = 'with_writer';
  db.t.jobs.push({ id: 'J4', kind: 'skit', video_id: 'ai-court-1', step: 'queued', options: {}, updated_at: db.stamp() });
  db.before = d => { const r = d.t.skit_rounds[1]; r.choices = { marks: { 'r2.1b': 'keep' } }; r.updated_at = d.stamp(); };
  await runSkit(sb(db), 'J4', fakeAsk([{ out: ans2, refused: null, usage: U }]).f, fakeClient);
  check('run: her choices changed since the writer read them, so the old round is not added', rounds(db).length === 2 && job(db).step === 'stopped', job(db));

  // The newest round was archived (ai-workflows#64): the writer builds on the last live round, which is closed.
  {
    const d = freshDb();
    d.t.skit_rounds.push(
      { id: 'R1', video_id: 'ai-court-1', n: 1, state: 'closed', body: buildRound(ROUND1, 1, [], 'first'), choices: { marks: { 'r1.A': 'keep' } }, archived: false, updated_at: d.stamp() },
      { id: 'R2', video_id: 'ai-court-1', n: 2, state: 'with_her', body: buildRound(ans2, 2, [], 'next'), choices: {}, archived: true, updated_at: d.stamp() });
    d.t.jobs.push({ id: 'JA', kind: 'skit', video_id: 'ai-court-1', step: 'queued', options: {}, updated_at: d.stamp() });
    const aa = fakeAsk([{ out: ans2, refused: null, usage: U }]);
    await runSkit(sb(d), 'JA', aa.f, fakeClient);
    const live = rounds(d).filter(r => !(r as Round & { archived: boolean }).archived);
    check('run: newest round archived, a new round 2 follows the closed round 1', job(d).step === 'done' && live.length === 2 && live[0].state === 'closed' && live[1].n === 2 && live[1].state === 'with_her' && rounds(d).length === 3, job(d));
    check('run: the new round is built on round 1, not the archived one', aa.calls[0].prompt.includes('[r1.A1]') && aa.calls[0].prompt.includes('This is round 2'));
    // Every round archived: it starts again at round 1.
    const e = freshDb();
    e.t.skit_rounds.push({ id: 'R1', video_id: 'ai-court-1', n: 1, state: 'with_her', body: buildRound(ROUND1, 1, [], 'first'), choices: {}, archived: true, updated_at: e.stamp() });
    e.t.jobs.push({ id: 'JB', kind: 'skit', video_id: 'ai-court-1', step: 'queued', options: {}, updated_at: e.stamp() });
    await runSkit(sb(e), 'JB', fakeAsk([{ out: ROUND1, refused: null, usage: U }]).f, fakeClient);
    check('run: every round archived, round 1 is written again', job(e).step === 'done' && rounds(e).length === 2 && rounds(e)[1].n === 1 && rounds(e)[1].state === 'with_her', job(e));
  }

  // Refusal, a stop, a bad answer, and an error.
  for (const [name, ans, step, text] of [
    ['refused', { out: null, refused: 'Declined.', usage: U }, 'stopped', 'Declined.'],
    ['stop', { out: { ...ROUND1, stop: { message: 'Needs a premise.' } }, refused: null, usage: U }, 'stopped', 'Needs a premise.'],
    ['one option', { out: { ...ROUND1, beats: [{ name: 'Only', keep: [], options: [ROUND1.beats[0].options[0]] }] }, refused: null, usage: U }, 'failed', 'only one way'],
    ['error', new Error('boom'), 'failed', 'boom'],
  ] as const) {
    const d = freshDb();
    d.t.jobs.push({ id: 'JX', kind: 'skit', video_id: 'ai-court-1', step: 'queued', options: {}, updated_at: d.stamp() });
    await runSkit(sb(d), 'JX', fakeAsk([ans]).f, fakeClient);
    check(`run: ${name} → ${step}, nothing added`, job(d).step === step && String(job(d).message).includes(text) && d.t.skit_rounds.length === 0, job(d));
  }

  // The run re-checks: if the round is with her when the worker starts, it stops.
  const d = freshDb();
  d.t.skit_rounds.push({ id: 'R1', video_id: 'ai-court-1', n: 1, state: 'with_her', body: buildRound(ROUND1, 1, [], 'first'), choices: {}, archived: false });
  d.t.jobs.push({ id: 'JY', kind: 'skit', video_id: 'ai-court-1', step: 'queued', options: {}, updated_at: d.stamp() });
  const ay = fakeAsk([]);
  await runSkit(sb(d), 'JY', ay.f, fakeClient);
  check('run: round with her at start → stopped without calling Claude', job(d).step === 'stopped' && ay.calls.length === 0, job(d));
})();

/* ---------- Prompt pieces ---------- */
{
  const ctx = { idea: { id: 'x', title: 'X', summary: 'p', style: 'skit', channels: ['TikTok'] }, take: null, story: null, card: null, brief: null, format: null,
    skill: { path: SKILL_SKIT, kind: 'skill', body: 'S' }, refs: [{ path: CRAFT, kind: 'reference', body: 'C' }], rounds: [] } as unknown as SkitContext;
  check('cantWrite: fine with no rounds', cantWrite(ctx) === null);
  check('cantWrite: settled says reopen', String(cantWrite({ ...ctx, rounds: [{ state: 'settled' } as Round] })).includes('Reopen'));
  check('system prompt is one cached block', skitSystem(ctx).length === 1 && !!skitSystem(ctx)[0].cache_control);
  check('prompt forbids writing her lines and asks for placeholders', skitSystem(ctx)[0].text.includes('never yours to write') && skitPrompt(ctx).includes('round 1'));
}


/* ---------- The script as one text box, and copying one character's lines ---------- */
{
  // As saved on 2026-12-05: one line holds several turns, and some `who` tags don't match the name in the text.
  const s = [
    { t: 'ANCHOR: Why so generic? Let\'s go live.', d: false, who: 'ANCHOR' },
    { t: 'ANCHOR: What can viewers do?', d: true, who: 'ANCHOR' },
    { t: 'REPORTER: Document what you know.\nANCHOR: That sounds painful.\nREPORTER: It can be.', d: false, who: 'REPORTER' },
    { t: 'ANCHOR: So three things.', d: false, who: 'REPORTER' },
    { t: '', d: true, g: 'a line about connectors', who: 'REPORTER' },
    { t: 'no name here', d: false, who: 'REPORTER' },
    { t: '', d: false, who: 'REPORTER' },
  ];
  check('copy: a line with two speakers splits between them', linesFor(s, 'ANCHOR') === "Why so generic? Let's go live.\n\nWhat can viewers do?\n\nThat sounds painful.\n\nSo three things.", linesFor(s, 'ANCHOR'));
  check('copy: the name in the text wins over a wrong tag; no name uses the tag', linesFor(s, 'reporter') === 'Document what you know.\n\nIt can be.\n\nno name here', linesFor(s, 'REPORTER'));
  check('speakers in order of first turn', speakersOf(s).join() === 'ANCHOR,REPORTER', speakersOf(s));
  check('teleprompter: every turn with its name, needs-you left out', teleprompterText(s).split('\n\n').length === 7 && !teleprompterText(s).includes('needs you'), teleprompterText(s));
  const txt = scriptToText(s);
  check('text box: needs-you shows as a marker', txt.includes('[needs you: a line about connectors]'), txt);
  check('text box: a tagged line without a name in its text gets one', txt.includes('REPORTER: no name here'), txt);
  const back = textToScript(txt, s);
  check('text box: round trip keeps the turns', JSON.stringify(turnsOf(back)) === JSON.stringify(turnsOf(s)), turnsOf(back));
  check('text box: an untouched drafted line stays drafted; needs-you survives', back.filter(l => l.d).length === 2 && back.some(l => l.g === 'a line about connectors'), back);
  check('text box: one paragraph per turn after a round trip', back.length === 8 && back.every(l => !l.t.includes('\n')), back);
  const edited = textToScript(txt.replace('What can viewers do?', 'So what can viewers do?'), s);
  check('text box: editing a drafted line makes it hers', edited.every(l => !(l.d && l.t.includes('So what can viewers'))), edited);
  const typed = textToScript('Anchor: hi\n\nREPORTER: hello\nON SCREEN: big text\nanchor: bye', [{ t: 'ANCHOR: old', d: false, who: 'ANCHOR' }]);
  check('text box: a known name in any case is a speaker; a cue is not', linesFor(typed, 'ANCHOR') === 'hi\n\nbye' && linesFor(typed, 'REPORTER') === 'hello\nON SCREEN: big text', typed);
}

console.log(failures ? `\n${failures} failed` : '\nAll passed');
process.exit(failures ? 1 : 0);
