#!/usr/bin/env python3
"""
Static file server + optional AI Chef API for Recipe Book.

Env:
  PORT              default 8766
  BIND              default 0.0.0.0
  AI_API_KEY        optional — enables live AI chef (any OpenAI-compatible API)
  AI_MODEL          default grok-4.5
  AI_BASE_URL       default https://api.x.ai/v1
  (XAI_API_KEY / XAI_MODEL / XAI_BASE_URL still work as legacy aliases)

If no API key, /api/chef returns local rule-based advice (still useful offline).
"""

from __future__ import annotations

import json
import os
import re
import urllib.error
import urllib.request
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

ROOT = Path(__file__).resolve().parent
PORT = int(os.environ.get("PORT", "8766"))
BIND = os.environ.get("BIND", "0.0.0.0")
XAI_KEY = (os.environ.get("AI_API_KEY") or os.environ.get("XAI_API_KEY") or "").strip()
XAI_MODEL = os.environ.get("AI_MODEL") or os.environ.get("XAI_MODEL") or "grok-4.5"
XAI_BASE = (os.environ.get("AI_BASE_URL") or os.environ.get("XAI_BASE_URL") or "https://api.x.ai/v1").rstrip("/")

SYSTEM = """You are a friendly home cooking chef helping a teen (~16) plan easy meals.
Rules you MUST follow:
- Never suggest garlic or sourdough bread in any form.
- Talk like a chill older sibling: clear, warm, short. Not corporate. Not try-hard slang. Not baby talk.
- Prefer bulk, freezer, and simple weeknight prep.
- No medical claims. No diet-cult language. No cringe internet speak.
- Use plain sentences. Max ~120 words unless they ask for a full plan.
- Australian grocery context is fine (Coles, Woolies pack sizes).
"""


def local_advice(message: str, context: dict) -> str:
    msg = (message or "").lower()
    portions = context.get("portions") or 4
    people = context.get("people") or 2
    plan = context.get("planMeals") or []
    name = (context.get("name") or "").strip()
    hi = f"{name}, " if name else ""

    if any(w in msg for w in ("garlic", "sourdough")):
        return (
            f"{hi}we skip garlic and sourdough here. "
            "For flavour use ginger, onion, lemon, herbs, paprika, cumin, or soy. "
            "For bread, grab plain wraps, rice, or normal soft rolls."
        )
    if any(w in msg for w in ("protein", "gym", "muscle")):
        return (
            f"{hi}try to get a solid protein at every meal. Cooking about {portions} portions at a time? "
            "Batch chicken, mince, eggs, yoghurt, or beans. "
            "Fill your week, then use Shop so you only buy what you need."
        )
    if any(w in msg for w in ("breakfast", "morning")):
        return (
            f"{hi}breakfast is easiest as jars — oats, yoghurt, or egg muffins. "
            "Make 5 on Sunday night. Zero thinking in the morning."
        )
    if any(w in msg for w in ("shop", "grocery", "buy")):
        return (
            f"{hi}go Plan → Auto-fill (or add meals yourself), then open Shop. "
            "The list is already sized for you. Tick stuff off as you grab it."
        )
    if any(w in msg for w in ("swap", "bored", "same", "boring")):
        return (
            f"{hi}on Plan, tap a meal → Swap this. You’ll get similar easy options (no garlic, no sourdough). "
            "Change one dinner a week so it doesn’t feel samey."
        )
    if any(w in msg for w in ("freezer", "freeze", "batch")):
        return (
            f"{hi}cook {portions} portions, cool them quick, freeze flat. Label name + date. "
            "Keep one tray in the fridge for the next couple of days so nothing goes off."
        )
    if any(w in msg for w in ("calorie", "kcal", "energy", "how much")):
        return (
            f"{hi}every recipe shows kcal per serving — tap the card to see. "
            "Plan totals up automatically once you've filled your week."
        )
    if plan:
        return (
            f"{hi}you’ve got {len(plan)} meals planned for {people} people, "
            f"in batches of {portions}. "
            "Next: open Shop for one list, or ask me about a dinner you want to swap."
        )
    return (
        f"{hi}want some ideas? Browse Recipes or tap Auto-fill to get a week going. "
        f"Batches are {portions} portions — adjust that in You. "
        "Ask me about protein, shopping, swaps, or calories anytime."
    )


