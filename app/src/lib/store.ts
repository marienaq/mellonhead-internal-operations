/* One small store: the data (saved in this browser) plus screen state (not saved).
 * Every change clones the data, so undo is "put the old copy back". No database yet (stage E). */
import { useSyncExternalStore } from 'react';
import { DEFAULT_CHANNELS, type Data, type Idea, type Video } from './types';
import { seed } from './seed';
import { today } from './dates';
import { loadWithStamps, makeSyncer, remoteEnabled } from './remote';

const KEY = 'mh-content-planner-v3';

export type SheetState =
  | { kind: 'field'; id: string; k: string }
  | { kind: 'text'; id: string; k: string }
  | { kind: 'reject'; id: string }
  /** A video's dates. work: the work date. post: the planned post date. schedule: edited, posting on a date. posted: went live. */
  | { kind: 'date'; id: string; mode: 'work' | 'post' | 'schedule' | 'posted' }
  | { kind: 'own'; id: string }
  | { kind: 'chat'; id: string }
  | { kind: 'links'; id: string }
  | { kind: 'addVideo'; id: string }
  | { kind: 'add' }
  | { kind: 'reset' };

export interface Ui {
  /** An idea status, or 'videos': the proposed videos. */
  ideasTab: 'proposed' | 'accepted' | 'rejected' | 'videos';
  backTo: 'ideas' | 'film';
  /** The video shown on each idea's page, by idea id. */
  videoOf: Record<string, string>;
  /** The work date Film shows; null: today. */
  filmDay: string | null;
  focus: number;
  scriptOpen: Record<string, boolean>;
  openVersion: number | null;
  editing: string | null;
  adding: string | null;
  retiredOpen: Record<string, boolean>;
  sheet: SheetState | null;
  toast: { msg: string; undo: Data | null; id: number } | null;
  flash: string | null;
}

/** Scheduled videos publish on their own once the post date passes. */
function autoPublish(d: Data) {
  const t = today();
  d.videos.forEach(v => { if (v.status === 'scheduled' && v.postDate && v.postDate <= t) v.status = 'published'; });
  return d;
}

function load(): Data {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const d = JSON.parse(raw) as Data;
      if (d && d.schema === 3 && Array.isArray(d.ideas) && Array.isArray(d.videos)) {
        d.opts.channel ??= [...DEFAULT_CHANNELS]; d.retired.channel ??= [];
        return autoPublish(d);
      }
    }
  } catch { /* fall through to seed */ }
  return autoPublish(seed());
}
/* Two modes. Local (no Supabase settings): the prototype on seed data in this browser.
 * Remote: everything loads from Supabase after sign-in and each change is saved there. */
export type Mode = 'local' | 'signedOut' | 'loading' | 'ready' | 'error';
let mode: Mode = remoteEnabled ? 'loading' : 'local';
let modeError = '';
let syncer: ReturnType<typeof makeSyncer> | null = null;

function save(d: Data) {
  if (mode === 'local') { try { localStorage.setItem(KEY, JSON.stringify(d)); } catch { /* private mode: keeps working, just won't survive a reload */ } }
  else if (mode === 'ready' && syncer) syncer.queue(d);
}

let data: Data = remoteEnabled ? seed() : load();
let ui: Ui = {
  ideasTab: 'proposed', backTo: 'ideas', videoOf: {},
  filmDay: null, focus: 0, scriptOpen: {}, openVersion: null, editing: null, adding: null,
  retiredOpen: {}, sheet: null, toast: null, flash: null,
};
let snap: { data: Data; ui: Ui; mode: Mode; modeError: string } = { data, ui, mode, modeError };
const listeners = new Set<() => void>();
const emit = () => { snap = { data, ui, mode, modeError }; listeners.forEach(l => l()); };
const subscribe = (l: () => void) => { listeners.add(l); return () => listeners.delete(l); };

export function useStore() { return useSyncExternalStore(subscribe, () => snap); }
export const getData = () => data;
export const getUi = () => ui;

let toastTimer: ReturnType<typeof setTimeout> | undefined;
export function toast(msg: string, undo: Data | null = null) {
  clearTimeout(toastTimer);
  ui = { ...ui, toast: { msg, undo, id: Date.now() } };
  emit();
  toastTimer = setTimeout(() => { ui = { ...ui, toast: null }; emit(); }, undo ? 6000 : 2800);
}

/** Change the data. `msg` shows a toast; `undoable` adds Undo that restores the data as it was. */
export function update(fn: (d: Data) => void, msg?: string, undoable = false) {
  const prev = data;
  const next = structuredClone(data);
  fn(next);
  data = autoPublish(next);
  save(data);
  if (msg) toast(msg, undoable ? prev : null); else emit();
}
/** Change the data without saving a toast or history: used while dragging. */
/** Resolves true once every local change has reached the database (false if it hasn't within `ms`). */
export async function whenSaved(ms = 20000): Promise<boolean> {
  if (mode === 'local' || !syncer) return true;
  const end = Date.now() + ms;
  // The syncer folds changes for 400ms before it starts; give it that long to pick this one up.
  await new Promise(r => setTimeout(r, 450));
  while (!syncer.idle()) { if (Date.now() > end) return false; await new Promise(r => setTimeout(r, 200)); }
  return true;
}
export function updateQuiet(fn: (d: Data) => void) { const next = structuredClone(data); fn(next); data = next; save(data); emit(); }
export function restore(d: Data) { data = d; save(data); ui = { ...ui, toast: null }; emit(); }

