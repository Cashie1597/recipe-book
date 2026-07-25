#!/usr/bin/env bash
# Local Recipe Book on this Mac (LAN-reachable for phone on same Wi‑Fi).
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
PORT="${PORT:-8766}"
BIND="${BIND:-0.0.0.0}"

# Free the port if something else is holding it
if lsof -tiTCP:"$PORT" -sTCP:LISTEN >/dev/null 2>&1; then
  echo "Port $PORT in use — stopping old listener(s)…"
  lsof -tiTCP:"$PORT" -sTCP:LISTEN | xargs kill 2>/dev/null || true
  sleep 0.3
fi

cd "$ROOT"
export PORT BIND
MAC_IP="$(ipconfig getifaddr en0 2>/dev/null || ipconfig getifaddr en1 2>/dev/null || echo "127.0.0.1")"

echo "Recipe Book (local)"
echo "  This Mac:  http://127.0.0.1:${PORT}/"
echo "  Phone/LAN: http://${MAC_IP}:${PORT}/"
echo "  (same Wi‑Fi as this Mac)"
echo "Ctrl+C to stop."
exec python3 server.py
