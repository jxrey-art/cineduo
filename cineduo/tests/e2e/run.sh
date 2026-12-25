# Multi-browser test bench. Needs PostgreSQL 16, Node 20+, Python with Playwright.
# Real database and schema; Supabase HTTP/WebSocket layer and YouTube are simulated.
# FAST=1 skips the 3-minute room-expiry checks.
set -e
cd "$(dirname "$0")"
[ -d node_modules ] || npm install --prefix . --no-save --no-package-lock @supabase/supabase-js@2.121.0 pg ws
bash db.sh
node gateway.mjs > /tmp/cineduo-gateway.log 2>&1 & G=$!
(cd ../.. && SUPABASE_URL=http://localhost:54321 SUPABASE_ANON_KEY=test-anon exec node dev-server.js) > /tmp/cineduo-dev.log 2>&1 & S=$!
trap 'kill $G $S' EXIT
sleep 1.5
python3 e2e.py