export function setUi(p: Partial<Ui>) { ui = { ...ui, ...p }; emit(); }
export function openSheet(s: SheetState) { setUi({ sheet: s }); }
export function closeSheet() { setUi({ sheet: null }); }

export function setMode(m: Mode, err = '') { mode = m; modeError = err; emit(); }

/** After sign-in: load from Supabase, publish anything whose date has passed, then save changes as they happen. */
export async function startRemote() {
  setMode('loading');
  try {
    const { data: loaded, stamps } = await loadWithStamps();
    const baseline = structuredClone(loaded); // what's in the database now
    data = autoPublish(loaded);
    syncer = makeSyncer(baseline, stamps, {
      // The saved list from the database, plus versions made here that aren't saved yet.
      onVersions: v => { data = { ...data, versions: [...data.versions.filter(x => x.key && !syncer!.versionSaved(x.key)), ...v] }; emit(); },
      onError: msg => toast(`Couldn't save to Supabase: ${msg}. Your change is kept here and will try again.`),
      // Shown after the reload it triggers, so the refresh doesn't replace it; it outranks the plain "updated" note.
      onRefused: msg => { refreshNote = `${msg}.${refreshNote && !refreshNote.startsWith('Updated') ? ' ' + refreshNote : ''}`; },
      onConflict: clash => {
        if (clash) refreshNote = refreshNote && !refreshNote.startsWith('Updated') ? `${refreshNote} ${clash}: your change replaced one made somewhere else.` : `${clash}: your change replaced one made somewhere else.`;
        else if (!refreshNote) refreshNote = 'Updated with changes made somewhere else.'; // never hide a clash message
        void refresh();
      },
      onRenumberTake: (from, to) => {
        data = structuredClone(data);
        if (data.takes[to]) { // she added another take with this number while the save ran: move hers up first
          const free = Math.max(to, ...Object.keys(data.takes).map(Number)) + 1;
          data.takes[free] = data.takes[to];
          data.ideas.forEach(i => { if (i.take === to) i.take = free; });
        }
        if (data.takes[from]) { data.takes[to] = data.takes[from]; delete data.takes[from]; }
        data.ideas.forEach(i => { if (i.take === from) i.take = to; });
        refreshNote = `Take #${from} was already used elsewhere, so yours is saved as #${to}.`;
        emit(); save(data);
      },
    });
    setMode('ready');
    syncer.queue(data); // saves anything autoPublish moved; a no-op otherwise
  } catch (e) { setMode('error', e instanceof Error ? e.message : String(e)); }
}

let refreshNote = '';
let refreshing = false;
let retryQueued = false; // one waiting retry at a time, however many ticks ask
/** Pick up changes made elsewhere (phone, laptop, agents). Only when nothing is waiting to save, failed to
 * save, or changed while it loaded, so it never replaces an edit that hasn't reached the database.
 * Undo is dropped: it would restore stale rows. */
export async function refresh(): Promise<void> {
  if (mode !== 'ready' || !syncer || refreshing) return;
  if (!syncer.idle()) { if (!retryQueued) { retryQueued = true; setTimeout(() => { retryQueued = false; void refresh(); }, 1000); } return; }
  refreshing = true;
  const seq = syncer.seq();
  try {
    const { data: fresh, stamps } = await loadWithStamps();
    if (!syncer.idle() || syncer.seq() !== seq) { if (!retryQueued) { retryQueued = true; setTimeout(() => { retryQueued = false; void refresh(); }, 1000); } return; } // changed during the load: try again after it saves
    syncer.rebase(structuredClone(fresh), stamps);
    data = autoPublish(fresh);
    if (refreshNote) { const n = refreshNote; refreshNote = ''; ui = { ...ui, toast: null }; toast(n); }
    else { if (ui.toast?.undo) ui = { ...ui, toast: null }; emit(); }
    syncer.queue(data);
  } catch { /* offline or signed out: the next refresh tries again */ }
  finally { refreshing = false; }
}

export function resetToSeed() {
  if (mode !== 'local') return;
  const prev = data;
  data = autoPublish(seed());
  save(data);
  ui = { ...ui, videoOf: {}, focus: 0, scriptOpen: {}, sheet: null };
  toast('Back to the seed data.', prev);
}

export const findIdea = (d: Data, id: string): Idea | undefined => d.ideas.find(i => i.id === id);
export const findVideo = (d: Data, id: string): Video | undefined => d.videos.find(v => v.id === id);
/** An idea's live videos, oldest first. Cancelled ones last. */
export const videosOf = (d: Data, ideaId: string): Video[] =>
  d.videos.filter(v => v.ideaId === ideaId).sort((a, b) => Number(a.status === 'cancelled') - Number(b.status === 'cancelled') || (a.added ?? 0) - (b.added ?? 0));
