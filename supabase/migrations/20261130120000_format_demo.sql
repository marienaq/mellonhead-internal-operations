-- Config version n+1: "demo" joins the Format list (MQ, 2026-11-30). Difficulty starts at 2; she can change it on Config.
-- Config versions are never edited: this adds a new one from the latest.
insert into content.config_versions (n, label, changes, snapshot, created_by)
select c.n + 1, 'Format: demo',
  jsonb_build_array(jsonb_build_object('field', 'Format', 'from', '', 'to', 'demo (difficulty 2)')),
  jsonb_set(jsonb_set(c.snapshot,
    '{opts,format}', (c.snapshot->'opts'->'format') || '["demo"]'::jsonb),
    '{difficulty}', coalesce(c.snapshot->'difficulty', '{}'::jsonb) || '{"demo": 2}'::jsonb),
  'MQ'
from content.config_versions c
where not (c.snapshot->'opts'->'format') ? 'demo'
order by c.n desc limit 1;
