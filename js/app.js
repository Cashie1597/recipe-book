import {
  BANNED_INGREDIENTS,
  RECIPES,
  recipeById,
  scaleIngredients,
  suggestSwaps,
  recipeIsSafe,
  isIronRich,
  isCalciumRich,
} from "./recipes.js";
import { TIPS } from "./tips.js";

/* v4 = clean slate for the “this is the one” build */
const LS_STATE = "bulk-meal-planner-v4";
const LS_SHOP = "bulk-meal-shop-checks-v4";
const LS_CHAT = "bulk-meal-chat-v1";
const LEGACY_LS = [
  "bulk-meal-planner-v1",
  "bulk-meal-planner-v2",
  "bulk-meal-planner-v3",
  "bulk-meal-shop-checks",
];
const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const SLOTS = ["breakfast", "lunch", "dinner"];
const SLOT_LABEL = { breakfast: "Breakfast", lunch: "Lunch", dinner: "Dinner" };

const PREF_KEYS = ["mild", "highProtein", "vegetarianLean", "quickMeals", "ironFocus"];
const THEME_KEYS = ["auto", "light", "dark"];
const CHAT_MAX = 80;
const CHAT_HISTORY_SENT = 12;

const FILTERS = [
  { id: "all", label: "All" },
  { id: "easy", label: "Easy" },
  { id: "breakfast", label: "Breakfast" },
  { id: "bulk", label: "Big batch" },
  { id: "quick", label: "Quick" },
  { id: "protein", label: "Protein" },
  { id: "iron", label: "Iron" },
  { id: "calcium", label: "Calcium" },
  { id: "vegetarian", label: "Veg" },
];

/* Longest keyword wins, so “coconut milk” lands in Pantry, not Dairy. */
const AISLES = [
  {
    id: "produce",
    label: "Fruit & veg",
    words: [
      "onion", "tomato", "broccolini", "broccoli", "carrot", "spinach", "zucchini",
      "capsicum", "cucumber", "lettuce", "sweet potato", "potato", "pumpkin",
      "mushroom", "lemon", "lime", "banana", "berries", "berry", "apple", "avocado",
      "ginger", "basil", "coriander", "parsley", "spring onion", "celery", "corn",
      "peas", "green beans", "cabbage", "kale", "salad", "veg mix", "herbs", "fruit",
      "mango", "orange", "pear", "grapes",
    ],
  },
  {
    id: "meat",
    label: "Meat & seafood",
    words: [
      "chicken", "beef", "mince", "turkey", "pork", "lamb", "salmon", "tuna",
      "fish", "prawn", "cod", "sausage", "bacon", "ham", "steak", "drumstick",
    ],
  },
  {
    id: "dairy",
    label: "Dairy, eggs & fridge",
    words: [
      "milk", "cheese", "yoghurt", "yogurt", "butter", "cream", "egg", "feta",
      "mozzarella", "parmesan", "cottage", "tofu", "hummus", "tzatziki",
    ],
  },
  {
    id: "bakery",
    label: "Bakery",
    words: ["bread", "roll", "bun", "pita", "wrap", "tortilla"],
  },
  {
    id: "frozen",
    label: "Frozen",
    words: ["frozen"],
  },
  {
    id: "pantry",
    label: "Pantry",
    words: [
      "rice", "pasta", "oats", "flour", "sugar", "oil", "soy sauce", "soy", "sauce",
      "stock", "paprika", "cumin", "oregano", "salt", "pepper", "honey",
      "peanut butter", "peanut", "chickpea", "lentil", "bean", "quinoa", "barley",
      "noodle", "coconut milk", "coconut", "tinned", "canned", "vinegar", "miso",
      "chia", "curry", "seeds", "nuts", "spice", "cinnamon", "vanilla", "maple",
      "sesame", "cornflour", "breadcrumb", "passata", "tomato paste", "risotto",
      "arborio", "couscous",
    ],
  },
];
const AISLE_OTHER = { id: "other", label: "Everything else" };
const AISLE_WORDS = AISLES.flatMap((a) => a.words.map((w) => [w, a])).sort(
  (x, y) => y[0].length - x[0].length,
);

const defaultState = () => ({
  profile: {
    setupComplete: false,
    displayName: "",
    people: 2,
    days: 7,
    targetServingsPerMeal: 4,
    targetProteinG: 100,
    targetKcal: 2000,
    notes: "",
    theme: "auto",
    bans: [...BANNED_INGREDIENTS],
    prefs: {
      mild: false,
      highProtein: true,
      vegetarianLean: false,
      quickMeals: false,
      ironFocus: false,
    },
  },
  plan: {},
  log: [],
});

function mergeState(parsed) {
  const base = defaultState();
  const next = { ...base, ...parsed };
  next.profile = {
    ...base.profile,
    ...(parsed.profile || {}),
    prefs: { ...base.profile.prefs, ...((parsed.profile && parsed.profile.prefs) || {}) },
    bans: [...BANNED_INGREDIENTS],
  };
  if (!THEME_KEYS.includes(next.profile.theme)) next.profile.theme = "auto";
  next.plan = parsed.plan || {};
  next.log = Array.isArray(parsed.log) ? parsed.log : [];
  return next;
}

function wipeLegacyStorage() {
  try {
    for (const k of LEGACY_LS) localStorage.removeItem(k);
  } catch {
    /* ignore */
  }
}

function resetAllData() {
  try {
    localStorage.removeItem(LS_STATE);
    localStorage.removeItem(LS_SHOP);
    localStorage.removeItem(LS_CHAT);
    wipeLegacyStorage();
  } catch {
    /* ignore */
  }
  state = defaultState();
  shopChecks = {};
  chatLog = [];
  bookIndex = 0;
  bookItems = [];
  bookListMode = false;
  activeFilter = "all";
  currentTab = "recipes";
  save();
  applyTheme();
  seedChatGreeting();
  renderChat();
  paint();
  showSetup(0);
  toast("Fresh start");
}

function load() {
  wipeLegacyStorage();
  try {
    const raw = localStorage.getItem(LS_STATE);
    if (!raw) return defaultState();
    const next = mergeState(JSON.parse(raw));
    if (next.profile.setupComplete == null) next.profile.setupComplete = false;
    return next;
  } catch {
    return defaultState();
  }
}

function save() {
  localStorage.setItem(LS_STATE, JSON.stringify(state));
}

function loadChecks() {
  try {
    return JSON.parse(localStorage.getItem(LS_SHOP) || "{}");
  } catch {
    return {};
  }
}

function saveChecks(map) {
  localStorage.setItem(LS_SHOP, JSON.stringify(map));
}

function loadChat() {
  try {
    const arr = JSON.parse(localStorage.getItem(LS_CHAT) || "[]");
    return Array.isArray(arr)
      ? arr.filter((m) => m && (m.role === "user" || m.role === "chef") && m.text)
      : [];
  } catch {
    return [];
  }
}

function saveChat() {
  try {
    localStorage.setItem(LS_CHAT, JSON.stringify(chatLog.slice(-CHAT_MAX)));
  } catch {
    /* storage full — chat is disposable */
  }
}

let state = load();
let shopChecks = loadChecks();
let chatLog = loadChat();
let activeFilter = "all";
let currentTab = "recipes";
let setupStep = 0;
const SETUP_LAST = 3;
let bookIndex = 0;
let bookItems = [];
let bookListMode = false;
let bookTouchX = null;
let chefBusy = false;

function planKey(day, slot) {
  return `${day}|${slot}`;
}

function el(id) {
  return document.getElementById(id);
}

function buzz(pattern = 12) {
  try {
    navigator.vibrate?.(pattern);
  } catch {
    /* ignore */
  }
}

function toast(msg, opts = {}) {
  const t = el("toast");
  t.innerHTML = "";
  const span = document.createElement("span");
  span.textContent = msg;
  t.appendChild(span);
  if (typeof opts.undo === "function") {
    const b = document.createElement("button");
    b.type = "button";
    b.textContent = "Undo";
    b.addEventListener("click", () => {
      t.hidden = true;
      clearTimeout(toast._t);
      opts.undo();
    });
    t.appendChild(b);
  }
  t.hidden = false;
  clearTimeout(toast._t);
  toast._t = setTimeout(() => {
    t.hidden = true;
  }, opts.undo ? 5000 : 1800);
}

function clamp(n, a, b) {
  return Math.min(b, Math.max(a, n));
}

