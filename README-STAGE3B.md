# Finds Stage 3B

The admin dashboard adds order timelines and filters, buyer details, waiting and overdue indicators, shop ownership checks, editable delivery estimates, and a system-check page. Existing seller and order flows remain in place. Events begin when Stage 3B is installed; historical events are not fabricated.

## Operational status

- The keep-alive workflow is **manual only**. Its scheduled trigger is intentionally disabled pending an isolated scheduled-run test. Manual execution requires `FINDS_SUPABASE_URL` and `FINDS_KEEPALIVE_SERVICE_ROLE_KEY` as GitHub Actions secrets; do not add a service key to site files.
- System check reports the email sender as unknown unless a narrowly scoped Supabase management token with permission to read this project's Auth configuration is supplied as the Edge Function secret `FINDS_AUTH_CONFIG_READ_TOKEN`. Do not put this token in the repository or browser config.
- Hosted backup and restore, and the full dashboard regression, remain unverified. The separate test-project sandbox verified selected order, access, invite-link and reset-email flows.

## Private backup

`backup.py` requires Python 3, `pg_dump` on PATH, and environment variables `FINDS_DATABASE_URL`, `FINDS_SUPABASE_URL`, and `FINDS_SERVICE_ROLE_KEY`. Run `python backup.py <private-directory-outside-this-repository>`. The resulting ZIP contains a custom-format database dump and product photos; protect it as sensitive data. Test backup and restore in an isolated test environment before relying on it. Do not restore over production data.

## Schema and functions

`supabase/migrations/202611300004_stage3b.sql` adds the Stage 3B objects without backfilling existing rows. `supabase/functions/invite-seller/index.ts` contains the admin-only sender status, orphan-attachment and test reset operations. Apply schema or deploy functions only to the intended project after reviewing the target and operational impact.
