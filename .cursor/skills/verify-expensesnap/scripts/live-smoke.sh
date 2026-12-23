#!/usr/bin/env bash
# Read-only checks on the LIVE site: GET and HEAD requests only. No sign-in, no writes.
. "$(dirname "$0")/env.sh"
bad=0; ok() { echo "ok    $1"; }; no() { echo "FAIL  $1"; bad=1; }
want="$(grep -o "APP_VERSION = '[0-9]*'" "$REPO/sw.js" | grep -o '[0-9]*')"
got="$(curl -fs "$LIVE_URL/sw.js" | grep -o "APP_VERSION = '[0-9]*'" | grep -o '[0-9]*')"
[ "$got" = "$want" ] && ok "live sw.js APP_VERSION $got matches this checkout" || no "live version '$got' != checkout '$want' (main may be ahead of the last deploy)"
hdr="$(curl -fsI "$LIVE_URL/")"
for h in content-security-policy x-content-type-options x-frame-options referrer-policy permissions-policy cross-origin-opener-policy strict-transport-security; do
  echo "$hdr" | grep -qi "^$h:" && ok "header $h" || no "header $h missing"
done
live_sw="$(curl -fs "$LIVE_URL/sw.js")"
html="$(curl -fs "$LIVE_URL/")"
# Settings label on the live page must equal "v" + APP_VERSION from the live sw.js.
pair="$(settings_version_pair "$live_sw" "$html")"
label="${pair%%|*}"; expect="${pair##*|}"
[ -n "$label" ] && [ "$expect" != v ] && [ "$label" = "$expect" ] && ok "live: Settings #mAppVersion '$label' matches live sw.js APP_VERSION ($expect)" || no "live: Settings #mAppVersion '$label' != '$expect' (v + live APP_VERSION)"
echo "$html" | grep -q 'id="accountForm"' && ok "page has the sign-in form" || no "sign-in form missing from index.html"
for f in firebase.json firestore.rules README.md server.py start.bat .firebaserc; do
  c="$(curl -s -o /dev/null -w '%{http_code}' "$LIVE_URL/$f")"
  # Firebase Hosting answers 200 + index.html for unknown paths in SPA mode; 404 is also fine. Flag only real file contents.
  body="$(curl -fs "$LIVE_URL/$f" | head -c 200)"
  if echo "$body" | grep -qiE 'rules_version|"hosting"|# ExpenseSnap|import http'; then no "$f is publicly readable"; else ok "$f not exposed ($c)"; fi
done
# Private project files that must never be published. Ask for a real file inside
# each hidden folder (a folder name alone can 404 while its files are served).
for f in .cursor/skills/verify-expensesnap/SKILL.md .cursor/skills/verify-expensesnap/scripts/env.sh \
         .cursor/skills/verify-expensesnap/scripts/doctor.sh .cursor/skills/verify-expensesnap/scripts/live-smoke.sh \
         .cursor/skills/verify-expensesnap/scripts/package.json .git/HEAD .git/config .env; do
  c="$(curl -s -o /dev/null -w '%{http_code}' "$LIVE_URL/$f")"
  [ "$c" = 404 ] && ok "live: /$f is not published (404)" || no "live: /$f returned $c, expected 404"
done
# Render check: load the live page in headless Chromium and confirm the sign-in form is visible and nothing blocked by CSP.
(cd "$HERE" && [ -d node_modules/playwright ] || npm install --no-audit --no-fund --silent) >/dev/null 2>&1
mkdir -p "$EVIDENCE/live-smoke"
LIVE_URL="$LIVE_URL" OUT="$EVIDENCE/live-smoke" node "$HERE/live-render.mjs" && ok "live page renders (screenshot in $EVIDENCE/live-smoke)" || no "live page did not render cleanly"
exit $bad