function esc(s) {
  return String(s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function prettyQty(q) {
  return Number.isInteger(q) ? String(q) : String(Math.round(q * 10) / 10);
}

function activeDays() {
  return DAYS.slice(0, state.profile.days);
}

function todayName() {
  return DAYS[(new Date().getDay() + 6) % 7];
}

function planCount() {
  return Object.values(state.plan).filter(Boolean).length;
}

function safeRecipes() {
  return RECIPES.filter(recipeIsSafe);
}

function matchesFilter(r) {
  if (activeFilter === "all") return true;
  if (activeFilter === "quick") return r.prepMin + r.cookMin <= 35 || r.tags.includes("quick");
  if (activeFilter === "easy") return r.tags.includes("easy") || r.ingredients.length <= 7;
  if (activeFilter === "iron") return isIronRich(r);
  if (activeFilter === "calcium") return isCalciumRich(r);
  return r.tags.includes(activeFilter);
}

function nutBadges(r) {
  const out = [];
  if (isIronRich(r)) out.push('<span class="nut iron">Iron-rich</span>');
  if (isCalciumRich(r)) out.push('<span class="nut cal">Calcium</span>');
  return out.join("");
}

/* —— theme —— */
function applyTheme() {
  const choice = THEME_KEYS.includes(state.profile.theme) ? state.profile.theme : "auto";
  const root = document.documentElement;
  if (choice === "auto") root.removeAttribute("data-theme");
  else root.dataset.theme = choice;
  const dark =
    choice === "dark" ||
    (choice === "auto" && window.matchMedia?.("(prefers-color-scheme: dark)").matches);
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute("content", dark ? "#191411" : "#faf6f3");
}

function paintThemeChips() {
  const root = el("themeChoice");
  if (!root) return;
  const choice = state.profile.theme || "auto";
  root.querySelectorAll("[data-theme-choice]").forEach((btn) => {
    btn.setAttribute(
      "aria-pressed",
      btn.getAttribute("data-theme-choice") === choice ? "true" : "false",
    );
  });
}

/* —— header —— */
const PAGE = {
  recipes: { title: "Recipes", sub: () => `${safeRecipes().length} easy meals · Coles / Woolies sizes` },
  plan: { title: "Your week", sub: () => (planCount() ? `${planCount()} meals locked in` : "Tap a slot to add something") },
  grocery: { title: "Shop", sub: () => "Already sized for you" },
  chef: { title: "Chef", sub: () => "Ask anything about food" },
  log: { title: "Cooked", sub: () => "What you actually made" },
  profile: {
    title: "You",
    sub: () => {
      const n = (state.profile.displayName || "").trim();
      return n ? `${n} · ${state.profile.people} people` : `${state.profile.people} people · ${state.profile.days} days`;
    },
  },
};

function updateHeader() {
  const meta = PAGE[currentTab] || PAGE.recipes;
  el("pageTitle").textContent = meta.title;
  const sub = meta.sub();
  el("pageSub").textContent = sub;
  el("pageSub").hidden = !sub;
  const action = el("headerAction");
  const showFill = currentTab === "plan";
  action.hidden = !showFill;
  action.textContent = "Auto-fill";
}

/* —— prefs chips —— */
function prefsFromRoot(root) {
  const prefs = { ...state.profile.prefs };
  if (!root) return prefs;
  root.querySelectorAll("[data-pref]").forEach((btn) => {
    const key = btn.getAttribute("data-pref");
    if (PREF_KEYS.includes(key)) prefs[key] = btn.getAttribute("aria-pressed") === "true";
  });
  return prefs;
}

function paintPrefs(root, prefs) {
  if (!root) return;
  root.querySelectorAll("[data-pref]").forEach((btn) => {
    const key = btn.getAttribute("data-pref");
    const on = !!(prefs && prefs[key]);
    btn.setAttribute("aria-pressed", on ? "true" : "false");
  });
}

function bindPrefGrid(root) {
  if (!root || root.dataset.bound) return;
  root.dataset.bound = "1";
  root.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-pref]");
    if (!btn || !root.contains(btn)) return;
    const on = btn.getAttribute("aria-pressed") === "true";
    btn.setAttribute("aria-pressed", on ? "false" : "true");
  });
}

/* —— profile —— */
function renderProfileSummary() {
  const box = el("profileSummary");
  if (!box) return;
  const p = state.profile;
  const name = (p.displayName || "").trim();
  const greeting = name ? `Hey ${esc(name)}` : "Hey you";
  const prefLabels = [];
  if (p.prefs?.mild) prefLabels.push("Not spicy");
  if (p.prefs?.highProtein) prefLabels.push("Protein");
  if (p.prefs?.vegetarianLean) prefLabels.push("More veg");
  if (p.prefs?.quickMeals) prefLabels.push("Quick");
  if (p.prefs?.ironFocus) prefLabels.push("Iron boost");
  box.innerHTML = `
    <h3>${greeting}</h3>
    <p>${p.people} people · ${p.days} days · ${p.targetServingsPerMeal} portions each cook</p>
    <div class="stat-row">
      <span class="stat">No garlic</span>
      <span class="stat">No sourdough</span>
      ${prefLabels.map((l) => `<span class="stat">${esc(l)}</span>`).join("")}
    </div>`;
}

function renderProfile() {
  const p = state.profile;
  const nameEl = el("displayName");
  if (nameEl) nameEl.value = p.displayName || "";
  el("people").value = p.people;
  el("days").value = p.days;
  el("targetServings").value = p.targetServingsPerMeal;
  el("targetProtein").value = p.targetProteinG;
  el("targetKcal").value = p.targetKcal;
  el("notes").value = p.notes || "";
  paintPrefs(el("profilePrefs"), p.prefs);
  paintThemeChips();
  renderProfileSummary();
}

function readProfile() {
  const nameEl = el("displayName");
  state.profile.displayName = nameEl ? nameEl.value.trim().slice(0, 40) : "";
  state.profile.people = clamp(+el("people").value || 1, 1, 20);
  state.profile.days = clamp(+el("days").value || 7, 1, 7);
  state.profile.targetServingsPerMeal = clamp(+el("targetServings").value || 4, 1, 50);
  state.profile.targetProteinG = clamp(+el("targetProtein").value || 100, 20, 400);
  state.profile.targetKcal = clamp(+el("targetKcal").value || 2000, 800, 6000);
  state.profile.notes = el("notes").value.trim();
  state.profile.prefs = prefsFromRoot(el("profilePrefs"));
  state.profile.bans = [...BANNED_INGREDIENTS];
  state.profile.setupComplete = true;
}

/* —— welcome / setup —— */
function needsSetup() {
  return !state.profile.setupComplete;
}

function showSetup(step = 0) {
  setupStep = step;
  const root = el("setup");
  if (!root) return;
  root.hidden = false;
  document.body.classList.add("setup-open");
  paintSetupStep();
}

function hideSetup() {
  const root = el("setup");
  if (root) root.hidden = true;
  document.body.classList.remove("setup-open");
}

function paintSetupStep() {
  document.querySelectorAll("[data-setup-step]").forEach((node) => {
    const n = +node.getAttribute("data-setup-step");
    node.hidden = n !== setupStep;
  });
  document.querySelectorAll(".setup-dot").forEach((dot) => {
    const n = +dot.getAttribute("data-step");
    dot.classList.toggle("active", n === setupStep);
    dot.classList.toggle("done", n < setupStep);
  });
  const back = el("setupBack");
  const next = el("setupNext");
  const cancel = el("setupCancel");
  if (back) back.hidden = setupStep === 0;
  // Cancel only when re-running after first complete (not first install)
  if (cancel) cancel.hidden = !(state.profile.setupComplete && setupStep === 0);
  if (next) next.textContent = setupStep === SETUP_LAST ? "Let’s go" : "Next";

  if (setupStep === 1) {
    el("setupName").value = state.profile.displayName || "";
    el("setupPeople").value = state.profile.people;
  }
  if (setupStep === 2) {
    el("setupDays").value = state.profile.days;
    el("setupPortions").value = state.profile.targetServingsPerMeal;
  }
  if (setupStep === 3) {
    paintPrefs(el("setupPrefs"), state.profile.prefs);
    el("setupNotes").value = state.profile.notes || "";
  }
}

function readSetupStep() {
  if (setupStep === 1) {
    state.profile.displayName = el("setupName").value.trim().slice(0, 40);
    state.profile.people = clamp(+el("setupPeople").value || 1, 1, 20);
  }
  if (setupStep === 2) {
    state.profile.days = clamp(+el("setupDays").value || 7, 1, 7);
    state.profile.targetServingsPerMeal = clamp(+el("setupPortions").value || 4, 1, 50);
  }
  if (setupStep === 3) {
    state.profile.prefs = prefsFromRoot(el("setupPrefs"));
    state.profile.notes = el("setupNotes").value.trim();
  }
}

