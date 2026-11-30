/* Skit rounds with Riff: the backend's work (comedy-writer design §6; the procedure is the /tiktok-skit skill, the
 * craft is marketing/tiktok/skit-craft.md, both read from the docs table so editing them changes what this does).
 *
 * She taps "Write round 1" or "Send it back"; the start function records a job and hands it to the background worker,
 * which asks Claude for the next round and adds it. Runs as MQ (her sign-in token), like the story backend.
 * The writer never marks anything kept, cut or settled, and never writes her own lines: those are hers. */
import Anthropic from '@anthropic-ai/sdk';
import type { SupabaseClient as SC } from '@supabase/supabase-js';
type SupabaseClient = SC<any, any, any>;
import { z } from 'zod';
import { ask, cardOf, doc, folderOf, ideaFacts, loadVideo, must, setJob, STALE_MS, type Ask, type Row, type Started, type Usage } from './story';
import {
  cutOf, HER, isEmpty, isHer, isSkit, sameLine, versionOf, type Choices, type Round, type RoundBody, type SBeat, type SCast, type SLine, type SOption,
} from '../../src/lib/skit';

export const SKILL_SKIT = '.claude/skills/tiktok-skit/SKILL.md';
export const CRAFT = 'marketing/tiktok/skit-craft.md';
const SKIT_REFS = [CRAFT, 'marketing/tiktok/story-formats/shared-standards.md', 'writing-guide.md'];
export const SKIT_LIVE = ['queued', 'writing'];

/* ---------- What it reads ---------- */
/** `idea` is the video with its idea's fields under it (loadVideo): rounds belong to the video. */
export type SkitContext = { idea: Row; take: Row | null; story: Row | null; card: Row | null; brief: Row | null; format: Row | null; skill: Row; refs: Row[]; rounds: Round[] };

export class NotReady extends Error {}
export async function loadSkit(sb: SupabaseClient, videoId: string): Promise<SkitContext> {
  const idea = await loadVideo(sb, videoId);
  const take = idea.take_n ? must(await sb.from('takes').select('*').eq('n', idea.take_n).maybeSingle()) as Row | null : null;
  const story = idea.story_key ? must(await sb.from('stories').select('*').eq('key', idea.story_key).maybeSingle()) as Row | null : null;
  const cardPath = cardOf(idea);
  const briefPath = String(idea.brief ?? '').endsWith('.md') ? String(idea.brief) : null;
  const formatPath = cardPath ? `${folderOf(cardPath)}/brief.md` : null;
  const paths = [...SKIT_REFS, SKILL_SKIT, cardPath, briefPath, formatPath].filter(Boolean) as string[];
  const docs = must(await sb.from('docs').select('path, kind, title, body').in('path', paths).eq('archived', false)) as Row[];
  const by = (p: string | null) => (p ? docs.find(d => d.path === p) ?? null : null);
  const skill = by(SKILL_SKIT);
  if (!skill || !by(CRAFT)) throw new NotReady("Riff isn't set up in the app yet: the skit skill and the craft file need importing.");
  const rounds = must(await sb.from('skit_rounds').select('*').eq('video_id', videoId).eq('archived', false).order('n', { ascending: true })) as Round[];
  return {
    idea, take, story, card: by(cardPath), brief: briefPath && briefPath !== cardPath ? by(briefPath) : null, format: by(formatPath),
    skill, refs: SKIT_REFS.map(by).filter(Boolean) as Row[], rounds,
  };
}

/** Why the writer can't run on this video now, or null. */
export function cantWrite(ctx: SkitContext): string | null {
  if (!isSkit(ctx.idea)) return 'This video is not a skit (set its format or style to skit).';
  const last = ctx.rounds.at(-1);
  if (last && last.state === 'with_her') return 'The round is with you. Send it back when you are ready.';
  if (last && last.state === 'settled') return 'This skit is settled. Reopen the last round to keep writing.';
  if (!last && !String(ctx.idea.summary ?? '').trim() && !ctx.card && !ctx.brief) return 'It needs a premise first: write it in the angle.';
  return null;
}

