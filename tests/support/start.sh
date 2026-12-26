#!/usr/bin/env bash
# Starts the built app on port 5055 against DATABASE_URL and waits until it answers.
set -euo pipefail
export NODE_ENV=production COOKIE_SECURE=false KEEP_AWAKE=false PORT=5055 SESSION_SECRET="${SESSION_SECRET:-test-only}"
# Made-up Google keys, so the Google button and its return page are checked too. Nothing is sent to Google.
export GOOGLE_CLIENT_ID=test-only GOOGLE_CLIENT_SECRET=test-only
node dist/index.js > "${SERVER_LOG:-server.log}" 2>&1 &
echo $! > server.pid
for _ in $(seq 60); do curl -fsS http://127.0.0.1:5055/healthz >/dev/null 2>&1 && exit 0; sleep 0.5; done
cat "${SERVER_LOG:-server.log}"; exit 1