function finishSetup() {
  readSetupStep();
  state.profile.setupComplete = true;
  state.profile.bans = [...BANNED_INGREDIENTS];
  save();
  hideSetup();
  paint();
  const name = (state.profile.displayName || "").trim();
  toast(name ? `Nice one, ${name}` : "You’re good to go");
  goTab("recipes");
}

/* —— book —— */
function renderFilters() {
  const root = el("filters");
  root.innerHTML = FILTERS.map(
    (f) =>
      `<button type="button" data-filter="${f.id}" aria-pressed="${activeFilter === f.id}">${f.label}</button>`,
  ).join("");
}

function filteredRecipes() {
  const q = (el("recipeSearch")?.value || "").trim().toLowerCase();
  return safeRecipes()
    .filter(matchesFilter)
    .filter(
      (r) =>
        !q ||
        r.name.toLowerCase().includes(q) ||
        r.tags.some((t) => t.includes(q)) ||
        r.ingredients.some((i) => String(i.item).toLowerCase().includes(q)),
    )
    .sort((a, b) => a.name.localeCompare(b.name));
}

function paintBookPage(dir = null) {
  const stage = el("bookStage");
  const page = el("bookPage");
  const inner = el("bookPageInner");
  if (!stage || !page || !inner) return;

  if (!bookItems.length) {
    el("bookLetter").textContent = "—";
    el("bookTitle").textContent = "Nothing here";
    el("bookMeta").textContent = "Try another filter or clear search";
    el("bookPreview").innerHTML = "";
    el("bookPager").textContent = "0 / 0";
    el("bookPrev").disabled = true;
    el("bookNext").disabled = true;
    return;
  }

  bookIndex = clamp(bookIndex, 0, bookItems.length - 1);
  const r = bookItems[bookIndex];
  const letter = (r.name.replace(/^(The|A|An)\s+/i, "")[0] || "#").toUpperCase();
  const target = state.profile.targetServingsPerMeal;
  const scaled = scaleIngredients(r, target).slice(0, 5);

  if (dir === "next" || dir === "prev") {
    page.classList.remove("flip-next", "flip-prev");
    // reflow so animation can re-run
    void page.offsetWidth;
    page.classList.add(dir === "next" ? "flip-next" : "flip-prev");
  }

  el("bookLetter").textContent = letter;
  el("bookTitle").textContent = r.name;
  el("bookMeta").textContent = `${r.servings} portions · ${r.proteinG}g protein · ${r.prepMin + r.cookMin} min · ${r.kcal} kcal`;
  const badges = el("bookBadges");
  if (badges) badges.innerHTML = nutBadges(r);
  el("bookPreview").innerHTML = scaled
    .map((i) => `<li>${esc(i.item)} — ${prettyQty(i.qty)} ${esc(i.unit)}</li>`)
    .join("");
  el("bookPager").textContent = `${bookIndex + 1} / ${bookItems.length}`;
  el("bookPrev").disabled = bookIndex <= 0;
  el("bookNext").disabled = bookIndex >= bookItems.length - 1;
  page.dataset.id = r.id;
}

function flipBook(delta) {
  if (!bookItems.length) return;
  const next = bookIndex + delta;
  if (next < 0 || next >= bookItems.length) return;
  bookIndex = next;
  paintBookPage(delta > 0 ? "next" : "prev");
}

function renderLibraryList(items) {
  const list = el("recipeList");
  if (!list) return;
  list.innerHTML = "";
  const q = (el("recipeSearch")?.value || "").trim().toLowerCase();
  let last = "";
  for (const r of items) {
    const letter = (r.name.replace(/^(The|A|An)\s+/i, "")[0] || "#").toUpperCase();
    if (letter !== last && !q && activeFilter === "all") {
      last = letter;
      const idx = document.createElement("p");
      idx.className = "book-index";
      idx.textContent = letter;
      list.appendChild(idx);
    }
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "recipe-card";
    btn.dataset.id = r.id;
    const nb = nutBadges(r);
    btn.innerHTML = `
      <span class="body">
        <h3>${esc(r.name)}</h3>
        <p class="meta">${r.servings} portions · ${r.proteinG}g protein · ${r.prepMin + r.cookMin} min · ${r.kcal} kcal per serving</p>
        ${nb ? `<span class="nut-row">${nb}</span>` : ""}
      </span>
      <span class="chev" aria-hidden="true">›</span>`;
    list.appendChild(btn);
  }
  if (!items.length) list.innerHTML = `<p class="empty-state">Nothing matches — try another filter.</p>`;
}

function renderLibrary() {
  bookItems = filteredRecipes();
  if (bookIndex >= bookItems.length) bookIndex = Math.max(0, bookItems.length - 1);

  const stage = el("bookStage");
  const list = el("recipeList");
  const toggle = el("bookListToggle");

  if (bookListMode) {
    if (stage) stage.hidden = true;
    if (list) list.hidden = false;
    if (toggle) toggle.textContent = "Flip like a book";
    renderLibraryList(bookItems);
  } else {
    if (stage) stage.hidden = false;
    if (list) list.hidden = true;
    if (toggle) toggle.textContent = "Show as list";
    paintBookPage();
  }
}

/* —— plan —— */
function renderPlan() {
  const root = el("planList");
  const empty = el("planEmpty");
  const clearBtn = el("clearPlan");
  const count = planCount();

  empty.hidden = count > 0;
  clearBtn.hidden = count === 0;
  root.hidden = false; // day list stays visible so empty slots are tappable

  const today = todayName();
  root.innerHTML = "";
  for (const day of activeDays()) {
    const block = document.createElement("section");
    block.className = "day-block";
    if (day === today) block.classList.add("today");

    let dayKcal = 0;
    const rowsHtml = [];
    for (const slot of SLOTS) {
      const key = planKey(day, slot);
      const id = state.plan[key];
      const recipe = id ? recipeById(id) : null;
      if (recipe) dayKcal += recipe.kcal || 0;
      rowsHtml.push({ key, slot, recipe });
    }

    block.innerHTML = `<div class="day-head">
      <h2 class="day-label">${day}${day === today ? '<span class="today-pill">Today</span>' : ""}</h2>
      ${dayKcal ? `<span class="day-kcal">≈ ${dayKcal.toLocaleString()} kcal</span>` : ""}
    </div>`;

    for (const { key, slot, recipe } of rowsHtml) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "meal-row";
      btn.dataset.key = key;
      btn.dataset.act = recipe ? "meal" : "pick";
      if (recipe) btn.dataset.id = recipe.id;
      btn.innerHTML = `
        <span class="slot" data-slot="${slot}">${SLOT_LABEL[slot]}</span>
        <span class="body">
          ${
            recipe
              ? `<strong>${esc(recipe.name)}</strong>
                 <span class="fine kcal">${recipe.kcal} kcal</span>`
              : `<span class="empty">Add something</span>`
          }
        </span>
        <span class="chev" aria-hidden="true">${recipe ? "›" : "＋"}</span>`;
      block.appendChild(btn);
    }
    root.appendChild(block);
  }
}

/* —— shop —— */
function groceryRows() {
  const need = new Map();
  const target = state.profile.targetServingsPerMeal;
  for (const id of Object.values(state.plan)) {
    const r = recipeById(id);
    if (!r) continue;
    for (const ing of scaleIngredients(r, target)) {
      const key = `${ing.item}|${ing.unit}`;
      const prev = need.get(key) || { item: ing.item, unit: ing.unit, qty: 0, key };
      prev.qty += ing.qty;
      need.set(key, prev);
    }
  }
  return [...need.values()].sort((a, b) => a.item.localeCompare(b.item));
}

function aisleFor(item) {
  const l = String(item).toLowerCase();
  for (const [w, a] of AISLE_WORDS) if (l.includes(w)) return a;
  return AISLE_OTHER;
}

