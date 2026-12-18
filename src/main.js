// Gadse – behaviour ("the brain"). The rigged artwork lives in cat.js; the Rust
// side handles the settings menu and autostart. Also runs in a plain browser for
// previewing (dragging then moves the cat inside the page instead of the window).
const TAURI = window.__TAURI__;
const win = TAURI ? TAURI.window.getCurrentWindow() : null;

const stage = document.getElementById("stage");
const cat = GadseRig.create(stage);
const svg = cat.el;

const rand = (a, b) => a + Math.random() * (b - a);
const clamp01 = (v) => Math.min(1, Math.max(0, v));
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

// ---------------------------------------------------------------------------
// Mood: two hidden values that drive what she does (see DESIGN.md).
// ---------------------------------------------------------------------------
const mood = { energy: 0.85, affection: 0.5 };

let sleeping = false;
let held = false;
let stateUntil = 0; // current state lasts until…
let lockedUntil = 0; // an interaction owns the cat until…
let wakeGraceUntil = 0; // don't get sleepy right after waking up
let lastState = "sit";
let curious = false; // standing there, something on a stroll caught her eye
const lying = () => cat.pose === "loaf";
const onBack = () => cat.pose === "back";

// switch to a state (see STATES in cat.js; it also brings the pose along)
function feel(name, ms, overrides) {
  // rolling onto her back from sitting: either way round (lying, her head is
  // on the right; after a run she keeps facing the way she ran)
  if (name === "back-play" && cat.pose === "sit") cat.setFacing(Math.random() < 0.5 ? -1 : 1);
  else if (name === "back-play" && lying()) cat.setFacing(1);
  cat.setState(name, overrides);
  if (name !== "stand") curious = false;
  lastState = name;
  stateUntil = Date.now() + ms;
}

// how long she stays in a state she has picked for herself
function howLong(name) {
  if (name === "sit-scratch") return rand(6000, 11000); // a bout or two of strokes
  if (name === "sit-paw") return rand(3500, 5000); // a stroke or two, then the paw rests
  if (name === "stretch") return rand(3200, 4500);
  return name === "sit" || name === "lie" ? rand(8000, 16000) : rand(9000, 18000);
}

// pick the next state for the pose she's in; weights depend on mood
function chooseState() {
  const { energy, affection } = mood;
  const w = lying()
    ? {
        lie: 4.5,
        "lie-content": affection > 0.5 ? 2 : 0.6,
        "lie-watch": energy > 0.5 ? 1.5 : 0.4,
        "lie-tired": energy < 0.5 ? 2.5 : 0.2,
        // rolls over and plays (not when she's tired)
        "back-play": energy > 0.45 ? 0.4 + 0.4 * affection : 0,
      }
    : {
        sit: 4.5,
        // lies down for a while just to relax, the more content the likelier
        lie: 0.4,
        "lie-content": affection > 0.5 ? 0.5 : 0,
        "sit-stare": 1.6,
        "sit-playful": energy > 0.55 ? 1 + affection * 2 : 0,
        "sit-tired": energy < 0.5 ? 3 : 0.2,
        "sit-sad": affection < 0.3 ? 3 : 0,
        // a stroke or two with one paw, just because
        "sit-paw": energy > 0.3 ? (affection < 0.4 ? 1.3 : 0.6) : 0,
        // wants attention: scratches at the inside of the screen, a long bout
        "sit-scratch": energy > 0.4 ? (affection < 0.4 ? 1 : 0.12) : 0,
        // a big stretch, front down and rump up
        stretch: energy > 0.35 ? 0.35 : 0,
        "back-play": energy > 0.45 ? 0.3 + 0.5 * affection : 0,
      };
  if (lastState !== "sit" && lastState !== "lie") w[lastState] = 0; // no repeats (except calm)
  const total = Object.values(w).reduce((a, b) => a + b, 0);
  let r = Math.random() * total;
  for (const [name, weight] of Object.entries(w)) if ((r -= weight) < 0) return name;
  return lying() ? "lie" : "sit";
}

function brainTick() {
  // the screen locked, she waits (see lookWhetherSeen); a walk stops where she is
  if (away) return void (walk && stopWalk());
  const now = Date.now();
  // awake, full to empty in about 25 min (walking tires her faster); a nap
  // takes her from tired to full in about 7 min.
  mood.energy = clamp01(mood.energy + (sleeping ? 1 / 600 : walk ? -1 / 600 : -1 / 1500));
  mood.affection = clamp01(mood.affection - 1 / 1200);

  if (!brainPaused) fangTick();
  // animation frames can pause while the window is hidden: don't stay stuck mid-walk
  if (walk && performance.now() - walk.last > 3000) stopWalk();
  if (intro || held || brainPaused || walk || walkStarting || chase || outing || floating || now < lockedUntil) return;

  if (sleeping) {
    if (mood.energy >= 1) wakeUp(false);
    return;
  }
  // now and then a big yawn, more often the more tired she is
  if (Math.random() < 0.006 + 0.04 * (1 - mood.energy) ** 2 && tryYawn()) return;
  if (now < stateUntil) return;

  // with a letter (in her mouth, on the floor or open) she just sits and
  // waits, calm and content, until you've read it: no moods, no lying down,
  // no strolls. She looks down at it on the floor now and then, and up at
  // the note while you read.
  const at = cat.letterAt;
  if (at !== letterSeen) {
    letterSeen = at;
    letterSince = now;
  }
  // …but not forever: nobody comes and she drops it herself; left lying
  // unread, she takes it back and tucks it away. Tired, she waits less.
  const giveUp = now - letterSince > (mood.energy < 0.28 ? 45_000 : at === "mouth" ? LETTER_HOLD : LETTER_WAIT);
  if (at === "mouth" && giveUp) {
    cat.dropLetter();
    return feel("sit", rand(4000, 7000), { drift: 0.3, lookY: 4, saccade: 0.3 });
  }
  if (at === "floor" && giveUp) {
    cat.pickUpLetter();
    cat.setLetter(false); // (it eases away out of her mouth)
    // nobody read it: she won't go for another one for a good while
    lastOuting = Math.max(lastOuting, now + 40 * 60_000);
    return feel("sit", rand(3000, 6000));
  }
  if (at) {
    const look = at === "floor" && Math.random() < 0.5 ? { lookY: 4, saccade: 0.3 } : at === "open" ? { lookY: noteSide === "below" ? 5 : -4, saccade: 0.2 } : {};
    return feel("sit", rand(4000, 8000), { drift: 0.3, ...look });
  }

  // the cucumber's out, but she's had enough of it: it's put away and she
  // gets on with her day
  if (following && (now - cucumberMoved > CUCUMBER_STILL || now - cucumberSince > (mood.energy < 0.28 ? CUCUMBER_TIRED : CUCUMBER_LONG))) {
    putCucumberAway();
    return feel("sit", rand(4000, 7000), { lookX: rand(-2, 2), drift: 0.4 });
  }
  // the cucumber's out: she has eyes for nothing else. She sits up (no
  // lying down, no dozing off) and watches it, keen.
  // Held close and she's kept waiting: a paw reaches for it, a little
  // more impatient each time (her tail going)
  if (following && nearSince && now >= nextNudge && cat.pose === "sit" && cat.state !== "sit-paw") {
    const p = cursorHere(), h = headCentre();
    nudges++;
    nextNudge = now + rand(5000, 7500);
    return feel("sit-paw", rand(2800, 3400), {
      ...cucumberLook(), pawSide: p && h && p[0] < h[0] ? -1 : 1, eye: 1.1,
      tailAmp: 3 + Math.min(3, nudges) * 1.5, tailSpeed: 0.8 + Math.min(3, nudges) * 0.35,
    });
  }
  // (held close, she's not kept watching past when the paw is due)
  if (following) return feel(Math.random() < 0.45 ? "sit-playful" : "sit", nearSince ? Math.max(300, Math.min(rand(1500, 3500), nextNudge - now)) : rand(1500, 3500), { ...cucumberLook(), ...(nearSince ? { eye: 1.12, earL: -9, earR: -9 } : {}), saccade: 0.2 });

  // done playing on her back: she sits up (never straight into lying)
  if (onBack()) return feel("sit", rand(4000, 8000));

  // has looked (or stretched) long enough on a stroll: walks on, or does
  // something else
  if (strollOn) {
    if (cat.pose === "stand" || cat.state === "stretch") return void walkOn();
    strollOn = null;
  }
  // done stretching: she sits
  if (cat.state === "stretch") return feel("sit", rand(4000, 8000));

  const sleepy = now > wakeGraceUntil;
  if (lying() && mood.energy < 0.28 && sleepy) return fallAsleep();
  if (!lying() && mood.energy < 0.42 && sleepy && Math.random() < 0.5) return feel("lie-tired", rand(6000, 10000));
  // getting up from lying (not while she's tired), the livelier the sooner,
  // now and then with a big stretch first
  if (lying() && mood.energy >= 0.42 && Math.random() < (mood.energy > 0.65 ? 0.3 : 0.2)) return Math.random() < 0.35 ? stretch() : feel("sit", rand(3000, 6000));
  // lying there watching something, she may get up and go after it
  if (lying() && cat.state === "lie-watch" && roamAllowed && !following && mood.energy > 0.55 && Math.random() < 0.15) return upAndChase();
  const roam = !lying() && roamAllowed && !following; // (following: the preview can do both)
  // rarely she goes off for a while and comes back with a letter
  if (roam && lettersAllowed && mood.energy > 0.5 && now - lastOuting > OUTING_GAP && Math.random() < 0.05) {
    startOuting();
    return;
  }
  // rarer still, she puffs up into a ball and floats off for a bit
  if (roam && !cat.letterAt && mood.energy > 0.4 && now - lastFloat > FLOAT_GAP && Math.random() < 0.0007) {
    startFloat();
    return;
  }
  // feeling lively, she sometimes spots something and chases after it, or
  // just dashes about because she feels like it. Playful, she's much
  // readier to; stopped on a stroll because something caught her eye, she
  // may well go after it.
  if (roam && mood.energy > 0.55) {
    const keen = cat.state === "sit-playful" ? 2.5 : 1;
    const spotted = curious && cat.pose === "stand" ? 0.25 : 0;
    const r = Math.random();
    if (r < spotted + keen * (0.015 + 0.025 * mood.energy)) return void startChase();
    if (r < spotted + keen * (0.03 + 0.06 * mood.energy)) return void startRun();
  }
  // with energy to spare she sometimes goes for a little stroll
  if (roam && mood.energy > 0.45 && Math.random() < 0.06 + 0.1 * mood.energy) return startWalk();

  const next = chooseState();
  feel(next, howLong(next));
}

// ---------------------------------------------------------------------------
// Fangs: every now and then she's a little vampire for a while. Long phases:
// usually hours without, then half an hour to an hour and a half with fangs.
// ---------------------------------------------------------------------------
const fangPhase = { on: false, until: 0 };
function nextFangPhase(on) {
  fangPhase.on = on;
  fangPhase.until = Date.now() + (on ? rand(30, 90) : rand(90, 240)) * 60_000;
  cat.setFangs(on);
}
nextFangPhase(Math.random() < 0.1); // rarely already a vampire when she starts

function fangTick() {
  // don't grow or lose fangs while being looked at closely (held), and
  // none at all while she's arriving (the intro starts her without them)
  if (!held && !intro && Date.now() > fangPhase.until) nextFangPhase(!fangPhase.on);
}

// ---------------------------------------------------------------------------
// Roaming: when allowed (right-click menu → Mode → "Roam freely"; the other
// mode is "Stay put"), she now and then
// waddles a little way in any direction (left, right, up, down, diagonally),
// staying on her screen. Anything you do to her (click, drag, menu) stops her.
// ---------------------------------------------------------------------------
let roamAllowed = !TAURI; // the browser preview always roams; the app asks the settings
let lettersAllowed = true; // right-click menu → "Bring letters"
let introDone = !TAURI; // (the preview asks localStorage, see the start)
let catName = "";
let walk = null; // { ux, uy, x, y, toX, toY, speed, t0, last }
let walkStarting = false;

async function loadSettings() {
  if (!TAURI) return;
  const s = await TAURI.core.invoke("get_settings");
  roamAllowed = s.mode === "wander";
  lettersAllowed = s.letters !== false;
  introDone = !!s.intro_done;
  catName = s.name || "";
  setSize(s.size || 1);
  // (following the cucumber, she keeps going; only what doesn't fit the mode is dropped)
  if ((!roamAllowed && !(walk && walk.follow)) || (!lettersAllowed && outing)) stopWalk();
}

