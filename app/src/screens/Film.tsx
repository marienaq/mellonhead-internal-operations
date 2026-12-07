/* The work day (D68): the videos with that work date, one at a time. Nothing here needs a week or a run of show.
 * Order is the order she sets, then grouped by outfit and setup so she changes clothes and moves the camera as little
 * as possible. The fuller design waits for the #61 redesign. */
import { useState } from 'react';
import type { Data, Idea, Video } from '../lib/types';
import { HOLIDAYS, md, today, weekday, wmd } from '../lib/dates';
import { ACTION_PHRASE, DEFAULT_TIPS, GENERAL_PREP, PERSONAS, dayLabel, videoName, videosOn, workDays } from '../lib/logic';
import { findIdea, findVideo, getData, getUi, setUi, toast, update, updateQuiet, useStore } from '../lib/store';
import { Band, Icon, PEG, ProtoBar, asset } from '../components/ui';
import { isHer, isSkit, linesFor, scriptToText, speakerOf, speakersOf, teleprompterText, textToScript } from '../lib/skit';
import { Beats } from './IdeaPage';
import { openIdea } from './Ideas';

function Ck({ d, k, text, slate }: { d: Data; k: string; text: string; slate?: string }) {
  const on = !!d.prepDone[k];
  return <li><button className="ck" aria-pressed={on} onClick={() => update(dd => { dd.prepDone[k] = !dd.prepDone[k]; })}>
    <span className="box">{on && Icon.check}</span><span className="txt">{text}</span>{slate ? <span className="slate-s">{slate}</span> : <span />}</button></li>;
}

/* The general prep list isn't saved to the database (it's the same every day): ticks live on this device, per day. */
const GEN_KEY = (day: string) => `mh.prep.${day}`;
function useGenTicks(day: string): [number[], (n: number) => void] {
  const read = () => { try { return JSON.parse(localStorage.getItem(GEN_KEY(day)) ?? '[]') as number[]; } catch { return []; } };
  const [ticks, setTicks] = useState<number[]>(read);
  const [shownFor, setShownFor] = useState(day);
  if (shownFor !== day) { setShownFor(day); setTicks(read()); }
  return [ticks, n => {
    const next = ticks.includes(n) ? ticks.filter(x => x !== n) : [...ticks, n];
    setTicks(next); try { localStorage.setItem(GEN_KEY(day), JSON.stringify(next)); } catch { /* private mode: not kept */ }
  }];
}
function GenCk({ on, text, toggle }: { on: boolean; text: string; toggle: () => void }) {
  return <li><button className="ck" aria-pressed={on} onClick={toggle}><span className="box">{on && Icon.check}</span><span className="txt">{text}</span><span /></button></li>;
}

/* The whole script in one text box: one paragraph per turn, "NAME: words" for a speaker. Editing a drafted line
 * makes it yours (D33). While she types, the box keeps her text as she has it; it's tidied when she leaves the box. */
function ScriptText({ v }: { v: Video }) {
  const [draft, setDraft] = useState<string | null>(null);
  const value = draft ?? scriptToText(v.script);
  const drafted = v.script.filter(l => l.d && l.t.trim());
  return <div style={{ display: 'grid', gap: 6 }}>
    <textarea className="sline script-text" aria-label="Script" value={value} placeholder={'ANCHOR: First line\n\nREPORTER: Next line'}
      style={{ resize: 'vertical', fieldSizing: 'content', minHeight: 160 } as React.CSSProperties}
      onFocus={() => setDraft(scriptToText(v.script))} onBlur={() => setDraft(null)}
      onChange={e => { const t = e.target.value; setDraft(t); updateQuiet(dd => { const x = findVideo(dd, v.id)!; x.script = textToScript(t, x.script); }); }} />
    {drafted.length > 0 && <span className="muted small">Drafted by Claude, not yours yet: {drafted.map(l => `"${speakerOf(l).t.slice(0, 40)}${speakerOf(l).t.length > 40 ? '…' : ''}"`).join(', ')}</span>}
    {v.script.filter(l => l.g).map((l, k) => <span key={k} className="needs" style={{ justifySelf: 'start' }}>needs you: {l.g}</span>)}
  </div>;
}

