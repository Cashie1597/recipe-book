# Recipe Book

Local-first **recipe book + meal planner** PWA.

- Recipe book with serving scaling, kcal, and filters (incl. iron / calcium heuristics)
- Week plan, recipe swapper, grocery list, batch tracker
- Chef chat (local or optional live AI), fridge/pantry matcher, tip cards
- Hard rules: **no garlic**, **no sourdough**
- Cook timer, light/dark theme
- Installable PWA

## Quick start (this machine)

```bash
chmod +x scripts/*.sh "Open Meal Planner.command"
./scripts/serve-local.sh
# or double-click: Open Meal Planner.command
```

Open http://127.0.0.1:8766/

## Data

Plans and preferences stay in **browser localStorage** on each device. The server only serves static files + the chef API.

## AI Chef (optional)

| Endpoint | Purpose |
|----------|---------|
| `GET /api/health` | `{ ok, ai, model }` |
| `POST /api/chef` | JSON `{ reply, source }` |
| `POST /api/chef/stream` | Plain-text streamed reply |

Without an API key, a local rule-based chef still answers (and still refuses garlic/sourdough).

For live AI, set any OpenAI-compatible credentials in the environment (or an env file your process manager loads):

```bash
AI_API_KEY=your_key_here
AI_BASE_URL=https://api.groq.com/openai/v1   # example
AI_MODEL=llama-3.3-70b-versatile             # example
PORT=8766
BIND=127.0.0.1                               # prefer loopback unless you trust the network
```

Legacy aliases: `XAI_API_KEY`, `XAI_BASE_URL`, `XAI_MODEL`.  
Never put API keys in the frontend.

See [`.env.example`](.env.example).

## Deploy elsewhere

- **Render:** connect this repo to the [`render.yaml`](render.yaml) blueprint; set `AI_API_KEY` (and optional `AI_BASE_URL` / `AI_MODEL`) as secrets in the dashboard.
- **Your own Linux host:** copy the tree, run `python3 server.py` (or use `scripts/deploy-fedora.sh` with env overrides — see script header). Homelab hostnames and IPs are **not** documented here on purpose.

Private home-network notes (if any) belong in a local-only file such as `DEPLOY.private.md` (gitignored), not in this README.

## PWA cache

After shipping static changes, bump **both**:

- `CACHE` in `sw.js`
- `?v=` on CSS/JS in `index.html` and the SW register URL in `js/app.js`

`/api/*` is never cached.

## Security

If `BIND=0.0.0.0` and `AI_API_KEY` is set, anyone who can reach the port can use your key. Prefer loopback + reverse-proxy auth, or a trusted private network only. Do not expose the chef API to the public internet.
