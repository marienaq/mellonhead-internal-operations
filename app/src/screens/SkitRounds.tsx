/* Skit rounds with Riff (comedy-writer design §6). Riff offers several ways to play each beat; she keeps, cuts,
 * combines, edits and adds her own, then sends it back for another round or says it's settled. Rounds live in
 * content.skit_rounds; her choices save as she makes them. Riff's rounds are written by the app's backend
 * (netlify/functions/skit-*), which the page watches like "Make hooks and storyboard". */
import { useCallback, useEffect, useRef, useState } from 'react';
import type { Video } from '../lib/types';
import { findVideo, toast, update, whenSaved } from '../lib/store';
import { remoteEnabled, sb } from '../lib/remote';
import {
  HER, isEmpty, isHer, labelOf, openBeats, settle, versionOf, type Ask, type Choices, type Mark, type Round, type SBeat, type SLine, type SOption,
} from '../lib/skit';

type Job = { step: string; message: string; updated_at: string; started_at: string | null; created_at: string; options: { summary?: string } };
const LIVE = ['queued', 'writing'];
const STALE_MS = 16 * 60 * 1000;
const isLive = (j: Job | null) => !!j && LIVE.includes(j.step) && Date.now() - Date.parse(j.updated_at) < STALE_MS;
const mmss = (ms: number) => { const s = Math.max(0, Math.round(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
const STATE_TEXT: Record<Round['state'], string> = { with_her: 'with you', with_writer: 'with Riff', settled: 'settled', closed: 'closed' };
const newId = () => `m.${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

export function SkitRounds({ i, focus }: { i: Video; focus?: boolean }) {
  const [rounds, setRounds] = useState<Round[] | null>(null);
  const [job, setJob] = useState<Job | null>(null);
  const [busy, setBusy] = useState(false);
  const [asking, setAsking] = useState(false); // the empty send-back question
  const [confirmSettle, setConfirmSettle] = useState(false);
  const [, setTick] = useState(0);
  const stamp = useRef(''); // updated_at of the open round as last read or written
  const pending = useRef<{ id: string; c: Choices } | null>(null);
  const saveTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const saving = useRef<Promise<boolean>>(Promise.resolve(true)); // saves run one at a time, in order
  const ref = useRef<HTMLElement>(null);

  const load = useCallback(async () => {
    if (!sb) return;
    const [r, j] = await Promise.all([
      sb.from('skit_rounds').select('*').eq('video_id', i.id).eq('archived', false).order('n', { ascending: true }),
      sb.from('jobs').select('step, message, updated_at, started_at, created_at, options').eq('video_id', i.id).eq('kind', 'skit').order('created_at', { ascending: false }).limit(1),
    ]);
    if (r.error || j.error) return false;
    if (!pending.current) { // never overwrite a choice that hasn't saved yet
      const rs = r.data as (Round & { updated_at: string })[];
      setRounds(rs);
      stamp.current = rs.at(-1)?.updated_at ?? '';
    }
    setJob((j.data?.[0] as Job | undefined) ?? null);
    return true;
  }, [i.id]);

  // Watch while Riff writes; otherwise read once.
  const last = rounds?.at(-1) ?? null;
  const live = isLive(job);
  const waiting = last?.state === 'with_writer';
  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    if (!live && !waiting) return;
    const t = setInterval(() => { void load(); }, live ? 3000 : 10000);
    const c = setInterval(() => setTick(n => n + 1), 1000);
    return () => { clearInterval(t); clearInterval(c); };
  }, [live, waiting, load]);
  // From a Slack link: open on the first beat still waiting on her, or the section.
  useEffect(() => {
    if (!focus || !rounds) return;
    (ref.current?.querySelector('.beat-round[data-open="true"]') ?? ref.current)?.scrollIntoView({ block: 'start' });
  }, [focus, rounds !== null]); // eslint-disable-line react-hooks/exhaustive-deps

  /* ---------- Her choices: change locally, save shortly after ---------- */
  /** Save her latest choices. Saves queue up one behind another, so two never race with the same stamp. Her choices
   * here are the newest she made: if the row's stamp moved (another tab saved), they are written on top, as long as
   * the round is still with her. */
  function flush(): Promise<boolean> {
    clearTimeout(saveTimer.current);
    saving.current = saving.current.then(async () => {
      const p = pending.current;
      if (!p || !sb) return true;
      for (let attempt = 0; attempt < 3; attempt++) {
        const { data, error } = await sb.from('skit_rounds').update({ choices: p.c }).eq('id', p.id).eq('state', 'with_her').eq('updated_at', stamp.current).select('updated_at');
        if (!error && data?.length) {
          stamp.current = (data[0] as { updated_at: string }).updated_at;
          if (pending.current === p) pending.current = null; // a newer change has its own save queued
          return true;
        }
        const now = await sb.from('skit_rounds').select('state, updated_at').eq('id', p.id).maybeSingle();
        const row = now.data as { state: string; updated_at: string } | null;
        if (now.error) break; // offline: keep the change and try again on the next one
        if (!row || row.state !== 'with_her') { pending.current = null; toast("The round moved on (sent back or settled elsewhere), so your last change didn't save."); await load(); return false; }
        stamp.current = row.updated_at;
      }
      toast("Couldn't save your last change. It will try again with your next one.");
      return false;
    });
    return saving.current;
  }
  // Leaving the page, switching apps or locking the phone: save now, not in 700ms.
  useEffect(() => {
    const now = () => { if (pending.current) void flush(); };
    const onHide = () => { if (document.visibilityState === 'hidden') now(); };
    document.addEventListener('visibilitychange', onHide);
    window.addEventListener('pagehide', now);
    return () => { document.removeEventListener('visibilitychange', onHide); window.removeEventListener('pagehide', now); now(); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  function choose(fn: (c: Choices) => Choices) {
    if (!last || last.state !== 'with_her') return;
    const c = fn(structuredClone(last.choices ?? {}));
    setRounds(rs => rs!.map(r => (r.id === last.id ? { ...r, choices: c } : r)));
    pending.current = { id: last.id, c };
    clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(() => { void flush(); }, 700);
  }

  /* ---------- Asking Riff ---------- */
  async function startRiff() {
    setBusy(true);
    try {
      const { data } = await sb!.auth.refreshSession();
      const token = data.session?.access_token;
      if (!token) { toast('Sign in again first.'); return; }
      const res = await fetch('/api/skit', { method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: JSON.stringify({ videoId: i.id }) });
      const body = await res.json().catch(() => ({})) as { error?: string };
      if (!res.ok) toast(body.error || "Couldn't start it.");
    } catch { toast("Couldn't reach the server."); }
    finally { setBusy(false); await load(); }
  }
  async function moveTo(state: Round['state'], from: Round['state']): Promise<boolean> {
    if (!last || !(await flush())) return false;
    const { data, error } = await sb!.from('skit_rounds').update({ state }).eq('id', last.id).eq('state', from).select('updated_at');
    if (error || !data?.length) { toast("Couldn't change the round. It reloaded."); await load(); return false; }
    stamp.current = (data[0] as { updated_at: string }).updated_at;
    return true;
  }
  async function sendBack(ask?: Ask) {
    if (!last) return;
    if (isEmpty(last.choices) && !ask) { setAsking(true); return; }
    setAsking(false); setBusy(true);
    if (ask) { choose(c => ({ ...c, ask })); }
    if (await moveTo('with_writer', 'with_her')) await startRiff();
    setBusy(false); await load();
  }
  async function takeBack() { setBusy(true); await moveTo('with_her', 'with_writer'); setBusy(false); await load(); }
  async function doSettle() {
    if (!last) return;
    setConfirmSettle(false); setBusy(true);
    const s = settle(last);
    if (!s.script.length) { toast('Nothing is kept yet. Keep some lines first.'); setBusy(false); return; }
    if (!(await flush())) { setBusy(false); return; }
    // The script first, and only once it has reached the database does the round say settled: a closed tab or a
    // lost signal in between leaves the round with her, never "settled" with no script.
    update(dd => {
      const x = findVideo(dd, i.id)!;
      x.beats = s.beats; x.script = s.script;
      // Look: only fills what's empty, marked drafted; what she wrote stays hers.
      for (const k of ['setup', 'outfit', 'edit'] as const) if (!x.look[k].trim() && s.look[k]) { x.look[k] = s.look[k]; if (!x.drafted.includes(`look.${k}`)) x.drafted.push(`look.${k}`); }
    });
    if (!(await whenSaved())) { toast("Your version is in, but it hasn't reached the database yet. Settle again once you're back online."); setBusy(false); return; }
    if (await moveTo('settled', 'with_her')) toast('Settled. Your version is now the script and the beats.');
    setBusy(false); await load();
  }
  async function reopen() { setBusy(true); await moveTo('with_her', 'settled'); setBusy(false); await load(); }

  if (!remoteEnabled) return null;
  const since = job ? Date.parse(job.started_at ?? job.created_at) : 0;
  const lastJobLine = job && !live && job.step !== 'done' ? <p className="muted small">{job.step === 'stopped' ? 'Stopped: ' : "Didn't finish: "}{LIVE.includes(job.step) ? 'It stopped without finishing (ran out of time).' : job.message}</p> : null;

  return <section className="section" id="rounds" ref={ref}><h2>Skit rounds {last && <span className="count-pill num">{last.n}</span>}</h2>
    {rounds === null ? <div className="card" style={{ padding: '12px 14px' }}><p className="muted">Loading the rounds…</p></div>
      : !last ? <div className="card" style={{ padding: '12px 14px', display: 'grid', gap: 8 }} aria-live="polite">
        {live ? <p><strong>Riff is writing round 1…</strong> <span className="num">{mmss(Date.now() - since)}</span></p>
          : <><p>Riff writes this skit with you in rounds: three ways to play it first, then versions of each beat. You keep, cut, mix and add your own; nothing is one finished draft.</p>
            {lastJobLine}
            <div><button className="btn primary" disabled={busy} onClick={() => { void startRiff(); }}>{busy ? 'Starting…' : 'Write round 1'}</button></div>
            <p className="muted small">Uses the angle as the premise, the brief, and Riff's craft notes. Takes about two minutes; you can leave the page.</p></>}
      </div>
      : <>
        <RoundView r={last} open={last.state === 'with_her'} choose={choose} />
        <div className="card round-actions" aria-live="polite">
          {last.state === 'with_her' && (asking
            ? <><p>Nothing is kept, cut or noted. What should Riff do?</p>
              <div className="sheet-actions" style={{ justifyContent: 'flex-start' }}>
                <button className="btn primary" disabled={busy} onClick={() => { void sendBack('start over'); }}>Start over</button>
                <button className="btn" disabled={busy} onClick={() => { void sendBack('more like this'); }}>More like this</button>
                <button className="btn ghost" onClick={() => setAsking(false)}>Cancel</button></div></>
            : confirmSettle
              ? <><p>{i.script.length || i.beats.length ? 'This replaces the script and beats on this video with your version. ' : ''}Settle it?</p>
                <div className="sheet-actions" style={{ justifyContent: 'flex-start' }}>
                  <button className="btn primary" disabled={busy} onClick={() => { void doSettle(); }}>Settle it</button>
                  <button className="btn ghost" onClick={() => setConfirmSettle(false)}>Not yet</button></div></>
              : <><p className="small">{openBeats(last).length ? `${openBeats(last).length} beat${openBeats(last).length > 1 ? 's' : ''} still open. ` : ''}{last.body.needs}</p>
                <div className="sheet-actions" style={{ justifyContent: 'flex-start' }}>
                  <button className="btn primary" disabled={busy} onClick={() => { void sendBack(); }}>{busy ? 'Sending…' : 'Send it back to Riff'}</button>
                  {last.n > 1 && <button className="btn" disabled={busy} onClick={() => setConfirmSettle(true)}>It's settled</button>}
                </div></>)}
          {last.state === 'with_writer' && (live
            ? <p><strong>Riff is writing round {last.n + 1}…</strong> <span className="num">{mmss(Date.now() - since)}</span><br /><span className="muted small">About two minutes. You can leave the page; it keeps going.</span></p>
            : <>{lastJobLine ?? <p className="muted small">Sent back to Riff.</p>}
              <div className="sheet-actions" style={{ justifyContent: 'flex-start' }}>
                <button className="btn primary" disabled={busy} onClick={() => { void startRiff(); }}>{busy ? 'Starting…' : `Ask Riff for round ${last.n + 1}`}</button>
                <button className="btn" disabled={busy} onClick={() => { void takeBack(); }}>Take it back</button></div></>)}
          {/* The round after this one was archived, so this closed round is the last one: Riff carries on from it. */}
          {last.state === 'closed' && (live
            ? <p><strong>Riff is writing round {last.n + 1}…</strong> <span className="num">{mmss(Date.now() - since)}</span></p>
            : <>{lastJobLine ?? <p className="small">The round after this one was archived. Riff can write the next one from your choices here.</p>}
              <div><button className="btn primary" disabled={busy} onClick={() => { void startRiff(); }}>{busy ? 'Starting…' : `Ask Riff for round ${last.n + 1}`}</button></div></>)}
          {last.state === 'settled' && <><p>Settled. Your version is the script and the beats.</p>
            <div><button className="btn" disabled={busy} onClick={() => { void reopen(); }}>Reopen this round</button></div></>}
        </div>
        {rounds.length > 1 && <details className="earlier"><summary>Earlier rounds ({rounds.length - 1})</summary>
          {rounds.slice(0, -1).reverse().map(r => <RoundView key={r.id} r={r} open={false} choose={() => {}} />)}</details>}
      </>}
  </section>;
}

/* ---------- One round ---------- */
function RoundView({ r, open, choose }: { r: Round; open: boolean; choose: (fn: (c: Choices) => Choices) => void }) {
  const c = r.choices ?? {};
  const cast = [...new Set([...r.body.cast.map(x => x.name), ...r.body.beats.flatMap(b => b.options.flatMap(o => o.cast.map(x => x.name)))])];
  return <div className="round">
    <p className="eyebrow">Round {r.n} · {STATE_TEXT[r.state]}</p>
    {r.body.base && <p><b>Base reality.</b> {r.body.base}</p>}
    {r.body.cast.length > 0 && <details className="cast"><summary>The characters</summary><ul>{r.body.cast.map(x =>
      <li key={x.name}><b>{x.name}</b>{x.straight ? ' (straight)' : ''}: wants {x.want}; in the way, {x.obstacle}. Talks: {x.talks}</li>)}</ul></details>}
    {r.body.beats.map(b => <BeatView key={b.id} b={b} c={c} open={open} cast={cast} choose={choose} waiting={open && openBeats(r).includes(b)} />)}
    {open ? <label className="round-note"><span className="eyebrow">Note on the whole round</span>
      <textarea rows={2} value={c.notes?.round ?? ''} placeholder="Funnier if the plaintiff is calmer" onChange={e => { const v = e.target.value; choose(x => ({ ...x, notes: { ...x.notes, round: v } })); }} /></label>
      : c.notes?.round ? <p className="small"><b>Your note:</b> {c.notes.round}</p> : null}
    {r.body.note && <p className="muted small">Riff's note: {r.body.note}</p>}
  </div>;
}

function BeatView({ b, c, open, cast, choose, waiting }: { b: SBeat; c: Choices; open: boolean; cast: string[]; choose: (fn: (c: Choices) => Choices) => void; waiting: boolean }) {
  const mark = (id: string, m: Mark | null) => choose(x => { const marks = { ...x.marks }; if (m) marks[id] = m; else delete marks[id]; return { ...x, marks }; });
  const toggle = (id: string, m: Mark) => mark(id, c.marks?.[id] === m ? null : m);
  const v = versionOf(b, c);
  return <div className="beat-round" data-open={waiting}>
    <h3>{b.name}</h3>
    {b.kept.length > 0 && <ul className="lines kept">{b.kept.map(l => <LineRow key={l.id} l={l} c={c} open={open} toggle={toggle} choose={choose} carried />)}</ul>}
    {b.options.length > 0 && <div className="options">{b.options.map(o => <OptionCard key={o.id} o={o} c={c} open={open} toggle={toggle} choose={choose} />)}</div>}
    {(open || v.length > 0) && b.options.length > 0 && <Version b={b} c={c} v={v} open={open} cast={cast} choose={choose} />}
    {open ? <input type="text" className="beat-note" value={c.notes?.[b.id] ?? ''} placeholder="Note on this beat" aria-label={`Note on ${b.name}`}
      onChange={e => { const t = e.target.value; choose(x => ({ ...x, notes: { ...x.notes, [b.id]: t } })); }} />
      : c.notes?.[b.id] ? <p className="small"><b>Your note:</b> {c.notes[b.id]}</p> : null}
  </div>;
}

function OptionCard({ o, c, open, toggle, choose }: { o: SOption; c: Choices; open: boolean; toggle: (id: string, m: Mark) => void; choose: (fn: (c: Choices) => Choices) => void }) {
  const m = c.marks?.[o.id];
  return <article className={`card option ${m ?? ''}`}>
    <div className="top"><span className="chip">{labelOf(o.id)}</span>
      {open ? <span className="markbtns"><button className={`btn sm ${m === 'keep' ? 'primary' : ''}`} aria-pressed={m === 'keep'} onClick={() => toggle(o.id, 'keep')}>Keep all</button>
        <button className={`btn sm ${m === 'cut' ? 'cut' : ''}`} aria-pressed={m === 'cut'} onClick={() => toggle(o.id, 'cut')}>Cut</button></span>
        : m && <span className="tag sm">{m === 'keep' ? 'kept' : 'cut'}</span>}</div>
    {o.pitch && <p className="pitch-line">{o.pitch}</p>}
    {o.cast.length > 0 && <ul className="small cast-list">{o.cast.map(x => <li key={x.name}><b>{x.name}</b>{x.straight ? ' (straight)' : ''}: wants {x.want}; in the way, {x.obstacle}. Talks: {x.talks}</li>)}</ul>}
    <ul className="lines">{o.lines.map(l => <LineRow key={l.id} l={l} c={c} open={open} toggle={toggle} choose={choose} inKept={m === 'keep'} inCut={m === 'cut'} />)}</ul>
    {o.buttons.length > 0 && <><p className="eyebrow">Buttons (pick one)</p>
      <ul className="lines">{o.buttons.map(l => <LineRow key={l.id} l={l} c={c} open={open} toggle={toggle} choose={choose} inCut={m === 'cut'} />)}</ul></>}
  </article>;
}

function LineRow({ l, c, open, toggle, choose, carried, inKept, inCut }: {
  l: SLine; c: Choices; open: boolean; toggle: (id: string, m: Mark) => void; choose: (fn: (c: Choices) => Choices) => void; carried?: boolean; inKept?: boolean; inCut?: boolean;
}) {
  const [editing, setEditing] = useState(false);
  const m = c.marks?.[l.id];
  const kept = m === 'keep' || ((carried || inKept) && m !== 'cut');
  const cut = m === 'cut' || (inCut && m !== 'keep');
  const edited = c.edits?.[l.id];
  const text = edited ?? l.t;
  const hole = !!l.g && !l.t.trim() && edited === undefined; // her line, not written yet
  return <li className={`line ${kept ? 'kept' : ''} ${cut ? 'cut' : ''}`}>
    <span className="label">{labelOf(l.id)}</span>
    <span className="say"><b>{isHer(l.who) ? 'You' : l.who}</b>{' '}
      {editing
        ? <input type="text" autoFocus defaultValue={hole ? '' : text} placeholder={hole ? l.g : undefined} aria-label={hole ? 'Write your line' : 'Edit this line'} onBlur={e => { const t = e.target.value.trim(); setEditing(false); if (t && t !== l.t) choose(x => ({ ...x, edits: { ...x.edits, [l.id]: t } })); else if (t === l.t || (!t && edited !== undefined)) choose(x => { const ed = { ...x.edits }; delete ed[l.id]; return { ...x, edits: ed }; }); }} onKeyDown={e => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }} />
        : hole ? <span className="needs">your line: {l.g}</span>
        : <>"{text}"{edited !== undefined ? <span className="drafted" style={{ marginLeft: 6 }}>your edit</span> : !l.d ? <span className="drafted" style={{ marginLeft: 6, borderStyle: 'solid' }}>yours</span> : null}</>}
    </span>
    {open && <span className="markbtns">
      <button className={`btn sm ${m === 'keep' ? 'primary' : ''}`} aria-pressed={m === 'keep'} aria-label={`Keep ${labelOf(l.id)}`} onClick={() => toggle(l.id, 'keep')}>Keep</button>
      <button className={`btn sm ${m === 'cut' ? 'cut' : ''}`} aria-pressed={m === 'cut'} aria-label={`Cut ${labelOf(l.id)}`} onClick={() => toggle(l.id, 'cut')}>Cut</button>
      <button className="btn sm ghost" aria-label={`${hole ? 'Write' : 'Edit'} ${labelOf(l.id)}`} onClick={() => setEditing(true)}>{hole ? 'Write it' : 'Edit'}</button></span>}
  </li>;
}

/* Her version of a beat: what she kept and wrote, in her order, with her own lines added here. */
function Version({ b, c, v, open, cast, choose }: { b: SBeat; c: Choices; v: SLine[]; open: boolean; cast: string[]; choose: (fn: (c: Choices) => Choices) => void }) {
  const mineHere = new Set((c.mine?.[b.id] ?? []).map(l => l.id)); // lines she added in this round (carried ones are cut, not removed)
  const [who, setWho] = useState(cast[0] ?? HER);
  const [t, setT] = useState('');
  const move = (k: number, by: number) => choose(x => {
    const ids = v.map(l => l.id); const j = k + by; if (j < 0 || j >= ids.length) return x;
    [ids[k], ids[j]] = [ids[j], ids[k]]; return { ...x, order: { ...x.order, [b.id]: ids } };
  });
  const removeMine = (id: string) => choose(x => ({ ...x, mine: { ...x.mine, [b.id]: (x.mine?.[b.id] ?? []).filter(l => l.id !== id) } }));
  return <div className="version">
    <p className="eyebrow">Your version of this beat</p>
    {v.length ? <ol className="lines">{v.map((l, k) => <li key={l.id} className="line">
      <span className="say"><b>{isHer(l.who) ? 'You' : l.who}</b> {l.g && !l.t.trim() ? <span className="needs">your line: {l.g}</span> : `"${l.t}"`}</span>
      {open && <span className="markbtns">
        <button className="btn sm ghost" disabled={k === 0} aria-label="Move up" onClick={() => move(k, -1)}>↑</button>
        <button className="btn sm ghost" disabled={k === v.length - 1} aria-label="Move down" onClick={() => move(k, 1)}>↓</button>
        {mineHere.has(l.id) && <button className="btn sm ghost" onClick={() => removeMine(l.id)}>Remove</button>}</span>}
    </li>)}</ol> : <p className="muted small">Nothing kept yet. Keep a whole option, or single lines from any of them.</p>}
    {open && <form className="add-line" onSubmit={e => {
      e.preventDefault(); const x = t.trim(); if (!x) return;
      const line: SLine = { id: newId(), who, t: x, d: false };
      choose(cc => ({ ...cc, mine: { ...cc.mine, [b.id]: [...(cc.mine?.[b.id] ?? []), line] } })); setT('');
    }}>
      <select value={who} onChange={e => setWho(e.target.value)} aria-label="Who says it">{[...cast, HER].map(n => <option key={n} value={n}>{n === HER ? 'Me, as myself' : n}</option>)}</select>
      <input type="text" value={t} onChange={e => setT(e.target.value)} placeholder="Add your own line" aria-label="Your line" />
      <button className="btn sm" type="submit">Add</button></form>}
  </div>;
}
