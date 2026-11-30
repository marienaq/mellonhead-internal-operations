-- Config version n+1: demo's difficulty is 3, not 2 (MQ, 2026-11-30).
insert into content.config_versions (n, label, changes, snapshot, created_by)
select c.n + 1, 'Difficulty: demo 3',
  jsonb_build_array(jsonb_build_object('field', 'Difficulty: demo', 'from', c.snapshot->'difficulty'->>'demo', 'to', '3')),
  jsonb_set(c.snapshot, '{difficulty,demo}', '3'::jsonb),
  'MQ'
from content.config_versions c
where (c.snapshot->'difficulty'->>'demo') is distinct from '3'
order by c.n desc limit 1;
