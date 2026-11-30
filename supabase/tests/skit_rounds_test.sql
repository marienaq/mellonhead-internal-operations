-- content.add_skit_round, as her login (RLS on), including an archived newest round (ai-workflows#64).
-- Run by supabase/tests/run.sh against a throwaway database.

insert into auth.users (id) values ('00000000-0000-0000-0000-000000000001');
insert into content.app_users (user_id) values ('00000000-0000-0000-0000-000000000001');
insert into content.ideas (id, title, status) values ('ai-court', 'AI court', 'accepted');
insert into content.videos (id, idea_id, status, format) values ('ai-court-1', 'ai-court', 'backlog', 'skit');

set role authenticated;
set request.jwt.claims = '{"sub": "00000000-0000-0000-0000-000000000001", "email": "mq@example.com"}';

-- The error a statement raises, or null.
create function pg_temp.err(q text) returns text language plpgsql as $$
begin execute q; return null; exception when others then return sqlerrm; end $$;
create function pg_temp.ok(cond boolean, what text) returns void language plpgsql as $$
begin
  if cond is not true then raise exception 'FAIL: %', what; end if;
  raise notice 'ok: %', what;
end $$;
-- The live round with number n.
create function pg_temp.r(n_ integer) returns content.skit_rounds language sql as $$
  select * from content.skit_rounds where video_id = 'ai-court-1' and n = n_ and not archived $$;
create function pg_temp.add(prev uuid, stamp timestamptz default null) returns uuid language sql as $$
  select content.add_skit_round('ai-court-1', prev, '{"beats": []}'::jsonb, stamp) $$;
create function pg_temp.live() returns bigint language sql as $$
  select count(*) from content.skit_rounds where video_id = 'ai-court-1' and not archived $$;
set client_min_messages = notice;

do $$
declare r1 content.skit_rounds; r2 content.skit_rounds; x content.skit_rounds; id_ uuid; e text;
begin
  -- The usual path: round 1, sent back, round 2.
  perform pg_temp.add(null);
  r1 := pg_temp.r(1);
  perform pg_temp.ok(r1.state = 'with_her', 'round 1 opens with her');
  perform pg_temp.ok(pg_temp.err($q$select pg_temp.add(null)$q$) = 'round 1 exists', 'a second round 1 is refused');
  update content.skit_rounds set state = 'with_writer' where id = r1.id;
  r1 := pg_temp.r(1);
  perform pg_temp.ok(pg_temp.err(format('select pg_temp.add(%L, %L)', r1.id, r1.updated_at - interval '1 second')) = 'the round changed since the writer read it',
    'a stale stamp is refused');
  perform pg_temp.add(r1.id, r1.updated_at);
  perform pg_temp.ok((pg_temp.r(1)).state = 'closed' and (pg_temp.r(2)).state = 'with_her', 'round 2 replaces round 1');

  -- The newest round (with her) is archived: the skit continues from round 1, which is now the last live round.
  r2 := pg_temp.r(2);
  update content.skit_rounds set archived = true where id = r2.id;
  r1 := pg_temp.r(1);
  perform pg_temp.ok(pg_temp.err($q$select pg_temp.add(null)$q$) = 'round 1 exists', 'round 1 is still refused while a live round exists');
  perform pg_temp.ok(pg_temp.err(format('select pg_temp.add(%L)', r2.id)) = 'not with the writer', 'the archived round is not a base');
  id_ := pg_temp.add(r1.id, r1.updated_at);
  x := pg_temp.r(2);
  perform pg_temp.ok(x.id = id_ and x.state = 'with_her', 'after archiving round 2 (with her), a new round 2 is added');
  perform pg_temp.ok((pg_temp.r(1)).state = 'closed', 'round 1 stays closed');
  perform pg_temp.ok((select count(*) from content.skit_rounds where video_id = 'ai-court-1' and n = 2) = 2, 'the archived round 2 is kept');

  -- The newest round is archived while with the writer.
  update content.skit_rounds set state = 'with_writer' where id = id_;
  update content.skit_rounds set archived = true where id = id_;
  r1 := pg_temp.r(1);
  perform pg_temp.add(r1.id, r1.updated_at);
  perform pg_temp.ok((pg_temp.r(2)).state = 'with_her' and pg_temp.live() = 2, 'after archiving round 2 (with the writer), a new round 2 is added');

  -- A base that is with her or settled is not the writer's to replace.
  x := pg_temp.r(2);
  perform pg_temp.ok(pg_temp.err(format('select pg_temp.add(%L)', x.id)) = 'not with the writer', 'a round with her is not replaced');
  update content.skit_rounds set state = 'settled' where id = x.id;
  perform pg_temp.ok(pg_temp.err(format('select pg_temp.add(%L)', x.id)) = 'not with the writer', 'a settled round is not replaced');
  -- An older live round is not a base once a later one exists.
  perform pg_temp.ok(pg_temp.err(format('select pg_temp.add(%L)', r1.id)) = 'not with the writer', 'an older round is not a base');

  -- An archived round can't come back while a live round has its number.
  e := pg_temp.err(format('update content.skit_rounds set archived = false where id = %L', id_));
  perform pg_temp.ok(e like 'duplicate key%', 'unarchiving onto a taken number is refused');

  -- Every round archived: the skit starts again at round 1.
  update content.skit_rounds set archived = true where video_id = 'ai-court-1' and not archived;
  perform pg_temp.ok(pg_temp.err(format('select pg_temp.add(%L)', r1.id)) = 'not with the writer', 'an archived round 1 is not a base');
  perform pg_temp.add(null);
  perform pg_temp.ok((pg_temp.r(1)).state = 'with_her' and pg_temp.live() = 1, 'with every round archived, round 1 is added');
end $$;

-- Someone who isn't her can't add rounds (RLS still applies: the function runs as the caller).
set request.jwt.claims = '{"sub": "00000000-0000-0000-0000-000000000002"}';
do $$ begin
  perform pg_temp.ok(pg_temp.err($q$select pg_temp.add(null)$q$) is not null, 'another login can''t add a round');
end $$;
reset role;
