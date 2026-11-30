import { useEffect, useState } from 'react';
import { INNER_WORLD_LABEL, type Data, type Gut, type Idea, type InnerWorld, type OptKey, type Status, type Video } from '../lib/types';
import { md, today, wmd } from '../lib/dates';
import {
  ACTION_PHRASE, addStory, addTake, addVersion, addVideo, DEFAULT_TIPS, DIFFICULTY_TEXT, difficultyOf, FLOW, FUNNEL, gapsOf, inSeries, isRetired, LABEL,
  LEVEL_TEXT, LOOK, moveIdea, moveVideo, NO_SERIES, nextEp, nextTakeNumber, PERSONAS, personaWants, readiness, REHOOK, setDate, setField, TYPE_HELP, VIDEO_KEYS, videoName, waitsOf,
} from '../lib/logic';
import { closeSheet, findIdea, findVideo, getData, getUi, openSheet, refresh, setUi, toast, update, useStore, videosOf } from '../lib/store';
import { remoteEnabled, sb } from '../lib/remote';
import { go } from '../lib/router';
import { Icon, NeedsTag, PEG, ProtoBar, Sheet, WaitingTag, asset } from '../components/ui';
import { isSkit } from '../lib/skit';
import { SkitRounds } from './SkitRounds';

/* "Make hooks and storyboard": the app's backend runs the pipeline's hooks and storyboard skills for this video
 * (netlify/functions/story-*). The page watches the job and reloads the video as each part is saved. */
