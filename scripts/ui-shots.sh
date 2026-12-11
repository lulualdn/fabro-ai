#!/bin/sh
# Captures of the real Fabro window (Linux, debug build). Usage: scripts/ui-shots.sh <ui-script.js> <out-dir>
# The UI script calls window.__shot('name') to request a capture and window.__shot('end') to quit.
set -e
cd "$(dirname "$0")/.."
SCRIPT=$(realpath "$1"); OUT=$(realpath -m "$2"); mkdir -p "$OUT"
(cd src-tauri && CARGO_HOME="${CARGO_HOME:-/root/.cargo}" HOME=/root cargo build >/dev/null 2>&1)
export FABRO_DATA="${FABRO_DATA:-$(mktemp -d)}" FABRO_NO_KEYCHAIN=1 FABRO_UI_TEST="$SCRIPT"
Xvfb :77 -screen 0 1360x820x24 >/dev/null 2>&1 & XP=$!
sleep 1
DISPLAY=:77 WEBKIT_DISABLE_DMABUF_RENDERER=1 ./src-tauri/target/debug/fabro 2>&1 | while read -r l; do
  case "$l" in SHOT\ log:*) echo "${l#SHOT }" ;; SHOT\ end) pkill -f target/debug/fabro; break ;; SHOT\ *) n=${l#SHOT }; sleep 0.4; DISPLAY=:77 import -window root "$OUT/$n.png"; echo "shot $n" ;; esac
done
kill $XP 2>/dev/null || true; pkill -f target/debug/fabro || true
