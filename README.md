# UPG Monitor

Multi-user uptime monitoring with Next.js. First run creates an admin account; then users sign in to manage monitors.

## Local development

1. `npm install`
2. `cp .env.example .env` and fill in values (see comments in `.env.example`). At minimum: `NEXTAUTH_SECRET`, `NEXTAUTH_URL` (e.g. `http://localhost:3077`), `CRON_SECRET`. `DATABASE_URL` defaults to `file:./uptime.db`.
3. `npm run db:push && npm run dev`
4. Open [http://localhost:3077](http://localhost:3077). If no users exist, create the first admin; then sign in.

After pulling code, if the schema changed or you see DB errors: `npm run db:push` again.

---

## Organizing monitors by client

Set the optional **Client** field when adding or editing a monitor (including bulk creation).
The dashboard shows health by client; select a client to open its filtered monitor list.
Switch between client and status grouping, or search by client name. Existing monitors remain
unassigned until edited. Client names are private to each account and included in account
exports/imports, not public status pages. Names are grouped case-insensitively.

## Availability reports

Open **Reports** to review the last 7, 30 or 90 days by current client assignment.
Reports include all owned monitors, including those without recorded checks, and a
CSV download. Availability is successful recorded checks divided by eligible checks
(maintenance excluded), not a time-based SLA; successful latency excludes errors
and missing latency samples. No observations are represented by an em dash or empty
CSV value. The filter applies to both the page and CSV, which is recomputed at download time.

### PDF and monthly reports

Download the branded PDF for the same selected filters. To schedule a monthly PDF,
select a named client, enter a single recipient, explicitly enable delivery and save.
The first eligible run is the next calendar month: on day 1 at 12:00 UTC (09:00 Argentina),
the worker reports the previous UTC calendar month. It catches up only within the
current execution month, and uses the current client assignment.

The scheduler requires configured SMTP and one scheduler owner (or authenticated
`POST /api/cron/monthly-reports` every 15 minutes, with the existing cron secret).
No schedule is enabled by default; settings are private and are not included in account
exports/imports to avoid activating external delivery from restored data. Server DB
backups include them. Changes in group membership pause delivery until reviewed and
saved again. A persistent claim prevents duplicate attempts, including across restarts.
An SMTP failure or interrupted claim is not retried automatically; check the latest
status and SMTP logs. Acceptance by SMTP is not proof of inbox delivery.

## Production

**Oracle Cloud (Always Free):** step-by-step guide with an install script, systemd service, HTTPS via Caddy and daily backups in [deploy/oracle/README.md](deploy/oracle/README.md).

Configure `.env` like local development, but set `NEXTAUTH_URL` to your real HTTPS URL (same URL users open in the browser; no trailing slash). Use a persistent `DATABASE_URL` and back up that file. Full list of variables: `.env.example`.

Deploy — **always run `db:push` before `build`** (the production build queries the database):

```bash
npm install && npm run db:push && npm run build && npm run start
```

- App listens on **3077** — terminate HTTPS at your reverse proxy (Nginx, Caddy, …).
- Cron (every 1–5 min): `curl -H "x-cron-secret: YOUR_CRON_SECRET" "https://your-domain/api/cron/run-checks"`
- After `git pull`: `npm run db:push` and restart the process if the schema changed.
- Pick one scheduler owner per environment: either the in-process scheduler from `src/instrumentation.ts` or an external cron hitting `/api/cron/run-checks`. The in-process scheduler prevents overlapping runs only within the same Node process; multiple app replicas can still tick at the same time unless only one replica owns scheduling.
- For horizontally scaled deployments, prefer an external cron/worker or run exactly one scheduler-enabled app instance. All other web instances should serve requests only.
- Login/API rate limits are in-memory and per Node process. For multi-instance deployments, put rate limiting at the proxy/load balancer or move buckets to a shared store.
- Native app: the Android app uses the token-based API under `/api/v1` (see [docs/mobile-api.md](docs/mobile-api.md)). Push alerts need `FCM_SERVICE_ACCOUNT_JSON` (a Firebase service account key, as one line of JSON); without it push is off.
- The production CSP keeps inline script/style allowances for Next.js compatibility, but does not allow `unsafe-eval`. If you need a stricter policy, plan a nonce-based CSP pass before removing inline allowances.

---

## Commands

| Command | Description |
|--------|-------------|
| `npm run dev` | Dev server (port 3077) |
| `npm run build` | Production build |
| `npm run start` | Production server (port 3077) |
| `npm run db:push` | Apply DB schema (run before `build` in production) |
| `npm run db:generate` | Generate Drizzle migrations |
| `npm run db:studio` | Drizzle Studio (all interfaces; remote-friendly) |
| `npm run db:studio:local` | Drizzle Studio (localhost only) |
| `npm run db:check-users` | List user emails in the DB |
| `npm run lint` | ESLint |
| `npm run knip` | Find unused files/exports/deps ([Knip](https://github.com/webpro-nl/knip)) |

For remote development, set `ALLOWED_DEV_ORIGINS` in `.env` as a comma-separated list of hostnames/IPs that should be allowed to open the dev server.

---

## Security

Do not commit secrets. In production, use HTTPS and never log `x-cron-secret`, auth headers, or secrets in URLs.

## Quality gates

CI runs ESLint, Vitest, a production build on an isolated SQLite database, TypeScript
and a headless Chromium smoke test (first setup, login, owned monitor list and guest
redirect). No production database, real monitor URL or SMTP/FCM credentials are used.

To run the browser smoke test locally (Node 22, Bash):

```bash
npm ci
# Use an isolated DB for the build as well.
export DATABASE_URL=file:./uptime-ci.db NEXTAUTH_URL=http://127.0.0.1:3077
export NEXTAUTH_SECRET=local-test-only CRON_SECRET=local-test-only
npm run db:push
npm run build
npx playwright install chromium
npm run test:e2e
```

`test:e2e` creates and deletes its own temporary database and refuses to reuse a
running server on port 3077. `PLAYWRIGHT_CHROMIUM_EXECUTABLE` can point to a locally
installed Chromium. Unit tests: `npm test`; type checks: `npm run typecheck`.

All local check entry points (cron, web/API manual checks, creation and imports)
share a single in-flight promise per monitor in a Node process. Concurrent callers
receive the same outcome instead of recording two checks; different monitors can
still run in parallel. Scheduler ticks also cannot overlap inside one process.
This does not coordinate multiple processes or remote agents; retain a single
scheduler owner until distributed coordination is implemented.
