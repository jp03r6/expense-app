#!/usr/bin/env bash
# Read-only. Is this instance ours, the right build, and worth driving? Exit 0 only if every check passes.
. "$(dirname "$0")/env.sh"
bad=0
ok() { echo "ok    $1"; }
no() { echo "FAIL  $1"; bad=1; }

for n in emulators site; do
  pid="$(cat "$RUN/$n.pid" 2>/dev/null || true)"
  if [ -n "$pid" ] && kill -0 "$pid" 2>/dev/null; then ok "$n process $pid is alive"; else no "$n process is not running (run scripts/launch.sh)"; fi
done

# Each port must be held by a process this run started (the launched pid or one of its children).
ours=" $(tree "$(cat "$RUN/emulators.pid" 2>/dev/null || echo 0)" | tr "\n" " ") $(tree "$(cat "$RUN/site.pid" 2>/dev/null || echo 0)" | tr "\n" " ") "
for p in $SITE_PORT $AUTH_PORT $FS_PORT; do
  pid="$(ss -ltnp "sport = :$p" 2>/dev/null | grep -o 'pid=[0-9]*' | head -1 | cut -d= -f2)"
  if [ -n "$pid" ] && [[ "$ours" == *" $pid "* ]]; then ok "port $p is owned by this run (pid $pid)"; else no "port $p is not owned by this run"; fi
done

want="$(grep -o "APP_VERSION = '[0-9]*'" "$REPO/sw.js" | grep -o '[0-9]*')"
got="$(curl -fs "http://127.0.0.1:$SITE_PORT/sw.js" | grep -o "APP_VERSION = '[0-9]*'" | grep -o '[0-9]*')"
[ -n "$want" ] && [ "$want" = "$got" ] && ok "served sw.js APP_VERSION $got matches checkout ($(git -C "$REPO" rev-parse --short HEAD))" || no "served version '$got' != checkout '$want'"

# Settings label in the local checkout must equal "v" + APP_VERSION from the checkout's sw.js.
pair="$(settings_version_pair "$(cat "$REPO/sw.js")" "$(cat "$REPO/index.html")")"
label="${pair%%|*}"; expect="${pair##*|}"
[ -n "$label" ] && [ "$expect" != v ] && [ "$label" = "$expect" ] && ok "local checkout: Settings #mAppVersion '$label' matches sw.js APP_VERSION ($expect)" || no "local checkout: Settings #mAppVersion '$label' != '$expect' (v + APP_VERSION in sw.js)"

hdr="$(curl -fsI "http://127.0.0.1:$SITE_PORT/")"
for h in content-security-policy x-content-type-options x-frame-options; do echo "$hdr" | grep -qi "^$h:" && ok "header $h present" || no "header $h missing"; done
code="$(curl -s -o /dev/null -w '%{http_code}' "http://127.0.0.1:$SITE_PORT/.cursor/skills/verify-expensesnap/SKILL.md")"
[ "$code" = 404 ] && ok "hosting.ignore honored (.cursor/ not served)" || no ".cursor/ is served (got $code)"

curl -fs "http://127.0.0.1:$AUTH_PORT/emulator/v1/projects/$PROJECT/config" | grep -q . && ok "auth emulator up, project $PROJECT" || no "auth emulator not answering"
curl -fs "http://127.0.0.1:$FS_PORT/" >/dev/null && ok "firestore emulator up" || no "firestore emulator not answering"
curl -fs -H 'Authorization: Bearer owner' "http://127.0.0.1:$AUTH_PORT/identitytoolkit.googleapis.com/v1/projects/$PROJECT/accounts:query" -X POST -H 'content-type: application/json' -d '{}' | grep -q "$TEST_EMAIL" && ok "test user $TEST_EMAIL exists" || no "test user missing"
exit $bad
