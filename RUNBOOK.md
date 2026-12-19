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
./scripts/validate-secrets.sh   # fails on default or short POSTGRES_PASSWORD / JWT_SECRET
```

`docker compose` refuses to start without `POSTGRES_PASSWORD` and `JWT_SECRET`. The validation script wants
`POSTGRES_PASSWORD` of 16+ characters and `JWT_SECRET` of 32+ (`openssl rand -hex 32`).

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

On the first start with an empty `postgres_data` volume, postgres loads `database/init.sql`.
Later schema changes are the versioned files in `database/migrations/` (golang-migrate, see
`database/README.md`):

```bash
make migrate-up   DB_URL='postgres://bookreading:<password>@localhost:5432/bookreading?sslmode=disable'
make migrate-down DB_URL='...'   # rolls back the last one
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

## Tests (what CI runs, `.github/workflows/ci.yml`)

```bash
cd frontend && npm ci && npm run lint && npm run typecheck && npm test
cd frontend && npm run build && npx playwright test    # e2e; CI serves the build with `next start`
cd backend && go test -race ./...                      # repository tests need DATABASE_URL of a test database
cd ai-service && python -m pytest -q
scripts/check-migrations.sh '<url of an EMPTY throwaway database>'   # up, down, up; drops tables
```

Locally Playwright starts `next dev` itself; with `CI=1` it starts `next start`, so build first.
The first run needs `npx playwright install chromium`.

## Backup and restore

```bash
./scripts/backup-db.sh                          # pg_dump of the running bookreading-db to backups/*.sql.gz
docker compose --profile backup run --rm backup # the same dump from a one-off container
gunzip -c backups/<file>.sql.gz | docker exec -i bookreading-db psql -U bookreading -d bookreading   # restore
```

Take a backup before `make migrate-up` on data you care about.

## Rollback

1. Code: check out the previous commit or tag, then `docker compose build && docker compose up -d`, and
   repeat the health check. The Vercel frontend is rolled back by promoting the previous deployment.
2. Schema: `make migrate-down` reverts the last migration. A down migration can drop columns or tables,
   so restore from the backup when data was lost.

## Owner

Solo operator (bookchaowalit). No multi-person on-call.

## Non-claims

Not proof of production uptime. The compose stack is for a single host; nothing here deploys it.
