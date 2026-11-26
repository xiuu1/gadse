// Gadse – behaviour. The artwork lives in cat.js; the Rust side handles the
// settings menu and autostart. Also runs in a plain browser for previewing
// (window movement is then simply skipped).
const TAURI = window.__TAURI__;
const win = TAURI ? TAURI.window.getCurrentWindow() : null;

const stage = document.getElementById("stage");
const fx = document.getElementById("fx");
const cat = GadseArt.createCat(stage);

const rand = (a, b) => a + Math.random() * (b - a);
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
const clamp01 = (v) => Math.min(1, Math.max(0, v));

// ---------------------------------------------------------------------------
// Mood: two hidden values that drive what she does (see DESIGN.md).
// ---------------------------------------------------------------------------
const mood = {
  energy: 0.85, // drains while awake, refills while sleeping
  affection: 0.5, // rises when petted, slowly fades
};

// mode: "awake" (sitting) | "lying" | "sleeping" | "held"
let mode = "awake";
let busyUntil = 0; // an idle action is playing until this time
let wakeGraceUntil = 0; // don't fall asleep right after being woken up
let lastPet = 0;

// Every action gets an id; starting a new one cancels whatever was running.
let actionId = 0;
const newAction = () => ++actionId;
const wait = (ms, id) =>
  new Promise((resolve, reject) =>
    setTimeout(() => (id === actionId ? resolve() : reject("cancelled")), ms),
  );
const run = (fn) => fn(newAction()).catch(() => {});

// ---------------------------------------------------------------------------
// Low-level art controls
// ---------------------------------------------------------------------------
function setPose(pose) {
  if (cat.dataset.pose === pose) return;
  cat.dataset.pose = pose;
  cat.classList.remove("pop");
  void cat.getBoundingClientRect(); // restart the squash animation
  cat.classList.add("pop");
}
cat.addEventListener("animationend", (e) => {
  if (e.animationName === "pop") cat.classList.remove("pop");
});

const setEyes = (eyes) => (cat.dataset.eyes = eyes);
function look(x = 0, y = 0) {
  cat.style.setProperty("--lx", `${x}px`);
  cat.style.setProperty("--ly", `${y}px`);
}
function flash(cls, ms) {
  cat.classList.remove(cls);
  void cat.getBoundingClientRect();
  cat.classList.add(cls);
  setTimeout(() => cat.classList.remove(cls), ms);
}

function spawnHeart() {
  const h = document.createElement("div");
  h.className = "heart";
  h.innerHTML = `<svg viewBox="0 0 20 18"><path d="M10 16 C 3 11, 0 7, 2.5 3.5 C 5 0.5, 8.5 1.5, 10 4.5 C 11.5 1.5, 15 0.5, 17.5 3.5 C 20 7, 17 11, 10 16 Z"/></svg>`;
  const pose = cat.dataset.pose;
  h.style.left = `${(pose === "loaf" ? 80 : 95) + rand(-14, 34)}px`;
  h.style.top = `${(pose === "loaf" ? 80 : 30) + rand(-6, 10)}px`;
  h.style.animationDelay = `${rand(0, 0.3)}s`;
  h.style.setProperty("--rot", `${rand(-20, 20)}deg`);
  fx.appendChild(h);
  setTimeout(() => h.remove(), 2200);
}

// ---------------------------------------------------------------------------
// Blinking (whenever the eyes are open and nothing else is going on)
// ---------------------------------------------------------------------------
(async function blinkLoop() {
  for (;;) {
    await new Promise((r) => setTimeout(r, rand(2200, 6000)));
    if (cat.dataset.eyes !== "open" || mode === "held") continue;
    flash("blink", 150);
    if (Math.random() < 0.2) {
      await new Promise((r) => setTimeout(r, 260));
      flash("blink", 130);
    }
  }
})();

// ---------------------------------------------------------------------------
// Idle actions
// ---------------------------------------------------------------------------
async function lookAround(id) {
  const glances = Math.floor(rand(1, 4));
  for (let i = 0; i < glances; i++) {
    look(pick([-4, -3, 3, 4]), pick([-1, 0, 1]));
    await wait(rand(700, 1600), id);
  }
  look(0, 0);
}

async function dreamy(id) {
  look(pick([-3, 3]), -4);
  cat.classList.add("dreamy");
  try {
    await wait(rand(4500, 8000), id);
  } finally {
    cat.classList.remove("dreamy");
    look(0, 0);
  }
}

async function lieDown(id) {
  mode = "lying";
  look(0, 0);
  setEyes("half");
  await wait(500, id);
  setPose("loaf");
  await wait(400, id);
  setEyes("open");
}

async function fallAsleep(id) {
  mode = "sleeping";
  look(0, 0);
  setEyes("half");
  await wait(rand(1800, 3000), id);
  setEyes("closed");
  cat.classList.add("sleeping");
}

async function wakeUp(id, startled) {
  cat.classList.remove("sleeping");
  wakeGraceUntil = Date.now() + 90_000;
  if (startled) {
    setEyes("wide");
    await wait(450, id);
  } else {
    setEyes("half");
    await wait(1200, id);
  }
  setEyes("open");
  await wait(300, id);
  setPose("sit");
  mode = "awake";
}

async function sitUp(id) {
  setPose("sit");
  mode = "awake";
  setEyes("open");
  await wait(300, id);
}