type Job = { step: string; message: string; updated_at: string; started_at: string | null; created_at: string };
const LIVE = ['queued', 'hooks', 'storyboard'];
// A run can't last longer than this (the server's limit); one older than this died without saying so.
const STALE_MS = 16 * 60 * 1000;
const isLive = (j: Job | null) => !!j && LIVE.includes(j.step) && Date.now() - Date.parse(j.updated_at) < STALE_MS;
const STEP_TEXT: Record<string, string> = {
  queued: 'Starting…', hooks: 'Writing hooks…', storyboard: 'Writing the storyboard…',
};
const mmss = (ms: number) => { const s = Math.max(0, Math.round(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
const hasMaterial = (i: Idea) => !!i.brief.trim() || !!i.summary.trim() || i.links.some(l => /\/stories\/[^/]+\.md$/.test(l.url));

function MakeStory({ idea, i }: { idea: Idea; i: Video }) {
  const [job, setJob] = useState<Job | null>(null);
  const [confirm, setConfirm] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [watch, setWatch] = useState(0);
  const [, setTick] = useState(0); // redraws the elapsed time each second while it runs
  useEffect(() => {
    if (!sb) return;
    let stopped = false, last = '', timer: ReturnType<typeof setTimeout> | undefined;
    const tick = async () => {
      const { data, error } = await sb!.from('jobs').select('step, message, updated_at, started_at, created_at').eq('video_id', i.id).eq('kind', 'story')
        .order('created_at', { ascending: false }).limit(1);
      if (stopped) return;
      if (error) { timer = setTimeout(() => { void tick(); }, 5000); return; } // offline for a moment: keep what's shown, try again
      const j = (data?.[0] as Job | undefined) ?? null;
      setJob(j);
      const key = j ? `${j.step}|${j.updated_at}` : '';
      if (last && key !== last) void refresh(); // a part was saved: show it
      last = key;
      if (isLive(j)) timer = setTimeout(() => { void tick(); }, 3000);
    };
    void tick();
    return () => { stopped = true; clearTimeout(timer); };
  }, [i.id, watch]);

  const live = isLive(job);
  useEffect(() => {
    if (!live) return;
    const t = setInterval(() => setTick(n => n + 1), 1000);
    return () => clearInterval(t);
  }, [live]);
  if (!remoteEnabled || !i.channels.includes('TikTok') || !hasMaterial(idea)) return null;
  const hasHooks = i.hooks.length > 0, hasBoard = i.beats.length > 0;
  const skit = isSkit(i); // a skit's script comes from its rounds with Riff: hooks only here

  async function start(replace: boolean, mode: 'both' | 'storyboard' | 'hooks') {
    setBusy(true); setConfirm(null);
    try {
      // A fresh token: the background work can take several minutes.
      const { data } = await sb!.auth.refreshSession();
      const token = data.session?.access_token;
      if (!token) { toast('Sign in again first.'); return; }
      const res = await fetch('/api/story', { method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: JSON.stringify({ videoId: i.id, replace, mode }) });
      const body = await res.json().catch(() => ({})) as { confirm?: string; error?: string };
      if (res.status === 409 && body.confirm) { setConfirm(`${mode}|${body.confirm}`); return; }
      if (!res.ok) { toast(body.error || "Couldn't start it."); return; }
      setWatch(w => w + 1);
    } catch { toast("Couldn't reach the server."); }
    finally { setBusy(false); }
  }

  const [cMode, cText] = confirm ? confirm.split(/\|(.*)/s) : ['', ''];
  const since = job ? Date.parse(job.started_at ?? job.created_at) : 0;
  return <div className="card make-story" style={{ padding: '12px 14px' }} aria-live="polite">
    {confirm
      ? <><p>{cText} Go ahead?</p><div className="sheet-actions"><button className="btn primary" disabled={busy} onClick={() => { void start(true, cMode as 'both' | 'storyboard' | 'hooks'); }}>Replace them</button><button className="btn" onClick={() => setConfirm(null)}>Keep what's here</button></div></>
      : live
        ? <><p><strong>{STEP_TEXT[job!.step]}</strong> <span className="num">{mmss(Date.now() - since)}</span></p>
          <p className="muted small">Hooks take about a minute and a half, the storyboard about two more. It runs on the server: you can leave this page or close the app, and it keeps going. It fills in below as each part is saved. If something goes wrong it says so here; it never runs past 15 minutes.</p></>
        : <>{job && <p className={job.step === 'done' ? '' : 'muted'}>{job.step === 'done' ? 'Last run: ' : job.step === 'stopped' ? 'Stopped: ' : "Didn't finish: "}{LIVE.includes(job.step) ? 'It stopped without finishing (ran out of time).' : job.message}</p>}
          <div className="sheet-actions" style={{ justifyContent: 'flex-start' }}>
            {skit ? <button className="btn primary" disabled={busy} onClick={() => { void start(false, 'hooks'); }}>{busy ? 'Starting…' : hasHooks ? 'Redo the hooks' : 'Make hooks'}</button> : <>
            {hasHooks && <button className="btn primary" disabled={busy} onClick={() => { void start(false, 'storyboard'); }}>{busy ? 'Starting…' : hasBoard ? 'Redo the storyboard' : 'Make the storyboard'}</button>}
            <button className={`btn ${hasHooks ? '' : 'primary'}`} disabled={busy} onClick={() => { void start(false, 'both'); }}>{busy && !hasHooks ? 'Starting…' : hasHooks ? 'Redo hooks and storyboard' : 'Make hooks and storyboard'}</button></>}
          </div>
          <p className="muted small" style={{ marginTop: 6 }}>{skit ? 'A skit gets hooks here and its script from the rounds with Riff. Best once you have picked a game, since the hook depends on it.' : hasHooks ? 'The storyboard uses the hook you picked, the card, and your take (from your bank or the angle).' : 'Writes hook options, then a storyboard from the card, the brief and your take.'}{skit ? '' : ' Script lines and the look show as drafted.'}</p></>}
  </div>;
}

/* A tappable word in a pitch paragraph. Solid underline: hers. Dashed: drafted by an agent.
 * `o` is the idea or the video the field lives on (VIDEO_KEYS). */
function Bp({ o, k, text }: { o: Idea | Video; k: string; text?: string }) {
  const v = (o as unknown as Record<string, unknown>)[k];
  const empty = (v === null || v === undefined || v === '' || (Array.isArray(v) && !v.length)) && !(k === 'story' && (o as Idea).noStory);
  const d = getData();
  const cls = empty ? 'empty' : o.drafted.includes(k) ? 'is-drafted' : '';
  const ret = !empty && typeof v === 'string' && isRetired(d, k, v) ? ' (retired)' : '';
  return <button className={`bp ${cls}`} onClick={() => openSheet({ kind: 'field', id: o.id, k })}
    aria-label={`${LABEL[k]}: ${empty ? 'not set' : String(v)}${o.drafted.includes(k) ? ', drafted' : ''}`}>
    {empty ? 'add ' + LABEL[k].toLowerCase() : (text || String(v)) + ret}</button>;
}

const listOf = (xs: string[]) => xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`;

/** The idea's sentence: what it says, whatever it's made as. */
function IdeaPitch({ d, i }: { d: Data; i: Idea }) {
  const takeTxt = i.take ? `take #${i.take}, "${d.takes[i.take]?.short ?? ''}"` : '';
  const article = /^[aeiou]/i.test(i.pillar || 'x') ? 'An' : 'A';
  return <p className="pitch">
    {i.pillar ? article : 'A'} <Bp o={i} k="pillar" /> idea. It argues <Bp o={i} k="take" text={takeTxt} /> and shows AI as <Bp o={i} k="harmHelp" />
    {i.story ? <>, built on the story <Bp o={i} k="story" text={d.stories[i.story]?.title} /></> : i.noStory ? <>, with <Bp o={i} k="story" text="no story from the bank" /></> : <>, with <Bp o={i} k="story" /></>}. Client safety: <Bp o={i} k="safety" />.
  </p>;
}

/** The video's sentence: how it's made. */
function VideoPitch({ d, v }: { d: Data; v: Video }) {
  const dif = difficultyOf(d, v);
  return <p className="pitch">
    A <Bp o={v} k="type" /> video, made as <Bp o={v} k="format" />{dif ? <span className="muted"> (difficulty {dif}, {DIFFICULTY_TEXT[dif]})</span> : null}, in <Bp o={v} k="style" /> style, voiced by <Bp o={v} k="voice" />.{' '}
    It should leave Alex feeling <Bp o={v} k="feeling" /> and ends with <Bp o={v} k="action" text={ACTION_PHRASE[v.action] || v.action} />.{' '}
    {inSeries(v) ? <>It's episode {v.ep || '?'} of <Bp o={v} k="series" /></> : <>It's <Bp o={v} k="series" text="not part of a series" /></>}.{' '}
    It's planned for <Bp o={v} k="channels" text={listOf(v.channels)} />{d.config.innerWorld && <> and speaks to <Bp o={v} k="innerWorld" text={listOf(v.innerWorld.map(w => INNER_WORLD_LABEL[w]))} /></>}.
  </p>;
}

function StageLine({ i, v }: { i: Idea; v: Video }) {
  const making = ['in progress', 'scheduled', 'published'].includes(v.status);
  const steps: [string, boolean][] = making
    ? [['filmed', v.filmed || v.status !== 'in progress'], ['rough cut', v.status !== 'in progress'], ['polished', v.status !== 'in progress']]
    : [['storyboarded', v.beats.length > 0], ['take added', !!i.take && !i.drafted.includes('take')], ['hook picked', v.chosen !== null && !v.rehook]];
  return <div className="stage-line" aria-label="Stage">{steps.map(([l, y]) => <span key={l} className={y ? 'y' : 'n'}>{l}</span>)}</div>;
}

export function Beats({ i, style }: { i: Video; style?: React.CSSProperties }) {
  return <ol className="beats" style={style}>{i.beats.map((b, n) =>
    <li key={n}><span>{b.t}{b.gap && <> <NeedsTag text={b.gap} /></>}{b.waitingOn && <> <WaitingTag who={b.waitingOn} /></>}</span></li>)}</ol>;
}

const GUT_CLASS: Record<Gut, [string, string]> = { yes: ['yes', 'Yes'], 'not sure': ['unsure', 'Not sure'], no: ['no', 'No'] };

/** One video of the idea: its status, dates and everything about making it. */
function VideoPart({ d, i, v, part }: { d: Data; i: Idea; v: Video; part?: string }) {
  const flowIdx = FLOW.indexOf(v.status);
  const gaps = gapsOf(v), waits = waitsOf(v);
  const tips = v.tips || DEFAULT_TIPS;
  const skit = isSkit(v);
  function statusTo(s: Status) {
    if (v.status === s) return;
    if (s === 'published') return openSheet({ kind: 'date', id: v.id, mode: 'posted' });
    if (s === 'scheduled') return openSheet({ kind: 'date', id: v.id, mode: 'schedule' });
    if (s === 'on deck' && !v.workDate) return openSheet({ kind: 'date', id: v.id, mode: 'work' });
    moveVideo(v.id, s);
  }
  return <>
    <div className="card" style={{ padding: '12px 14px', display: 'grid', gap: 10 }}>
      <div className="flow" role="group" aria-label="Video status">{FLOW.map((s, k) =>
        <button key={s} onClick={() => statusTo(s)} className={k < flowIdx ? 'past' : ''} aria-current={v.status === s ? 'step' : undefined}
          title={s === 'published' ? 'Mark it published and say when it went live' : s === 'on deck' ? 'Give it a work date' : undefined}>{s}</button>)}</div>
      <div className="status-side">
        {v.status === 'cancelled' ? <><span className="st">cancelled</span><button className="pillbtn" onClick={() => moveVideo(v.id, 'backlog')}>Bring back</button></>
          : <button className="pillbtn" onClick={() => moveVideo(v.id, 'cancelled')}>Cancel this video</button>}
        <button className="pillbtn" onClick={() => openSheet({ kind: 'date', id: v.id, mode: 'work' })} title="The day you make it">{v.workDate ? `Work ${wmd(v.workDate)}` : 'Set work date'}</button>
        <button className="pillbtn" onClick={() => openSheet({ kind: 'date', id: v.id, mode: v.status === 'published' ? 'posted' : v.status === 'scheduled' ? 'schedule' : 'post' })}
          title="The day it goes out">{v.postDate ? `${v.status === 'scheduled' ? 'Posts' : v.status === 'published' ? 'Posted' : 'Planned post'} ${wmd(v.postDate)}` : 'Set post date'}</button>
        <button className="pillbtn" onClick={() => openSheet({ kind: 'text', id: v.id, k: 'label' })}>{v.label ? `Label: ${v.label}` : 'Add a label'}</button>
      </div>
      <StageLine i={i} v={v} />
    </div>

    {(gaps.length > 0 || waits.length > 0) && <div className="card ready" style={{ marginTop: 10 }}><div className="what">
      {gaps.length > 0 && <span className="waiting"><img className="peg-xs" src={PEG} alt="" />In the storyboard: {gaps.map(g => `beat ${g.n}, ${g.gap}`).join(' · ')}</span>}
      {waits.length > 0 && <span className="waiting" style={{ fontWeight: 500 }}>{waits.map(g => <WaitingTag key={g.n} who={`${g.who} (beat ${g.n})`} />)}</span>}
    </div></div>}

    <section className="section"><h2>How it's made</h2>
      <div className="design">
        <div className="card brief">
          <VideoPitch d={d} v={v} />
          {v.ctaLink && <div className="links"><div className="linkrow"><span className="k">The ask</span><span><LinkOrPath url={v.ctaLink} /></span></div></div>}
        </div>
        <div className="card look"><h3>Look <span style={{ textTransform: 'none', letterSpacing: 0, fontWeight: 500 }}>groups the work day</span></h3>
          {LOOK.map(([k, l]) => <button key={k} className="field" onClick={() => openSheet({ kind: 'text', id: v.id, k: 'look.' + k })}>
            <span className="k">{l}</span><span className={`v ${k === 'edit' ? 'long' : ''}`}>{v.look[k] || <span className="muted" style={{ fontWeight: 400 }}>Add</span>}</span><span className="chev">{Icon.chev}</span></button>)}
        </div>
      </div>
    </section>

    <section className="section" id="hooks"><h2>Hooks <span className="count-pill num">{v.hooks.length}</span></h2>
      <MakeStory key={v.id} idea={i} i={v} />
      {v.rehook && <div className="rehook" role="status"><strong><span className="rehook-badge">Re-hook needed</span></strong>
        <p>You changed the {REHOOK[v.rehook.field]} from <strong>{v.rehook.from || 'blank'}</strong> to <strong>{v.rehook.to}</strong>. Cody rebuilds the hooks on the next pass. You can still pick one of these, or write your own; either clears the flag.</p></div>}
      {v.hooks.length ? <div className="hooks">{v.hooks.map((h, n) =>
        <article key={n} className={`card hook ${v.chosen === n ? 'chosen' : ''} ${v.rehook ? 'stale' : ''}`}>
          <div className="top"><span className="chip">{h.format}</span>{h.rec && <span className="tag sm">recommended</span>}</div>
          {v.rehook && <span className="made-before">Made before your change</span>}
          <p className="spoken">"{h.spoken}"</p>
          <dl><div><dt>On-screen text</dt><dd>{h.onscreen}</dd></div><div><dt>First frame</dt><dd>{h.frame}</dd></div><div><dt>Payoff lands</dt><dd>{h.payoff}</dd></div></dl>
          <button className={`btn ${v.chosen === n ? 'primary' : ''}`} onClick={() => { const had = !!v.rehook; update(dd => { const x = findVideo(dd, v.id)!; x.chosen = n; x.rehook = null; }, had ? 'Hook picked. Re-hook cleared.' : 'Hook picked.'); }}>
            {v.chosen === n ? <>{Icon.check} Chosen</> : 'Pick this hook'}</button>
        </article>)}</div>
        : <div className="card" style={{ padding: '14px 16px' }}><p className="muted">Cody writes 3 to 5 hooks on the next agent pass.</p></div>}
      {v.chosen === 'own' && <div className="card" style={{ padding: 14 }}><span className="eyebrow">Your own hook</span><p className="spoken" style={{ fontWeight: 600, marginTop: 4 }}>"{v.ownHook}"</p></div>}
      <div><button className="btn" onClick={() => openSheet({ kind: 'own', id: v.id })}>Write my own hook</button></div>
    </section>

    {skit && <SkitRounds key={v.id} i={v} focus={part === 'rounds'} />}

    <section className="section"><h2>Storyboard</h2>
      <div className="card" style={{ padding: '14px 16px', display: 'grid', gap: 12 }}>
        {skit && !v.beats.length ? <p className="muted">A skit's beats and script come from the rounds above, once you settle one.</p>
          : v.beats.length ? <><p className="muted small">{skit ? 'From the skit round you settled.' : 'Drafted by Mark from whatever is here.'} {gaps.length ? 'Where your words would make it better, he marks it.' : 'Nothing waiting on you.'}</p><Beats i={v} /></>
          : <p className="muted">Mark drafts beats on the next pass with whatever is here, and marks where your words would make it better.</p>}
      </div></section>

    <section className="section"><h2>Gut check</h2>
      <p className="gut-key">Would they keep watching? Tap a light to change it; it cycles TBD, yes, not sure, no. <span><i style={{ background: 'var(--go)' }} />yes</span><span><i style={{ background: 'var(--caution)' }} />not sure</span><span><i style={{ background: 'var(--gut-no)' }} />no</span></p>
      <div className="gutlist">{PERSONAS.map(p => { const w = personaWants(d, p);
        const g = v.gut[p] ? GUT_CLASS[v.gut[p]!] : null;
        const cycle = () => update(dd => { const x = findVideo(dd, v.id)!; const order: (Gut | undefined)[] = [undefined, 'yes', 'not sure', 'no']; const nx = order[(order.indexOf(x.gut[p]) + 1) % 4]; if (nx) x.gut[p] = nx; else delete x.gut[p]; });
        return <div className="card gcard" key={p}>
          <span className="who">{p}<small>{w}</small></span>
          <button className={`gmark ${g ? g[0] : ''}`} onClick={cycle} aria-label={`Would ${p} keep watching? ${g ? g[1] : 'TBD'}. Tap to change.`}><i />{g ? g[1] : 'TBD'}</button>
          <p className="tip"><b>Director's tip</b>{tips[p]}{!v.tips && <span className="muted"> (placeholder until Orca's crew drafts one)</span>}</p></div>;
      })}</div>
    </section>
  </>;
}

