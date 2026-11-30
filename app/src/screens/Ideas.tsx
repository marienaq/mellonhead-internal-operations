import { useState } from 'react';
import type { Data, Idea, Origin, Status, Video } from '../lib/types';
import { addTake, moveIdea, nextTakeNumber, readiness, videoName } from '../lib/logic';
import { closeSheet, getData, openSheet, setUi, toast, update, useStore, videosOf } from '../lib/store';
import { currentScreen, go } from '../lib/router';
import { Band, Icon, PillarChip, ProtoBar, ReadyDot, Sheet, SrcLine, asset } from '../components/ui';

export function openIdea(id: string, video?: string) {
  const s = currentScreen();
  if (s === 'ideas' || s === 'film') setUi({ backTo: s });
  go('idea-' + encodeURIComponent(id) + (video ? '/' + encodeURIComponent(video) : ''));
}

const ORDER: Status[] = ['published', 'scheduled', 'in progress', 'on deck', 'backlog', 'proposed', 'cancelled'];
/** "2 videos: 1 published, 1 on deck", or "No video yet". */
export function videosLine(d: Data, i: Idea) {
  const vs = videosOf(d, i.id);
  if (!vs.length) return 'No video yet';
  const n = ORDER.map(s => [s, vs.filter(v => v.status === s).length] as const).filter(([, k]) => k);
  return `${vs.length} video${vs.length > 1 ? 's' : ''}: ${n.map(([s, k]) => `${k} ${s}`).join(', ')}`;
}

function IdeaCard({ d, i }: { d: Data; i: Idea }) {
  const rehook = videosOf(d, i.id).some(v => v.rehook);
  return <article className="card idea-card">
    {rehook && <span className="rehook-badge">Re-hook needed</span>}
    <h3>{i.title}</h3>
    <div className="idea-meta"><PillarChip d={d} p={i.pillar} /></div>
    <ReadyDot i={i} />
    <SrcLine i={i} />
    {i.status === 'rejected' ? <p className="why"><b>Why not</b>{i.rejectNote || 'No note'}</p> : <p className="hookline">{videosLine(d, i)}</p>}
    <div className="card-actions">
      {i.status === 'proposed' && <>
        <button className="btn sm go" onClick={() => moveIdea(i.id, 'accepted')}>Accept</button>
        <button className="btn sm" onClick={() => openSheet({ kind: 'reject', id: i.id })}>Reject</button></>}
      {i.status === 'accepted' && <button className="btn sm" onClick={() => openSheet({ kind: 'addVideo', id: i.id })}>{Icon.plus} Add a video</button>}
      {i.status === 'rejected' && <button className="btn sm" onClick={() => moveIdea(i.id, 'proposed')}>Bring back</button>}
      <button className="btn sm open" onClick={() => openIdea(i.id)}>Open {Icon.chev}</button>
    </div>
  </article>;
}

/** A video an agent proposed, waiting on her: opens on its idea's page, showing that video. */
function ProposedVideoCard({ d, v }: { d: Data; v: Video }) {
  const i = d.ideas.find(x => x.id === v.ideaId);
  return <article className="card idea-card">
    {v.rehook && <span className="rehook-badge">Re-hook needed</span>}
    <h3>{i?.title ?? v.ideaId}</h3>
    {i && <div className="idea-meta"><PillarChip d={d} p={i.pillar} /></div>}
    <p className="hookline">Proposed video: {videoName(d, v)}</p>
    <div className="card-actions">
      <button className="btn sm open" onClick={() => openIdea(v.ideaId, v.id)}>Open {Icon.chev}</button>
    </div>
  </article>;
}

