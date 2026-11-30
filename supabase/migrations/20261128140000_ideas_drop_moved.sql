-- Ideas and videos, step 3: the fields that moved to videos come off ideas, so nothing can drift
-- (idea-vs-video-2026-11-28.md §2a, D62: values move, never copied). Runs once the app, `mh content` and tiktok.py
-- read and write videos. No rows are deleted. Run a backup first (scripts/backup-content.ts).

-- Stop if a writer that doesn't know videos left something behind since the fill: a post or job with no video.
do $$ begin
  if exists (select 1 from content.posts where video_id is null) then raise exception 'a post has no video: link it first'; end if;
  if exists (select 1 from content.jobs where video_id is null) then raise exception 'a job has no video: link or archive it first'; end if;
end $$;

alter table content.ideas
  drop column week, drop column post_date, drop column type, drop column style, drop column on_camera,
  drop column voice, drop column feeling, drop column cta, drop column cta_link, drop column series, drop column ep,
  drop column channels, drop column inner_world, drop column hooks, drop column chosen, drop column own_hook,
  drop column rehook, drop column beats, drop column gut, drop column tips, drop column script, drop column prep,
  drop column prep_done, drop column filmed, drop column slate, drop column look, drop column added_after_lock;

-- Posts point at the video only. Every live post has one (the fill gave each a video).
drop index content.posts_idea_channel_idx;
alter table content.posts alter column video_id set not null;
alter table content.posts drop column idea_id;

-- Jobs and docs: the video only. A job from before videos keeps its video if it had one.
alter table content.jobs alter column video_id set not null;   -- one live job per video holds only with a video
alter table content.jobs drop column idea_id;
drop index if exists content.jobs_idea_idx;
alter table content.docs drop column idea_id;
drop index if exists content.docs_idea_idx;

-- Weeks (run of show, week review) are no longer read or written. The table and its rows stay, as history.