export function IdeaPage({ id, part, video }: { id: string; part?: string; video?: string }) {
  const { data: d, ui } = useStore();
  const [note, setNote] = useState('');
  const i = findIdea(d, id);
  // A link to a video (Slack, Film) opens on that video.
  useEffect(() => { if (video) setUi({ videoOf: { ...getUi().videoOf, [id]: video } }); }, [id, video]);
  if (!i) return <><ProtoBar /><p style={{ marginTop: 20 }}>That idea isn't here. <button className="btn sm" onClick={() => go('ideas')}>Back to Ideas</button></p></>;
  const vs = videosOf(d, i.id);
  // Her last tap wins over the address (the effect above copies the address in once).
  const v = vs.find(x => x.id === (ui.videoOf[i.id] ?? video)) ?? vs[0] ?? null;
  const r = readiness(i);
  const backLabel = { ideas: 'Ideas', film: 'Film' }[ui.backTo];
  const pick = (vid: string) => setUi({ videoOf: { ...getUi().videoOf, [i.id]: vid } });

  return <>
    <ProtoBar />
    <button className="back" onClick={() => go(ui.backTo)}>{Icon.back} {backLabel}</button>
    <header style={{ padding: '6px 0 4px' }}>
      <h1 className="idea-title">{i.title}</h1>
      <div className="status-side">
        <span className="st">{i.status === 'proposed' ? 'new idea' : i.status}</span>
        {i.status !== 'accepted' && <button className="pillbtn" onClick={() => moveIdea(i.id, 'accepted')}>Accept</button>}
        {i.status !== 'rejected' && <button className="pillbtn" onClick={() => openSheet({ kind: 'reject', id: i.id })}>Reject</button>}
        {i.status === 'rejected' && <button className="pillbtn" onClick={() => moveIdea(i.id, 'proposed')}>Back to New</button>}
      </div>
      {i.status === 'rejected' && i.rejectNote && <p className="why" style={{ marginTop: 10 }}><b>Why not</b>{i.rejectNote}</p>}
    </header>

    <div className="top-row">
      <div className="card ready"><span className={`lamp ${r.level}`} aria-hidden="true"><i /><i /><i /></span>
        <div className="what"><strong>{LEVEL_TEXT[r.level]}</strong><span>{r.missing.length ? r.missing.join(' · ') : 'Nothing missing from you.'}</span></div></div>
      <button className="btn chatbtn" onClick={() => openSheet({ kind: 'chat', id: i.id })}>{Icon.chat} Chat about it</button>
    </div>

    <section className="section"><h2>The idea</h2>
      <div className="card brief">
        <IdeaPitch d={d} i={i} />
        <div className="bp-legend"><span><i />yours</span><span><i className="d" />drafted by an agent: tap to confirm or change</span></div>
        <div className="angle"><span className="eyebrow">The angle {i.drafted.includes('summary') && <span className="drafted">drafted</span>}</span>
          <button onClick={() => openSheet({ kind: 'text', id: i.id, k: 'summary' })}>{i.summary || <span className="muted">Add the angle</span>}</button></div>
        <div className="links">
          <div className="linkrow"><span className="k">Source</span><span>{i.sourceLink ? <a href={i.sourceLink.url} target="_blank" rel="noopener noreferrer">{i.sourceLink.label} {Icon.link}</a>
            : <span className="muted">{({ experience: 'Your own experience. No link.', agent: 'Your notes', research: 'Research', client: 'A client story. No link.', read: 'No link yet' } as Record<string, string>)[i.origin] || 'None yet'}</span>}</span></div>
          <div className="linkrow"><span className="k">Brief</span><span>{i.brief ? <span className="mono">{i.brief}</span> : <span className="muted">Orca writes the brief on the next pass</span>}</span></div>
          {i.links.map((l, n) => <div className="linkrow" key={n}><span className="k">{l.label}</span><span><LinkOrPath url={l.url} /></span></div>)}
          <div><button className="btn sm ghost" onClick={() => openSheet({ kind: 'links', id: i.id })}>{i.links.length ? 'Edit links and references' : 'Add a link or reference'}</button></div>
        </div>
        {i.safety === 'blinded' && <div className="nox"><img className="felt-c" src={asset('nox')} alt="Nox the felt owl" /><span><strong>Blinded.</strong> Say "a team I worked with." No names on screen.</span></div>}
      </div>
    </section>

    <section className="section"><h2>Notes</h2>
      <div className="card">{i.notes.length ? i.notes.map((n, k) => <div className="note" key={k}><span className="who" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>{/^You/.test(n.who) && <img className="peg-xs" src={PEG} alt="" />}{n.who}</span><p>{n.text}</p></div>)
        : <div className="note"><p className="muted">No notes yet. Your replies in Slack, decisions and what comes up while you work on it land here, so the take stays clean.</p></div>}
        <div className="note"><label className="who" htmlFor={'note-' + i.id}>Add a note</label>
          <form style={{ display: 'flex', gap: 8 }} onSubmit={e => { e.preventDefault(); const t = note.trim(); if (!t) return; update(dd => { findIdea(dd, i.id)!.notes.push({ who: `You in the app, ${md(today())}`, text: t }); }); setNote(''); }}>
            <input type="text" id={'note-' + i.id} value={note} onChange={e => setNote(e.target.value)} placeholder="Tighter open, start on the letter" /><button className="btn" type="submit">Add</button></form></div>
      </div></section>

    <section className="section" id="videos"><h2>Videos <span className="count-pill num">{vs.length}</span></h2>
      <div className="chips" role="tablist" aria-label="Videos of this idea">
        {vs.map(x => <button key={x.id} role="tab" className={`vchip ${x.status === 'cancelled' ? 'retired' : ''}`} aria-selected={v?.id === x.id} style={v?.id === x.id ? { outline: '2px solid var(--ink)' } : undefined}
          onClick={() => pick(x.id)}>{videoName(d, x)} <small className="muted">· {x.status}{x.workDate ? `, ${md(x.workDate)}` : ''}</small></button>)}
        {i.status !== 'rejected' && <button className="chipbtn" onClick={() => openSheet({ kind: 'addVideo', id: i.id })}>{Icon.plus} Add a video</button>}
      </div>
      {!v && <div className="card" style={{ padding: '14px 16px' }}><p className="muted">{i.status === 'rejected' ? 'Rejected ideas have no videos.' : 'No video yet. Add one when you know how you\'d make it: pick a format, and Orca drafts the rest.'}</p></div>}
    </section>
    {v && <VideoPart d={d} i={i} v={v} part={part} />}
    <div style={{ height: 12 }} />
  </>;
}

