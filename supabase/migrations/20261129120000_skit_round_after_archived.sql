-- Skit rounds: archiving the newest round no longer leaves the skit stuck (ai-workflows#64).
-- The app and the writer read only rounds that aren't archived, so "the last round" is the newest of those. Before
-- this, add_skit_round looked at the archived round too:
--   - the round before it is closed (the archived one replaced it), so closing it failed with 'not with the writer';
--   - its number stayed taken, so the next round, numbered from the last live one, hit unique (video_id, n);
--   - with every round archived, 'round 1' collided with the archived round 1.
-- Now numbers are unique among live rounds only, and a new round can follow a closed last round (the writer builds
-- on her choices as she sent them back). An archived round can't be brought back while a live round has its number.
-- Replaces the function only; no rows change.

alter table content.skit_rounds drop constraint skit_rounds_video_id_n_key;
create unique index skit_rounds_video_n_idx on content.skit_rounds (video_id, n) where not archived;

-- Adding a round, in one step: the last live round closes (if it is still with the writer) and the new one opens.
-- Runs as the caller, so the owner rules apply.
-- p_prev: the last live round as the writer read it (null for round 1). p_prev_stamp: its updated_at then; if she
-- changed it since, nothing is added.
create or replace function content.add_skit_round(p_video text, p_prev uuid, p_body jsonb, p_prev_stamp timestamptz default null, p_made_by text default 'writer') returns uuid
language plpgsql security invoker set search_path = content, pg_temp as $$
declare v_last content.skit_rounds; v_id uuid;
begin
  -- The newest round that isn't archived, locked so two adds on one video run one after the other.
  select * into v_last from content.skit_rounds where video_id = p_video and not archived order by n desc limit 1 for update;
  if p_prev is null then
    if v_last.id is not null then raise exception 'round 1 exists' using errcode = 'MH001'; end if;
  else
    -- The round the writer read was archived, or a later one was added since.
    if v_last.id is distinct from p_prev then raise exception 'not with the writer' using errcode = 'MH002'; end if;
    if p_prev_stamp is not null and v_last.updated_at <> p_prev_stamp then
      raise exception 'the round changed since the writer read it' using errcode = 'MH003';
    end if;
    if v_last.state = 'with_writer' then
      update content.skit_rounds set state = 'closed' where id = v_last.id;
    elsif v_last.state <> 'closed' then
      -- With her (she took it back) or settled: not the writer's to replace.
      raise exception 'not with the writer' using errcode = 'MH002';
    end if;
  end if;
  insert into content.skit_rounds (video_id, n, made_by, body) values (p_video, coalesce(v_last.n, 0) + 1, p_made_by, p_body) returning id into v_id;
  return v_id;
end $$;
revoke all on function content.add_skit_round(text, uuid, jsonb, timestamptz, text) from public, anon;
grant execute on function content.add_skit_round(text, uuid, jsonb, timestamptz, text) to authenticated, service_role;