/* ---------- The prompt ---------- */
const FRAME = `You are Riff, the comedy writer on Mellonhead's content crew, running inside the backend of the content planning app. Mariena (MQ) asked for the next round of a TikTok skit by tapping a button. The skill at the top of the message is your procedure; skit-craft.md is your craft.

How this differs from running the skill in Claude Code:
- You can't read or write files, run commands, or post anything. Everything you can use is in this prompt.
- The app now holds rounds, so the skill's "temporary bridge" (a note per round) is retired here: return the round in the answer's fields and the app shows it to her side by side, with keep and cut buttons. Don't write labels like "A1" or "1a" into the text; the app labels every option and line.
- Her choices on the last round arrive already applied: "her version so far" lists, per beat, exactly the lines she kept, edited or wrote, each with an id. To carry a line forward, put its id in that beat's "keep" list. Never retype it. A kept line you don't place, the app adds at the end, so place every one.
- Lines she cut are listed. Never bring one back, or a near copy.
- Her own lines (her verdict, a step out of character, her take) are never yours to write. Where one goes, add a line spoken by "${HER}" with empty text and a short description in "placeholder" of what goes there.
- Every beat you offer options for gets two or three options, each a different way to play it. A beat she has settled (all kept, nothing open) gets an empty options list.
- Where the skill or craft relies on something this prompt doesn't include, work from what is here and say what was missing in "note". Never invent facts about the story.
- If you can't write the round (no premise, or something only she can decide), set "stop" with a one-line reason she can act on, and leave the rest empty.
- Client stories stay blinded: never name a client, a company she worked with, or a real person from a blinded story.
- Write to the writing guide's dash rule: no em dashes and no double hyphens anywhere.

The reference docs follow.`;

export function skitSystem(ctx: SkitContext): Anthropic.Beta.Messages.BetaTextBlockParam[] {
  return [{ type: 'text', text: `${FRAME}\n\n${ctx.refs.map(doc).join('\n\n')}`, cache_control: { type: 'ephemeral' } }];
}

const lineText = (l: SLine) => (l.g && !l.t.trim() ? `${l.who}: [placeholder: ${l.g}]` : `${l.who}: "${l.t}"${l.d ? '' : ' (hers)'}`);

/** What the last round was and what she did with it, for the next round. */
export function historyOf(rounds: Round[]): string {
  if (!rounds.length) return 'No rounds yet.';
  const last = rounds[rounds.length - 1];
  const parts: string[] = [];
  const earlier = rounds.slice(0, -1);
  if (earlier.length) parts.push(`Earlier rounds: ${earlier.map(r => `round ${r.n} (${r.body.beats.length} beats${r.choices.notes?.round ? `; her note: "${r.choices.notes.round}"` : ''})`).join(', ')}.`);
  const cut = rounds.flatMap(cutOf);
  if (cut.length) parts.push(`Lines she cut, in any round (never bring these back):\n${cut.map(l => `- ${lineText(l)}`).join('\n')}`);
  parts.push(`The last round (round ${last.n}). Base reality: ${last.body.base}`);
  if (last.body.cast.length) parts.push(`Cast:\n${last.body.cast.map(castText).join('\n')}`);
  for (const b of last.body.beats) {
    const v = versionOf(b, last.choices);
    const kept = b.options.filter(o => last.choices.marks?.[o.id] === 'keep');
    const lines = [`Beat "${b.name}":`];
    if (b.options.length) lines.push(`  Options offered: ${b.options.map(o => o.pitch ? `"${o.pitch}"` : `${o.lines.length} lines`).join(' / ')}.${kept.length ? ` She kept: ${kept.map(o => o.pitch ? `"${o.pitch}"` : 'one whole option').join(', ')}.` : ''}`);
    lines.push(v.length ? `  Her version so far:\n${v.map(l => `    [${l.id}] ${lineText(l)}`).join('\n')}` : '  Her version so far: nothing kept yet.');
    const note = last.choices.notes?.[b.id];
    if (note?.trim()) lines.push(`  Her note on this beat: "${note.trim()}"`);
    parts.push(lines.join('\n'));
  }
  if (last.choices.notes?.round?.trim()) parts.push(`Her note on the whole round: "${last.choices.notes.round.trim()}"`);
  return parts.join('\n\n');
}
const castText = (c: SCast) => `- ${c.name}${c.straight ? ' (straight)' : ''}: wants ${c.want}; in the way: ${c.obstacle}; talks: ${c.talks}`;