function renderGrocery() {
  const rows = groceryRows();
  const empty = el("shopEmpty");
  const toolbar = el("shopToolbar");
  const list = el("groceryList");
  const progress = el("shopProgress");

  if (!rows.length) {
    empty.hidden = false;
    toolbar.hidden = true;
    if (progress) progress.hidden = true;
    list.innerHTML = "";
    return;
  }
  empty.hidden = true;
  toolbar.hidden = false;
  const done = rows.filter((r) => shopChecks[r.key]).length;
  el("shopCount").textContent = `${done} / ${rows.length} done`;
  if (progress) {
    progress.hidden = false;
    const fill = progress.querySelector("span");
    if (fill) fill.style.width = `${Math.round((done / rows.length) * 100)}%`;
    progress.classList.toggle("complete", done === rows.length);
  }

  const groups = new Map();
  for (const r of rows) {
    const a = aisleFor(r.item);
    if (!groups.has(a.id)) groups.set(a.id, { label: a.label, rows: [] });
    groups.get(a.id).rows.push(r);
  }

  const order = [...AISLES.map((a) => a.id), AISLE_OTHER.id];
  let html = "";
  for (const gid of order) {
    const grp = groups.get(gid);
    if (!grp) continue;
    grp.rows.sort(
      (a, b) =>
        (shopChecks[a.key] ? 1 : 0) - (shopChecks[b.key] ? 1 : 0) ||
        a.item.localeCompare(b.item),
    );
    const gDone = grp.rows.filter((r) => shopChecks[r.key]).length;
    html += `<li class="shop-group"><span>${esc(grp.label)}</span><span class="fine">${gDone}/${grp.rows.length}</span></li>`;
    html += grp.rows
      .map((r) => {
        const checked = !!shopChecks[r.key];
        return `<li>
          <label class="${checked ? "done" : ""}">
            <input type="checkbox" data-shop="${esc(r.key)}" ${checked ? "checked" : ""} />
            <span><strong>${esc(r.item)}</strong> — ${prettyQty(r.qty)} ${esc(r.unit)}</span>
          </label>
        </li>`;
      })
      .join("");
  }
  list.innerHTML = html;
}

/* —— log —— */
function renderLog() {
  const root = el("logList");
  if (!state.log.length) {
    root.innerHTML = `<li class="empty-state" style="border:none;background:transparent;list-style:none">Nothing logged yet — cook something yummy.</li>`;
    return;
  }
  root.innerHTML = state.log
    .slice()
    .reverse()
    .map(
      (entry) => {
        const r = recipeById(entry.recipeId);
        return `<li>
          <strong>${esc(r?.name || entry.recipeId)}</strong>
          <span class="meta">${esc(entry.date)} · ${entry.servings} portions</span>
          <button type="button" class="btn ghost" data-act="unlog" data-id="${entry.id}">Remove</button>
        </li>`;
      },
    )
    .join("");
}

/* —— modal —— */
function openModal(title, bodyHtml, actions = []) {
  el("modalTitle").textContent = title;
  el("modalBody").innerHTML = bodyHtml;
  const foot = el("modalActions");
  foot.innerHTML = "";
  for (const a of actions) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = a.primary ? "btn primary" : "btn ghost";
    b.textContent = a.label;
    b.addEventListener("click", () => a.onClick());
    foot.appendChild(b);
  }
  const close = document.createElement("button");
  close.type = "button";
  close.className = "btn ghost";
  close.textContent = "Close";
  close.addEventListener("click", closeModal);
  foot.appendChild(close);
  el("modal").hidden = false;
  el("modalBackdrop").onclick = closeModal;
}

function closeModal() {
  el("modal").hidden = true;
}

function showRecipe(id) {
  const r = recipeById(id);
  if (!r) return;
  let portions = state.profile.targetServingsPerMeal;

  const ingredientsHtml = () =>
    scaleIngredients(r, portions)
      .map((i) => `<li>${esc(i.item)} — ${prettyQty(i.qty)} ${esc(i.unit)}</li>`)
      .join("");

  openModal(
    r.name,
    `
    <p class="meta" id="modalMeta">${r.prepMin + r.cookMin} min · ${r.kcal} kcal per serving</p>
    <div class="nut-row">${nutBadges(r)}</div>
    <div class="stepper" id="modalStepper" role="group" aria-label="Portions">
      <button type="button" data-step="-1" aria-label="Fewer portions">−</button>
      <span id="modalPortions">${portions} portions</span>
      <button type="button" data-step="1" aria-label="More portions">+</button>
    </div>
    <h4>What you need</h4>
    <ul id="modalIngredients">${ingredientsHtml()}</ul>
    <h4>How to make it</h4>
    <ol>${r.steps.map((s) => `<li>${esc(s)}</li>`).join("")}</ol>
    `,
    [
      {
        label: "Cook mode",
        primary: true,
        onClick: () => {
          closeModal();
          openCookMode(id);
        },
      },
      {
        label: "Add to my week",
        onClick: () => {
          closeModal();
          showPickSlot(id);
        },
      },
      {
        label: "I cooked this",
        onClick: () => {
          logCooked(id, portions);
          closeModal();
        },
      },
    ],
  );

  const stepper = el("modalStepper");
  if (stepper) {
    stepper.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-step]");
      if (!btn) return;
      portions = clamp(portions + +btn.getAttribute("data-step"), 1, 50);
      el("modalPortions").textContent = `${portions} portions`;
      el("modalIngredients").innerHTML = ingredientsHtml();
    });
  }
}

function showPickSlot(recipeId) {
  const days = activeDays();
  const options = [];
  for (const day of days) {
    for (const slot of SLOTS) {
      const key = planKey(day, slot);
      const filled = state.plan[key] ? recipeById(state.plan[key])?.name : null;
      options.push({ key, label: `${day} · ${SLOT_LABEL[slot]}`, filled });
    }
  }
  openModal(
    "When do you want it?",
    `<div class="slot-pick swap-list">
      ${options
        .map(
          (o) => `
        <button type="button" class="swap-item" data-slot="${o.key}">
          <strong>${esc(o.label)}</strong>
          <span class="meta">${o.filled ? `Swap out: ${esc(o.filled)}` : "Free slot"}</span>
        </button>`,
        )
        .join("")}
    </div>`,
  );
  el("modalBody").querySelectorAll("[data-slot]").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.plan[btn.getAttribute("data-slot")] = recipeId;
      save();
      closeModal();
      goTab("plan");
      paint();
      toast("Added to your week");
    });
  });
}

function showMealMenu(key, recipeId) {
  const r = recipeById(recipeId);
  if (!r) return;
  openModal(r.name, `<p class="meta">${SLOT_LABEL[key.split("|")[1]] || ""}</p>`, [
    {
      label: "Cook mode",
      primary: true,
      onClick: () => {
        closeModal();
        openCookMode(recipeId);
      },
    },
    {
      label: "Swap this",
      onClick: () => {
        closeModal();
        showSwap(key);
      },
    },
    {
      label: "See portions",
      onClick: () => {
        closeModal();
        showScale(recipeId);
      },
    },
    {
      label: "Full recipe",
      onClick: () => {
        closeModal();
        showRecipe(recipeId);
      },
    },
    {
      label: "Remove",
      onClick: () => {
        const prev = state.plan[key];
        delete state.plan[key];
        save();
        closeModal();
        paint();
        toast("Removed", {
          undo: () => {
            state.plan[key] = prev;
            save();
            paint();
          },
        });
      },
    },
  ]);
}

function showScale(id) {
  const r = recipeById(id);
  if (!r) return;
  const target = state.profile.targetServingsPerMeal;
  const scaled = scaleIngredients(r, target);
  openModal(
    "Your portions",
    `
    <p class="meta">${esc(r.name)} · <strong>${target}</strong> portions</p>
    <ul>${scaled.map((i) => `<li>${esc(i.item)} — <strong>${prettyQty(i.qty)} ${esc(i.unit)}</strong></li>`).join("")}</ul>
    `,
  );
}

function showSwap(key) {
  const currentId = state.plan[key];
  const swaps = currentId ? suggestSwaps(currentId, 10) : safeRecipes().slice(0, 12);
  openModal(
    "Pick a swap",
    `<div class="swap-list">
      ${swaps
        .map(
          (r) => `
        <button type="button" class="swap-item" data-swap="${r.id}">
          <strong>${esc(r.name)}</strong>
          <span class="meta">${r.proteinG}g protein</span>
        </button>`,
        )
        .join("")}
    </div>`,
  );
  el("modalBody").querySelectorAll("[data-swap]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const prev = state.plan[key];
      state.plan[key] = btn.getAttribute("data-swap");
      save();
      closeModal();
      paint();
      toast("Swapped — nice", {
        undo: () => {
          state.plan[key] = prev;
          save();
          paint();
        },
      });
    });
  });
}