// ---------------------------------------------------------------------------
// Size (right-click menu → "Size"; full size is the largest). The whole stage
// is scaled around the spot between her feet, so she stays standing right
// where she is, and everything about the window (PAD, where the ground is)
// stays the same. Only her box gets narrower: BOX_L/BOX_W say where it is.
// ---------------------------------------------------------------------------
const GROUND = 16 + 231; // where her feet touch down, in her box (stage px)
let size = 1;
let BOX_L = 0, BOX_W = 240; // her (scaled) box: left edge in the stage, width
function setSize(s) {
  size = clamp(s, 0.3, 1);
  BOX_L = 120 * (1 - size);
  BOX_W = 240 * size;
  stage.style.transformOrigin = `120px ${GROUND}px`;
  stage.style.transform = size === 1 ? "" : `scale(${size})`;
  placeLetter();
  if (intro) intro.refresh(); // (the parcel's perspective)
}

// how far the window (mover coords, logical px) may go left and right, up and
// down so the cat herself stays on screen; her box has some empty space on both
// sides. Up on a window she stays on that window's top edge.
// roamedUp: she walked to the height she's at, so a window's top edge that
// happens to be there isn't something she's standing on.
let roamedUp = false;
// free: the whole screen, even up on a window (following the cucumber).
async function walkBounds(free = false) {
  const slack = 12 * size; // her box has a little empty space at the ends
  const above = GROUND * (1 - size); // the empty top of the stage when she's smaller
  if (!win) return {
    min: -BOX_L - slack, max: window.innerWidth - BOX_L - BOX_W + slack,
    minY: -above, maxY: window.innerHeight - GROUND,
  };
  const a = await screenArea();
  if (!a) return null;
  const b = {
    min: a.x / a.scale - PAD - BOX_L - slack, max: (a.x + a.w) / a.scale - PAD - BOX_L - BOX_W + slack,
    minY: a.y / a.scale - PAD - above, maxY: (a.y + a.h) / a.scale - PAD - GROUND,
  };
  const l = free || roamedUp ? null : await ledge(a);
  if (l) {
    b.min = Math.max(b.min, l.l + FOOTING * size - PAD - 120);
    b.max = Math.min(b.max, l.r - FOOTING * size - PAD - 120);
    b.ledge = true;
  }
  return b;
}

// how she walks depends on her mood: proud (tail up, springy) when she's full
// of energy and content
const WALKS = {
  walk: { speed: 1 },
  "walk-proud": { speed: 1.15 },
  // a playful dash (px/s; startRun)
  "walk-run": { pxs: 200, wait: 330, speedUp: 320, slowDown: 0.55 },
  // off at once, and a long way to slow down (startChase)
  "walk-chase": { pxs: 235, wait: 140, speedUp: 260, slowDown: 0.7 },
};
function chooseWalk() {
  const { energy, affection } = mood;
  if (energy > 0.7 && Math.random() < (affection > 0.5 ? 0.5 : 0.2)) return "walk-proud";
  return "walk";
}

// where she strolls to from (x, y): usually toward some spot on her screen, a
// good way there; sometimes just along the line she's on (always, up on a
// window). heading (dev, degrees: 0 right, 90 down): that way.
function strollTarget(b, x, y, heading) {
  const flat = b.ledge || (heading == null && Math.random() < 0.3);
  for (let i = 0; i < 12; i++) {
    let dx, dy;
    if (heading != null) {
      dx = Math.cos((heading * Math.PI) / 180) * 1000;
      dy = Math.sin((heading * Math.PI) / 180) * 1000;
    } else {
      dx = rand(b.min, b.max) - x;
      dy = rand(b.minY, b.maxY) - y;
    }
    if (flat) dy = 0;
    const far = Math.hypot(dx, dy);
    if (far < 1) continue;
    // as far as she likes, as far as there's room
    const ux = dx / far, uy = dy / far;
    let dist = heading == null ? Math.min(far, rand(130, 480) * size) : 400 * size;
    if (Math.abs(ux) > 1e-6) dist = Math.min(dist, (ux > 0 ? b.max - x : x - b.min) / Math.abs(ux));
    if (Math.abs(uy) > 1e-6) dist = Math.min(dist, (uy > 0 ? b.maxY - y : y - b.minY) / Math.abs(uy));
    if (dist < 40 * size) continue;
    return { ux, uy, dist };
  }
  return null;
}

// notice: true = something catches her attention on the way, "stretch" = she
// stops for a big stretch on the way
async function startWalk(style, notice, heading) {
  if (style === "walk-chase") return startChase();
  if (style === "walk-run") return startRun();
  if (walk || walkStarting || chase) return;
  walkStarting = true;
  try {
    const b = await walkBounds();
    await mover.begin();
    // things may have changed while we were asking
    if (!b || held || press || drag || sleeping || lying()) return;
    const x = clamp(mover.x, b.min, b.max);
    const y = mover.y;
    const s = strollTarget(b, x, y, heading);
    if (!s) return;
    const { ux, uy, dist } = s;
    leaveMarks();
    const kind = WALKS[style] ? style : chooseWalk();
    const toX = x + ux * dist, toY = y + uy * dist;
    // now and then something catches her attention on the way, or she
    // stops for a big stretch
    const r = Math.random(), long = heading == null && dist > 90 * size;
    const stop = notice === "stretch" ? "stretch" : notice ? "notice" : long && r < 0.25 ? "notice" : long && r < 0.35 ? "stretch" : null;
    if (stop) {
      const part = dist * rand(0.35, 0.7);
      beginWalk(x, y, x + ux * part, kind, () => {
        if (stop === "stretch") {
          strollOn = Math.random() < 0.7 ? { toX, toY, kind } : null;
          stretch();
        } else {
          strollOn = Math.random() < 0.65 ? { toX, toY, kind } : null;
          takeNotice();
          curious = true;
        }
      }, false, y + uy * part);
    } else beginWalk(x, y, toX, kind, null, false, toY);
  } finally {
    walkStarting = false;
  }
}

// Something catches her attention: she stops and stands there for a while,
// ears up, looking. On a stroll she may walk on afterwards (strollOn).
let strollOn = null; // { toX, toY, kind }
function takeNotice() {
  feel("stand", rand(4500, 10000), { lookX: rand(-1.5, 2), lookY: rand(-3, 1), earL: -9, earR: -9, saccade: 0.4 });
}

async function walkOn() {
  const s = strollOn;
  strollOn = null;
  if (!s || walk || walkStarting) return;
  walkStarting = true;
  try {
    const b = await walkBounds();
    await mover.begin();
    if (!b || held || press || drag || !(cat.pose === "stand" || cat.state === "stretch")) return;
    const x = clamp(mover.x, b.min, b.max), toX = clamp(s.toX, b.min, b.max);
    const y = mover.y, toY = b.ledge || Math.abs(s.toY - y) < 1 ? y : clamp(s.toY, b.minY, b.maxY);
    if (Math.hypot(toX - x, toY - y) < 30 * size) return;
    beginWalk(x, y, toX, s.kind, null, false, toY);
  } finally {
    walkStarting = false;
  }
}

// set off from (x, y) to (toX, toY) in this walking style; onArrive (optional)
// decides what she does when she gets there (otherwise she sits down)
function beginWalk(x, y, toX, kind, onArrive, running, toY = y) {
  const now = performance.now();
  const far = Math.hypot(toX - x, toY - y) || 1;
  const ux = (toX - x) / far, uy = (toY - y) / far;
  // (straight up or down she keeps facing the way she does)
  const dir = Math.abs(ux) < 0.1 ? cat.facing : ux > 0 ? 1 : -1;
  if (Math.abs(toY - y) > 1) roamedUp = true;
  const W = WALKS[kind];
  seen();
  walk = {
    ux, uy, x, y, toX, toY, t0: now, last: now, onArrive,
    speed: W.pxs || (28 + 18 * mood.energy) * W.speed,
    wait: running ? 300 : (W.wait ?? 550), // (already running: just coming around)
    speedUp: W.speedUp || 400, slowDown: W.slowDown || 0.45, // (speedUp in ms, slowDown in s)
  };
  cat.setPace(0);
  cat.setFacing(dir, uy);
  feel(kind, 1e9);
  requestAnimationFrame(walkStep);
}

function walkStep(now) {
  const w = walk;
  if (!w || w.follow) return;
  const dt = Math.min(0.1, (now - w.last) / 1000);
  w.last = now;
  // first she gets up onto all fours (the pose change), then she sets off
  // and slows down for the last few steps: braking evenly, so it takes
  // slowDown seconds and she doesn't creep the last bit in slow motion
  const left = Math.hypot(w.toX - w.x, w.toY - w.y);
  const ramp = clamp((now - w.t0 - w.wait) / w.speedUp, 0, 1) * clamp(Math.sqrt(left / (w.speed * size * w.slowDown / 2)), 0.3, 1);
  const go = w.speed * size * ramp * dt;
  const arrived = go >= Math.hypot(w.toX - w.x, w.toY - w.y);
  w.x = arrived ? w.toX : w.x + w.ux * go;
  w.y = arrived ? w.toY : w.y + w.uy * go;
  cat.setPace(w.speed * ramp);
  moveCat(w.x, w.y);
  if (arrived) {
    cat.setPace(0);
    walk = null;
    arrivedFrom(w);
  } else requestAnimationFrame(walkStep);
}
function arrivedFrom(w) {
  if (w.onArrive) w.onArrive();
  else feel(Math.random() < 0.3 ? "sit-stare" : "sit", rand(4000, 8000));
}

// ---------------------------------------------------------------------------
// The cucumber (right-click menu → "Give her a cucumber"; not while she's
// asleep, or while she's off for a letter or has it in her mouth): a slice
// of cucumber appears on the pointer and she follows it.
// She walks after it, runs when it's far away, turns gradually and sits down
// near it (not under it), watching it keenly: no strolls, chases or letters,
// no lying down or dozing off while it's out. Clicking her with it gives it
// to her (only a click: holding it there isn't enough): it goes from the
// pointer into her mouth and she munches it, crumbs flying, then
// she's all happy. Held close and she's kept waiting, she reaches for it with
// a paw now and then. It never just pops in or out: it grows onto the pointer
// and shrinks away again. With a letter on the floor or open she stays with
// it rather than follow, but still takes the cucumber. Behind a window (not always on top) she can't be fed through
// it. The menu (the same item) puts it away again. Touching her interrupts the following; she
// carries on a moment later. In the app the cucumber is a window of its own
// that the Rust side keeps on the cursor; in the preview it's in the page.
// ---------------------------------------------------------------------------
let following = false; // the cucumber's out
// px of the screen (the page in the preview), physical in the app; seen: her
// window is what's under it (no other window covers her there)
const cursor = { x: null, y: null, seen: true };
// She doesn't watch it forever: left still for a while, or out for long (or
// once she's worn out), she loses interest and it's put away
const CUCUMBER_STILL = 3 * 60_000, CUCUMBER_LONG = 10 * 60_000, CUCUMBER_TIRED = 60_000;
let cucumberSince = 0, cucumberMoved = 0; // out since, last moved
function cursorAt(x, y) {
  if (cursor.x == null || Math.abs(x - cursor.x) + Math.abs(y - cursor.y) > 3) cucumberMoved = Date.now();
  cursor.x = x;
  cursor.y = y;
}
const CUCUMBER_TIP = [42, 40]; // where the pointer's tip is on the cucumber (cucumber.html)
let cucumberImg = null; // the preview's cucumber (a box on the pointer, the slice in it)
if (!win) window.addEventListener("pointermove", (e) => {
  cursorAt(e.clientX, e.clientY);
  if (cucumberImg) cucumberImg.style.transform = `translate(${cursor.x - CUCUMBER_TIP[0]}px, ${cursor.y - CUCUMBER_TIP[1]}px)`;
});
// it grows onto the pointer and shrinks away again (cucumber.html does the
// same in the app)
const CUKE_IN = [
  { transform: "scale(0.2) rotate(-40deg)", opacity: 0 },
  { transform: "scale(1.14) rotate(6deg)", opacity: 1, offset: 0.6 },
  { transform: "scale(0.96) rotate(-2deg)", opacity: 1, offset: 0.82 },
  { transform: "scale(1) rotate(0deg)", opacity: 1 },
];
const CUKE_OUT = [
  { transform: "scale(1) rotate(0deg)", opacity: 1 },
  { transform: "scale(1.08) rotate(-4deg)", opacity: 1, offset: 0.25 },
  { transform: "scale(0.1) rotate(35deg)", opacity: 0 },
];

