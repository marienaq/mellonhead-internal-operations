/* The one-idea-one-video shape the seed data is written in, and the split into ideas and videos.
 * Same rules as the database migration (supabase/migrations/20261128120000_videos.sql), so the local prototype
 * looks like the real data after it. */
import type { Beat, Gut, Hook, Idea, InnerWorld, Look, Note, Origin, Persona, Rehook, ScriptLine, Video } from './types';

export interface LegacyIdea {
  id: string; title: string;
  status: 'proposed' | 'on deck' | 'in progress' | 'scheduled' | 'published' | 'backlog' | 'rejected';
  week: string | null; postDate: string | null; summary: string;
  pillar: string; type: string; style: string; onCamera: string; voice: string;
  feeling: string; harmHelp: string; cta: string; ctaLink?: string;
  take: number | null; story: string | null; noStory: boolean;
  series: string; ep: number | null; safety: 'blinded' | 'clear'; origin: Origin; brief: string;
  sourceLink: { label: string; url: string } | null;
  channels: string[]; links: { label: string; url: string }[]; innerWorld: (keyof InnerWorld)[];
  hooks: Hook[]; chosen: number | 'own' | null; ownHook?: string; rehook: Rehook | null; beats: Beat[];
  gut: Partial<Record<Persona, Gut>>; tips: Record<Persona, string> | null; notes: Note[]; drafted: string[];
  script: ScriptLine[]; prep: string[]; slate: string; look: Look; rejectNote?: string; added?: number; past?: boolean;
}

const IDEA_DRAFTED = new Set(['pillar', 'take', 'story', 'summary', 'harmHelp', 'safety']);
const VIDEO_DRAFTED = new Set(['type', 'style', 'voice', 'feeling', 'series', 'channels', 'innerWorld', 'hooks', 'beats', 'look']);
const WORKING = new Set(['published', 'scheduled', 'in progress', 'on deck']);

/** Format from the old on-camera value (#60): talking head becomes talking to camera, skit stays, the rest is re-tagged. */
export const formatFrom = (onCamera: string) => (onCamera === 'talking head' ? 'talking to camera' : onCamera === 'skit' ? 'skit' : '');

/** Does it say anything about how it would be made? Then it gets a video (D62). */
const hasMaking = (i: LegacyIdea) => !!(i.style || i.type || i.feeling || i.onCamera || i.series || i.hooks.length || i.beats.length || i.script.length);

export function splitLegacy(old: LegacyIdea[], filmDayOf: (week: string) => string | null = () => null, filmed: Record<string, boolean> = {}): { ideas: Idea[]; videos: Video[] } {
  const ideas: Idea[] = [], videos: Video[] = [];
  for (const o of old) {
    ideas.push({
      id: o.id, title: o.title, status: o.status === 'proposed' || o.status === 'rejected' ? o.status : 'accepted',
      summary: o.summary, pillar: o.pillar, harmHelp: o.harmHelp, take: o.take, story: o.story, noStory: o.noStory,
      safety: o.safety, origin: o.origin, brief: o.brief, sourceLink: o.sourceLink, links: o.links, notes: o.notes,
      drafted: o.drafted.filter(f => IDEA_DRAFTED.has(f)), rejectNote: o.rejectNote, added: o.added,
    });
    if (o.status === 'rejected' || !(WORKING.has(o.status) || hasMaking(o))) continue;
    const format = formatFrom(o.onCamera);
    videos.push({
      id: `${o.id}-1`, ideaId: o.id, label: '', status: o.status,
      workDate: (o.status === 'on deck' || o.status === 'in progress') && o.week ? filmDayOf(o.week) : null, // the week's film day
      postDate: o.postDate, filmOrder: null, format, action: '', ctaLink: o.ctaLink,
      type: o.type, style: o.style, voice: o.voice, feeling: o.feeling, series: o.series, ep: o.ep,
      channels: o.channels, innerWorld: o.innerWorld, hooks: o.hooks, chosen: o.chosen, ownHook: o.ownHook, rehook: o.rehook,
      beats: o.beats, gut: o.gut, tips: o.tips, script: o.script, prep: o.prep, slate: o.slate, look: o.look, filmed: !!filmed[o.id],
      // The old whole-look mark becomes one per part with a value, as the app and the storyboard run read them.
      drafted: o.drafted.filter(f => VIDEO_DRAFTED.has(f) || (f === 'onCamera' && !!format))
        .flatMap(f => (f === 'onCamera' ? ['format'] : f === 'look' ? Object.entries(o.look).filter(([, x]) => x).map(([k]) => `look.${k}`) : [f])),
      added: o.added,
    });
  }
  return { ideas, videos };
}
