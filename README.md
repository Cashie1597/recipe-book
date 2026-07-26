# Bulk Meal Planner

Local-first **bulk meal planner / tracker / recipe swapper** for household prep.

- **No garlic** recipes  
- **No sourdough** bread  
- Ideal **serving quantity** scaling  
- Recipe **swapper** for plan cells  
- Grocery list from the plan  
- Batch **tracker**  
- **PWA** (install to Dock / Home Screen)  
- **Unsigned** — pure static web; no Mac signing/notarization  

## Route through Fedora (preferred)

App is meant to be served from the garage lab box so any device on the home network (or Tailscale) can open it.

| | |
|--|--|
| SSH | `ssh fedora` → `192.168.1.175` · `ssh fedora-ts` → Tailscale |
| Port | **8766** (outside operator 8700–8799 deck band) |
| Remote dir | `~/apps/bulk-meal-planner` |
| Service | `systemctl --user bulk-meal-planner.service` |

### Deploy from Mac

```bash
cd ~/PROJECTS/bulk-meal-planner
chmod +x scripts/*.sh "Open Meal Planner.command"
./scripts/deploy-fedora.sh
```

If LAN SSH fails, try:

```bash
FEDORA_SSH_HOST=fedora-ts ./scripts/deploy-fedora.sh
```

Then open:

- LAN: http://192.168.1.175:8766/  
- Tailscale: http://100.99.58.51:8766/  

### Sister setup (PWA)

1. Open the Fedora URL on her Mac/iPhone.  
2. Safari/Chrome → **Share / Install** → **Add to Dock** or **Add to Home Screen**.  
3. No signing required.

## Local fallback (Fedora asleep)

```bash
./scripts/serve-local.sh
# or double-click: Open Meal Planner.command
```

Opens http://127.0.0.1:8766/ if Fedora does not answer.

## Data

Everything stays in **browser localStorage** on the device that uses the app. Hosting on Fedora only serves static files — it does not store her meal data on the server.

## AI Chef + tips

- **Chef** tab: “Ask my AI chef” chat + quick prompts + tip cards.
- Server: `server.py` serves static files and `POST /api/chef`, `POST /api/chef/stream` (streamed replies), `GET /api/health`.
- Chat remembers the conversation (multi-turn history) and knows the recipe book — replies that name a recipe become tappable links in the app.
- **Without a key:** local rule-based chef (still useful; never suggests garlic/sourdough). The browser also has its own offline chef if the server is unreachable.
- **Live AI (any OpenAI-compatible API — Groq, Google AI Studio, OpenRouter, xAI…):** on Fedora create:

```bash
ssh fedora
umask 077
printf 'AI_API_KEY=your_key_here\nAI_BASE_URL=https://api.groq.com/openai/v1\nAI_MODEL=llama-3.3-70b-versatile\nPORT=8766\nBIND=0.0.0.0\n' > ~/.config/bulk-meal-planner.env
systemctl --user restart bulk-meal-planner.service
curl -s http://127.0.0.1:8766/api/health
```

Key stays server-side only — never in the browser.

## Project path

`/Users/cashie/PROJECTS/bulk-meal-planner`  
GitHub: https://github.com/Cashie1597/recipe-book

## PWA cache note

After shipping static changes, bump **both**:

- `CACHE` in `sw.js` (e.g. `v20` → `v21`)
- `?v=` on CSS/JS in `index.html` and the SW register URL in `js/app.js`

Otherwise installed PWAs can keep an old shell.

## Security note (Fedora / Tailscale)

`/api/chef` is open to whoever can reach the port. Keep the box on a trusted network, or set `BIND=127.0.0.1` behind a reverse proxy with auth. Do not expose `:8766` to the public internet with `AI_API_KEY` set.
