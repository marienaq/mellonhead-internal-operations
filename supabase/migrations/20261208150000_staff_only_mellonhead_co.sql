-- Internal data is for Mellonhead staff only (MQ, 2026-12-08).
-- This project now also holds the public website and the Learn app, whose users sign in
-- to the same auth pool. Access to `content` therefore needs all three:
--   1. a row in content.app_users (the explicit list; add someone to let them in, remove to revoke)
--   2. an email at exactly mellonhead.co
--   3. a confirmed email (so nobody can claim an @mellonhead.co address they don't own)
-- Every content policy calls content.is_owner(), so this one function is the gate.

create or replace function content.is_owner() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1
    from content.app_users a
    join auth.users u on u.id = a.user_id
    where a.user_id = auth.uid()
      and u.email_confirmed_at is not null
      and lower(split_part(u.email, '@', 2)) = 'mellonhead.co'
  );
$$;

-- Only @mellonhead.co accounts can be put on the list in the first place.
create or replace function content.app_users_staff_only() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if not exists (
    select 1 from auth.users u
    where u.id = new.user_id
      and lower(split_part(u.email, '@', 2)) = 'mellonhead.co'
  ) then
    raise exception 'content.app_users is for @mellonhead.co accounts only';
  end if;
  return new;
end;
$$;

create trigger app_users_staff_only
  before insert or update on content.app_users
  for each row execute function content.app_users_staff_only();

revoke execute on function content.app_users_staff_only() from anon, authenticated, public;