// out or away (from the menu, or here: eaten, refused)
// whether she can take a cucumber now: not asleep, not still in her parcel,
// not off for a letter or with one in her mouth
const canTreat = () => !sleeping && !intro && !outing && !floating && cat.letterAt !== "mouth";
function setCucumber(out, instant = false) {
  // she can't have it: it's put straight away
  if (out && !canTreat()) return putCucumberAway();
  // (just dozing off, she's wide awake again)
  if (out && !following) {
    dozing = null;
    cucumberSince = cucumberMoved = Date.now();
  }
  const was = following;
  setFollowing(out);
  if (win) return;
  if (out && !cucumberImg) {
    cucumberImg = document.createElement("div");
    cucumberImg.className = "cucumber";
    cucumberImg.appendChild(Object.assign(document.createElement("img"), { src: "cucumber.svg", alt: "" }));
    document.body.appendChild(cucumberImg);
  }
  if (!cucumberImg || out === was) return;
  if (cursor.x != null) cucumberImg.style.transform = `translate(${cursor.x - CUCUMBER_TIP[0]}px, ${cursor.y - CUCUMBER_TIP[1]}px)`;
  const img = cucumberImg.firstChild;
  img.getAnimations().forEach((a) => a.cancel());
  if (out) {
    cucumberImg.style.display = "";
    img.animate(CUKE_IN, { duration: 340, easing: "ease-out" });
  } else if (instant) cucumberImg.style.display = "none";
  // (a cancelled one, brought out again meanwhile, never finishes)
  else img.animate(CUKE_OUT, { duration: 220, easing: "ease-in", fill: "forwards" }).onfinish = () => { cucumberImg.style.display = "none"; };
}
// put away (it shrinks off the pointer); instant: she's just taken it, and a
// slice of her own is drawn where it was (see feed)
function putCucumberAway(instant = false) {
  setCucumber(false, instant);
  if (TAURI) TAURI.core.invoke("cucumber", { out: false, instant });
}

// the pointer in her window's (the page's) px
function cursorHere() {
  if (cursor.x == null) return null;
  return win ? [(cursor.x - winInfo.x) / winInfo.scale, (cursor.y - winInfo.y) / winInfo.scale] : [cursor.x, cursor.y];
}

// the middle of her head, as drawn right now (page px)
function headCentre() {
  for (const h of svg.querySelectorAll(".head")) {
    const r = h.getBoundingClientRect();
    if (r.width > 0) return [r.left + r.width / 2, r.top + r.height / 2];
  }
  return null;
}

// where she looks to keep her eyes on the cucumber (gaze px)
function cucumberLook() {
  const p = cursorHere(), h = headCentre();
  if (!p || !h) return {};
  const dx = p[0] - h[0], dy = p[1] - h[1], d = Math.hypot(dx, dy) || 1;
  const k = Math.min(1, d / (120 * size));
  return { lookX: (dx / d) * 6 * k, lookY: (dy / d) * 5 * k };
}

// she takes it: the slice goes from the pointer into her mouth (a slice of
// her own page takes over from the one on the pointer, right where it was),
// she sits and munches it, crumbs flying with every chew, then she's all happy:
// a bounce, a purr and a heart or two. Lying or on her back she sits up for it first.
// at: where it was handed over (page px; the pointer, she was clicked there)
let eating = 0; // which meal (a newer one, or being picked up, ends it)
function feed(at) {
  at = at || cursorHere();
  putCucumberAway(true);
  stopWalk(true);
  strollOn = null;
  dozing = null;
  nearSince = 0;
  mood.affection = clamp01(mood.affection + 0.2);
  mood.energy = clamp01(mood.energy + 0.05);
  const meal = ++eating;
  // a little hop of delight as she takes it, eyes wide for a moment
  feel("sit-eat", 6000, { eye: 1.14, spark: 0.6 });
  setTimeout(() => meal === eating && cat.state === "sit-eat" && cat.setState("sit-eat"), 260);
  lockedUntil = Date.now() + 6000;
  cat.bump(0.75);
  const slice = mealSlice(at, meal);
  // (getting up into a sit takes a moment: she chews once she's sitting)
  const start = Date.now();
  (function munch() {
    if (meal !== eating || held || cat.state !== "sit-eat") return slice.gulp();
    const s = cat.chew(6 + Math.floor(Math.random() * 3), () => meal === eating && slice.bite());
    if (s === false) {
      if (Date.now() - start < 2500) setTimeout(munch, 120);
      else slice.gulp();
      return;
    }
    stateUntil = lockedUntil = Date.now() + s * 1000 + 400;
    setTimeout(() => {
      if (meal !== eating || held || cat.state !== "sit-eat") return;
      // all gone: a happy wriggle, a purr and a heart or two
      feel("sit-petted", 2600, { purr: 1 });
      lockedUntil = Date.now() + 2600;
      cat.bump(0.55);
      if (Math.random() < 0.5) cat.heart(0);
      else {
        cat.heart(-1);
        cat.heart(1, rand(0.15, 0.25));
      }
      mood.affection = clamp01(mood.affection + 0.05);
    }, s * 1000 + 300);
  })();
}

// the slice she's eating, in her page: it flies from where it was handed over
// in a little arc into her mouth, shrinking as it goes, and slips in (she
// gives a little gulp). Then, while she chews, crumbs fly from her mouth with
// every chew (see bite).
function mealSlice(from, meal) {
  const box = document.createElement("div");
  box.className = "meal";
  box.appendChild(Object.assign(document.createElement("img"), { src: "cucumber.svg", alt: "" }));
  document.body.appendChild(box);
  const C = [30, 30]; // the middle of the slice in cucumber.svg
  const p0 = from ? [from[0] - CUCUMBER_TIP[0] + C[0], from[1] - CUCUMBER_TIP[1] + C[1]] : null;
  const t0 = performance.now(), FLY = 320, IN = 160;
  let gone = false;
  function place(now) {
    if (gone) return;
    if (meal !== eating || held) return gulp();
    const m = cat.mouth();
    const h = m ? [m[0], m[1] + 3 * m[2], 0.5 * Math.max(0.6, m[2])] : p0 && [p0[0], p0[1], 1];
    if (!h) return gulp();
    const a = p0 || h;
    const k = Math.min(1, (now - t0) / FLY), e = 1 - (1 - k) ** 3;
    // (in an arc, up and over into her mouth; there it slips in)
    const x = a[0] + (h[0] - a[0]) * e, y = a[1] + (h[1] - a[1]) * e - Math.sin(Math.PI * k) * 14;
    const q = Math.min(1, Math.max(0, (now - t0 - FLY) / IN));
    const sc = (1 + (h[2] - 1) * e) * (1 - q);
    box.style.transform = `translate(${x - C[0]}px, ${y - C[1]}px) scale(${sc}, ${sc * (1 - 0.3 * q)}) rotate(${(1 - e) * -12}deg)`;
    box.style.opacity = String(1 - q * q);
    if (q >= 1) {
      gone = true;
      box.remove();
      cat.bump(0.3);
      return;
    }
    requestAnimationFrame(place);
  }
  requestAnimationFrame(place);
  // (interrupted: it's gulped down in one go)
  function gulp() {
    if (gone) return;
    gone = true;
    box.animate([{ opacity: 1 }, { opacity: 0, transform: box.style.transform + " scale(0.2)" }], { duration: 180, easing: "ease-in", fill: "forwards" }).onfinish = () => box.remove();
  }
  return {
    gulp,
    // each chew: a few crumbs fly from her mouth and fall (pale flesh, now
    // and then a bit of skin)
    bite() {
      const m = cat.mouth();
      if (!m) return;
      const n = 2 + Math.floor(Math.random() * 3);
      for (let i = 0; i < n; i++) {
        const c = document.createElement("div");
        c.className = "crumb" + (Math.random() < 0.3 ? " skin" : "");
        document.body.appendChild(c);
        const vx = rand(-46, 46), vy = rand(-70, -25), g = 380, life = rand(0.45, 0.7);
        const x0 = m[0] + rand(-3, 3) * m[2], y0 = m[1] + 2 * m[2];
        const frames = [];
        for (let f = 0; f <= 8; f++) {
          const t = (f / 8) * life;
          frames.push({
            transform: `translate(${x0 + vx * t}px, ${y0 + vy * t + 0.5 * g * t * t}px) scale(${1 - (0.5 * f) / 8})`,
            opacity: f < 5 ? 1 : 1 - (f - 4) / 4,
          });
        }
        c.animate(frames, { duration: life * 1000, easing: "linear" }).onfinish = () => c.remove();
      }
    },
  };
}

// where her window should be so the pointer is at her body
function followTarget() {
  if (cursor.x == null) return null;
  const s = win ? winInfo.scale : 1, p = win ? PAD : 0;
  return [cursor.x / s - p - 120, cursor.y / s - p - GROUND + 60 * size];
}

const FOLLOW_STOP = 110, FOLLOW_GO = 180; // how near she stops, how far before she's off (px, full size)
let farSince = 0; // since when the pointer has been too far away
function setFollowing(on) {
  if (on === following) return;
  following = on;
  farSince = 0;
  if (!on && walk && walk.follow) stopWalk();
  // a stroll, run or chase she's on is dropped for it (an outing isn't)
  if (on && (walk || chase) && !outing) stopWalk();
  if (on) strollOn = null;
}
// Held close to her while she sits there, she waits a moment for it, then
// reaches for it with a paw (the one on its side), and again now and then
// while you dawdle (see brainTick). Coming close, she perks up.
let nearSince = 0, nextNudge = 0, nudges = 0;
function cucumberNear() {
  const p = cursorHere(), h = headCentre();
  if (!p || !h || !cursor.seen) return false;
  // (she sits down up to FOLLOW_STOP from it, measured to her chest: that counts)
  return Math.hypot(p[0] - h[0], p[1] - h[1]) < 200 * size;
}
setInterval(async () => {
  if (!following || brainPaused || !canTreat()) return void (nearSince = 0);
  const near = !walk && !walkStarting && !held && !drag && !cat.letterAt && cat.pose === "sit" && cucumberNear();
  if (near && !nearSince) {
    nearSince = Date.now();
    nextNudge = nearSince + rand(1400, 2000);
    nudges = 0;
    // (whatever she was in the middle of watching ends by then)
    stateUntil = Math.min(stateUntil, nextNudge);
    if (Date.now() > lockedUntil) {
      cat.bump(0.18);
      cat.setState(cat.state, { ...cucumberLook(), eye: 1.12, earL: -9, earR: -9, saccade: 0 });
    }
  } else if (!near && nearSince && cat.state !== "sit-paw") nearSince = 0;
  // with the letter down or open she stays with it (and looks at it)
  if (cat.letterAt) return;
  // sitting near it, her eyes follow it about
  if (!walk && !held && Date.now() > lockedUntil && (cat.state === "sit" || cat.state === "sit-playful") && Math.random() < 0.5) {
    cat.setState(cat.state, { ...cucumberLook(), ...(nearSince ? { eye: 1.12, earL: -9, earR: -9 } : {}), saccade: 0.2 });
  }
  if (walk || walkStarting || held || press || drag || chase || outing || (Date.now() < lockedUntil && !dozing)) return;
  const to = followTarget();
  if (!to) return;
  // close by (going by where her window was last seen, which is kept up to
  // date as it moves): nothing to do, and no need to ask where everything is
  if (win && Math.hypot(to[0] - winInfo.x / winInfo.scale, to[1] - winInfo.y / winInfo.scale) < FOLLOW_GO * size) return void (farSince = 0);
  walkStarting = true;
  try {
    const b = await walkBounds(true);
    await mover.begin();
    if (!b || !following || held || press || drag || sleeping) return;
    const x = clamp(to[0], b.min, b.max), y = clamp(to[1], b.minY, b.maxY);
    const far = Math.hypot(x - mover.x, y - mover.y);
    if (far < FOLLOW_GO * size) return void (farSince = 0); // close enough
    farSince = farSince || Date.now();
    if (Date.now() - farSince < 600) return; // is it staying away?
    farSince = 0;
    strollOn = null;
    dozing = null;
    if (lying() || onBack()) {
      feel("sit", 1200);
      lockedUntil = Date.now() + 1100;
      farSince = 1; // (and then she's off at once)
      return;
    }
    leaveMarks();
    roamedUp = true;
    const now = performance.now();
    const angle = Math.atan2(y - mover.y, x - mover.x), ux = Math.cos(angle);
    const dir = Math.abs(ux) < 0.1 ? cat.facing : ux > 0 ? 1 : -1;
    seen();
    walk = { follow: true, b, angle, dir, v: 0, x: mover.x, y: mover.y, t0: now, last: now };
    cat.setPace(0);
    cat.setFacing(dir, Math.sin(angle));
    feel("walk", 1e9);
    requestAnimationFrame(followStep);
  } finally {
    walkStarting = false;
  }
}, 200);

