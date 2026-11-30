-- Ideas and videos (mellonhead operations/ai-workflows/content-planning/product/idea-vs-video-2026-11-28.md, D54 to D69,
-- and ai-workflows#60). One idea can become several videos, each made a different way:
--   the idea is what it says; the video is how it's made and when it goes out; a post is one video on one channel.
--
-- This step adds the videos table, fills it from the ideas, and points posts, jobs and docs at videos. It also adds
-- config version n+1 with #60's Format and Action lists, the difficulty per format and the new targets.
-- The moved columns stay on ideas until the next migration (20261128140000) removes them, once the app, `mh content`
-- and tiktok.py read videos. No rows are deleted.

-- ---------- Videos ----------
create table content.videos (
  id text primary key check (id ~ '^[a-z0-9][a-z0-9-]{0,99}$'),   -- <idea id>-<n>, like regulate-1
  idea_id text not null references content.ideas (id),
  label text not null default '',            -- optional: "as a skit", "LinkedIn carousel"; blank shows the format
  -- proposed: an agent suggested it, waiting on her. backlog: she said yes, no work date yet. on deck: has a work date,
  -- not made yet. in progress: made, being edited. cancelled: rows are never deleted (D59, D67).
  status text not null default 'proposed'
    check (status in ('proposed', 'backlog', 'on deck', 'in progress', 'scheduled', 'published', 'cancelled')),
  work_date date,                            -- the day she makes it: film, record or build
  post_date date,                            -- the day it's planned to go out (posts.posted_on is when it did)
  film_order integer,                        -- her order on a work day; null sorts by outfit, then setup
  format text not null default '',           -- #60: talking to camera, voiceover/vlog, b-roll clip, carousel, static, skit
  action text not null default '',           -- #60: view, share, follow, save or comment, lead, purchase (funnel is derived)
  cta_link text,                             -- the specific ask: Mellonmail, a GitHub link
  type text not null default '',
  style text not null default '',
  voice text not null default '',
  feeling text not null default '',
  series text not null default '',
  ep integer,
  channels text[] not null default '{}',
  inner_world text[] not null default '{}',
  hooks jsonb not null default '[]',
  chosen text,
  own_hook text,
  rehook jsonb,
  beats jsonb not null default '[]',
  gut jsonb not null default '{}',
  tips jsonb,
  script jsonb not null default '[]',
  prep jsonb not null default '[]',
  prep_done integer[] not null default '{}',
  filmed boolean not null default false,
  slate text not null default '',
  look jsonb not null default '{"setup":"","outfit":"","location":"","props":"","edit":""}',
  drafted text[] not null default '{}',
  archived boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  updated_by text
);
create index videos_idea_idx on content.videos (idea_id) where not archived;
create index videos_work_date_idx on content.videos (work_date) where not archived;
create index videos_status_idx on content.videos (status) where not archived;

create trigger videos_touch before insert or update on content.videos for each row execute function content.touch();
create trigger videos_no_delete before delete on content.videos for each row execute function content.no_delete();
alter table content.videos enable row level security;
create policy owner_select on content.videos for select to authenticated using (content.is_owner());
create policy owner_insert on content.videos for insert to authenticated with check (content.is_owner());
create policy owner_update on content.videos for update to authenticated using (content.is_owner()) with check (content.is_owner());
revoke all on content.videos from anon, authenticated;
grant select, insert, update on content.videos to authenticated, service_role;
revoke truncate on content.videos from anon, authenticated, service_role;

-- ---------- Fill: one video per idea that's being made or already says how it would be made (D62) ----------
-- Published, scheduled, in progress and on deck ideas get one each. Proposed and backlog ideas get one when they
-- carry any making value; the rest get none. Rejected and archived ideas get none.
-- Format, per #60: talking head becomes talking to camera, skit stays skit, everything else is blank for the re-tag.
-- Action is blank for all (every old CTA value is re-tagged). Work date: the week's film day, for the working ones.
insert into content.videos (id, idea_id, status, work_date, post_date, format, action, cta_link, type, style, voice, feeling,
  series, ep, channels, inner_world, hooks, chosen, own_hook, rehook, beats, gut, tips, script, prep, prep_done, filmed, slate,
  look, drafted, created_at)
select i.id || '-1', i.id, i.status,
  -- The week's film day; a week with no row takes the film day from config (1 Monday .. 5 Friday, Wednesday if unset).
  case when i.status in ('on deck', 'in progress') and i.week is not null
    then coalesce(w.film_day, i.week + (coalesce((select (c.snapshot->'config'->>'filmWeekday')::int from content.config_versions c order by c.n desc limit 1), 3) - 1)) end,
  i.post_date,
  case i.on_camera when 'talking head' then 'talking to camera' when 'skit' then 'skit' else '' end,
  '', i.cta_link, i.type, i.style, i.voice, i.feeling, i.series, i.ep, i.channels, i.inner_world, i.hooks, i.chosen,
  i.own_hook, i.rehook, i.beats, i.gut, i.tips, i.script, i.prep, i.prep_done, i.filmed, i.slate, i.look,
  -- Drafted marks for the fields that moved. onCamera becomes format where a value carried over; cta's go (blank now).
  -- The old whole-look mark becomes one per part with a value (look.setup...), which is what the app and the
  -- storyboard run read; otherwise a drafted look would count as hers.
  array(select m from (
          select case f when 'onCamera' then 'format' else f end m from unnest(i.drafted) f
          where f in ('type', 'style', 'voice', 'feeling', 'series', 'channels', 'innerWorld', 'hooks', 'beats')
             or (f = 'onCamera' and i.on_camera in ('talking head', 'skit'))
          union
          select 'look.' || l.key from jsonb_each_text(i.look) l where 'look' = any(i.drafted) and l.value <> ''
          union
          select f from unnest(i.drafted) f where f like 'look.%') x),
  i.created_at
from content.ideas i
left join content.weeks w on w.week = i.week
where not i.archived
  and (i.status in ('published', 'scheduled', 'in progress', 'on deck')
    or (i.status in ('proposed', 'backlog')
        and (i.style <> '' or i.type <> '' or i.feeling <> '' or i.on_camera <> '' or i.series <> ''
             or i.hooks <> '[]'::jsonb or i.beats <> '[]'::jsonb or i.script <> '[]'::jsonb)));

-- ---------- Ideas: proposed (new, not reviewed), accepted, rejected (D59, D66) ----------
alter table content.ideas drop constraint ideas_status_check;
update content.ideas set status = 'accepted' where status in ('backlog', 'on deck', 'in progress', 'scheduled', 'published');
alter table content.ideas add constraint ideas_status_check check (status in ('proposed', 'accepted', 'rejected'));
alter table content.ideas alter column status set default 'proposed';
-- The idea keeps the drafted marks for its own fields only.
update content.ideas set drafted = array(select f from unnest(drafted) f where f in ('pillar', 'take', 'story', 'summary', 'harmHelp', 'safety'))
  where drafted <> '{}';

-- ---------- Posts: one video on one channel ----------
alter table content.posts add column video_id text references content.videos (id);
update content.posts p set video_id = p.idea_id || '-1' where exists (select 1 from content.videos v where v.id = p.idea_id || '-1');
create unique index posts_video_channel_idx on content.posts (video_id, channel) where not archived;

-- ---------- Jobs and docs: the backend's work is on a video ----------
alter table content.jobs add column video_id text references content.videos (id);
update content.jobs j set video_id = j.idea_id || '-1' where exists (select 1 from content.videos v where v.id = j.idea_id || '-1');
alter table content.jobs alter column idea_id drop not null;
drop index content.jobs_one_live_idx;
create unique index jobs_one_live_idx on content.jobs (video_id, kind) where step in ('queued', 'hooks', 'storyboard');
create index jobs_video_idx on content.jobs (video_id, created_at desc);

alter table content.docs add column video_id text references content.videos (id);   -- storyboards and hooks files
update content.docs d set video_id = d.idea_id || '-1' where d.idea_id is not null and exists (select 1 from content.videos v where v.id = d.idea_id || '-1');
create index docs_video_idx on content.docs (video_id) where video_id is not null;

-- ---------- Config version n+1: #60 ----------
-- Option lists: onCamera becomes format, cta becomes action (old values are not carried: every video is re-tagged).
-- difficulty: one per format, 1 (could do it half asleep) to 5 (dread it), set by MQ 2026-11-28.
-- Targets: camera.talking and cta.with go; format.talking to camera, format.skit, difficulty.5 and funnel.bottom come in.
-- Nothing counts them on screen until the new pick-next algorithm (D60, D69).
insert into content.config_versions (n, label, changes, snapshot, created_by)
select c.n + 1, 'Format, action and difficulty (ai-workflows#60)',
  jsonb_build_array(
    jsonb_build_object('field', 'On camera', 'from', 'talking head, skit, show and tell, felt world, outdoors, narrator, none', 'to', 'Format: talking to camera, voiceover/vlog, b-roll clip, carousel, static, skit'),
    jsonb_build_object('field', 'Call to action', 'from', 'none, follow, Mellonmail, resource landing page, GitHub link, comment question', 'to', 'Action: view, share, follow, save or comment, lead, purchase'),
    jsonb_build_object('field', 'Difficulty', 'from', '', 'to', 'talking to camera 1, voiceover/vlog 2, b-roll clip 1, carousel 3, static 3, skit 5'),
    jsonb_build_object('field', 'Mix ranges', 'from', 'Talking head 4 to 5, videos with a call to action at most 2', 'to', 'Talking to camera 4 to 5, skit 1, rated 5 at most 1, bottom of funnel 1 to 2')),
  jsonb_set(jsonb_set(jsonb_set(c.snapshot,
    '{opts}', (c.snapshot->'opts') - 'onCamera' - 'cta'
      || '{"format": ["talking to camera", "voiceover/vlog", "b-roll clip", "carousel", "static", "skit"], "action": ["view", "share", "follow", "save or comment", "lead", "purchase"]}'::jsonb),
    '{retired}', (c.snapshot->'retired') - 'onCamera' - 'cta' || '{"format": [], "action": []}'::jsonb),
    '{targets}', (c.snapshot->'targets') - 'camera.talking' - 'cta.with'
      || '{"format.talking to camera": [4, 5], "format.skit": [1, 1], "difficulty.5": [0, 1], "funnel.bottom": [1, 2]}'::jsonb)
  || '{"difficulty": {"talking to camera": 1, "voiceover/vlog": 2, "b-roll clip": 1, "carousel": 3, "static": 3, "skit": 5}}'::jsonb,
  'ai-workflows#60'
from content.config_versions c order by c.n desc limit 1;
