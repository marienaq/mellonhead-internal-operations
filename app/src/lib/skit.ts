/* Skit rounds (comedy-writer design §6): the shapes and the pure rules, shared by the page and the backend.
 *
 * A round is the writer's options (`body`, fixed once written) plus her choices on them (`choices`). Her version of
 * a beat is computed from both: what was carried forward, the options and lines she kept, her edits, her own lines,
 * in her order. Settling turns her versions into the video's beats and script. Nothing here calls the network. */

/** A spoken line. `g` marks a placeholder for a line of hers (her ruling, a step out of character): its text stays
 * empty until she writes it, and the writer never fills it. `d`: drafted by the writer. */
export interface SLine { id: string; who: string; t: string; d: boolean; g?: string }
export interface SCast { name: string; straight: boolean; want: string; obstacle: string; talks: string }
/** One way to play a beat. Round 1's options are games: a pitch, a cast and a sample run, with buttons to pick from. */
export interface SOption { id: string; pitch: string; cast: SCast[]; lines: SLine[]; buttons: SLine[] }
/** `kept`: lines carried forward from her earlier choices, verbatim. */
export interface SBeat { id: string; name: string; kept: SLine[]; options: SOption[] }
/** `summary`: two or three lines for the Slack note (no dialogue). */
export interface RoundBody { base: string; cast: SCast[]; beats: SBeat[]; needs: string; note: string; summary?: string }
export type Mark = 'keep' | 'cut';
export type Ask = 'start over' | 'more like this';
export interface Choices {
  /** Keyed by option id or line id. */
  marks?: Record<string, Mark>;
  /** Her own lines, by beat id. */
  mine?: Record<string, SLine[]>;
  /** Her rewrite of a drafted line, by line id. Editing it makes it hers. */
  edits?: Record<string, string>;
  /** By beat id, or 'round' for the whole round. */
  notes?: Record<string, string>;
  /** Her order for a beat's version, by beat id (line ids). */
  order?: Record<string, string[]>;
  /** What an empty send-back meant, asked once. */
  ask?: Ask;
}
export type RoundState = 'with_her' | 'with_writer' | 'settled' | 'closed';
export interface Round { id: string; video_id: string; n: number; made_by: 'writer' | 'her'; state: RoundState; body: RoundBody; choices: Choices; state_at: string; created_at: string }

/** Who "she" is when she speaks as herself, not a character. */
export const HER = 'MQ';
/** Any label for her as herself: "MQ", "Mariena (to camera)", "Me", "You (as yourself)"... Characters have their own names. */
export const isHer = (who: string) => /^(mq|mariena|me|you|her|herself)\b/i.test(who.trim());
/** A video made as a skit: its format or its style says so. */
export const isSkit = (v: { style?: unknown; format?: unknown }) =>
  [v.style, v.format].some(x => String(x ?? '').trim().toLowerCase() === 'skit');

/** Her version of one beat, in order. */
export function versionOf(beat: SBeat, c: Choices): SLine[] {
  const marks = c.marks ?? {}, edits = c.edits ?? {};
  const out: SLine[] = [];
  const add = (l: SLine) => { out.push(edits[l.id] !== undefined && edits[l.id] !== l.t ? { ...l, t: edits[l.id], d: false } : l); };
  for (const l of beat.kept) if (marks[l.id] !== 'cut') add(l);
  for (const o of beat.options) {
    const whole = marks[o.id] === 'keep';
    for (const l of o.lines) if (whole ? marks[l.id] !== 'cut' : marks[l.id] === 'keep') add(l);
    for (const l of o.buttons) if (marks[l.id] === 'keep') add(l);
  }
  for (const l of c.mine?.[beat.id] ?? []) if (l.t.trim()) out.push({ ...l, d: false });
  const order = c.order?.[beat.id];
  if (!order?.length) return out;
  const at = (l: SLine) => { const n = order.indexOf(l.id); return n < 0 ? order.length + out.indexOf(l) : n; };
  return [...out].sort((a, b) => at(a) - at(b));
}

/** Every drafted line she cut, so the next round never brings one back. */
export function cutOf(r: { body: RoundBody; choices: Choices }): SLine[] {
  const marks = r.choices.marks ?? {};
  const out: SLine[] = [];
  for (const b of r.body.beats) {
    for (const l of b.kept) if (marks[l.id] === 'cut') out.push(l);
    for (const o of b.options) {
      const whole = marks[o.id] === 'cut';
      for (const l of [...o.lines, ...o.buttons]) if (marks[l.id] === 'cut' || (whole && marks[l.id] !== 'keep')) out.push(l);
    }
  }
  return out;
}

