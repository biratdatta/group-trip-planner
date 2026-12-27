#!/usr/bin/env bash
# One-time setup and deploy to your own Cloudflare account (free plan is enough).
# Run from this folder:  bash deploy.sh
set -euo pipefail
cd "$(dirname "$0")"

[ -d node_modules ] || npm install --no-audit --no-fund

# 1. Sign in to Cloudflare in your browser (skipped if you're already signed in).
npx wrangler whoami >/dev/null 2>&1 || npx wrangler login

# 2. Create the shared database once, and write its id into wrangler.jsonc.
if grep -q REPLACE_WITH_DATABASE_ID wrangler.jsonc; then
  DB_ID=$(npx wrangler d1 list --json | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{const db=JSON.parse(s).find(d=>d.name==="group-trip-planner");process.stdout.write(db?db.uuid:"")})')
  if [ -z "$DB_ID" ]; then
    npx wrangler d1 create group-trip-planner >/dev/null
    DB_ID=$(npx wrangler d1 list --json | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{process.stdout.write(JSON.parse(s).find(d=>d.name==="group-trip-planner").uuid)})')
  fi
  sed -i.bak "s/REPLACE_WITH_DATABASE_ID/$DB_ID/" wrangler.jsonc && rm -f wrangler.jsonc.bak
  echo "Database ready: $DB_ID"
fi

# 3. Publish. The tables are created on the first visit.
npx wrangler deploy
echo
echo "Done. Open the workers.dev link above, create a trip, and tap Invite to share it."
