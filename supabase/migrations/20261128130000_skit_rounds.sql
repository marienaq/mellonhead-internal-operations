-- Skit rounds: Riff writes a skit with her in rounds (mellonhead operations/ai-workflows/comedy-writer/design.md §6).
-- Each round is the writer's options for each beat (`body`, never changed once written) plus her choices on them
-- (`choices`: keep, cut, her own lines, edits, notes), which she changes while the round is with her.
-- Adds only, plus two widened checks on jobs so the backend can run the writer. Rounds belong to a video (a skit is a
-- way of making an idea), so this runs after 20261128120000_videos.

create table content.skit_rounds (
  id uuid primary key default gen_random_uuid(),
  video_id text not null references content.videos (id),
  n integer not null check (n >= 1),
  made_by text not null default 'writer' check (made_by in ('writer', 'her')),
  -- with_her: she is choosing. with_writer: she sent it back. settled: her version became the script.
  -- closed: a later round replaced it.
  state text not null default 'with_her' check (state in ('with_her', 'with_writer', 'settled', 'closed')),
  body jsonb not null check (jsonb_typeof(body) = 'object' and length(body::text) <= 200000),
  choices jsonb not null default '{}' check (jsonb_typeof(choices) = 'object' and length(choices::text) <= 200000),
  state_at timestamptz not null default now(),
  archived boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  updated_by text,
  unique (video_id, n)
);
-- One open round per video: a new round can only be added once the last one is closed or settled.
create unique index skit_rounds_one_open_idx on content.skit_rounds (video_id) where state in ('with_her', 'with_writer') and not archived;
-- For "which videos are waiting on the writer", oldest first.
create index skit_rounds_state_idx on content.skit_rounds (state, state_at) where not archived;

-- The writer's options are a record: once written they don't change. Her choices change only while it is with her.
create function content.skit_round_guard() returns trigger language plpgsql set search_path = content, pg_temp as $$
begin
  if new.body is distinct from old.body then raise exception 'a round''s options are not changed once written'; end if;
  if new.video_id is distinct from old.video_id or new.n is distinct from old.n or new.made_by is distinct from old.made_by then
    raise exception 'a round''s video, number and author are fixed';
  end if;
  if new.choices is distinct from old.choices and old.state <> 'with_her' then
    raise exception 'choices change only while the round is with her';
  end if;
  if new.state is distinct from old.state then
    if not ((old.state = 'with_her' and new.state in ('with_writer', 'settled'))
         or (old.state = 'with_writer' and new.state in ('with_her', 'closed'))
         or (old.state = 'settled' and new.state = 'with_her')) then
      raise exception 'a round can''t go from % to %', old.state, new.state;
    end if;
    new.state_at := now();
  end if;
  return new;
end $$;

create trigger skit_rounds_guard before update on content.skit_rounds for each row execute function content.skit_round_guard();
create trigger skit_rounds_touch before insert or update on content.skit_rounds for each row execute function content.touch();
create trigger skit_rounds_no_delete before delete on content.skit_rounds for each row execute function content.no_delete();

alter table content.skit_rounds enable row level security;
create policy owner_select on content.skit_rounds for select to authenticated using (content.is_owner());
create policy owner_insert on content.skit_rounds for insert to authenticated with check (content.is_owner());
create policy owner_update on content.skit_rounds for update to authenticated using (content.is_owner()) with check (content.is_owner());
revoke all on content.skit_rounds from anon, authenticated;
grant select, insert, update on content.skit_rounds to authenticated, service_role;
revoke truncate on content.skit_rounds from anon, authenticated, service_role;

-- Adding a round, in one step: the last round closes (only if it is still with the writer) and the new one opens.
-- Runs as the caller, so the owner rules above apply.
-- p_prev_stamp: the last round's updated_at when the writer read it; if she changed it since, nothing is added.
create function content.add_skit_round(p_video text, p_prev uuid, p_body jsonb, p_prev_stamp timestamptz default null, p_made_by text default 'writer') returns uuid
language plpgsql security invoker set search_path = content, pg_temp as $$
declare v_n integer; v_id uuid;
begin
  if p_prev is null then
    if exists (select 1 from content.skit_rounds where video_id = p_video and not archived) then
      raise exception 'round 1 exists' using errcode = 'MH001';
    end if;
    v_n := 1;
  else
    if p_prev_stamp is not null and exists (select 1 from content.skit_rounds where id = p_prev and updated_at <> p_prev_stamp) then
      raise exception 'the round changed since the writer read it' using errcode = 'MH003';
    end if;
    update content.skit_rounds set state = 'closed' where id = p_prev and video_id = p_video and state = 'with_writer' returning n into v_n;
    if v_n is null then raise exception 'not with the writer' using errcode = 'MH002'; end if;
    v_n := v_n + 1;
  end if;
  insert into content.skit_rounds (video_id, n, made_by, body) values (p_video, v_n, p_made_by, p_body) returning id into v_id;
  return v_id;
end $$;
revoke all on function content.add_skit_round(text, uuid, jsonb, timestamptz, text) from public, anon;
grant execute on function content.add_skit_round(text, uuid, jsonb, timestamptz, text) to authenticated, service_role;

-- ---------- Jobs: the writer runs as a job too ----------
alter table content.jobs drop constraint jobs_kind_check;
alter table content.jobs add constraint jobs_kind_check check (kind in ('story', 'skit'));
alter table content.jobs drop constraint jobs_step_check;
alter table content.jobs add constraint jobs_step_check check (step in ('queued', 'hooks', 'storyboard', 'writing', 'done', 'stopped', 'failed'));
drop index content.jobs_one_live_idx;
create unique index jobs_one_live_idx on content.jobs (video_id, kind) where step in ('queued', 'hooks', 'storyboard', 'writing');