export type Kind = 'first' | 'next' | 'start over' | 'more like this';
export function kindOf(rounds: Round[]): Kind {
  const last = rounds.at(-1);
  if (!last) return 'first';
  if (isEmpty(last.choices)) return last.choices.ask === 'more like this' ? 'more like this' : 'start over';
  return 'next';
}

export function skitPrompt(ctx: SkitContext): string {
  const kind = kindOf(ctx.rounds);
  const n = (ctx.rounds.at(-1)?.n ?? 0) + 1;
  const what = {
    first: 'This is round 1: the premise and the games. One beat named "The game", with three options (the games). Each option has its pitch (the game in a line, and the point it shows without arguing it), its cast, a sample run of three heightenings as lines, and two or three buttons. Also fill the round\'s base reality and its cast (the characters across the games).',
    'start over': `She sent round ${n - 1} back with nothing kept, cut or noted, and said "start over". Write a new round 1 shape: three new games, none of them the games she already saw. One beat named "The game".`,
    'more like this': `She sent round ${n - 1} back with nothing kept, cut or noted, and said "more like this". Write round ${n} in the same shape as the last round, with fresh options in the same spirit. Nothing in it was cut, so you may play variations on it, but don't repeat lines word for word.`,
    next: `This is round ${n}: punch up what she kept. If she kept one game (or mixed two), build the scene beat by beat on it: the beats in film order, each with what she kept carried forward by id, and two or three versions of each open beat, plus a last beat named "Button" with three options of one line each. If she kept a different game than before, or none and wrote her own, follow her lead. Never more than one round's work.`,
  }[kind];
  return `The skill:\n${doc(ctx.skill)}\n\n${ideaFacts(ctx)}\n\n${historyOf(ctx.rounds)}\n\nThis step: ${what}\n\nIn "needs", one line of what you need from her ("Pick a game, mix two, or bring your own"). In "summary", two or three short lines for the Slack note: the round number, what it offers, what it needs from her, and no dialogue.`;
}

/* ---------- The answer ---------- */
const ALine = z.object({ who: z.string(), t: z.string(), placeholder: z.string().nullable() });
const ACast = z.object({ name: z.string(), straight: z.boolean(), want: z.string(), obstacle: z.string(), talks: z.string() });
export const roundSchema = z.object({
  stop: z.object({ message: z.string() }).nullable(),
  base: z.string(),
  cast: z.array(ACast),
  beats: z.array(z.object({
    name: z.string(),
    keep: z.array(z.string()),
    options: z.array(z.object({ pitch: z.string(), cast: z.array(ACast), lines: z.array(ALine), buttons: z.array(ALine) })),
  })),
  needs: z.string(),
  summary: z.string(),
  note: z.string(),
});
type Answer = z.infer<typeof roundSchema>;

export class BadRound extends Error {}
const LETTERS = 'abcdefghijklmnopqrstuvwxyz';

/** The answer as a round body: ids assigned here (never by the model), kept lines copied verbatim from her version,
 * her lines left as placeholders, and anything she cut dropped. */
