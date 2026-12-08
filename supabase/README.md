# Supabase: mellonhead

This folder is the one home for the database schema of every Mellonhead app.
All migrations for all schemas go here, and are applied to QA before production.

| Project | Ref | Role |
|---|---|---|
| `mellonhead` | `zrxzmdtenpdvtszwqwjp` (us-east-2) | Production |
| `mellonhead-qa` | `alekwpbmvhwtgobeluiz` (us-west-1) | QA, rebuilt from these migrations |

## Schemas
| Schema | Used by | Who can reach it |
|---|---|---|
| `content` | Internal content planning, `mh` CLI | Listed, confirmed `@mellonhead.co` staff only (`content.is_owner()`) |
| `website` | Public website (mellonhead-events) | Anyone can read; nobody writes through the API |
| `learn` | Learn app (not built yet) | Signed-in users, gated by RLS |
| `public` | MellonheadLabsBolt (idle since 2025-07): `content_items`, `generation_jobs` | Secret key only |

The website never reads `learn` directly: course previews reach it through views in `website`
that select only published courses and preview columns.

## Working with it
- Keys and the database password live in `~/.config/mellonhead/supabase.env` (mode 600), never here.
- Run CLI commands through `scripts/with-env`, which loads that file without printing it:
  `scripts/with-env supabase db push --remote`
- Migrations are in `migrations/`; every schema change is a new file.
- New schemas must also be added under Project Settings → Data API → Exposed schemas, in both projects.

## Rules built into the schema
- `content` is staff-only: a row in `content.app_users`, an email at exactly `mellonhead.co`, and a
  confirmed email. Only `@mellonhead.co` accounts can be added to `app_users`. The public key has no
  access to the schema at all; never grant `anon` or `authenticated` on `content` beyond `is_owner()` policies.
- Keep email confirmation on in production: it is what stops someone claiming an `@mellonhead.co` address.
- Nobody can delete `content` rows, including the secret key the `mh` CLI uses. Archive instead (`archived = true`).
- Config changes are new rows in `content.config_versions`; old versions can't be edited.
