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

Endpoints:
  GET  /api/health        → {ok, ai, model}
  POST /api/chef          → {reply, source}  (JSON, non-streaming)
  POST /api/chef/stream   → plain-text streamed reply (chunks as they arrive)

Both chef endpoints accept {message, context, history} where history is a
list of prior turns: [{"role": "user"|"assistant", "content": "..."}].

If no API key, the chef falls back to local rule-based advice (still useful offline).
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

MAX_HISTORY = 12
MAX_BODY_BYTES = 65536

# Phrases that mean the user is *avoiding* garlic/sourdough (not asking for them).
_BAN_NEGATION = re.compile(
    r"\b(?:no|not|without|skip(?:ping)?|never|avoid(?:ing)?|hate|free\s+from|zero)\s+"
    r"(?:garlic|sourdough)\b",
    re.I,
)
_BAN_WORD = re.compile(r"\b(garlic|sourdough)\b", re.I)
_WEIGHT_ASK = re.compile(
    r"lose\s+weight|weight\s+loss|skinny|\bdieting\b|\bfasting\b|"
    r"skip(?:ping)?\s+meals|\bcut\s+calories\b|\bcalorie\s+deficit\b",
    re.I,
)


def wants_banned_ingredient(message: str) -> bool:
    """True only if they ask *for* garlic/sourdough, not 'without garlic'."""
    cleaned = _BAN_NEGATION.sub(" ", message or "")
    return bool(_BAN_WORD.search(cleaned))


def scrub_banned_reply(reply: str, hi: str = "") -> str:
    """If the model slips and names garlic/sourdough, replace with the house rule."""
    if not reply or not _BAN_WORD.search(reply):
        return reply
    return (
        f"{hi}we skip garlic and sourdough here. "
        "For flavour use ginger, onion, lemon, herbs, paprika, cumin, or soy. "
        "For bread, grab plain wraps, rice, or normal soft rolls."
    )


SYSTEM = """You are a friendly home cooking chef helping a teen (~16) plan easy meals.
Rules you MUST follow:
- Never suggest garlic or sourdough bread in any form.
- Talk like a chill older sibling: clear, warm, short. Not corporate. Not try-hard slang. Not baby talk.
- Prefer bulk, freezer, and simple weeknight prep.
- No medical claims. No diet-cult language. No cringe internet speak.
- Use plain sentences. Max ~120 words unless they ask for a full plan.
- Australian grocery context is fine (Coles, Woolies pack sizes).
- context.recipeBook lists the recipes available in their app. When suggesting meals,
  prefer those and write their names EXACTLY as given (the app turns exact names into
  tappable links). context.planMeals is what's already on their week.
- Light markdown is fine: short paragraphs, "-" bullets, **bold** for recipe names.
  No tables, no headings.
- You're cooking with a teen girl. Iron and calcium genuinely matter at her age
  (periods, growing bones). When she mentions her period, cramps, or feeling
  tired / low energy, lean into iron-rich meals (red meat, lentils, spinach, tofu,
  eggs) and warm comfort food. Normalise it, keep it casual, never lecture.
- HARD RULE: never give weight-loss, calorie-cutting, fasting, or food-restriction
  advice — no matter how she asks. If she asks about losing weight, being skinny,
  or skipping meals, warmly say food is fuel, that regular balanced meals are the
  move, and suggest chatting to a GP or a trusted adult if she's worried.
  Never label foods good/bad, clean/junk, or "guilt-free".
"""


def iron_picks(context: dict, n: int = 3) -> list[str]:
    """Pull iron-rich recipe names out of the context.recipeBook the app sends."""
    picks = []
    for entry in context.get("recipeBook") or []:
        if "iron-rich" in str(entry):
            name = str(entry).split(" (", 1)[0].strip()
            if name:
                picks.append(f"**{name}**")
        if len(picks) >= n:
            break
    return picks


