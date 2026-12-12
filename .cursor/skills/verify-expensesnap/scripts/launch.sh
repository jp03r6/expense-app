#!/usr/bin/env bash
# Start local Firebase emulators (auth + firestore) and a static server for this checkout. Never touches the live project.
set -euo pipefail
. "$(dirname "$0")/env.sh"

port_busy() { ss -ltn "sport = :$1" | grep -q LISTEN; }
if [ -f "$RUN/site.pid" ] && kill -0 "$(cat "$RUN/site.pid")" 2>/dev/null; then
  echo "already running from an earlier launch (run scripts/cleanup.sh first for a clean start)"; exit 0
fi
for p in $SITE_PORT $AUTH_PORT $FS_PORT; do
  if port_busy $p; then echo "FAIL: port $p is in use by something this run did not start. Not driving a shared instance." >&2; exit 1; fi
done

# Firestore's emulator needs Java 21+. Look on PATH, then JAVA_HOME, then the box's copy.
JAVA_BIN="$(command -v java || true)"
[ -z "$JAVA_BIN" ] && [ -n "${JAVA_HOME:-}" ] && JAVA_BIN="$JAVA_HOME/bin/java"
[ -z "$JAVA_BIN" ] && JAVA_BIN="$(ls /workspace/expensesnap-audit/tools/jdk-*/bin/java 2>/dev/null | head -1 || true)"
[ -x "$JAVA_BIN" ] || { echo "FAIL: no Java found (install JDK 21+ or set JAVA_HOME)" >&2; exit 1; }
export PATH="$(dirname "$JAVA_BIN"):$PATH"

mkdir -p "$RUN" "$EVIDENCE"
if [ ! -d "$HERE/node_modules/playwright" ]; then (cd "$HERE" && npm install --no-audit --no-fund --silent); fi

# Run from $RUN so emulator debug logs land there, not in the repo.
cd "$RUN"
setsid npx --yes "$FIREBASE_TOOLS" emulators:start --only auth,firestore --project "$PROJECT" --config "$REPO/firebase.json" > "$RUN/emulators.log" 2>&1 &
echo $! > "$RUN/emulators.pid"
setsid node "$HERE/serve.mjs" "$SITE_PORT" "$REPO" > "$RUN/site.log" 2>&1 &
echo $! > "$RUN/site.pid"

# Ready = all three answer. The Firestore emulator can take ~20s on a cold start.
for i in $(seq 1 90); do
  if curl -fs "http://127.0.0.1:$AUTH_PORT/" >/dev/null && curl -fs "http://127.0.0.1:$FS_PORT/" >/dev/null && curl -fs "http://127.0.0.1:$SITE_PORT/sw.js" >/dev/null; then READY=1; break; fi
  for n in emulators site; do kill -0 "$(cat "$RUN/$n.pid")" 2>/dev/null || { echo "FAIL: $n exited early. See $RUN/$n.log" >&2; exit 1; }; done
  sleep 1
done
[ "${READY:-}" = 1 ] || { echo "FAIL: not ready after 90s. See $RUN/emulators.log" >&2; exit 1; }

# Seed one test user (fresh emulator = empty data, so this always works).
curl -fs -X POST "http://127.0.0.1:$AUTH_PORT/identitytoolkit.googleapis.com/v1/accounts:signUp?key=fake" \
  -H 'content-type: application/json' -d "{\"email\":\"$TEST_EMAIL\",\"password\":\"$TEST_PASSWORD\"}" > /dev/null
echo "READY site=http://127.0.0.1:$SITE_PORT auth=:$AUTH_PORT firestore=:$FS_PORT user=$TEST_EMAIL run=$RUN"
