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

/* A leading speaker name: "REPORTER: ...", "MQ (to camera): ...". Capitals, or (any case) a name the script already
 * uses as a speaker, so "Anchor:" works once ANCHOR is in the cast, but "Note: ..." isn't read as a speaker. */
// Edit and film cues, not people.
const NOT_SPEAKERS = new Set(['on screen', 'onscreen', 'note', 'notes', 'cue', 'prep', 'broll', 'b roll', 'edit', 'sfx', 'text', 'caption', 'captions', 'emphasis', 'big type', 'cut', 'music', 'scene', 'setup']);
const PREFIX = /^([A-Za-z][A-Za-z0-9 .'’&-]{0,40}?)(\s*\([^)]*\))?\s*:\s*/;
function prefixOf(line: string, known: Set<string>): { who: string; rest: string } | null {
  const m = PREFIX.exec(line);
  if (!m) return null;
  const name = m[1].trim();
  if (NOT_SPEAKERS.has(norm(name))) return null;
  const caps = /^[A-Z][A-Z0-9 .'’&-]*$/.test(name) && /[A-Z]{2}/.test(name);
  return caps || known.has(norm(name)) ? { who: name, rest: line.slice(m[0].length) } : null;
}
const knownOf = (script: { who?: string }[]) => new Set(script.map(l => norm(l.who ?? '')).filter(Boolean));

/** A script as turns: who speaks, and what they say. A name at the start of a text line ("ANCHOR: ...") starts a new
 * turn, so one saved line holding two speakers splits in two; the name in the text wins over the line's `who` tag.
 * A line with no name in its text belongs to its `who`, or to nobody (''). */
export function turnsOf(script: { t: string; who?: string }[]): { who: string; t: string }[] {
  const known = knownOf(script);
  const out: { who: string; t: string }[] = [];
  for (const l of script) {
    let cur: { who: string; t: string[] } | null = null;
    const flush = () => { if (cur) { const t = cur.t.join('\n').trim(); if (t) out.push({ who: cur.who, t }); } };
    for (const line of l.t.split('\n')) {
      const p = prefixOf(line.trim(), known);
      if (p) { flush(); cur = { who: p.who, t: [p.rest] }; }
      else if (cur) cur.t.push(line);
      else cur = { who: l.who?.trim() ?? '', t: [line] };
    }
    flush();
  }
  return out;
}

/** Who says a script line and what they say: its first turn. */
export function speakerOf(l: { t: string; who?: string }): { who: string; t: string } {
  return turnsOf([l])[0] ?? { who: l.who?.trim() ?? '', t: '' };
}

/** The speakers in a script, in the order they first speak. Names that differ only in case are one speaker. */
export function speakersOf(script: { t: string; who?: string }[]): string[] {
  const seen = new Map<string, string>();
  for (const { who } of turnsOf(script)) if (who && !seen.has(norm(who))) seen.set(norm(who), who.toUpperCase() === who ? who : who.toUpperCase());
  return [...seen.values()];
}

/** One speaker's lines, verbatim and without their name, one per paragraph: ready for a teleprompter. */
export function linesFor(script: { t: string; who?: string }[], who: string): string {
  return turnsOf(script).filter(l => norm(l.who) === norm(who)).map(l => l.t).join('\n\n');
}

/* ---------- The script as one text box ----------
 * One paragraph per turn, "NAME: words" for a named speaker, blank lines between. A line an agent left for her to
 * fill shows as "[needs you: ...]" so it survives the round trip. */
const NEEDS = /^\[needs you:\s*([\s\S]*)\]$/;
function lineText(l: ScriptText): string {
  if (!l.t.trim()) return l.g ? `[needs you: ${l.g}]` : '';
  const t = l.t.trim();
  const who = l.who?.trim();
  return who && !prefixOf(t.split('\n')[0], knownOf([l])) ? `${who.toUpperCase()}: ${t}` : t;
}
type ScriptText = { t: string; d: boolean; g?: string; who?: string };

/** The whole script as the text she edits. */
export function scriptToText(script: ScriptText[]): string {
  return script.map(lineText).filter(Boolean).join('\n\n');
}

/** Her edited text back into script lines: each paragraph splits at speaker names, one line per turn. A line that
 * reads exactly as before keeps its drafted mark and its "needs you"; anything she changed or wrote is hers. */
export function textToScript(text: string, prev: ScriptText[]): ScriptText[] {
  const before = new Map<string, ScriptText>();
  for (const l of prev) { const k = lineText(l); if (k && !before.has(k)) before.set(k, l); }
  const known = knownOf(prev);
  const out: ScriptText[] = [];
  for (const para of text.split(/\n\s*\n/)) {
    const p = para.trim();
    if (!p) continue;
    const need = NEEDS.exec(p);
    if (need) { out.push({ t: '', d: before.get(p)?.d ?? false, g: need[1].trim() }); continue; }
    // Split at a line that starts with a speaker's name.
    const chunks: string[][] = [];
    for (const line of p.split('\n')) {
      const pre = prefixOf(line.trim(), known);
      if (pre) known.add(norm(pre.who));
      if (pre || !chunks.length) chunks.push([line]); else chunks[chunks.length - 1].push(line);
    }
    for (const c of chunks) {
      const t = c.join('\n').trim();
      const pre = prefixOf(t, known);
      const old = before.get(t);
      out.push({ t, d: old?.d ?? false, ...(old?.g ? { g: old.g } : {}), ...(pre ? { who: pre.who.toUpperCase() } : {}) });
    }
  }
  return out;
}

/** The whole script for a teleprompter: every turn, names kept, one per paragraph; "needs you" lines left out. */
export function teleprompterText(script: { t: string; who?: string }[]): string {
  return turnsOf(script).map(l => l.who ? `${l.who.toUpperCase()}: ${l.t}` : l.t).join('\n\n');
}