/* ---------- Sheets for the Idea page ---------- */
/** The idea or the video a field lives on. */
const ownerOf = (d: Data, id: string, k: string): Idea | Video | undefined => (VIDEO_KEYS.has(k) || k.startsWith('look.') ? findVideo(d, id) : findIdea(d, id));
/** The idea a field's owner belongs to (for a new take's or story's pillar). */
const ideaOf = (d: Data, o: Idea | Video) => ('ideaId' in o ? findIdea(d, o.ideaId) : o);

export function FieldSheet({ id, k }: { id: string; k: string }) {
  const { data: d } = useStore();
  const [newVal, setNewVal] = useState('');
  if (k === 'channels') return <ChannelsSheet id={id} />;
  if (k === 'innerWorld') return <InnerWorldSheet id={id} />;
  const o = ownerOf(d, id, k);
  if (!o) return null;
  let opts: string[];
  if (k === 'pillar') opts = d.pillars.map(p => p.name);
  else if (k === 'take') opts = Object.keys(d.takes);
  else if (k === 'story') opts = ['', ...Object.keys(d.stories)];
  else if (k === 'series') opts = [NO_SERIES, ...d.opts.series];
  else opts = d.opts[k as OptKey] ?? [];
  // Story: '' is the decision "no story"; nothing is pressed while it isn't picked yet.
  const curVal = k === 'story' && !(o as Idea).story && !(o as Idea).noStory ? '\u0000' : String((o as unknown as Record<string, unknown>)[k] ?? '');
  // A retired value stays on this one until she picks another; it isn't offered to anything new.
  if (curVal && curVal !== '\u0000' && !opts.includes(curVal) && k !== 'take' && k !== 'story' && !(k === 'series' && curVal === NO_SERIES)) opts = [curVal, ...opts];
  const drafted = o.drafted.includes(k);
  const label = (x: string) => k === 'take' ? <><span>#{x} {d.takes[+x].short}</span><small>{d.takes[+x].text}</small></>
    : k === 'type' && TYPE_HELP[x] ? <><span>{x}</span><small>{TYPE_HELP[x]}</small></>
    : k === 'format' ? <><span>{x}</span>{d.difficulty[x] ? <small>difficulty {d.difficulty[x]}: {DIFFICULTY_TEXT[d.difficulty[x]]}</small> : null}</>
    : k === 'action' ? <><span>{x}</span>{FUNNEL[x] ? <small>{FUNNEL[x]} of the funnel</small> : null}</>
    : k === 'story' ? (x ? <>{d.stories[x].title} <small>{d.stories[x].onCamera}</small></> : <><span>N/A</span><small>It doesn't need a story from the bank.</small></>)
    : k === 'series' ? (x !== NO_SERIES ? <>{x} <small>next: episode {nextEp(d, x, o as Video)}</small></> : 'Not part of a series')
    : <>{x}{isRetired(d, k, x) ? <small> (retired)</small> : null}</>;
  const col = (x: string) => k === 'take' || (k === 'type' && TYPE_HELP[x]) || (k === 'story' && !x) || ((k === 'format' && d.difficulty[x]) || (k === 'action' && FUNNEL[x]));
  const idea = ideaOf(d, o);
  return <Sheet>
    <h3>{LABEL[k]}</h3>
    <p className="hint">{REHOOK[k] ? (VIDEO_KEYS.has(k) ? 'Changing this sets re-hook needed on this video.' : 'Changing this sets re-hook needed on every video of this idea not filmed yet.') : 'Changing this keeps the hooks as they are.'}{drafted ? ' Drafted by an agent: confirm it or pick another.' : ''}{k === 'take' || k === 'story' ? ' From your bank.' : ''}</p>
    {curVal && curVal !== '\u0000' && isRetired(d, k, curVal) && <p className="hint">"{curVal}" is retired. It stays here until you pick another.</p>}
    <div className="optlist">
      {k === 'type' && <p className="muted small">A week aims for 3 authority, 2 storyline, 1 personality and 1 follow the signal.</p>}
      {opts.map(x => <button key={x || 'none'} className={`opt${col(x) ? ' col' : ''}`} aria-pressed={curVal === x} onClick={() => { closeSheet(); setField(id, k, x); }}><span>{label(x)}</span></button>)}
      {(k === 'series' || k === 'take' || k === 'story') && <form className="opt" style={{ gap: 8 }} onSubmit={e => {
        e.preventDefault(); const val = newVal.trim(); if (!val) return; closeSheet();
        if (k === 'take') { let n = 0; update(dd => { n = addTake(dd, val, idea?.pillar ?? ''); }); toast(`Saved to your takes bank as #${n}.`); setField(id, 'take', String(n)); }
        else if (k === 'story') { let key = ''; update(dd => { key = addStory(dd, val, idea?.pillar ?? ''); }); toast('Saved to your story bank, blinded.'); setField(id, 'story', key); }
        else if (val.toLowerCase() === NO_SERIES) { toast('"none" is reserved for "not part of a series". Pick another name.'); return; }
        else { update(dd => { if (!dd.opts.series.includes(val)) { dd.opts.series.push(val); addVersion(dd, 'Series added', { field: 'Series', from: '', to: `Added "${val}"` }); } }); setField(id, 'series', val); }
      }}>
        <input type="text" value={newVal} onChange={e => setNewVal(e.target.value)} aria-label={k === 'take' ? 'New take' : k === 'story' ? 'New story' : 'New series name'} placeholder={k === 'take' ? 'Add a new take, in your words' : k === 'story' ? 'Add a new story: its title, in your words' : 'New series name'} style={{ border: 0, padding: 0 }} />
        <button className="btn sm" type="submit">Add</button></form>}
      {k === 'take' && <p className="muted small">A new take is saved to your takes bank as #{nextTakeNumber(d)}, in your words.</p>}
      {k === 'story' && <p className="muted small">A new story is saved to your story bank, blinded until you say otherwise. Add what you remember and what's missing later, or with the story interview.</p>}
    </div>
    {drafted && <div className="sheet-actions"><button className="btn primary" onClick={() => { closeSheet(); setField(id, k, curVal); }}>Confirm as drafted</button></div>}
  </Sheet>;
}

export function TextSheet({ id, k }: { id: string; k: string }) {
  const d = getData();
  const isLook = k.startsWith('look.');
  const cur = isLook ? findVideo(d, id)!.look[k.slice(5) as keyof Video['look']] : k === 'label' ? findVideo(d, id)!.label : findIdea(d, id)!.summary;
  const [v, setV] = useState(cur);
  const label = isLook ? LOOK.find(l => 'look.' + l[0] === k)![1] : k === 'label' ? 'Label' : 'The angle';
  const hint = k === 'summary' ? 'Changing the angle sets re-hook needed on every video of this idea not filmed yet.' : k === 'label' ? 'A short name for this video, like "as a skit" or "LinkedIn carousel". Blank shows its format.' : "Look changes don't affect hooks.";
  return <Sheet>
    <h3>{label}</h3><p className="hint">{hint}</p>
    {k === 'label' ? <input type="text" autoFocus value={v} onChange={e => setV(e.target.value)} /> : <textarea autoFocus value={v} onChange={e => setV(e.target.value)} />}
    <div className="sheet-actions"><button className="btn ghost" onClick={closeSheet}>Cancel</button><button className="btn primary" onClick={() => { closeSheet(); setField(id, k, v.trim()); }}>Save</button></div>
  </Sheet>;
}

/** A video's dates. Work date and planned post date fill each other in when one is blank (D: work date and post date). */
export function DateSheet({ id, mode }: { id: string; mode: 'work' | 'post' | 'schedule' | 'posted' }) {
  const v0 = findVideo(getData(), id)!;
  const t = today();
  const [v, setV] = useState(mode === 'posted' ? (v0.postDate && v0.postDate <= t ? v0.postDate : t) : mode === 'work' ? v0.workDate || v0.postDate || t : v0.postDate || v0.workDate || t);
  const text = {
    work: ['Work date', "The day you make it: film, record or build. If it has no post date yet, it gets the same day. A work date puts it on deck.", 'Save'],
    post: ['Planned post date', 'The day you plan it to go out. If it has no work date yet, it gets the same day. The status stays as it is.', 'Save'],
    schedule: ['When does it post?', 'Scheduled means edited and waiting to publish. It moves to published on its own after this date.', 'Schedule it'],
    posted: ['When did it go live?', 'Marks it published on the day it went up, even if that was a while ago.', 'Mark published'],
  }[mode];
  function save() {
    closeSheet();
    if (mode === 'work' || mode === 'post') { setDate(id, mode, v); return; }
    if (mode === 'posted') update(dd => { const x = findVideo(dd, id)!; x.postDate = v; x.status = 'published'; }, `Published ${wmd(v)}.`, true);
    else update(dd => { const x = findVideo(dd, id)!; x.postDate = v; x.status = 'scheduled'; }, v <= t ? 'That date has passed, so it shows as published.' : `Scheduled. Posts ${wmd(v)}.`, true);
  }
  const clear = mode === 'work' ? v0.workDate : mode === 'post' ? v0.postDate : null;
  return <Sheet>
    <h3>{text[0]}</h3><p className="hint">{text[1]}</p>
    <label htmlFor="sheet-date" className="small" style={{ fontWeight: 600, display: 'block', marginBottom: 6 }}>{mode === 'posted' ? 'Went live' : mode === 'work' ? 'Work date' : 'Post date'}</label>
    <input type="date" id="sheet-date" value={v} max={mode === 'posted' ? t : undefined} onChange={e => setV(e.target.value)} />
    <div className="sheet-actions">{clear && <button className="btn ghost" onClick={() => { closeSheet(); setDate(id, mode as 'work' | 'post', null); }}>Clear it</button>}
      <button className="btn ghost" onClick={closeSheet}>Cancel</button>
      <button className="btn primary" disabled={!v || (mode === 'posted' && v > t)} onClick={save}>{text[2]}</button></div>
  </Sheet>;
}

export function OwnHookSheet({ id }: { id: string }) {
  const v0 = findVideo(getData(), id)!;
  const [v, setV] = useState(v0.ownHook || '');
  return <Sheet>
    <h3>Write my own hook</h3><p className="hint">Your first spoken line. It replaces the picked option and clears re-hook needed.</p>
    <textarea autoFocus value={v} onChange={e => setV(e.target.value)} />
    <div className="sheet-actions"><button className="btn ghost" onClick={closeSheet}>Cancel</button>
      <button className="btn primary" onClick={() => { const t = v.trim(); if (!t) return; closeSheet(); update(dd => { const x = findVideo(dd, id)!; x.ownHook = t; x.chosen = 'own'; x.rehook = null; }, 'Your hook is chosen.'); }}>Use this hook</button></div>
  </Sheet>;
}

/** Add a video to an idea: pick a format. Orca drafts the rest, marked drafted until she confirms. */
export function AddVideoSheet({ id }: { id: string }) {
  const { data: d } = useStore();
  const i = findIdea(d, id)!;
  const [label, setLabel] = useState('');
  function add(format: string) {
    closeSheet();
    let vid = '';
    update(dd => { const v = addVideo(dd, id, format); v.label = label.trim(); vid = v.id; }, `Added a ${format || 'new'} video. Orca drafts the rest.`, true);
    setUi({ videoOf: { ...getUi().videoOf, [id]: vid } });
    go('idea-' + encodeURIComponent(id) + '/' + encodeURIComponent(vid));
  }
  return <Sheet>
    <h3>Add a video</h3><p className="hint">Another way to make "{i.title}". Pick its format; it starts in backlog until you give it a work date.</p>
    <input type="text" value={label} onChange={e => setLabel(e.target.value)} placeholder="Label (optional): as a skit, LinkedIn carousel" aria-label="Label" style={{ marginBottom: 10 }} />
    <div className="optlist">{d.opts.format.map(f => <button key={f} className="opt col" onClick={() => add(f)}>
      <span><span>{f}</span>{d.difficulty[f] ? <small>difficulty {d.difficulty[f]}: {DIFFICULTY_TEXT[d.difficulty[f]]}</small> : null}</span></button>)}
      <button className="opt" onClick={() => add('')}><span>Not sure yet</span></button></div>
  </Sheet>;
}

/* "Chat about it" (D50): a page can't open iTerm on its own, so the prototype gives a command to copy.
 * Later: an "Open in iTerm" button on the session manager (localhost:7433); then a queued request via Supabase. */
const shq = (s: string) => `'${s.replace(/'/g, `'\\''`)}'`;
export function ChatSheet({ id }: { id: string }) {
  const d = getData(); const i = findIdea(d, id)!;
  const vs = videosOf(d, id);
  const v = vs.find(x => x.id === getUi().videoOf[id]) ?? vs[0];
  const r = readiness(i);
  const prompt = [
    `Act as the producer for my daily TikTok. Let's work on this idea together.`,
    `Idea: ${i.title} (id ${i.id}, ${i.status}, ${vs.length} video${vs.length === 1 ? '' : 's'}).`,
    i.summary && `Angle: ${i.summary}`,
    `Pillar ${i.pillar || 'not set'}, take ${i.take ? `#${i.take} "${d.takes[i.take]?.text}"` : 'not set'}${i.drafted.includes('take') ? ' (drafted)' : ''}.`,
    v && `Video ${v.id}: format ${v.format || 'not set'}, style ${v.style || 'not set'}, feeling ${v.feeling || 'not set'}, action ${v.action || 'not set'}, status ${v.status}${v.workDate ? `, work date ${v.workDate}` : ''}.`,
    i.safety === 'blinded' && 'Client story: blinded. Never name the client.',
    `Readiness ${r.level}: ${r.missing.join('; ') || 'nothing missing'}.`,
    `Start by asking me what's missing from me, one question at a time.`,
  ].filter(Boolean).join(' ');
  const cmd = `cd ~/Projects/mellonhead && claude ${shq(prompt)}`;
  const [copied, setCopied] = useState(false);
  return <Sheet>
    <h3>Chat about it <span className="stub">prototype</span></h3>
    <p className="hint">Opens Claude in iTerm with this idea loaded. Copy the command and paste it into iTerm. The producer agent isn't built yet, so this starts plain Claude in your mellonhead folder with a producer brief.</p>
    <div className="cmd">{cmd}</div>
    <div className="sheet-actions">
      <a className="btn ghost" href="http://localhost:7433" target="_blank" rel="noopener noreferrer">Session manager {Icon.link}</a>
      <button className="btn primary" onClick={async () => { try { await navigator.clipboard.writeText(cmd); setCopied(true); } catch { toast("Couldn't copy here. Select the text and copy it."); } }}>{copied ? <>{Icon.check} Copied</> : 'Copy command'}</button>
    </div>
    <p className="muted small" style={{ marginTop: 10 }}>Next: an "Open in iTerm" button on your session manager. After Supabase: a request your Mac picks up, which also works from your phone.</p>
  </Sheet>;
}

/** A web link opens in a new tab; a repo path shows as text to copy. */
function LinkOrPath({ url }: { url: string }) {
  return /^https?:\/\//i.test(url) ? <a href={url} target="_blank" rel="noopener noreferrer">{url.replace(/^https?:\/\/(www\.)?/i, '').slice(0, 48)} {Icon.link}</a> : <span className="mono">{url}</span>;
}

/* Links beyond the brief and the source: short brief, story card, storyboard, hooks file, assets. */
export function LinksSheet({ id }: { id: string }) {
  const { data: d } = useStore();
  const i = findIdea(d, id)!;
  const [label, setLabel] = useState('');
  const [url, setUrl] = useState('');
  return <Sheet>
    <h3>Links and references</h3>
    <p className="hint">The brief and the source have their own places. Add anything useful for building it out: a story card, research, a chat, assets. A web link or a path in the repo.</p>
    <div className="optlist">
      {i.links.map((l, n) => <div className="opt" key={n} style={{ justifyContent: 'space-between', gap: 8 }}>
        <span style={{ minWidth: 0, overflowWrap: 'anywhere' }}><b>{l.label}</b> <small><LinkOrPath url={l.url} /></small></span>
        <button className="btn sm ghost" onClick={() => update(dd => { const x = findIdea(dd, id)!; x.links = x.links.filter((_, k) => k !== n); }, `Removed "${l.label}".`)}>Remove</button></div>)}
      <form className="opt" style={{ display: 'grid', gap: 8 }} onSubmit={e => {
        e.preventDefault(); const u = url.trim(); if (!u) return;
        const lb = label.trim() || u.split('/').filter(Boolean).pop() || u;
        update(dd => { findIdea(dd, id)!.links.push({ label: lb, url: u }); }, `Added "${lb}".`); setLabel(''); setUrl('');
      }}>
        <input type="text" value={label} onChange={e => setLabel(e.target.value)} placeholder="What it is (story card, storyboard)" aria-label="Link label" />
        <input type="text" value={url} onChange={e => setUrl(e.target.value)} placeholder="https://... or marketing/tiktok/..." aria-label="Link or path" />
        <button className="btn sm" type="submit">Add</button></form>
    </div>
  </Sheet>;
}

/* Channels: pick any. The list is in Config. */
function ChannelsSheet({ id }: { id: string }) {
  const { data: d } = useStore();
  const i = findVideo(d, id)!;
  const drafted = i.drafted.includes('channels');
  const opts = [...d.opts.channel, ...i.channels.filter(c => !d.opts.channel.includes(c))];
  const toggle = (c: string) => update(dd => {
    const x = findVideo(dd, id)!;
    x.channels = x.channels.includes(c) ? x.channels.filter(y => y !== c) : opts.filter(o => o === c || x.channels.includes(o));
    x.drafted = x.drafted.filter(f => f !== 'channels');
  });
  return <Sheet>
    <h3>Channels</h3>
    <p className="hint">Pick every channel it's planned for. Changing this keeps the hooks as they are.{drafted ? ' Drafted by an agent: confirm it or change it.' : ''}</p>
    <div className="optlist">{opts.map(c => <button key={c} className="opt" aria-pressed={i.channels.includes(c)} onClick={() => toggle(c)}>
      <span>{c}{isRetired(d, 'channel', c) ? <small> (retired)</small> : null}</span></button>)}</div>
    <div className="sheet-actions">{drafted && <button className="btn" onClick={() => update(dd => { const x = findVideo(dd, id)!; x.drafted = x.drafted.filter(f => f !== 'channels'); }, 'Confirmed.')}>Confirm as drafted</button>}
      <button className="btn primary" onClick={closeSheet}>Done</button></div>
  </Sheet>;
}

/* Which parts of the person's inner world it speaks to (from Config). Optional; pick any. */
function InnerWorldSheet({ id }: { id: string }) {
  const { data: d } = useStore();
  const i = findVideo(d, id)!;
  const iw = d.config.innerWorld ?? {};
  const keys = (Object.keys(INNER_WORLD_LABEL) as (keyof InnerWorld)[]).filter(k => iw[k]);
  const toggle = (k: keyof InnerWorld) => update(dd => {
    const x = findVideo(dd, id)!;
    // Adding keeps whatever was there (an agent's pick, or a field since blanked in Config), in Config's order.
    const order = Object.keys(INNER_WORLD_LABEL);
    x.innerWorld = x.innerWorld.includes(k) ? x.innerWorld.filter(y => y !== k) : [...x.innerWorld, k].sort((a, b) => order.indexOf(a) - order.indexOf(b));
    x.drafted = x.drafted.filter(f => f !== 'innerWorld');
  });
  return <Sheet>
    <h3>Speaks to</h3>
    <p className="hint">Optional. Which part of the person's inner world this one connects to. From Config.</p>
    <div className="optlist">{keys.map(k => <button key={k} className="opt col" aria-pressed={i.innerWorld.includes(k)} onClick={() => toggle(k)}>
      <span><span>{INNER_WORLD_LABEL[k]}</span><small>{iw[k]}</small></span></button>)}</div>
    <div className="sheet-actions"><button className="btn primary" onClick={closeSheet}>Done</button></div>
  </Sheet>;
}
