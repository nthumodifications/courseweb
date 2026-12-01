# Supabase / Postgres migrations

SQL in this directory targets the **Supabase Postgres** database. When a change
reaches `main`, the `migrate-supabase` job runs `../scripts/migrate.sh`, which
applies every file not yet listed in `private_migrations.applied`. The API
deploys only after it succeeds.

- Name files `YYYYMMDD_HHMMSS_lower_snake.sql`. They run in filename order, each
  in one transaction, so do not use `BEGIN`/`COMMIT` or
  `CREATE INDEX CONCURRENTLY`.
- Never edit, rename or delete a file that is on `main`; add a new one.
- The website and secure-api deploy separately and do not wait for this job, so
  keep migrations backward compatible: add first, remove in a later PR.

Do **not** put Postgres SQL in `services/api/migrations/`. That directory is the
**Cloudflare D1 (SQLite)** migration set and the `migrate-db` job in
`.github/workflows/build.yaml` applies every file in it with
`wrangler d1 migrations apply data-d1 --remote`. A Postgres file there fails the
deploy with `unknown database public ... SQLITE_ERROR [code: 7500]`.