/** She sent it back with nothing chosen: no marks, no lines, no edits, no notes. */
export function isEmpty(c: Choices): boolean {
  const any = (o?: Record<string, unknown>) => Object.values(o ?? {}).some(v => (Array.isArray(v) ? v.some(l => String((l as SLine).t ?? '').trim()) : String(v ?? '').trim()));
  return !any(c.marks) && !any(c.mine) && !any(c.edits) && !any(c.notes);
}

/** What's still open: beats with options she hasn't kept or cut anything in. */
export function openBeats(r: { body: RoundBody; choices: Choices }): SBeat[] {
  const m = r.choices.marks ?? {};
  return r.body.beats.filter(b => b.options.length && !b.options.some(o => m[o.id] || [...o.lines, ...o.buttons].some(l => m[l.id])));
}

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9 ]+/g, '').replace(/\s+/g, ' ').trim();
/** True if a new line is the same as a cut one (ignoring case and punctuation). */
export const sameLine = (a: string, b: string) => !!norm(a) && norm(a) === norm(b);

/** The video's beats, script and look from her settled round. */
export function settle(r: { body: RoundBody; choices: Choices }) {
  const beats: { t: string; gap?: string; waitingOn?: string }[] = [];
  const script: { t: string; d: boolean; who: string }[] = [];
  for (const b of r.body.beats) {
    const v = versionOf(b, r.choices);
    if (!v.length) continue;
    // Her lines not written yet are her gap ("needs you"), never waitingOn, which means someone else's permission (D46).
    const holes = v.filter(l => l.g && !l.t.trim()).map(l => l.g!);
    beats.push({ t: b.name, ...(holes.length ? { gap: holes.join('; ') } : {}) });
    for (const l of v) if (l.t.trim()) script.push({ t: l.t, d: l.d, who: l.who });
  }
  const cast = r.body.cast.length ? r.body.cast : [];
  const names = [...new Set(script.map(l => l.who).filter(w => !isHer(w)))];
  const straight = cast.find(c => c.straight && names.includes(c.name))?.name;
  const others = names.filter(n => n !== straight);
  const sides = ['left', 'right', 'far left', 'far right'];
  const setup = names.length
    ? `One frame side per character, never crossing: ${[...(straight ? [`${straight} center`] : []), ...others.map((n, k) => `${n} ${sides[k] ?? 'off to the side'}`)].join(', ')}.`
    : '';
  return {
    beats, script,
    look: { setup, outfit: names.length ? `One visual tag per character (${names.join(', ')}).` : '', location: '', props: '', edit: names.length > 1 ? 'Film by character, not in order: every line of one character, then the next.' : '' },
  };
}

/** A short label for an option or line, as she'd say it: "A", "A2", "Ab" (round 1) or "1a", "1a.2". */
export function labelOf(id: string): string { return id.replace(/^r\d+\./, ''); }

/** Who says a script line and what they say. The `who` field wins; otherwise a leading name in capitals
 * ("REPORTER: ...", "MQ (to camera): ...") is the speaker and comes off the text. Nobody named: `who` is ''. */
export function speakerOf(l: { t: string; who?: string }): { who: string; t: string } {
  const t = l.t.trim();
  const m = /^([A-Z][A-Z0-9 .'’&-]*[A-Z0-9])(\s*\([^)]*\))?\s*:\s*/.exec(t);
  if (l.who?.trim()) return { who: l.who.trim(), t: m && norm(m[1]) === norm(l.who) ? t.slice(m[0].length) : t };
  return m ? { who: m[1], t: t.slice(m[0].length) } : { who: '', t };
}

/** The speakers in a script, in the order they first speak. Names that differ only in case are one speaker. */
export function speakersOf(script: { t: string; who?: string }[]): string[] {
  const seen = new Map<string, string>();
  for (const l of script) { const { who, t } = speakerOf(l); if (who && t && !seen.has(norm(who))) seen.set(norm(who), who); }
  return [...seen.values()];
}

/** One speaker's lines, verbatim and without their name, one per paragraph: ready for a teleprompter. */
export function linesFor(script: { t: string; who?: string }[], who: string): string {
  return script.map(speakerOf).filter(l => l.t && norm(l.who) === norm(who)).map(l => l.t).join('\n\n');
}
