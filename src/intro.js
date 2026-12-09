// Gadse – the first-start intro. A parcel sits where she'll live; tapping it
// shakes it ("looks like there is mail for u"), the third shake opens it and
// she peeks out over the rim. Petting her: "oh, a new friend". Then you name
// her, and she hops out in front of the box, which goes away.
//
// Everything here lives inside #stage (her 240×256 box), so it shares her
// size and her floor (main.js drags it around). The parcel is two layers: the
// back (the inside of the box, the flaps behind her) under the cat's svg and
// the front (its outside, the front flap) over it. In the box she's cut off
// at the near rim, so only her head shows (there is no peek pose of her own).
//
// API: const intro = GadseIntro.create({ stage, svg, cat, focus, menu, save, done })
//   intro.tap(event, onCat)   a tap: the next step, or (on her) a pet (main.js routes presses here)
//   intro.refresh()    she was moved or resized: she's placed in the box again
//   intro.skipTo(n)    dev: straight to step n; intro.cleanup(): throw it away
//   focus(): give the window the keyboard (for the name field)
//   menu(): the right-click menu; save(name): she has a name, the intro counts
//   as done; done(): she's out and on her own (her last words still fade)
//   named: the name she already has (the dev skip past naming keeps it)
(function () {
  const NS = "http://www.w3.org/2000/svg";
  const GROUND = 247; // where her feet touch down (stage px)
  // her own points (stage px, sitting): the bottom of her eyes, the tips of
  // her ears, her feet
  const EYES = 135, EARS = 31, FEET = 248;
  const TEXT = {
    mail: "mail for u",
    friend: "a new friend",
    ask: "give them a name",
    great: (name) => `perfect match`,
    care: (name) => `promise to take good care of ${name} ♡`,
  };

  const easeOut = (k) => 1 - (1 - k) ** 2;
  const inOut = (k) => (k < 0.5 ? 2 * k * k : 1 - (-2 * k + 2) ** 2 / 2);
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));

  function tween(ms, fn, ease = easeOut) {
    return new Promise((done) => {
      const t0 = performance.now();
      (function frame(now) {
        const k = Math.min(1, (now - t0) / ms);
        fn(ease(k));
        if (k < 1) requestAnimationFrame(frame);
        else done();
      })(t0);
    });
  }

  // ---------------------------------------------------------------------------
  // The parcel: a cube (a regular shipping carton) in one-point perspective.
  // A point (x, y, z) (stage px, y down; z = how far behind the screen) is
  // seen where the line from it to an eye f px in front of the vanishing
  // point E goes through the screen:
  //   p' = E + (p - E) · f / (f + z)
  // so all edges going back meet in E. E is a little above the box and off
  // to its right, wherever the box is: we look down at it a little and from
  // the right, so its top shows as a thin strip and its right side clearly.
  // The box stands well back on her floor (ZB behind the screen), a little
  // left of her spot: she jumps out of it toward us and lands in front of
  // it, lower on the screen.
  // It's just its shape, no lines along its edges: a hand-taped carton
  // rather than a perfect one, its outline rounded off at every corner and
  // its corners a touch off true, with "this way up" arrows on its side and
  // a crooked strip of tape torn off at the ends.
  // It has four flaps, hinged on the edges of the top and each half the box
  // deep, drawn at their own angle (degrees from standing straight up,
  // outward; -90 = folded in flat, closed): opening, the tape tears and they
  // flop open and bounce, and seen from either side they show the outside or
  // the lighter inside of the cardboard. Hanging down over the side they're
  // hinged on, the near ones cast a soft shadow onto it.
  // ---------------------------------------------------------------------------
  const SIZE = 140; // the cube's edge (stage px)
  // the box stands this far left of the spot she leaps out to (her own place
  // in the window), so she ends up right where she lives, with no window move
  const OFFSET = -125;
  const BOXX = 120 + OFFSET;
  const L = BOXX - SIZE / 2, R = BOXX + SIZE / 2, TOP = GROUND - SIZE;
  const ZB = 200; // how far back the box stands (its front face, stage px)
  const FLAP = SIZE / 2;
  const FOLD = 105; // how far the flaps are folded out, open (degrees from standing up)
  // the vanishing point: this far above the box's top and right of its right
  // side, and how far the eye is in front of it (the further, the flatter:
  // the back face is DEPTH / (DEPTH + SIZE) as big as the front). The top
  // and the side show HORIZON and SIDE · (1 - that) wide.
  const HORIZON = 150, SIDE = 300, DEPTH = 1000;
  const EYE = { x: R + SIDE, y: TOP - HORIZON, f: DEPTH };
  const deg = (d) => (d * Math.PI) / 180;
  const C = {
    front: "#c99559", top: "#e0b37c", right: "#a97541",
    floor: "#3f2817", wallBack: "#6b4729", wallL: "#5a3b21",
    outside: "#d9aa70", inside: "#e2bf8c", shadow: "#5a3615",
    tape: "#e9d4a3", tapeSide: "#cfb486", label: "#f6f2e9", ink: "#161413", pink: "#f0a3b1",
    stamp: "#8a5a2e",
  };
  const LABEL = `
      <rect x="0" y="0" width="46" height="30" rx="3" fill="${C.label}"/>
      <path d="M7 9 L27 9 M7 15 L22 15" stroke="${C.ink}" stroke-width="1.8" stroke-linecap="round" opacity="0.7"/>
      <path d="M33.5 24 C29 20.5 27.5 18.5 27.5 16.7 C27.5 15 29 14 30.4 14 C31.6 14 32.8 14.8 33.5 15.9 C34.2 14.8 35.4 14 36.6 14 C38 14 39.5 15 39.5 16.7 C39.5 18.5 38 20.5 33.5 24 Z" fill="${C.pink}" transform="translate(3 1)"/>`;

  // seen on the screen (stage px)
  const S = ([x, y, z]) => {
    const k = EYE.f / (EYE.f + z);
    return [EYE.x + (x - EYE.x) * k, EYE.y + (y - EYE.y) * k];
  };
  const f1 = (n) => n.toFixed(1);
  // a point nudged a little off true (always the same nudge for the same point)
  const hash = (x, y, z, s) => {
    const n = Math.sin(x * 12.9898 + y * 78.233 + z * 37.719 + s * 4.581) * 43758.5453;
    return n - Math.floor(n);
  };
  const nudge = ([x, y, z], by = 2.2) => [x + (hash(x, y, z, 1) - 0.5) * by, y + (hash(x, y, z, 2) - 0.5) * by, z + (hash(x, y, z, 3) - 0.5) * by];
  // a shape on the screen with its corners rounded off by r (one for all, or
  // one per corner)
  function rounded(P, r) {
    const n = P.length;
    const toward = (c, p, ri) => {
      const dx = p[0] - c[0], dy = p[1] - c[1], l = Math.hypot(dx, dy);
      const t = l < 0.01 ? 0 : Math.min(ri / l, 0.45);
      return [c[0] + dx * t, c[1] + dy * t];
    };
    let d = "";
    for (let i = 0; i < n; i++) {
      const ri = Array.isArray(r) ? r[i] : r;
      const c = P[i], a = toward(c, P[(i + n - 1) % n], ri), b = toward(c, P[(i + 1) % n], ri);
      d += `${i ? "L" : "M"}${f1(a[0])} ${f1(a[1])} Q${f1(c[0])} ${f1(c[1])} ${f1(b[0])} ${f1(b[1])} `;
    }
    return d + "Z";
  }
  const face = (pts, fill, r = 5) => `<path d="${rounded(pts.map(S), r)}" fill="${fill}"/>`;
  // a face of the box itself: square-cornered and a hair bigger, so it meets
  // its neighbours without a seam (the box's outline is rounded by a clip)
  const side = (pts, fill) => `<path d="${rounded(pts.map(S), 0)}" fill="${fill}" stroke="${fill}" stroke-width="0.8" stroke-linejoin="round"/>`;
  // everything in svg, cut to the outline P (3d points), its corners rounded
  // (r: per corner); id: the clip's own name
  const within = (id, P, r, svg) =>
    `<clipPath id="${id}"><path d="${rounded(P.map(S), r)}"/></clipPath><g clip-path="url(#${id})">${svg}</g>`;
  const line = (pts, color, w, op = 1) =>
    `<path d="M${pts.map(S).map((q) => `${f1(q[0])} ${f1(q[1])}`).join(" L")}" fill="none" stroke="${color}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round" opacity="${op}"/>`;

  // the cube's corners: Front/Back, Left/Right, t(op)/b(ottom), a touch off true
  const D = SIZE;
  const FLt = nudge([L, TOP, ZB]), FRt = nudge([R, TOP, ZB]), BRt = nudge([R, TOP, ZB + D]), BLt = nudge([L, TOP, ZB + D]);
  const FLb = nudge([L, GROUND, ZB]), FRb = nudge([R, GROUND, ZB]), BRb = nudge([R, GROUND, ZB + D]), BLb = nudge([L, GROUND, ZB + D]);
  // the flaps: hinge a…b (in the order that makes a·b·tip turn so its outside
  // faces up when closed), and which way is out
  const FLAPS = {
    front: { a: FLt, b: FRt, out: [0, -1] },
    back: { a: BRt, b: BLt, out: [0, 1] },
    left: { a: BLt, b: FLt, out: [-1, 0] },
    right: { a: FRt, b: BRt, out: [1, 0] },
  };
  const sub = (p, q) => [p[0] - q[0], p[1] - q[1], p[2] - q[2]];
  const crs = (u, v) => [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
  const dot = (u, v) => u[0] * v[0] + u[1] * v[1] + u[2] * v[2];
  const EYE3 = [EYE.x, EYE.y, -EYE.f];
  // the middle of the shut box as it's seen (stage px)
  const CENTER = (() => {
    const P = [FLt, FRt, BRt, BLt, FLb, FRb, BRb, BLb].map(S);
    const xs = P.map((p) => p[0]), ys = P.map((p) => p[1]);
    return [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2];
  })();
  // a flap's free corners at angle ang (a little narrower than its hinge,
  // like a real one)
  function tips(key, ang) {
    const { a, b, out } = FLAPS[key];
    const s = Math.sin(deg(ang)) * FLAP, c = Math.cos(deg(ang)) * FLAP;
    const along = sub(b, a), len = Math.hypot(...along), u = along.map((n) => (n / len) * 2.5);
    const tip = (p, sgn) => [p[0] + out[0] * s + sgn * u[0], p[1] - c, p[2] + out[1] * s + sgn * u[2]];
    return [tip(a, 1), tip(b, -1)];
  }
  function flap(key, ang) {
    const { a, b } = FLAPS[key];
    const [ta, tb] = tips(key, ang);
    // which side we see: its outside, or the lighter inside
    const n = crs(sub(b, a), sub(ta, a));
    const mid = [(a[0] + b[0] + ta[0] + tb[0]) / 4, (a[1] + b[1] + ta[1] + tb[1]) / 4, (a[2] + b[2] + ta[2] + tb[2]) / 4];
    const outside = dot(n, sub(mid, EYE3)) < 0;
    // (the outside darker the more it faces down, away from the light)
    const shade = outside ? (Math.cos(deg(ang)) > 0.2 ? C.outside : C.top) : C.inside;
    return face([a, b, tb, ta], shade, 4);
  }

  // the whole parcel: the two layers' svg, the near rim (where she's cut off
  // while she's inside) and its top. ang: the flaps' angles, or null: closed
  // and taped shut
  function draw(ang) {
    const mid = ZB + D / 2;
    // the front face is all at one depth: drawn flat, scaled toward E
    const k0 = EYE.f / (EYE.f + ZB);
    const flat = (svg) => `<g transform="translate(${f1(EYE.x * (1 - k0))} ${f1(EYE.y * (1 - k0))}) scale(${k0.toFixed(4)})">${svg}</g>`;
    const frontDetails = flat(`<g transform="translate(${L + 78} ${GROUND - 46}) rotate(-3)">${LABEL}</g>`);
    // "this way up": two arrows over a bar, printed on the right side
    const arrow = (zz) =>
      line([[R, TOP + 44, zz], [R, TOP + 22, zz]], C.stamp, 2.2, 0.55) +
      line([[R, TOP + 29, zz - 6], [R, TOP + 22, zz], [R, TOP + 29, zz + 6]], C.stamp, 2.2, 0.55);
    const sideDetails = arrow(ZB + D * 0.4) + arrow(ZB + D * 0.6) + line([[R, TOP + 49, ZB + D * 0.33], [R, TOP + 49, ZB + D * 0.67]], C.stamp, 2.2, 0.55);
    // a crooked strip of tape along the seam, torn off at both ends, and on
    // down the side we see
    const zig = (x, z0, z1, dir) => {
      const pts = [];
      for (let i = 0; i <= 4; i++) pts.push([x + (i % 2 ? dir * 2.5 : 0), TOP - 0.2, z0 + ((z1 - z0) * i) / 4]);
      return pts;
    };
    const tapeTop = face([...zig(L + 6, mid + 10, mid - 8, 1), ...zig(R + 0.5, mid - 10, mid + 7, -1)], C.tape, 1.5);
    const tapeSide = face([[R, TOP, mid - 10], [R, TOP, mid + 7], [R, TOP + 30, mid + 8], [R, TOP + 33, mid - 9]], C.tapeSide, 2);

    let back = "", front = "";
    if (!ang) {
      // (its outline: round at every corner, but for the inner one in the
      // middle of the near top edges)
      front = within("introbox-shut", [FLt, BLt, BRt, BRb, FRb, FLb], 6, `
        ${side([FRb, BRb, BRt, FRt], C.right)}${sideDetails}${tapeSide}
        ${side([FLt, FRt, BRt, BLt], C.top)}${tapeTop}
        ${side([FLb, FRb, FRt, FLt], C.front)}`) + frontDetails;
    } else {
      // folded out, a flap is behind what's in the box; folded in, over it
      const far = ["back", "left"], near = ["right", "front"];
      // a near flap hanging down over its side: its soft shadow on it
      const shade = (key) => {
        if (ang[key] <= 60) return "";
        const { a, b } = FLAPS[key];
        const [ta, tb] = tips(key, ang[key]), drop = 7 * Math.min(1, (ang[key] - 60) / 40);
        return face([a, b, [tb[0], tb[1] + drop, tb[2]], [ta[0], ta[1] + drop, ta[2]]], C.shadow, 4).replace("/>", ' opacity="0.16"/>');
      };
      // what's seen of the inside: within the rim (round but at the near
      // corner, where the two near sides meet)
      const inside = within("introbox-in", [FLt, FRt, BRt, BLt], [6, 0, 6, 6], `
        ${side([FLb, FRb, BRb, BLb], C.floor)}
        ${side([BLb, BRb, BRt, BLt], C.wallBack)}
        ${side([FLb, BLb, BLt, FLt], C.wallL)}`);
      back = far.filter((k) => ang[k] >= 0).map((k) => flap(k, ang[k])).join("") + inside + far.filter((k) => ang[k] < 0).map((k) => flap(k, ang[k])).join("");
      front = within("introbox-open", [FLt, FRt, BRt, BRb, FRb, FLb], [6, 0, 6, 6, 6, 6], `
        ${side([FRb, BRb, BRt, FRt], C.right)}${sideDetails}${shade("right")}
        ${side([FLb, FRb, FRt, FLt], C.front)}${shade("front")}`) + frontDetails + near.map((k) => flap(k, ang[k])).join("");
    }

    // the near rim: the front's top edge, and the top edge of its right side;
    // below it (the near walls, and on down) is what hides her inside
    const rim = [S(FLt), S(FRt), S(BRt)];
    const p = rim[0], q = rim[rim.length - 1];
    const hole = [...rim, [q[0], q[1] + 800], [p[0], p[1] + 800]];
    // the highest point of the closed box, and its middle (for the bubble)
    const top = Math.min(...[FLt, FRt, BRt, BLt].map((c) => S(c)[1]));
    return { back, front, hole, top, mid: S([BOXX, TOP, mid])[0] };
  }

  function layer(cls, z) {
    const s = document.createElementNS(NS, "svg");
    s.setAttribute("viewBox", "0 0 240 256");
    s.setAttribute("class", `intro-box ${cls}`);
    s.style.zIndex = z;
    s.innerHTML = `<g class="intro-hit"></g>`;
    return s;
  }

  function create({ stage, svg, cat, focus, menu, save, done, named = "" }) {
    const back = layer("intro-back", 0);
    const front = layer("intro-front", 2);
    const bubble = document.createElement("div");
    bubble.className = "intro-say intro-hit";
    stage.insertBefore(back, svg);
    stage.appendChild(front);
    stage.appendChild(bubble);

    // the parcel (drawn again only when its flaps move: it looks the same
    // wherever it's dragged)
    let box = null, flaps = null;
    const base = S([BOXX, GROUND, ZB]);
    for (const l of [back, front]) l.style.transformOrigin = `${f1(base[0])}px ${f1(base[1])}px`;
    function redraw() {
      box = draw(flaps);
      back.firstChild.innerHTML = box.back;
      front.firstChild.innerHTML = box.front;
    }
    // The cat. In the box she's z px behind the screen (in the middle of it,
    // so she's seen a little smaller and toward the eye point, like the box);
    // out of it she's on the screen (z = 0). How high she is is said by where
    // one point of hers is seen (at, stage px): in the box her eyes (measured,
    // whatever pose she's in), so she keeps peeking over the rim; leaping,
    // her feet. Inside, she's cut off below the near rim. rot: her body's
    // tilt in the air (degrees); stretch: how much longer (and thinner) she is
    // along the line at angle along (degrees, on the screen), < 0 squashed;
    // both around her middle, or her feet (landing).
    const RIM_Y = S([BOXX, TOP, ZB])[1]; // the front's top edge
    const AT = { hidden: () => RIM_Y + 8 + (EYES - EARS), peek: () => RIM_Y - 26 };
    let z = ZB + SIZE / 2, at = AT.hidden(), tx = OFFSET, rot = 0, stretch = 0, along = -90, onFeet = false, inBox = true, by = "eyes";
    const MID = [120, 190]; // her middle (her own px), for tilting
    // where her eyes are, in her own px (the bottom of the rings)
    function eyesOwn() {
      const sr = svg.getBoundingClientRect(), kk = sr.height / 256 || 1;
      let low = -Infinity;
      for (const ring of svg.querySelectorAll(".ring-outer")) {
        const q = ring.getBoundingClientRect();
        if (q.height) low = Math.max(low, q.bottom);
      }
      return low === -Infinity ? EYES : (low - sr.top) / kk;
    }
    let pose = { k: 1, ox: 0, oy: 0 };
    let dead = false; // (thrown away: whatever's still running stops)
    function place() {
      if (!box || dead) return;
      const k = EYE.f / (EYE.f + z);
      // the move t (her own px) that puts her point where it's seen at at:
      // seen, her point q is at E + (q + t - E)·k = q·k + o
      const own = by === "feet" ? FEET : eyesOwn();
      const ty = (at - EYE.y) / k + EYE.y - own;
      const ox = EYE.x * (1 - k) + tx * k, oy = EYE.y * (1 - k) + ty * k;
      pose = { k, ox, oy };
      svg.style.transformOrigin = "0 0";
      // her shape: tilted by rot, then stretched along the line at along
      // (about as much of her: thinner across it), around m
      const m = onFeet ? [120, FEET] : MID;
      const sx = 1 + stretch, sy = 1 / Math.sqrt(sx);
      const ca = Math.cos(deg(along)), sa = Math.sin(deg(along)), cr = Math.cos(deg(rot)), sr = Math.sin(deg(rot));
      const s11 = ca * ca * sx + sa * sa * sy, s12 = ca * sa * (sx - sy), s22 = sa * sa * sx + ca * ca * sy;
      const M = [s11 * cr + s12 * sr, -s11 * sr + s12 * cr, s12 * cr + s22 * sr, -s12 * sr + s22 * cr]; // [a b; c d]
      svg.style.transform =
        `translate(${ox.toFixed(2)}px, ${oy.toFixed(2)}px) scale(${k.toFixed(4)})` +
        (rot || stretch
          ? ` translate(${m[0]}px, ${m[1]}px) matrix(${M[0].toFixed(4)}, ${M[2].toFixed(4)}, ${M[1].toFixed(4)}, ${M[3].toFixed(4)}, 0, 0) translate(${-m[0]}px, ${-m[1]}px)`
          : "");
      if (!inBox) return void (svg.style.clipPath = "");
      // everything but what's below the rim, in her own px:
      // q = M⁻¹((q' - o) / k - m) + m
      const det = M[0] * M[3] - M[1] * M[2];
      const mine = ([x, y]) => {
        const u = (x - ox) / k - m[0], v = (y - oy) / k - m[1];
        return [(M[3] * u - M[1] * v) / det + m[0], (-M[2] * u + M[0] * v) / det + m[1]];
      };
      const hole = box.hole.map(mine).map(([x, y]) => `${x.toFixed(1)} ${y.toFixed(1)}`);
      svg.style.clipPath = `path(evenodd, "M-3000 -3000 H3000 V3000 H-3000 Z M${hole.join(" L")} Z")`;
    }
    // in the box she's placed every frame (her eyes stay put while she moves)
    let following = true;
    (function follow() {
      if (!following) return;
      if (inBox) place();
      requestAnimationFrame(follow);
    })();
    svg.style.position = "relative";
    svg.style.zIndex = 1;
    redraw();
    place();
    cat.setState("sit", { lookY: -2 });

    // what she says (no bubble, just lettering): above the box, or above her
    // head once she's out
    let bubbleOn = false;
    // the lettering doesn't shrink with her all the way, so it stays readable
    function fit() {
      const s = stage.getBoundingClientRect().width / 240 || 1;
      bubble.style.setProperty("--k", Math.max(1, 0.8 / s));
    }

    // the text, letter by letter (each word kept whole on its line), so the
    // letters can write themselves in one after another; from: the first
    // letter's place in that order
    function letters(el, text, from = 0) {
      let i = from;
      text.split(/(\s+)/).forEach((part) => {
        if (!part) return;
        if (/^\s/.test(part)) return el.append(part);
        const word = document.createElement("span");
        word.style.whiteSpace = "nowrap";
        for (const c of part) {
          const ch = document.createElement("span");
          ch.className = "ch";
          ch.textContent = c;
          ch.style.setProperty("--i", i++);
          word.appendChild(ch);
        }
        el.appendChild(word);
      });
      return i;
    }

    // above: how high its bottom is (stage px); x: over where (default: over her)
    function say(text, above, x = sayX()) {
      fit();
      bubble.textContent = "";
      letters(bubble, text);
      bubble.style.bottom = `${256 - above}px`;
      bubble.style.left = `${x}px`;
      bubble.classList.remove("gone");
      bubble.classList.remove("pop");
      void bubble.offsetWidth; // (restart the pop)
      bubble.classList.add("pop");
      bubbleOn = true;
    }
    function hush() {
      if (!bubbleOn) return;
      bubbleOn = false;
      bubble.classList.remove("pop");
      bubble.classList.add("gone");
    }

    function shake(hard = 1) {
      for (const l of [back, front]) {
        l.style.setProperty("--shake", hard);
        l.classList.remove("shake");
        void l.getBoundingClientRect(); // (restart it every time)
        l.classList.add("shake");
      }
      return wait(520);
    }

    // just over her ears while she peeks, and in the middle over her
    const overHead = () => at - (EYES - EARS) * pose.k - 8;
    const sayX = () => (inBox ? pose.ox + 120 * pose.k : 120);

    const peekFace = { lookY: -1.5, eye: 1.1, earL: -6, earR: -6, drift: 0.5 };

    // the tape tears and the flaps flop open one after the other (front and
    // back, then the sides that were under them), each swinging out past where
    // it rests and bouncing back, while the box still shakes; she comes up
    // as they settle
    async function open() {
      const shaken = shake(1.4);
      flaps = { front: -90, back: -90, left: -90, right: -90 };
      redraw();
      // (swings a little past, then back: 1 at the end)
      const flop = (k) => 1 + 2.4 * (k - 1) ** 3 + 1.4 * (k - 1) ** 2;
      const swing = (key, delay, ms) =>
        wait(delay).then(() => tween(ms, (k) => { flaps[key] = -90 + (FOLD + 90) * k; redraw(); }, flop));
      const opened = Promise.all([swing("front", 60, 560), swing("back", 150, 620), swing("left", 260, 540), swing("right", 330, 520)]);
      await Promise.all([shaken, wait(480)]);
      cat.setState("sit", peekFace);
      const from = at;
      await Promise.all([opened, tween(650, (k) => { at = from + (AT.peek() - from) * k; })]);
      cat.bump(0.35);
      cat.twitchEar();
    }

    function pet(side) {
      cat.setState("sit-petted", { tilt: 10 * side });
      cat.bump(0.6); // (no hearts in the intro: she's still getting to know you)
      setTimeout(() => { if (step >= 4 && step <= 6 && !busy) cat.setState("sit", peekFace); }, 1900);
    }

    // the name field
    const MIN_NAME = 2; // letters
    let name = "";
    function ask() {
      bubble.textContent = "";
      const q = document.createElement("div");
      const n = letters(q, TEXT.ask);
      const form = document.createElement("form");
      form.className = "intro-form";
      form.style.setProperty("--i", n); // (it comes in after the question)
      const input = document.createElement("input");
      input.spellcheck = false;
      input.autocomplete = "off";
      const ok = document.createElement("button");
      ok.type = "submit";
      ok.textContent = "ok";
      form.append(input, ok);
      // a name is only capital letters A–Z: small letters come out big, and
      // anything else (spaces, digits, accents, emoji) just doesn't go in;
      // and only as much as fits on its line: a letter past its end doesn't
      // go in either (a paste goes in as far as it fits)
      input.autocapitalize = "none";
      let kept = "";
      const overflows = () => input.scrollWidth > input.clientWidth;
      input.addEventListener("input", () => {
        const v = input.value;
        let clean = v.toUpperCase().replace(/[^A-Z]/g, "");
        // (the caret stays where it was, minus what was dropped before it)
        let at = v.slice(0, input.selectionStart ?? v.length).toUpperCase().replace(/[^A-Z]/g, "").length;
        if (clean !== v) {
          input.value = clean;
          input.setSelectionRange(at, at);
        }
        // too long for the line: what just went in is taken back from the
        // caret, one letter at a time, until it fits
        while (overflows() && clean.length > kept.length && at > 0) {
          clean = clean.slice(0, at - 1) + clean.slice(at);
          at--;
          input.value = clean;
          input.setSelectionRange(at, at);
        }
        kept = clean;
        // "ok" only comes in once there's a name to confirm (two letters at least)
        form.classList.toggle("named", clean.length >= MIN_NAME);
      });
      bubble.append(q, form);
      fit();
      bubble.style.bottom = `${256 - overHead()}px`;
      bubble.style.left = `${sayX()}px`;
      bubble.classList.remove("gone", "pop");
      void bubble.offsetWidth;
      bubble.classList.add("pop");
      bubbleOn = true;
      form.addEventListener("submit", (e) => {
        e.preventDefault();
        const v = input.value.trim();
        if (v.length < MIN_NAME) {
          // no name (or just one letter), no go: the field shakes its head
          for (const n of [input]) {
            n.classList.remove("nope");
            void n.offsetWidth;
            n.classList.add("nope");
          }
          input.focus();
          return;
        }
        name = v;
        step = 6;
        input.blur();
        say(TEXT.great(name), overHead());
        cat.setState("sit-petted", { tilt: 6 });
        cat.heart(0);
        setTimeout(() => { if (step === 6) cat.setState("sit", peekFace); }, 1600);
      });
      Promise.resolve(focus && focus()).finally(() => setTimeout(() => input.focus(), 30));
    }

    // Out of the box in one jump, forward and a little to the side, straight
    // from where she sits on its floor, no getting ready. To get out she
    // first springs nearly straight up, then arcs over the front rim (her
    // feet clear of it before she's past it) and down onto her spot in front
    // of the box. She faces the way she's going the whole time, and all the
    // way she's one soft mass that keeps changing shape: pulled long along
    // the way she's moving as she pushes off, gathered round over the top,
    // long again reaching for the floor, and landing she squashes flat and
    // wobbles back like jelly.
    // hearts still floating up stay where they are on the screen as she
    // leaps off: they go to a still copy of her layer, as she's placed now
    function leaveHearts() {
      const left = cat.takeMarks();
      if (!left) return;
      const still = left.svg;
      still.style.cssText = svg.style.cssText;
      Object.assign(still.style, {
        position: "absolute", left: `${svg.offsetLeft}px`, top: `${svg.offsetTop}px`,
        width: `${svg.offsetWidth}px`, height: `${svg.offsetHeight}px`, clipPath: "",
      });
      still.style.zIndex = 2;
      svg.parentNode.insertBefore(still, svg);
      const floats = GadseRig.floaters(still);
      const now = () => performance.now() / 1000;
      floats.adopt(left.floaters, now());
      (function tick() {
        floats.update(now());
        if (floats.left(now()) > 0) requestAnimationFrame(tick);
        else still.remove();
      })();
    }

    async function hopOut() {
      save(name);
      leaveHearts();
      // from here on she's placed by her feet (where they're seen now, deep
      // in the box, so nothing jumps); she's over the whole box (the rim
      // still hides what's below it, until she's out of it)
      const feetNow = pose.oy + FEET * pose.k;
      by = "feet";
      at = feetNow;
      svg.style.zIndex = 3;
      // her path, in the room: from her feet in the box (x0, y0, z0) to her
      // spot (0, FEET, 0), thrown so its top is a little over the box
      const x0 = tx, z0 = z, k0 = EYE.f / (EYE.f + z0);
      const y0 = (at - EYE.y) / k0 + EYE.y, y1 = FEET;
      const T = 0.7, h = TOP - 32;
      const up = Math.sqrt(y0 - h), down = Math.sqrt(y1 - h);
      const g = (2 * (up + down) ** 2) / (T * T), vy = -Math.sqrt(2 * g) * up;
      // up first, then on: how far along toward her spot (0..1); she's over
      // the front (z = ZB) near the top of the arc, well clear of the rim
      const fwd = (k) => Math.max(0, (k - 0.1) / 0.9) ** 1.4;
      // facing the way she goes, as it's seen: from her spot in the box to her
      // spot on the floor
      const g0 = S([x0 + 120, GROUND, z0]), g1 = S([120, GROUND, 0]);
      const slope = (g1[1] - g0[1]) / Math.hypot(g1[0] - g0[0], g1[1] - g0[1]);
      // where her eyes are in her own px (the middle of the rings), so the
      // change from sitting to leaping doesn't drop her head: while her feet
      // are still hidden in the box her eyes keep to the path she sat in
      const eyeOwn = () => {
        const inv = svg.getScreenCTM().inverse();
        let n = 0, x = 0, y = 0;
        for (const r of svg.querySelectorAll(".ring-outer")) {
          const b = r.getBBox();
          if (!b.height) continue;
          const q = new DOMPoint(b.x + b.width / 2, b.y + b.height / 2).matrixTransform(inv.multiply(r.getScreenCTM()));
          x += q.x;
          y += q.y;
          n++;
        }
        return n ? [x / n, y / n] : null;
      };
      const eye0 = eyeOwn();
      let eyeNow = eye0;
      cat.setPace(0);
      cat.setFacing(1, slope);
      const runFace = { lookY: 1.5, earL: 10, earR: 12, tailBase: 7, tailCurl: 0, bounce: 0 };
      cat.setState("walk-run", { ...runFace, leap: 1 }, true);
      // how stretched she is along the way (k: 0..1 of the jump)
      const bell = (k, c, w) => Math.exp(-(((k - c) / w) ** 2));
      const stretchAt = (k) => 0.38 * bell(k, 0.07, 0.14) - 0.12 * bell(k, 0.48, 0.12) + 0.28 * bell(k, 0.82, 0.12);
      // where she's seen at k (her middle on the screen, and her feet)
      const seenAt = (k) => {
        const t = k * T, u = fwd(k), zz = z0 * (1 - u), kk = EYE.f / (EYE.f + zz);
        return [EYE.x + (x0 * (1 - u) + 120 - EYE.x) * kk, EYE.y + (y0 + vy * t + (g * t * t) / 2 - EYE.y) * kk];
      };
      // she's stretched along the way she goes: straight up at first, at the
      // end the way she comes down; turning from one to the other smoothly
      // over the top (not with every change of her speed, which near the top
      // turns about in no time and would twist her)
      const [ax, ay] = seenAt(0.97), [bx, by2] = seenAt(1);
      const lastWay = (Math.atan2(by2 - ay, bx - ax) * 180) / Math.PI;
      const ease = (a, b, k) => { const q = Math.min(1, Math.max(0, (k - a) / (b - a))); return q * q * (3 - 2 * q); };
      const end = stretchAt(1);
      // reaching for the floor her hind legs come down under her too (out of
      // the leap, where they trail up behind), so all four paws touch down
      let gathered = false;
      await tween(T * 1000, (k) => {
        if (!gathered && k > 0.72) {
          gathered = true;
          cat.setState("walk-run", { ...runFace, leap: 0 });
        }
        const [, feet] = seenAt(k), u = fwd(k);
        tx = x0 * (1 - u);
        z = z0 * (1 - u);
        at = feet;
        // (her head held where sitting had it, letting go before she's up at
        // the rim)
        const hold = eye0 ? 1 - ease(0.08, 0.36, k) : 0;
        if (hold > 0) {
          eyeNow = eyeOwn() || eyeNow;
          tx -= (eyeNow[0] - eye0[0]) * hold;
          at -= (eyeNow[1] - eye0[1]) * hold * (EYE.f / (EYE.f + z));
        }
        // out of the box once she's past its front
        if (inBox && z < ZB) inBox = false;
        // nose up going up, nose down coming down, level again for landing
        rot = 8 * Math.sin(Math.PI * (k - 0.5)) * Math.min(1, (1 - k) / 0.25);
        // (long at once as she pushes off, as she goes from sitting tall to
        // her flatter leap, and done stretching just as she lands)
        stretch = stretchAt(k) - end * k;
        along = -90 + (lastWay + 90) * ease(0.2, 0.8, k);
        place();
      }, (k) => k);
      inBox = false;
      if (dead) return;
      // landed: right where her paws meet the floor she settles into a sit
      // (facing us, as she came), squashing flat around her feet and
      // wobbling back like jelly
      at = FEET;
      tx = 0;
      z = 0;
      onFeet = true;
      along = 90;
      cat.bump(1);
      rot = 0;
      // (on all fours for a moment as she gives into the landing: her back
      // end, still up behind her as she came down at us, comes down and in
      // under her, right behind her front paws, and she sits down out of that)
      cat.setState("walk-run", { ...runFace, leap: 0, gather: 1 });
      let sat = false;
      // (from no squash at all, the moment her paws touch)
      await tween(480, (k) => {
        const t = k * 0.48;
        if (!sat && t > 0.16) {
          sat = true;
          // (still gathered as she fades out of standing)
          cat.setState("sit", { eye: 1.05, earL: -6, earR: -6, lookY: -1, tailAmp: 9, tailSpeed: 1.6, gather: 1 });
        }
        stretch = -0.3 * Math.exp(-t / 0.13) * Math.sin((2 * Math.PI * t) / 0.24);
        place();
      }, (k) => k);
      stretch = 0;
      rot = 0;
      place();
      onFeet = false;
      if (dead) return;
      cat.setFacing(1, 0);
      following = false;
      svg.style.transform = svg.style.transformOrigin = "";
      stage.classList.add("intro-leaving");
      await wait(500);
      if (dead) return;
      cat.setState("sit-petted", { tilt: 5 });
      say(TEXT.care(name), 18, 120);
      bubble.classList.remove("intro-hit"); // (taps pet her now)
      done();
      setTimeout(() => { if (!dead) cat.setState("sit", { lookY: -1 }); }, 1300);
      setTimeout(() => { if (!dead) hush(); }, 4200);
      setTimeout(() => { if (!dead) cleanup(); }, 5000);
    }

    function cleanup() {
      dead = true;
      following = false;
      back.remove();
      front.remove();
      bubble.remove();
      stage.classList.remove("intro-leaving");
      svg.style.position = svg.style.zIndex = svg.style.transform = svg.style.transformOrigin = svg.style.clipPath = "";
    }

    // what each tap does
    let step = 0;
    let busy = false;
    // a tap; onCat: it was on her
    async function tap(e, onCat = false) {
      if (busy || step >= 7) return;
      if (e && e.target && e.target.closest && e.target.closest(".intro-form")) return;
      // once she's said hello, a tap on her pets her, like any other time,
      // and moves the intro on too (but for naming: only the field does that)
      const petted = onCat && step >= 4;
      if (petted) {
        const r = stage.getBoundingClientRect();
        pet(e && e.clientX < r.left + r.width / 2 ? -1 : 1);
      }
      if (step === 5) return; // naming: only the field counts
      busy = true;
      try {
        if (petted) await wait(350); // (her petted face first)
        if (step === 0) {
          say(TEXT.mail, box.top - 12, box.mid);
          await shake(1);
        } else if (step === 1) {
          hush();
          await shake(1.1);
        } else if (step === 2) {
          await open();
        } else if (step === 3) {
          const r = stage.getBoundingClientRect();
          pet(e && e.clientX < r.left + r.width / 2 ? -1 : 1);
          await wait(250);
          say(TEXT.friend, overHead());
          await wait(250);
        } else if (step === 4) {
          step = 5;
          ask();
          return;
        } else if (step === 6) {
          step = 7;
          hush();
          await hopOut();
          return;
        }
        step++;
      } finally {
        busy = false;
      }
    }

    // (presses on the box, the bubble and her are routed here by main.js: a
    // tap is the next step, or pets her; a drag moves the box)
    for (const el of [back, front, bubble]) {
      el.addEventListener("contextmenu", (e) => {
        e.preventDefault();
        if (menu) menu();
      });
    }

    // dev: straight to a step, as if tapped up to there (the name: the one
    // she has, or "Gadse" before she has one)
    function skipTo(n) {
      if (n >= 1 && n !== 2) say(TEXT.mail, box.top - 12, box.mid);
      if (n === 2) hush();
      if (n >= 3) {
        flaps = { front: FOLD, back: FOLD, left: FOLD, right: FOLD };
        redraw();
        at = AT.peek();
        cat.setState("sit", peekFace);
        place();
        hush();
      }
      if (n === 4) say(TEXT.friend, overHead());
      if (n === 5) ask();
      if (n >= 6) {
        name = named || "GADSE";
        say(TEXT.great(name), overHead());
      }
      step = Math.min(n, 6);
      if (n >= 7) tap();
    }

    // (refresh: moved or resized, she's placed again; center: the middle of
    // the shut box as it's seen, stage px, so it can be put mid-screen)
    return { tap, refresh: place, get step() { return step; }, cleanup, skipTo, center: CENTER };
  }

  window.GadseIntro = { create };
})();
