-- learn belongs to the Learn app; its own migrations (learn-mellonhead, starting with
-- 002-client-review) decide every grant in it. Undo the broad defaults from
-- 20261208140000_website_and_learn: signed-in users get nothing in learn unless a learn
-- migration grants it. The schema is also not exposed in the Data API (MQ, 2026-12-08).
revoke usage on schema learn from authenticated;
alter default privileges for role postgres in schema learn revoke select, insert, update, delete on tables from authenticated;
alter default privileges for role postgres in schema learn revoke usage, select on sequences from authenticated;
