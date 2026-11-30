/** An idea: proposed (new, not reviewed yet), accepted (worth making, any number of times), rejected (D59, D66). */
export type IdeaStatus = 'proposed' | 'accepted' | 'rejected';
/** A video. proposed: an agent suggested it, waiting on her. backlog: she said yes, no work date yet. on deck: has a
 * work date, not made yet. in progress: made, being edited. cancelled: rows are never deleted (D59, D67). */
export type Status = 'proposed' | 'backlog' | 'on deck' | 'in progress' | 'scheduled' | 'published' | 'cancelled';
export type Origin = 'experience' | 'read' | 'research' | 'client' | 'agent';
export type Gut = 'yes' | 'not sure' | 'no';
export type Persona = 'Dawn' | 'Alex' | 'Paloma';

export interface Hook { spoken: string; onscreen: string; frame: string; format: string; payoff: string; rec: boolean }
/** A storyboard beat. `gap`: where her words would make it better ("needs you").
 *  `waitingOn`: blocked on someone else's permission; not her gap (D46). */
export interface Beat { t: string; gap?: string; waitingOn?: string }
/** A script line. d: drafted by an agent. g: what her words would add. */
export interface ScriptLine { t: string; d: boolean; g?: string; /** Who says it (skits: the character). */ who?: string }
export interface Look { setup: string; outfit: string; location: string; props: string; edit: string }
export interface Note { who: string; text: string }
export interface Rehook { field: string; from: string; to: string }

/** The idea is what it says: the thinking every video made from it shares (idea-vs-video-2026-11-28.md §1). */
export interface Idea {
  id: string;
  title: string;
  status: IdeaStatus;
  summary: string;
  pillar: string;
  harmHelp: string;
  take: number | null;
  story: string | null;
  /** She decided this idea has no story. story null and noStory false means not picked yet. */
  noStory: boolean;
  safety: 'blinded' | 'clear';
  origin: Origin;
  brief: string;
  sourceLink: { label: string; url: string } | null;
  /** Links and references beyond the brief and the source: short brief, story card, research, chats, assets. url is a web link or a repo path. */
  links: { label: string; url: string }[];
  /** Notes: one catch-all place, added to as replies and decisions come in (D65). Keeps the take clean. */
  notes: Note[];
  /** Idea fields an agent filled in that she hasn't confirmed. */
  drafted: string[];
  rejectNote?: string;
  added?: number;
}

/** The video is how an idea is made and when it goes out. A post is one video on one channel. */
export interface Video {
  id: string;
  ideaId: string;
  /** Optional: "as a skit", "LinkedIn carousel". Blank shows the format. */
  label: string;
  status: Status;
  /** The day she makes it: film, record or build. */
  workDate: string | null;
  /** The day it's planned to go out. */
  postDate: string | null;
  /** Her order on a work day; null sorts by outfit, then setup. */
  filmOrder: number | null;
  format: string; action: string; ctaLink?: string;
  type: string; style: string; voice: string; feeling: string;
  series: string; ep: number | null;
  /** Channels it's planned for, from the channel option list. */
  channels: string[];
  /** Which parts of the person's inner world it speaks to (keys of config.innerWorld). Optional. */
  innerWorld: (keyof InnerWorld)[];
  hooks: Hook[];
  chosen: number | 'own' | null;
  ownHook?: string;
  rehook: Rehook | null;
  beats: Beat[];
  gut: Partial<Record<Persona, Gut>>;
  tips: Record<Persona, string> | null;
  script: ScriptLine[];
  prep: string[];
  slate: string;
  look: Look;
  filmed: boolean;
  /** Video fields an agent filled in that she hasn't confirmed. */
  drafted: string[];
  added?: number;
}

export interface Take { short: string; text: string; pillar: string; onCamera: string }
export interface Story { title: string; pillar: string; known: string; missing: string; onCamera: string }
export interface Pillar { name: string; color: string; desc: string; carries: string }
export type OptKey = 'type' | 'feeling' | 'style' | 'format' | 'voice' | 'harmHelp' | 'action' | 'hookFormat' | 'series' | 'safety' | 'channel';
/** The channel list until a config version carries its own (ideas.md's Channels column). */
export const DEFAULT_CHANNELS = ['TikTok', 'LinkedIn', 'LinkedIn newsletter', 'YouTube', 'Mellonmail', 'community'];
/** What each platform reports, in the order she'd copy them. Signals store them by these keys (posts and signals tables). */
export const METRICS: Record<string, [string, string][]> = {
  TikTok: [['views', 'Views'], ['likes', 'Likes'], ['comments', 'Comments'], ['saves', 'Saves'], ['shares', 'Shares'], ['avg_watch_seconds', 'Average watch time (seconds)']],
  YouTube: [['views', 'Views'], ['watch_hours', 'Watch time (hours)'], ['avg_view_seconds', 'Average view duration (seconds)'], ['likes', 'Likes'], ['comments', 'Comments'], ['subscribers_gained', 'Subscribers gained']],
  Mellonmail: [['sent', 'Sent'], ['open_rate', 'Open rate (%)'], ['click_rate', 'Click rate (%)'], ['unsubscribes', 'Unsubscribes'], ['replies', 'Replies']],
  LinkedIn: [['impressions', 'Impressions'], ['reactions', 'Reactions'], ['comments', 'Comments'], ['reposts', 'Reposts']],
  'LinkedIn newsletter': [['views', 'Article views'], ['reactions', 'Reactions'], ['comments', 'Comments'], ['subscribers_gained', 'Subscribers gained']],
  community: [['replies', 'Replies'], ['reactions', 'Reactions']],
};
export const INNER_WORLD_LABEL: Record<string, string> = { coreProblem: 'the core problem', hurting: "what's hurting", tried: "what they've tried", thinking: 'what they think but don\'t say', afraid: 'what they fear', wants: 'what they want' };
export interface InnerWorld { coreProblem: string; hurting: string; tried: string; thinking: string; afraid: string; wants: string }
export interface Version { n: number; date: string; label: string; changes: { field: string; from: string; to: string }[]; /** Set on versions made in this tab, until saved. */ key?: string }

export interface Data {
  schema: 3;
  ideas: Idea[];
  videos: Video[];
  takes: Record<number, Take>;
  stories: Record<string, Story>;
  opts: Record<OptKey, string[]>;
  retired: Record<OptKey, string[]>;
  pillars: Pillar[];
  config: { mission: string; throughline: string; person: string; vibe: string; advice: string; cadenceWeeks: number; lastCheckin: string; filmWeekday?: number;
    /** From foundation.md, added in step 2. Missing on configs saved before then. */
    innerWorld?: Partial<InnerWorld>; personas?: Partial<Record<Persona, string>>; gutQuestion?: string };
  versions: Version[];
  /** Mix targets. Nothing counts them on screen until the new pick-next algorithm (D60, D69); edited in Config. */
  targets: Record<string, [number, number]>;
  /** One per format: 1 (could do it half asleep) to 5 (dread it). A video's difficulty comes from its format (#60). */
  difficulty: Record<string, number>;
  /** Prep ticks, `${videoId}:${n}`. */
  prepDone: Record<string, boolean>;
}
