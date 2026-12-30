# Release / Runbook (BD-039) — bookreading

**Tier:** A flagship  
**Scope:** the Docker Compose stack in `docker-compose.yml` (postgres, backend, ai-service, frontend) and the
checks CI runs. Secret values live only in `.env` (git-ignored) or a private secrets store, never in git.

## Services and ports

| Service | Container | Host port | Notes |
|---|---|---|---|
| postgres (15) | `bookreading-db` | `127.0.0.1:5432` | `POSTGRES_BIND` changes the interface |
| backend (Go) | `bookreading-backend` | `127.0.0.1:8888` (HTTP), `127.0.0.1:9091` (gRPC) | `BACKEND_BIND` changes the HTTP interface |
| ai-service (FastAPI) | `bookreading-ai-service` | `127.0.0.1:8000` | debugging only; the browser goes through the backend's `/api/ai` proxy |
| frontend (Next.js) | `bookreading-frontend` | `3000` | |

## Configure (names only)

```bash
cp .env.example .env            # then edit .env
bash scripts/validate-secrets.sh # fails on a short or old default POSTGRES_PASSWORD / JWT_SECRET
```

`docker compose` refuses to start without `POSTGRES_PASSWORD` and `JWT_SECRET`. The validation script wants
`POSTGRES_PASSWORD` of 16+ characters and `JWT_SECRET` of 32+ (`openssl rand -hex 32`). It does not
know every placeholder of `.env.example`, so replace both values yourself; a pass is not proof of that.

| Variable | Needed for |
|---|---|
| `POSTGRES_PASSWORD`, `JWT_SECRET` | required to start |
| `LLM_PROVIDER` + `OPENAI_API_KEY` or `GEMINI_API_KEY` | translation |
| `AI_SERVICE_TOKEN`, `GRPC_SERVICE_TOKEN` | set both in production |
| `ADMIN_USER_IDS` | accounts that moderate the review queue |
| `STRIPE_*`, `FRONTEND_URL` | billing; leave the Stripe keys empty to run with billing off |
| `ALLOWED_ORIGINS` | CORS, default `http://localhost:3000` |

`.env.example` documents every variable.

## Build and run (compose)

```bash
docker compose build            # the same build CI runs (job "docker compose build")
docker compose up -d            # postgres first; backend and ai-service wait for it to be healthy
docker compose ps               # state and health of each container
docker compose logs -f backend  # or ai-service, frontend, postgres
docker compose down             # stop; the postgres_data volume is kept
```

On the first start with an empty `postgres_data` volume, postgres loads `database/init.sql`. That is
the schema the compose stack runs on.

The versioned files in `database/migrations/` (golang-migrate, `database/README.md`) build a schema
from an **empty** database; CI checks that chain (up, down, up) with `scripts/check-migrations.sh`:

```bash
make migrate-up   DB_URL='postgres://bookreading:<password>@localhost:5432/<empty database>?sslmode=disable'
make migrate-down DB_URL='...'   # rolls back the last one
```

Do not run `make migrate-up` against a database that `init.sql` built: it has no migration version
recorded, so the run starts at 001 and stops at 002 (`idx_chapters_novel_id` already exists). The two
schemas also still differ (`docs/UPGRADE-PLAN.md`, "Schema drift"), so there is no supported way yet
to move an `init.sql` database onto the migrations. Until that is settled, change the schema of a
compose database with reviewed SQL, after a backup.

Migration 011 (`chapter_translation_reports`) runs on both kinds of database as it is. Apply it **before**
starting a backend that has it, since that backend reads the table with every chapter; an older backend
ignores it, so the code can be rolled back without touching the schema:

```bash
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f database/migrations/011_add_chapter_translation_reports.up.sql
```

## Health check

Run after `docker compose up -d`; each must answer HTTP 200.

```bash
curl -fsS http://localhost:8888/api/health   # backend: {"status":"healthy","service":"backend",...}
curl -fsS http://localhost:8888/api/ready    # backend + database: 200 "ready", 503 when the database is down
curl -fsS http://localhost:8000/health       # ai-service: {"status":"healthy",...}
curl -fsS -o /dev/null -w '%{http_code}\n' http://localhost:3000/             # frontend home page
curl -fsS http://localhost:3000/build-info   # frontend build marker
docker compose exec postgres pg_isready -U bookreading
```

`GET /api/health/detailed` on the backend reports each dependency.