def xai_chat(message: str, context: dict) -> str:
    payload = {
        "model": XAI_MODEL,
        "messages": [
            {"role": "system", "content": SYSTEM},
            {
                "role": "user",
                "content": json.dumps(
                    {
                        "question": message,
                        "context": context,
                    }
                ),
            },
        ],
        "temperature": 0.5,
        "max_tokens": 400,
    }
    req = urllib.request.Request(
        f"{XAI_BASE}/chat/completions",
        data=json.dumps(payload).encode("utf-8"),
        headers={
            "Authorization": f"Bearer {XAI_KEY}",
            "Content-Type": "application/json",
        },
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=45) as resp:
        data = json.loads(resp.read().decode("utf-8"))
    return data["choices"][0]["message"]["content"].strip()


class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(ROOT), **kwargs)

    def log_message(self, fmt, *args):
        sys_stderr = __import__("sys").stderr
        sys_stderr.write("%s - %s\n" % (self.address_string(), fmt % args))

    def _cors(self):
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")

    def _json(self, code: int, obj: dict):
        body = json.dumps(obj).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self._cors()
        self.end_headers()
        self.wfile.write(body)

    def do_OPTIONS(self):
        self.send_response(204)
        self._cors()
        self.end_headers()

    def do_GET(self):
        path = self.path.split("?", 1)[0]
        if path == "/api/health":
            return self._json(
                200,
                {
                    "ok": True,
                    "ai": bool(XAI_KEY),
                    "model": XAI_MODEL if XAI_KEY else None,
                },
            )
        return super().do_GET()

    def do_POST(self):
        path = self.path.split("?", 1)[0]
        if path != "/api/chef":
            self.send_error(404)
            return
        length = int(self.headers.get("Content-Length") or 0)
        raw = self.rfile.read(length) if length else b"{}"
        try:
            data = json.loads(raw.decode("utf-8") or "{}")
        except json.JSONDecodeError:
            return self._json(400, {"error": "bad_json"})

        message = str(data.get("message") or "").strip()
        context = data.get("context") if isinstance(data.get("context"), dict) else {}
        if not message:
            return self._json(400, {"error": "empty_message"})
        if len(message) > 2000:
            message = message[:2000]

        # hard refuse banned asks that try to force garlic/sourdough recipes
        banned_hit = re.search(r"\b(garlic|sourdough)\b", message, re.I)

        try:
            if XAI_KEY and not banned_hit:
                reply = xai_chat(message, context)
                source = "ai"
            else:
                reply = local_advice(message, context)
                source = "local"
        except urllib.error.HTTPError as e:
            reply = local_advice(message, context)
            source = "local_fallback"
            err = e.read().decode("utf-8", errors="ignore")[:200]
            return self._json(
                200,
                {"reply": reply, "source": source, "warning": f"ai_http_{e.code}", "detail": err},
            )
        except Exception:
            reply = local_advice(message, context)
            source = "local_fallback"

        return self._json(200, {"reply": reply, "source": source})


def main():
    os.chdir(ROOT)
    httpd = ThreadingHTTPServer((BIND, PORT), Handler)
    mode = f"AI on ({XAI_MODEL} @ {XAI_BASE})" if XAI_KEY else "local chef (set AI_API_KEY for live AI)"
    print(f"Recipe Book server http://{BIND}:{PORT}/  [{mode}]", flush=True)
    httpd.serve_forever()


if __name__ == "__main__":
    main()