function followStep(now) {
  const w = walk;
  if (!w || !w.follow) return;
  const dt = Math.min(0.1, (now - w.last) / 1000);
  w.last = now;
  const to = followTarget();
  const dx = clamp(to[0], w.b.min, w.b.max) - w.x, dy = clamp(to[1], w.b.minY, w.b.maxY) - w.y;
  const far = Math.hypot(dx, dy);
  // close enough
  if (far < FOLLOW_STOP * size) {
    walk = null;
    cat.setPace(0);
    return feel("sit", rand(4000, 8000));
  }
  // she comes round gradually, in a curve
  let off = Math.atan2(dy, dx) - w.angle;
  off = Math.atan2(Math.sin(off), Math.cos(off));
  w.angle += clamp(off, -2.6 * dt, 2.6 * dt);
  const ux = Math.cos(w.angle), uy = Math.sin(w.angle);
  if (ux * w.dir < -0.08) w.dir = -w.dir;
  cat.setFacing(w.dir, uy);
  // runs when it's far, slower in tight turns and the last bit
  const running = lastState === "walk-run" ? far > 220 * size : far > 380 * size;
  if (running !== (lastState === "walk-run")) feel(running ? "walk-run" : "walk", 1e9);
  const want = (running ? 190 : 62) * Math.max(0.35, Math.cos(off)) * clamp(Math.sqrt((far - FOLLOW_STOP * size) / (40 * size)), 0.3, 1);
  if (now - w.t0 > 550) w.v += clamp(want - w.v, -320 * dt, 220 * dt);
  w.x = clamp(w.x + ux * w.v * size * dt, w.b.min, w.b.max);
  w.y = clamp(w.y + uy * w.v * size * dt, w.b.minY, w.b.maxY);
  cat.setPace(w.v);
  moveCat(w.x, w.y);
  requestAnimationFrame(followStep);
}

// stop right where she is (and sit down); returns whether she was walking.
// Interrupts an outing too: she comes back into view and sits down there.
// touched: it's a hand on her; crouching (focused) she stays down for it, what
// comes next (being petted, picked up) decides.
function stopWalk(touched = false) {
  strollOn = null;
  if (touched && chase && !walk && cat.state === "focus") {
    endChase();
    feel("focus", 3000);
    return true;
  }
  if (!walk && !outing && !chase) return false;
  walk = null;
  endChase();
  cat.setPace(0);
  if (outing) cancelOuting();
  feel("sit", rand(3000, 6000));
  return true;
}

// ---------------------------------------------------------------------------
// Chasing: she spots something, crouches and stares at it, sinks lower, and
// off she runs. How it ends: she flops over and plays on her back,
// changes her mind, pulls up short and just stands there for a while, or
// simply sits down. Now and then she changes her mind before even running.
// Interrupted like a walk (stopWalk).
// ---------------------------------------------------------------------------
let chase = null; // { phase: "focus" | "run", timer }

function endChase() {
  if (!chase) return;
  clearTimeout(chase.timer);
  chase = null;
}

function chooseEnding() {
  const r = Math.random();
  return r < 0.4 ? "back" : r < 0.75 ? "stand" : "sit";
}

// ending (optional): "back" | "stand" | "sit"
async function startChase(ending) {
  if (walk || walkStarting || chase || outing || cat.letterAt) return false;
  walkStarting = true;
  try {
    const b = await walkBounds();
    await mover.begin();
    // things may have changed while we were asking
    if (!b || held || press || drag || sleeping || lying()) return false;
    const x = clamp(mover.x, b.min, b.max), y = mover.y;
    const roomL = x - b.min, roomR = b.max - x;
    // a run needs a bit of room; the more there is, the likelier that way
    const least = 150 * size;
    const wl = roomL > least ? roomL : 0, wr = roomR > least ? roomR : 0;
    if (wl + wr === 0) return false;
    const dir = Math.random() * (wl + wr) < wr ? 1 : -1;
    const end = ending || chooseEnding();
    // pulling up short comes sooner than running all the way
    const far = end === "stand" ? rand(150, 360) : rand(240, 700);
    const toX = x + dir * Math.min(dir > 0 ? roomR : roomL, far * size);
    const gone = !ending && Math.random() < 0.12; // not worth it after all

    const c = (chase = { phase: "focus", timer: 0 });
    const next = (ms, fn) => { c.timer = setTimeout(() => { if (chase === c) fn(); }, ms); };
    leaveMarks();
    cat.setFacing(dir);
    feel("focus", 1e9, { haunch: 0 }); // quite still, staring
    next(rand(1400, 2800), () => {
      if (gone) return arrive("stand");
      feel("focus", 1e9, { haunch: 1 }); // she sinks lower, gathering herself…
      next(rand(1000, 1700), () => {
        c.phase = "run"; // …and off she goes
        mood.energy = clamp01(mood.energy - 0.02);
        beginWalk(x, y, toX, "walk-chase", () => { cat.skid(); arrive(end); });
      });
    });
    return true;
  } finally {
    walkStarting = false;
  }
}

// ---------------------------------------------------------------------------
// A playful run: no focus, no target, she just feels like it. One dash, or a
// few back and forth, then whatever comes next.
// ---------------------------------------------------------------------------
async function startRun() {
  if (walk || walkStarting || chase || outing || cat.letterAt) return false;
  walkStarting = true;
  try {
    const b = await walkBounds();
    await mover.begin();
    if (!b || held || press || drag || sleeping || lying()) return false;
    const x = clamp(mover.x, b.min, b.max), y = mover.y;
    const least = 130 * size;
    const wl = x - b.min > least ? x - b.min : 0, wr = b.max - x > least ? b.max - x : 0;
    if (wl + wr === 0) return false;
    let dir = Math.random() * (wl + wr) < wr ? 1 : -1;
    let dashes = Math.random() < 0.5 ? 1 : Math.random() < 0.65 ? 2 : 3;
    const dash = (from, first) => {
      const room = dir > 0 ? b.max - from : from - b.min;
      const toX = from + dir * Math.min(room, rand(180, 560) * size);
      beginWalk(from, y, toX, "walk-run", () => {
        // turns on the spot and runs back, if there's anywhere to go
        const behind = dir > 0 ? toX - b.min : b.max - toX;
        if (--dashes > 0 && behind > least) {
          dir = -dir;
          return dash(toX, false);
        }
        const r = Math.random();
        if (r < 0.3) cat.skid(0.25);
        if (r < 0.2) arrive("back");
        else if (r < 0.45) arrive("stand");
        else arrive("sit");
      }, !first);
    };
    leaveMarks();
    mood.energy = clamp01(mood.energy - 0.015);
    dash(x, true);
    return true;
  } finally {
    walkStarting = false;
  }
}

// lying, she spotted something: she sits up, then crouches to chase it
function upAndChase() {
  feel("sit", 1200);
  lockedUntil = Date.now() + 1100;
  setTimeout(() => {
    if (cat.state !== "sit" || held || sleeping || brainPaused || intro || walk || chase || outing) return;
    startChase();
  }, 1100);
}

function arrive(end) {
  endChase();
  if (end === "back") feel("back-play", rand(8000, 16000));
  else if (end === "stand") takeNotice();
  else feel(Math.random() < 0.5 ? "sit-playful" : "sit", rand(4000, 8000));
}

// ---------------------------------------------------------------------------
// Outings: now and then (when she may roam) she walks off the side of the
// screen, stays away for a little while and comes back with a letter in her
// mouth, walks in proudly and sits down somewhere, waiting. Clicking her: she
// drops it in front of her. Clicking the letter: it unfolds into a note above
// her. Clicking again: it folds up and is gone, and she's free again.
// ---------------------------------------------------------------------------
let outing = null; // { phase: "out" | "away" | "back", dir, b, y, timer }
let lastOuting = Date.now();
const OUTING_GAP = 20 * 60_000; // at least this long between two outings
// how long an unread letter waits in her mouth, then on the floor
const LETTER_HOLD = 2 * 60_000, LETTER_WAIT = 5 * 60_000;
let letterSeen = null, letterSince = 0; // where the letter is, since when

// the window x where she's just out of sight past the left (-1) or right (1)
// edge (her box plus a little for whiskers and tail)
const offscreenX = (b, dir) => (dir > 0 ? b.max + BOX_W + 8 : b.min - BOX_W - 8);

// which sides she may leave by: not toward a neighbouring screen, or she'd
// just walk onto it
async function openEdges() {
  if (!win) return { "-1": true, 1: true };
  let m, all;
  try {
    m = await TAURI.window.currentMonitor();
    all = await TAURI.window.availableMonitors();
  } catch {
    m = null;
  }
  if (!m) return { "-1": false, 1: false };
  const left = m.position.x, right = left + m.size.width;
  const top = m.position.y, bottom = top + m.size.height;
  const beside = (o) => o.position.y < bottom && o.position.y + o.size.height > top;
  const hasLeft = all.some((o) => beside(o) && Math.abs(o.position.x + o.size.width - left) < 4);
  const hasRight = all.some((o) => beside(o) && Math.abs(o.position.x - right) < 4);
  return { "-1": !hasLeft, 1: !hasRight };
}

// in the app she's simply off the screen's edge (she only leaves where there's
// no neighbouring screen); the browser preview hides her
function setAway(away) {
  if (!win) stage.style.visibility = away ? "hidden" : "";
}

async function startOuting() {
  if (walk || walkStarting || chase || outing) return false;
  walkStarting = true;
  try {
    const b = await walkBounds();
    const edges = await openEdges();
    await mover.begin();
    // up on a window there's no walking off the screen's edge
    if (!b || b.ledge || held || press || drag || sleeping || lying()) return false;
    const x = clamp(mover.x, b.min, b.max);
    // the nearer side she may leave by
    const near = x - b.min < b.max - x ? -1 : 1;
    const dir = edges[near] ? near : edges[-near] ? -near : 0;
    if (!dir) return false;
    leaveMarks();
    lastOuting = Date.now();
    outing = { phase: "out", dir, b, y: mover.y, timer: 0 };
    beginWalk(x, mover.y, offscreenX(b, dir), "walk", goneOut);
    return true;
  } finally {
    walkStarting = false;
  }
}

// out of sight: come back in a little while
function goneOut() {
  if (!outing) return;
  outing.phase = "away";
  setAway(true);
  cat.setLetter(true, true);
  outing.timer = setTimeout(comeBack, rand(3000, 6000)); // (just a quick trip)
}

function comeBack() {
  const o = outing;
  if (!o || o.phase !== "away") return;
  o.phase = "back";
  const x = offscreenX(o.b, o.dir);
  // in from the side she left by, a good way onto the screen
  const room = o.b.max - o.b.min;
  const dist = Math.min(room, rand(140, 520) * size);
  const toX = o.dir > 0 ? o.b.max - dist : o.b.min + dist;
  mover.x = x;
  mover.y = o.y;
  mover.moveTo(x, o.y);
  beginWalk(x, o.y, toX, "walk-proud", backWithLetter);
  setAway(false);
}

function backWithLetter() {
  outing = null;
  feel("sit", rand(5000, 9000));
}

