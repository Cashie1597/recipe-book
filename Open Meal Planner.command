#!/bin/bash
# Double-click: open Recipe Book locally on this Mac (LAN for phone too).
set -euo pipefail
ROOT="$(cd "$(dirname "$0")" && pwd)"
PORT="${PORT:-8766}"
LOCAL="http://127.0.0.1:${PORT}/"
MAC_IP="$(ipconfig getifaddr en0 2>/dev/null || ipconfig getifaddr en1 2>/dev/null || true)"
LAN="${MAC_IP:+http://${MAC_IP}:${PORT}/}"

open_url() {
  open "$1" 2>/dev/null || true
}

# Prefer already-running healthy server
if curl -fsS --connect-timeout 2 "http://127.0.0.1:${PORT}/api/health" >/dev/null 2>&1; then
  echo "Already running → $LOCAL"
  [ -n "${LAN:-}" ] && echo "Phone (same Wi‑Fi): $LAN"
  open_url "$LOCAL"
  exit 0
fi

# Free stale listeners
if lsof -tiTCP:"$PORT" -sTCP:LISTEN >/dev/null 2>&1; then
  lsof -tiTCP:"$PORT" -sTCP:LISTEN | xargs kill 2>/dev/null || true
  sleep 0.3
fi

cd "$ROOT"
PORT="$PORT" BIND=0.0.0.0 python3 server.py >/tmp/bulk-meal-planner-local.log 2>&1 &
echo $! >/tmp/bulk-meal-planner-local.pid
sleep 0.5

echo "Local Recipe Book"
echo "  This Mac:  $LOCAL"
[ -n "${LAN:-}" ] && echo "  Phone:     $LAN"
echo "  PID $(cat /tmp/bulk-meal-planner-local.pid)"
open_url "$LOCAL"
wait