// ---------------------------------------------------------------------------
// The brain: once per second, update mood and maybe start something new.
// ---------------------------------------------------------------------------
function brainTick() {
  const now = Date.now();
  if (mode === "sleeping") mood.energy = clamp01(mood.energy + 1 / 150);
  else mood.energy = clamp01(mood.energy - 1 / 420);
  mood.affection = clamp01(mood.affection - 1 / 900);

  if (mode === "held" || now < busyUntil) return;

  if (mode === "sleeping") {
    if (mood.energy >= 1) run((id) => wakeUp(id, false));
    return;
  }

  const sleepy = mood.energy < 0.35 && now > wakeGraceUntil;

  if (mode === "lying") {
    if (sleepy || mood.energy < 0.2) run(fallAsleep);
    else if (mood.energy > 0.7 && Math.random() < 1 / 40) run(sitUp);
    else if (Math.random() < 1 / 6) startIdle(pick([lookAround, twitch, swish]));
    return;
  }

  // awake & sitting
  if (mood.energy < 0.5 && now > wakeGraceUntil && Math.random() < 1 / 12) {
    run(lieDown);
    busyUntil = now + 6000;
    return;
  }
  if (Math.random() < 1 / 4) {
    const content = mood.affection > 0.6;
    startIdle(
      pick([
        lookAround,
        lookAround,
        twitch,
        swish,
        dreamy,
        ...(content ? [dreamy, dreamy] : []),
      ]),
    );
  }
}

const twitch = async () => flash("twitch", 450);
const swish = async () => flash("swish", 950);

function startIdle(action) {
  busyUntil = Date.now() + 12000; // upper bound; shortened when the action ends
  run(async (id) => {
    await action(id);
    busyUntil = Date.now() + rand(1500, 4000);
  });
}

// ---------------------------------------------------------------------------
// Interaction: click = pet (or wake), drag = pick up, right-click = settings
// ---------------------------------------------------------------------------
function pet() {
  lastPet = Date.now();
  mood.affection = clamp01(mood.affection + 0.12);
  busyUntil = Date.now() + 2500;

  if (mode === "sleeping") {
    run((id) => wakeUp(id, true));
    return;
  }

  run(async (id) => {
    cat.classList.remove("dreamy");
    look(0, 0);
    setEyes("happy");
    cat.classList.add("purr");
    flash("pop", 420);
    const n = Math.random() < 0.5 ? 1 : 2;
    for (let i = 0; i < n; i++) spawnHeart();
    try {
      await wait(1800, id);
    } finally {
      cat.classList.remove("purr");
      if (cat.dataset.eyes === "happy") setEyes("open");
    }
  });
}

let press = null;

// Pointer events on an SVG only fire on painted shapes, so the transparent
// parts of the window never react.
cat.addEventListener("pointerdown", (e) => {
  if (e.button !== 0) return;
  press = { x: e.screenX, y: e.screenY };
});

window.addEventListener("pointermove", async (e) => {
  if (!press || !win) return;
  if (Math.hypot(e.screenX - press.x, e.screenY - press.y) < 5) return;
  press = null;
  const before = mode;
  newAction();
  mode = "held";
  cat.classList.remove("sleeping", "dreamy", "purr");
  look(0, 0);
  setPose("sit");
  setEyes("wide");
  cat.classList.add("held");
  try {
    await win.startDragging();
  } finally {
    await new Promise((r) => setTimeout(r, 300));
    cat.classList.remove("held");
    flash("pop", 420);
    setEyes("open");
    mode = "awake";
    if (before === "sleeping") wakeGraceUntil = Date.now() + 90_000;
    busyUntil = Date.now() + 2000;
  }
});

window.addEventListener("pointerup", () => {
  if (press) {
    press = null;
    pet();
  }
});

document.addEventListener("contextmenu", (e) => e.preventDefault());
cat.addEventListener("contextmenu", (e) => {
  e.preventDefault();
  press = null;
  if (TAURI) TAURI.core.invoke("show_menu");
});

// ---------------------------------------------------------------------------
// Window placement
// ---------------------------------------------------------------------------
async function screenArea() {
  const { currentMonitor, primaryMonitor } = TAURI.window;
  const m = (await currentMonitor()) || (await primaryMonitor());
  if (!m) return null;
  const wa = m.workArea;
  if (wa) return { x: wa.position.x, y: wa.position.y, w: wa.size.width, h: wa.size.height, scale: m.scaleFactor };
  return { x: m.position.x, y: m.position.y, w: m.size.width, h: m.size.height - 48 * m.scaleFactor, scale: m.scaleFactor };
}

async function goHome() {
  if (!win) return;
  const a = await screenArea();
  if (!a) return;
  // derive from the page size so it's right even while display scaling settles
  const w = Math.round(window.innerWidth * a.scale);
  const h = Math.round(window.innerHeight * a.scale);
  const x = Math.round(a.x + a.w - w - 60 * a.scale);
  const y = Math.round(a.y + a.h - h);
  await win.setPosition(new TAURI.dpi.PhysicalPosition(x, y));
}

// ---------------------------------------------------------------------------
// Start
// ---------------------------------------------------------------------------
(async () => {
  if (win) {
    TAURI.event.listen("reset-position", goHome);
    await goHome();
    await win.show();
  }
  setInterval(brainTick, 1000);
})();

// handy for previewing in a browser: GadseDebug.mood.energy = 0.2 etc.
window.GadseDebug = { mood, cat, pet, get mode() { return mode; } };