export function buildRound(a: Answer, n: number, prior: Round[], kind: Kind = 'next'): RoundBody {
  const last = prior.at(-1);
  const version = new Map<string, SLine>();
  if (last) for (const b of last.body.beats) for (const l of versionOf(b, last.choices)) version.set(l.id, l);
  const cut = prior.flatMap(cutOf);
  const used = new Set<string>();
  // A line as it will be saved, without its id; null if it's empty or one she cut.
  const line = (x: z.infer<typeof ALine>): Omit<SLine, 'id'> | null => {
    const who = x.who.trim() || '?';
    // Her lines are never the writer's: only a short note of what goes there (a full line hidden in it is cut short).
    if (isHer(who) || x.placeholder) return { who: isHer(who) ? HER : who, t: '', d: true, g: (x.placeholder || 'your line').trim().slice(0, 120) };
    if (!x.t.trim() || cut.some(c => sameLine(c.t, x.t))) return null;
    return { who, t: x.t.trim(), d: true };
  };
  const keepOnly = <T,>(xs: (T | null)[]) => xs.filter((x): x is T => x !== null);
  const roundOne = kind !== 'next' && a.beats.length === 1 && a.beats[0].options.length >= 2 && !a.beats[0].keep.length && a.beats[0].options.every(o => o.pitch.trim());
  const beats: SBeat[] = a.beats.map((b, bi) => {
    const kept: SLine[] = [];
    for (const id of b.keep) { const l = version.get(id); if (l && !used.has(id)) { kept.push(l); used.add(id); } }
    const options: SOption[] = [];
    // Ids are given after anything she cut is dropped, so labels run without gaps (1a, 1b; A1, A2, A3).
    for (const o of b.options) {
      const ls = keepOnly(o.lines.map(line)), bs = keepOnly(o.buttons.map(line));
      if (!ls.length && !bs.length) continue;
      const k = options.length;
      const oid = roundOne ? `r${n}.${LETTERS[k].toUpperCase()}` : `r${n}.${bi + 1}${LETTERS[k]}`;
      options.push({
        id: oid, pitch: o.pitch.trim(), cast: o.cast,
        lines: ls.map((l, j) => ({ id: roundOne ? `${oid}${j + 1}` : `${oid}.${j + 1}`, ...l })),
        buttons: bs.map((l, j) => ({ id: roundOne ? `${oid}${LETTERS[j]}` : `${oid}.b${j + 1}`, ...l })),
      });
    }
    return { id: `r${n}.${bi + 1}`, name: b.name.trim() || `Beat ${bi + 1}`, kept, options };
  });
  // Nothing she kept goes missing: anything not placed lands at the end, for her to move.
  const unplaced = [...version.values()].filter(l => !used.has(l.id));
  if (unplaced.length) beats.push({ id: `r${n}.${beats.length + 1}`, name: 'Kept, not placed yet', kept: unplaced, options: [] });
  if (!beats.some(b => b.options.length)) throw new BadRound('The round came back with nothing new to choose from. Try again.');
  const thin = beats.find(b => b.options.length === 1);
  if (thin) throw new BadRound(`The round came back with only one way to play "${thin.name}". Try again.`);
  return { base: a.base.trim(), cast: a.cast, beats, needs: a.needs.trim(), note: a.note.trim(), summary: a.summary.trim() || `Round ${n} is ready.` };
}

const MAX_BODY = 150000;

/* ---------- Starting (POST /api/skit) ---------- */
export async function startSkit(sb: SupabaseClient, videoId: string, launch: (jobId: string) => Promise<boolean>): Promise<Started> {
  let ctx: SkitContext;
  try { ctx = await loadSkit(sb, videoId); }
  catch (e) { return { status: e instanceof NotReady ? 503 : 404, body: { error: (e as Error).message } }; }
  const why = cantWrite(ctx);
  if (why) return { status: 400, body: { error: why } };

  await sb.from('jobs').update({ step: 'failed', message: 'It stopped without finishing (ran out of time).', finished_at: new Date().toISOString() })
    .eq('video_id', videoId).eq('kind', 'skit').in('step', SKIT_LIVE).lt('updated_at', new Date(Date.now() - STALE_MS).toISOString()).select('id');

  const ins = await sb.from('jobs').insert({ kind: 'skit', video_id: videoId, options: { round: (ctx.rounds.at(-1)?.n ?? 0) + 1 } }).select('id').single();
  if (ins.error) {
    if (ins.error.code === '23505') return { status: 409, body: { error: "Riff is already writing this one." } };
    return { status: 403, body: { error: "Couldn't start it." } };
  }
  const jobId = (ins.data as { id: string }).id;
  if (!(await launch(jobId).catch(() => false))) {
    await sb.from('jobs').update({ step: 'failed', message: "Couldn't start the worker. Try again.", finished_at: new Date().toISOString() }).eq('id', jobId).select('id');
    return { status: 502, body: { error: "Couldn't start it. Try again." } };
  }
  return { status: 202, body: { jobId } };
}