function ScriptBlock({ v, open }: { v: Video; open: boolean }) {
  const nd = v.script.filter(l => l.d).length, ng = v.script.filter(l => l.g).length;
  // A skit gets one copy button per character (a script with two or more speakers counts too).
  const named = speakersOf(v.script);
  const speakers = isSkit(v) || named.length > 1 ? named : [];
  return <div style={{ display: 'grid', gap: 10 }}>
    <button className="script-toggle" aria-expanded={open} onClick={() => setUi({ scriptOpen: { ...getUi().scriptOpen, [v.id]: !open } })}>
      <span>Script <span className="muted small" style={{ fontWeight: 500 }}>{v.script.length ? `${v.script.length} lines${nd ? `, ${nd} drafted` : ''}${ng ? `, ${ng} need you` : ''}` : 'empty'}</span></span><span className="chev">{Icon.chev}</span></button>
    {open && <div className="script"><ScriptText v={v} />
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
        <button className="btn sm primary" disabled={!v.script.some(l => l.t.trim())} onClick={async () => {
          // Verbatim, one line per paragraph, ready to paste into a teleprompter app.
          const text = teleprompterText(v.script);
          const left = v.script.filter(l => l.g).length;
          try { await navigator.clipboard.writeText(text); toast(left ? `Script copied. ${left} line${left > 1 ? 's' : ''} still need${left > 1 ? '' : 's'} you.` : 'Script copied. Paste it into your teleprompter.'); }
          catch { toast("Couldn't copy here. Select the lines and copy them."); }
        }}>Copy for teleprompter</button>
        {speakers.map(who => <button key={who} className="btn sm" onClick={async () => {
          // Film by character: just this character's lines, without the name, one per paragraph.
          const name = isHer(who) ? 'Your' : `${who}'s`;
          try { await navigator.clipboard.writeText(linesFor(v.script, who)); toast(`${name} lines copied. Paste them into your teleprompter.`); }
          catch { toast("Couldn't copy here. Select the lines and copy them."); }
        }}>Copy {isHer(who) ? 'your' : who} lines</button>)}
        <span className="muted small">Word for word what you'll say. Start a line with a name and a colon (ANCHOR:) for a character.</span></div></div>}
  </div>;
}

function VidCard({ d, i, v, open }: { d: Data; i: Idea | undefined; v: Video; open: boolean }) {
  const h = v.chosen === 'own' ? { spoken: v.ownHook || '', onscreen: '', frame: '' } : v.chosen !== null ? v.hooks[v.chosen] : null;
  const tips = v.tips || DEFAULT_TIPS;
  const setup = [v.look.outfit, v.look.setup, v.look.location].filter(Boolean).join(' · ');
  return <article className={`card vid ${v.filmed ? 'done' : ''}`} data-vid={v.id}>
    <div className="vid-top">
      <div className="tt"><span className="slate">{v.slate || 'SLATE TBD'}</span><h3>{i?.title ?? v.ideaId}</h3>
        <p className="muted small">{videoName(d, v)}{setup ? ` · ${setup}` : ''}</p></div>
      <button className="btn sm ghost" onClick={() => openIdea(v.ideaId, v.id)}>Open {Icon.chev}</button>
    </div>
    <div className="detail" style={{ display: 'grid', gap: 16 }}>
      {h ? <><div style={{ display: 'grid', gap: 4 }}><span className="say-l">Say first</span><p className="say">"{h.spoken}"</p></div>
        <div className="film-grid two"><div><span className="say-l">On-screen text</span><p className="v">{h.onscreen || '—'}</p></div><div><span className="say-l">First frame</span><p className="v">{h.frame || '—'}</p></div></div></>
        : <div className="nohook"><span>No hook picked yet</span><button className="btn sm" onClick={() => openIdea(v.ideaId, v.id)}>Pick a hook</button></div>}
      {v.prep.length > 0 && <div><span className="say-l">Prep for this one</span><ul className="checklist vprep" style={{ marginTop: 8 }}>{v.prep.map((p, n) => <Ck key={n} d={d} k={`${v.id}:${n}`} text={p} />)}</ul></div>}
      {v.beats.length > 0 && <div><span className="say-l">Beats</span><Beats i={v} style={{ marginTop: 8 }} /></div>}
      <div className="film-tips"><span className="say-l">Director's tips</span>{PERSONAS.map(p => <p key={p}><b>{p}:</b> {tips[p]}</p>)}</div>
      <div className="film-grid two">
        <div><span className="say-l">Voice</span><p className="v">{v.voice || '—'}</p></div>
        <div><span className="say-l">Feeling</span><p className="v">{v.feeling || '—'}</p></div>
        <div><span className="say-l">Props</span><p className="v">{v.look.props || 'None'}</p></div>
        <div><span className="say-l">Action</span><p className="v">{v.action ? ACTION_PHRASE[v.action] || v.action : '—'}{v.ctaLink ? ': ' + v.ctaLink : ''}</p></div>
      </div>
      <ScriptBlock v={v} open={open} />
      {v.look.edit && <div><span className="say-l">Edit notes for Descript</span><p className="edit-notes" style={{ marginTop: 6 }}>{v.look.edit}</p></div>}
    </div>
    <button className="filmed-btn" aria-pressed={v.filmed} onClick={() => {
      const wasOnDeck = !v.filmed && v.status === 'on deck';
      update(dd => { const x = findVideo(dd, v.id)!; x.filmed = !x.filmed; if (x.filmed && x.status === 'on deck') x.status = 'in progress'; },
        wasOnDeck ? 'Made. Status moved to in progress.' : v.filmed ? 'Marked not made.' : 'Made.');
    }}><span className="box">{v.filmed && Icon.check}</span>{v.filmed ? 'Made' : 'Mark made'}</button>
  </article>;
}

/** Move the video one place earlier or later on its day. Saves her order for every video that day. */
function reorder(day: string, id: string, by: -1 | 1) {
  const list = videosOn(getData(), day).map(v => v.id);
  const at = list.indexOf(id), to = at + by;
  if (at < 0 || to < 0 || to >= list.length) return;
  [list[at], list[to]] = [list[to], list[at]];
  update(dd => { list.forEach((vid, n) => { findVideo(dd, vid)!.filmOrder = n + 1; }); }, 'Order saved.', true);
}

export function FilmScreen() {
  const { data: d, ui } = useStore();
  const [wake, setWake] = useState(false);
  const t = today();
  const upcoming = workDays(d);
  // Today if anything is on it, otherwise the next work day.
  const shown = ui.filmDay ?? (videosOn(d, t).length || !upcoming.length ? t : upcoming[0]);
  const [gen, toggleGen] = useGenTicks(shown);
  const list = videosOn(d, shown);
  const days = [...new Set([t, ...upcoming, shown])].sort().slice(0, 8);

  async function keepOn() {
    try { await (navigator as Navigator & { wakeLock: { request: (t: string) => Promise<unknown> } }).wakeLock.request('screen'); setWake(true); }
    catch { toast("This browser won't keep the screen on."); }
  }
  const go = (day: string | null) => { setUi({ filmDay: day, focus: 0 }); window.scrollTo(0, 0); };

  const head = <>
    <ProtoBar />
    <Band pos="84% 74%" />
    <div className="film-head"><div><p className="eyebrow">Work day</p><h1 style={{ fontSize: 26 }}>{dayLabel(shown)}</h1>{HOLIDAYS[shown] && <span className="tag sm" style={{ marginTop: 6 }}>{weekday(shown)} is {HOLIDAYS[shown]}</span>}</div>
      <figure className="polaroid r" style={{ margin: 0, width: 88 }}><img src={PEG} alt="Peg-doll Mariena" /><figcaption>you</figcaption></figure></div>
    <div className="days">{days.map(day => <button key={day} className="day" aria-pressed={shown === day} onClick={() => go(day === t ? null : day)}>
      {day === t ? 'Today' : wmd(day).split(',')[0]}<small>{md(day)} · {videosOn(d, day).length}</small></button>)}
      <label className="day" style={{ display: 'grid' }}>Other day<input type="date" aria-label="Pick a work date" value={shown} onChange={e => e.target.value && go(e.target.value === t ? null : e.target.value)} style={{ fontSize: 12 }} /></label></div>
  </>;

  if (!list.length) {
    const next = upcoming.find(x => x > shown);
    return <>{head}<div className="card empty" style={{ marginTop: 20 }}><figure className="polaroid" style={{ margin: 0 }}><img src={asset('jay')} alt="Jay the felt jay" /><figcaption>Jay</figcaption></figure>
      <h2 style={{ fontSize: 18 }}>Nothing to make {shown === t ? 'today' : `on ${wmd(shown)}`}</h2>
      <p className="muted small">A video shows up here on its work date. Set one on the video's page, under its idea.</p>
      {next && <button className="btn" onClick={() => go(next)}>Next work day: {wmd(next)} ({videosOn(d, next).length})</button>}</div></>;
  }

  const idx = Math.max(0, Math.min(ui.focus, list.length - 1)); const v = list[idx];
  const nDone = list.filter(x => x.filmed).length;
  const prepKeys = list.flatMap(x => x.prep.map((_, n) => `${x.id}:${n}`));
  const nPrepDone = prepKeys.filter(k => d.prepDone[k]).length + GENERAL_PREP.filter((_, n) => gen.includes(n)).length;

  return <div className="film">{head}
    <div style={{ display: 'grid', gap: 8, marginTop: 16 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 600 }}><span className="num">{nDone} of {list.length} made</span></div>
      <div className="progress"><i style={{ width: `${nDone / list.length * 100}%` }} /></div>
      <div className="film-tools"><button className="btn ghost" onClick={keepOn}>{wake ? 'Screen stays on' : 'Keep screen on'}</button></div>
    </div>
    <section className="card" style={{ marginTop: 18 }}><div className="prep-head"><h2>Before you start</h2><span className="muted small num">{nPrepDone} of {prepKeys.length + GENERAL_PREP.length} done</span></div>
      <ul className="checklist">{GENERAL_PREP.map((txt, n) => <GenCk key={'gen' + n} on={gen.includes(n)} text={txt} toggle={() => toggleGen(n)} />)}
        {list.flatMap(x => x.prep.map((p, n) => <Ck key={x.id + n} d={d} k={`${x.id}:${n}`} text={p} slate={x.slate} />))}</ul></section>

    <div className="block" style={{ marginTop: 18 }}>
      <VidCard d={d} i={findIdea(d, v.ideaId)} v={v} open={!!ui.scriptOpen[v.id]} />
    </div>
    <div className="focusnav"><button className="btn" disabled={idx === 0} onClick={() => { setUi({ focus: idx - 1 }); window.scrollTo(0, 0); }}>Previous</button>
      <span className="num" style={{ fontWeight: 700 }}>{idx + 1} / {list.length}</span>
      <button className="btn primary" disabled={idx === list.length - 1} onClick={() => { setUi({ focus: idx + 1 }); window.scrollTo(0, 0); }}>Next video</button></div>
    {list.length > 1 && <p className="example-note">
      <button className="btn sm ghost" disabled={idx === 0} onClick={() => { reorder(shown, v.id, -1); setUi({ focus: idx - 1 }); }}>Make this one earlier</button>{' '}
      <button className="btn sm ghost" disabled={idx === list.length - 1} onClick={() => { reorder(shown, v.id, 1); setUi({ focus: idx + 1 }); }}>Make it later</button>
      {' '}Without an order you set, they're grouped by outfit, then setup.</p>}
  </div>;
}