function showPick(key) {
  const list = safeRecipes().sort((a, b) => a.name.localeCompare(b.name));
  openModal(
    "What do you want?",
    `<div class="swap-list">
      ${list
        .map(
          (r) => `
        <button type="button" class="swap-item" data-pick="${r.id}">
          <strong>${esc(r.name)}</strong>
          <span class="meta">${r.proteinG}g protein</span>
        </button>`,
        )
        .join("")}
    </div>`,
  );
  el("modalBody").querySelectorAll("[data-pick]").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.plan[key] = btn.getAttribute("data-pick");
      save();
      closeModal();
      paint();
      toast("Locked in");
    });
  });
}

function logCooked(recipeId, servings) {
  state.log.push({
    id: crypto.randomUUID(),
    date: new Date().toISOString().slice(0, 10),
    recipeId,
    servings,
  });
  save();
  paint();
  buzz();
  toast("Logged — good job");
}

function recipeScore(r, sharedTokens = null) {
  const prefs = state.profile.prefs || {};
  let score = Math.abs(r.proteinG - state.profile.targetProteinG / 3);
  if (prefs.highProtein) score -= r.proteinG >= 30 ? 12 : 0;
  if (prefs.vegetarianLean && r.tags.includes("vegetarian")) score -= 18;
  if (prefs.quickMeals && (r.tags.includes("quick") || r.prepMin + r.cookMin <= 35)) score -= 10;
  if (prefs.mild && r.tags.includes("spicy")) score += 25;
  if (prefs.mild && (r.tags.includes("easy") || r.tags.includes("mild"))) score -= 6;
  if (prefs.ironFocus && isIronRich(r)) score -= 14;
  // Mealplanner-inspired: reuse ingredients already on the week → shorter shop list
  if (sharedTokens && sharedTokens.size) {
    const mine = recipeTokens(r);
    let hit = 0;
    for (const t of mine) if (sharedTokens.has(t)) hit++;
    score -= hit * 4;
  }
  return score;
}

function recipeTokens(r) {
  const STOP = new Set([
    "and", "or", "the", "with", "from", "into", "pack", "fresh", "dried", "black",
    "white", "olive", "to", "taste", "optional", "skinless", "boneless", "diced",
    "sliced", "grated", "cooked", "long", "grain", "pc", "ml", "kg", "g",
  ]);
  const bag = new Set();
  const push = (s) => {
    String(s || "")
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, " ")
      .split(/\s+/)
      .filter((w) => w.length > 2 && !STOP.has(w))
      .forEach((w) => bag.add(w));
  };
  push(r.name);
  (r.ingredients || []).forEach((i) => push(i.item));
  (r.tags || []).forEach((t) => push(t));
  return bag;
}

function parsePantry(text) {
  return String(text || "")
    .toLowerCase()
    .split(/[,;/|]+|\band\b/)
    .map((s) => s.trim())
    .filter(Boolean)
    .flatMap((chunk) => chunk.split(/\s+/).filter((w) => w.length > 2));
}

/** Chef Genie–inspired: match pantry + time against the local recipe book */
function matchPantry(ingredientsText, maxMin) {
  const tokens = parsePantry(ingredientsText);
  const max = maxMin || 999;
  const scored = safeRecipes()
    .map((r) => {
      const total = r.prepMin + r.cookMin;
      if (total > max) return null;
      const bag = recipeTokens(r);
      let hits = 0;
      const matched = [];
      for (const t of tokens) {
        for (const b of bag) {
          if (b.includes(t) || t.includes(b)) {
            hits += 1;
            if (!matched.includes(t)) matched.push(t);
            break;
          }
        }
      }
      // soft prefer prefs
      let score = hits * 10 - recipeScore(r) * 0.15;
      if (!tokens.length) score = -recipeScore(r);
      return { r, hits, matched, total, score };
    })
    .filter(Boolean)
    .sort((a, b) => b.score - a.score || a.total - b.total);
  return scored.slice(0, 6);
}

function renderGenieResults() {
  const box = el("genieResults");
  if (!box) return;
  const input = el("genieIngredients");
  const timeRoot = el("genieTime");
  let maxMin = 40;
  if (timeRoot) {
    const on = timeRoot.querySelector('[aria-pressed="true"]');
    if (on) maxMin = +on.getAttribute("data-time") || 40;
  }
  const hits = matchPantry(input?.value || "", maxMin);
  box.hidden = false;
  if (!hits.length) {
    box.innerHTML = `<p class="genie-empty">No match under that time. Try “Any time” or fewer words.</p>`;
    return;
  }
  const hasPantry = parsePantry(input?.value || "").length > 0;
  box.innerHTML = hits
    .map(({ r, hits: h, matched, total }) => {
      const why = hasPantry
        ? h
          ? `Matches: ${matched.slice(0, 4).join(", ")} · ${total} min`
          : `Good fit · ${total} min`
        : `${total} min · ${r.proteinG}g protein`;
      return `<div class="genie-hit" data-genie-id="${r.id}">
        <strong>${esc(r.name)}</strong>
        <span class="meta">${esc(why)}</span>
        <div class="genie-actions">
          <button type="button" class="btn primary" data-genie-act="cook" data-id="${r.id}">Cook mode</button>
          <button type="button" class="btn ghost" data-genie-act="plan" data-id="${r.id}">Add to week</button>
          <button type="button" class="btn text" data-genie-act="view" data-id="${r.id}">Recipe</button>
        </div>
      </div>`;
    })
    .join("");
}

/* —— Cook Mode (MealKit-inspired) —— */
let cookState = { id: null, step: 0, wake: null, timer: null, endAt: 0, stepMin: 0 };

async function requestWakeLock() {
  try {
    if ("wakeLock" in navigator) {
      cookState.wake = await navigator.wakeLock.request("screen");
      cookState.wake.addEventListener("release", () => {
        cookState.wake = null;
      });
    }
  } catch {
    /* ignore — optional */
  }
}

function releaseWakeLock() {
  try {
    cookState.wake?.release();
  } catch {
    /* ignore */
  }
  cookState.wake = null;
}

function parseStepMinutes(text) {
  const m = String(text).match(/(\d+)(?:\s*[–—-]\s*(\d+))?\s*(?:min|minute)/i);
  if (!m) return 0;
  return clamp(+(m[2] || m[1]), 1, 240);
}

function clearCookTimer() {
  if (cookState.timer) clearInterval(cookState.timer);
  cookState.timer = null;
  cookState.endAt = 0;
  cookState.stepMin = 0;
  const d = el("cookTimerDisplay");
  if (d) {
    d.hidden = true;
    d.classList.remove("done");
  }
  const b = el("cookTimerBtn");
  if (b) b.hidden = true;
}

function startCookTimer() {
  const mins = cookState.stepMin;
  if (!mins) return;
  const btn = el("cookTimerBtn");
  const d = el("cookTimerDisplay");
  if (!d) return;
  if (btn) btn.hidden = true;
  d.hidden = false;
  d.classList.remove("done");
  cookState.endAt = Date.now() + mins * 60000;
  const tick = () => {
    const left = cookState.endAt - Date.now();
    if (left <= 0) {
      d.textContent = "Time’s up!";
      d.classList.add("done");
      if (cookState.timer) clearInterval(cookState.timer);
      cookState.timer = null;
      buzz([200, 100, 200]);
      return;
    }
    const s = Math.ceil(left / 1000);
    d.textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
  };
  tick();
  cookState.timer = setInterval(tick, 250);
}

function openCookMode(recipeId) {
  const r = recipeById(recipeId);
  if (!r || !r.steps?.length) return;
  cookState.id = recipeId;
  cookState.step = 0;
  const root = el("cookMode");
  if (!root) return;
  root.hidden = false;
  document.body.classList.add("cook-open");
  paintCookStep();
  requestWakeLock();
}

function closeCookMode() {
  clearCookTimer();
  const root = el("cookMode");
  if (root) root.hidden = true;
  document.body.classList.remove("cook-open");
  releaseWakeLock();
  cookState = { id: null, step: 0, wake: null, timer: null, endAt: 0, stepMin: 0 };
}

function paintCookStep() {
  const r = recipeById(cookState.id);
  if (!r) return;
  const steps = r.steps;
  const i = clamp(cookState.step, 0, steps.length - 1);
  cookState.step = i;
  clearCookTimer();
  el("cookRecipeName").textContent = r.name;
  el("cookStepNum").textContent = `Step ${i + 1}`;
  el("cookStepText").textContent = steps[i];
  el("cookProgress").textContent = `${i + 1} / ${steps.length}`;
  const fill = el("cookBarFill");
  if (fill) fill.style.width = `${((i + 1) / steps.length) * 100}%`;
  const mins = parseStepMinutes(steps[i]);
  cookState.stepMin = mins;
  const timerBtn = el("cookTimerBtn");
  if (timerBtn && mins) {
    timerBtn.hidden = false;
    timerBtn.textContent = `⏱ Start ${mins} min timer`;
  }
  const prev = el("cookPrev");
  const next = el("cookNext");
  if (prev) prev.disabled = i === 0;
  if (next) next.textContent = i >= steps.length - 1 ? "Done ✓" : "Next";
}