// what the notes say. Scribbled by a cat, so: lowercase, short.
const NOTES = [
  "{name} loves u", // (her name, once she has one)
  "what's up pookie",
  "*meow* (<3)",
  "i want to bite u",
  "remember to treat yourself well",
  "you're doing great.\n(i checked)",
  "u owe me 1 treat",
  "i knocked something off ur desk.\nno regrets",
  "have u eaten today?\ni have. twice",
  "certified good human",
  "dear human,\nmore snacks pls.\nregards, me",
  "i'm watching you.\nlovingly",
  "nap? nap.",
  "you smell nice",
  "take a break.\ni'll guard the screen",
  "sorry about the scratches.\nnot sorry",
  "u are my favourite\nwarm spot",
  "sat on ur stuff.\nit's mine now",
  "i dreamt of\ncucumbers again",
  "i caught a\nsunbeam for u",
  "u have been\nchosen. by me",
  "i am small but\ni love u big",
  "ur hand. my head.\nnow pls",
  "i would share my\nnap spot with u",
  "hi",
  "ur secrets are\nsafe with me.\ni can't talk",
  "blep",
  "wake me up when\nit's dinner",
  "busy loving u",
  "checking on u.\nok. bye",
  "hug",
  "stared at a wall\nall day. it was\na very good wall",
  "i borrowed ur\nsock. forever",
  "the plant and i\nhad a talk",
  "made it to the\ntop shelf. help",
  "if i fits\ni sits",
  "ur lap is\nreserved. 5pm",
  "on ur keyboard.\nasdfjkl;",
  "don't look in\nthe plant pot",
  "ur my friend",
  "nothing happened.\ni was there",
  "ur cursor moves\nby itself.\nsuspicious",
  "forgot why\ni'm here",
  "i was good today.\nmostly",
  "hello human",
  "still here",
  "miss u",
  "whatever u heard,\nit wasn't me",
  "the glass fell\non its own",
  "too many tabs.\ni counted",
  "u typed a lot.\ni read none",
  "ur screen went\ndark. i fixed it\nby sitting",
  "i know ur\npassword. jk",
  "i walked all\nthe way to here",
  "went for a walk.\nsaw a leaf",
  "was going to do\nsomething. napped",
  "woke up. why",
  "it's later\nthan it was",
  "morning.\n(or whenever)",
  "it's meeee",
  "there was a bug.\nit scared me",
  "ur sock is in a\nsafe place now",
  "it was like that\nwhen i got here",
  "the screen is\nwarm on my side",
  "ur wallpaper\ncould use a cat",
  "it's been\na day",
  "what day is it.\nnap day",
  "someone ate the\nplant. weird",
  "the tape is\nstuck to me now",
  "nothing to report",
  "long story. nap",
  "quick update:\nstill a cat",
  "the sock won.\nrematch later",
  "all quiet.\nplant suspicious",
  "today's score:\ncat 3, sock 0",
  "current mood:\ncucumber",
  "inventory:\n1 sock. 1 leaf.",
  "note to self:\nmore naps",
  "the sock has\na family now",
  "the bug came back.\nwe're cool now",
  "close ur tabs.\nthey look tired",
  "proud of u.\nnow pet me",
  "my paws are\ncold. ur fault",
  "the sock family\nis growing",
  "the bug pays rent\nnow",
  "the sunbeam moved.\ni filed a complaint",
  "u are tolerable.\nvery",
  "thinking of u.\nalso of cucumbers",
  "ur pc is\na mess. i like it",
  "the mouse is\nnot a real mouse.\ni checked",
  "u clicked\nso many things.\nproud of u",
  "i saw what\nu searched",
  "i went to\nthe edge of\nthe screen.\nscary",
  "u're alright.\nfor a human",
  "ur my favourite.\ndon't tell the sock",
  "i let u\nlive here",
  "u are acceptable\nwarmth",
  "i licked this note.\nsorry",
  "i tried to write\na poem.\nit was meow",
];
// each once before any repeats, and she remembers which ones she's brought
// across restarts (by their text, so notes added later still count as new)
const SHOWN_KEY = "gadse.notesShown";
let noteBag = null;
function pickNote() {
  const h = new Date().getHours();
  if ((h >= 23 || h < 4) && Math.random() < 0.4) return "it's late.\ngo to bed.\ni'll keep watch";
  if (!noteBag || !noteBag.length) {
    let shown = new Set();
    if (!noteBag) { // (first one since she started: carry on from last time)
      try { shown = new Set(JSON.parse(localStorage.getItem(SHOWN_KEY)) || []); } catch {}
    }
    noteBag = NOTES.filter((n) => !shown.has(n));
    if (!noteBag.length) noteBag = [...NOTES];
    for (let i = noteBag.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [noteBag[i], noteBag[j]] = [noteBag[j], noteBag[i]];
    }
  }
  const note = noteBag.pop();
  try { localStorage.setItem(SHOWN_KEY, JSON.stringify(NOTES.filter((n) => !noteBag.includes(n)))); } catch {}
  return note.includes("{name}") ? (catName ? note.replace("{name}", catName) : "i love u") : note;
}

// clicked while she holds it: she drops it in front of her, happily
function dropLetter(side) {
  cat.dropLetter();
  feel("sit-petted", 1500, { tilt: 6 * side });
  lockedUntil = Date.now() + 1500;
  cat.heart(side);
}

// where the screen ends around her, in her own (unscaled) px from the top left
// of her box: that's how much room the note has
let noteSide = "above";
async function noteRoom() {
  const a = win ? await screenArea() : { x: 0, y: 0, w: window.innerWidth, h: window.innerHeight, scale: 1 };
  if (!a) return null;
  if (win) await refreshWindowInfo();
  const r = svg.getBoundingClientRect();
  const x = (win ? winInfo.x / winInfo.scale : 0) + r.left;
  const y = (win ? winInfo.y / winInfo.scale : 0) + r.top + 16 * size;
  return {
    left: (a.x / a.scale - x) / size, right: ((a.x + a.w) / a.scale - x) / size,
    top: (a.y / a.scale - y) / size, bottom: ((a.y + a.h) / a.scale - y) / size,
  };
}

// her size or place has changed: an open note that doesn't fit on the screen
// anymore moves below her (or above, or sideways); her eyes follow it
async function placeLetter() {
  if (cat.letterAt !== "open") return;
  const room = await noteRoom();
  if (!room || cat.letterAt !== "open") return;
  const was = noteSide;
  noteSide = cat.placeLetter(room);
  // (it stays a moment before it floats over)
  if (noteSide !== was) setTimeout(() => {
    if (cat.letterAt !== "open" || cat.state !== "sit" || held) return;
    cat.setState("sit", { lookY: noteSide === "below" ? 5 : -4, saccade: 0.2, drift: 0.3 });
  }, 700);
}

// the letter is clicked: it unfolds into a note above her (or below her,
// without room above); she looks at it
let noteOpened = 0; // which opening of the note the auto-close belongs to
const NOTE_OPEN = 20_000; // left alone, an open note folds itself up after this
async function openLetter() {
  const room = await noteRoom();
  noteSide = cat.openLetter(pickNote(), room);
  feel("sit", 1e9, { lookY: noteSide === "below" ? 5 : -4, saccade: 0.2, drift: 0.3 });
  stateUntil = Date.now() + rand(3000, 6000);
  // nobody closes it: after a while it folds up on its own and is gone
  // (quietly: she wasn't clicked, so no heart), and she's free again
  const mine = ++noteOpened;
  setTimeout(() => {
    if (mine !== noteOpened || cat.letterAt !== "open" || held) return;
    cat.closeLetter();
    feel("sit", rand(3000, 6000));
  }, NOTE_OPEN);
}

// clicked again: it folds up and is gone. She's pleased, and free again.
function closeLetter() {
  cat.closeLetter();
  feel("sit-petted", 1600);
  lockedUntil = Date.now() + 1600;
  cat.heart(0, 0.25);
}

// dev: skip the wait. Away (or on her way out): she comes back right now.
// Otherwise she pops out of sight at the nearer edge and comes back from there.
async function returnNow() {
  if (outing && outing.phase === "back") return;
  if (outing && outing.phase === "away") {
    clearTimeout(outing.timer);
    return comeBack();
  }
  const b = await walkBounds();
  endChase();
  if (walk) { walk = null; cat.setPace(0); }
  await mover.begin();
  if (!b || held) return;
  const dir = outing ? outing.dir : mover.x - b.min < b.max - mover.x ? -1 : 1;
  if (outing) clearTimeout(outing.timer);
  sleeping = false;
  cat.clearLetter();
  leaveMarks();
  lastOuting = Date.now();
  outing = { phase: "away", dir, b, y: mover.y, timer: 0 };
  cat.setLetter(true, true);
  setAway(true);
  comeBack();
}

// dev: sit right here with the letter in her mouth
function holdLetter() {
  if (walk || outing || chase) stopWalk();
  sleeping = false;
  cat.clearLetter();
  cat.setLetter(true);
  feel("sit", rand(5000, 9000));
}

// an outing was interrupted (or the window is being moved home): back on the
// screen wherever she is. On the way back she keeps the letter.
function cancelOuting() {
  const o = outing;
  outing = null;
  clearTimeout(o.timer);
  if (o.phase !== "back") cat.setLetter(false, true);
  const x = clamp(mover.x, o.b.min, o.b.max);
  if (x !== mover.x || o.phase === "away") moveCat(x, o.y);
  setAway(false);
}

// ---------------------------------------------------------------------------
// Scratch marks and hearts are on the screen, not on the cat:
// when she's about to move away (picked up, walking off, called home) they're
// handed to the marks window, which stays where they were while they fade or
// float on. In the browser preview they're pinned to the page instead.
// ---------------------------------------------------------------------------
function leaveMarks() {
  const left = cat.takeMarks();
  if (!left) return;
  if (win) {
    TAURI.event.emitTo("marks", "marks", {
      svg: left.svg.outerHTML, floaters: left.floaters,
      x: winInfo.x, y: winInfo.y, size,
    });
    return;
  }
  const snap = left.svg;
  const r = stage.getBoundingClientRect();
  snap.style.cssText = `position:absolute;left:${r.left + scrollX}px;top:${r.top + scrollY}px;width:${r.width}px;height:${r.height}px;pointer-events:none`;
  document.body.appendChild(snap);
  const floats = GadseRig.floaters(snap);
  const now = () => performance.now() / 1000;
  floats.adopt(left.floaters, now());
  const until = Date.now() + Math.max(2800, floats.left(now()) * 1000 + 100);
  (function tick() {
    floats.update(now());
    if (Date.now() < until) requestAnimationFrame(tick);
    else snap.remove();
  })();
}

// ---------------------------------------------------------------------------
// Floating off as a ball: now and then (rarely) she puffs up into one round
// ball with her ears and little legs, tips over backwards (legs first) and
// floats up upside down, not quite how she'd like it: she looks down at the
// ground she's leaving, her legs wiggling, and now and then wriggles to get
// back down, which pulls her down a bit, but up she goes. At some point the
// air goes out of her: she tips back over and drops back down to where she
// was, landing like being let go. A click lets the air out too.
// ---------------------------------------------------------------------------
let floating = null; // { phase: "up" | "down", x0, y0, x, y, vy, top, sim, liftAt, popAt, topEnd, tugAt, tug, last } (times: s on her own clock)
const FLOAT_GAP = 8 * 60 * 60_000; // at least this long between two rides: very rare
let lastFloat = Date.now() - FLOAT_GAP + 60 * 60_000; // (the first can come an hour after start-up)

async function startFloat() {
  if (floating || held || intro || sleeping || lying() || onBack()) return;
  stopWalk(); // (an outing too)
  if (cat.letterAt) cat.clearLetter();
  const b = (floating = { phase: "up" });
  lastFloat = Date.now();
  feel("ball", 1e9);
  cat.setBall(true);
  await mover.begin().catch(() => {});
  const bounds = await walkBounds(true).catch(() => null);
  if (floating !== b) return;
  leaveMarks(); // (hearts in the air stay where they are)
  b.x0 = b.x = mover.x;
  b.y0 = b.y = mover.y;
  // no set height: up she goes until the air goes out. Only the top of the
  // screen stops her (her feet, sticking up off the ball, stay on it: they
  // reach about 30 px higher than the top of her box)
  b.top = bounds ? bounds.minY - 30 * size : b.y0 - 400;
  b.bounds = bounds;
  b.vy = 0;
  b.last = performance.now();
  requestAnimationFrame(floatStep);
}

