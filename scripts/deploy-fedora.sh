#!/usr/bin/env bash
# Deploy Recipe Book to Fedora and run server.py (static + /api/chef).
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
REMOTE_HOST="${FEDORA_SSH_HOST:-fedora}"
REMOTE_DIR="${FEDORA_MEAL_DIR:-/home/Cashie1597/apps/bulk-meal-planner}"
PORT="${FEDORA_MEAL_PORT:-8766}"
ENV_FILE="${FEDORA_MEAL_ENV:-/home/Cashie1597/.config/bulk-meal-planner.env}"

echo "→ Deploying to ${REMOTE_HOST}:${REMOTE_DIR} (port ${PORT})"

if ! ssh -o ConnectTimeout=6 -o BatchMode=yes "$REMOTE_HOST" "echo ok" >/dev/null 2>&1; then
  echo "ERROR: cannot SSH to ${REMOTE_HOST}." >&2
  exit 1
fi

ssh "$REMOTE_HOST" "mkdir -p '$REMOTE_DIR' '$(dirname "$ENV_FILE")'"

rsync -az --delete \
  --exclude '.git' \
  --exclude 'node_modules' \
  --exclude '.venv' \
  --exclude '.DS_Store' \
  --exclude '.env' \
  "$ROOT/" "$REMOTE_HOST:$REMOTE_DIR/"

# Optional: copy local AI key if present (never print it). Prefers AI_API_KEY; XAI_* still works.
AI_KEY_VALUE="${AI_API_KEY:-${XAI_API_KEY:-}}"
AI_BASE_VALUE="${AI_BASE_URL:-${XAI_BASE_URL:-}}"
AI_MODEL_VALUE="${AI_MODEL:-${XAI_MODEL:-}}"
if [ -n "$AI_KEY_VALUE" ]; then
  ssh "$REMOTE_HOST" "umask 077; {
    printf 'AI_API_KEY=%s\n' \"$AI_KEY_VALUE\"
    [ -n \"$AI_BASE_VALUE\" ] && printf 'AI_BASE_URL=%s\n' \"$AI_BASE_VALUE\"
    [ -n \"$AI_MODEL_VALUE\" ] && printf 'AI_MODEL=%s\n' \"$AI_MODEL_VALUE\"
    printf 'PORT=%s\nBIND=0.0.0.0\n' \"$PORT\"
  } > '$ENV_FILE'"
  echo "→ Wrote remote env file (AI_API_KEY present locally)"
elif ssh "$REMOTE_HOST" "test -f '$ENV_FILE'"; then
  echo "→ Using existing remote env: $ENV_FILE"
else
  ssh "$REMOTE_HOST" "umask 077; printf 'PORT=%s\nBIND=0.0.0.0\n# AI_API_KEY=\n# AI_BASE_URL=\n# AI_MODEL=\n' \"$PORT\" > '$ENV_FILE'"
  echo "→ No AI_API_KEY set — chef uses local advice until you add a key to $ENV_FILE"
fi

ssh "$REMOTE_HOST" bash -s <<EOF
set -euo pipefail
mkdir -p ~/.config/systemd/user
cat > ~/.config/systemd/user/bulk-meal-planner.service <<UNIT
[Unit]
Description=Recipe Book (static + AI chef API)
After=network.target

[Service]
Type=simple
WorkingDirectory=${REMOTE_DIR}
EnvironmentFile=-${ENV_FILE}
Environment=PORT=${PORT}
Environment=BIND=0.0.0.0
ExecStart=/usr/bin/python3 ${REMOTE_DIR}/server.py
Restart=on-failure
RestartSec=3

[Install]
WantedBy=default.target
UNIT
systemctl --user daemon-reload
systemctl --user enable --now bulk-meal-planner.service
systemctl --user restart bulk-meal-planner.service
sleep 0.4
systemctl --user --no-pager --full status bulk-meal-planner.service | head -18
curl -sS -o /dev/null -w "health %{http_code}\n" http://127.0.0.1:${PORT}/api/health || true
curl -sS http://127.0.0.1:${PORT}/api/health || true
echo
EOF

echo
echo "✓ Deployed."
echo "  App:    http://192.168.1.175:${PORT}/"
echo "  Health: http://192.168.1.175:${PORT}/api/health"
echo "  Live AI: set AI_API_KEY (and optional AI_BASE_URL / AI_MODEL) in ${ENV_FILE}"
echo "  Tip: bump CACHE / ?v= in sw.js + index.html whenever you ship static changes"