/* ---------- The run (the background function calls this; tests pass a fake `ask`) ---------- */
class TookBack extends Error {}
const BUDGET_MS = 13 * 60 * 1000;

export async function runSkit(sb: SupabaseClient, jobId: string, askFn: Ask = ask, client?: Anthropic, now = () => Date.now()): Promise<void> {
  const began = now();
  const claimed = await sb.from('jobs').update({ step: 'writing', started_at: new Date(began).toISOString(), message: '' })
    .eq('id', jobId).eq('step', 'queued').eq('kind', 'skit').select('*');
  if (claimed.error || !claimed.data?.length) return;
  const job = claimed.data[0] as Row;
  const videoId = String(job.video_id);
  const usage: Record<string, Usage> = {};
  const finish = (step: 'done' | 'stopped' | 'failed', message: string) =>
    setJob(sb, jobId, { step, message: message.slice(0, 1000), usage, finished_at: new Date().toISOString() });

  try {
    client ??= new Anthropic();
    const ctx = await loadSkit(sb, videoId);
    const why = cantWrite(ctx);
    if (why) return await finish('stopped', why);
    const last = ctx.rounds.at(-1) ?? null;
    const n = (last?.n ?? 0) + 1;
    const ms = BUDGET_MS - (now() - began) - 60000;
    if (ms < 30000) throw new Error('It ran out of time. Try again.');
    const r = await askFn(client, skitSystem(ctx), skitPrompt(ctx), roundSchema, ms);
    usage.round = r.usage;
    if (r.refused) return await finish('stopped', r.refused);
    if (r.out!.stop) return await finish('stopped', r.out!.stop.message);
    const body = buildRound(r.out!, n, ctx.rounds, kindOf(ctx.rounds));
    if (JSON.stringify(body).length > MAX_BODY) throw new Error('The round came back too long to save.');
    // One step in the database: close the last round (only if it is still with the writer) and add this one.
    // The stamp makes sure the round is built on her choices as they are now, not as they were when this started.
    const add = await sb.rpc('add_skit_round', { p_video: videoId, p_prev: last?.id ?? null, p_body: body, p_prev_stamp: (last as (Round & { updated_at?: string }) | null)?.updated_at ?? null });
    if (add.error) {
      if (/not with the writer|round 1 exists|changed since/.test(add.error.message)) throw new TookBack();
      throw new Error(`Couldn't save the round (${add.error.message}).`);
    }
    const cents = Object.values(usage).reduce((a, u) => a + u.cents, 0);
    await setJob(sb, jobId, { options: { ...(job.options as Row), round: n, summary: body.summary } });
    await finish('done', `Round ${n} is ready.${r.out!.note ? ` ${r.out!.note}` : ''} (about ${cents}¢)`);
  } catch (e) {
    const msg = e instanceof TookBack ? 'You changed or took back the round while Riff was writing, so this round was not added. Send it back again for one built on your latest choices.'
      : e instanceof BadRound ? e.message
      : e instanceof Anthropic.APIConnectionTimeoutError || e instanceof Anthropic.APIUserAbortError || (e as Error)?.name === 'TimeoutError' ? 'It ran out of time. Try again.'
      : e instanceof Anthropic.AuthenticationError ? "The server's Anthropic key was refused."
      : e instanceof Anthropic.RateLimitError ? 'Claude is busy right now. Try again in a minute.'
      : e instanceof Anthropic.APIError ? `Claude returned an error (${e.status}). Try again.`
      : (e as Error).message || 'Something went wrong.';
    await finish(e instanceof TookBack ? 'stopped' : 'failed', msg).catch(() => {});
  }
}

export type { Choices };