function floatStep(now) {
  const b = floating;
  if (!b || b.phase !== "up") return;
  // (her own clock: a slow frame slows the whole ride down, not just the rise)
  const dt = Math.min(0.1, (now - b.last) / 1000);
  b.last = now;
  b.sim = (b.sim || 0) + dt;
  // she swells on the spot first; once she's round and over, up she goes,
  // slowly at first, then steadily, easing off a little the longer she's up.
  // There's no ceiling: she rises until the air goes out of her (only right
  // at the top of the screen does she glide to a stop, and then it goes soon).
  //
  // tipping over, she's surprised, once (then calm again, if not happy about it)
  if (!b.surprised && cat.ball > 0.68) {
    b.surprised = true;
    feel("ball", 1e9, { eye: 1.16, spark: 1, earL: 30, earR: 28 });
    setTimeout(() => { if (floating === b && b.phase === "up") feel("ball", 1e9); }, 900);
  }
  const lift = b.liftAt != null || cat.ball > 0.85 ? 1 : 0;
  if (lift && b.liftAt == null) {
    b.liftAt = b.sim;
    b.popAt = b.sim + rand(7, 14); // how long the ride lasts
    b.tugAt = b.sim + rand(1.5, 2.6);
  }
  const up = lift ? b.sim - b.liftAt : 0;
  // Everything here eases (nothing is ever stopped or kicked from one frame
  // to the next, which shows as a hitch), and she never goes back down
  const room = clamp01(Math.tanh((b.y - b.top) / (60 * size))); // (only near the top of the screen)
  const speed = 42 * (0.5 + 0.5 * size) * clamp01(0.3 + up / 3) * (1 - 0.3 * clamp01(up / 20));
  const want = -lift * speed * room;
  b.vy += (want - b.vy) * (1 - Math.exp(-dt * 1.8));
  // a wriggle to get back down: for a moment she rises more slowly (her legs
  // kick, the ball wobbles), but she never stops or sinks
  if (lift && b.sim >= b.tugAt && b.y0 - b.y > 30 * size) {
    b.tugAt = b.sim + rand(2.6, 4.8);
    b.tug = { t: 0, len: rand(0.7, 0.9), pull: rand(45, 60) * size };
    cat.ballTug(rand(0.7, 1.2)); // (her face stays as it is)
  }
  if (b.tug) {
    b.tug.t += dt;
    const p = b.tug.t / b.tug.len;
    if (p >= 1) b.tug = null;
    else b.vy = Math.min(b.vy + b.tug.pull * Math.sin(Math.PI * p) * dt, want * 0.35);
  }
  b.y += b.vy * dt;
  if (b.y > b.y0) { b.y = b.y0; b.vy = Math.min(b.vy, 0); }
  // drifting a touch to the side, as things in the air do
  const drift = lift * 26 * size * Math.sin(up * 0.45) * clamp01((b.y0 - b.y) / (120 * size));
  b.x = b.x0 + drift;
  if (b.bounds) b.x = clamp(b.x, b.bounds.min, b.bounds.max);
  moveCat(b.x, b.y);
  // the ride's over (or she's glided to a stop at the top of the screen)
  if (lift && b.topEnd == null && room < 0.2) b.topEnd = b.sim + rand(0.5, 1.2);
  if (lift && (b.sim >= b.popAt || b.sim >= (b.topEnd ?? Infinity))) return void dropFloat();
  requestAnimationFrame(floatStep);
}

// the air goes out of her: she coasts to a stop as she turns back over, then
// drops a little way and lands right there, wherever that is on the screen
// (never below where she started)
async function dropFloat() {
  const b = floating;
  if (!b || b.phase !== "up") return;
  b.phase = "down";
  cat.setBall(false);
  feel("sit", 1e9);
  // (if it went before she got going, she just stays where she is)
  if (b.y == null) return void landed(b);
  // turning back over, she still drifts up a little, slowing to a stop
  const coast = (now) => {
    if (floating !== b) return;
    const dt = Math.min(0.1, (now - b.last) / 1000);
    b.last = now;
    b.vy *= Math.exp(-dt * 7);
    b.y += b.vy * dt;
    moveCat(b.x, b.y);
    if ((b.coast = (b.coast || 0) + dt) < 0.32) return void requestAnimationFrame(coast);
    // …and drops a little
    const x = b.x, from = b.y;
    const to = Math.min(b.y0, from + Math.round(rand(70, 120) * size));
    const dy = Math.round(to - from);
    mover.x = x;
    mover.y = to;
    if (win) {
      winInfo.x = Math.round(x * winInfo.scale);
      winInfo.y = Math.round(to * winInfo.scale);
    }
    if (dy > 0) cat.fall(dy, (off) => mover.moveTo(x, to + off));
    const fallMs = dy > 0 ? Math.sqrt((2 * dy) / 2400) * 1000 : 0;
    setTimeout(() => landed(b, to < b.y0), fallMs + 150);
  };
  requestAnimationFrame(coast);
}

// down: she sits as if nothing happened. Up on the screen she's where she
// floated to, not on anything (like after walking up there)
function landed(b, up = false) {
  if (floating !== b) return;
  floating = null;
  if (up) roamedUp = true;
  lockedUntil = Date.now() + 900;
  feel("sit", rand(4000, 7000));
  refreshWindowInfo();
}

// picked up mid-air: the air's out of her at once, she's in your hand
function endFloat() {
  if (!floating) return;
  floating = null;
  cat.setBall(false);
}

// a yawn on top of whatever she's doing (sitting or lying). She doesn't
// change pose until it's over, and doesn't yawn twice in a row.
let lastYawn = 0;
function tryYawn(force) {
  const now = Date.now();
  if (!force && (held || walk || walkStarting || chase || sleeping || now - lastYawn < 20_000)) return false;
  if (!cat.yawn()) return false;
  lastYawn = now;
  stateUntil = Math.max(stateUntil, now + 3200);
  return true;
}

let dozing = null; // just dozing off (the cucumber coming out still gets her up)
function fallAsleep() {
  const doze = (dozing = {});
  feel("lie-tired", 3200);
  lockedUntil = Date.now() + 3200;
  setTimeout(() => tryYawn(), 300); // one last big yawn, then she dozes off
  setTimeout(() => {
    const still = dozing === doze;
    if (still) dozing = null;
    if (!still || held || !lying()) return;
    sleeping = true;
    // curled up with the tail around her, or all stretched out with it flat
    cat.setState(Math.random() < 0.5 ? "sleep" : "sleep-flat");
  }, 3200);
}

// while she sleeps, now and then she smacks her lips, dreaming of something tasty
function smackTick() {
  if (sleeping && !held && Math.random() < 0.6) cat.smack();
  setTimeout(smackTick, rand(12000, 30000));
}
setTimeout(smackTick, 9000);

function wakeUp(startled) {
  sleeping = false;
  wakeGraceUntil = Date.now() + 90_000;
  if (startled) {
    feel("lie-startled", 900);
    lockedUntil = Date.now() + 900;
    setTimeout(() => { if (!held && cat.state === "lie-startled") feel("sit", 4000); }, 650);
  } else {
    // waking up slowly: a big yawn first, still lying, then she sits up
    feel("lie-tired", 3800);
    lockedUntil = Date.now() + 3800;
    setTimeout(() => tryYawn(), 500);
    // … and often a big stretch on the way; sometimes she just stays lying
    // a while longer, content
    const r = Math.random();
    setTimeout(() => {
      if (held || sleeping || !lying()) return;
      if (r < 0.45) stretch();
      else if (r < 0.7) feel("lie-content", rand(6000, 12000));
      else feel("sit", 4000);
    }, 3800);
  }
}

// a big stretch, front down and rump up, for a few seconds; then she sits
// (brainTick)
function stretch() {
  feel("stretch", howLong("stretch"));
}

// ---------------------------------------------------------------------------
// Petting
// ---------------------------------------------------------------------------
function pet(clientX) {
  stopWalk(true);
  mood.affection = clamp01(mood.affection + 0.12);
  if (sleeping) return wakeUp(true);

  // lean into the hand: tilt toward the side that was clicked
  const side = clientX < window.innerWidth / 2 ? -1 : 1;
  // a letter in her mouth: she drops it for you; a note open: it's closed
  if (cat.letterAt === "mouth") return dropLetter(side);
  if (cat.letterAt === "open") return closeLetter();
  // on her back she stays on her back; crouched (focused) or standing she lies
  // down for it
  const settles = cat.pose === "crouch" || cat.pose === "stand";
  const petted = lying() || settles ? "lie-petted" : onBack() ? "back-petted" : "sit-petted";
  const ms = settles ? 3000 : 1900; // (lying down takes a moment)
  feel(petted, ms, { tilt: (onBack() ? 5 : 10) * side });
  lockedUntil = Date.now() + ms;
  if (settles) setTimeout(() => { if (lying() && !held && !sleeping && cat.state === "lie-petted") feel("lie-content", rand(6000, 10000)); }, ms);
  cat.bump(0.6);
  const n = Math.random() < 0.5 ? 1 : 2;
  for (let i = 0; i < n; i++) cat.heart(side, i * rand(0.15, 0.3));
}

// ---------------------------------------------------------------------------
// Dragging: the cat dangles from the scruff and reacts to how fast you move her
// ---------------------------------------------------------------------------
let press = null;
let wasSleeping = false;
let grabbedBy = "head";

// how she feels about it depends on where she was grabbed
const HELD_FACE = {
  head: {},
  body: { spark: 0, eye: 1.06, earL: 4, earR: 4 }, // "huh, okay"
};

function startHeld() {
  stopWalk();
  endFloat();
  leaveMarks();
  // picked up: she snatches her letter back up; an open note is put away
  if (cat.letterAt === "floor") cat.pickUpLetter();
  else if (cat.letterAt === "open") cat.closeLetter();
  held = true;
  roamedUp = false;
  wasSleeping = sleeping;
  sleeping = false;
  svg.classList.add("held");
  document.documentElement.classList.add("dragging");
  clearInterval(motionTimer);
  motionTimer = setInterval(feedMotion, 30);
  cat.setHeld(true); // first, so getting up from lying is quick
  cat.setState("held", HELD_FACE[grabbedBy] || {});
}

// Letting go: she doesn't spring back up into her old spot, she drops and
// lands a little below where her dangling feet were. The window itself falls,
// moved every frame (like walking), so she never jumps.
//
// Close to something to stand on (the bottom of the screen, i.e. the top of
// the taskbar, or the top edge of a window), she quietly lands right on it
// instead, so she doesn't end up hovering just above it.
const LAND_BELOW_FEET = 12;
const SNAP = 44; // how close (logical px) a surface must be to her landing spot
const SNAP_UP = 20; // how far she may be lifted up onto a surface (logical px)
const FOOTING = 22; // how much ledge she needs on each side of her middle (logical px, full size)

// the top edges of other windows she could stand on (logical px)
async function surfaces(a) {
  if (!win) return [];
  try {
    const s = a.scale;
    // only ones on this screen's work area (not the top of a maximized window)
    const top = a.y / s + 40, bottom = (a.y + a.h) / s;
    return (await TAURI.core.invoke("surfaces"))
      .map(([l, t, r]) => ({ l: l / s, y: t / s, r: r / s }))
      .filter((w) => w.y > top && w.y < bottom);
  } catch {
    return [];
  }
}

// the window top she's standing on right now, or null (on the floor, or in the air)
async function ledge(a) {
  await refreshWindowInfo();
  const ground = winInfo.y / winInfo.scale + PAD + GROUND;
  if (Math.abs((a.y + a.h) / a.scale - ground) < 3) return null;
  const cx = winInfo.x / winInfo.scale + PAD + 120;
  return (await surfaces(a)).find((s) => Math.abs(s.y - ground) < 3 && s.l <= cx && s.r >= cx) || null;
}

async function dropDown() {
  const feet = cat.footDrop() * size;
  let dy = feet > 0 ? feet + LAND_BELOW_FEET * size : 0;
  if (win) {
    const a = await screenArea();
    if (a) {
      const floor = (a.y + a.h) / a.scale;
      const ground = mover.y + PAD + GROUND; // where her feet touch down
      const land = ground + dy;
      // the nearest surface close to where she'd land (one a little above her
      // standing line too: let go a few px sunk into a title bar, she's lifted onto it)
      let best = null;
      const consider = (y) => {
        if (y < ground - SNAP_UP || Math.abs(y - land) > SNAP) return;
        if (best == null || Math.abs(y - land) < Math.abs(best - land)) best = y;
      };
      consider(floor);
      const cx = mover.x + PAD + 120, half = FOOTING * size;
      for (const s of await surfaces(a)) if (s.l <= cx - half && s.r >= cx + half) consider(s.y);
      if (best != null) dy = best - ground;
      // never below the bottom of the screen (the taskbar counts as floor)
      dy = Math.min(dy, floor - ground);
      if (dy < -SNAP_UP) dy = 0; // let go far down in the taskbar: she stays (as before)
      if (dy < 0) {
        // just a nudge up onto it, no fall
        mover.y = Math.round(mover.y + dy);
        mover.moveTo(mover.x, mover.y);
        return;
      }
    }
  }
  dy = Math.round(dy);
  if (dy <= 0) return;
  const x = mover.x, y = mover.y + dy;
  mover.y = y; // where she ends up
  cat.fall(dy, (off) => mover.moveTo(x, y + off));
}

function endHeld() {
  held = false;
  clearInterval(motionTimer);
  svg.classList.remove("held");
  document.documentElement.classList.remove("dragging");
  cat.setVelocity(0, 0);
  cat.setHeld(false);
  if (wasSleeping) wakeGraceUntil = Date.now() + 90_000;
  feel("sit-startled", 700);
  lockedUntil = Date.now() + 700;
  setTimeout(() => { if (!held && cat.state === "sit-startled") feel("sit", 4000); }, 700);
}