function cookNext() {
  const r = recipeById(cookState.id);
  if (!r) return;
  if (cookState.step >= r.steps.length - 1) {
    const target = state.profile.targetServingsPerMeal;
    const id = cookState.id;
    closeCookMode();
    logCooked(id, target);
    return;
  }
  cookState.step += 1;
  paintCookStep();
}

function cookPrev() {
  if (cookState.step <= 0) return;
  cookState.step -= 1;
  paintCookStep();
}

function autoFillPlan() {
  if (state.profile.setupComplete) readProfile();
  const used = new Set();
  const shared = new Set();
  const breakfasts = safeRecipes().filter(
    (r) => r.tags.includes("breakfast") || r.tags.includes("no-cook"),
  );
  const all = safeRecipes();

  for (const day of activeDays()) {
    for (const slot of SLOTS) {
      let pool =
        slot === "breakfast" && breakfasts.length
          ? breakfasts
          : state.profile.prefs?.vegetarianLean && slot === "lunch"
            ? all.filter((r) => r.tags.includes("vegetarian"))
            : all;
      if (!pool.length) pool = all;

      // Prefer unused recipes first so the week isn't the same meal thrice
      let candidates = pool.filter((r) => !used.has(r.id));
      if (candidates.length < 2) candidates = pool;

      candidates = [...candidates].sort(
        (a, b) => recipeScore(a, shared) - recipeScore(b, shared),
      );
      const pick = candidates[0];
      state.plan[planKey(day, slot)] = pick.id;
      used.add(pick.id);
      recipeTokens(pick).forEach((t) => shared.add(t));
    }
  }
  shopChecks = {};
  saveChecks(shopChecks);
  save();
  paint();
  toast("Week sorted");
}

function clearPlan() {
  const prevPlan = { ...state.plan };
  const prevChecks = { ...shopChecks };
  state.plan = {};
  shopChecks = {};
  saveChecks(shopChecks);
  save();
  paint();
  toast("Week cleared", {
    undo: () => {
      state.plan = prevPlan;
      shopChecks = prevChecks;
      saveChecks(shopChecks);
      save();
      paint();
    },
  });
}

function goTab(tab) {
  currentTab = tab;
  document.querySelectorAll(".tabbar [data-tab]").forEach((b) => {
    b.classList.toggle("active", b.getAttribute("data-tab") === tab);
  });
  document.querySelectorAll("[data-panel]").forEach((p) => {
    p.hidden = p.getAttribute("data-panel") !== tab;
  });
  updateHeader();
  window.scrollTo(0, 0);
}

function tipCard(t, tall = false) {
  const media = t.youtubeId
    ? `<div class="tip-video"><iframe
        src="https://www.youtube-nocookie.com/embed/${t.youtubeId}?rel=0&modestbranding=1"
        title="${esc(t.title)}"
        loading="lazy"
        allow="accelerometer; encrypted-media; picture-in-picture"
        allowfullscreen
      ></iframe></div>`
    : `<div class="tip-poster" aria-hidden="true"><span>Tip</span></div>`;
  return `<article class="tip-card ${tall ? "tall" : ""}">
    ${media}
    <div class="tip-body">
      <span class="tip-tag">${esc(t.tag)}</span>
      <h3>${esc(t.title)}</h3>
      <p>${esc(t.body)}</p>
    </div>
  </article>`;
}

function renderTips() {
  const html = TIPS.map((t) => tipCard(t, false)).join("");
  const htmlTall = TIPS.map((t) => tipCard(t, true)).join("");
  for (const id of ["tipsRail", "tipsRailPlan"]) {
    const node = el(id);
    if (node) node.innerHTML = html;
  }
  const chefRail = el("tipsRailChef");
  if (chefRail) chefRail.innerHTML = htmlTall;
}

/* —— Chef: context, chat log, markdown, streaming —— */
function chefContext() {
  const meals = Object.entries(state.plan)
    .map(([key, id]) => {
      const r = recipeById(id);
      if (!r) return null;
      const [day, slot] = key.split("|");
      return `${day} ${slot}: ${r.name}`;
    })
    .filter(Boolean);
  const prefs = state.profile.prefs || {};
  const prefNotes = [];
  if (prefs.mild) prefNotes.push("prefers mild spice");
  if (prefs.highProtein) prefNotes.push("high protein");
  if (prefs.vegetarianLean) prefNotes.push("likes more vegetarian meals");
  if (prefs.quickMeals) prefNotes.push("prefers quick meals");
  if (prefs.ironFocus) prefNotes.push("wants iron-rich meals (energy, period-friendly)");
  return {
    name: (state.profile.displayName || "").trim() || null,
    people: state.profile.people,
    portions: state.profile.targetServingsPerMeal,
    days: state.profile.days,
    notes: [state.profile.notes || "", ...prefNotes].filter(Boolean).join(". "),
    planMeals: meals.slice(0, 21),
    recipeBook: safeRecipes().map(
      (r) =>
        `${r.name} (${r.prepMin + r.cookMin} min, ${r.proteinG}g protein, ${r.kcal} kcal${
          isIronRich(r) ? ", iron-rich" : ""
        }${isCalciumRich(r) ? ", calcium-rich" : ""})`,
    ),
    bans: BANNED_INGREDIENTS,
  };
}

