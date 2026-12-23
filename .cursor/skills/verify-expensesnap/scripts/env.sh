# Shared settings. Sourced by launch.sh, doctor.sh, cleanup.sh, live-smoke.sh.
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO="$(cd "$HERE/../../../.." && pwd)"
RUN="${VERIFY_RUN:-/tmp/verify-expensesnap-run}"          # scratch: pids, logs, fixtures. Cleanup deletes it.
EVIDENCE="${VERIFY_EVIDENCE:-/workspace/verify-expensesnap-evidence}"  # proof. Cleanup never touches it.
SITE_PORT="${VERIFY_SITE_PORT:-5188}"
AUTH_PORT=9099   # fixed: js/cloud-account.js hard-codes 9099 and 8181 in emulator mode
FS_PORT=8181
PROJECT=demo-expensesnap   # a "demo-" id makes the emulators refuse any call to a real project
LIVE_URL="${LIVE_URL:-https://expensesnap-jp.web.app}"
TEST_EMAIL=verify@example.test
TEST_PASSWORD=correct-horse-9
FIREBASE_TOOLS="firebase-tools@15.39.0"

# A pid plus every process under it. The Firestore emulator's java runs in its own process group,
# so we match by parentage, not by group.
tree() { local p; echo "$1"; for p in $(pgrep -P "$1" 2>/dev/null); do tree "$p"; done; }

# The Settings "Version" row is typed into index.html (#mAppVersion) and does not read
# APP_VERSION from sw.js, so the two can drift apart. Prints "<label>|<v + APP_VERSION>".
# Callers pass the sw.js and index.html text of the copy they are checking.
settings_version_pair() {  # $1 = sw.js text, $2 = index.html text
  local v label
  v="$(printf '%s' "$1" | grep -o "APP_VERSION = '[0-9]*'" | head -1 | grep -o '[0-9]*')"
  label="$(printf '%s' "$2" | grep -o 'id="mAppVersion"[^>]*>[^<]*' | head -1 | sed 's/.*>//; s/^[[:space:]]*//; s/[[:space:]]*$//')"
  printf '%s|v%s' "$label" "$v"
}