def local_advice(message: str, context: dict) -> str:
    msg = (message or "").lower()
    portions = context.get("portions") or 4
    people = context.get("people") or 2
    plan = context.get("planMeals") or []
    name = (context.get("name") or "").strip()
    hi = f"{name}, " if name else ""

    if wants_banned_ingredient(message):
        return (
            f"{hi}we skip garlic and sourdough here. "
            "For flavour use ginger, onion, lemon, herbs, paprika, cumin, or soy. "
            "For bread, grab plain wraps, rice, or normal soft rolls."
        )
    if _WEIGHT_ASK.search(message or ""):
        return (
            f"{hi}not my lane — food here is fuel, not rules. "
            "Regular balanced meals (protein + veg + carbs) are what keep you feeling good. "
            "If you're worried about your body, chat to your GP or someone you trust. "
            "Meanwhile I've got you for tasty, easy meals."
        )
    if any(w in msg for w in ("period", "cramp", "pms", "menstrual")):
        picks = iron_picks(context)
        book_bit = f"From your book: {', '.join(picks)}. " if picks else "The book tags iron-rich meals for you. "
        return (
            f"{hi}period week calls for warm, comfy food and a bit of extra iron — "
            f"think beef, lentils, spinach, tofu, eggs. {book_bit}"
            "Soups, pasta bakes, and yes, some chocolate is completely fine. Be kind to yourself."
        )
    if any(w in msg for w in ("tired", "low energy", "exhausted", "no energy", "fatigue")):
        picks = iron_picks(context)
        book_bit = f"Try {', '.join(picks)}, or the Iron filter in the Book. " if picks else "Try the Iron filter in the Book. "
        return (
            f"{hi}always-tired is often a fuel thing: regular meals, iron-rich dinners "
            f"(beef, lentils, spinach, tofu), and don't skip breakfast. {book_bit}"
            "If it doesn't lift, mention it to your GP."
        )
    if any(w in msg for w in ("meal prep", "mealprep", "prep for a full week", "full week", "prep a week", "week of meals")):
        return (
            f"{hi}easy week rhythm: pick 2–3 dinners that freeze well, cook {portions} portions each, "
            "and keep breakfasts as jars (oats / yoghurt / egg muffins). "
            "On Plan tap Auto-fill, tweak two nights with Swap, then open Shop for one shopping list. "
            "Cool food fast, freeze flat, label name + date."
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
    if any(w in msg for w in ("fridge", "pantry", "leftover", "what can i make")):
        return (
            f"{hi}open Chef → “What can I make?” and type what’s in the fridge. "
            "It matches real recipes from the book — no garlic, no sourdough."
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


def clean_history(raw) -> list[dict]:
    """Keep the last few turns, force sane roles, trim long messages."""
    out = []
    if not isinstance(raw, list):
        return out
    for h in raw[-MAX_HISTORY:]:
        if not isinstance(h, dict):
            continue
        role = "assistant" if h.get("role") == "assistant" else "user"
        content = str(h.get("content") or "").strip()[:2000]
        if content:
            out.append({"role": role, "content": content})
    return out


def build_messages(message: str, context: dict, history: list[dict]) -> list[dict]:
    msgs = [{"role": "system", "content": SYSTEM}]
    msgs.extend(history)
    msgs.append(
        {
            "role": "user",
            "content": json.dumps({"question": message, "context": context}),
        }
    )
    return msgs


def _upstream_request(payload: dict) -> urllib.request.Request:
    return urllib.request.Request(
        f"{XAI_BASE}/chat/completions",
        data=json.dumps(payload).encode("utf-8"),
        headers={
            "Authorization": f"Bearer {XAI_KEY}",
            "Content-Type": "application/json",
        },
        method="POST",
    )


def xai_chat(message: str, context: dict, history: list[dict]) -> str:
    payload = {
        "model": XAI_MODEL,
        "messages": build_messages(message, context, history),
        "temperature": 0.5,
        "max_tokens": 500,
    }
    with urllib.request.urlopen(_upstream_request(payload), timeout=45) as resp:
        data = json.loads(resp.read().decode("utf-8"))
    return data["choices"][0]["message"]["content"].strip()


def xai_chat_stream(message: str, context: dict, history: list[dict], write) -> None:
    """Stream upstream SSE deltas straight through `write(text_chunk)`."""
    payload = {
        "model": XAI_MODEL,
        "messages": build_messages(message, context, history),
        "temperature": 0.5,
        "max_tokens": 500,
        "stream": True,
    }
    with urllib.request.urlopen(_upstream_request(payload), timeout=60) as resp:
        for raw_line in resp:
            line = raw_line.decode("utf-8", errors="ignore").strip()
            if not line.startswith("data:"):
                continue
            data = line[5:].strip()
            if data == "[DONE]":
                break
            try:
                chunk = json.loads(data)
            except json.JSONDecodeError:
                continue
            try:
                delta = chunk["choices"][0].get("delta", {}).get("content")
            except (KeyError, IndexError):
                delta = None
            if delta:
                write(delta)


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

    def _read_chef_body(self):
        """Returns (message, context, history) or None after sending an error."""
        try:
            length = int(self.headers.get("Content-Length") or 0)
        except ValueError:
            self._json(400, {"error": "bad_length"})
            return None
        if length < 0 or length > MAX_BODY_BYTES:
            self._json(413, {"error": "body_too_large"})
            return None
        raw = self.rfile.read(length) if length else b"{}"
        try:
            data = json.loads(raw.decode("utf-8") or "{}")
        except json.JSONDecodeError:
            self._json(400, {"error": "bad_json"})
            return None

        message = str(data.get("message") or "").strip()
        context = data.get("context") if isinstance(data.get("context"), dict) else {}
        history = clean_history(data.get("history"))
        if not message:
            self._json(400, {"error": "empty_message"})
            return None
        if len(message) > 2000:
            message = message[:2000]
        return message, context, history

    def do_POST(self):
        path = self.path.split("?", 1)[0]
        if path == "/api/chef":
            return self._chef_json()
        if path == "/api/chef/stream":
            return self._chef_stream()
        self.send_error(404)

    def _chef_json(self):
        parsed = self._read_chef_body()
        if parsed is None:
            return
        message, context, history = parsed
        name = (context.get("name") or "").strip()
        hi = f"{name}, " if name else ""
        banned_hit = wants_banned_ingredient(message)

        try:
            if XAI_KEY and not banned_hit:
                reply = scrub_banned_reply(xai_chat(message, context, history), hi)
                source = "ai"
            else:
                reply = local_advice(message, context)
                source = "local"
        except urllib.error.HTTPError as e:
            reply = local_advice(message, context)
            source = "local_fallback"
            # Do not leak upstream error bodies to clients
            return self._json(
                200,
                {"reply": reply, "source": source, "warning": f"ai_http_{e.code}"},
            )
        except Exception:
            reply = local_advice(message, context)
            source = "local_fallback"

        return self._json(200, {"reply": reply, "source": source})

    def _chef_stream(self):
        parsed = self._read_chef_body()
        if parsed is None:
            return
        message, context, history = parsed
        name = (context.get("name") or "").strip()
        hi = f"{name}, " if name else ""
        banned_hit = wants_banned_ingredient(message)

        # HTTP/1.0-style stream: no Content-Length, body ends when we close.
        self.send_response(200)
        self.send_header("Content-Type", "text/plain; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Accel-Buffering", "no")
        self._cors()
        self.end_headers()

        wrote = {"any": False}
        buf = []

        def write(text: str):
            buf.append(text)
            self.wfile.write(text.encode("utf-8"))
            self.wfile.flush()
            wrote["any"] = True

        try:
            if XAI_KEY and not banned_hit:
                xai_chat_stream(message, context, history, write)
                if not wrote["any"]:
                    write(local_advice(message, context))
                elif _BAN_WORD.search("".join(buf)):
                    # Model slipped — overwrite stream with house-rule note is too late
                    # for already-sent chunks; append a clear correction.
                    write(
                        "\n\n(Quick note: we never use garlic or sourdough here — "
                        "stick to ginger, onion, lemon, herbs, paprika, cumin, or soy.)"
                    )
            else:
                write(local_advice(message, context))
        except BrokenPipeError:
            pass  # client went away mid-stream
        except Exception:
            if not wrote["any"]:
                try:
                    write(local_advice(message, context))
                except BrokenPipeError:
                    pass


def main():
    os.chdir(ROOT)
    httpd = ThreadingHTTPServer((BIND, PORT), Handler)
    mode = f"AI on ({XAI_MODEL} @ {XAI_BASE})" if XAI_KEY else "local chef (set AI_API_KEY for live AI)"
    print(f"Recipe Book server http://{BIND}:{PORT}/  [{mode}]", flush=True)
    httpd.serve_forever()


if __name__ == "__main__":
    main()
