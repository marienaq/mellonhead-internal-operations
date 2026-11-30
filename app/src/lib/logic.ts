import type { Data, Idea, IdeaStatus, OptKey, Status, Video } from './types';
import { md, today, wmd } from './dates';
import { findIdea, findVideo, toast, update } from './store';

export const cap = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : s);
/** A video's steps, in order. Cancelled sits beside them. */
export const FLOW: Status[] = ['proposed', 'backlog', 'on deck', 'in progress', 'scheduled', 'published'];
export const PERSONAS: import('./types').Persona[] = ['Dawn', 'Alex', 'Paloma'];
const PERSONA_DEFAULT: Record<import('./types').Persona, string> = { Dawn: 'wants it good for people', Alex: 'wants the how', Paloma: 'wants the plot' };
/** What each gut-check person wants, from Config (foundation.md), until a config version carries it. */
export const personaWants = (d: Data, p: import('./types').Persona) => d.config.personas?.[p] || PERSONA_DEFAULT[p];
export const DEFAULT_TIPS = { Dawn: 'Say who it helps, early.', Alex: 'Give one step they can try Monday.', Paloma: 'Open on the moment, not the lesson.' };

export const pillarColor = (d: Data, n: string) => d.pillars.find(p => p.name === n)?.color || 'var(--line)';
export const isRetired = (d: Data, k: string, v: string) => (d.retired[k as OptKey] || []).includes(v);
export const takeShort = (d: Data, n: number | null) => (n && d.takes[n] ? d.takes[n].short : '');

/* ---------- Readiness light: a simple rule (D31) ----------
 * Green: her take in her words plus a story or source. Yellow: one of those. Red: neither.
 * A beat waiting on someone else is not her gap (D46). */
export type Level = 'green' | 'yellow' | 'red';
export function readiness(i: Idea): { level: Level; missing: string[]; summary: string } {
  const take = !!i.take && !i.drafted.includes('take');
  const storyOrSource = !!i.story || !!i.sourceLink;
  const missing: string[] = [];
  if (!take) missing.push(i.take ? 'Needs your take, in your words (the one here is drafted)' : 'Needs your take');
  if (!storyOrSource) missing.push('Needs a story or a source');
  const level: Level = take && storyOrSource ? 'green' : take || storyOrSource ? 'yellow' : 'red';
  const summary = level === 'green' ? `Your take and ${i.story ? 'a story' : 'a source'}` : missing[0].replace(/ \(.*\)$/, '');
  return { level, missing, summary };
}
export const LEVEL_TEXT: Record<Level, string> = {
  green: 'Green: your take and a story or source',
  yellow: 'Yellow: one of the two from you',
  red: 'Red: mostly drafted, not much from you yet',
};
export const gapsOf = (v: Video) => v.beats.map((b, n) => ({ n: n + 1, gap: b.gap })).filter(g => g.gap);
export const waitsOf = (v: Video) => v.beats.map((b, n) => ({ n: n + 1, who: b.waitingOn })).filter(g => g.who);

/* ---------- Series ---------- */
/** A video that's decided not to be in a series. series can't be null in the database ('' means not decided yet). */
export const NO_SERIES = 'none';
export const inSeries = (v: Video) => !!v.series && v.series !== NO_SERIES;

/** Jessi Jean's 3-2-1 weekly mix (foundation.md). A week aims for 3 authority, 2 storyline, 1 personality, 1 follow the signal. */
export const TYPE_HELP: Record<string, string> = {
  authority: 'You teach or advise: what to do, how it works, what you would do. Builds trust in what you know.',
  storyline: 'Part of an ongoing story people follow: a series, what you are building, what happened next. Brings people back.',
  personality: 'Shows who you are: opinions, humor, life outside work. Makes people like you, not just learn from you.',
  'follow the signal': 'More of what already landed: a follow-up or new angle on a video that got comments, saves or shares.',
};