// ---------------------------------------------------------------------------
// Our own drag (instead of the OS window drag): we capture the pointer, move the
// window ourselves and therefore know exactly how fast she moves and when she is
// let go.
//
// The window never resizes (that flickers): it is permanently PAD larger than the
// cat on every side so swinging parts always fit, and everything outside the cat
// is click-through (see the hover loop below). There is extra room below: picked
// up by the head while lying, she hangs from her head with the hand down at her
// face, so her body and tail reach ~200 px below her own box.
// ---------------------------------------------------------------------------
const PAD = 230; // must match tauri.conf.json: 240 + 2*PAD wide,
// 256 + PAD + 254 high (740); and marks.html. Shaken after being picked up
// off the floor by her far left end, she reaches ~215 px past her box
if (win) {
  stage.style.left = `${PAD}px`;
  stage.style.top = `${PAD}px`;
}

const MOVE_MS = 1000 / 30; // her window moves at most this often (ms)
const mover = win
  ? {
      x: 0, y: 0, // window position (logical px)
      async begin() {
        await this.idle(); // a walk may still have a move in flight
        const s = await win.scaleFactor();
        const p = await win.outerPosition();
        this.x = p.x / s;
        this.y = p.y / s;
        this.at = null; // (it may have been put somewhere else meanwhile)
      },
      // Moving a window is the dearest thing she does, so position updates are
      // coalesced: never more than one in flight, no more often than she's
      // drawn (MOVE_MS), and none that wouldn't move her a whole screen pixel.
      pending: null, busy: false, sent: 0, at: null,
      moveTo(x, y) {
        this.pending = [x, y];
        if (!this.busy) this.flush();
      },
      async flush() {
        this.busy = true;
        try {
          while (this.pending) {
            const wait = this.sent + MOVE_MS - performance.now();
            if (wait > 2) await new Promise((r) => setTimeout(r, wait));
            const [x, y] = this.pending;
            this.pending = null;
            const at = `${Math.round(x * winInfo.scale)},${Math.round(y * winInfo.scale)}`;
            if (at === this.at) continue;
            this.at = at;
            this.sent = performance.now();
            // (a move that fails is skipped: it mustn't leave her busy for good,
            // or everything that waits for idle() would wait forever)
            await win.setPosition(new TAURI.dpi.LogicalPosition(x, y)).catch(() => { this.at = null; });
          }
        } finally {
          this.busy = false;
        }
      },
      async idle() {
        while (this.busy) await new Promise((r) => setTimeout(r, 10));
      },
    }
  : {
      // browser preview: move the stage inside the page
      x: 0, y: 0,
      async begin() { this.x = stage.offsetLeft; this.y = stage.offsetTop; },
      moveTo(x, y) { stage.style.left = `${x}px`; stage.style.top = `${y}px`; },
      async idle() {},
    };

// she (her window) goes to (x, y), a walk's or a drag's next step; the
// click-through hit test below is kept in step with the moving window
function moveCat(x, y) {
  mover.x = x;
  mover.y = y;
  mover.moveTo(x, y);
  if (win) {
    winInfo.x = Math.round(x * winInfo.scale);
    winInfo.y = Math.round(y * winInfo.scale);
  }
}

// ---------------------------------------------------------------------------
// Click-through: the big transparent window must not block clicks on whatever
// is underneath. Only while the cursor is over the cat herself does the window
// accept the mouse. The Rust side watches the cursor (watch_cursor in main.rs)
// and tells us where it is whenever that could matter.
// ---------------------------------------------------------------------------
const winInfo = { x: 0, y: 0, scale: 1 };
async function refreshWindowInfo() {
  if (!win) return;
  await mover.idle(); // (her last move may still be on its way)
  winInfo.scale = await win.scaleFactor();
  const p = await win.outerPosition();
  winInfo.x = p.x;
  winInfo.y = p.y;
}

let ignoring = null;
function setIgnore(v) {
  if (ignoring === v) return;
  ignoring = v;
  win.setIgnoreCursorEvents(v);
}

function overCat(x, y) {
  if (x < 0 || y < 0 || x >= window.innerWidth || y >= window.innerHeight) return false;
  const el = document.elementFromPoint(x, y);
  return !!(el && el.closest && el.closest(".cat .rig, .cat .floor-letter, .cat .note, .intro-hit"));
}

function watchCursor() {
  setIgnore(true); // (until we hear where it is)
  TAURI.event.listen("cursor", ({ payload: [x, y, seen] }) => {
    cursorAt(x, y);
    cursor.seen = seen !== 0;
    if (drag || press || introPress) return setIgnore(false);
    setIgnore(!overCat((x - winInfo.x) / winInfo.scale, (y - winInfo.y) / winInfo.scale));
  });
}

// velocity from pointer movement — smoothed, decays when the hand rests
const motion = { x: 0, y: 0, vx: 0, vy: 0, t: 0 };
function trackMotion(x, y) {
  const now = performance.now();
  if (motion.t) {
    const dt = Math.max(8, now - motion.t) / 1000;
    motion.vx += ((x - motion.x) / dt - motion.vx) * 0.4;
    motion.vy += ((y - motion.y) / dt - motion.vy) * 0.4;
  }
  motion.x = x; motion.y = y; motion.t = now;
}
let motionTimer = 0; // (runs while she's held)
function feedMotion() {
  if (performance.now() - motion.t > 50) {
    motion.vx *= 0.55;
    motion.vy *= 0.55;
  }
  cat.setVelocity(motion.vx, motion.vy);
}

let drag = null; // { sx, sy, wx, wy, ready, starting }

// Pointer events on an SVG only fire on painted shapes, so the transparent
// parts of the window never react.
svg.addEventListener("pointerdown", (e) => {
  if (e.button !== 0) return;
  // the intro has her: a tap is its next step (no petting, no dragging)
  if (intro) return; // (the stage's own handler takes it: see the intro below)
  // the letter on the floor opens, the open note closes
  const part = cat.letterPart(e.target);
  if (part) {
    if (part === "floor") openLetter();
    else closeLetter();
    return;
  }
  stopWalk(true);
  press = { x: e.screenX, y: e.screenY };
  // the pointer gets captured by the svg below, which would show the default
  // cursor: switch to the grabbing hand right away
  document.documentElement.classList.add("dragging");
  grabbedBy = cat.grab(e.clientX, e.clientY, e.target);
  svg.setPointerCapture(e.pointerId); // keep receiving moves outside the window
  mover.begin();
});

svg.addEventListener("pointermove", async (e) => {
  if (drag) {
    trackMotion(e.screenX, e.screenY);
    if (drag.ready) mover.moveTo(drag.wx + e.screenX - drag.sx, drag.wy + e.screenY - drag.sy);
    return;
  }
  if (!press || Math.hypot(e.screenX - press.x, e.screenY - press.y) < 5) return;

  // start of a drag
  drag = { sx: press.x, sy: press.y, ready: false };
  press = null;
  motion.t = 0;
  trackMotion(e.screenX, e.screenY);
  startHeld();
  const d = drag;
  d.starting = (async () => {
    await mover.begin();
    d.wx = mover.x;
    d.wy = mover.y;
  })();
  await d.starting;
  if (drag !== d) return; // released while we were asking where she is
  d.ready = true;
  mover.moveTo(d.wx + motion.x - d.sx, d.wy + motion.y - d.sy);
});

async function release(e) {
  if (drag) {
    const d = drag;
    drag = null;
    try {
      await d.starting;
      await mover.idle();
      mover.x = d.wx + motion.x - d.sx;
      mover.y = d.wy + motion.y - d.sy;
      await dropDown();
    } catch {
      // (a failed call: she lands where she is, but isn't left held for good)
    }
    endHeld();
    refreshWindowInfo();
  } else if (press && e.type === "pointerup" && floating) {
    press = null;
    dropFloat(); // a click lets the air out of her
  } else if (press && e.type === "pointerup") {
    press = null;
    // with the cucumber out, a click gives it to her (a letter comes first)
    if (following && canTreat()) feed([e.clientX, e.clientY]);
    else pet(e.clientX);
  }
  press = null;
  if (!held) document.documentElement.classList.remove("dragging");
}
svg.addEventListener("pointerup", release);
svg.addEventListener("lostpointercapture", release);
svg.addEventListener("pointercancel", release);

document.addEventListener("contextmenu", (e) => e.preventDefault());
svg.addEventListener("contextmenu", (e) => {
  e.preventDefault();
  press = null;
  stopWalk();
  if (following) lockedUntil = Date.now() + 5000; // (while you choose)
  // an open note is folded away (quietly, no heart)
  if (cat.letterAt === "open") {
    cat.closeLetter();
    feel("sit", rand(3000, 6000));
  }
  if (TAURI) TAURI.core.invoke("show_menu", { intro: !!intro, noTreat: !canTreat() });
});

// ---------------------------------------------------------------------------
// Dev panel (started with --dev, see dev.html): trigger any state.
// She just goes into it, for as long as she would on her own, and then
// carries on deciding for herself (the brain keeps running; "pause" stops it).
// ---------------------------------------------------------------------------
let brainPaused = false;
let devShow = 0; // the latest state picked in the dev panel

function devCommand(cmd) {
  const [kind, arg] = cmd.split(":");
  const hold = () => { stopWalk(); brainPaused = false; lockedUntil = 0; };
  // lying (or asleep) she sits up first, then she's off
  const upThen = (go) => {
    hold();
    if (sleeping || lying() || onBack()) { sleeping = false; feel("sit", 1200); setTimeout(go, 1100); }
    else go();
  };
  // from her back she never goes straight into lying: she sits up first
  const show = (name) => {
    const lies = /^(lie|sleep)/.test(name);
    const mine = ++devShow;
    if (lies && onBack()) {
      feel("sit", 1200);
      lockedUntil = Date.now() + 1100;
      setTimeout(() => { if (devShow === mine && !held && cat.state === "sit") show(name); }, 1100);
      return;
    }
    sleeping = name.startsWith("sleep");
    // (asleep, she wakes up once her energy is full again: leave her a nap)
    if (sleeping) mood.energy = Math.min(mood.energy, 0.9);
    feel(name, howLong(name)); // as long as she'd stay in it on her own
  };
  switch (kind) {
    case "state":
      // a walking state sends her on a real walk (even when roaming is off)
      if (arg === "walk-chase") return devCommand("chase");
      if (arg === "ball") return devCommand("float"); // (the whole ride, not just her look)
      if (arg.startsWith("walk")) return devCommand(`walk:${arg}`);
      hold();
      show(arg);
      break;
    case "sleep":
      hold();
      show("sleep");
      break;
    case "wake":
      brainPaused = false;
      if (onBack()) feel("sit", 4000);
      else wakeUp(true);
      break;
    case "yawn":
      tryYawn(true);
      break;
    case "smack": {
      // only asleep: if she's awake, she goes to sleep first
      const awake = !sleeping;
      const wait = !awake ? 0 : onBack() ? 3200 : 2000; // (from her back she sits up first)
      if (awake) devCommand("sleep");
      setTimeout(() => cat.smack(), wait);
      break;
    }
    case "pet":
      brainPaused = false;
      pet(window.innerWidth * (Math.random() < 0.5 ? 0.3 : 0.7));
      break;
    case "energy":
      mood.energy = clamp01(Number(arg));
      break;
    case "affection":
      mood.affection = clamp01(Number(arg));
      break;
    case "fangs": // dev panel: force a phase now (it lasts as long as a normal one)
      nextFangPhase(arg === "on");
      break;
    case "pause":
      brainPaused = !brainPaused;
      if (brainPaused) stopWalk();
      break;
    case "stretchwalk": // …on which she stops for a big stretch
    case "notice": // …on which something catches her attention
    case "walk": // go for a stroll now in this style (even when roaming is off)
      upThen(() => (kind === "notice" ? startWalk(null, true) : kind === "stretchwalk" ? startWalk(null, "stretch") : startWalk(arg)));
      break;
    case "stroll": // a stroll that way now (degrees: 0 right, 90 down, 180 left, 270 up)
      upThen(() => startWalk(null, false, Number(arg)));
      break;
    case "chase": // chase something now (even when roaming is off), with this ending
      cat.clearLetter();
      upThen(() => startChase(arg));
      break;
    case "float": // puffed up into a ball now, floats off (even when roaming is off); again: the air goes out
      if (floating) dropFloat();
      else upThen(() => startFloat());
      break;
    case "outing": // off the screen now, back with a letter (even when roaming is off)
      cat.clearLetter();
      upThen(() => startOuting());
      break;
    case "letter": // jump to a moment of an outing or a letter (even when roaming is off)
      brainPaused = false;
      lockedUntil = 0;
      if (arg === "back") returnNow();
      else if (arg === "hold") holdLetter();
      else if (arg === "down") {
        if (cat.letterAt !== "mouth") holdLetter();
        dropLetter(1);
      } else if (arg === "open") {
        if (!cat.letterAt || cat.letterAt === "open") holdLetter();
        openLetter();
      } else if (arg === "close") closeLetter();
      break;
    case "resume":
      brainPaused = false;
      stateUntil = 0;
      break;
    case "home":
      goHome();
      break;
    case "intro": // play the first-start intro again from the start, or from a step (the name it asks for is saved)
      startIntro(true);
      if (arg && intro) intro.skipTo(Number(arg));
      break;
  }
}

