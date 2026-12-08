-- events is public website data: it belongs in mellonhead-external (website.events), not here (MQ, 2026-12-08).
-- Drops the copy made by 20261208120000_marketing_import. content_items and generation_jobs
-- (MellonheadLabsBolt, internal tooling) stay here.
drop table if exists public.events;