export function IdeasScreen() {
  const { data: d, ui } = useStore();
  const tabs: [Exclude<typeof ui.ideasTab, 'videos'>, string][] = [['proposed', 'New'], ['accepted', 'Accepted'], ['rejected', 'Rejected']];
  const order = { red: 0, yellow: 1, green: 2 };
  const proposedVideos = d.videos.filter(v => v.status === 'proposed').sort((a, b) => (b.added || 0) - (a.added || 0));
  const list = d.ideas.filter(i => i.status === ui.ideasTab)
    .sort((a, b) => (b.added || 0) - (a.added || 0) || order[readiness(a).level] - order[readiness(b).level]);
  const nNew = d.ideas.filter(i => i.status === 'proposed').length;
  const nVideos = proposedVideos.length;
  return <>
    <ProtoBar />
    <Band pos="18% 62%" />
    <header className="screen-head">
      <div><p className="eyebrow">Idea bank</p><h1>Ideas</h1></div>
      <button className="btn primary" onClick={() => openSheet({ kind: 'add' })}>{Icon.plus} Add an idea</button>
    </header>
    <div className="card agent-note"><img className="felt-c" src={asset('bev')} alt="Bev, the felt beaver" />
      <p><strong>{nNew} new idea{nNew === 1 ? '' : 's'} waiting on you{nVideos ? `, and ${nVideos} proposed video${nVideos === 1 ? '' : 's'}` : ''}</strong><span className="muted">Accept an idea to make it, as many times and ways as you like. Each video has its own format, work date and post date. A rejection note helps the next pitch.</span></p></div>
    <div className="tabs" role="tablist" style={{ marginTop: 18 }}>
      {tabs.map(([k, l]) => <button key={k} role="tab" aria-selected={ui.ideasTab === k} onClick={() => setUi({ ideasTab: k })}>{l} <span className="count-pill num">{d.ideas.filter(i => i.status === k).length}</span></button>)}
      <button role="tab" aria-selected={ui.ideasTab === 'videos'} onClick={() => setUi({ ideasTab: 'videos' })}>Proposed videos <span className="count-pill num">{nVideos}</span></button>
    </div>
    <div className="section" style={{ marginTop: 14 }}>
      {ui.ideasTab === 'videos' ? (proposedVideos.length
        ? <div className="idea-grid">{proposedVideos.map(v => <ProposedVideoCard key={v.id} d={d} v={v} />)}</div>
        : <div className="card empty"><img className="felt-c" src={asset('bev')} alt="" style={{ width: 72, height: 72 }} /><p><strong>Nothing here</strong></p>
          <p className="muted small">Videos an agent suggests land here until you say yes or no on the idea's page.</p></div>)
      : list.length ? <div className="idea-grid">{list.map(i => <IdeaCard key={i.id} d={d} i={i} />)}</div>
        : <div className="card empty"><img className="felt-c" src={asset('bev')} alt="" style={{ width: 72, height: 72 }} /><p><strong>Nothing here</strong></p>
          <p className="muted small">{ui.ideasTab === 'rejected' ? 'Ideas you reject land here with your note.' : ui.ideasTab === 'accepted' ? 'Ideas you said yes to land here, made or not yet.' : 'All caught up. Orca pitches new ones Sunday night.'}</p></div>}
    </div>
    <p className="example-note">Readiness: green, your take and a story or source; yellow, one of the two; red, mostly drafted.</p>
  </>;
}

/* ---------- Sheets that start from Ideas ---------- */
export function RejectSheet({ id }: { id: string }) {
  const i = getData().ideas.find(x => x.id === id)!;
  const [note, setNote] = useState('');
  return <Sheet>
    <h3>Why not?</h3><p className="hint">A short note helps the next pitch. "{i.title}"</p>
    <textarea id="reject-note" autoFocus value={note} onChange={e => setNote(e.target.value)} placeholder="Not my voice, or did one like it last week" />
    <div className="quick">{['Not my voice', 'Too much like last week', 'Too negative', 'Not for Alex', 'Dunks on someone'].map(q =>
      <button key={q} onClick={() => setNote(n => (n ? n.replace(/\.?\s*$/, '. ') + q : q))}>{q}</button>)}</div>
    <div className="sheet-actions"><button className="btn ghost" onClick={closeSheet}>Cancel</button>
      <button className="btn primary" onClick={() => { closeSheet(); moveIdea(id, 'rejected', note.trim() || 'No note'); }}>Reject</button></div>
  </Sheet>;
}

/* ---------- Add an idea: four things (F2) ---------- */
export function AddIdeaSheet() {
  const d = getData();
  const [src, setSrc] = useState<Origin>('experience');
  const [title, setTitle] = useState('');
  const [link, setLink] = useState('');
  const [text, setText] = useState('');
  const [take, setTake] = useState('');
  const [newTake, setNewTake] = useState('');
  const [toBank, setToBank] = useState(true);
  const [dest, setDest] = useState<'proposed' | 'accepted'>('accepted');
  const sources: [Origin, string][] = [['experience', 'Something that happened to me'], ['read', 'Something I read'], ['research', 'Research'], ['client', 'A client story']];
  const needsLink = src === 'read' || src === 'research';
  const textLabel = src === 'experience' || src === 'client' ? 'What happened, in your words' : src === 'read' ? 'What is the story, and why did it catch you?' : 'What did you find?';

  function save() {
    if (!title.trim()) { toast('Add a working title to save it.'); document.getElementById('add-title')?.focus(); return; }
    const id = 'new-' + Date.now();
    const before = getData(); // every update clones, so this copy stays as it was: Undo restores it
    let takeN: number | null = null;
    update(dd => {
      if (take === 'new' && newTake.trim()) takeN = addTake(dd, newTake.trim());
      else if (take && take !== 'new') takeN = Number(take);
      let sourceLink = null;
      if (link.trim() && needsLink) { let label = link.trim(); try { label = new URL(label).hostname.replace(/^www\./, ''); } catch { /* keep as typed */ } sourceLink = { label, url: link.trim() }; }
      const storyKey = src === 'experience' && toBank ? 'own-' + id : null;
      if (storyKey) dd.stories[storyKey] = { title: title.trim(), pillar: '', known: text.trim(), missing: 'Drafted by agents on the next pass', onCamera: 'ready' };
      dd.ideas.push({
        id, title: title.trim(), status: dest, summary: text.trim(), pillar: '', harmHelp: '',
        take: takeN, story: storyKey, safety: src === 'client' ? 'blinded' : 'clear', origin: src, brief: '', sourceLink, noStory: false, links: [],
        drafted: [], added: Date.now(),
        notes: [{ who: 'You in the app', text: 'Added by hand.' + (storyKey ? ' Saved to the story bank too.' : '') }],
      });
    });
    closeSheet();
    setUi({ ideasTab: dest });
    const n = takeN && take === 'new' ? `Take #${takeN} saved to your bank. ` : '';
    toast(n + 'Saved. Add a video when you know how you\'d make it; Orca drafts the rest.', before);
    if (currentScreen() !== 'ideas') go('ideas');
  }
  return <Sheet>
    <h3>Add an idea</h3><p className="hint">Four things now. Agents draft the rest (pillar, then each video's format, hooks and storyboard), marked drafted until you confirm.</p>
    <form className="form" onSubmit={e => { e.preventDefault(); save(); }}>
      <div><span className="lbl">Where did it come from?</span><div className="optlist">{sources.map(([k, l]) =>
        <button type="button" key={k} className="opt" aria-pressed={src === k} onClick={() => setSrc(k)}>{l}</button>)}</div></div>
      <div><label htmlFor="add-title">Working title</label><input type="text" id="add-title" value={title} onChange={e => setTitle(e.target.value)} placeholder={src === 'experience' ? 'The day the team stopped using the agents' : 'Boss wants AI in every performance review'} /></div>
      {needsLink && <div><label htmlFor="add-link">Link to the {src === 'read' ? 'post or article' : 'research'} <span className="opt-l">(optional; it counts as a source)</span></label><input type="url" id="add-link" value={link} onChange={e => setLink(e.target.value)} placeholder="https://" /></div>}
      <div><label htmlFor="add-text">{textLabel}</label><textarea id="add-text" value={text} onChange={e => setText(e.target.value)} placeholder="Talk it out. Dictation works here." /></div>
      <div><label htmlFor="add-take">Your take <span className="opt-l">(optional: pick one from your takes bank, or add a new one)</span></label>
        <select id="add-take" value={take} onChange={e => setTake(e.target.value)}>
          <option value="">I'll add it later</option>
          {Object.entries(d.takes).map(([n, t]) => <option key={n} value={n}>#{n} {t.short}</option>)}
          <option value="new">Add a new take...</option>
        </select>
        {take === 'new' && <><input type="text" value={newTake} onChange={e => setNewTake(e.target.value)} autoFocus placeholder="Say it the way you'd say it on camera" style={{ marginTop: 8 }} />
          <p className="muted small" style={{ marginTop: 4 }}>Saved to your takes bank as #{nextTakeNumber(d)}.</p></>}
      </div>
      {src === 'experience' && <button type="button" className="switch" role="switch" aria-checked={toBank} onClick={() => setToBank(!toBank)}><span className="sw" />Also save to my story bank</button>}
      <div><span className="lbl">Where it goes</span><span className="seg" role="group">{([['accepted', 'Accepted: I want to make it'], ['proposed', 'New: decide later']] as const).map(([k, l]) =>
        <button type="button" key={k} aria-pressed={dest === k} onClick={() => setDest(k)}>{l}</button>)}</span></div>
    </form>
    <div className="sheet-actions"><button className="btn ghost" onClick={closeSheet}>Cancel</button><button className="btn primary" onClick={save}>Save idea</button></div>
  </Sheet>;
}
