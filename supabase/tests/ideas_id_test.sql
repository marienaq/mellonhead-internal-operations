-- content.ideas.id has the format check content.videos.id has (ai-workflows#66).
create function pg_temp.err(q text) returns text language plpgsql as $$
begin execute q; return null; exception when others then return sqlerrm; end $$;
do $$
declare bad text;
begin
  if pg_temp.err($q$insert into content.ideas (id, title) values ('good-id-2', 'ok')$q$) is not null then raise exception 'FAIL: a good id is refused'; end if;
  foreach bad in array array['Bad-Id', '-lead', 'has space', 'under_score', '', repeat('a', 89)] loop
    if pg_temp.err(format('insert into content.ideas (id, title) values (%L, %L)', bad, 'x')) not like '%ideas_id_check%' then
      raise exception 'FAIL: % is allowed', bad;
    end if;
  end loop;
  if pg_temp.err(format('insert into content.ideas (id, title) values (%L, %L)', repeat('a', 88), 'x')) is not null then raise exception 'FAIL: 88 characters refused'; end if;
  raise notice 'ok: idea ids are checked like video ids';
end $$;
