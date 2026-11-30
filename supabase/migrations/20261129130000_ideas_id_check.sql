-- Idea ids get the format check video ids have (ai-workflows#66). A video's id is its idea's id plus a suffix, so an
-- uppercase or odd-character idea id made a video id the videos check refuses (addVideo, the fill).
-- Checked before writing this: every idea id in production passes (none matched on 2026-11-29; the longest is 51).
-- 88 at most, so the longest suffix a video adds (the app's time-based one, 12 characters) still fits videos' 100.
alter table content.ideas add constraint ideas_id_check check (id ~ '^[a-z0-9][a-z0-9-]{0,87}$');
