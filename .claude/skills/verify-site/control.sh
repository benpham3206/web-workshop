#!/usr/bin/env bash
# Launch, check and stop the built site for verification. Run from the repo root.
#   control.sh launch   build, then serve dist/ on $VERIFY_PORT (default 4399) in the background
#   control.sh doctor   read-only: is the instance this run started healthy and current?
#   control.sh stop     stop only the server this script started
#   control.sh evidence print a fresh evidence folder (outside the repo; cleanup never removes it)
set -euo pipefail

PORT=${VERIFY_PORT:-4399}
ROOT=$(git rev-parse --show-toplevel)
NAME=$(basename "$ROOT")
STATE=${TMPDIR:-/tmp}/verify-site-$NAME
PIDFILE=$STATE/$PORT.pid
URL=http://127.0.0.1:$PORT
cd "$ROOT"

up() { curl -sf "$URL/" 2>/dev/null | grep -q 'data-view='; }
ours() { [[ -f $PIDFILE ]] && kill -0 "$(cat "$PIDFILE")" 2>/dev/null; }

case ${1:-} in
  launch)
    mkdir -p "$STATE"
    if curl -s -o /dev/null "$URL/" 2>/dev/null && ! ours; then
      echo "port $PORT is served by something this script did not start; set VERIFY_PORT" >&2; exit 1
    fi
    ours && { echo "already running: $URL (pid $(cat "$PIDFILE"))"; exit 0; }
    [[ -d node_modules ]] || npm ci --no-audit --no-fund
    node_modules/.bin/astro build > "$STATE/build.log" 2>&1 || { tail -20 "$STATE/build.log" >&2; exit 1; }
    nohup node_modules/.bin/astro preview --ignore-lock --host 127.0.0.1 --port "$PORT" > "$STATE/preview.log" 2>&1 &
    echo $! > "$PIDFILE"
    for _ in $(seq 1 100); do up && { echo "ready: $URL (pid $(cat "$PIDFILE"))"; exit 0; }; sleep 0.2; done
    echo "not ready after 20 s; see $STATE/preview.log" >&2; exit 1
    ;;
  doctor)
    ok=1
    node -e 'const [a,b]=process.versions.node.split(".").map(Number); process.exit(a>22||(a===22&&b>=22)?0:1)' \
      && echo "node: $(node -v)" || { echo "node: $(node -v), need 22.22 or newer"; ok=0; }
    node -e 'import("playwright").then(()=>0)' 2>/dev/null && echo "playwright: importable" || { echo "playwright: missing (npm ci)"; ok=0; }
    ours && echo "server: pid $(cat "$PIDFILE") on $URL" || { echo "server: none started by this script on port $PORT"; ok=0; }
    up && echo "home: serves a page with data-view" || { echo "home: $URL/ does not serve the site"; ok=0; }
    newer=$(find src public world.md -newer dist/index.html 2>/dev/null | head -3)
    [[ -f dist/index.html && -z $newer ]] && echo "build: dist/ is newer than every source" \
      || { echo "build: stale, rerun launch after stop (newer: ${newer:-no dist})"; ok=0; }
    (( ok )) && echo "doctor: ok" || { echo "doctor: not ready"; exit 1; }
    ;;
  stop)
    if ours; then
      pid=$(cat "$PIDFILE"); kill "$pid" 2>/dev/null || true
      for _ in $(seq 1 50); do kill -0 "$pid" 2>/dev/null || break; sleep 0.1; done
      echo "stopped pid $pid"
    fi
    rm -f "$PIDFILE"
    ;;
  evidence)
    dir=${VERIFY_OUT:-$HOME/.cache/verify-site}/$NAME/$(date +%Y%m%d-%H%M%S)
    mkdir -p "$dir" && echo "$dir"
    ;;
  *)
    sed -n '2,7p' "$0" | sed 's/^# \{0,1\}//'; exit 2
    ;;
esac
