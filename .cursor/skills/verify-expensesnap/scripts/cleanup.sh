#!/usr/bin/env bash
# Stop only what launch.sh started (by saved pid, whole process group), then delete scratch. Evidence is never touched.
. "$(dirname "$0")/env.sh"
for n in emulators site; do
  pid="$(cat "$RUN/$n.pid" 2>/dev/null || true)"
  if [ -n "$pid" ] && kill -0 "$pid" 2>/dev/null; then
    all="$(tree "$pid")"
    kill -TERM $all 2>/dev/null || true
    for i in 1 2 3 4 5 6 7 8 9 10; do kill -0 $all 2>/dev/null || break; sleep 1; done
    kill -KILL $all 2>/dev/null || true
    echo "stopped $n ($(echo $all | wc -w) processes)"
  fi
done
rm -rf "$RUN"
for p in $SITE_PORT $AUTH_PORT $FS_PORT; do ss -ltn "sport = :$p" | grep -q LISTEN && echo "WARN: port $p still busy"; done
echo "cleaned. evidence kept in $EVIDENCE"