/* ---------- Mix targets (Config). Nothing counts them on screen until the new pick-next algorithm (D60, D69). ---------- */
export const LOCK: Record<string, 'min' | 'max'> = { 'style.each': 'min', 'style.others': 'min', 'style.series': 'max', 'hh.gap': 'min', 'feeling.each': 'min', 'difficulty.5': 'min' };
export const TARGET_LABEL: Record<string, string> = {
  'type.authority': 'Authority', 'type.storyline': 'Storyline', 'type.personality': 'Personality', 'type.follow the signal': 'Follow the signal',
  'pillar.Value': 'Value', 'pillar.Messy': 'Messy', 'pillar.Building': 'Building', 'pillar.Perspective': 'Perspective', 'pillar.Grounded': 'Grounded',
  'style.each': 'Any one style', 'style.others': "Other people's stories", 'style.series': 'Running series episodes',
  'hh.gap': 'Gap between harm and help', 'feeling.each': 'Any one feeling',
  'format.talking to camera': 'Talking to camera', 'format.skit': 'Skits', 'difficulty.5': 'Videos rated 5 (dread it)', 'funnel.bottom': 'Bottom of the funnel (lead, purchase)',
};
export const targetLabel = (k: string) => TARGET_LABEL[k] ?? cap(k.split('.').slice(1).join('.'));

/* ---------- Format, action and difficulty (#60) ---------- */
/** Funnel stage from the action she hopes the viewer takes (Jessi Jean's workbook; MQ 2026-11-28). Derived, never stored. */
export const FUNNEL: Record<string, 'top' | 'middle' | 'bottom'> = { view: 'top', share: 'top', follow: 'middle', 'save or comment': 'middle', lead: 'bottom', purchase: 'bottom' };
export const funnelOf = (v: Video) => FUNNEL[v.action] ?? null;
export const difficultyOf = (d: Data, v: Video): number | null => d.difficulty[v.format] ?? null;
export const DIFFICULTY_TEXT: Record<number, string> = { 1: 'could do it half asleep', 2: 'easy', 3: 'takes some doing', 4: 'hard', 5: 'dread it' };