Known gap: the compose healthcheck of the backend container probes `/health`, a path the backend does
not serve (its routes are `/api/health` and `/api/ready`), so do not rely on the health column of
`docker compose ps` for the backend; use the `curl` commands above.

Production frontend (Vercel, `https://bookreading.bookchaowalit.com`): the `Deploy smoke` workflow runs
`scripts/deploy-smoke.sh` after each Production deployment (home page, `/build-info` commit, `/about`).
By hand:

```bash
bash scripts/deploy-smoke.sh https://bookreading.bookchaowalit.com
```

Production backend, ai-service and Postgres run in the Railway project `content-bookreading`; the frontend
reaches the backend through the `/api/*` rewrite, and the backend reaches the ai-service on the private network
(`AI_SERVICE_URL`). A push does not deploy them. ai-service starts with `python serve.py`, which listens on IPv4
and IPv6: with `uvicorn --host ::` the Railway health check never got an answer.

## Tests (what CI runs, `.github/workflows/ci.yml`)

Each line runs from the repository root:

```bash
(cd frontend && npm ci && npm run lint && npm run typecheck && npm test)
(cd frontend && npm run build && npx playwright test)    # e2e; CI serves the build with `next start`
(cd backend && go test -race ./...)                      # skips the repository tests, see below
(cd ai-service && python -m pytest -q)
scripts/check-migrations.sh '<url of an EMPTY throwaway database>'   # up, down, up; drops tables
```

The backend repository tests run only when `BOOKREADING_TEST_DATABASE_URL` points at a test database
whose schema was built from the migrations; without it they are skipped, not failed. CI builds that
database with `scripts/check-migrations.sh` first and then sets both `DATABASE_URL` and
`BOOKREADING_TEST_DATABASE_URL` to it:

```bash
scripts/check-migrations.sh '<url of an EMPTY throwaway database>'
(cd backend && BOOKREADING_TEST_DATABASE_URL='<the same url>' DATABASE_URL='<the same url>' go test -race ./...)
```

Locally Playwright starts `next dev` itself; with `CI=1` it starts `next start`, so build first.
The first run needs `npx playwright install chromium`.

## Backup and restore

```bash
./scripts/backup-db.sh                          # pg_dump of the running bookreading-db to backups/*.sql.gz
docker compose --profile backup run --rm backup # the same dump from a one-off container
```

The script exits non-zero when `pg_dump` fails. The one-off container does not: it can exit 0 and
leave an empty or cut-off file, so check its dump before relying on it (`gunzip -t backups/<file>.sql.gz`
passes, and `gunzip -c backups/<file>.sql.gz | tail -n 10 | grep 'PostgreSQL database dump complete'`
prints that line).

Restore into a new, empty database, never over the live one (a plain dump loaded over existing tables
mixes old and new rows). `ON_ERROR_STOP=1` makes `psql` stop and exit non-zero at the first error;
with `pipefail` and `&&` the table list is printed only when every step before it succeeded:

```bash
set -o pipefail
docker exec bookreading-db createdb -U bookreading bookreading_restore \
  && gunzip -c backups/<file>.sql.gz \
  | docker exec -i bookreading-db psql -v ON_ERROR_STOP=1 -U bookreading -d bookreading_restore \
  && docker exec bookreading-db psql -U bookreading -d bookreading_restore -c '\dt'   # look at the result
```

Only when that finished without an error and the tables look right, stop the backend and ai-service
(`docker compose stop backend ai-service`), swap the databases, and start them again:

```bash
docker exec bookreading-db psql --single-transaction -v ON_ERROR_STOP=1 -U bookreading -d postgres \
  -c 'ALTER DATABASE bookreading RENAME TO bookreading_old' \
  -c 'ALTER DATABASE bookreading_restore RENAME TO bookreading' \
  && docker compose start backend ai-service
```

Both renames happen in one transaction: if either fails, neither is kept and the services are not
started. Keep `bookreading_old` until the health check passes. Take a backup before any schema change.

## Rollback

1. Code: check out the previous commit or tag, then `docker compose build && docker compose up -d`, and
   repeat the health check. The Vercel frontend is rolled back by promoting the previous deployment.
2. Schema or data: restore the backup taken before the change (steps above). On a database built from
   the migrations, `make migrate-down` reverts the last one; a down migration can drop columns or tables.

## Owner

Solo operator (bookchaowalit). No multi-person on-call.

## Non-claims

Not proof of production uptime. The compose stack is for a single host; nothing here deploys it.
