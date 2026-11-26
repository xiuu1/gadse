// Gadse – the desktop cat. All behaviour lives here; the Rust side only handles
// the tray menu, settings and autostart.
const { getCurrentWindow, currentMonitor, primaryMonitor } = window.__TAURI__.window;
const { PhysicalPosition } = window.__TAURI__.dpi;
const { listen } = window.__TAURI__.event;
const { invoke } = window.__TAURI__.core;

const win = getCurrentWindow();
const cat = document.getElementById("cat");
const fx = document.getElementById("fx");

const SLEEP_AFTER_MS = 60_000; // fall asleep after a minute without attention
const WALK_CHANCE = 1 / 20; // per second, while awake and idle
const WAKE_CHANCE = 1 / 180; // per second, while sleeping

let lastInteraction = Date.now();
let walking = false;
let happyTimer = null;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const nextFrame = () => new Promise((r) => requestAnimationFrame(r));
const has = (c) => cat.classList.contains(c);

// ---------- screen helpers ----------
async function screenArea() {
  const m = (await currentMonitor()) || (await primaryMonitor());
  if (!m) return null;
  const wa = m.workArea; // excludes taskbar / dock where supported
  if (wa) {
    return { x: wa.position.x, y: wa.position.y, w: wa.size.width, h: wa.size.height, scale: m.scaleFactor };
  }
  return {
    x: m.position.x,
    y: m.position.y,
    w: m.size.width,
    h: m.size.height - 48 * m.scaleFactor,
    scale: m.scaleFactor,
  };
}

// Window size in physical pixels, derived from the page size so it's correct even
// while the OS is still applying display scaling right after launch.
function windowSize(scale) {
  return {
    width: Math.round(window.innerWidth * scale),
    height: Math.round(window.innerHeight * scale),
  };
}

async function goHome() {
  walking = false;
  const a = await screenArea();
  if (!a) return;
  const size = windowSize(a.scale);
  const x = Math.round(a.x + a.w - size.width - 60 * a.scale);
  const y = Math.round(a.y + a.h - size.height);
  await win.setPosition(new PhysicalPosition(x, y));
}

// ---------- moods ----------
function wake() {
  cat.classList.remove("sleep");
}

function fallAsleep() {
  walking = false;
  cat.classList.remove("walk", "happy", "blink");
  cat.classList.add("sleep");
}

function interact() {
  lastInteraction = Date.now();
  walking = false;
  wake();
}

function spawnHeart() {
  const h = document.createElement("span");
  h.className = "heart";
  h.textContent = "♥";
  h.style.left = `${70 + Math.random() * 60}px`;
  h.style.top = `${20 + Math.random() * 25}px`;
  h.style.animationDelay = `${Math.random() * 0.25}s`;
  fx.appendChild(h);
  setTimeout(() => h.remove(), 1800);
}

function pet() {
  interact();
  cat.classList.remove("happy");
  void cat.getBoundingClientRect(); // restart the squish animation
  cat.classList.add("happy");
  const n = 1 + Math.floor(Math.random() * 3);
  for (let i = 0; i < n; i++) spawnHeart();
  clearTimeout(happyTimer);
  happyTimer = setTimeout(() => cat.classList.remove("happy"), 1600);
}

// ---------- blinking ----------
async function blinkLoop() {
  for (;;) {
    await sleep(2000 + Math.random() * 4500);
    if (has("sleep") || has("happy") || has("held")) continue;
    cat.classList.add("blink");
    await sleep(140);
    cat.classList.remove("blink");
    if (Math.random() < 0.2) {
      // sometimes a double blink
      await sleep(120);
      cat.classList.add("blink");
      await sleep(120);
      cat.classList.remove("blink");
    }
  }
}

// ---------- walking ----------
async function walk() {
  const a = await screenArea();
  if (!a) return;
  walking = true;
  const pos = await win.outerPosition();
  const size = windowSize(a.scale);
  const minX = a.x;
  const maxX = a.x + a.w - size.width;

  let dir = Math.random() < 0.5 ? -1 : 1;
  const dist = (120 + Math.random() * 380) * a.scale;
  if (pos.x + dir * dist < minX || pos.x + dir * dist > maxX) dir = -dir;
  const target = Math.min(maxX, Math.max(minX, pos.x + dir * dist));

  cat.classList.toggle("left", dir < 0);
  cat.classList.add("walk");

  const speed = 1.7 * a.scale; // physical px per frame
  let x = pos.x;
  while (walking && Math.abs(target - x) > speed) {
    x += dir * speed;
    await win.setPosition(new PhysicalPosition(Math.round(x), pos.y));
    await nextFrame();
  }
  walking = false;
  cat.classList.remove("walk");
}

// ---------- the cat's "brain", ticks once per second ----------
function brainTick() {
  if (has("held") || walking) return;
  const idleFor = Date.now() - lastInteraction;

  if (has("sleep")) {
    if (Math.random() < WAKE_CHANCE) {
      wake();
      lastInteraction = Date.now() - SLEEP_AFTER_MS / 2;
    }
    return;
  }
  if (idleFor > SLEEP_AFTER_MS) {
    fallAsleep();
    return;
  }
  if (!has("happy") && idleFor > 4000 && Math.random() < WALK_CHANCE) {
    walk();
  }
}

// ---------- pointer: click = pet, drag = pick up ----------
let press = null;

// Pointer events on an SVG only fire on painted shapes, so transparent
// corners of the window don't react.
cat.addEventListener("pointerdown", (e) => {
  if (e.button !== 0) return;
  press = { x: e.screenX, y: e.screenY };
  interact();
});

window.addEventListener("pointermove", async (e) => {
  if (!press) return;
  if (Math.hypot(e.screenX - press.x, e.screenY - press.y) < 5) return;
  press = null;
  cat.classList.remove("happy");
  cat.classList.add("held");
  try {
    await win.startDragging();
  } finally {
    // startDragging resolves once the OS drag ends (Windows); keep a minimum dangle time
    await sleep(250);
    cat.classList.remove("held");
    lastInteraction = Date.now();
  }
});

window.addEventListener("pointerup", () => {
  if (press) {
    press = null;
    pet();
  }
});

window.addEventListener("blur", () => cat.classList.remove("held"));
document.addEventListener("contextmenu", (e) => e.preventDefault());

// Right-click on the cat opens the settings menu (built natively on the Rust side).
cat.addEventListener("contextmenu", (e) => {
  e.preventDefault();
  press = null;
  interact();
  invoke("show_menu");
});

// ---------- start ----------
(async () => {
  listen("reset-position", () => {
    interact();
    goHome();
  });
  await goHome();
  await win.show();
  blinkLoop();
  setInterval(brainTick, 1000);
})();