/** Tiny safe markdown: escape first, then **bold**, `code`, - bullets, 1. lists. */
function mdLite(text) {
  const inline = (s) =>
    esc(s)
      .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
      .replace(/`([^`]+)`/g, "<code>$1</code>");
  const lines = String(text).split(/\r?\n/);
  let html = "";
  let inUl = false;
  let inOl = false;
  const closeLists = () => {
    if (inUl) {
      html += "</ul>";
      inUl = false;
    }
    if (inOl) {
      html += "</ol>";
      inOl = false;
    }
  };
  for (const raw of lines) {
    const line = raw.trim();
    if (!line) {
      closeLists();
      continue;
    }
    let m;
    if ((m = line.match(/^#{1,4}\s+(.*)/))) {
      closeLists();
      html += `<p class="md-h">${inline(m[1])}</p>`;
    } else if ((m = line.match(/^[-*•]\s+(.*)/))) {
      if (!inUl) {
        closeLists();
        html += "<ul>";
        inUl = true;
      }
      html += `<li>${inline(m[1])}</li>`;
    } else if ((m = line.match(/^\d+[.)]\s+(.*)/))) {
      if (!inOl) {
        closeLists();
        html += "<ol>";
        inOl = true;
      }
      html += `<li>${inline(m[1])}</li>`;
    } else {
      closeLists();
      html += `<p>${inline(line)}</p>`;
    }
  }
  closeLists();
  return html;
}

/** Find book recipes mentioned by exact name in a reply. */
function recipeMentions(text, limit = 3) {
  const l = String(text).toLowerCase();
  const found = [];
  for (const r of safeRecipes()) {
    if (l.includes(r.name.toLowerCase())) found.push(r);
    if (found.length >= limit) break;
  }
  return found;
}

function chatScrollDown() {
  const box = el("chefChat");
  if (box) box.scrollTop = box.scrollHeight;
}

function makeBubble(role, text, { typing = false } = {}) {
  const row = document.createElement("div");
  row.className = `bubble ${role}`;
  if (typing) {
    row.classList.add("typing");
    row.innerHTML = "<span></span><span></span><span></span>";
  } else if (role === "chef") {
    row.classList.add("md");
    row.innerHTML = mdLite(text);
  } else {
    row.textContent = text;
  }
  return row;
}

function appendSuggestChips(afterNode, reply) {
  const hits = recipeMentions(reply);
  if (!hits.length) return;
  const rowEl = document.createElement("div");
  rowEl.className = "chat-suggest";
  rowEl.innerHTML = hits
    .map(
      (r) =>
        `<button type="button" data-chip-open="${r.id}">${esc(r.name)} ›</button>`,
    )
    .join("");
  afterNode.after(rowEl);
}

function renderChat() {
  const box = el("chefChat");
  if (!box) return;
  box.innerHTML = "";
  let lastChef = null;
  for (const m of chatLog) {
    const node = makeBubble(m.role, m.text);
    box.appendChild(node);
    if (m.role === "chef") lastChef = { node, text: m.text };
  }
  if (lastChef) appendSuggestChips(lastChef.node, lastChef.text);
  chatScrollDown();
}

function seedChatGreeting() {
  if (chatLog.length) return;
  const name = (state.profile.displayName || "").trim();
  chatLog.push({
    role: "chef",
    text: name
      ? `Hey ${name} — ask me anything about food, prep, shopping, or swaps. I never push garlic or sourdough.`
      : "Hey — ask me anything about food, prep, shopping, or swaps. I never push garlic or sourdough.",
    t: Date.now(),
  });
  saveChat();
}

function clearChat() {
  chatLog = [];
  saveChat();
  seedChatGreeting();
  renderChat();
  toast("Chat cleared");
}

/** Offline chef — mirrors the server's rule-based advice, plus real book matches. */
function localChefReply(message) {
  const msg = message.toLowerCase();
  const p = state.profile;
  const name = (p.displayName || "").trim();
  const hi = name ? `${name}, ` : "";
  const portions = p.targetServingsPerMeal;

  // Allow "without garlic" / "no sourdough"; only refuse asks *for* banned ingredients.
  const banAsk = msg
    .replace(/\b(no|not|without|skip(?:ping)?|never|avoid(?:ing)?|hate|free\s+from|zero)\s+(garlic|sourdough)\b/g, " ")
    .match(/\b(garlic|sourdough)\b/);
  if (banAsk) {
    return `${hi}we skip garlic and sourdough here. For flavour use ginger, onion, lemon, herbs, paprika, cumin, or soy. For bread, grab plain wraps, rice, or normal soft rolls.`;
  }
  if (/(lose weight|weight loss|skinny|\bdieting\b|\bfasting\b|skip(?:ping)? meals|\bcut calories\b|\bcalorie deficit\b)/.test(msg)) {
    return `${hi}not my lane — food here is fuel, not rules. Regular balanced meals (protein + veg + carbs) are what keep you feeling good. If you're worried about your body, chat to your GP or someone you trust. Meanwhile I've got you for tasty, easy meals.`;
  }
  if (/(period|cramp|pms|menstrual)/.test(msg)) {
    const iron = safeRecipes().filter(isIronRich).slice(0, 3).map((r) => `**${r.name}**`);
    return `${hi}period week calls for warm, comfy food and a bit of extra iron. From the book: ${iron.join(", ")}. Soups and pasta bakes are great, and some chocolate is completely fine. Be kind to yourself.`;
  }
  if (/(tired|low energy|exhausted|no energy|fatigue)/.test(msg)) {
    const iron = safeRecipes().filter(isIronRich).slice(0, 3).map((r) => `**${r.name}**`);
    return `${hi}always-tired is often a fuel thing — regular meals and iron-rich dinners help. Try ${iron.join(", ")}, or the Iron filter in the Book. If it doesn't lift, mention it to your GP.`;
  }
  if (/(meal prep|mealprep|prep for a full week|full week|prep a week|week of meals)/.test(msg)) {
    return `${hi}easy week rhythm: pick 2–3 dinners that freeze well, cook ${portions} portions each, and keep breakfasts as jars (oats / yoghurt / egg muffins). On Plan tap Auto-fill, tweak two nights with Swap, then open Shop for one shopping list. Cool food fast, freeze flat, label name + date.`;
  }
  if (/(protein|gym|muscle)/.test(msg)) {
    return `${hi}try to get a solid protein at every meal. Cooking about ${portions} portions at a time? Batch chicken, mince, eggs, yoghurt, or beans. Fill your week, then use Shop so you only buy what you need.`;
  }
  if (/(breakfast|morning)/.test(msg)) {
    return `${hi}breakfast is easiest as jars — oats, yoghurt, or egg muffins. Make 5 on Sunday night. Zero thinking in the morning.`;
  }
  if (/(shop|grocery|buy)/.test(msg)) {
    return `${hi}go Plan → Auto-fill (or add meals yourself), then open Shop. The list is already sized for you. Tick stuff off as you grab it.`;
  }
  if (/(swap|bored|same|boring)/.test(msg)) {
    return `${hi}on Plan, tap a meal → Swap this. You’ll get similar easy options (no garlic, no sourdough). Change one dinner a week so it doesn’t feel samey.`;
  }
  if (/(freezer|freeze|batch)/.test(msg)) {
    return `${hi}cook ${portions} portions, cool them quick, freeze flat. Label name + date. Keep one tray in the fridge for the next couple of days so nothing goes off.`;
  }
  if (/(calorie|kcal|energy)/.test(msg)) {
    return `${hi}every recipe shows kcal per serving — tap the card to see. Each day on Plan shows a rough total too.`;
  }
  // Sounds like ingredients? Match the actual book.
  const hits = matchPantry(message, 999).filter((h) => h.hits > 0);
  if (hits.length >= 2) {
    const names = hits.slice(0, 3).map((h) => `**${h.r.name}**`);
    return `${hi}with what you’ve got, from the book: ${names.join(", ")}. Tap one below to open it, or use “What can I make?” above for more.`;
  }
  const planned = planCount();
  if (planned) {
    return `${hi}you’ve got ${planned} meals planned for ${p.people} people, in batches of ${portions}. Next: open Shop for one list, or ask me about a dinner you want to swap.`;
  }
  return `${hi}want some ideas? Browse Recipes or tap Auto-fill to get a week going. Batches are ${portions} portions — adjust that in You. Ask me about protein, shopping, swaps, or calories anytime.`;
}

async function checkAiHealth() {
  const status = el("aiStatus");
  if (!status) return;
  try {
    const res = await fetch("/api/health", { cache: "no-store" });
    const data = await res.json();
    status.textContent = data.ai
      ? "Chef is online — live answers"
      : "Chef is ready offline (smart tips still work)";
    status.dataset.mode = data.ai ? "ai" : "local";
  } catch {
    status.textContent = "Chef is ready offline";
    status.dataset.mode = "local";
  }
}

function chatHistoryForServer() {
  // everything up to (not including) the message we're about to send
  return chatLog.slice(0, -1).slice(-CHAT_HISTORY_SENT).map((m) => ({
    role: m.role === "user" ? "user" : "assistant",
    content: m.text,
  }));
}

async function streamChef(text, history, onDelta) {
  const res = await fetch("/api/chef/stream", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ message: text, context: chefContext(), history }),
  });
  if (!res.ok || !res.body) throw new Error("stream_unavailable");
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let full = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    full += dec.decode(value, { stream: true });
    onDelta(full);
  }
  full += dec.decode();
  return full;
}

async function askChef(message) {
  const text = (message || "").trim();
  if (!text || chefBusy) return;
  chefBusy = true;

  chatLog.push({ role: "user", text, t: Date.now() });
  saveChat();
  const box = el("chefChat");
  // drop stale suggestion chips
  box.querySelectorAll(".chat-suggest").forEach((n) => n.remove());
  box.appendChild(makeBubble("user", text));
  chatScrollDown();

  el("chefInput").value = "";
  const send = el("chefSend");
  send.disabled = true;
  send.textContent = "…";

  const bubble = makeBubble("chef", "", { typing: true });
  box.appendChild(bubble);
  chatScrollDown();

  const history = chatHistoryForServer();
  const paintPartial = (t) => {
    if (bubble.classList.contains("typing")) {
      bubble.classList.remove("typing");
      bubble.classList.add("md");
    }
    bubble.innerHTML = mdLite(t);
    chatScrollDown();
  };

  let reply = "";
  try {
    reply = (await streamChef(text, history, paintPartial)).trim();
    if (!reply) throw new Error("empty_reply");
  } catch {
    // streaming failed — try plain JSON endpoint, then full offline fallback
    try {
      const res = await fetch("/api/chef", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: text, context: chefContext(), history }),
      });
      const data = await res.json();
      reply = (data.reply || "").trim();
      if (!reply) throw new Error("empty_reply");
    } catch {
      reply = localChefReply(text);
    }
  }

  paintPartial(reply);
  chatLog.push({ role: "chef", text: reply, t: Date.now() });
  saveChat();
  appendSuggestChips(bubble, reply);
  chatScrollDown();

  send.disabled = false;
  send.textContent = "Send";
  chefBusy = false;
}

function paint() {
  renderProfile();
  renderFilters();
  renderLibrary();
  renderPlan();
  renderGrocery();
  renderLog();
  renderTips();
  updateHeader();
}

