#!/usr/bin/env bash
# Deploy Recipe Book to a remote Linux host (default SSH host: "fedora")
# and run server.py under a user systemd unit.
#
# Overrides (optional):
#   FEDORA_SSH_HOST   SSH host alias (default: fedora)
#   FEDORA_MEAL_DIR   Absolute remote app dir (default: $HOME/apps/bulk-meal-planner on remote)
#   FEDORA_MEAL_ENV   Absolute remote env file (default: $HOME/.config/bulk-meal-planner.env)
#   FEDORA_MEAL_PORT  Port (default: 8766)
#   FEDORA_PUBLIC_URL Optional URL printed after deploy (no default — keeps IPs out of the repo)
#
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
REMOTE_HOST="${FEDORA_SSH_HOST:-fedora}"
PORT="${FEDORA_MEAL_PORT:-8766}"

echo "→ Checking SSH: ${REMOTE_HOST}"
if ! ssh -o ConnectTimeout=6 -o BatchMode=yes "$REMOTE_HOST" "echo ok" >/dev/null 2>&1; then
  echo "ERROR: cannot SSH to ${REMOTE_HOST}." >&2
  exit 1
fi

# Resolve remote paths on the host so this script never hardcodes usernames.
REMOTE_HOME="$(ssh "$REMOTE_HOST" 'printf %s "$HOME"')"
REMOTE_DIR="${FEDORA_MEAL_DIR:-${REMOTE_HOME}/apps/bulk-meal-planner}"
ENV_FILE="${FEDORA_MEAL_ENV:-${REMOTE_HOME}/.config/bulk-meal-planner.env}"

echo "→ Deploying to ${REMOTE_HOST}:${REMOTE_DIR} (port ${PORT})"

ssh "$REMOTE_HOST" "mkdir -p '$REMOTE_DIR' '$(dirname "$ENV_FILE")'"

rsync -az --delete \
  --exclude '.git' \
  --exclude 'node_modules' \
  --exclude '.venv' \
  --exclude '.DS_Store' \
  --exclude '.env' \
  --exclude 'DEPLOY.private.md' \
  --exclude '*.private.md' \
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
echo "✓ Deployed to ${REMOTE_HOST}:${REMOTE_DIR}"
echo "  Local health on remote: curl -s http://127.0.0.1:${PORT}/api/health"
if [ -n "${FEDORA_PUBLIC_URL:-}" ]; then
  echo "  Public URL: ${FEDORA_PUBLIC_URL}"
else
  echo "  (Set FEDORA_PUBLIC_URL to print a LAN/Tailscale link — kept out of the repo)"
fi
echo "  Live AI: set AI_API_KEY in ${ENV_FILE} on the remote host"
echo "  Tip: bump CACHE / ?v= in sw.js + index.html whenever you ship static changes"
