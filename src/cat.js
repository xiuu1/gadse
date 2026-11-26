// Gadse – the rigged cat.
//
// The cat is a small puppet: body, head, ears, eyes and a procedural tail are
// separate SVG parts drawn as one fuzzy black silhouette. Every emotion is a set
// of target parameters (head tilt, ear angles, eye size/shape, lids, gaze, tail
// curl/rhythm, breathing...). Each frame the current values ease toward the
// targets, so the cat glides between moods instead of switching. Springs add
// physics on top (dangling when picked up, tail lag, landing squash).
//
// API: const cat = GadseRig.create(container, { pose, emotion })
//   cat.setPose("sit" | "loaf"), cat.setEmotion(name, overrides?)
//   cat.setHeld(bool), cat.setVelocity(vx, vy)   (px/s while held)
//   cat.blink(), cat.twitchEar(), cat.bump(), cat.anchor()
(function () {
  const DEG = Math.PI / 180;
  let uid = 0;

  // ---------------------------------------------------------------------------
  // Emotions: overrides on top of BASE. Values ease smoothly.
  // ---------------------------------------------------------------------------
  const BASE = {
    tilt: 0, // head tilt (deg)
    wiggle: 0, // playful head bobbing
    hx: 0, hy: 0, // head offset (px)
    earL: 0, earR: 0, // ear angle (deg, + = outward/droopy, - = forward)
    eye: 1, // eye size
    eyeY: 0, // eyes moved down (px)
    eyeGap: 0, // eyes moved apart (+) / together (-)
    rough: 1, // how hand-drawn / irregular the rings are
    turn: 0, // head turn (-1 … 1), gives depth: eyes slide, far eye narrows
    lookX: 0, lookY: 0, // gaze (px)
    lid: 0, // upper lid (0 open … 1 shut)
    slant: 0, // lid slant (deg, + = sad outer corners down)
    happy: 0, closed: 0, // ^ ^ and ︶ ︶ eye shapes
    spark: 0, brow: 0, blush: 0, // little accents
    purr: 0, // vibration
    tailCurl: 0, tailAmp: 4, tailSpeed: 1, tailBase: 0,
    breathe: 1, breatheSpeed: 1,
    drift: 1, // idle head drift
    blinkEvery: 4.5, // average seconds between blinks
    saccade: 1, // how much the eyes wander on their own
  };

  const EMOTIONS = {
    neutral: {},
    stare: { eye: 0.64, eyeY: 7, eyeGap: -7, rough: 0.25, hy: 1, earL: 4, earR: 3, tailAmp: 0.4, tailSpeed: 0.25, drift: 0, blinkEvery: 20, saccade: 0, breathe: 0.6 },
    playful: { eye: 1.1, rough: 1.3, earL: -9, earR: -8, wiggle: 1, brow: 1, tailAmp: 12, tailSpeed: 3.2, tailCurl: -2, blinkEvery: 3, saccade: 2.2 },
    tired: { lid: 0.52, eyeY: 2, hy: 5, tilt: 4, earL: 18, earR: 13, tailAmp: 1.5, tailSpeed: 0.45, tailCurl: -4, breathe: 1.5, breatheSpeed: 0.6, drift: 0.5, blinkEvery: 2.6, saccade: 0.4 },
    sad: { eye: 0.86, eyeY: 3, lid: 0.34, slant: 24, hy: 7, tilt: -6, turn: 0.15, lookY: 4, earL: 40, earR: 34, tailAmp: 1, tailSpeed: 0.35, tailCurl: -8, breatheSpeed: 0.7, drift: 0.35, blinkEvery: 5, saccade: 0.3 },
    happy: { happy: 1, blush: 1, earL: 9, earR: 9, purr: 1, tailAmp: 7, tailSpeed: 2, tailCurl: 2, drift: 0.4, saccade: 0 },
    startled: { eye: 1.2, rough: 0.6, spark: 1, earL: -10, earR: -10, tailAmp: 0, drift: 0, blinkEvery: 30, saccade: 0 },
    held: { eye: 1.16, rough: 0.7, spark: 1, drift: 0, blinkEvery: 20, saccade: 0, tailAmp: 1.5, tailSpeed: 0.8, tailBase: -86, tailCurl: -9, earL: 10, earR: 10 },
    sleep: { closed: 1, earL: 12, earR: 10, hy: 2, breathe: 2.2, breatheSpeed: 0.5, drift: 0.15, tailAmp: 0.6, tailSpeed: 0.25, tailBase: -110, tailCurl: -6.5, blinkEvery: 999, saccade: 0 },
  };

  // parameters that should change quickly (rate per second; default 3.2)
  const FAST = { happy: 16, closed: 9, spark: 14, brow: 10, eye: 7, blush: 8, lid: 6, purr: 10 };

  // ---------------------------------------------------------------------------
  // Pose geometry
  // ---------------------------------------------------------------------------
  const POSES = {
    // Wide round head on a long bean of a body, thick tail on the side.
    sit: {
      origin: [120, 0],
      pivotX: 120,
      neck: [0, 130],
      headCenter: [0, -36],
      scruff: [0, 54],
      skull: "M-60 6 C -62 -24, -38 -42, -2 -42 C 34 -43, 60 -24, 58 4 C 57 30, 34 42, 0 42 C -34 42, -58 32, -60 6 Z",
      ears: [
        { d: "M-55 -16 C -55 -40, -52 -58, -44 -77 C -35 -63, -27 -50, -19 -38 Z", pivot: [-40, -30] },
        { d: "M54 -17 C 55 -41, 51 -57, 42 -75 C 34 -61, 26 -49, 18 -39 Z", pivot: [38, -31] },
      ],
      eyes: [{ x: -36, y: 4, r: 19.5 }, { x: 38, y: 2, r: 21 }],
      ticks: [[-66, 20], [68, 17]],
      brow: [-62, -18],
      body: "M-21 124 C -23 160, -30 196, -30 216 C -30 230, -16 231, 1 231 C 17 231, 30 229, 29 214 C 28 194, 22 160, 20 124 Z",
      bodyTop: 124,
      tail: { base: [-20, 222], angle: 182, curl: 11, n: 10, len: 9.5, width: 23, tip: 12.5 },
      hearts: [120, 26],
      tiltScale: 1, depth: 1,
      shadow: [120, 48],
    },
    // One low mound: the face sits low at the front, a small ear notch,
    // the tail rising straight out of the top.
    loaf: {
      origin: [0, 0],
      pivotX: 120,
      neck: [180, 205],
      headCenter: [0, 0],
      scruff: [120, 140],
      skull: null,
      ears: [
        { d: "M14 -42 C 17 -50, 21 -56, 25 -61 C 29 -52, 32 -44, 34 -33 Z", pivot: [24, -42] },
      ],
      eyes: [{ x: -20, y: 2, r: 13 }, { x: 16, y: 1, r: 14 }],
      ticks: [[-44, 14], [44, 2]],
      brow: [-38, -12],
      body: "M30 231 C 14 231, 10 214, 22 200 C 34 184, 52 160, 78 142 C 96 130, 120 126, 142 132 C 166 138, 190 150, 206 164 C 222 178, 228 204, 222 222 C 219 229, 212 231, 204 231 Z",
      bodyTop: 130,
      tail: { base: [104, 134], angle: 254, curl: 4.2, n: 8, len: 9.5, width: 23, tip: 12.5 },
      hearts: [176, 130],
      tiltScale: 0.25, depth: 0.6,
      shadow: [120, 100],
    },
  };

  // ---------------------------------------------------------------------------
  // helpers
  // ---------------------------------------------------------------------------
  const NS = "http://www.w3.org/2000/svg";
  function el(tag, attrs = {}, parent) {
    const e = document.createElementNS(NS, tag);
    for (const k in attrs) e.setAttribute(k, attrs[k]);
    if (parent) parent.appendChild(e);
    return e;
  }
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const rand = (a, b) => a + Math.random() * (b - a);
  const f2 = (v) => v.toFixed(2);
  function spring(s, target, k, d, dt) {
    const a = k * (target - s.x) - d * s.v;
    s.v += a * dt;
    s.x += s.v * dt;
  }

  // open smooth path through points (quadratic midpoints)
  function smoothPath(pts) {
    let d = `M${f2(pts[0][0])} ${f2(pts[0][1])}`;
    for (let i = 1; i < pts.length - 1; i++) {
      const mx = (pts[i][0] + pts[i + 1][0]) / 2;
      const my = (pts[i][1] + pts[i + 1][1]) / 2;
      d += ` Q${f2(pts[i][0])} ${f2(pts[i][1])} ${f2(mx)} ${f2(my)}`;
    }
    const l = pts[pts.length - 1];
    return d + ` L${f2(l[0])} ${f2(l[1])}`;
  }

  // closed, slightly irregular hand-drawn ring
  function ringPath(r, seed, rough, t) {
    const n = 24;
    const pts = [];
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      const k =
        1 +
        rough *
          (0.05 * Math.sin(2 * a + seed) +
            0.03 * Math.sin(3 * a + seed * 1.7 + t * 0.5) +
            0.018 * Math.sin(5 * a + seed * 2.3 - t * 0.3));
      pts.push([Math.cos(a) * r * k, Math.sin(a) * r * k]);
    }
    const mid = (p, q) => [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
    const m0 = mid(pts[n - 1], pts[0]);
    let d = `M${f2(m0[0])} ${f2(m0[1])}`;
    for (let i = 0; i < n; i++) {
      const m = mid(pts[i], pts[(i + 1) % n]);
      d += ` Q${f2(pts[i][0])} ${f2(pts[i][1])} ${f2(m[0])} ${f2(m[1])}`;
    }
    return d + " Z";
  }

  // ---------------------------------------------------------------------------
  // building
  // ---------------------------------------------------------------------------
  function buildDefs(svg, id) {
    const defs = el("defs", {}, svg);
    defs.innerHTML = `
      <filter id="fur${id}" x="-20%" y="-20%" width="140%" height="140%">
        <feTurbulence type="fractalNoise" baseFrequency="0.028" numOctaves="2" seed="4" result="wob" />
        <feDisplacementMap in="SourceGraphic" in2="wob" scale="5" xChannelSelector="R" yChannelSelector="G" result="w" />
        <feTurbulence class="boil" type="fractalNoise" baseFrequency="0.9" numOctaves="2" seed="1" result="grain" />
        <feDisplacementMap in="w" in2="grain" scale="3.2" xChannelSelector="R" yChannelSelector="G" />
      </filter>
      <filter id="chalk${id}" x="-30%" y="-30%" width="160%" height="160%">
        <feTurbulence class="boil" type="fractalNoise" baseFrequency="0.7" numOctaves="2" seed="2" result="n" />
        <feDisplacementMap in="SourceGraphic" in2="n" scale="3" xChannelSelector="R" yChannelSelector="G" result="d" />
        <feGaussianBlur in="d" stdDeviation="0.45" />
      </filter>
      <filter id="soft${id}" x="-30%" y="-300%" width="160%" height="700%">
        <feGaussianBlur stdDeviation="3.5" />
      </filter>`;
    return defs;
  }

  function buildEye(parent, defs, e, key, side) {
    const clipId = `eclip${key}`;
    const cp = el("clipPath", { id: clipId }, defs);
    el("circle", { cx: 0, cy: 0, r: e.r * 1.2 + 4 }, cp);

    const g = el("g", { class: "eye" }, parent);
    const open = el("g", {}, g);
    const outer = el("path", { class: "ring-outer" }, open);
    const lid = el("rect", { class: "lid", x: -e.r * 1.4 - 8, y: -e.r * 1.25 - 6, width: e.r * 2.8 + 16, height: 0, "clip-path": `url(#${clipId})` }, open);
    const happy = el("path", { class: "line", d: `M${-e.r * 0.82} ${e.r * 0.28} Q0 ${-e.r * 0.95} ${e.r * 0.82} ${e.r * 0.28}` }, g);
    const closed = el("path", { class: "line", d: `M${-e.r * 0.85} ${-1} Q0 ${e.r * 0.62} ${e.r * 0.85} ${-1}` }, g);
    // surprise marks radiate from the outer top of each eye
    const spark = el("g", { class: "spark" }, g);
    const angles = side < 0 ? [-128, -152] : [-52, -28];
    for (const a of angles) {
      const c = Math.cos(a * DEG), s = Math.sin(a * DEG);
      el("path", { d: `M${f2(c * (e.r + 7))} ${f2(s * (e.r + 7))} L${f2(c * (e.r + 14))} ${f2(s * (e.r + 14))}` }, spark);
    }
    return { g, open, outer, lid, happy, closed, spark, seed: rand(0, 6.28), side, ...e };
  }

  function buildRig(scene, defs, poseName, id) {
    const P = POSES[poseName];
    const root = el("g", { class: `rig rig-${poseName}` }, scene);

    const dangle = el("g", {}, root);
    const bodySil = el("g", { class: "sil", filter: `url(#fur${id})` }, dangle);
    const tail = el("path", { class: "tail" }, bodySil);
    const tailTip = el("circle", { class: "tail-tip", r: P.tail.tip }, bodySil);
    const body = el("path", { class: "body", d: P.body }, bodySil);

    const head = el("g", { class: "head" }, dangle);
    const headSil = el("g", { class: "sil", filter: `url(#fur${id})` }, head);
    const earGroup = el("g", {}, headSil);
    const ears = P.ears.map((ear) => {
      const g = el("g", {}, earGroup);
      el("path", { d: ear.d }, g);
      return { g, pivot: ear.pivot };
    });
    if (P.skull) el("path", { d: P.skull }, headSil);

    const face = el("g", { class: "face", filter: `url(#chalk${id})` }, head);
    const eyes = P.eyes.map((e, i) => buildEye(face, defs, e, `${id}${poseName}${i}`, i === 0 ? -1 : 1));

    const ticks = el("g", { class: "ticks" }, face);
    const [tl, tr] = P.ticks;
    ticks.innerHTML = `
      <path d="M${tl[0]} ${tl[1]} l-9 -1" /><path d="M${tl[0] + 1} ${tl[1] + 6} l-9 2" />
      <path d="M${tr[0]} ${tr[1]} l9 -2" /><path d="M${tr[0] - 1} ${tr[1] + 6} l9 1" />`;
    const brow = el("path", { class: "brow", d: `M${P.brow[0]} ${P.brow[1]} l-8 6 l8 6` }, face);
    const blush = el("g", { class: "blush" }, face);
    const [e0, e1] = P.eyes;
    blush.innerHTML = `
      <path d="M${e0.x - 6} ${e0.y + e0.r + 9} l3 -5" /><path d="M${e0.x} ${e0.y + e0.r + 9} l3 -5" />
      <path d="M${e1.x - 4} ${e1.y + e1.r + 9} l3 -5" /><path d="M${e1.x + 2} ${e1.y + e1.r + 9} l3 -5" />`;

    return { P, root, dangle, tail, tailTip, body, head, earGroup, ears, face, eyes, ticks, brow, blush };
  }

  // ---------------------------------------------------------------------------
  // create
  // ---------------------------------------------------------------------------
  function create(container, opts = {}) {
    const id = ++uid;
    const svg = el("svg", { class: "cat", viewBox: "0 0 240 256" });
    container.appendChild(svg);
    const defs = buildDefs(svg, id);
    const scene = el("g", { transform: "translate(0 16)" }, svg);
    const rigs = { sit: buildRig(scene, defs, "sit", id), loaf: buildRig(scene, defs, "loaf", id) };

    // ---- state ----
    let pose = opts.pose || "sit";
    let shown = pose; // the rig currently drawn (swaps at the bottom of a squash)
    let swapAt = -1;
    let emotionName = "neutral";
    const target = { ...BASE };
    const cur = { ...BASE };
    let t = 0, last = performance.now();
    let tailPhase = 0, breathPhase = 0, purrPhase = 0;
    let blinkT = -1, nextBlink = rand(2, 5);
    const glance = { x: 0, y: 0, tx: 0, ty: 0 };
    let nextGlance = rand(1, 3);
    let earTwitch = 0, nextTwitch = rand(4, 10);
    let held = false;
    const vel = { x: 0, y: 0 };
    const sp = {
      swing: { x: 0, v: 0 },
      tailSwing: { x: 0, v: 0 },
      stretch: { x: 1, v: 0 },
      squash: { x: 1, v: 0 },
      earFlop: { x: 0, v: 0 },
    };

    function setEmotion(name, overrides = {}) {
      emotionName = name;
      Object.assign(target, BASE, EMOTIONS[name] || {}, overrides);
    }
    setEmotion(opts.emotion || "neutral");
    Object.assign(cur, target);

    // ---- per-frame ----
    function frame(now) {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      t += dt;

      for (const k in target) {
        const rate = FAST[k] || 3.2;
        cur[k] += (target[k] - cur[k]) * (1 - Math.exp(-dt * rate));
      }

      tailPhase += dt * cur.tailSpeed * 1.9;
      breathPhase += dt * 1.55 * cur.breatheSpeed;
      purrPhase += dt * 160;

      // blinking
      nextBlink -= dt;
      if (nextBlink <= 0 && blinkT < 0 && cur.closed < 0.5 && cur.happy < 0.5) {
        blinkT = 0;
        nextBlink = cur.blinkEvery * rand(0.6, 1.5);
        if (Math.random() < 0.18) nextBlink = 0.32;
      }
      let blink = 0;
      if (blinkT >= 0) {
        blinkT += dt;
        const p = blinkT / 0.17;
        blink = p < 1 ? Math.sin(p * Math.PI) : 0;
        if (p >= 1) blinkT = -1;
      }

      // wandering gaze: quick but eased little saccades
      nextGlance -= dt;
      if (nextGlance <= 0) {
        const s = target.saccade;
        glance.tx = rand(-3, 3) * s;
        glance.ty = rand(-1.5, 1.5) * s;
        nextGlance = s > 1.5 ? rand(0.4, 1.2) : rand(1.2, 4);
      }
      const ge = 1 - Math.exp(-dt * 14);
      glance.x += (glance.tx - glance.x) * ge;
      glance.y += (glance.ty - glance.y) * ge;

      nextTwitch -= dt;
      if (nextTwitch <= 0) {
        if (target.drift > 0.3 && !held) earTwitch = 1;
        nextTwitch = rand(5, 14);
      }
      earTwitch *= Math.exp(-dt * 7);

      // physics
      const vx = held ? vel.x : 0, vy = held ? vel.y : 0;
      spring(sp.swing, held ? clamp(-vx * 0.04, -30, 30) : 0, 38, 5.5, dt);
      spring(sp.tailSwing, -sp.swing.x * 1.6 + (held ? 6 : 0), 16, 2.6, dt);
      spring(sp.stretch, held ? 1.14 : 1, 55, 8, dt);
      spring(sp.squash, 1, 140, 9, dt);
      spring(sp.earFlop, held ? clamp(vy * 0.035, -25, 30) + 8 : 0, 30, 4, dt);

      // pose swap happens while squashed, so it never looks like a cut
      if (swapAt >= 0 && t >= swapAt) {
        shown = pose;
        swapAt = -1;
        sp.squash.x = 0.8;
        sp.squash.v = 0;
      }

      for (const name of ["sit", "loaf"]) {
        const R = rigs[name];
        const visible = name === shown;
        R.root.style.display = visible ? "" : "none";
        if (visible) apply(R, name, blink);
      }
      requestAnimationFrame(frame);
    }

    function apply(R, name, blink) {
      const P = R.P;
      const [ox, oy] = P.origin;
      const breath = Math.sin(breathPhase) * 0.5 + 0.5;
      const purr = cur.purr * Math.sin(purrPhase) * 0.45;

      const sq = sp.squash.x;
      const bodyScaleY = sq * (1 + 0.014 * cur.breathe * breath);
      const bodyScaleX = 1 / Math.sqrt(Math.max(0.5, sq));

      const ground = 231;
      const sit = name === "sit";
      const sw = sit ? sp.swing.x : sp.swing.x * 0.3;
      R.root.setAttribute("transform", `translate(${f2(purr)} 0)`);
      R.dangle.setAttribute(
        "transform",
        `rotate(${f2(sw)} ${ox + P.scruff[0]} ${P.scruff[1]}) ` +
          `translate(${P.pivotX} ${ground}) scale(${bodyScaleX.toFixed(4)} ${bodyScaleY.toFixed(4)}) translate(${-P.pivotX} ${-ground})`,
      );

      // body stretch from the neck when held (sit only)
      const stretch = sit ? sp.stretch.x : 1;
      R.body.setAttribute("transform", `translate(${ox} ${oy}) translate(0 ${P.bodyTop}) scale(1 ${stretch.toFixed(4)}) translate(0 ${-P.bodyTop})`);

      // tail: chain of segments
      const T = P.tail;
      const baseY = P.bodyTop + (T.base[1] - P.bodyTop) * stretch;
      let x = ox + T.base[0], y = oy + baseY;
      let a = (T.angle + cur.tailBase) * DEG;
      const pts = [[x, y]];
      for (let i = 1; i <= T.n; i++) {
        const f = i / T.n;
        const wave = cur.tailAmp * f * Math.sin(tailPhase - i * 0.55);
        const flick = cur.wiggle * 6 * f * f * Math.sin(tailPhase * 2.3 - i * 0.9);
        a += (T.curl + cur.tailCurl + wave + flick + sp.tailSwing.x * f * 0.35) * DEG;
        x += Math.cos(a) * T.len;
        y += Math.sin(a) * T.len;
        pts.push([x, y]);
      }
      R.tail.setAttribute("d", smoothPath(pts));
      R.tail.setAttribute("stroke-width", T.width);
      R.tailTip.setAttribute("cx", f2(x));
      R.tailTip.setAttribute("cy", f2(y));

      // head
      const drift = cur.drift;
      const idleTilt = drift * (1.3 * Math.sin(t * 0.37) + 0.6 * Math.sin(t * 0.83 + 1));
      const wiggleTilt = cur.wiggle * 9 * Math.sin(t * 3.1);
      const lookX = cur.lookX + glance.x;
      const lookY = cur.lookY + glance.y;
      const counter = sit ? -sp.swing.x * 0.6 : 0;
      const tilt = (cur.tilt + idleTilt + wiggleTilt + lookX * 0.5) * P.tiltScale + counter;
      const hx = (cur.hx + lookX * 0.4 + drift * 0.8 * Math.sin(t * 0.29)) * (sit ? 1 : 0.4);
      const hy = (cur.hy + drift * 0.7 * Math.sin(t * 0.5) - breath * 1.1 * cur.breathe - Math.abs(wiggleTilt) * 0.25) * (sit ? 1 : 0.4);
      R.head.setAttribute(
        "transform",
        `translate(${f2(ox + P.neck[0] + hx)} ${f2(oy + P.neck[1] + hy)}) rotate(${f2(tilt)}) translate(${P.headCenter[0]} ${P.headCenter[1]})`,
      );

      // depth: turning the head slides the face over the skull, the far eye
      // gets narrower and the ears shift the other way
      const turn = clamp(cur.turn + lookX / 7, -1, 1) * P.depth;
      R.earGroup.setAttribute("transform", `translate(${f2(-turn * 4)} ${f2(-lookY * 0.35)})`);
      const flop = sp.earFlop.x;
      R.ears.forEach((ear, i) => {
        const left = i === 0 && R.ears.length > 1;
        const base = left ? -cur.earL : cur.earR;
        const tw = !left ? earTwitch * 16 * Math.sin((1 - earTwitch) * 18) : 0;
        const ang = base + (left ? -flop : flop) + tw;
        ear.g.setAttribute("transform", `rotate(${f2(ang)} ${ear.pivot[0]} ${ear.pivot[1]})`);
      });

      // eyes
      const lidAmt = clamp(Math.max(cur.lid, blink), 0, 1);
      const shapeFade = clamp(Math.max(cur.happy, cur.closed), 0, 1);
      R.eyes.forEach((E) => {
        const far = Math.sign(turn) === E.side ? Math.abs(turn) : 0; // eye on the side we turn towards
        const near = Math.sign(turn) === -E.side ? Math.abs(turn) : 0;
        const sx = cur.eye * (1 - 0.3 * far + 0.07 * near);
        const sy = cur.eye * (1 - 0.06 * far + 0.04 * near);
        const ex = E.x + E.side * cur.eyeGap + lookX + turn * 9 + E.side * far * 3;
        const ey = E.y + cur.eyeY + lookY;
        E.g.setAttribute("transform", `translate(${f2(ex)} ${f2(ey)}) scale(${sx.toFixed(3)} ${sy.toFixed(3)})`);
        E.outer.setAttribute("d", ringPath(E.r, E.seed, cur.rough, t));
        E.open.style.opacity = (1 - shapeFade).toFixed(3);
        E.lid.setAttribute("height", f2((E.r * 2.5 + 12) * lidAmt));
        E.lid.setAttribute("transform", `rotate(${f2(E.side * cur.slant)})`);
        E.happy.style.opacity = clamp(cur.happy, 0, 1).toFixed(3);
        E.closed.style.opacity = clamp(cur.closed - cur.happy, 0, 1).toFixed(3);
        E.spark.style.opacity = clamp(cur.spark * (1 - shapeFade), 0, 1).toFixed(3);
      });

      R.ticks.setAttribute("transform", `translate(${f2(turn * 7)} 0)`);
      R.ticks.style.opacity = (0.85 * (1 - clamp(cur.closed, 0, 1) * 0.4)).toFixed(3);
      R.brow.style.opacity = clamp(cur.brow, 0, 1).toFixed(3);
      R.brow.setAttribute("transform", `translate(${f2(turn * 9)} ${f2(cur.eyeY)})`);
      R.blush.style.opacity = clamp(cur.blush, 0, 1).toFixed(3);
    }

    // line boil: re-seed the grain a few times per second
    const boilNodes = svg.querySelectorAll("feTurbulence.boil");
    let boilFrame = 0;
    setInterval(() => {
      boilFrame = (boilFrame + 1) % 3;
      boilNodes.forEach((n, i) => n.setAttribute("seed", String(1 + boilFrame + i * 3)));
    }, 160);

    requestAnimationFrame(frame);

    return {
      el: svg,
      get pose() { return pose; },
      get emotion() { return emotionName; },
      // current (eased) values of the most telling parameters, for the dev panel
      params() {
        const keys = ["tilt", "turn", "lookX", "lookY", "eye", "lid", "slant", "earL", "earR", "tailAmp", "tailSpeed", "breathe"];
        const out = {};
        for (const k of keys) out[k] = cur[k];
        out.swing = sp.swing.x;
        out.squash = sp.squash.x;
        return out;
      },
      setPose(p) {
        if (p === pose) return;
        pose = p;
        sp.squash.v -= 3.2; // squash down, swap at the bottom
        swapAt = t + 0.09;
      },
      setEmotion,
      setHeld(h) {
        if (held && !h) {
          sp.squash.x = 0.84; // land
          sp.squash.v = 0;
        }
        held = h;
      },
      setVelocity(vx, vy) { vel.x = vx; vel.y = vy; },
      blink() { blinkT = 0; },
      twitchEar() { earTwitch = 1; },
      bump(amount = 1) { sp.squash.v -= 1.6 * amount; },
      anchor() {
        const P = POSES[pose];
        return { x: P.hearts[0], y: P.hearts[1] + 16 };
      },
      EMOTIONS,
    };
  }

  window.GadseRig = { create, EMOTIONS };
})();