function bind() {
  el("saveProfile").addEventListener("click", () => {
    readProfile();
    save();
    paint();
    toast("Saved");
  });

  const rerun = el("rerunSetup");
  if (rerun) {
    rerun.addEventListener("click", () => {
      showSetup(0);
    });
  }

  const resetBtn = el("resetData");
  if (resetBtn) {
    resetBtn.addEventListener("click", () => {
      if (confirm("Wipe plan, shop ticks, profile, chat, and cooked log? You’ll set up again.")) {
        resetAllData();
      }
    });
  }

  bindPrefGrid(el("setupPrefs"));
  bindPrefGrid(el("profilePrefs"));

  const themeRoot = el("themeChoice");
  if (themeRoot) {
    themeRoot.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-theme-choice]");
      if (!btn) return;
      const choice = btn.getAttribute("data-theme-choice");
      if (!THEME_KEYS.includes(choice)) return;
      state.profile.theme = choice;
      save();
      paintThemeChips();
      applyTheme();
    });
  }
  window.matchMedia?.("(prefers-color-scheme: dark)").addEventListener?.("change", () => {
    if ((state.profile.theme || "auto") === "auto") applyTheme();
  });

  el("setupBack").addEventListener("click", () => {
    if (setupStep <= 0) return;
    readSetupStep();
    setupStep -= 1;
    paintSetupStep();
  });

  const setupCancel = el("setupCancel");
  if (setupCancel) {
    setupCancel.addEventListener("click", () => {
      hideSetup();
      paint();
    });
  }

  el("setupNext").addEventListener("click", () => {
    readSetupStep();
    if (setupStep >= SETUP_LAST) {
      finishSetup();
      return;
    }
    setupStep += 1;
    paintSetupStep();
  });

  el("headerAction").addEventListener("click", autoFillPlan);
  el("emptyFill").addEventListener("click", autoFillPlan);
  el("emptyBrowse").addEventListener("click", () => goTab("recipes"));
  const emptyChef = el("emptyChef");
  if (emptyChef) emptyChef.addEventListener("click", () => goTab("chef"));
  el("shopToPlan").addEventListener("click", () => goTab("plan"));
  el("clearPlan").addEventListener("click", clearPlan);

  // Genie pantry match (time = single select)
  const genieTime = el("genieTime");
  if (genieTime && !genieTime.dataset.bound) {
    genieTime.dataset.bound = "1";
    genieTime.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-time]");
      if (!btn || !genieTime.contains(btn)) return;
      genieTime.querySelectorAll("[data-time]").forEach((b) => b.setAttribute("aria-pressed", "false"));
      btn.setAttribute("aria-pressed", "true");
    });
  }
  const genieGo = el("genieGo");
  if (genieGo) genieGo.addEventListener("click", () => renderGenieResults());
  const genieIn = el("genieIngredients");
  if (genieIn) {
    genieIn.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        renderGenieResults();
      }
    });
  }
  const genieResults = el("genieResults");
  if (genieResults) {
    genieResults.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-genie-act]");
      if (!btn) return;
      const id = btn.getAttribute("data-id");
      const act = btn.getAttribute("data-genie-act");
      if (act === "cook") openCookMode(id);
      else if (act === "plan") showPickSlot(id);
      else if (act === "view") showRecipe(id);
    });
  }

  // Cook mode
  const cookExit = el("cookExit");
  if (cookExit) cookExit.addEventListener("click", closeCookMode);
  const cookPrevBtn = el("cookPrev");
  if (cookPrevBtn) cookPrevBtn.addEventListener("click", cookPrev);
  const cookNextBtn = el("cookNext");
  if (cookNextBtn) cookNextBtn.addEventListener("click", cookNext);
  const cookTimerBtn = el("cookTimerBtn");
  if (cookTimerBtn) cookTimerBtn.addEventListener("click", startCookTimer);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible" && cookState.id) requestWakeLock();
  });

  el("chefForm").addEventListener("submit", (e) => {
    e.preventDefault();
    askChef(el("chefInput").value);
  });
  // Enter sends, Shift+Enter makes a new line
  el("chefInput").addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      askChef(el("chefInput").value);
    }
  });
  const chatClearBtn = el("chatClear");
  if (chatClearBtn) chatClearBtn.addEventListener("click", clearChat);
  el("chefChat").addEventListener("click", (e) => {
    const chip = e.target.closest("[data-chip-open]");
    if (!chip) return;
    showRecipe(chip.getAttribute("data-chip-open"));
  });
  el("quickAsks").addEventListener("click", (e) => {
    const btn = e.target.closest("[data-ask]");
    if (!btn) return;
    goTab("chef");
    askChef(btn.getAttribute("data-ask"));
  });

  el("recipeSearch").addEventListener("input", () => {
    bookIndex = 0;
    renderLibrary();
  });

  el("filters").addEventListener("click", (e) => {
    const btn = e.target.closest("[data-filter]");
    if (!btn) return;
    activeFilter = btn.getAttribute("data-filter");
    bookIndex = 0;
    renderFilters();
    renderLibrary();
  });

  el("recipeList").addEventListener("click", (e) => {
    const card = e.target.closest(".recipe-card");
    if (!card) return;
    showRecipe(card.dataset.id);
  });

  // Book flip
  const bookPrev = el("bookPrev");
  const bookNext = el("bookNext");
  const bookPage = el("bookPage");
  const bookToggle = el("bookListToggle");
  if (bookPrev) bookPrev.addEventListener("click", () => flipBook(-1));
  if (bookNext) bookNext.addEventListener("click", () => flipBook(1));
  if (bookPage) {
    bookPage.addEventListener("click", () => {
      const id = bookPage.dataset.id;
      if (id) showRecipe(id);
    });
    bookPage.addEventListener(
      "touchstart",
      (e) => {
        bookTouchX = e.changedTouches[0]?.clientX ?? null;
      },
      { passive: true },
    );
    bookPage.addEventListener(
      "touchend",
      (e) => {
        if (bookTouchX == null) return;
        const x = e.changedTouches[0]?.clientX;
        const dx = x - bookTouchX;
        bookTouchX = null;
        if (Math.abs(dx) < 48) return;
        if (dx < 0) flipBook(1);
        else flipBook(-1);
      },
      { passive: true },
    );
  }
  if (bookToggle) {
    bookToggle.addEventListener("click", () => {
      bookListMode = !bookListMode;
      renderLibrary();
    });
  }
  document.addEventListener("keydown", (e) => {
    if (currentTab !== "recipes" || bookListMode) return;
    if (e.key === "ArrowRight") flipBook(1);
    if (e.key === "ArrowLeft") flipBook(-1);
  });

  el("planList").addEventListener("click", (e) => {
    const btn = e.target.closest(".meal-row");
    if (!btn) return;
    if (btn.dataset.act === "pick") showPick(btn.dataset.key);
    if (btn.dataset.act === "meal") showMealMenu(btn.dataset.key, btn.dataset.id);
  });

  el("groceryList").addEventListener("change", (e) => {
    const input = e.target.closest("input[data-shop]");
    if (!input) return;
    const key = input.getAttribute("data-shop");
    if (input.checked) shopChecks[key] = true;
    else delete shopChecks[key];
    saveChecks(shopChecks);
    buzz(8);
    renderGrocery();
  });

  el("shopUncheck").addEventListener("click", () => {
    shopChecks = {};
    saveChecks(shopChecks);
    renderGrocery();
  });

  el("logList").addEventListener("click", (e) => {
    const btn = e.target.closest("button[data-act=unlog]");
    if (!btn) return;
    state.log = state.log.filter((x) => x.id !== btn.getAttribute("data-id"));
    save();
    paint();
  });

  el("logForm").addEventListener("submit", (e) => {
    e.preventDefault();
    const recipeId = el("logRecipe").value;
    const servings = clamp(+el("logServings").value || state.profile.targetServingsPerMeal, 1, 100);
    if (!recipeId) return;
    logCooked(recipeId, servings);
    e.target.reset();
    el("logServings").value = state.profile.targetServingsPerMeal;
  });

  el("modalBackdrop").addEventListener("click", closeModal);

  document.querySelectorAll(".tabbar [data-tab]").forEach((btn) => {
    btn.addEventListener("click", () => {
      buzz(6);
      goTab(btn.getAttribute("data-tab"));
    });
  });

  el("logRecipe").innerHTML = safeRecipes()
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((r) => `<option value="${r.id}">${esc(r.name)}</option>`)
    .join("");
  el("logServings").value = state.profile.targetServingsPerMeal;
}

if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("./sw.js?v=20").then((r) => r.update()).catch(() => {});
  });
}

applyTheme();
bind();
seedChatGreeting();
renderChat();
paint();
checkAiHealth();

if (needsSetup()) {
  showSetup(0);
}