/* ---------- Versions (Config history) ---------- */
export function addVersion(d: Data, label: string, change: { field: string; from: string; to: string }) {
  // Every change is its own version: saved versions are history and never edited.
  const top = d.versions[0];
  d.versions.unshift({ n: (top?.n ?? 0) + 1, date: today(), label, changes: [change], key: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}` });
  return d.versions[0].n;
}

/* ---------- Takes ---------- */
export function addTake(d: Data, text: string, pillar = '') {
  const n = nextTakeNumber(d); // the database renumbers it if another place took this number first
  const words = text.split(/\s+/);
  const short = words.slice(0, 6).join(' ').replace(/[.,;:!?]+$/, '').toLowerCase();
  d.takes[n] = { short: words.length > 6 ? short + '...' : short, text, pillar, onCamera: 'ready' };
  return n;
}
export const nextTakeNumber = (d: Data) => Math.max(0, ...Object.keys(d.takes).map(Number)) + 1;
/** A new story in her words, saved to the story bank. Blinded until she says otherwise (client stories stay
 * blinded). The key gets a short suffix so it can't land on an archived story that already has that name. */
export function addStory(d: Data, title: string, pillar = ''): string {
  const slug = title.normalize('NFKD').replace(/[^\x00-\x7f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40).replace(/-+$/, '') || 'story';
  let key = `${slug}-${Date.now().toString(36).slice(-4)}`;
  while (d.stories[key]) key = `${slug}-${Math.random().toString(36).slice(2, 6)}`;
  d.stories[key] = { title, pillar, known: '', missing: '', onCamera: 'blinded' };
  return key;
}

/* ---------- Fields: on the idea or on the video ---------- */
/** Fields that live on the video. Everything else in LABEL lives on the idea. */
export const VIDEO_KEYS = new Set(['type', 'style', 'format', 'voice', 'feeling', 'action', 'series', 'channels', 'innerWorld', 'label']);
/** Changing these sets re-hook needed. take and summary are the idea's: every video of it not yet filmed. */
export const REHOOK: Record<string, string> = { feeling: 'feeling', take: 'take', summary: 'angle', style: 'content style', format: 'format' };
export const LABEL: Record<string, string> = { pillar: 'Pillar', type: 'Type', feeling: 'Feeling', style: 'Content style', format: 'Format', voice: 'Voice', harmHelp: 'Harm, help or neutral', action: 'Action', take: 'Take', story: 'Story', series: 'Series', safety: 'Client safety', summary: 'The angle', channels: 'Channels', innerWorld: 'Inner world', label: 'Label' };
export const LOOK: [keyof Video['look'], string][] = [['setup', 'Setup'], ['outfit', 'Outfit'], ['location', 'Location'], ['props', 'Props'], ['edit', 'Edit notes']];
/** The action as it reads in the pitch: "ends with ...". */
export const ACTION_PHRASE: Record<string, string> = { view: 'an ask to watch (top of funnel)', share: 'an ask to share (top)', follow: 'a follow ask (middle)', 'save or comment': 'an ask to save or comment (middle)', lead: 'a lead ask (bottom)', purchase: 'a purchase ask (bottom)' };
/** What a video is called: its label, or its format, or "video n". */
export const videoName = (d: Data, v: Video) => v.label || v.format || `video ${d.videos.filter(x => x.ideaId === v.ideaId).indexOf(v) + 1}`;

export function nextEp(d: Data, name: string, self: Video) {
  const eps = d.videos.filter(x => x.series === name && x.id !== self.id).map(x => x.ep || 0);
  return (eps.length ? Math.max(...eps) : 0) + 1;
}

/** Set one field. `id` is the video's id for a video field (VIDEO_KEYS, look.*), the idea's otherwise. */
export function setField(id: string, k: string, v: string) {
  let msg = 'Saved.';
  update(d => {
    const onVideo = VIDEO_KEYS.has(k) || k.startsWith('look.');
    const obj = (onVideo ? findVideo(d, id) : findIdea(d, id))!; let from: unknown;
    const rec = obj as unknown as Record<string, unknown>;
    if (k.startsWith('look.')) { const vid = obj as Video; const lk = k.slice(5) as keyof Video['look']; from = vid.look[lk]; vid.look[lk] = v; }
    else if (k === 'take') { const i = obj as Idea; from = i.take; i.take = v ? Number(v) : null; }
    else if (k === 'story') { const i = obj as Idea; from = i.story ?? (i.noStory ? '' : '(not picked)'); i.story = v || null; i.noStory = !v; }
    else if (k === 'series') { const vid = obj as Video; from = vid.series; vid.series = v; vid.ep = v && v !== NO_SERIES ? (from === v ? vid.ep : nextEp(d, v, vid)) : null; }
    else { from = rec[k]; rec[k] = v; }
    const wasDrafted = obj.drafted.includes(k);
    obj.drafted = obj.drafted.filter(x => x !== k);
    const changed = String(from ?? '') !== String(v ?? '');
    // Re-hook: a video field marks that video; the idea's take or angle marks every video of it not filmed yet.
    // Made, scheduled, published or cancelled videos are past hooking: only ones still to make are marked.
    const toMake = (x: Video) => !x.filmed && ['proposed', 'backlog', 'on deck'].includes(x.status);
    const hooked = !changed || !REHOOK[k] ? [] : onVideo ? [obj as Video] : d.videos.filter(x => x.ideaId === id && toMake(x));
    const marked = hooked.filter(x => x.hooks.length);
    if (marked.length) {
      const show = (x: unknown) => (k === 'take' ? (x ? '#' + x : '') : k === 'summary' ? '' : String(x ?? ''));
      for (const x of marked) x.rehook = { field: k, from: k === 'summary' ? 'the earlier wording' : show(from), to: k === 'summary' ? 'your new wording' : show(v) };
      msg = `${cap(REHOOK[k])} changed. Re-hook needed${marked.length > 1 ? ` on ${marked.length} videos` : ''}.`;
    } else if (changed) msg = k.startsWith('look.') ? 'Saved. Hooks unchanged.' : 'Saved.';
    else msg = wasDrafted ? 'Confirmed.' : 'No change.';
  }, undefined);
  toast(msg);
}

/** An idea's status: proposed, accepted, rejected. Rejecting keeps her note and cancels its videos that aren't
 * published (as rejecting from Slack does); Undo brings them back. */
export function moveIdea(id: string, to: IdeaStatus, note?: string) {
  let n = 0;
  update(d => {
    const i = findIdea(d, id)!; i.status = to; if (note !== undefined) i.rejectNote = note;
    if (to === 'rejected') for (const v of d.videos) if (v.ideaId === id && !['published', 'cancelled'].includes(v.status)) { v.status = 'cancelled'; n++; }
  }, to === 'rejected' ? `Rejected. Your note is saved.${n ? ` ${n} video${n > 1 ? 's' : ''} cancelled.` : ''}` : to === 'proposed' ? 'Back to New.' : 'Accepted.', true);
}

/** A video's status. A work date makes it on deck (D67); backlog and proposed have none. */
export function moveVideo(id: string, to: Status) {
  const msg: Partial<Record<Status, string>> = { proposed: 'Back to proposed.', backlog: 'Moved to backlog.', 'in progress': 'In progress.', cancelled: 'Cancelled. It stays on the idea, crossed out.' };
  update(d => {
    const v = findVideo(d, id)!;
    v.status = to;
    if (to === 'proposed' || to === 'backlog') v.workDate = null;
    // Saying yes to a video says yes to its idea.
    const i = findIdea(d, v.ideaId);
    if (i && i.status === 'proposed' && to !== 'proposed' && to !== 'cancelled') i.status = 'accepted';
  }, msg[to] || 'Saved.', true);
}

/** Set a video's work date or planned post date. The other fills in with the same day when it's blank, so for now
 * she only sets one. A work date puts a proposed or backlog video on deck. */
export function setDate(id: string, which: 'work' | 'post', day: string | null) {
  update(d => {
    const v = findVideo(d, id)!;
    if (which === 'work') { v.workDate = day; if (day && !v.postDate) v.postDate = day; if (day && (v.status === 'proposed' || v.status === 'backlog')) v.status = 'on deck'; }
    else { v.postDate = day; if (day && !v.workDate && ['proposed', 'backlog', 'on deck'].includes(v.status)) { v.workDate = day; if (v.status !== 'on deck') v.status = 'on deck'; } }
    if (!day && which === 'work' && v.status === 'on deck') v.status = 'backlog';
    const i = findIdea(d, v.ideaId); if (i && i.status === 'proposed' && v.status === 'on deck') i.status = 'accepted';
  }, day ? `${which === 'work' ? 'Work date' : 'Planned post date'} ${wmd(day)}.` : `${which === 'work' ? 'Work date' : 'Post date'} cleared.`, true);
}

/** A new video for an idea, in the format she picked. Orca drafts the rest. */
export function addVideo(d: Data, ideaId: string, format: string): Video {
  // Never a count: archived videos aren't loaded, and two devices adding at once would pick the same number.
  // A short time-based suffix can't land on an existing row (migrated ones are <idea>-1; mh content numbers its own).
  const taken = new Set(d.videos.map(v => v.id));
  let id = `${ideaId}-${Date.now().toString(36)}`;
  while (taken.has(id)) id = `${ideaId}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;
  const i = findIdea(d, ideaId);
  const v: Video = {
    id, ideaId, label: '', status: 'backlog', workDate: null, postDate: null, filmOrder: null,
    format, action: '', type: '', style: format === 'skit' ? 'skit' : '', voice: 'Mariena', feeling: '', series: '', ep: null,
    channels: ['TikTok'], innerWorld: [], hooks: [], chosen: null, rehook: null, beats: [], gut: {}, tips: null,
    script: [], prep: [], slate: '', look: { setup: '', outfit: '', location: '', props: '', edit: '' }, filmed: false, drafted: [], added: Date.now(),
  };
  d.videos.push(v);
  if (i && i.status === 'proposed') i.status = 'accepted';
  return v;
}

/* ---------- Film: one work day, one video at a time ---------- */
export const GENERAL_PREP = ['Charge the mic and the phone', 'Clear the desk, camera left', 'Phone on do not disturb'];
/** The videos to make on a day, in her order, then grouped by outfit and setup so she changes as little as possible. */
export function videosOn(d: Data, day: string): Video[] {
  const key = (v: Video) => `${v.look.outfit || '~'}|${v.look.setup || '~'}|${v.look.location || '~'}`;
  return d.videos.filter(v => v.workDate === day && v.status !== 'cancelled')
    .sort((a, b) => (a.filmOrder ?? 1e9) - (b.filmOrder ?? 1e9) || key(a).localeCompare(key(b)) || (a.added ?? 0) - (b.added ?? 0));
}
/** Work dates with something on them, from today on, soonest first. */
export function workDays(d: Data): string[] {
  const t = today();
  return [...new Set(d.videos.filter(v => v.workDate && v.workDate >= t && v.status !== 'cancelled').map(v => v.workDate!))].sort();
}
export const dayLabel = (day: string) => (day === today() ? `Today, ${md(day)}` : wmd(day));
