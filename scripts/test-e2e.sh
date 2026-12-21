#!/usr/bin/env bash
# Run only against a fresh temporary database, never an existing local/prod DB.
set -euo pipefail
workdir=$(mktemp -d)
trap 'rm -rf "$workdir"' EXIT
export DATABASE_URL="file:$workdir/uptime.db"
export NEXTAUTH_URL="http://127.0.0.1:3077"
export NEXTAUTH_SECRET="$(node -e 'console.log(require("crypto").randomBytes(32).toString("hex"))')"
export CRON_SECRET="$(node -e 'console.log(require("crypto").randomBytes(32).toString("hex"))')"
export DISABLE_SETUP=false MAINTENANCE_MODE=false SMTP_HOST= FCM_SERVICE_ACCOUNT_JSON=
npm run db:push </dev/null
npx --no-install playwright test "$@"
