-- MellonheadLabsBolt is retired (MQ, 2026-12-08: "i don't use the bolt website").
-- Drop its tables (12 + 13 rows, last written 2025-06) and their trigger function.
drop table if exists public.content_items;
drop table if exists public.generation_jobs;
drop function if exists public.update_updated_at_column();

-- New tables in public no longer get access for the public key or signed-in users
-- by default. Every schema now says who may use it in the migration that makes the table.
alter default privileges for role postgres in schema public revoke all on tables from anon, authenticated;
alter default privileges for role postgres in schema public revoke all on sequences from anon, authenticated;
alter default privileges for role postgres in schema public revoke all on functions from anon, authenticated;