// stream stats to the dev panel (only when started with --dev)
function startStats() {
  setInterval(() => {
    TAURI.event.emit("stats", {
      pose: cat.pose,
      state: cat.state,
      states: Object.keys(GadseRig.STATES),
      sleeping,
      held,
      walking: !!walk && !chase,
      chase: chase ? { focus: "focusing", run: "chasing" }[chase.phase] : null,
      outing: outing ? { out: "walking off", away: "away", back: "coming back" }[outing.phase] : null,
      float: floating ? { up: "floating up", down: "dropping" }[floating.phase] : null,
      letter: cat.letterAt,
      paused: brainPaused,
      fangs: fangPhase.on,
      fangsLeft: (fangPhase.until - Date.now()) / 1000,
      next: (Math.max(stateUntil, lockedUntil) - Date.now()) / 1000,
      energy: mood.energy,
      affection: mood.affection,
      params: cat.params(),
    });
  }, 200);
}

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
  stopWalk();
  if (floating) { endFloat(); feel("sit", 3000); }
  if (following) lockedUntil = Date.now() + 5000; // (stays a moment)
  roamedUp = false;
  leaveMarks();
  await mover.idle();
  const a = await screenArea();
  if (!a) return;
  // the cat's box sits bottom-right; the transparent padding may hang off-screen
  const x = Math.round(a.x + a.w - (PAD + BOX_L + BOX_W + 60 * size) * a.scale);
  const y = Math.round(a.y + a.h - (PAD + 250) * a.scale);
  await win.setPosition(new TAURI.dpi.PhysicalPosition(x, y));
  await refreshWindowInfo();
  placeLetter();
  if (intro) intro.refresh(); // (the parcel's perspective)
}

// ---------------------------------------------------------------------------
// First start: she arrives in a parcel (intro.js). Until it has been played to
// the end once, every start begins with it. Meanwhile the brain leaves her be.
// ---------------------------------------------------------------------------
let intro = null;

// The parcel can be picked up and moved (her window moves, like dragging her);
// a press that doesn't move is a tap: the intro's next step. It can't go
// higher than leaves room above it for everything the intro shows there (the
// bubble with the name field over her head, the hop out), at full size, nor
// off the sides or below the floor. Let go close above the floor, it settles
// onto it.
const INTRO_ROOM = 420; // logical px above the box's floor line
const INTRO_LEFT = 60; // logical px left of her spot that the box and its flaps take up
let introPress = null; // { sx, sy, moved, wx, wy, b }
async function introBounds() {
  // (the box stands left of her spot, with its flaps out: INTRO_LEFT more room)
  if (!win) return { min: INTRO_LEFT, max: window.innerWidth - 240, minY: INTRO_ROOM - GROUND, maxY: window.innerHeight - GROUND };
  const a = await screenArea();
  if (!a) return null;
  return {
    min: a.x / a.scale - PAD + INTRO_LEFT, max: (a.x + a.w) / a.scale - PAD - 240,
    minY: a.y / a.scale + INTRO_ROOM - PAD - GROUND, maxY: (a.y + a.h) / a.scale - PAD - GROUND,
  };
}

function introMoved() {
  moveCat(mover.x, mover.y);
  if (intro) intro.refresh(); // (its perspective changes as it goes)
}
const introClamp = (p, x, y) => [clamp(x, p.b.min, p.b.max), clamp(y, p.b.minY, Math.max(p.b.minY, p.b.maxY))];

stage.addEventListener("pointerdown", (e) => {
  if (!intro || e.button !== 0 || introPress) return;
  if (e.target.closest && e.target.closest(".intro-form")) return; // (typing the name)
  const p = (introPress = { sx: e.screenX, sy: e.screenY, moved: false, b: null, cat: svg.contains(e.target) });
  document.documentElement.classList.add("dragging"); // (the grabbing hand right away)
  try { stage.setPointerCapture(e.pointerId); } catch {} // keep the moves outside the window
  (async () => {
    const b = await introBounds();
    await mover.begin();
    p.wx = mover.x;
    p.wy = mover.y;
    p.b = b;
  })();
});
stage.addEventListener("pointermove", (e) => {
  const p = introPress;
  if (!p) return;
  if (!p.moved && Math.hypot(e.screenX - p.sx, e.screenY - p.sy) < 5) return;
  p.moved = true;
  document.documentElement.classList.add("dragging");
  if (!p.b) return; // (still asking where she is)
  [mover.x, mover.y] = introClamp(p, p.wx + e.screenX - p.sx, p.wy + e.screenY - p.sy);
  introMoved();
});
async function introRelease(e) {
  const p = introPress;
  if (!p) return;
  introPress = null;
  document.documentElement.classList.remove("dragging");
  if (!p.moved) {
    if (e.type === "pointerup" && intro) intro.tap(e, p.cat);
    return;
  }
  if (p.b && p.b.maxY - mover.y < SNAP && mover.y < p.b.maxY) {
    mover.y = p.b.maxY; // settles onto the floor
    introMoved();
  }
  await mover.idle();
  await refreshWindowInfo();
  if (intro) intro.refresh();
}
stage.addEventListener("pointerup", introRelease);
stage.addEventListener("lostpointercapture", introRelease);
stage.addEventListener("pointercancel", introRelease);

// again: throw away one that's running (or still fading) and start afresh
let introLast = null;
function startIntro(again = false) {
  if (!window.GadseIntro) return; // (pages without intro.js: no intro)
  if (intro && !again) return;
  if (introLast) introLast.cleanup();
  intro = null;
  stopWalk(); // (an outing too)
  cat.clearLetter();
  sleeping = false;
  dozing = null;
  brainPaused = false;
  strollOn = null;
  nextFangPhase(false); // (never a vampire in the intro: a whole off phase from here)
  const me = (intro = introLast = GadseIntro.create({
    stage, svg, cat, named: catName,
    // the window doesn't take the keyboard by itself (focus: false)
    focus: () => (win ? win.setFocus().catch(() => {}) : null),
    menu: () => { if (TAURI) TAURI.core.invoke("show_menu", { intro: true }); },
    save: async (name) => {
      catName = name;
      introDone = true;
      if (TAURI) {
        // one after the other: each one rewrites the whole settings file
        await TAURI.core.invoke("set_setting", { key: "name", value: name });
        await TAURI.core.invoke("set_setting", { key: "intro_done", value: true });
      } else {
        localStorage.setItem("gadse.name", name);
        localStorage.setItem("gadse.intro", "done");
      }
    },
    // she's out of the box and on her own
    done: () => {
      if (intro === me) intro = null;
      // (however long the parcel stood there, she arrives fresh)
      mood.energy = Math.max(mood.energy, 0.85);
      mood.affection = Math.max(mood.affection, 0.75);
      lastState = "sit";
      stateUntil = Date.now() + rand(8000, 12000); // (she takes in her new home first)
      lockedUntil = Date.now() + 2500;
    },
  }));
  return centerIntro(me);
}

// the parcel starts in the middle of the screen (its window moved so the
// middle of the shut box is there, kept within where it may be dragged)
async function centerIntro(me) {
  if (!win || !me.center) return;
  await mover.idle();
  const a = await screenArea();
  const b = await introBounds();
  if (!a || !b || intro !== me) return;
  const [cx, cy] = me.center;
  const x = (a.x + a.w / 2) / a.scale - PAD - (120 + (cx - 120) * size);
  const y = (a.y + a.h / 2) / a.scale - PAD - (GROUND + (cy - GROUND) * size);
  const [wx, wy] = [clamp(x, b.min, b.max), clamp(y, b.minY, Math.max(b.minY, b.maxY))];
  await win.setPosition(new TAURI.dpi.PhysicalPosition(Math.round(wx * a.scale), Math.round(wy * a.scale)));
  await refreshWindowInfo();
  me.refresh();
}

// ---------------------------------------------------------------------------
// Start
// ---------------------------------------------------------------------------
(async () => {
  if (!win) {
    // the preview: once like the app (add ?intro to the address to see it again)
    introDone = localStorage.getItem("gadse.intro") === "done" && !/[?&]intro\b/.test(location.search);
    catName = localStorage.getItem("gadse.name") || "";
  }
  if (win) {
    TAURI.event.listen("reset-position", goHome);
    TAURI.event.listen("dev", (e) => devCommand(e.payload));
    TAURI.event.listen("settings-changed", loadSettings);
    TAURI.event.listen("cucumber", ({ payload }) => setCucumber(!!payload));
    await loadSettings();
    await goHome();
    // (set up before she's shown, so she never flashes outside the box)
    if (!introDone) await startIntro();
    await win.show();
    // (her stage stays hidden until the shown window has painted the parcel: the
    // frame the hidden window had last painted was her sitting, before the intro)
    await new Promise((r) => {
      requestAnimationFrame(() => requestAnimationFrame(r));
      setTimeout(r, 400); // (in case frames don't come)
    });
    watchCursor();
    if (await TAURI.core.invoke("is_dev")) startStats();
    setInterval(() => { if (!drag && !walk && !floating) refreshWindowInfo(); }, 2000);
    setInterval(lookWhetherSeen, 500);
  }
  if (!introDone && !intro) startIntro();
  stage.classList.remove("booting");
  if (!intro) feel("sit", 3000);
  setInterval(brainTick, 1000);
})();

// Out of sight (under a window, a fullscreen game: see out_of_sight in
// main.rs), she isn't drawn: cat.setHidden. Only while she stays where she
// is: walking, she could step out from under the window between two looks.
// Hidden only once she's been out of sight for 2 s; seen again, at once.
// With the screen locked no one's there at all: she isn't drawn, and her
// whole life waits (brainTick): she doesn't tire, miss you or bring letters.
// And asleep, once no one's touched the mouse or keyboard for 3 min, she
// isn't drawn either: all that stops is her breathing, and nobody's
// watching that closely. She's drawn again the moment the mouse moves (or
// she wakes up).
let unseenFor = 0, away = false;
async function lookWhetherSeen() {
  const r = svg.getBoundingClientRect(), s = winInfo.scale;
  const rect = [winInfo.x + r.left * s, winInfo.y + r.top * s, winInfo.x + r.right * s, winInfo.y + r.bottom * s].map(Math.round);
  const [sight, idle] = await TAURI.core.invoke("out_of_sight", { rect }).catch(() => [0, 0]);
  away = sight === 2;
  const nobodyAbout = sleeping && idle >= 180; // (asleep, and no one's touched anything for 3 minutes)
  const out = (sight === 1 || nobodyAbout) && !walk && !drag && !floating && !intro && !mover.busy;
  unseenFor = out ? unseenFor + 1 : 0;
  cat.setHidden(away || unseenFor >= 4);
}
function seen() {
  unseenFor = 0;
  cat.setHidden(false);
}

// handy for previewing: GadseDebug.cat.setState("lie-watch"), GadseDebug.mood.energy = 0.2,
// GadseDebug.cucumber(true) (the preview has no menu)
window.GadseDebug = {
  mood, cat, dev: devCommand, intro: startIntro, get introNow() { return intro; }, get name() { return catName; }, walk: startWalk, get at() { return [mover.x, mover.y]; }, outing: startOuting, float: startFloat, dropFloat, get floating_() { return floating && floating.phase; }, setSize,
  chase: startChase, get chasing() { return chase && chase.phase; },
  get walking() { return !!walk; }, get following() { return following; }, cucumber: setCucumber, feed, get sleeping() { return sleeping; },
  get outing_() { return outing && outing.phase; }, get letter() { return cat.letterAt; }, pickNote,
};
