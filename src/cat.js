// Gadse – the rigged cat.
//
// The cat is a small puppet: body, head, ears, eyes and a procedural tail are
// separate SVG parts drawn as one fuzzy black silhouette. Everything she can
// look like is one list of STATES: each state names its pose (sitting or lying)
// and its target parameters (head tilt, ear angles, eye size/shape, lids, gaze,
// tail curl/rhythm, breathing...). Each frame the current values ease toward the
// targets, so the cat glides between states instead of switching; a state with
// another pose also plays the lie-down / get-up transition. Springs add physics
// on top (dangling when picked up, tail lag, landing squash).
//
// API: const cat = GadseRig.create(container, { state })
//   cat.setState(name, overrides?, quick?), cat.state, cat.pose   (quick: change pose in a snap, e.g. springing up)
//   cat.grab(clientX, clientY, target) before setHeld: where she's held
//   cat.setHeld(bool), cat.setVelocity(vx, vy)   (px/s while held)
//   cat.footDrop(), cat.fall(dy, onMove)   (letting go: she drops onto a spot below her feet)
//   cat.setBall(bool), cat.ballTug(), cat.ball   (puffed up into a round ball that tips over backwards, 0..1)
//   cat.setFacing(dir, steep), cat.setPace(pxPerSec)   (walking; the other side-on poses face that way too)
//   cat.yawn() (sitting or lying; false if she can't right now)
//   cat.smack() (asleep: smacks her lips; false if she's awake)
//   cat.chew(n, onBite?) (sitting, awake: munches something; how long it takes in s, or false;
//     onBite(i, n) as each chew snaps shut), cat.mouth() (where her mouth is: [x, y, scale] page px)
//   cat.setLetter(bool, instant?), cat.dropLetter(), cat.pickUpLetter()   (a letter in her mouth / on the floor)
//   cat.openLetter(text, room?), cat.placeLetter(room), cat.closeLetter(), cat.letterAt, cat.letterPart(el)   (the note above her)
//   cat.twitchEar(), cat.bump(), cat.skid(), cat.heart(side, delay?), cat.setFangs(bool)
//   cat.takeMarks()   (hands over the scratch marks and hearts that stay behind on the screen)
//   cat.setHidden(bool)   (no one can see her: she isn't drawn), cat.clearLetter()
//   cat.params(), cat.freeze({ trans, yawn, smack, side })   (dev: what she's doing; design pages: a still pose)
(function () {
  const DEG = Math.PI / 180;
  let uid = 0;
  // How often she's drawn (times a second). Drawing her is nearly all the app
  // costs, and it costs the same every time, however little has changed. So
  // she isn't drawn on every frame the screen has, and less often still while
  // she's just sitting or lying there, and while she's asleep (see fpsNow).
  const FPS = 30, FPS_CALM = 20, FPS_ASLEEP = 15;
  // the states she's still in: only there is she ever drawn less often
  const STILL = {
    sit: FPS_CALM, "sit-stare": FPS_CALM, "sit-tired": FPS_CALM, "sit-sad": FPS_CALM, stand: FPS_CALM,
    lie: FPS_CALM, "lie-content": FPS_CALM, "lie-tired": FPS_CALM,
    sleep: FPS_ASLEEP, "sleep-flat": FPS_ASLEEP,
  };

  // ---------------------------------------------------------------------------
  // States: a pose plus overrides on top of BASE. Values ease smoothly.
  // ---------------------------------------------------------------------------
  const BASE = {
    tilt: 0, // head tilt (deg)
    wiggle: 0, // playful head bobbing
    hx: 0, hy: 0, // head offset (px)
    earL: 0, earR: 0, // ear angle (deg, + = outward/droopy/flat, - = up/forward)
    eye: 1, // eye size
    eyeY: 0, // eyes moved down (px)
    eyeGap: 0, // eyes moved apart (+) / together (-)
    rough: 1, // how hand-drawn / irregular the rings are
    turn: 0, // head turn (-1 … 1), gives depth: eyes slide, far eye narrows
    lookX: 0, lookY: 0, // gaze (px)
    lid: 0, // upper lid (0 open … 1 shut)
    slant: 0, // lid slant (deg, + = sad outer corners down)
    happy: 0, closed: 0, // ^ ^ and ︶ ︶ eye shapes
    spark: 0, // surprise marks
    purr: 0, // vibration
    tailCurl: 0, tailAmp: 4, tailSpeed: 1, tailBase: 0,
    tailWrap: 0, // lying: 1 = tail wrapped around her along the floor
    tailFlat: 0, // lying: 1 = tail lying straight out behind her, flat on the floor
    breathe: 1, breatheSpeed: 1,
    drift: 1, // idle head drift
    blinkEvery: 4.5, // average seconds between blinks
    saccade: 1, // how much the eyes wander on their own
    tailTip: 0, // extra curl toward the tip only (+ = forward), walking
    tailSway: 1, // walking: how much the tail swings along with the steps
    chest: 0, // walking: 1 = chest out and up
    bounce: 1, // walking: how springy the step is (foot lift, bob, head nod)
    scratch: 0, // sitting: 1 = front legs up against the screen, scratching
    paw: 0, // sitting: 1 = one paw does a stroke or two, lower down (then rests)
    pawSide: 0, // which paw that is: -1 her left on the screen, 1 the right, 0 either
    stretch: 0, // crouch pose: 1 = a big stretch (front legs far forward, rump up)
    run: 0, // walking: 1 = galloping (long strides, legs working in pairs)
    haunch: 0, // crouching: 1 = gathering herself, about to run off
    leap: 0, // walking: 1 = in mid-leap (front paws reaching far out ahead, hind legs streaming out behind, all off the ground)
    gather: 0, // walking: 1 = hind legs drawn up under her, right behind the front ones (about to sit down, e.g. after a landing)
    play: 0, // on her back: how much she plays (see playFrame)
  };

  const STATES = {
    // --- sitting ---
    sit: { pose: "sit" },
    "sit-stare": { pose: "sit", eye: 0.64, eyeY: 7, eyeGap: -7, rough: 0.25, hy: 1, earL: 4, earR: 3, tailAmp: 0.4, tailSpeed: 0.25, drift: 0, blinkEvery: 20, saccade: 0, breathe: 0.6 },
    "sit-playful": { pose: "sit", eye: 1.1, rough: 1.3, earL: -9, earR: -8, wiggle: 1, tailAmp: 12, tailSpeed: 3.2, tailCurl: -2, blinkEvery: 3, saccade: 2.2 },
    "sit-tired": { pose: "sit", lid: 0.52, eyeY: 2, hy: 5, tilt: 4, earL: 18, earR: 13, tailAmp: 1.5, tailSpeed: 0.45, tailCurl: -4, breathe: 1.5, breatheSpeed: 0.6, drift: 0.5, blinkEvery: 2.6, saccade: 0.4 },
    "sit-sad": { pose: "sit", eye: 0.86, eyeY: 3, lid: 0.34, slant: 24, hy: 7, tilt: -6, turn: 0.15, lookY: 4, earL: 40, earR: 34, tailAmp: 1, tailSpeed: 0.35, tailCurl: -8, breatheSpeed: 0.7, drift: 0.35, blinkEvery: 5, saccade: 0.3 },
    // munching something tasty (cat.chew): happy eyes, ears relaxed, a soft purr
    "sit-eat": { pose: "sit", happy: 1, earL: 5, earR: 5, purr: 0.5, tailAmp: 8, tailSpeed: 2.2, tailCurl: 2, drift: 0.3, saccade: 0, blinkEvery: 999 },
    "sit-petted": { pose: "sit", happy: 1, earL: 9, earR: 9, purr: 1, tailAmp: 7, tailSpeed: 2, tailCurl: 2, drift: 0.4, saccade: 0 },
    // scratching at the inside of the screen, like a cat at a window: her
    // front legs reach up past her head and drag slowly down the glass in turns
    "sit-scratch": { pose: "sit", scratch: 1, eye: 1.03, rough: 0.85, lookY: -1, hy: -1, earL: -6, earR: -6, tailAmp: 4, tailSpeed: 0.9, tailCurl: 1, drift: 0.15, blinkEvery: 5, saccade: 0.3 },
    // just a stroke or two with one paw, lower down (about face height),
    // then the paw goes back down
    "sit-paw": { pose: "sit", paw: 1, eye: 1.02, lookY: 1, earL: -3, earR: -3, tailAmp: 3, tailSpeed: 0.8, drift: 0.2, blinkEvery: 5, saccade: 0.3 },
    "sit-startled": { pose: "sit", eye: 1.2, rough: 0.6, spark: 1, earL: -10, earR: -10, tailAmp: 0, drift: 0, blinkEvery: 30, saccade: 0 },

    // --- walking: side view on four legs, head turned toward us (the rig faces
    // right; cat.setFacing mirrors her, cat.setPace sets the leg speed)
    // at ease: head low, the tail trailing low and loose behind her
    walk: { pose: "walk", turn: 0.45, lookX: 2, lookY: 1, hy: 9, eye: 1, rough: 0.9, earL: 5, earR: 4, tailAmp: 4, tailSpeed: 0.8, tailSway: 1, drift: 0.25, blinkEvery: 4, saccade: 0.5, breathe: 0.4 },
    // proud: tail up like a flag, stiff, just the tip bent, chest out, head
    // held high, ears perked, a springy step
    "walk-proud": { pose: "walk", turn: 0.4, lookX: 2.5, lookY: -2, hy: -24, eye: 1.05, rough: 0.85, earL: -12, earR: -14, tailBase: 73, tailCurl: -3, tailTip: 1, tailAmp: 0.5, tailSpeed: 0.8, tailSway: 0.12, chest: 1, bounce: 1.9, drift: 0.2, blinkEvery: 5, saccade: 0.4, breathe: 0.4 },
    // chasing: flat out, head forward, ears back, the tail streaming behind
    "walk-chase": { pose: "walk", run: 1, turn: 0.5, lookX: 1.5, lookY: 0, hx: 10, hy: 6, eye: 1.1, rough: 0.8, earL: 8, earR: 12, tailBase: 2, tailCurl: -4, tailAmp: 2, tailSpeed: 2, tailSway: 0.45, bounce: 1.4, drift: 0, blinkEvery: 20, saccade: 0, breathe: 0.4 },

    // a happy dash for no reason: head and tail up, ears perked, bounding
    "walk-run": { pose: "walk", run: 1, turn: 0.4, lookX: 1, lookY: -1, hx: 5, hy: -8, eye: 1.06, rough: 0.9, earL: -6, earR: -8, tailBase: 38, tailCurl: -3, tailAmp: 3, tailSpeed: 1.6, tailSway: 0.6, bounce: 1.8, drift: 0.1, blinkEvery: 6, saccade: 0.2, breathe: 0.4 },

    // --- before a chase: front down, rear up, staring at something, perfectly
    // still but for the tip of the tail; then she sinks lower (haunch)
    focus: { pose: "crouch", eye: 1.1, rough: 0.6, lookX: 1.6, lookY: 2, earL: -6, earR: -8, tailAmp: 3.5, tailSpeed: 0.8, drift: 0, blinkEvery: 20, saccade: 0, breathe: 0.35, haunch: 1 },
    // --- a big, slow stretch: front legs far out in front, chest down low,
    // rump and tail up, eyes squeezed shut, ears back
    stretch: { pose: "crouch", stretch: 1, closed: 1, hy: 0, tilt: -6, earL: 14, earR: 18, tailBase: 6, tailCurl: 1.5, tailAmp: 1.2, tailSpeed: 2.6, drift: 0, blinkEvery: 999, saccade: 0, breathe: 1.6, breatheSpeed: 0.6 },
    // --- standing there, half turned to us, tail up: something has caught her
    // attention (on a walk, or instead of a chase)
    stand: { pose: "stand", earL: -3, earR: -3, tailAmp: 2.5, tailSpeed: 0.7, drift: 0.7, blinkEvery: 4, saccade: 0.7, breathe: 0.8 },
    // --- on her back, playing: paws in the air
    "back-play": { pose: "back", play: 1, eye: 1.04, rough: 0.9, earL: 2, earR: 2, tailAmp: 4, tailSpeed: 0.9, drift: 0.8, blinkEvery: 4, saccade: 0.6, breathe: 1.3 },
    "back-petted": { pose: "back", play: 0.6, happy: 1, purr: 1, earL: 8, earR: 8, tailAmp: 5, tailSpeed: 1.2, drift: 0.8, saccade: 0, breathe: 1.4 },
    // puffed up into one round ball, tipped over backwards (upside down),
    // floating off: not quite what she had in mind. Worried eyes on the
    // ground she's leaving, ears out
    ball: { pose: "sit", eye: 1.04, rough: 0.85, slant: 10, lookY: -3, earL: 24, earR: 20, tailAmp: 9, tailSpeed: 2.2, tailCurl: 2, drift: 0.3, blinkEvery: 2.8, saccade: 0.6, breathe: 1.6, breatheSpeed: 1.4 },
    held: { pose: "sit", eye: 1.16, rough: 0.7, spark: 1, drift: 0, blinkEvery: 20, saccade: 0, tailAmp: 1.5, tailSpeed: 0.8, tailBase: -86, tailCurl: -9, earL: 10, earR: 10 },

    // --- lying: made for the flat pose. The ear lies flat to the side most of
    // the time (earR 0) and only perks up when something catches her
    // attention; the eyes barely change size, the mood is in lids and tail.
    lie: { pose: "loaf", tailAmp: 3, tailSpeed: 0.7, breathe: 1.3, breatheSpeed: 0.8, drift: 0.6, blinkEvery: 5, saccade: 0.7 },
    "lie-content": { pose: "loaf", lid: 0.4, purr: 0.35, earR: 4, tailAmp: 2, tailSpeed: 0.5, breathe: 1.5, breatheSpeed: 0.7, drift: 0.4, blinkEvery: 3.5, saccade: 0.3 },
    "lie-watch": { pose: "loaf", eye: 1.04, earR: -30, tailAmp: 6, tailSpeed: 1.8, tailCurl: 2, drift: 0.8, blinkEvery: 6, saccade: 1.6 },
    "lie-tired": { pose: "loaf", lid: 0.55, eyeY: 1, earR: 6, tailAmp: 1.5, tailSpeed: 0.45, tailCurl: -3, breathe: 1.6, breatheSpeed: 0.6, drift: 0.3, blinkEvery: 2.6, saccade: 0.3 },
    "lie-petted": { pose: "loaf", happy: 1, purr: 1, earR: 4, tailAmp: 4, tailSpeed: 1.2, drift: 0.3, saccade: 0 },
    "lie-startled": { pose: "loaf", eye: 1.07, rough: 0.6, spark: 1, earR: -34, tailAmp: 0, drift: 0, blinkEvery: 30, saccade: 0 },
    sleep: { pose: "loaf", closed: 1, earR: 8, breathe: 2.2, breatheSpeed: 0.5, drift: 0.15, tailAmp: 0.6, tailSpeed: 0.25, tailWrap: 1, blinkEvery: 999, saccade: 0 },
    // fast asleep, all stretched out: the tail lies straight and flat on the floor
    "sleep-flat": { pose: "loaf", closed: 1, earR: 10, breathe: 2.4, breatheSpeed: 0.45, drift: 0.1, tailAmp: 0.4, tailSpeed: 0.2, tailFlat: 1, blinkEvery: 999, saccade: 0 },
  };

  // parameters that should change quickly (rate per second; default 3.2)
  const FAST = { happy: 16, closed: 9, spark: 14, eye: 7, lid: 6, purr: 10, scratch: 6, paw: 6, run: 9, haunch: 2.2, stretch: 1.3, leap: 12, gather: 10 };

  // ---------------------------------------------------------------------------
  // Pose geometry
  // ---------------------------------------------------------------------------
  // the sitting head; the other poses with it show it smaller (headScale)
  const HEAD = {
    skull: "M-60 6 C -62 -24, -38 -42, -2 -42 C 34 -43, 60 -24, 58 4 C 57 30, 34 42, 0 42 C -34 42, -58 32, -60 6 Z",
    ears: [
      // each ear has a root reaching deep into the skull, so turning it never
      // opens a gap; earRange clamps how far it may turn
      { d: "M-55 -16 C -55 -40, -52 -58, -44 -77 C -35 -63, -27 -50, -19 -38 L -24 -8 L -50 -2 Z", pivot: [-40, -28] },
      { d: "M54 -17 C 55 -41, 51 -57, 42 -75 C 34 -61, 26 -49, 18 -39 L 23 -8 L 50 -2 Z", pivot: [38, -29] },
    ],
    earRange: [-22, 42],
    eyes: [{ x: -36, y: 4, r: 19.5 }, { x: 38, y: 2, r: 21 }],
    ticks: [[-66, 20], [68, 17]],
    fangs: [1, 27, 1, 11], // x, y, scale, half the gap between the fangs
    letter: [1, 30, 1.15], // where she holds a letter in her mouth (its top edge), and its size
  };

  const POSES = {
    // Wide round head on a long bean of a body, thick tail on the side.
    sit: {
      origin: [120, 0],
      pivotX: 120,
      neck: [0, 130],
      headCenter: [0, -36],
      scruff: [0, 54],
      ...HEAD,
      // yawning: where the mouth opens (top middle), how wide and deep it gets
      // at most, how far it moves up into the face while open, how far the
      // eyes move up, and how far the head lifts (px). With the head tipped
      // back the ears fold back toward their roots (earRoot: their base line)
      // and sink a little (earDrop). roll: how far the head tilts to one side
      // (deg), back: how much shorter it looks tipped back (0..1).
      yawn: { x: 1, y: 19, w: 21, h: 22, up: 12, eyeUp: 15, lift: 9, roll: 7, back: 0.2, earRoot: -22, earDrop: 7, chin: 42 },
      // eating (cat.chew): the little chewing mouth, where the yawn opens
      smack: { w: 12, h: 8, nod: 1.8 },
      // the underside is drawn a touch lower on the left: the fur filter pulls
      // the right side down, so on screen it comes out flat on the floor
      body: "M-21 124 C -23 160, -30 196, -30 216 C -30 228, -25 231.8, -14 231.8 C -4 231.8, 4 230.6, 12 230.2 C 23 230, 30 229, 29.5 214 C 28 194, 22 160, 20 124 Z",
      bodyTop: 124,
      // puffed up into a ball (cat.setBall): the body swells into one big
      // round ball that her head sinks into, only the ears sticking out (the
      // same five curves as the body, so it blends). ball: its middle and
      // radius (scene px); legs: four little stubs on it, each a direction
      // from its middle (x to the side, y up, z toward us)
      ball: "M-16 43.4 C -63 51.7, -95.8 94.5, -91.6 142 C -88 183.5, -57 217.4, -16 224.6 C -5.4 226.5, 5.4 226.5, 16 224.6 C 57 217.4, 88 183.5, 91.6 142 C 95.8 94.5, 63 51.7, 16 43.4 Z",
      ballAt: [120, 134, 92],
      ballLegs: [[-0.34, -0.86, 0.38], [0.34, -0.86, 0.38], [-0.5, -0.8, -0.32], [0.5, -0.8, -0.32]],
      // the hidden neck: its top is deep inside the head (head coords, half
      // width w), its bottom deep inside the body (this far below bodyTop)
      neckJoin: { top: 12, w: 19, bottom: 22 },
      // front legs for scratching: chunky, they grow out of the top of the
      // chest right under the head and reach up in front of it (they're closer
      // to the screen). A stroke starts above the head between the ears and
      // drags down over the face; x is the paw's distance from the middle at
      // the top and at the bottom of a stroke.
      arms: { shoulder: [10, 158], top: 42, bottom: 124, x: [13, 19], width: [24, 17], paw: 10.5 },
      // thin where it grows out of her, swelling into a round club at the tip
      // (widths: at the root, halfway and at the tip)
      tail: { base: [-20, 226], angle: 180, curl: 11, n: 10, len: 9.5, widths: [10, 19, 24] },
      // little hind feet, tucked away inside the body while she sits; when
      // she's picked up they slide out below her and dangle, swinging a beat
      // behind the body like loose weights. x: each hip, hip: hip height,
      // len: how far a foot hangs out, width: at the hip and the foot
      feet: { x: [-15, 15], hip: 216, len: 26, width: [17, 13] },
      hearts: [120, 26],
      tiltScale: 1, depth: 1,
    },
    // Two soft blobs: a big body dome and a smaller head blob in front of it,
    // lower and overlapping. One ear on the head, the tail rising from the dome.
    loaf: {
      origin: [0, 0],
      pivotX: 120,
      neck: [125, 199],
      headScale: 1.4, // a big head: everything in the head group is drawn this much larger
      headCenter: [0, 0],
      scruff: [120, 140],
      // a flat, wide oval resting on the floor
      skull: "M-64 -2 C -64 -17, -35 -26, 2 -26 C 39 -26, 68 -17, 68 -2 C 68 14, 42 23, 2 23 C -38 23, -64 14, -64 -2 Z",
      ears: [
        // lies flat to the side, pointing out over the head's top-right corner
        // (as in the reference); perks up when she's alert. Its root reaches
        // deep into the head.
        { d: "M38 -17 C 50 -22, 62 -25, 76 -25 C 73 -18, 70 -12, 65 -6 L 50 0 L 36 -6 Z", pivot: [54, -12] },
      ],
      earRange: [-36, 14],
      // same round rings as when sitting (the head is drawn 1.4x, so this is
      // about the sitting size on screen), low on the face, wide apart
      eyes: [{ x: -21, y: 1, r: 13 }, { x: 31, y: 0, r: 13.5 }],
      ticks: [[-46, 9], [59, 4]],
      fangs: [5, 15.5, 0.95, 9.5], // x, y, scale, half the gap between the fangs
      // a smaller mouth (the head is drawn 1.4x), it has to fit in the flat head
      // smacking her lips in her sleep: how wide and deep the little mouth gets,
      // and how far her head nods along (px)
      smack: { w: 9, h: 6, nod: 1.3 },
      yawn: { x: 5, y: 8.5, w: 11.5, h: 10, up: 5, eyeUp: 7.5, lift: 6, roll: 3, back: 0.12, earRoot: -10, earDrop: 3, chin: 23 },
      // round dome, its underside bulging down too
      body: "M14 186 C 16 166, 38 144, 64 134 C 82 127, 96 124, 110 124 C 136 124, 160 137, 173 155 C 184 170, 187 188, 180 201 C 170 216, 140 222, 104 222 C 66 222, 30 214, 19 204 C 13 198, 12 192, 14 186 Z",
      bodyTop: 126,
      // lying: an S-curve with a hooked tip (curl changes along the tail);
      // asleep (tailWrap): from the rear, along the floor in front of her
      tail: {
        base: [102, 130], angle: 256, curl: 13, curl2: -12, n: 11, len: 9.4, widths: [14, 23, 27],
        // asleep: curls around her rear, then tucks forward along the floor
        wrap: { base: [36, 170], angle: 200, curl: -21.6, curl2: -1.5, widths: [18, 18, 19] },
        // fast asleep (tailFlat): from under her rear, straight out along the
        // floor; wide where it leaves her, tapering to a little point. It dips
        // slightly as it thins, so its underside stays flat on the floor. It
        // reaches out past the left of her box (the window has room there).
        flat: { base: [86, 212], angle: 176.5, curl: 0, curl2: 0, len: 11, widths: [30, 20, 4] },
      },
      hearts: [180, 150],
      tiltScale: 0.25, depth: 0.35,
    },
    // Side view, facing right: one soft, organic shape. The body has no outline
    // of its own: every frame it's drawn from where the tail and legs are (see
    // walkTorso), so the back runs on into the tail, the rump into the hind
    // legs, the chest into the front legs, and the belly is one arch between
    // them. All of it goes through a merge filter (furgoo). The big sitting head sits low on the chest (no neck), turned
    // three-quarters toward us so both ring eyes show.
    walk: {
      mirror: true, // drawn facing right; mirrored when she faces left
      origin: [0, 0],
      pivotX: 120,
      neck: [168, 129],
      headScale: 0.9,
      headCenter: [0, 0],
      scruff: [150, 99],
      ...HEAD,
      // the few soft points the outline passes between legs and tail
      torso: { rump: [42, 170], chest: [190, 168], nape: [146, 126], back: [98, 131], belly: 195 },
      // turning around, seen from the front (see turning): how thick she is at
      // the rump and the chest (x, y, half width, half height)
      front: [[76, 168, 39, 37], [158, 166, 36, 40]],
      bodyTop: 127,
      // legs: hip x, near or far side (far legs sit a touch higher), and where
      // in the stride they are. A lateral walk like a real cat: back left,
      // front left, back right, front right, each a quarter cycle apart.
      legs: [
        // (gallop: the hind legs push almost together, then the front ones)
        { x: 76, far: true, phase: 0.5, gallop: 0.12, hind: true },
        { x: 170, far: true, phase: 0.75, gallop: 0.6 },
        { x: 66, far: false, phase: 0, gallop: 0, hind: true },
        { x: 160, far: false, phase: 0.25, gallop: 0.48 },
      ],
      // leg width at the body and at the foot (near legs, far legs)
      legWidth: { near: [30, 16], far: [24, 13] },
      hip: 193, // hip/shoulder height (well inside the body, so they grow out of it)
      stride: 10, // how far a foot swings forward/back
      step: 6, // how high a foot lifts
      runStride: 23, runStep: 11, // the same, galloping
      // trails out of the rump, rising in one easy curve
      tail: { base: [57, 144], angle: 192, curl: 3, curl2: 11, n: 10, len: 8.4, widths: [9, 15, 17] },
      hearts: [150, 87],
      tiltScale: 0.6, depth: 1,
    },
    // Focused on something, about to run off: a tall round back with the rear
    // up, the front pressed down, the face low over the front paws.
    crouch: {
      mirror: true,
      origin: [0, 0],
      pivotX: 120,
      neck: [160, 180],
      headScale: 0.74,
      headCenter: [0, 0],
      scruff: [140, 120],
      ...HEAD,
      body: "M46 130 C 52 104, 78 76, 112 76 C 144 76, 162 100, 176 130 C 192 142, 206 166, 203 190 C 201 206, 184 212, 160 211 C 142 210, 130 200, 112 199 C 102 199, 98 206, 88 208 C 74 211, 58 210, 51 204 C 45 192, 48 166, 49 152 C 49 144, 44 140, 46 130 Z",
      bodyTop: 76,
      limbs: [
        { from: [88, 190], via: [92, 206], to: [93, 224], w: [28, 15] },
        { from: [62, 188], via: [60, 206], to: [61, 224], w: [30, 16] },
        { from: [150, 196], via: [153, 210], to: [157, 224], w: [28, 16] },
        { from: [184, 194], via: [190, 206], to: [194, 222], w: [28, 16] },
      ],
      near: [false, true, true, false], // which limbs are on the near side
      front: [[90, 142, 44, 62], [158, 178, 40, 34]],
      coils: true,
      tail: { base: [56, 128], angle: 222, curl: 4, curl2: 11, n: 10, len: 7, widths: [22, 19, 18] },
      // stretching (cur.stretch) she's blended into this: the front legs far
      // out along the floor, the chest down low between them, the back sloping
      // up to a big round rump on short thick hind legs. (The body has the
      // same commands as the crouching one, so the two blend point by point.)
      // Her size is the walking one: the same head, about the same body, only
      // tipped forward and a little rounder and shorter, cozy.
      stretched: {
        body: "M48 140 C 46 112, 66 100, 90 104 C 116 108, 140 140, 164 168 C 178 180, 190 192, 188 206 C 186 216, 172 220, 158 218 C 144 216, 132 208, 120 202 C 110 198, 104 198, 98 198 C 84 200, 66 200, 56 194 C 46 186, 44 172, 44 160 C 44 152, 48 146, 48 140 Z",
        bodyTop: 104,
        neck: [154, 186],
        headScale: 0.9, // her walking head, resting low over her paws
        limbs: [
          { from: [92, 190], via: [93, 208], to: [94, 225], w: [30, 16] },
          { from: [68, 188], via: [67, 208], to: [66, 225], w: [34, 18] },
          { from: [158, 208], via: [188, 220], to: [214, 226], w: [32, 17] },
          { from: [170, 204], via: [196, 216], to: [224, 224], w: [28, 16] },
        ],
        tail: { base: [58, 114] },
      },
      hearts: [160, 120],
      tiltScale: 0.5, depth: 1,
    },
    // Standing half turned to us, in her walking proportions: the same big head
    // and stubby legs, a round arched back, everything narrowing a little down
    // to the feet, the tail straight up.
    stand: {
      mirror: true,
      origin: [0, 0],
      pivotX: 118,
      neck: [156, 127],
      headScale: 0.9,
      headCenter: [0, 0],
      scruff: [146, 98],
      ...HEAD,
      body: "M56 140 C 57 114, 78 97, 102 98 C 122 99, 132 112, 142 124 L 184 132 C 192 150, 190 168, 182 186 C 178 196, 174 202, 171 208 L 122 209 C 120 201, 114 197, 107 197 C 100 197, 97 203, 94 210 L 66 210 C 61 192, 55 164, 56 140 Z",
      bodyTop: 98,
      limbs: [
        { from: [104, 188], via: [104, 204], to: [104, 219], w: [24, 13] },
        { from: [78, 192], via: [78, 207], to: [79, 223], w: [32, 17] },
        { from: [134, 190], via: [132, 206], to: [131, 221], w: [27, 14] },
        { from: [160, 188], via: [158, 206], to: [154, 223], w: [32, 17] },
      ],
      near: [false, true, false, true],
      front: [[92, 152, 36, 52], [152, 166, 36, 42]],
      tail: { base: [64, 130], angle: 262, curl: 0.5, curl2: -7, n: 10, len: 8.8, widths: [9, 15, 17] },
      hearts: [150, 70],
      tiltScale: 0.8, depth: 1,
    },
    // Lying on her back, playing: her big head on its side (eyes one above the
    // other), a round belly, stubby legs in the air, both front paws
    // held up at her chest, the tail lying out behind her on the floor, its tip curling
    // up. What the legs do: see playFrame.
    back: {
      mirror: true,
      origin: [0, 0],
      pivotX: 110,
      neck: [177, 181],
      headScale: 0.84,
      headRot: 76,
      headCenter: [0, 0],
      scruff: [130, 170],
      ...HEAD,
      eyes: [{ x: -32, y: 1, r: 18.5 }, { x: 34, y: 0, r: 19.5 }], // a bit further in: her chin is in view
      ticks: [[-66, 4], null], // (the lower ones would stick into the floor)
      body: "M40 197 C 38 168, 50 147, 72 144 C 92 142, 98 163, 112 173 C 124 180, 140 174, 154 175 C 168 180, 172 190, 169 206 C 167 222, 156 231, 138 231 L 78 231 C 56 231, 42 219, 40 197 Z",
      bodyTop: 149,
      // hind (low, up), front (near, far: a bit smaller, close beside it)
      limbs: [
        { from: [60, 208], via: [42, 196], to: [34, 182], w: [40, 18] },
        { from: [68, 182], via: [56, 146], to: [78, 124], w: [54, 19] },
        { from: [116, 196], via: [119, 164], to: [103, 145], w: [32, 18] },
        { from: [136, 194], via: [141, 162], to: [128, 143], w: [26, 16] },
      ],
      tail: { base: [72, 217], angle: 179, curl: 0, curl2: 18, n: 11, len: 9, widths: [13, 18, 21], lies: true },
      hearts: [150, 140],
      tiltScale: 1, depth: 0.2,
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
  const smooth = (a, b, v) => {
    const x = clamp((v - a) / (b - a), 0, 1);
    return x * x * (3 - 2 * x);
  };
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

  // closed outline of a chain with a width at each point (a tail that's thin
  // at the root and thick at the tip, or the other way round); the far end is
  // left flat, a round tip circle caps it
  function ribbonPath(pts, widths) {
    const n = pts.length;
    const L = [], R = [];
    for (let i = 0; i < n; i++) {
      const a = pts[Math.max(0, i - 1)], b = pts[Math.min(n - 1, i + 1)];
      const dx = b[0] - a[0], dy = b[1] - a[1];
      const len = Math.hypot(dx, dy) || 1;
      const nx = -dy / len, ny = dx / len, h = widths[i] / 2;
      L.push([pts[i][0] + nx * h, pts[i][1] + ny * h]);
      R.push([pts[i][0] - nx * h, pts[i][1] - ny * h]);
    }
    R.reverse();
    return smoothPath(L) + smoothPath(R).replace(/^M/, " L") + " Z";
  }

  // closed, slightly irregular hand-drawn ring; mix (0..1) blends it into the
  // mirror image of another one (seed2)
  // With w it's the brushed line drawn along that ring instead (a band, w
  // wide on average): heavier down at the lower left, where the brush
  // presses, lighter at the upper right.
  function ringPath(r, seed, rough, t, seed2 = 0, mix = 0, w = 0) {
    const n = 24;
    const wob = (a, sd) =>
      0.05 * Math.sin(2 * a + sd) +
      0.03 * Math.sin(3 * a + sd * 1.7 + t * 0.5) +
      0.018 * Math.sin(5 * a + sd * 2.3 - t * 0.3);
    const ring = (off) => {
      const pts = [];
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2;
        const k = 1 + rough * (mix ? lerp(wob(a, seed), wob(Math.PI - a, seed2), mix) : wob(a, seed));
        const rr = r * k + off * (w / 2) * (1 + 0.3 * Math.cos(a - 2.3) + 0.08 * Math.sin(3 * a + seed));
        pts.push([Math.cos(a) * rr, Math.sin(a) * rr]);
      }
      return smoothRing(pts);
    };
    // (the inside edge makes a hole: its fill-rule is evenodd)
    return w ? ring(1) + " " + ring(-1) : ring(0);
  }

  function smoothRing(pts) {
    const n = pts.length;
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
  // Fangs: two tiny white vampire fangs below the face, no mouth. Off by
  // default; main.js switches them on now and then for a while (cat.setFangs).
  // ---------------------------------------------------------------------------
  function fangsPath(gap) {
    let d = "";
    for (const side of [-1, 1]) {
      const x0 = side * gap;
      d += `M${x0 - 2.3} 0 L${x0 + 2.3} 0 L${x0 + side * 0.4} 6.2 Z `;
    }
    return d;
  }

  const lerp = (a, b, k) => a + (b - a) * k;

  // Her head isn't quite symmetric, and facing left it's the mirror image.
  // Turning around it blends from one into the other: the points of a path,
  // and the same path with them moved toward those of another one.
  const pathPts = (d) => (d.match(/-?[\d.]+/g) || []).map(Number);
  function pathMix(d, a, b, k) {
    let i = 0;
    return d.replace(/-?[\d.]+/g, () => { const v = f2(lerp(a[i], b[i], k)); i++; return v; });
  }
  const mirrored = (pts) => pts.map((v, i) => (i % 2 ? v : -v));
  // the mirrored skull (a closed path of four curves), its points in the same
  // order as the skull's own: run backwards, starting half way round
  function mirroredSkull(pts) {
    const q = [];
    for (let i = 0; i < pts.length; i += 2) q.push([-pts[i], pts[i + 1]]);
    q.reverse().pop();
    return [...q.slice(6), ...q.slice(0, 7)].flat();
  }

  // ---------------------------------------------------------------------------
  // A letter: a small cream envelope with its flap and a little pink heart
  // seal. Its origin is the middle of its top edge, where she bites it.
  // ---------------------------------------------------------------------------
  function letterShape(parent) {
    el("rect", { class: "letter-paper", x: -18, y: -3, width: 36, height: 22, rx: 2.4 }, parent);
    el("path", { class: "letter-flap", d: "M-16.6 -1.4 L0 11 L16.6 -1.4" }, parent);
    el("path", {
      class: "letter-seal", transform: "translate(0 12.5) scale(0.3)",
      d: "M0 7 C -5 3.5, -10 0, -9.2 -4.4 C -8.4 -8.6, -3 -9.4, 0 -5 C 3 -9.4, 8.4 -8.6, 9.2 -4.4 C 10 0, 5 3.5, 0 7 Z",
    }, parent);
    return parent;
  }
  // her mouth over the letter's top edge (letter coords): the paper is clipped
  // to below a little "ω", two soft bumps of her upper lip pressing it down on
  // either side of the middle, so its top edge disappears into her mouth
  const LETTER_CLIP =
    "M-40 -1.5 L-22 -1.5 C -15.5 -1.5, -9.5 3.4, -4.7 3.4 C -2.2 3.4, -0.7 2.1, 0 0.9 " +
    "C 0.7 2.1, 2.2 3.4, 4.7 3.4 C 9.5 3.4, 15.5 -1.5, 22 -1.5 L40 -1.5 L40 60 L-40 60 Z";
  // the same "ω" as a strip just above it (a touch over the paper's edge, so
  // where the grain pushes it up no clean edge shows below it)
  const LETTER_LIP =
    "M-26 -0.8 L-22 -0.8 C -15.5 -0.8, -9.5 4.1, -4.7 4.1 C -2.2 4.1, -0.7 2.8, 0 1.6 " +
    "C 0.7 2.8, 2.2 4.1, 4.7 4.1 C 9.5 4.1, 15.5 -0.8, 22 -0.8 L26 -0.8 L26 -6 L-26 -6 Z";

  // ---------------------------------------------------------------------------
  // Yawning mouth: small, smooth, filled shapes with no outlines. The opening
  // is a soft egg, a little wider near the top; inside it a tongue lies in the
  // bottom and four tiny fangs point in from the edge, for depth (both are
  // clipped to the opening). o = how open (0..1); W, H = its size at full
  // stretch.
  // ---------------------------------------------------------------------------
  function mouthShape(W, H, o) {
    const hw = (W * (0.6 + 0.4 * smooth(0, 0.7, o))) / 2, h = H * o;
    const k = 0.5523, my = 0.42 * h; // widest point, a little above the middle
    const d =
      `M0 0 C${f2(k * hw)} 0 ${f2(hw)} ${f2(my - k * my)} ${f2(hw)} ${f2(my)} ` +
      `C${f2(hw)} ${f2(my + k * (h - my))} ${f2(k * hw)} ${f2(h)} 0 ${f2(h)} ` +
      `C${f2(-k * hw)} ${f2(h)} ${f2(-hw)} ${f2(my + k * (h - my))} ${f2(-hw)} ${f2(my)} ` +
      `C${f2(-hw)} ${f2(my - k * my)} ${f2(-k * hw)} 0 0 0 Z`;
    // fangs: two at the top pointing down, two smaller at the bottom pointing
    // up; they start just outside the edge (the clip trims them) and grow in
    // as the mouth opens
    // (shrinking faster than the mouth, so the little lying mouth isn't crowded)
    const s = Math.min(1.4, (W * W) / 220) * smooth(0.2, 0.65, o);
    const edge = (r) => Math.sqrt(Math.max(0, 1 - r * r));
    let fangs = "";
    for (const side of [-1, 1]) {
      const ux = side * hw * 0.5, uy = my * (1 - edge(0.5));
      fangs += `M${f2(ux - 1.6 * s)} ${f2(uy - 1)} L${f2(ux + 1.6 * s)} ${f2(uy - 1)} L${f2(ux + side * 0.2 * s)} ${f2(uy + 3.2 * s)} Z `;
      const lx = side * hw * 0.42, ly = my + (h - my) * edge(0.42);
      fangs += `M${f2(lx - 1.2 * s)} ${f2(ly + 1)} L${f2(lx + 1.2 * s)} ${f2(ly + 1)} L${f2(lx - side * 0.15 * s)} ${f2(ly - 2.2 * s)} Z `;
    }
    return { d, hw, h, fangs };
  }

  // the convex hull of some points, as a closed soft outline
  function hullPath(pts) {
    const p = [...pts].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    const half = (list) => {
      const h = [];
      for (const q of list) {
        while (h.length > 1) {
          const [a, b] = [h[h.length - 2], h[h.length - 1]];
          if ((b[0] - a[0]) * (q[1] - a[1]) - (b[1] - a[1]) * (q[0] - a[0]) > 0) break;
          h.pop();
        }
        h.push(q);
      }
      h.pop();
      return h;
    };
    const h = [...half(p), ...half(p.reverse())];
    return "M" + h.map((q) => `${f2(q[0])} ${f2(q[1])}`).join(" L") + " Z";
  }

  // a filled limb along a quadratic curve from (x0,y0) via (cx,cy) to (x1,y1),
  // w0 wide at the start and w1 at the end, with a round end
  function taper(x0, y0, cx, cy, x1, y1, w0, w1) {
    const norm = (dx, dy) => {
      const l = Math.hypot(dx, dy) || 1;
      return [-dy / l, dx / l];
    };
    const n0 = norm(cx - x0, cy - y0), n1 = norm(x1 - cx, y1 - cy);
    const nc = norm(x1 - x0, y1 - y0);
    const wm = (w0 + w1) / 2, r = w1 / 2;
    const P = (x, y, n, w, s) => `${f2(x + n[0] * (w / 2) * s)} ${f2(y + n[1] * (w / 2) * s)}`;
    return (
      `M${P(x0, y0, n0, w0, 1)} Q${P(cx, cy, nc, wm, 1)} ${P(x1, y1, n1, w1, 1)} ` +
      `A${f2(r)} ${f2(r)} 0 0 0 ${P(x1, y1, n1, w1, -1)} ` +
      `Q${P(cx, cy, nc, wm, -1)} ${P(x0, y0, n0, w0, -1)} Z`
    );
  }

  // The walking body: one closed outline through the tail and the legs.
  // tail: { p, d, w } a point a little up the tail, its direction and width;
  // hind, front: { l, r, y }, the outer edges of each pair of legs at the knee;
  // at(x, y): moves a torso point along with the bobbing, rocking body
  function walkTorso(P, tail, hind, front, at) {
    const T = P.torso;
    const [tx, ty] = tail.p, [dx, dy] = tail.d, h = tail.w / 2;
    const on = (side, down) => `${f2(tx - dy * h * side - dx * down)} ${f2(ty + dx * h * side - dy * down)}`;
    const q = (pt, ox = 0, oy = 0) => at(pt[0] + ox, pt[1] + oy).map(f2).join(" ");
    const b = at((hind.r + front.l) / 2, T.belly)[1];
    const gap = (front.l - hind.r) * 0.2;
    // the rump and the chest lean along with the legs below them
    const lean = (x, leg) => x + (leg - x) * 0.3;
    const rump = [lean(T.rump[0], hind.l) - tail.round * 0.4 + tail.haul, T.rump[1] - tail.round - tail.arch * 0.4], chest = [lean(T.chest[0], front.r) + 8 * tail.proud, T.chest[1] - 4 * tail.proud];
    const v = (x, y) => `${f2(x)} ${f2(y)}`;
    return (
      // down the back of the tail, over the rump, into the hind legs
      `M${on(-1, 0)} C ${on(-1, 22)}, ${q(rump, 0, -18)}, ${q(rump)} ` +
      `C ${q(rump, 0, 20)}, ${v(hind.l - 3, hind.yl - 14)}, ${v(hind.l, hind.yl)} L${v(hind.r, hind.yr)} ` +
      // the belly: one arch from leg to leg
      `C ${v(hind.r + gap, b)}, ${v(front.l - gap, b)}, ${v(front.l, front.yl)} L${v(front.r, front.yr)} ` +
      // up the front legs, the chest, and behind the head
      `C ${v(front.r + 3, front.yr - 14)}, ${q(chest, 0, 18)}, ${q(chest)} ` +
      `C ${q(chest, 0, -24)}, ${q(T.nape, 22, 0)}, ${q(T.nape)} ` +
      // along the back and up into the tail
      `C ${q(T.back, tail.haul * 0.8, -tail.haul * 0.15 - tail.arch)}, ${on(1, 20)}, ${on(1, 0)} Z`
    );
  }

  // ---------------------------------------------------------------------------
  // Pose transitions. Lying down: she sinks into herself and pours out into the
  // puddle. Getting up: the puddle gathers itself and she pops up. Both
  // silhouettes are drawn through a goo filter (blur + alpha threshold) at the
  // same time, so they merge into one soft blob instead of cross-fading.
  // p = progress 0..1.
  // ---------------------------------------------------------------------------
  function transDur(from, to, fast) {
    if (fast) return 0.35;
    if (from === "crouch" && to === "walk") return 0.26; // off she goes
    return { loaf: 0.95, back: 0.75, crouch: 0.6, stand: 0.5, walk: 0.6 }[to] || 0.8;
  }

  function transState(tr, p) {
    const dur = tr.dur;
    const g = Math.sin(Math.PI * clamp((p - 0.06) / 0.84, 0, 1));
    const out = { g };
    if (tr.to === "loaf" || tr.to === "back") {
      // sink: she sags down into herself...
      const k = smooth(0, 0.5, p);
      out[tr.from] = { sx: 1 + 0.3 * k, sy: 1 - 0.55 * k, op: 1 - smooth(0.22, 0.48, p) };
      // ...and pours out sideways into the puddle, spreading a touch too far
      const q = clamp(((p - 0.2) * dur) / 0.7, 0, 1);
      const e = 1 + 2.4 * (q - 1) ** 3 + 1.4 * (q - 1) ** 2; // ease-out-back
      out[tr.to] = { sx: 0.62 + 0.38 * e, sy: 0.82 + 0.18 * e, op: smooth(0.2, 0.45, p) };
    } else {
      // (both upright: quick, so no half-faded body shows)
      const crisp = tr.from !== "loaf" && tr.from !== "back";
      // gather: the puddle pulls itself together...
      const k = smooth(0, 0.4, p);
      out[tr.from] = { sx: 1 - 0.3 * k, sy: 1 + 0.15 * k, op: 1 - (crisp ? smooth(0.3, 0.4, p) : smooth(0.22, 0.5, p)) };
      // ...and pops up into a sitting cat with a little overshoot
      const u = Math.max(0, p - 0.2) * dur;
      const w = Math.exp(-6 * u) * Math.cos(11 * u);
      const sy = 1 - (tr.to === "sit" || tr.to === "walk" ? 0.5 : 0.25) * w;
      out[tr.to] = { sx: 1 / Math.sqrt(Math.max(0.4, sy)), sy, op: crisp ? smooth(0.2, 0.3, p) : smooth(0.2, 0.45, p) };
    }
    return out;
  }

  // ---------------------------------------------------------------------------
  // building
  // ---------------------------------------------------------------------------
  // goo's region has to hold all of her, even picked up while lying and flicked
  // sideways (measured: x -213…413, y -86…449): what's outside it is cut off
  //
  // Filters and the see-through window: every filter here works in sRGB
  // (color-interpolation-filters). Left at the default, linearRGB, the browser
  // converts the pixels to linear light and back, and on a window with nothing
  // behind it that round trip leaves near-invisible pixels as faint light
  // hairlines: the outline of the filter's box, or of an invisible shape in
  // it (a letter's hit area). Their
  // colours are all near black or near white, so sRGB looks the same. And only
  // what actually needs a filter gets one (her fur, her face, the chalk and the goo): a filter that
  // changes nothing still draws its layer through a box of its own.
  function buildDefs(svg, id) {
    const defs = el("defs", {}, svg);
    defs.innerHTML = `
      <filter id="fur${id}" x="-20%" y="-20%" width="140%" height="140%" color-interpolation-filters="sRGB">
        <feTurbulence type="fractalNoise" baseFrequency="0.028" numOctaves="2" seed="4" result="wob" />
        <feDisplacementMap in="SourceGraphic" in2="wob" scale="5" xChannelSelector="R" yChannelSelector="G" result="w" />
        <feTurbulence class="boil" type="fractalNoise" baseFrequency="0.9" numOctaves="2" seed="1" result="grain" />
        <feDisplacementMap in="w" in2="grain" scale="3.2" xChannelSelector="R" yChannelSelector="G" />
      </filter>
      <filter id="furgoo${id}" x="-30%" y="-30%" width="160%" height="160%" color-interpolation-filters="sRGB">
        <feGaussianBlur in="SourceGraphic" stdDeviation="3.2" result="soft" />
        <feColorMatrix in="soft" type="matrix" values="1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 22 -10" result="merged" />
        <feTurbulence type="fractalNoise" baseFrequency="0.028" numOctaves="2" seed="4" result="wob" />
        <feDisplacementMap in="merged" in2="wob" scale="5" xChannelSelector="R" yChannelSelector="G" result="w" />
        <feTurbulence class="boil" type="fractalNoise" baseFrequency="0.9" numOctaves="2" seed="1" result="grain" />
        <feDisplacementMap in="w" in2="grain" scale="3.2" xChannelSelector="R" yChannelSelector="G" />
      </filter>
      <!-- furface: her face (eyes, whiskers, fangs, mouth). Her fur's fine
           grain, so her face lines have the same fuzzy edge as her fur, but
           without its slow wobble, which bends small lines into lumps -->
      <filter id="furface${id}" x="-30%" y="-30%" width="160%" height="160%" color-interpolation-filters="sRGB">
        <feTurbulence class="boil" type="fractalNoise" baseFrequency="0.9" numOctaves="2" seed="1" result="grain" />
        <feDisplacementMap in="SourceGraphic" in2="grain" scale="3.2" xChannelSelector="R" yChannelSelector="G" />
      </filter>
      <!-- chalk: her landing dust. A coarser grain than her fur's,
           softened a touch, so it looks drawn in chalk -->
      <filter id="chalk${id}" x="-30%" y="-30%" width="160%" height="160%" color-interpolation-filters="sRGB">
        <feTurbulence class="boil" type="fractalNoise" baseFrequency="0.7" numOctaves="2" seed="2" result="n" />
        <feDisplacementMap in="SourceGraphic" in2="n" scale="3" xChannelSelector="R" yChannelSelector="G" result="d" />
        <feGaussianBlur in="d" stdDeviation="0.45" />
      </filter>
      <filter id="goo${id}" filterUnits="userSpaceOnUse" color-interpolation-filters="sRGB" x="-220" y="-110" width="680" height="570">
        <feGaussianBlur class="goo-blur" in="SourceGraphic" stdDeviation="0" />
        <feColorMatrix class="goo-alpha" type="matrix" values="1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 1 0" />
      </filter>`;
    return defs;
  }

  // the width of the shut-eye arcs in each rig (5 elsewhere): the lying head
  // is drawn 1.4x larger and the crouching one smaller, so on screen they match
  const LINE_W = { loaf: 3.6, crouch: 6 };
  // ...and of the eye rings (5.6 elsewhere)
  const RING_W = { loaf: 4, crouch: 6.6 };

  function buildEye(parent, defs, e, key, side, poseName) {
    const clipId = `eclip${key}`;
    const cp = el("clipPath", { id: clipId }, defs);
    el("circle", { cx: 0, cy: 0, r: e.r * 1.2 + 4 }, cp);

    const g = el("g", { class: "eye" }, parent);
    const open = el("g", {}, g);
    // the ring: black inside (it pokes out of the head), its brushed line on top
    const outer = el("path", { class: "ring-outer" }, open);
    const ring = el("path", { class: "ring-line" }, open);
    const lid = el("rect", { class: "lid", x: -e.r * 1.4 - 8, y: -e.r * 1.25 - 6, width: e.r * 2.8 + 16, height: 0, "clip-path": `url(#${clipId})` }, open);
    // the shut-eye arcs (^ ^ happy, ︶ ︶ closed) are brushed on: a sliver
    // that's thicker in the middle and thinner at the ends (a filled
    // crescent, outlined for round tips). taper 1: 1.45 w in the middle, 0.4 w
    // at the ends; 0 would be an even line w wide.
    const w = LINE_W[poseName] ?? 5;
    const arc = (half, y, peak, taper) => {
      const h = half + w * 0.25 * taper, t = w * 1.05 * taper;
      return el("path", { class: "lash", "stroke-width": w * (1 - 0.6 * taper),
        d: `M${f2(-h)} ${f2(y)} Q0 ${f2(peak - t)} ${f2(h)} ${f2(y)} Q0 ${f2(peak + t)} ${f2(-h)} ${f2(y)} Z` }, g);
    };
    const happy = arc(e.r * 0.82, e.r * 0.28, -e.r * 0.95, 1);
    const closed = arc(e.r * 0.85, -1, e.r * 0.62, 0.5); // (asleep: a softer taper)
    // surprise marks radiate from the outer top of each eye
    const spark = el("g", { class: "spark" }, g);
    const angles = side < 0 ? [-128, -152] : [-52, -28];
    for (const a of angles) {
      const c = Math.cos(a * DEG), s = Math.sin(a * DEG);
      el("path", { d: `M${f2(c * (e.r + 7))} ${f2(s * (e.r + 7))} L${f2(c * (e.r + 14))} ${f2(s * (e.r + 14))}` }, spark);
    }
    return { g, open, outer, ring, ringW: RING_W[poseName] ?? 5.6, lid, happy, closed, spark, seed: rand(0, 6.28), side, ...e };
  }

  function buildRig(scene, defs, poseName, id) {
    const P = POSES[poseName];
    const root = el("g", { class: `rig rig-${poseName}` }, scene);

    const dangle = el("g", {}, root);
    // merged (furgoo) so the tail and feet melt into the body with soft joins
    const bodySil = el("g", { class: "sil", filter: `url(#furgoo${id})` }, dangle);
    const tail = el("path", { class: "tail" }, bodySil);
    const tailTip = el("circle", { class: "tail-tip", r: P.tail.widths[2] / 2 }, bodySil);
    const body = el("path", { class: "body", d: P.body || "" }, bodySil);
    // her thickness, only there while she's turning around
    const front = (P.front || []).map(() => el("ellipse", { class: "body", rx: 0, ry: 0 }, bodySil));
    // walking up or down: one trunk around her rump, chest and hips
    const trunk = P.legs ? el("path", { class: "body" }, bodySil) : null;
    const nape = P.legs ? el("path", { class: "body" }, bodySil) : null; // … and walking up, her neck
    // a neck hidden behind the head, joining it to the body, so no gap opens
    // when the head lifts or rolls (yawning, nodding)
    const neck = P.neckJoin ? el("path", { class: "neck" }, bodySil) : null;
    const legs = (P.legs || []).map(() => el("path", { class: "leg" }, bodySil));
    // legs and paws of the poses that have their own (drawn in apply)
    const limbs = (P.limbs || []).map(() => el("path", { class: "leg" }, bodySil));
    // dangling feet go behind the body, so they grow out from under it
    const feet = P.feet ? P.feet.x.map(() => bodySil.insertBefore(el("path", { class: "leg" }, bodySil), body)) : null;
    // puffed up into a ball: four little legs on it (behind the ball, so they
    // grow out of it, and go out of sight round the back of it)
    const ballLegs = P.ballLegs ? P.ballLegs.map(() => bodySil.insertBefore(el("path", { class: "leg" }, bodySil), body)) : null;

    const head = el("g", { class: "head" }, dangle);
    const headSil = el("g", { class: "sil", filter: `url(#fur${id})` }, head);
    const earGroup = el("g", {}, headSil);
    const ears = P.ears.map((ear) => {
      const g = el("g", { class: "ear" }, earGroup);
      const path = el("path", { d: ear.d }, g);
      return { g, path, d: ear.d, pts: pathPts(ear.d), pivot: ear.pivot };
    });
    const skull = P.skull ? el("path", { d: P.skull }, headSil) : null;
    let morph = null; // the skull's points, and its mirror image's
    if (P.front) {
      const pts = pathPts(P.skull);
      morph = { pts, to: mirroredSkull(pts) };
    }

    const face = el("g", { class: "face", filter: `url(#furface${id})` }, head);
    const eyes = P.eyes.map((e, i) => buildEye(face, defs, e, `${id}${poseName}${i}`, i === 0 ? -1 : 1, poseName));

    const ticks = el("g", { class: "ticks" }, face);
    const [tl, tr] = P.ticks;
    ticks.innerHTML =
      `<g>${tl ? `<path d="M${tl[0]} ${tl[1]} l-9 -1" /><path d="M${tl[0] + 1} ${tl[1] + 6} l-9 2" />` : ""}</g>` +
      `<g>${tr ? `<path d="M${tr[0]} ${tr[1]} l9 -2" /><path d="M${tr[0] - 1} ${tr[1] + 6} l9 1" />` : ""}</g>`;
    // a letter in her mouth (sitting and walking), its top edge tucked into
    // her mouth (LETTER_CLIP); the fangs (drawn next) bite into it
    let letter = null;
    if (P.letter) {
      const clipId = `lclip${id}${poseName}`;
      el("path", { d: LETTER_CLIP }, el("clipPath", { id: clipId }, defs));
      // (drawn just under her face rather than in it: crisp, out of the
      // face's filter, with the fangs still over it)
      const g = el("g", { class: "letter", "clip-path": `url(#${clipId})` }, head);
      head.insertBefore(g, face);
      const paper = el("g", {}, g);
      // a bit more paper up inside her mouth, so the edge stays tucked in
      // when the letter swings
      el("rect", { class: "letter-paper", x: -18, y: -10, width: 36, height: 9 }, paper);
      // her mouth line over it stays grainy like the rest of her face: a thin
      // strip of her ink along the letter's top edge, in the face's filter
      const lip = el("path", { class: "letter-lip", d: LETTER_LIP }, face);
      letter = { g, paper: letterShape(paper), lip };
    }
    const fangs = el("path", { class: "fangs", d: fangsPath(P.fangs[3]) }, face);

    let mouth = null;
    if (P.yawn) {
      const clipId = `mclip${id}${poseName}`;
      const clip = el("path", {}, el("clipPath", { id: clipId }, defs));
      const g = el("g", { class: "mouth" }, face);
      const inner = el("g", { "clip-path": `url(#${clipId})` }, g);
      mouth = {
        g, clip,
        inside: g.insertBefore(el("path", { class: "mouth-in" }), inner),
        tongue: el("ellipse", { class: "tongue" }, inner),
        teeth: el("path", { class: "mouth-fangs" }, inner),
      };
    }

    // front legs for scratching, drawn in front of the head. Their own
    // silhouette is merged (furgoo) so leg and paw are one soft shape, and the
    // wide top melts into the chest (same ink).
    let arms = null;
    if (P.arms) {
      // lighter toward the paws, the same ink as her chest where they start,
      // so the legs grow out of her body without a seam
      const grad = el("linearGradient", { id: `armtone${id}`, gradientUnits: "userSpaceOnUse", x1: 0, y1: 160, x2: 0, y2: 118 }, defs);
      el("stop", { offset: 0, class: "arm-dark" }, grad);
      el("stop", { offset: 1, class: "arm-light" }, grad);
      const armSil = el("g", { class: "arms", filter: `url(#furgoo${id})`, fill: `url(#armtone${id})` }, dangle);
      arms = [-1, 1].map((side) => ({ side, leg: el("path", { class: "arm" }, armSil), paw: el("circle", { class: "arm" }, armSil), mark: null, wasDragging: false }));
      arms.sil = armSil;
    }

    return { P, root, dangle, tail, tailTip, body, front, trunk, nape, skull, morph, shape: 0, side: 0, neck, legs, limbs, feet, ballLegs, arms, head, earGroup, ears, face, eyes, ticks, tickEls: [...ticks.children], fangs, letter, mouth };
  }

  // ---------------------------------------------------------------------------
  // Floaters: hearts when she's petted. Small, white and clean (no filter).
  // They pop in, float up with a gentle sway and fade out softly.
  // Used by the cat and by the marks window, which takes them over (with
  // their age) when she's moved away, so they stay where they were.
  // ---------------------------------------------------------------------------
  function heartPath() {
    const j = () => rand(-0.7, 0.7);
    return (
      `M${f2(j() * 0.5)} ${f2(7 + j())} ` +
      `C ${f2(-5 + j())} ${f2(3.5 + j())}, ${f2(-10 + j())} ${f2(0 + j())}, ${f2(-9.2 + j())} ${f2(-4.4 + j())} ` +
      `C ${f2(-8.4 + j())} ${f2(-8.6 + j())}, ${f2(-3 + j())} ${f2(-9.4 + j())}, ${f2(j() * 0.5)} ${f2(-5 + j())} ` +
      `C ${f2(3 + j())} ${f2(-9.6 + j())}, ${f2(8.8 + j())} ${f2(-8.6 + j())}, ${f2(9.4 + j())} ${f2(-4.2 + j())} ` +
      `C ${f2(10 + j())} ${f2(0 + j())}, ${f2(5 + j())} ${f2(3.5 + j())}, ${f2(j() * 0.5)} ${f2(7 + j())} Z`
    );
  }

  function floaters(svg) {
    const heartLayer = el("g", { class: "hearts", transform: "translate(0 16)" }, svg);
    const items = [];

    function draw(f) {
      f.el = el("path", { class: "heart", d: f.d }, heartLayer);
      f.el.style.opacity = "0";
      items.push(f);
    }

    function heart(h, age, p) {
      // pop in with a little overshoot, then settle
      const q = Math.min(1, age / 0.32);
      const pop = 1 + 2.2 * (q - 1) ** 3 + 1.2 * (q - 1) ** 2;
      // shrink a little and fade at the end
      const out = smooth(0.62, 1, p);
      const scale = h.size * pop * (1 - 0.25 * out);
      // float up, slowing down; sway and tilt gently
      const rise = 1 - (1 - p) ** 2.2;
      const x = h.x + h.drift * rise + 3.2 * Math.sin(age * 3.4 + h.phase) * smooth(0, 0.3, p);
      const y = h.y - 42 * rise;
      const rot = h.rot + 10 * Math.sin(age * 2.6 + h.phase);
      h.el.setAttribute("transform", `translate(${f2(x)} ${f2(y)}) rotate(${f2(rot)}) scale(${scale.toFixed(3)})`);
      h.el.style.opacity = (smooth(0, 0.08, p) * (1 - out)).toFixed(3);
    }

    return {
      // f: { kind: "heart", t0 (on the clock passed to update), life, … }
      add: draw,
      update(t) {
        for (let i = items.length - 1; i >= 0; i--) {
          const f = items[i];
          const age = t - f.t0;
          if (age < 0) { f.el.style.opacity = "0"; continue; }
          const p = age / f.life;
          if (p >= 1) { f.el.remove(); items.splice(i, 1); continue; }
          heart(f, age, p);
        }
      },
      // is a heart in the air?
      hearts() { return items.some((f) => f.kind === "heart"); },
      // hand them all over (age instead of t0) and forget them here
      take(t) {
        const out = items.map(({ el: e, t0, ...f }) => { e.remove(); return { ...f, age: t - t0 }; });
        items.length = 0;
        return out;
      },
      // take over handed-over floaters, on this clock (seconds)
      adopt(list, t) { for (const { age, ...f } of list) draw({ ...f, t0: t - age }); },
      // seconds until the last one is gone
      left(t) { return items.reduce((m, f) => Math.max(m, f.t0 + f.life - t), 0); },
    };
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
    // From an element's own coordinates to the page's px. Not its
    // getScreenCTM() as it is: WebKit (the webview on macOS) leaves out CSS
    // transforms on the page around the svg, such as the scale her stage is
    // drawn at for her size, so there she'd be off by that. Between two of
    // her own elements it's right everywhere (whatever's left out drops out),
    // and so is where the svg's box is on the page.
    function toPage(node) {
      const own = node.getScreenCTM(), whole = svg.getScreenCTM();
      if (!own || !whole) return null;
      const r = svg.getBoundingClientRect();
      const m = svg.createSVGMatrix();
      m.a = r.width / 240; // (viewBox 0 0 240 256, drawn at that shape)
      m.d = r.height / 256;
      m.e = r.left;
      m.f = r.top;
      return m.multiply(whole.inverse().multiply(own));
    }
    const rigs = {};
    for (const name in POSES) rigs[name] = buildRig(scene, defs, name, id);
    // lying down, her eyes, whiskers and fangs are drawn here, on top of the blob she becomes
    const eyeLayer = el("g", { class: "eye-layer", transform: "translate(0 16)", filter: `url(#furface${id})`, "pointer-events": "none" }, svg);
    const tickLayer = el("g", { class: "ticks" }, eyeLayer);
    let carried = null; // the transition whose face is out here: { trans, R, spare }
    // scratch marks on the "glass": a mark grows behind a dragging paw, and
    // fades once the paw lifts off
    const marks = el("g", { class: "marks", transform: "translate(0 16)" }, svg);

    // hearts (petting): see floaters() above.
    // They belong to the spot on the screen, not to her: when she's moved
    // away they're handed over (takeMarks) and float on where they were.
    const floats = floaters(svg);
    // landing dust: little chalky puffs that skid out sideways from her feet
    // and fade
    const dustLayer = el("g", { class: "dust", transform: "translate(0 16)", filter: `url(#chalk${id})` }, svg);
    const dust = [];
    function puffDust(strength) {
      const n = 2 + Math.round(2 * strength);
      for (let i = 0; i < n; i++) {
        const side = i % 2 ? 1 : -1;
        const c = el("circle", { class: "puff", r: 1 }, dustLayer);
        c.style.opacity = "0";
        dust.push({
          el: c, t0: t, life: rand(0.45, 0.7),
          x: 120 + side * rand(14, 26), y: 229 - rand(0, 4),
          vx: side * rand(28, 60) * (0.6 + strength), vy: -rand(8, 22) * (0.6 + strength), r: rand(2.6, 4.2) * (0.8 + 0.4 * strength),
        });
      }
    }
    function updateDust() {
      for (let i = dust.length - 1; i >= 0; i--) {
        const d = dust[i];
        const p = (t - d.t0) / d.life;
        if (p >= 1) { d.el.remove(); dust.splice(i, 1); continue; }
        // shoots out, then slows right down, like a puff in the air
        const e = 1 - (1 - p) ** 3;
        d.el.setAttribute("cx", f2(d.x + d.vx * 0.35 * e));
        d.el.setAttribute("cy", f2(d.y + d.vy * 0.35 * e));
        d.el.setAttribute("r", f2(d.r * (0.6 + 0.7 * e)));
        d.el.style.opacity = (0.75 * (1 - p) * smooth(0, 0.08, p)).toFixed(3);
      }
    }

    // A letter she puts down: it drops from her mouth, bounces once on the
    // floor in front of her and lies there until it's clicked. Opened, it
    // flies up and unfolds into a note above her head with a few scribbled
    // lines and her paw print; closed, it folds up again and is gone. Both
    // can be clicked (see styles.css), the rest of this layer can't.
    const noteLayer = el("g", { class: "note-layer", transform: "translate(0 16)" }, svg);
    const FLOOR = 231;
    let floorLetter = null; // { el, x, y, s, rot, rest, vy, landed }
    let note = null; // { g, inner, words, H, t0, tc, from, to, x, y, next, side, rot0, rest }

    function dropLetterAt(m) {
      if (floorLetter) floorLetter.el.remove();
      const s = Math.hypot(m.a, m.b) || 1.15;
      const g = letterShape(el("g", { class: "floor-letter" }, noteLayer));
      // a little more to click on than just the paper
      el("rect", { class: "hit", x: -22, y: -8, width: 44, height: 32 }, g);
      floorLetter = {
        el: g, x: m.e, y: m.f, s, rot: (Math.atan2(m.b, m.a) * 180) / Math.PI,
        rest: rand(-9, 9), vy: -40, landed: false,
      };
    }
    function updateFloorLetter(dt) {
      const d = floorLetter;
      if (!d) return;
      const floorY = FLOOR - 16.5 * d.s; // where it lands (its bottom edge a touch below her feet)
      if (!d.landed) {
        d.vy += 1500 * dt;
        d.y += d.vy * dt;
        if (d.y >= floorY) {
          d.y = floorY;
          if (d.vy > 160) d.vy *= -0.28; // one little bounce
          else { d.vy = 0; d.landed = true; }
        }
      }
      d.rot += (d.rest - d.rot) * (1 - Math.exp(-dt * 6));
      d.el.setAttribute("transform", `translate(${f2(d.x)} ${f2(d.y)}) rotate(${f2(d.rot)}) scale(${f2(d.s)})`);
    }

    // wrap a message into short lines (it's a small note)
    function wrapLines(text, max = 17) {
      const out = [];
      for (const para of String(text).split("\n")) {
        let line = "";
        for (const w of para.split(/\s+/).filter(Boolean)) {
          if (line && (line + " " + w).length > max) { out.push(line); line = w; }
          else line = line ? line + " " + w : w;
        }
        out.push(line);
      }
      return out;
    }
    // a slightly wobbly rectangle, like a hand-torn bit of paper
    function paperPath(w, h) {
      const pts = [];
      const side = (x0, y0, x1, y1, n) => {
        for (let i = 0; i < n; i++) {
          const k = i / n;
          pts.push([lerp(x0, x1, k) + rand(-0.8, 0.8), lerp(y0, y1, k) + rand(-0.8, 0.8)]);
        }
      };
      side(-w / 2, -h / 2, w / 2, -h / 2, 6);
      side(w / 2, -h / 2, w / 2, h / 2, 4);
      side(w / 2, h / 2, -w / 2, h / 2, 6);
      side(-w / 2, h / 2, -w / 2, -h / 2, 4);
      return "M" + pts.map((q) => `${f2(q[0])} ${f2(q[1])}`).join(" L") + " Z";
    }
    // a little blossom in the corner of the note, a different one each time
    const BLOOM = { pink: "#f0a3b1", rose: "#e98fa3", blue: "#9cc3e3", lilac: "#c6abe3", butter: "#f5d77e", sun: "#f2c14e" };
    function blossom(parent) {
      const g = el("g", { class: "note-blossom" }, parent);
      const C = BLOOM;
      const petals = (n, draw) => { for (let i = 0; i < n; i++) draw(el("g", { transform: `rotate(${(360 / n) * i})` }, g)); };
      const kind = Math.floor(Math.random() * 3);
      if (kind === 0) {
        // five round petals (forget-me-not / apple blossom), a golden middle
        const col = [C.pink, C.blue, C.lilac][Math.floor(Math.random() * 3)];
        petals(5, (q) => el("ellipse", { cx: 0, cy: -3.6, rx: 2.7, ry: 3, fill: col }, q));
        el("circle", { r: 1.7, fill: C.sun }, g);
      } else if (kind === 1) {
        // cherry blossom: five petals with a notch in each tip
        petals(5, (q) => el("path", { d: "M0 0 C -2.7 -1.4, -3.4 -5, -1.5 -6.6 L0 -5.5 L1.5 -6.6 C 3.4 -5, 2.7 -1.4, 0 0 Z", fill: C.pink }, q));
        el("circle", { r: 1.2, fill: C.rose }, g);
      } else {
        // a little daisy: thin butter-yellow petals around an orange middle
        petals(10, (q) => el("ellipse", { cx: 0, cy: -3.9, rx: 1, ry: 2.6, fill: C.butter }, q));
        el("circle", { r: 1.9, fill: "#e8a24a" }, g);
      }
      return g;
    }

    // Where the note fits. room: where the screen ends, in scene px (her box is
    // 0 … 240 wide, its top at 0): { top, bottom, left, right }. Above her,
    // unless there's no room for it (or it's already below and fits there);
    // moved sideways where the screen ends.
    const NOTE_W = 150;
    function noteSpot(H, room, side) {
      // above her: its bottom edge well clear of her ear tips
      const ABOVE = 2, BELOW = 240, EDGE = 6;
      let x = 120;
      if (room) {
        const spare = { above: ABOVE - H - EDGE - room.top, below: room.bottom - BELOW - H - EDGE };
        if (spare[side] < 0) {
          const other = side === "above" ? "below" : "above";
          if (spare[other] > spare[side]) side = other;
        }
        const half = NOTE_W / 2 + EDGE, lo = room.left + half, hi = room.right - half;
        x = lo > hi ? (lo + hi) / 2 : clamp(120, lo, hi);
      }
      return { side, at: [x, side === "below" ? BELOW + H / 2 : ABOVE - H / 2] };
    }
    // the room around her has changed: it stays where it is for a moment, and
    // if it doesn't fit there it then floats over, unhurried (springs: however
    // often she changes, it never jerks)
    function placeNote(room) {
      const n = note;
      if (!n || n.tc != null) return null;
      const spot = noteSpot(n.H, room, n.side);
      n.side = spot.side;
      n.next = { at: spot.at, when: t + 0.35 };
      return n.side;
    }

    function openNote(text, room) {
      if (note) note.g.remove();
      const lines = wrapLines(text);
      const W = NOTE_W, LH = 19, H = 32 + lines.length * LH + 14;
      const { side, at } = noteSpot(H, room, "above");
      const g = el("g", { class: "note" }, noteLayer);
      const inner = el("g", {}, g);
      const paper = el("g", {}, inner);
      el("path", { class: "note-paper", d: paperPath(W, H) }, paper);
      const words = el("g", { class: "note-words" }, inner);
      const txt = el("text", { class: "note-text", x: -W / 2 + 15, y: -H / 2 + 28 }, words);
      lines.forEach((l, i) => {
        const ts = el("tspan", { x: f2(-W / 2 + 15 + rand(-1.5, 1.5)), dy: i ? LH : 0 }, txt);
        ts.textContent = l;
      });
      // and a little blossom in the corner
      blossom(words).setAttribute("transform", `translate(${W / 2 - 20} ${H / 2 - 17}) rotate(${f2(rand(-25, 25))}) scale(1.3)`);
      const from = floorLetter ? [floorLetter.x, floorLetter.y + 8 * floorLetter.s] : [120, 205];
      const rot0 = floorLetter ? floorLetter.rot : 0;
      if (floorLetter) { floorLetter.el.remove(); floorLetter = null; }
      note = { g, inner, words, H, t0: t, tc: null, from, to: at, x: { x: at[0], v: 0 }, y: { x: at[1], v: 0 }, next: null, side, rot0, rest: rand(-3.5, 3.5) };
      updateNote();
      return side;
    }
    function updateNote(dt = 0) {
      const n = note;
      if (!n) return;
      if (n.next && t >= n.next.when) { n.to = n.next.at; n.next = null; }
      spring(n.x, n.to[0], 16, 8, dt);
      spring(n.y, n.to[1], 16, 8, dt);
      const p = clamp((t - n.t0) / 0.7, 0, 1);
      const k = 1 - (1 - p) ** 3; // flies up, slowing down
      const pop = 1 + 1.6 * (p - 1) ** 3 + 0.6 * (p - 1) ** 2; // unfolds with a little overshoot
      const bob = 1.6 * Math.sin((t - n.t0) * 1.6) * smooth(0.6, 1, p); // then floats gently
      const x = lerp(n.from[0], n.x.x, k);
      let y = lerp(n.from[1], n.y.x, k) + bob;
      const sc = lerp(0.24, 1, k);
      let sy = 0.12 + 0.88 * smooth(0.3, 1, p) * pop;
      let op = 1, wordsOp = smooth(0.55, 1, p);
      if (n.tc != null) {
        // closing: folds shut, rises a little and fades away
        const q = clamp((t - n.tc) / 0.45, 0, 1);
        sy *= 1 - 0.9 * smooth(0, 0.8, q);
        y -= 14 * q;
        op = 1 - smooth(0.35, 1, q);
        wordsOp *= 1 - smooth(0, 0.4, q);
        if (q >= 1) { n.g.remove(); note = null; return; }
      }
      const rot = lerp(n.rot0, n.rest, k);
      n.g.setAttribute("transform", `translate(${f2(x)} ${f2(y)}) rotate(${f2(rot)})`);
      n.inner.setAttribute("transform", `scale(${f2(sc)} ${f2(sc * sy)})`);
      n.words.style.opacity = wordsOp.toFixed(3);
      n.g.style.opacity = op.toFixed(3);
    }

    function startMark(x, y) {
      while (marks.childElementCount > 5) marks.firstChild.remove();
      const g = el("g", { class: "mark" }, marks);
      const lines = [-1, 0, 1].map(() => el("path", {}, g));
      return { g, lines, pts: [[x, y]], spread: rand(3.2, 4.2) };
    }
    // adds the paw's new position to the mark (absolute coordinates: once
    // drawn, a mark never moves with the paw again)
    function updateMark(m, x, y) {
      const l = m.pts[m.pts.length - 1];
      if (Math.hypot(x - l[0], y - l[1]) < 1.5) return;
      m.pts.push([x, y]);
      m.lines.forEach((ln, j) => {
        const o = (j - 1) * m.spread; // three claws side by side
        const skip = j === 1 ? 0 : 2; // the outer claws touch down a moment later
        const pts = m.pts.slice(Math.min(skip, m.pts.length - 2)).map(([px, py]) => [px + o, py]);
        if (pts.length >= 2) ln.setAttribute("d", smoothPath(pts));
      });
    }
    function endMark(m) {
      m.g.classList.add("fading");
      setTimeout(() => m.g.remove(), 2600);
    }

    // ---- state ----
    let stateName = STATES[opts.state] ? opts.state : "sit";
    let pose = STATES[stateName].pose;
    let shown = pose; // the rig currently drawn (the "from" rig during a transition)
    let trans = null; // pose transition { from, to, t0, dur }
    let fangsOn = false, fangs = 0; // on/off, eased 0..1
    let munch = 0; // smacking or chewing (eased 0..1): the vampire fangs are put away for it
    let letterOn = false, letter = 0; // a letter in her mouth: on/off, eased 0..1
    const frozen = {}; // design-sheet freeze frames, see freeze()
    const gooBlur = defs.querySelector(".goo-blur");
    const gooAlpha = defs.querySelector(".goo-alpha");
    const target = { ...BASE };
    const cur = { ...BASE };
    let t = 0, last = performance.now(), frameDt = 0;
    let tailPhase = 0, breathPhase = 0, purrPhase = 0, walkPhase = 0;
    let blinkT = -1, nextBlink = rand(2, 5);
    const glance = { x: 0, y: 0, tx: 0, ty: 0 };
    let nextGlance = rand(1, 3);
    let earTwitch = 0, nextTwitch = rand(4, 10);
    let held = false;
    let pace = 40; // walking speed (px/s) the legs keep up with
    let gaitPace = 40; // the same, running out softly when she stops
    let facing = 1;
    // walking up or down the screen: how steep (-1 straight up … 1 straight down)
    let slope = 0;
    // going down she comes toward us, going up she turns away: how much of her
    // length still shows sideways (never quite none of it, so it's clear which
    // way she faces), and what that is as a place between facing right (1) and
    // left (-1), see yaw
    const leanOf = (s) => (s ? Math.max(0.15, Math.sqrt(1 - s * s)) : 1);
    const leanC = () => (pose === "walk" ? leanOf(slope) : 1);
    // Between a walk and another pose nothing turns: she melts straight from
    // the one view into the other. The pose she's leaving is held as it was
    // turned (and tipped) right then
    let leaving = null; // { pose, face, headFace, tailFace, slope }
    const snapshot = () => ({ face: sp.face.x, headFace: sp.headFace.x, tailFace: sp.tailFace.x, slope: sp.slope.x });
    const seen = (R) => (leaving && R === rigs[leaving.pose] ? leaving : snapshot());
    // she's in the view she'll walk in, at once
    const faceWalk = () => {
      const to = (facing * Math.asin(leanOf(slope)) * 2) / Math.PI;
      for (const q of [sp.headFace, sp.face, sp.tailFace]) { q.x = to; q.v = 0; }
      if (slope < 0) sp.headFace.x = facing;
      sp.slope.x = slope;
      sp.slope.v = 0;
    };
    const faceTo = () => (facing * Math.asin(leanC()) * 2) / Math.PI;
    const vel = { x: 0, y: 0 };
    // where she was grabbed (scene coords) and by what: "head" | "body"
    let grip = { part: "head", x: 120, y: 54, from: "sit" };
    let anchorNow = [120, 54]; // the sit rig's point that should hang under the hand
    const sp = {
      swing: { x: 0, v: 0 },
      tailSwing: { x: 0, v: 0 },
      stretch: { x: 1, v: 0 },
      squash: { x: 1, v: 0 },
      earFlop: { x: 0, v: 0 },
      // which way she faces: 1 = right, 0 = toward us, -1 = left. Turning
      // around the head goes first, the body follows, the tail comes last
      headFace: { x: 1, v: 0 }, face: { x: 1, v: 0 }, tailFace: { x: 1, v: 0 },
      slope: { x: 0, v: 0 }, // how steeply she walks (eased), see slope
      offX: { x: 0, v: 0 }, // moves the grabbed point under the hand
      offY: { x: 0, v: 0 },
      sag: { x: 0, v: 0 }, // 1 = held around the belly like a sack
      feetOut: { x: 0, v: 0 }, // 1 = feet hanging out below her (held)
      feetSwing: { x: 0, v: 0 }, // deg, the feet lag behind the body's swing
      jiggle: { x: 0, v: 0 }, // landing: + = squashed; a soft, slow wobble
      puff: { x: 0, v: 0 }, // ball: how puffed up she is (follows bal.k, with a little overshoot)
      flip: { x: 0, v: 0 }, // ball: how far she's tipped over backwards (deg, 180 = upside down)
    };
    // puffed up into a ball (setBall): k runs up slowly (she swells bit
    // by bit) and down quickly (the air rushes out)
    const bal = { on: false, k: 0 };
    // let go: she drops from where she hung (y < 0: above her spot) and lands.
    // The cat isn't moved inside her box: onMove(y) moves her window, every
    // frame, like walking does (so there's no jump when the window catches up)
    const fall = { y: 0, v: 0, on: false, onMove: null };

    // yawning: a one-off on top of whatever state she's in. yawn = { t0, dur,
    // side, big } while it plays; Y holds this frame's amounts (see yawnFrame)
    let yawn = null;
    const Y = { open: 0, raise: 0, pitch: 0, squint: 0, lift: 0, ear: 0, tilt: 0, inhale: 0 };

    // smacking her lips in her sleep: a few little chews, also a one-off.
    // smack = { t0, chews: [{ at, dur, big }], end } while it plays
    let smack = null, chew = 0; // chew: how open the mouth is this frame (0..1)
    let mouthAt = null; // where her mouth is (in her face's coordinates), see mouth()

    let stateT = 0; // when she last changed state
    function setTargets(name, overrides) {
      const { pose: _p, ...params } = STATES[name];
      Object.assign(target, BASE, params, overrides);
      stateT = t;
    }
    setTargets(stateName, {});
    Object.assign(cur, target);

    // A cat's yawn: her eyes squeeze shut while she breathes in and tips her
    // head back, her ears fold back; the mouth opens slowly, moving up into her
    // face as the eyes move up out of its way, and holds there a moment; then
    // it closes fairly quickly and the head settles. Once the mouth is shut the
    // eyes open again, straight back to how they were (no half-open lids).
    function yawnFrame() {
      for (const k in Y) Y[k] = 0;
      if (!yawn) return;
      const p = frozen.yawn != null ? frozen.yawn : (t - yawn.t0) / yawn.dur;
      if (p >= 1) {
        yawn = null;
        earTwitch = 0.8; // a little flick of the ear to finish
        return;
      }
      const hold = (a, b, c, d) => smooth(a, b, p) * (1 - smooth(c, d, p));
      Y.open = yawn.big * hold(0.12, 0.46, 0.66, 0.84);
      Y.raise = hold(0.1, 0.44, 0.68, 0.88); // mouth up, eyes up
      // squeezed shut until the mouth is closed
      Y.squint = hold(0.05, 0.28, 0.85, 0.9);
      Y.lift = hold(0.02, 0.42, 0.66, 0.97);
      Y.inhale = hold(0, 0.42, 0.58, 0.9);
      Y.ear = 6 * hold(0.08, 0.4, 0.64, 0.92);
      Y.tilt = yawn.side * Y.lift; // times the pose's yawn.roll
      // the head tips back: the middle of the face (the mouth) comes up the
      // most, the eyes a little less, the whiskers at the sides least; the
      // ears fold back and the face foreshortens
      Y.pitch = hold(0.04, 0.42, 0.66, 0.95);
    }

    // each chew opens softly and closes a little quicker
    function smackFrame() {
      chew = 0;
      if (!smack) return;
      const s = frozen.smack != null ? frozen.smack : t - smack.t0;
      if (s >= smack.end || (!smack.awake && cur.closed < 0.5)) {
        // (frames few and far between: no bite is skipped)
        if (smack.onBite && s >= smack.end) smack.chews.forEach((c, i) => { if (!c.bit) { c.bit = true; smack.onBite(i, smack.chews.length); } });
        smack = null;
        return;
      }
      smack.chews.forEach((c, i) => {
        const p = (s - c.at) / c.dur;
        if (p > 0 && p < 1) chew = Math.max(chew, c.big * smooth(0, 0.5, p) * (1 - smooth(0.55, 1, p)));
        // (eating: each bite is taken as the mouth snaps shut, see onBite)
        if (smack.onBite && !c.bit && p >= 0.6) { c.bit = true; smack.onBite(i, smack.chews.length); }
      });
    }

    // scratching, the rhythm of it: the paws take turns, each reaching up,
    // planting on the glass for a moment, pulling down (quick at first, then
    // slowing from the friction) and resting there until its next turn. A few
    // strokes, then a breather, and no two of them take the same time.
    // paws: what each paw is doing (see the arms in apply); lean: which way
    // her head follows the pulling paw (-1 … 1)
    // Just a paw (cur.paw): one paw does a stroke or two, lower down (from
    // about her eyes to her chest), and goes back down when it's done.
    // mode: "full" | "paw", one: the paw that's doing it, vis: how far each
    // paw is up (eased), done: no more strokes, the paw lowers.
    const scr = { on: false, paws: [], who: 0, nextAt: 0, left: 0, lean: 0, mode: "full", one: 0, vis: [0, 0], done: false };
    function newStroke(from) {
      const A = POSES.sit.arms;
      const low = scr.mode === "paw";
      // every stroke is a bit different: where it starts, how long it is, its
      // slant and bend
      const top = low ? A.top + rand(30, 46) : A.top + rand(-4, 16);
      const bottom = low ? top + rand(50, 64) : Math.max(top + 45, A.bottom + rand(-22, 6));
      const x0 = A.x[0] + rand(-6, 8) + (low ? rand(2, 8) : 0);
      const x1 = x0 + (A.x[1] - A.x[0]) + rand(-5, 7);
      return {
        t0: t, from: from || [x1, bottom], to: [x0, top], end: [x1, bottom], bow: rand(-4, 4),
        reach: rand(0.38, 0.5), plant: rand(0.06, 0.13),
        pull: rand(0.7, 0.95) * (0.65 + (0.35 * (bottom - top)) / 75), // a longer way takes longer
      };
    }
    function scratchFrame(dt) {
      let lean = 0;
      const amount = Math.max(cur.scratch, cur.paw);
      const want = target.paw > 0.5 ? "paw" : target.scratch > 0.5 ? "full" : scr.mode;
      if (amount < 0.02) scr.on = false;
      else {
        if (!scr.on || want !== scr.mode) {
          scr.on = true;
          scr.mode = want;
          scr.done = false;
          scr.one = scr.who = target.pawSide ? (target.pawSide < 0 ? 0 : 1) : Math.random() < 0.5 ? 0 : 1;
          // both paws go up onto the glass first (just the one, for a paw)
          scr.paws = [0, 1].map(() => Object.assign(newStroke(), { t0: -1e3 }));
          scr.left = want === "paw" ? (Math.random() < 0.55 ? 1 : 2) : 3 + Math.floor(Math.random() * 3);
          scr.nextAt = t + (want === "paw" ? rand(0.15, 0.35) : 0.3);
        }
        const mine = scr.paws[scr.who];
        const free = t - mine.t0 > mine.reach + mine.plant + mine.pull;
        if (scr.mode === "paw") {
          // the same paw each time, a little pause between, then it rests
          if (!scr.done && target.paw > 0.5 && t >= scr.nextAt && free) {
            if (scr.left-- > 0) {
              const S = (scr.paws[scr.who] = newStroke(mine.end));
              // after the last one it rests on the glass a moment, then lowers
              scr.nextAt = t + (scr.left > 0 ? rand(0.15, 0.4) : S.reach + S.plant + S.pull + rand(0.25, 0.6));
            } else scr.done = true;
          }
        } else if (target.scratch > 0.5 && t >= scr.nextAt && free) {
          scr.paws[scr.who] = newStroke(mine.end);
          scr.who = 1 - scr.who;
          scr.nextAt = t + rand(0.5, 0.74); // a little before the other paw is done
          if (--scr.left <= 0) {
            scr.left = 3 + Math.floor(Math.random() * 4);
            scr.nextAt += rand(1, 1.9);
          }
        }
        scr.paws.forEach((S, i) => {
          const s = t - S.t0, p = (s - S.reach - S.plant) / S.pull;
          S.r = clamp(s / S.reach, 0, 1); // reaching up
          S.p = clamp(p, 0, 1); // pulling down
          S.down = s >= S.reach && p < 1; // on the glass, leaving a mark
          if (S.down) lean += (i ? 1 : -1) * Math.sin(Math.PI * Math.sqrt(S.p));
        });
      }
      scr.lean += (lean - scr.lean) * (1 - Math.exp(-dt * 9));
      // each paw comes up and goes back down on its own
      scr.vis = scr.vis.map((v, i) => {
        const up = scr.on && (scr.mode === "full" || (i === scr.one && !scr.done)) ? 1 : 0;
        return v + (up - v) * (1 - Math.exp(-dt * 6));
      });
    }

    // Playing on her back. She goes from one thing to the next, never the same
    // twice in a row: lazing (paws waving a little), batting at something above
    // her (her eyes on it), hugging and kicking it with her hind feet, wriggling
    // from side to side, a long stretch, or just looking at you, quite still.
    // Every leg is a spring (angle and length), so all of it flows over.
    const spot = () => ({ a: 0, av: 0, l: 1, lv: 0, ta: 0, tl: 1 });
    const pl = {
      on: false, act: "laze", t0: 0, until: 0, next: 0, who: 2, side: 1,
      legs: [spot(), spot(), spot(), spot()],
      roll: { x: 0, v: 0 }, head: { x: 0, v: 0 }, lookX: 0, lookY: 0, long: 0, shut: 0, up: false,
      rollTo: 0, headTo: 0, look: [0, 0],
    };
    const ACTS = {
      // weight, seconds
      laze: [3, 2, 3.6], bat: [3, 2, 3.6], kick: [1.6, 1.4, 2.4], wriggle: [1.6, 2, 3.2], stretch: [1, 2.4, 3], stare: [1.4, 1.6, 2.8],
    };
    function nextAct(calm) {
      const names = Object.keys(ACTS).filter((n) => n !== pl.act && !(calm && (n === "bat" || n === "kick" || n === "stare")));
      let r = Math.random() * names.reduce((a, n) => a + ACTS[n][0], 0);
      pl.act = names.find((n) => (r -= ACTS[n][0]) < 0) || names[0];
      pl.t0 = t;
      pl.until = t + rand(ACTS[pl.act][1], ACTS[pl.act][2]);
      pl.next = t + rand(0, 0.3);
      pl.side = Math.random() < 0.5 ? -1 : 1;
      for (const g of pl.legs) { g.ta = rand(-7, 7); g.tl = rand(0.94, 1.04); }
      pl.rollTo = rand(-2, 2);
      pl.headTo = rand(-6, 6);
      pl.look = [0, 0];
    }
    function playFrame(dt) {
      const amount = pose === "back" ? clamp(cur.play, 0, 1) : 0;
      if (amount < 0.02) {
        if (!pl.on) return;
        pl.on = false; // rest pose, eased by the springs the next time
        pl.until = 0;
        Object.assign(pl, { rollTo: 0, headTo: 0, look: [0, 0], long: 0, shut: 0 });
        for (const g of pl.legs) Object.assign(g, spot());
        return;
      }
      pl.on = true;
      if (t >= pl.until) nextAct(target.happy > 0.5);
      const s = t - pl.t0, [low, up, paw, far] = pl.legs;
      let k = 70, d = 10, long = 0, shut = 0;
      // (angles: the raised legs lean toward her head with +, away with -)
      if (pl.act === "laze") {
        // now and then a leg or two drift somewhere else
        if (t >= pl.next) {
          pl.next = t + rand(0.6, 1.3);
          for (let n = Math.random() < 0.5 ? 1 : 2; n > 0; n--) {
            const i = Math.floor(Math.random() * 4), g = pl.legs[i];
            g.ta = [rand(-30, 18), rand(-38, 16), rand(-22, 10), rand(-24, 2)][i];
            g.tl = rand(0.8, 1.12);
          }
          if (Math.random() < 0.5) pl.headTo = rand(-14, 10);
          if (Math.random() < 0.5) pl.rollTo = rand(-4, 4);
        }
        k = 22; d = 7;
      } else if (pl.act === "bat") {
        // both paws up, quick swipes in an uneven rhythm
        pl.look = [-1.8, 1.4];
        pl.headTo = -8;
        if (s < 0.1) { far.ta = -2; far.tl = 1.12; paw.ta = -4; paw.tl = 1.12; up.ta = rand(-30, 0); pl.who = 2; }
        if (t >= pl.next) {
          if (Math.random() < 0.45) pl.who = pl.who === 2 ? 3 : 2;
          const g = pl.legs[pl.who];
          pl.side = Math.random() < 0.75 ? -pl.side : pl.side;
          g.av += pl.side * rand(300, 520);
          g.lv += rand(1, 3);
          pl.head.v += pl.side * rand(15, 35);
          sp.tailSwing.v += pl.side * rand(20, 60);
          pl.next = t + (Math.random() < 0.25 ? rand(0.6, 0.9) : rand(0.22, 0.42));
        }
      } else if (pl.act === "kick") {
        // curls up around it: front paws hold it, the hind feet paddle against
        // it in short bursts
        const burst = smooth(0.3, 0.5, s) * (Math.sin(s * 3.4) > -0.45 ? 1 : 0.1);
        const w = 17 * s;
        paw.ta = -26; far.ta = -22; paw.tl = 0.9; far.tl = 0.95;
        low.ta = 30 + 24 * burst * Math.sin(w);
        up.ta = 16 + 20 * burst * Math.sin(w + Math.PI);
        low.tl = 1.05 + 0.2 * burst * Math.sin(w);
        up.tl = 0.92 + 0.18 * burst * Math.sin(w + Math.PI);
        pl.look = [-0.8, 2];
        pl.headTo = -14;
        pl.rollTo = -3 + 0.8 * burst * Math.sin(w);
        k = 320; d = 26;
      } else if (pl.act === "wriggle") {
        // rolling on her back, side to side, everything following a beat later
        const env = smooth(0, 0.5, s) * (1 - smooth(pl.until - 0.6, pl.until, t));
        const w = 5.2 * s;
        pl.rollTo = pl.side * 11 * env * Math.sin(w);
        pl.headTo = -pl.side * 18 * env * Math.sin(w - 0.7);
        pl.legs.forEach((g, i) => { g.ta = pl.side * (i > 1 ? 17 : 26) * env * Math.sin(w - 0.9 - i * 0.35); });
        if (pl.roll.v > 0 !== pl.up) { pl.up = pl.roll.v > 0; sp.tailSwing.v += (pl.up ? 1 : -1) * 40; }
        k = 60; d = 10;
      } else if (pl.act === "stretch") {
        // reaches out long in both directions, eyes shut, then lets go
        const e = smooth(0.1, 0.9, s) * (1 - smooth(pl.until - 0.7, pl.until - 0.1, t));
        long = e;
        shut = smooth(0.35, 0.8, e);
        low.ta = -30 * e; up.ta = -52 * e; paw.ta = 6 * e; far.ta = 4 * e;
        for (const g of pl.legs) g.tl = 1 + 0.22 * e;
        pl.headTo = 10 * e;
        k = 60; d = 13;
      } else {
        // stare: holds quite still, paws curled in, looking at you
        pl.headTo = pl.side > 0 ? -18 : 6;
        paw.ta = -8; paw.tl = 0.85; far.ta = -6; far.tl = 0.85; up.ta = -8; up.tl = 0.85;
        k = 30; d = 9;
      }
      for (const g of pl.legs) {
        g.av += (k * (g.ta - g.a) - d * g.av) * dt;
        g.a = clamp(g.a + g.av * dt, -58, 48);
        g.lv += (k * (g.tl - g.l) - d * g.lv) * dt;
        g.l = clamp(g.l + g.lv * dt, 0.7, 1.3);
      }
      spring(pl.roll, pl.rollTo, 40, 8, dt);
      spring(pl.head, pl.headTo, 26, 7, dt);
      const e = 1 - Math.exp(-dt * 7);
      pl.lookX += (pl.look[0] - pl.lookX) * e;
      pl.lookY += (pl.look[1] - pl.lookY) * e;
      pl.long += (long - pl.long) * e;
      pl.shut += (shut - pl.shut) * (1 - Math.exp(-dt * 12));
    }

    // longer steps the more she's galloping
    const strideNow = () => lerp(POSES.walk.stride, POSES.walk.runStride, clamp(cur.run, 0, 1));

    // line boil: the grain is re-seeded a few times per second. (On one of
    // her frames, not on a timer of its own: that would have her drawn again
    // in between, just for this.)
    const boilNodes = svg.querySelectorAll("feTurbulence.boil");
    let boilFrame = 0, boilAt = 0;
    function boil(now) {
      if (now - boilAt < 140) return;
      boilAt = now;
      boilFrame = (boilFrame + 1) % 3;
      boilNodes.forEach((n, i) => n.setAttribute("seed", String(1 + boilFrame + i * 3)));
    }

    // How often to draw her right now: less often only in a state she's still
    // in, once she has settled into it and nothing quick is going on (a
    // blink, a twitching ear, a yawn, a heart, a spring still swinging...).
    // Asked on every frame of the screen, so the moment something happens
    // she's back to the full rate.
    const SPRINGS = Object.entries(sp).map(([k, s]) => [s, /swing|flop|off/i.test(k) ? 0.5 : 0.01]); // (degrees and px, or a share of her size)
    function fpsNow() {
      const still = STILL[stateName];
      if (!still || held || fall.on || trans || yawn || smack || blinkT >= 0 || earTwitch > 0.02 || t - stateT < 1.2) return FPS;
      if (dust.length || floats.hearts() || (floorLetter && !floorLetter.landed)) return FPS;
      if (note && (note.tc != null || note.next || t - note.t0 < 1 || Math.abs(note.x.v) + Math.abs(note.y.v) > 0.5)) return FPS;
      if (Math.abs((fangsOn ? 1 : 0) - fangs) > 0.01 || Math.abs((letterOn ? 1 : 0) - letter) > 0.01 || munch > 0.01) return FPS;
      for (const [s, eps] of SPRINGS) if (Math.abs(s.v) > eps) return FPS;
      return still;
    }

    // Asks for her next frame. At the full rate that's every frame of the
    // screen (she skips every other one). Drawn less often, she waits most of
    // the time out on a timer first: asking the screen for a frame costs
    // something too, even one that's skipped. (Not at the full rate: a timer
    // that's a little late would cost her a frame there, and it'd show.)
    let waiting = 0;
    function next() {
      const fps = fpsNow();
      const ahead = fps < FPS ? last + 1000 / fps - performance.now() - 14 : 0;
      if (ahead > 8) waiting = setTimeout(() => { waiting = 0; requestAnimationFrame(frame); }, ahead);
      else requestAnimationFrame(frame);
    }
    // something's happening (see the api below): no more waiting
    function wake() {
      if (!waiting) return;
      clearTimeout(waiting);
      waiting = 0;
      requestAnimationFrame(frame);
    }

    // Out of sight (her window covered, the screen locked or off: see
    // setHidden), she isn't drawn at all: no frames are asked for. What she
    // does goes on (main.js decides that on a clock of its own); only how
    // she looks waits, and catches up from where she is when she's seen
    // again. Never while something hangs on her frames: a fall (it moves
    // her window), being held, puffing up into a ball (main.js waits for it).
    let hidden = false, paused = false;
    const mayPause = () => hidden && !held && !fall.on && !bal.on && sp.puff.x < 0.01 && !smack;
    function resume() {
      if (!paused) return;
      paused = false;
      last = performance.now() - 1000 / FPS; // (drawn at once, a frame's step on)
      requestAnimationFrame(frame);
    }

    // ---- the ball ----
    // Floating, the ball sways a little, like something hanging in the air
    // (it tips over backwards in apply: the legs, then the face)
    let balTurned = false;
    function ballFrame() {
      const k = clamp(sp.puff.x, 0, 1.2);
      const ang = (4 * Math.sin(t * 1.25) + 1.5 * Math.sin(t * 2.9 + 1)) * smooth(0.6, 1, k);
      const turned = k > 0.002;
      if (turned || balTurned) {
        const tr = turned ? `translate(0 16) rotate(${f2(ang)} 120 134)` : "translate(0 16)";
        scene.setAttribute("transform", tr);
        eyeLayer.setAttribute("transform", tr);
      }
      balTurned = turned;
    }

    // ---- per-frame ----
    function frame(now) {
      if (mayPause()) return void (paused = true);
      if (now - last < 1000 / fpsNow() - 4) return void next();
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      t += dt;
      frameDt = dt;
      boil(now);

      for (const k in target) {
        const rate = FAST[k] || 3.2;
        cur[k] += (target[k] - cur[k]) * (1 - Math.exp(-dt * rate));
      }

      tailPhase += dt * cur.tailSpeed * 1.9;
      breathPhase += dt * 1.55 * cur.breatheSpeed;
      purrPhase += dt * 160;
      // legs: a foot on the ground slides back on average stride*4/π per cycle,
      // so this rate keeps the feet from skating over the ground
      gaitPace = pace >= gaitPace ? pace : pace + (gaitPace - pace) * Math.exp(-dt * 14);
      walkPhase += (dt * gaitPace * Math.PI) / (2 * strideNow());
      const to = faceTo();
      spring(sp.headFace, slope < 0 ? facing : to, 85, 17, dt); // (away: see gone)
      spring(sp.face, to, 52, 13, dt);
      spring(sp.tailFace, to, 34, 8, dt);
      spring(sp.slope, pose === "walk" ? slope : 0, 52, 14.4, dt);
      // little steps on the spot as she comes around
      const coming = Math.max(0, Math.sin(yaw(sp.face.x)) - Math.sin(yaw(to)));
      walkPhase += dt * 13 * coming * (1 - clamp(gaitPace / 25, 0, 1));

      yawnFrame();
      smackFrame();
      scratchFrame(dt);
      playFrame(dt);

      // blinking
      nextBlink -= dt;
      if (nextBlink <= 0 && blinkT < 0 && !yawn && cur.closed < 0.5 && cur.happy < 0.5) {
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

      // physics. How she hangs depends on where she was grabbed:
      //   head: dangles from the scruff, body stretches down
      //   body (or tail): a heavy sack, swings little, head and bum droop
      const vx = held ? vel.x : 0, vy = held ? vel.y : 0;
      const part = held ? grip.part : null;
      if (part === "body") spring(sp.swing, clamp(-vx * 0.022, -15, 15), 26, 6.5, dt);
      else spring(sp.swing, held ? clamp(-vx * 0.04, -30, 30) : 0, 38, 5.5, dt);
      spring(sp.tailSwing, -sp.swing.x * 1.6 + (held ? 6 : 0), 16, 2.6, dt);
      spring(sp.stretch, part === "head" ? 1.14 : part === "body" ? 1.05 : 1, 55, 8, dt);
      // falling: a little taller and thinner the faster she goes; landing:
      // a soft squash, then her body wobbles like jelly for a moment
      spring(sp.squash, fall.on ? 1 + Math.min(0.06, fall.v / 12000) : 1, 140, 9, dt);
      spring(sp.jiggle, 0, 170, 11, dt); // one juicy wobble, then still
      if (fall.on) {
        fall.v += 2400 * dt;
        fall.y += fall.v * dt;
        if (fall.y >= 0) {
          const hit = fall.v;
          fall.y = 0;
          fall.on = false;
          sp.squash.x = Math.min(sp.squash.x, 1 - clamp(hit / 6000, 0.02, 0.08));
          sp.squash.v = 0;
          sp.jiggle.v += clamp(hit * 0.003, 0.4, 1.6);
          sp.earFlop.v += hit * 0.06;
          if (hit > 300) puffDust(clamp(hit / 1400, 0, 0.6));
        }
        if (fall.onMove) fall.onMove(fall.y);
      }
      spring(sp.earFlop, held ? clamp(vy * 0.035, -25, 30) + 8 : fall.on && fall.v > 0 ? clamp(fall.v * 0.02, 0, 22) : 0, 30, 4, dt);
      spring(sp.sag, part === "body" ? 1 : 0, 40, 9, dt);
      // the feet slide out with a little overshoot, and swing loosely: a
      // softer pendulum than the body, so they trail behind and keep going
      spring(sp.feetOut, held ? 1 : 0, held ? 70 : 110, held ? 9 : 16, dt);
      spring(sp.feetSwing, -sp.swing.x * 1.2 + (held ? clamp(-vx * 0.012, -14, 14) : 0), 18, 2.4, dt);
      // (the window has room for this plus her swing: PAD in main.js)
      const ofx = held ? clamp(grip.x - anchorNow[0], -100, 100) : 0;
      const ofy = held ? clamp(grip.y - anchorNow[1], -100, 100) : 0;
      spring(sp.offX, ofx, held ? 90 : 60, held ? 17 : 11, dt);
      spring(sp.offY, ofy, held ? 90 : 60, held ? 17 : 11, dt);
      // ball: she puffs up slowly, a little unevenly (in breaths), and tips
      // over backwards once she's round enough; the air rushes out in no time
      bal.k = bal.on ? Math.min(1, bal.k + dt * (0.2 + 0.28 * Math.max(0, Math.sin(t * 7)))) : Math.max(0, bal.k - dt * 2.6);
      // (in small steps: stiff springs, and a slow frame mustn't set them off)
      for (let n = Math.ceil(dt / 0.016), i = 0; i < n; i++) {
        spring(sp.puff, bal.k, bal.on ? 90 : 160, bal.on ? 7 : 14, dt / n);
        spring(sp.flip, 180 * smooth(0.62, 1, bal.k), bal.on ? 26 : 60, bal.on ? 4.2 : 9, dt / n);
      }

      // pose transition
      let tp = null;
      if (trans) {
        const p = frozen.trans != null ? frozen.trans : (t - trans.t0) / trans.dur;
        if (p >= 1) {
          shown = trans.to;
          trans = null;
          leaving = null;
        } else tp = transState(trans, p);
      }
      if (tp) {
        gooBlur.setAttribute("stdDeviation", f2(4 * tp.g));
        // pull colour toward ink (hides premultiply artefacts where the two
        // half-transparent silhouettes overlap) and sharpen alpha into one blob
        const g = tp.g, c = f2(1 - g), ink = (0.086 * g).toFixed(4);
        gooAlpha.setAttribute(
          "values",
          `${c} 0 0 0 ${ink}  0 ${c} 0 0 ${ink}  0 0 ${c} 0 ${ink}  0 0 0 ${f2(1 + 17 * g)} ${f2(-7 * g)}`,
        );
        scene.setAttribute("filter", `url(#goo${id})`);
      } else scene.removeAttribute("filter");

      fangs += ((fangsOn ? 1 : 0) - fangs) * (1 - Math.exp(-dt * 6));
      munch += ((smack ? 1 : 0) - munch) * (1 - Math.exp(-dt * 10));
      letter += ((letterOn ? 1 : 0) - letter) * (1 - Math.exp(-dt * 12));

      for (const name in rigs) {
        const R = rigs[name];
        const ts = tp && tp[name];
        const visible = ts ? true : name === shown;
        if (visible && (!R.side || R.root.style.display === "none")) R.side = facing;
        R.root.style.display = visible ? "" : "none";
        // (faded out, but still there: carryEyes needs to know where its face is)
        R.root.style.visibility = ts && ts.op <= 0.001 ? "hidden" : "";
        R.root.style.opacity = ts ? ts.op.toFixed(3) : "";
        R.face.style.opacity = tp ? (1 - smooth(0.04, 0.35, tp.g)).toFixed(3) : "";
        if (visible) apply(R, name, blink, ts || { sx: 1, sy: 1 });
      }
      carryHead(tp);
      carryEyes(tp);
      ballFrame();
      floats.update(t);
      updateDust();
      updateFloorLetter(dt);
      updateNote(dt);
      next();
    }

    // Lying down, her eyes, whiskers and fangs don't fade with the rest of the
    // face (the goo filter would swallow them): the new pose's ride on top, from
    // where they were in the old pose to where they are in the new one.
    // Between two poses with her head up it's one and the same head: both
    // silhouettes have it in the same place, on its way from the one to the
    // other, and the body melts around it.
    const HEAD_UP = { sit: 1, walk: 1, stand: 1, crouch: 1 };
    const sameHead = () => trans && HEAD_UP[trans.from] && HEAD_UP[trans.to];
    function carryHead(tp) {
      for (const n in HEAD_UP) if (rigs[n].neck) rigs[n].neck.style.display = "";
      if (!tp || !sameHead()) return;
      const p = frozen.trans != null ? frozen.trans : (t - trans.t0) / trans.dur;
      const inv = scene.getScreenCTM().inverse();
      // where a pose has its head; calm: without the squash of the transition
      const look = (name) => {
        const R = rigs[name], ts = tp[name] || { sx: 1, sy: 1 }, up = R.raise || 0;
        const m = inv.multiply(R.head.getScreenCTM());
        const flip = m.a * m.d - m.b * m.c < 0 ? -1 : 1;
        const sx = Math.hypot(m.a, m.b), sy = Math.abs(m.a * m.d - m.b * m.c) / (sx || 1);
        const q = { x: m.e, y: m.f, sx, sy, rot: Math.atan2(m.b * flip, m.a * flip) / DEG };
        const calm = { ...q, x: 120 + (m.e - 120) / ts.sx, y: up + 231 - (231 - (m.f - up)) / ts.sy, sx: sx / ts.sx, sy: sy / ts.sy };
        return { R, q, calm, flip };
      };
      const mixAll = (a, b, k) => Object.fromEntries(Object.keys(a).map((n) => [n, lerp(a[n], b[n], k)]));
      const A = look(trans.from), B = look(trans.to);
      const T = mixAll(A.calm, mixAll(B.calm, B.q, smooth(0.4, 0.8, p)), smooth(0.08, 0.55, p));
      for (const { R, q, flip } of [A, B]) {
        const m = inv.multiply(R.dangle.getScreenCTM()).inverse()
          .translate(T.x, T.y).rotate(T.rot).scaleNonUniform(flip * T.sx, T.sy);
        R.head.setAttribute("transform", `matrix(${[m.a, m.b, m.c, m.d, m.e, m.f].map((v) => v.toFixed(4)).join(" ")})`);
        // (her hidden neck would stick out where the head usually is)
        if (R.neck && Math.hypot(T.x - q.x, T.y - q.y) > 5) R.neck.style.display = "none";
      }
    }

    function carryEyes(tp) {
      const lies = tp && (trans.to === "loaf" || trans.to === "back" || sameHead());
      const to = lies ? rigs[trans.to] : null;
      if (carried && (!lies || carried.trans !== trans)) {
        // everything back into its own face, in the order it was
        const R = carried.R;
        R.shape = -1; // (its whiskers have to be put back in place)
        for (const E of R.eyes) R.face.insertBefore(E.g, R.ticks);
        for (const tick of R.tickEls) {
          tick.removeAttribute("transform");
          for (const line of tick.children) line.style.strokeWidth = "";
          tick.style.opacity = "";
          R.ticks.appendChild(tick);
        }
        R.face.insertBefore(R.fangs, R.mouth ? R.mouth.g : null);
        R.fangs.setAttribute("d", fangsPath(R.P.fangs[3]));
        carried.spare.forEach((s) => s && s.remove());
        carried = null;
        eyeLayer.setAttribute("class", "eye-layer");
      }
      if (lies && !carried) {
        for (const E of to.eyes) eyeLayer.insertBefore(E.g, tickLayer);
        for (const tick of to.tickEls) tickLayer.appendChild(tick);
        eyeLayer.appendChild(to.fangs);
        // whiskers the new pose doesn't have: the old ones come along, fading
        const from = rigs[trans.from];
        const spare = from.tickEls.map((tick, i) => (from.P.ticks[i] ? tickLayer.appendChild(tick.cloneNode(true)) : null));
        carried = { trans, R: to, spare };
        // the line widths go with the pose
        eyeLayer.setAttribute("class", `eye-layer rig-${trans.to}`);
      }
      for (const R of Object.values(rigs)) {
        const gone = lies && R === rigs[trans.from];
        for (const E of R.eyes) E.g.style.display = gone ? "none" : "";
        R.ticks.style.display = gone ? "none" : "";
        if (gone) R.fangs.style.display = "none";
      }
      if (!lies) return;
      const inv = scene.getScreenCTM().inverse();
      const see = (R) => {
        const m = inv.multiply(R.face.getScreenCTM());
        const flip = m.a * m.d - m.b * m.c < 0 ? -1 : 1;
        const k = R.P.headScale || 1;
        const on = (x, y) => ({ x: m.a * x + m.c * y + m.e, y: m.b * x + m.d * y + m.f });
        return {
          flip, k, rot: Math.atan2(m.b * flip, m.a * flip) / DEG,
          eyes: R.eyes.map((E) => {
            const [ex, ey, sx, sy] = E.at;
            return { ...on(ex, ey), sx: sx * k * E.r, sy: sy * k * E.r };
          }),
          ticks: R.tickAt.map((q) => q && on(...q)),
          fangs: { ...on(R.fangAt[0], R.fangAt[1]), s: R.fangAt[2] * k },
        };
      };
      const p = frozen.trans != null ? frozen.trans : (t - trans.t0) / trans.dur;
      const A = see(rigs[trans.from]), B = see(to);
      const k = smooth(0.08, 0.62, p);
      const d = ((((B.rot - A.rot) % 360) + 540) % 360) - 180; // the short way round
      const rot = A.rot + d * k;
      // mirrored, her left eye is on the other side
      const was = (i) => (A.flip === B.flip ? i : 1 - i);
      to.eyes.forEach((E, i) => {
        const a = A.eyes[was(i)], b = B.eyes[i];
        E.g.style.opacity = lerp(rigs[trans.from].eyes[was(i)].op, E.op, k).toFixed(3);
        E.g.setAttribute(
          "transform",
          `translate(${f2(lerp(a.x, b.x, k))} ${f2(lerp(a.y, b.y, k))}) rotate(${f2(rot)}) ` +
            `scale(${((B.flip * lerp(a.sx, b.sx, k)) / E.r).toFixed(3)} ${(lerp(a.sy, b.sy, k) / E.r).toFixed(3)})`,
        );
      });
      // whiskers: the line width goes over softly too (see styles.css)
      const place = (tick, q, p0, s, flip, width, op) => {
        tick.setAttribute("transform", `translate(${f2(q.x)} ${f2(q.y)}) rotate(${f2(rot)}) scale(${(flip * s).toFixed(3)} ${s.toFixed(3)}) translate(${-p0[0]} ${-p0[1]})`);
        for (const line of tick.children) line.style.strokeWidth = (width / s).toFixed(2);
        tick.style.opacity = op.toFixed(3);
      };
      const lineOf = (name) => (name === "loaf" ? 2 : 2.8) * (POSES[name].headScale || 1);
      const scale = lerp(A.k, B.k, k), width = lerp(lineOf(trans.from), lineOf(trans.to), k);
      tickLayer.style.opacity = lerp(+rigs[trans.from].ticks.style.opacity, +to.ticks.style.opacity, k).toFixed(3);
      to.tickEls.forEach((tick, i) => {
        const a = A.ticks[was(i)], b = B.ticks[i];
        if (b) place(tick, a ? { x: lerp(a.x, b.x, k), y: lerp(a.y, b.y, k) } : b, to.P.ticks[i], scale, B.flip, width, a ? 1 : k);
        const spare = carried.spare[was(i)];
        if (spare) {
          if (b) spare.style.display = "none";
          else place(spare, a, rigs[trans.from].P.ticks[was(i)], A.k, A.flip, width, 1 - smooth(0.1, 0.8, k));
        }
      });
      // fangs
      const fa = A.fangs, fb = B.fangs, fs = lerp(fa.s, fb.s, k);
      to.fangs.setAttribute("d", fangsPath(lerp(rigs[trans.from].P.fangs[3], to.P.fangs[3], k)));
      to.fangs.setAttribute("transform", `translate(${f2(lerp(fa.x, fb.x, k))} ${f2(lerp(fa.y, fb.y, k))}) rotate(${f2(rot)}) scale(${(B.flip * fs).toFixed(3)} ${fs.toFixed(3)})`);
    }

    // tail chain points for a pose (scene coords, before any dangle transform)
    // how much of each lying tail shape to use: [own, wrapped, flat]
    function tailMix(T) {
      const kw = T.wrap ? clamp(cur.tailWrap, 0, 1) : 0;
      const kf = T.flat ? clamp(cur.tailFlat, 0, 1 - kw) : 0;
      return [1 - kw - kf, kw, kf];
    }

    function tailChain(P, stretch) {
      const loose = P.legs ? clamp(gaitPace / 25, 0, 1) * cur.tailSway : 0;
      const [ox, oy] = P.origin;
      const T = P.tail, W = T.wrap, F = T.flat;
      const [kn, k, kf] = tailMix(T); // k: wrapped around her, kf: flat on the floor
      const mix = (own, w, fl) => own * kn + (W ? w * k : 0) + (F ? fl * kf : 0);
      const baseY = P.bodyTop + (T.base[1] - P.bodyTop) * stretch;
      let x = ox + mix(T.base[0], W && W.base[0], F && F.base[0]);
      let y = oy + mix(baseY, W && W.base[1], F && F.base[1]);
      if (P.legs) {
        const G = gait(); // the tail root rides with the rocking body
        y += G.bob + G.dy(x);
      }
      let a = mix(T.angle + cur.tailBase, W && W.angle, F && F.angle) * DEG;
      const curlOf = (S, f, from, to) => (S.curl2 != null ? lerp(S.curl, S.curl2, S.lies ? smooth(0.35, 0.95, f) : smooth(from, to, f)) : S.curl);
      const step = mix(T.len, W && (W.len ?? T.len), F && (F.len ?? T.len));
      const pts = [[x, y]];
      for (let i = 1; i <= T.n; i++) {
        const f = i / T.n;
        const wave = cur.tailAmp * (T.lies ? smooth(0.4, 1, f) : f) * Math.sin(tailPhase - i * 0.55) * (1 - 0.7 * k - 0.9 * kf);
        const flick = cur.wiggle * 6 * f * f * Math.sin(tailPhase * 2.3 - i * 0.9);
        const curl = mix(curlOf(T, f, 0.35, 0.75) + cur.tailCurl + (P.legs ? cur.tailTip * smooth(0.55, 0.85, f) : 0), W && curlOf(W, f, 0.72, 0.95), F && curlOf(F, f, 0, 1));
        // walking: every stride sends a slow wave down the tail, each part
        // following a beat after the one before it
        const gaitWave = loose * f * (7.5 * Math.sin(walkPhase - i * 0.42) + 2 * Math.sin(2 * walkPhase - i * 0.6));
        a += (curl + wave + flick + gaitWave + sp.tailSwing.x * f * 0.35) * DEG;
        x += Math.cos(a) * step;
        y += Math.sin(a) * step;
        pts.push([x, y]);
      }
      return pts;
    }

    // Turning around: she comes around toward us, like something solid. The
    // rig is still drawn facing right and mirrored for the other way (dir), but
    // how far she's turned to us moves every part to where it'd be seen: c = how
    // much of her length shows (1 from the side, 0 from the front), s = how
    // much of her front. The head and the tail are on their own way round:
    // h and tail go from 1 (as drawn) to -1 (still the other way). What isn't
    // symmetric has to be gone at c = 0, where the mirroring switches over.
    function yaw(v) { return ((1 - clamp(v, -1, 1)) * Math.PI) / 2; } // 0 right … π left
    function turning(R) {
      const P = R.P;
      if (!P.mirror) return { dir: 1, c: 1, s: 0, h: 1, tail: 1 };
      // on her back she doesn't turn around: she stays as she lay down
      if (!P.front) return { dir: R.side, c: 1, s: 0, h: 1, tail: 1 };
      const F = seen(R);
      const a = yaw(F.face), dir = a > Math.PI / 2 ? -1 : 1;
      const s = Math.sin(a);
      return {
        dir, c: dir * Math.cos(a), s: s < 1e-3 ? 0 : s,
        h: dir * Math.cos(yaw(F.headFace)), tail: dir * Math.cos(yaw(F.tailFace)),
      };
    }

    // Walking body motion, so it isn't stiff: the body bobs and squashes twice
    // per stride, rocks nose-up / nose-down, and the head, ears and tail follow
    // a beat later, like loose, soft parts.
    function gait() {
      const m = clamp(gaitPace / 25, 0, 1);
      const b = m * cur.bounce; // springier or more shuffling, per walk state
      const w = walkPhase;
      // galloping she rocks and bounds once per stride, not twice
      const g = clamp(cur.run, 0, 1);
      const pitch = lerp(0.7 * m * Math.sin(2 * w - 0.6), 5 * m * Math.sin(w + 0.4), g) - 5.5 * cur.chest; // deg, + = nose down
      return {
        m,
        lift: b, // how high the feet come up
        bob: lerp(1 * b * Math.cos(2 * w), 3 * m * Math.cos(w - 0.6) - 1.5 * m, g), // px down
        squash: 0.012 * b * Math.cos(2 * w), // flatter when low
        pitch,
        // how far a point at x moves down from the rocking
        dy: (x) => (x - 120) * Math.sin(pitch * DEG),
        nod: lerp(1.1 * b * Math.cos(2 * w - 1.2), 2 * m * Math.cos(w - 1.6), g), // the head lags behind the body
        roll: 1.2 * m * (1 - g) * Math.sin(w - 0.5), // a slow bobble from side to side
        sway: 0.4 * m * Math.sin(2 * w - 1),
        earFlop: 2.5 * b * Math.cos(2 * w - 1.9),
      };
    }

    // the crouching pose part of the way into its big stretch (P.stretched)
    function stretchedPose(P) {
      const S = P.stretched;
      const k = S ? smooth(0, 1, clamp(cur.stretch, 0, 1)) : 0;
      if (k < 1e-3) return P;
      S.pts ||= [pathPts(P.body), pathPts(S.body)];
      const L = (a, b) => [lerp(a[0], b[0], k), lerp(a[1], b[1], k)];
      return {
        ...P,
        body: pathMix(P.body, S.pts[0], S.pts[1], k),
        bodyTop: lerp(P.bodyTop, S.bodyTop, k),
        neck: L(P.neck, S.neck),
        headScale: lerp(P.headScale, S.headScale, k),
        limbs: P.limbs.map((l, i) => ({ ...l, from: L(l.from, S.limbs[i].from), via: L(l.via, S.limbs[i].via), to: L(l.to, S.limbs[i].to), w: L(l.w, S.limbs[i].w) })),
        tail: { ...P.tail, base: L(P.tail.base, S.tail.base) },
      };
    }

    function apply(R, name, blink, ts) {
      let P = stretchedPose(R.P);
      // puffed up, her body swells into one round ball
      const bk = R.P.ball ? clamp(sp.puff.x, 0, 1.15) : 0;
      if (bk > 1e-3) {
        R.P.ballPts ||= [pathPts(R.P.body), pathPts(R.P.ball)];
        P = { ...P, body: pathMix(R.P.body, R.P.ballPts[0], R.P.ballPts[1], smooth(0, 1, bk) + Math.max(0, bk - 1)) };
      }
      // (stretching, the body's own shape changes)
      if ((R.P.stretched || R.P.ball) && R.bodyD !== P.body) R.body.setAttribute("d", (R.bodyD = P.body));
      const [ox, oy] = P.origin;
      const breath = Math.sin(breathPhase) * 0.5 + 0.5;
      const purr = cur.purr * Math.sin(purrPhase) * 0.45;

      const sq = sp.squash.x * (1 - sp.jiggle.x);
      // a yawn starts with a deep breath in: she grows a touch taller
      const bodyScaleY = sq * (1 + 0.014 * cur.breathe * breath + 0.022 * Y.inhale) * ts.sy;
      const bodyScaleX = (1 / Math.sqrt(Math.max(0.5, sq))) * (1 - 0.008 * Y.inhale) * ts.sx;

      const ground = 231;
      const V = turning(R);
      const turned = (x) => 120 + (x - 120) * V.c;
      const sit = name === "sit";
      const sag = sit ? sp.sag.x : 0;

      // walking: every foot goes round a flat loop (forward through the air,
      // back along the ground); the body bobs twice per cycle. The far legs
      // are drawn a little higher and thinner.
      const G = P.legs ? gait() : null;
      const bob = G ? G.bob : 0;
      // walking up or down the screen we look at her from above: what's ahead
      // on her way is further down (or up) the screen. tip: px down per px
      // ahead; her lowest feet stay on the ground line (raise). away: she's
      // seen from behind (0..1)
      const down = G ? clamp(seen(R).slope, -1, 1) : 0;
      const tip = (down > 0 ? 0.6 : 0.5) * down, raise = -44 * Math.abs(tip) - 11 * Math.abs(down);
      R.raise = raise;
      const plane = (x) => (x - 120) * tip;
      // and from above she's not as tall (flatK; flat: where a height ends up)
      // Going up she keeps her side-view body for long, so her height hardly
      // changes, and only close to straight up (rear) is she seen from behind.
      const steep = Math.abs(down), up01 = smooth(0, 0.35, -down), rear = smooth(0.55, 0.98, -down);
      const tilt01 = down > 0 ? steep : rear;
      const flatK = 1 - (down > 0 ? 0.42 * steep ** 1.3 : 0.2 * rear);
      const flat = (y) => ground - (ground - y) * flatK - 9 * tilt01;
      const apart = down > 0 ? smooth(0, 0.5, steep) : rear; // the legs are seen one by one
      const away = smooth(0.02, 0.4, -down);
      // gathered (about to sit down): everything behind her front legs (hind
      // legs, rump, back, tail) is drawn pulled in toward them, along her
      // length; tuckIn(x): where a point x along her body ends up
      const gth = G ? clamp(cur.gather, 0, 1) : 0;
      const tuckIn = (x) => (gth ? x + 0.9 * gth * Math.max(0, 160 - x) : x);
      const pairs = { hind: [], front: [] }; // each leg's edges at the knee
      const trunkPts = []; // what the trunk reaches around
      // straight up she's a very slight pear, with a hint of a waist and haunches
      // (the trunk lets go of the chest, which is narrower then)
      const pear = 0.12 * rear, chestPts = [];
      // Running up, nothing moves in step with the feet: the hips come a little
      // after them, then the rump, then the root of the tail, and the spine
      // arches as she gathers her hind legs under her and stretches as she
      // pushes off. gather(late): how far they're gathered (0..1), that much later
      const hips = { x: 0, y: 0, roll: 0, front: 0, tail: 0 };
      const haul = { x: 0, y: 0, tx: 0, ty: 0, arch: 0, run: up01 * clamp(cur.run, 0, 1) };
      const gather = (late) => 0.5 - 0.5 * Math.cos(walkPhase + 0.6 - late);
      if (G) {
        const rk = clamp(cur.run, 0, 1);
        const stride = strideNow(), stepUp = lerp(P.step, P.runStep, rk);
        // walking up or down the screen the feet step along the path (so they
        // don't skate): this much of a step goes down, and sideways
        const across = Math.sqrt(1 - down * down) * Math.min(1, V.c / leanOf(down));
        if (haul.run) {
          const by = haul.run * G.m;
          haul.x = 14 * by * gather(0.35) * across;
          haul.y = 6 * by * gather(0.35) * down;
          haul.tx = 11 * by * gather(0.75) * across;
          haul.ty = 6 * by * gather(0.75) * down;
          haul.arch = by * (9 * gather(0.2) - 3);
        }
        if (rear) {
          // from behind: low in the back, the hips swaying over the hind leg
          // she's standing on, the shoulders over the front one, the tail after
          const by = rear * G.m * (1 - 0.5 * rk);
          hips.y = 10 * rear * (1 - rk);
          hips.x = -4.5 * by * V.dir * Math.sin(walkPhase - 0.25);
          hips.roll = -3 * by * V.dir * Math.sin(walkPhase - 0.1);
          hips.front = -2.2 * by * V.dir * Math.sin(walkPhase + Math.PI / 2 - 0.25);
          hips.tail = -6 * by * V.dir * Math.sin(walkPhase - 1);
        }
        P.legs.forEach((L, i) => {
          // (facing left it's her other legs that are near us: each leg on
          // screen keeps its own step all the way round)
          const S = V.dir > 0 ? L : P.legs[(i + 2) % 4];
          const Lx0 = tuckIn(L.x);
          // (running up, the left and right legs are less alike)
          const a = walkPhase + lerp(S.phase, S.gallop + (S.far ? 0.06 * haul.run * (1 - rear) : 0), rk) * 2 * Math.PI;
          const lift = Math.max(0, Math.sin(a));
          // the foot swings forward a bit faster than it pushes back
          const swingAt = (b) => -stride * Math.cos(b + 0.35 * Math.sin(b)) * G.m;
          let swing = swingAt(a);
          const hipSwing = haul.run ? lerp(swing, swingAt(a - 0.45), haul.run) : swing;
          // in mid-leap the front paws reach far out ahead and the hind legs
          // stream out behind (paws first), whatever step they were in; leaping
          // toward us they hang down under her instead (seen from the front,
          // streaming out behind would lift them up over her back)
          const lp = clamp(cur.leap, 0, 1);
          if (lp) swing = lerp(swing, (L.hind ? -1.35 * (1 - 0.8 * Math.max(0, down)) : 1.6) * POSES.walk.runStride, lp);
          const fx = Lx0 + swing;
          // galloping up or down the screen the hips go along with a long step
          // (or the legs would lie flat)
          const ride = 0.6 * rk * smooth(0, 0.3, steep) * (1 - 0.4 * rear);
          const up = lerp((1 - ride) * stepUp * lift * lift * (3 - 2 * lift) * Math.max(G.lift, 0.9 * V.s), 0, lp);
          // the hip/shoulder rides with the body and rolls up with its leg
          // (from the front left and right are alike, the hind feet further away)
          const far = lerp(L.far ? 1 : 0, 0.5, V.s), behind = L.hind ? 5 * V.s * (1 - Math.min(1, 2 * Math.abs(down))) * (1 - gth) : 0;
          // (from behind to the right)
          const z = (L.far ? 1 : -1) * (L.hind ? 20 : 17 - 7 * rear) * V.s * (1 - 2 * away), tuck = L.hind ? lerp(14 * V.s * V.c, -9 * (1 - rear) * V.c, up01) : 0;
          const hipY = flat(P.hip) - 4 * far * flatK + bob + G.dy(Lx0) * V.c - up * 0.15 + ride * hipSwing * down + (L.hind ? 0.8 * hips.y - Math.sign(z) * hips.roll : 0);
          const footY = ground - 8 - 3 * far * V.c - behind - up + swing * down;
          // soft knees: hind legs bend back, front legs forward, more when lifted
          const fold = haul.run * G.m * (0.5 + 0.5 * Math.sin(a - 0.2)); // knees fold as the foot comes forward
          const bend = (L.hind ? -1 : 1) * (2 + 3.5 * lift * G.m + (L.hind ? 7 : 3) * fold);
          const kx = (Lx0 + fx) / 2 + bend;
          const ky = (hipY + footY) / 2;
          // a stubby drumstick: wide where it meets the body, a round foot
          const { near: wn, far: wf } = P.legWidth;
          const wt = lerp(lerp(wn[0], wf[0], far) * (1 - 0.3 * V.s), lerp(wn[1], wf[1], far) + 3 + 16 * ride + (L.hind ? 4 * rear : 0), tilt01), wb = lerp(wn[1], wf[1], far);
          const wm = (wt + wb) / 2, r = wb / 2;
          // where it's seen; her near side comes around to the left
          // (the hips stay tucked inside her body)
          // (going up the front legs are right at the front of her body, or her
          // chest would look like a long neck)
          const Lx = Lx0 + (L.hind ? 0 : 14 * up01 * (1 - 0.5 * rear));
          const tx = turned(Lx) + (L.hind ? hips.x : hips.front) + ride * hipSwing * across + z * lerp(0.6, 0.9, tilt01) + tuck * (1 - tilt01), tf = turned(Lx) + swing * across + z + Math.min(0, tuck);
          const tk = turned(Lx + bend) + (L.hind ? hips.x : hips.front) * 0.5 + swing * across * 0.5 + hipSwing * across * (ride / 2) + z * lerp(0.85, 0.95, tilt01) + tuck * 0.6 * (1 - tilt01);
          // from above her far feet are further up the screen
          const at = plane(Lx), off = (L.far ? -9 : 0) * Math.abs(down) * V.c;
          R.legs[i].setAttribute(
            "d",
            `M${f2(tx - wt / 2)} ${f2(hipY + at + off / 2)} Q${f2(tk - wm / 2)} ${f2(ky + at + off / 2)} ${f2(tf - r)} ${f2(footY + at + off)} ` +
              `A${f2(r)} ${f2(r)} 0 0 0 ${f2(tf + r)} ${f2(footY + at + off)} ` +
              `Q${f2(tk + wm / 2)} ${f2(ky + at + off / 2)} ${f2(tx + wt / 2)} ${f2(hipY + at + off / 2)} Z`,
          );
          if (L.hind || rear < 0.99) for (const sd of [-1, 1]) (L.hind ? trunkPts : chestPts).push([tx + (sd * wt) / 2.3 + (tk - tx) * ride * 0.5 * (1 - rear), lerp(hipY, ky, ride * 0.5 * (1 - rear)) + at + off / 2]);
          const u = 0.6, along = (a, b, c) => (1 - u) ** 2 * a + 2 * u * (1 - u) * b + u * u * c;
          pairs[L.hind ? "hind" : "front"].push({
            // (the same as seen on screen)
            sl: along(tx - wt / 2, tk - wm / 2, tf - r), sr: along(tx + wt / 2, tk + wm / 2, tf + r),
            sy: along(hipY, ky, footY) + at + off / 2 - 4,
            l: along(Lx0 - wt / 2, kx - wm / 2, fx - r),
            r: along(Lx0 + wt / 2, kx + wm / 2, fx + r),
            // (the body's outline ends at the hips when each leg shows on its own)
            y: lerp(along(hipY, ky, footY), P.hip + bob - 6, apart),
          });
        });
      }

      // legs and paws of the crouching, standing and on-her-back poses; on her
      // back they swing around where they grow out of her (playFrame)
      const back = name === "back";
      const play = back ? clamp(cur.play, 0, 1) : 0;
      if (P.limbs) {
        P.limbs.forEach((L, i) => {
          const g = back ? pl.legs[i] : null;
          const ang = g ? g.a * play : 0, len = g ? lerp(1, g.l, play) : 1;
          const turnBy = ([px, py], k) => {
            const c = Math.cos(ang * k * DEG), sn = Math.sin(ang * k * DEG), m = lerp(1, len, k);
            const dx = (px - L.from[0]) * m, dy = (py - L.from[1]) * m;
            return [L.from[0] + c * dx - sn * dy, L.from[1] + sn * dx + c * dy];
          };
          let from = L.from, v = turnBy(L.via, 0.6), e = turnBy(L.to, 1), w = L.w;
          if (V.s > 0) {
            // turning: like the walking legs, left and right alike from the front
            const O = P.limbs[i ^ 1], hind = i < 2;
            const z = (P.near[i] ? -1 : 1) * (hind ? 20 : 17) * V.s, tuck = hind ? 14 * V.s * V.c : 0;
            const see = (q, o, k) => [turned(q[0]) + z * lerp(0.6, 1, k) + tuck * (1 - k), lerp(q[1], (q[1] + o[1]) / 2, V.s) - (hind ? 4 * V.s : 0)];
            from = see(from, O.from, 0);
            v = see(v, O.via, 0.6);
            e = see(e, O.to, 1);
            w = w.map((x, j) => lerp(x, (x + O.w[j]) / 2, V.s) * (j ? 1 : 1 - 0.3 * V.s));
          }
          R.limbs[i].setAttribute("d", taper(from[0], from[1], v[0], v[1], e[0], e[1], w[0], w[1]));
        });
      }
      // swaying over the spot she's on: on her back she rolls; gathering herself
      // for a chase she shifts her weight, very slightly and slowly, feet still
      const coil = P.coils ? clamp(cur.haunch, 0, 1) : 0;
      const skew = back ? pl.roll.x * play : 1.1 * coil * Math.sin(t * 2.4) * V.c;
      // sinking lower before she's off; longer and flatter stretching out
      const long = back ? pl.long * play : 0;
      const lowX = 1 + 0.03 * coil + 0.05 * long, lowY = 1 - 0.075 * coil - 0.03 * long - 0.025 * V.s;

      // body stretch from the neck when held (sit only)
      const stretch = sit ? sp.stretch.x : 1;

      // held: the little hind feet hang out below her and dangle. They hang
      // from the hips (which move down with the stretched body), trail the
      // body's swing and paddle a tiny bit, each foot out of step.
      if (R.feet) {
        const F = P.feet, out = sp.feetOut.x;
        const show = out > 0.02;
        R.feet.forEach((foot, i) => {
          foot.style.display = show ? "" : "none";
          if (!show) return;
          const hx = ox + F.x[i];
          const hipY = oy + P.bodyTop + (F.hip - P.bodyTop) * stretch;
          const kick = 4 * out * Math.sin(t * 2.3 + i * Math.PI) + (i ? 3 : -3) * out;
          const a = (sp.feetSwing.x + kick) * DEG;
          const L = F.len * out;
          const fx = hx + Math.sin(a) * L * 1.15, fy = hipY + Math.cos(a) * L * 1.15 + 6;
          const kx = (hx + fx) / 2, ky = (hipY + fy) / 2;
          const [wt, wb] = F.width;
          const wm = (wt + wb) / 2, r = wb / 2;
          foot.setAttribute(
            "d",
            `M${f2(hx - wt / 2)} ${f2(hipY)} Q${f2(kx - wm / 2)} ${f2(ky)} ${f2(fx - r)} ${f2(fy)} ` +
              `A${f2(r)} ${f2(r)} 0 0 0 ${f2(fx + r)} ${f2(fy)} ` +
              `Q${f2(kx + wm / 2)} ${f2(ky)} ${f2(hx + wt / 2)} ${f2(hipY)} Z`,
          );
        });
      }
      // a ball: four little legs, wiggling. It tips over backwards: the legs
      // go first, back and up round the far side of the ball (out of sight)
      // and come up over the top, sticking up into the air
      if (R.ballLegs) {
        const show = bk > 0.05;
        const [bx, by, br] = R.P.ballAt;
        const th = sp.flip.x * DEG, c = Math.cos(th), sn = Math.sin(th);
        const L = 44 * smooth(0.15, 0.55, bk), r = br * lerp(0.6, 0.8, smooth(0, 1, bk));
        const busy = bal.on ? 1 + 0.6 * clamp(Math.abs(sp.flip.v) / 120, 0, 1.5) : 0.4;
        R.ballLegs.forEach((leg, i) => {
          leg.style.display = show ? "" : "none";
          if (!show) return;
          const [x, y, z] = R.P.ballLegs[i];
          // each paddles on its own, back and forth and a little to the side
          const w = busy * (0.26 * Math.sin(t * 8.5 + i * 1.9) + 0.1 * Math.sin(t * 13.7 + i * 2.3));
          const sx = x + busy * 0.07 * Math.sin(t * 6.1 + i * 1.3);
          const y1 = y * Math.cos(w) - z * Math.sin(w), z1 = y * Math.sin(w) + z * Math.cos(w);
          const yy = y1 * c - z1 * sn; // (and how much it points at us: y1 * sn + z1 * c)
          const at = (d) => [bx + sx * d, by - yy * d];
          const [x0, y0] = at(r), [xm, ym] = at(r + L * 0.5), [x1, y1b] = at(r + L);
          leg.setAttribute("d", taper(x0, y0, xm, ym, x1, y1b, 24, 20));
        });
      }
      // (turning, her length shortens, and what shows instead is her thickness)
      const shorter = V.s > 0 || steep ? `translate(120 0) matrix(${V.c.toFixed(4)} ${tip.toFixed(4)} 0 ${flatK.toFixed(4)} 0 ${f2(flat(0))}) translate(-120 0)` : "";
      if (P.front) R.front.forEach((e, i) => {
        const [fx0, fy, rx, ry] = P.front[i], fx = tuckIn(fx0);
        const cy = flat(fy) + bob + plane(fx) + (G ? G.dy(fx) * V.c : 0) + (i ? 0 : haul.y + hips.y);
        const cx = turned(fx) + (i ? hips.front : haul.x + hips.x);
        e.setAttribute("cx", f2(cx));
        e.setAttribute("cy", f2(cy));
        // (walking up or down her rump is tucked in, narrower than her chest)
        const [ex, ey] = [(rx - (i ? 0 : down > 0 ? 9 : 5 + 5 * haul.run) * steep + (i ? -2 : 3 - 3 * haul.run) * rear) * V.s, (G ? lerp(ry, P.hip - fy + 6 * rear, tilt01) * flatK : ry) * Math.sqrt(V.s)];
        e.setAttribute("rx", f2(ex));
        e.setAttribute("ry", f2(ey));
        if (R.trunk) for (let k = 0; k < 16; k++) {
          const n = (k / 16) * 2 * Math.PI;
          (i ? chestPts : trunkPts).push([cx + ex * Math.cos(n), cy + ey * Math.sin(n)]);
        }
      });
      if (G) R.body.setAttribute("transform", shorter);
      else R.body.setAttribute("transform", `${shorter} translate(${ox} ${oy}) translate(0 ${P.bodyTop}) scale(1 ${stretch.toFixed(4)}) translate(0 ${-P.bodyTop})`);

      // tail: chain of segments
      const T = P.tail;
      const pts = tailChain(P, stretch);
      // (gathered, the whole tail comes along with its root)
      if (gth) { const dx = tuckIn(pts[0][0]) - pts[0][0]; for (const q of pts) q[0] += dx; }
      const side = pts.map((q) => [...q]); // as seen from the side
      if (P.front) pts.forEach((q, i) => {
        // still swinging round after the rest of her, the tip last
        // (coming or going it's trailing off to the side a little)
        const trail = V.dir * clamp(seen(R).tailFace / 0.09, -1, 1);
        const out = lerp(V.tail, (down < 0 ? 0.75 : 0.5) * trail, Math.abs(down));
        q[0] = turned(side[0][0]) + (q[0] - side[0][0]) * lerp(V.c, out, smooth(0, 0.6, i / (pts.length - 1)));
        q[0] += haul.tx + lerp(hips.x, hips.tail, i / (pts.length - 1));
        q[1] += haul.ty + hips.y * 0.8 + plane(lerp(side[0][0], side[i][0], 0.35)) + flat(side[0][1]) - side[0][1] + 10 * rear;
        // (from behind, off to the side, or it'd be lost against her back)
        q[0] -= trail * (26 + 34 * cur.chest) * Math.max(0, -down) * (i / (pts.length - 1));
      });
      const [x, y] = pts[pts.length - 1];
      // width along the tail: a soft curve through root, middle and tip widths
      const [tn, tw, tf] = tailMix(T);
      const [w0, w1, w2] = [0, 1, 2].map((j) => T.widths[j] * tn + (T.wrap ? T.wrap.widths[j] * tw : 0) + (T.flat ? T.flat.widths[j] * tf : 0));
      // (puffed up into a ball, it shrinks away into her)
      const thin = 1 - smooth(0, 0.6, bk);
      const widths = pts.map((_, i) => {
        const f = i / (pts.length - 1);
        return (w0 * 2 * (f - 0.5) * (f - 1) - w1 * 4 * f * (f - 1) + w2 * 2 * f * (f - 0.5)) * thin;
      });
      R.tail.setAttribute("d", ribbonPath(pts, widths));
      if (R.trunk) {
        // (it reaches the root of the tail, so that grows out of it)
        for (const j of up01 > 0 ? [0] : [0, 1, 2]) for (const sd of [-1, 1]) trunkPts.push([pts[j][0] + sd * 5, pts[j][1] + 2]);
        const n0 = trunkPts.length;
        const mx = trunkPts.reduce((v, q) => v + q[0], 0) / n0, my = trunkPts.reduce((v, q) => v + q[1], 0) / n0;
        for (const q of chestPts) trunkPts.push([lerp(q[0], mx, pear), lerp(q[1], my, pear)]);
        R.trunk.setAttribute("d", Math.abs(down) > 0.01 ? hullPath(trunkPts) : "");
      }
      if (G) {
        // a soft max, so the outline doesn't jump when the legs pass each other
        const most = (a, b) => (a + b + Math.hypot(a - b, 3)) / 2;
        // Going up the body is tipped, its legs aren't: there its outline runs
        // into them where they're really seen (l, r, y on screen, brought back
        // to before the body is tipped), or her rump would hang over the leg
        const fix = up01 * (1 - rear);
        const pair = ([a, b]) => {
          const l = -most(-a.l, -b.l), r = most(a.r, b.r), y = (a.y + b.y) / 2;
          if (!fix) return { l, r, yl: y, yr: y };
          const c = Math.max(V.c, 0.3), [L, M] = a.sl < b.sl ? [a, b] : [b, a];
          const back = (sx, sy) => {
            const x = 120 + (sx - 120) / c;
            return [x, (sy - tip * (x - 120) - flat(0)) / flatK];
          };
          const [l2, yl2] = back(-most(-a.sl, -b.sl), lerp(L.sy, M.sy, 0.3)), [r2, yr2] = back(most(a.sr, b.sr), lerp(M.sy, L.sy, 0.3));
          return { l: lerp(l, l2, fix), r: lerp(r, r2, fix), yl: lerp(y, yl2, fix), yr: lerp(y, yr2, fix) };
        };
        const [p0, p, p1] = [side[2], side[3], side[4]];
        const l = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]) || 1;
        const c = Math.cos(G.pitch * DEG), n = Math.sin(G.pitch * DEG);
        const at = (px, py) => {
          const X = (px - 120) * (1 + 0.6 * G.squash), Y = (py - 205) * (1 - G.squash) + 35;
          return [120 + X * c - Y * n, 170 + X * n + Y * c + bob];
        };
        if (haul.run || rear) { p[0] += (haul.tx + hips.x) / Math.max(V.c, 0.3); p[1] += (haul.ty + hips.y * 0.8) / flatK; }
        const tailRoot = { p, d: [(p1[0] - p0[0]) / l, (p1[1] - p0[1]) / l], w: widths[3], proud: cur.chest, round: 5 * up01 * (1 - 0.6 * haul.run), arch: haul.arch, haul: haul.x / Math.max(V.c, 0.3) };
        const To = P.torso, Pt = gth ? { ...P, torso: { ...To, rump: [tuckIn(To.rump[0]), To.rump[1]], back: [tuckIn(To.back[0]), To.back[1]] } } : P;
        R.body.setAttribute("d", walkTorso(Pt, tailRoot, pair(pairs.hind), pair(pairs.front), at));
      }
      R.tailTip.setAttribute("r", f2((w2 / 2) * thin));
      R.tailTip.setAttribute("cx", f2(x));
      R.tailTip.setAttribute("cy", f2(y));

      // the point she hangs from: the grabbed spot itself, or the matching
      // spot on the sitting cat when she was lying
      let A = [ox + P.scruff[0], P.scruff[1]];
      if (sit) {
        if (grip.from === "sit") A = [grip.x, grip.y];
        else A = grip.part === "head" ? [120, 70] : [120, 178];
        anchorNow = A;
      }
      const sw = sit ? sp.swing.x : sp.swing.x * 0.3;
      const offX = sp.offX.x, offY = sp.offY.x;
      // facing left is the same rig mirrored
      const flip = V.dir < 0 ? "translate(120 0) scale(-1 1) translate(-120 0)" : "";
      R.root.setAttribute("transform", `translate(${f2(purr)} 0) ${flip}`);
      R.dangle.setAttribute(
        "transform",
        `translate(${f2(offX)} ${f2(offY + raise)}) rotate(${f2(sw)} ${f2(A[0])} ${f2(A[1])}) ` +
          // held around the belly: squeezed in the middle, a bit longer
          `translate(${f2(A[0])} ${f2(A[1])}) scale(${f2(1 - 0.07 * sag)} ${f2(1 + 0.05 * sag)}) translate(${f2(-A[0])} ${f2(-A[1])}) ` +
          `translate(${P.pivotX} ${ground}) skewX(${f2(skew)}) scale(${(bodyScaleX * lowX).toFixed(4)} ${(bodyScaleY * lowY).toFixed(4)}) translate(${-P.pivotX} ${-ground})`,
      );

      // head
      const drift = cur.drift;
      const idleTilt = drift * (1.3 * Math.sin(t * 0.37) + 0.6 * Math.sin(t * 0.83 + 1));
      const wiggleTilt = cur.wiggle * 9 * Math.sin(t * 3.1);
      const lookX = (cur.lookX + glance.x + pl.lookX * play) * V.h;
      // (walking up or down the screen she looks where she's going)
      const lookY = cur.lookY + glance.y + 3 * sag + pl.lookY * play + 2.5 * down;
      const counter = sit ? -sp.swing.x * (0.6 - 0.8 * sag) : 0;
      const sk = R.arms ? clamp(Math.max(cur.scratch, cur.paw * Math.max(...scr.vis)), 0, 1) : 0;
      // her head leans a little toward the paw that's pulling
      const tilt = ((cur.tilt + idleTilt + wiggleTilt) * V.h + lookX * 0.5) * P.tiltScale + counter + (G ? (G.roll + G.pitch * 0.5) * V.h - 0.45 * hips.x : 0) + sk * 2.5 * scr.lean + (P.yawn ? P.yawn.roll * Y.tilt : 0);
      // crouching, the head stays locked on its target
      const steady = P.coils ? (ground - P.neck[1]) * Math.tan(skew * DEG) : 0;
      const hx = steady - 0.35 * hips.x + (G ? G.sway * V.c : 0) + (cur.hx * V.c + lookX * 0.4 + drift * 0.8 * Math.sin(t * 0.29) * V.c) * (sit ? 1 : 0.4);
      // (toward us she's a little closer: the head a touch bigger and lower)
      const nod = (G ? G.nod + G.dy(P.neck[0]) * 0.8 * V.c : 0) + 4 * V.s * (1 - 2 * away) + plane(P.neck[0]) + 18 * Math.max(0, -down) + flat(P.neck[1]) - P.neck[1];
      const neckX = V.s > 0 ? turned(P.neck[0]) : P.neck[0];
      const headScale = (P.headScale || 1) * (1 + 0.05 * V.s * (1 - 2 * away));
      const yawnUp = P.yawn ? P.yawn.lift * Y.lift : 0; // chin up
      const hy = nod + (cur.hy + drift * 0.7 * Math.sin(t * 0.5) - breath * 1.1 * cur.breathe - Math.abs(wiggleTilt) * 0.25 + 9 * sag) * (sit ? 1 : 0.4) - yawnUp - (P.smack ? P.smack.nod * chew : 0) + sk * 1.6 * Math.abs(scr.lean);
      // tipped back (yawning), the head looks shorter: the top of it sinks
      // back toward the chin, which stays where it is
      const headBack = P.yawn && Y.pitch > 0.001
        ? ` translate(0 ${P.yawn.chin}) scale(1 ${f2(1 - P.yawn.back * Y.pitch)}) translate(0 ${-P.yawn.chin})`
        : "";
      const headTurn = tilt + (P.headRot ? P.headRot + pl.head.x * play : 0);
      R.head.setAttribute(
        "transform",
        `translate(${f2(ox + neckX + hx)} ${f2(oy + P.neck[1] + hy)}) rotate(${f2(headTurn)}) scale(${headScale.toFixed(4)}) translate(${P.headCenter[0]} ${P.headCenter[1]})${headBack}`,
      );
      // a ball tipping over backwards: her face stays on the front of it
      // (it would really go round the back, but this is nicer) and turns
      // upside down a beat after the legs have gone, ending low on the ball;
      // the ears fold into the ball and come out below. earFlip: turns them
      // over around the ball's middle (in the head's own coordinates)
      let earFlip = "";
      if (bk > 1e-3) {
        const a = -headTurn * DEG, dx = (R.P.ballAt[0] - (ox + neckX + hx)) / headScale, dy = (R.P.ballAt[1] - (oy + P.neck[1] + hy)) / headScale;
        const px = dx * Math.cos(a) - dy * Math.sin(a) - P.headCenter[0], py = dx * Math.sin(a) + dy * Math.cos(a) - P.headCenter[1];
        const s = Math.cos(Math.PI * smooth(0.4, 0.85, sp.flip.x / 180));
        earFlip = `translate(${f2(px)} ${f2(py)}) scale(1 ${s.toFixed(4)}) translate(${f2(-px)} ${f2(-py)}) `;
      }
      // …and her face goes over with them
      if (R.P.ball && earFlip !== R.faceFlip) {
        R.faceFlip = earFlip;
        if (earFlip) R.face.setAttribute("transform", earFlip);
        else R.face.removeAttribute("transform");
      }
      if (R.nape) {
        // walking up her head is further away than her chest: a thick neck
        // from between the shoulders up into the back of her head
        const on = up01 > 0.01;
        R.nape.style.display = on ? "" : "none";
        if (on) {
          const [cx, cy0, rx, ry] = P.front[1], cy = flat(cy0) + bob + plane(cx) + G.dy(cx) * V.c;
          const [hx0, hy0] = [ox + neckX + hx, oy + P.neck[1] + hy];
          const pts = [];
          for (let k = 0; k < 20; k++) {
            const n = (k / 20) * 2 * Math.PI, cs = Math.cos(n), sn = Math.sin(n);
            pts.push([turned(cx) + lerp(30, rx, V.s) * cs * (0.9 - 0.16 * pear) * up01, cy + 24 * sn * up01 - 4], [hx0 + (30 + 6 * rear) * cs * up01 - 10 * V.c * up01, hy0 + 8 + 24 * sn * up01]);
          }
          R.nape.setAttribute("d", hullPath(pts));
        }
      }
      if (R.neck) {
        // the same transform as the head, for a point in head coords
        const NJ = P.neckJoin, s = P.headScale || 1;
        const c = Math.cos(tilt * DEG), sn = Math.sin(tilt * DEG);
        const back = headBack ? 1 - P.yawn.back * Y.pitch : 1;
        const inHead = (lx, ly) => {
          const yb = headBack ? P.yawn.chin + (ly - P.yawn.chin) * back : ly;
          const px = (lx + P.headCenter[0]) * s, py = (yb + P.headCenter[1]) * s;
          return [ox + P.neck[0] + hx + c * px - sn * py, oy + P.neck[1] + hy + sn * px + c * py];
        };
        const [a, b] = [inHead(-NJ.w, NJ.top), inHead(NJ.w, NJ.top)];
        const by = oy + P.bodyTop + NJ.bottom * stretch;
        R.neck.setAttribute("d", `M${f2(a[0])} ${f2(a[1])} L${f2(b[0])} ${f2(b[1])} L${f2(ox + NJ.w)} ${f2(by)} L${f2(ox - NJ.w)} ${f2(by)} Z`);
      }

      // scratching: draws the paws where scratchFrame has them. A mark grows
      // behind a paw that's pulling.
      if (R.arms) {
        const A = P.arms;
        const ease = (v) => v * v * (3 - 2 * v);
        R.arms.forEach((arm, i) => {
          const S = scr.paws[i];
          const on = sk > 0.02 && scr.vis[i] > 0.02 && !!S;
          arm.leg.style.display = arm.paw.style.display = on ? "" : "none";
          if (!on) { if (arm.mark) { endMark(arm.mark); arm.mark = null; } arm.wasDragging = false; return; }
          const side = arm.side;
          const pulling = S.r >= 1;
          const r = ease(S.r);
          const q = ease(S.p ** 0.8); // quick at first, then slowing
          const d = pulling ? q : 1 - r; // how low the paw is: 0 top … 1 bottom
          const lift = pulling ? 0 : Math.sin(Math.PI * S.r); // off the glass
          const sx = ox + side * A.shoulder[0], sy = A.shoulder[1];
          const k = smooth(0, 1, Math.min(sk, scr.vis[i])); // reaching up when she starts, lowering when she stops
          // pulling: along this stroke, in a soft bend. Reaching: from where the
          // last one ended up to the start of this one, swinging out a little.
          const [a, b, w] = pulling ? [S.to, S.end, q] : [S.from, S.to, r];
          const gx = lerp(a[0], b[0], w) + (pulling ? S.bow : 3) * Math.sin(Math.PI * w);
          const gy = lerp(a[1], b[1], w);
          const px = lerp(sx, ox + side * gx, k);
          const py = lerp(sy + 6, gy, k);
          // a soft elbow bulging outward, more when the paw is low (leg bent)
          const ex = (sx + px) / 2 + side * (3 + 6 * d) * k;
          const ey = (sy + py) / 2;
          arm.leg.setAttribute("d", taper(sx, sy, ex, ey, px, py, A.width[0], A.width[1]));
          arm.paw.setAttribute("cx", f2(px));
          arm.paw.setAttribute("cy", f2(py));
          arm.paw.setAttribute("r", f2(A.paw * (1 - 0.12 * lift)));

          const drawing = on && S.down && k > 0.95 && !held && !frozen.trans;
          if (drawing && !arm.wasDragging) arm.mark = startMark(px, py - A.paw + 2);
          if (drawing && arm.mark) updateMark(arm.mark, px, py - A.paw + 2);
          if (!drawing && arm.mark) { endMark(arm.mark); arm.mark = null; }
          arm.wasDragging = drawing;
        });
      }

      // depth: turning the head slides the face over the skull, the far eye
      // gets narrower and the ears shift the other way
      const turn = clamp(cur.turn * V.h + lookX / 7, -1, 1) * P.depth;
      // turning around: the head's shape on its way into its mirror image
      const other = R.morph ? (1 - V.h) / 2 : 0;
      if (R.morph && Math.abs(other - R.shape) > 1e-4) {
        R.shape = other;
        R.skull.setAttribute("d", pathMix(P.skull, R.morph.pts, R.morph.to, other));
        R.ears.forEach((ear, i) => ear.path.setAttribute("d", pathMix(ear.d, ear.pts, mirrored(R.ears[1 - i].pts), other)));
        // the whiskers on the two sides swap heights
        const [[lx, ly], [rx, ry]] = P.ticks;
        const [a, b] = R.tickEls; // (maybe being carried, see carryEyes)
        a.setAttribute("transform", `translate(${f2((-rx - lx) * other)} ${f2((ry - ly) * other)})`);
        b.setAttribute("transform", `translate(${f2((-lx - rx) * other)} ${f2((ly - ry) * other)})`);
      }
      const YW = P.yawn, pk = YW ? Y.pitch : 0;
      const earBack = YW
        ? ` translate(0 ${f2(YW.earDrop * pk + YW.earRoot)}) scale(1 ${f2(1 - 0.34 * pk)}) translate(0 ${-YW.earRoot})`
        : "";
      // (walking up the screen her face goes round, see gone, and the ears
      // come along a little: the way her head points, V.h, so that turning
      // around they come over with it rather than jump to the other side)
      const earRound = away ? 6 * V.h * smooth(0, 40, (Math.asin(Math.max(0, -down)) / DEG) * 2.3) : 0;
      R.earGroup.setAttribute("transform", `${earFlip}translate(${f2(-turn * 4 + earRound)} ${f2(-lookY * 0.35)})${earBack}`);
      const flop = sp.earFlop.x + (G ? G.earFlop : 0);
      const [earMin, earMax] = P.earRange;
      R.ears.forEach((ear, i) => {
        const left = i === 0 && R.ears.length > 1;
        const own = cur.earR + earTwitch * 16 * Math.sin((1 - earTwitch) * 18);
        let out = left ? cur.earL : own;
        let [px, py] = ear.pivot;
        if (other) {
          const O = R.ears[1 - i].pivot;
          out = lerp(out, left ? own : cur.earL, other);
          px = lerp(px, -O[0], other);
          py = lerp(py, O[1], other);
        }
        // "outward" angle, clamped so the ear stays on the head
        out = clamp(out + flop + Y.ear, earMin, earMax);
        const ang = left ? -out : out;
        ear.g.setAttribute("transform", `rotate(${f2(ang)} ${f2(px)} ${f2(py)})`);
      });

      // eyes
      const lidAmt = clamp(Math.max(cur.lid, blink), 0, 1);
      // yawning: squeezed shut (the closed arcs) and moved up, out of the way
      // of the mouth
      const closed = Math.max(cur.closed, Y.squint, pl.shut * play);
      const squeezeY = P.yawn ? -P.yawn.eyeUp * Math.max(Y.raise, 0.45 * Y.pitch) : 0;
      const shapeFade = clamp(Math.max(cur.happy, closed), 0, 1);
      // walking away her face goes round to the other side of her head (gone:
      // how far, deg), and from above it's lower on it
      // From 45° up there's nothing of it left to see.
      const upBy = Math.asin(Math.max(0, -down)) / DEG;
      const gone = away ? upBy * 2.3 : 0;
      const low = 7 * Math.max(0, down);
      // it goes round the way her head points (V.h: 1 as drawn, -1 mirrored).
      // Turning around while walking up, the head's on its way from one to
      // the other, and so is the face: where it'd be either way, blended
      // (the body is mirrored all at once, the head isn't)
      const hw = smooth(-0.5, 0.5, V.h);
      const goRound = (ex) => {
        const at = (g) => {
          const round = Math.asin(clamp((g * ex) / 64, -1, 1)), to = round + gone * DEG;
          return [g * lerp(64, 52, smooth(0, 35, gone)) * Math.sin(Math.min(to, Math.PI / 2)), clamp(Math.cos(Math.min(to, Math.PI)) / Math.max(0.35, Math.cos(round)), 0, 1)];
        };
        const [a, b] = [at(-1), at(1)];
        return [lerp(a[0], b[0], hw), lerp(a[1], b[1], hw)];
      };
      // as her face goes round, her eyes are either there or not, never
      // half see-through for as long as she keeps to some angle: how far
      // round each is (ownOpen) only decides when both go out (or come back)
      // together, and then they fade out (in) in a moment (lastOpen). A
      // little hysteresis, so an angle right on the edge doesn't flicker.
      const ownOpen = R.eyes.map((E, i) => {
        if (!(gone > 0)) return 1;
        const O = R.eyes[1 - i];
        const far = Math.sign(turn) === E.side ? Math.abs(turn) : 0;
        const ex = lerp(E.x, -O.x, other) + E.side * cur.eyeGap + lookX + turn * 9 + E.side * far * 3;
        const vis = goRound(ex)[1];
        return smooth(0.55, 0.85, vis) * (1 - smooth(32, 42, upBy));
      });
      const seenBy = Math.min(...ownOpen);
      if (R.eyesSeen === undefined) { R.eyesSeen = seenBy > 0.5; R.eyesOp = R.eyesSeen ? 1 : 0; }
      R.eyesSeen = R.eyesSeen ? seenBy > 0.4 : seenBy > 0.6;
      R.eyesOp = clamp(R.eyesOp + (R.eyesSeen ? 1 : -1) * (frameDt / 0.18), 0, 1);
      const lastOpen = R.eyesOp;
      R.eyes.forEach((E, i) => {
        const O = R.eyes[1 - i];
        const size = lerp(E.r, O.r, other) / E.r;
        const far = Math.sign(turn) === E.side ? Math.abs(turn) : 0; // eye on the side we turn towards
        const near = Math.sign(turn) === -E.side ? Math.abs(turn) : 0;
        const sx0 = size * cur.eye * (1 - 0.3 * far + 0.07 * near);
        const sy = size * cur.eye * (1 - 0.06 * far + 0.04 * near) * (1 - 0.14 * pk);
        let ex = lerp(E.x, -O.x, other) + E.side * cur.eyeGap + lookX + turn * 9 + E.side * far * 3;
        const ey = lerp(E.y, O.y, other) + cur.eyeY + lookY + squeezeY + low - 0.12 * gone;
        let sx = sx0;
        const hid = lastOpen;
        if (gone > 0) {
          let vis;
          [ex, vis] = goRound(ex);
          sx = sx0 * Math.max(vis, 0.05);
        }
        E.g.style.opacity = hid < 1 ? hid.toFixed(3) : "";
        E.at = [ex, ey, sx, sy];
        E.op = hid; // (out of sight, seen from behind)
        E.g.setAttribute("transform", `translate(${f2(ex)} ${f2(ey)}) rotate(${f2(E.side * 10 * pk)}) scale(${sx.toFixed(3)} ${sy.toFixed(3)})`);
        // (the rings are fully gone well before a yawn's squeeze is complete;
        // gone, as all the time she's asleep, they aren't worked out at all)
        const ringsOn = (1 - shapeFade) * (1 - smooth(0.6, 0.9, Y.squint));
        if (ringsOn >= 0.0005) { // (below that, the opacity reads 0.000)
          E.outer.setAttribute("d", ringPath(E.r, E.seed, cur.rough, t, O.seed, other));
          E.ring.setAttribute("d", ringPath(E.r, E.seed, cur.rough, t, O.seed, other, E.ringW));
        }
        E.open.style.opacity = ringsOn.toFixed(3);
        E.lid.setAttribute("height", f2((E.r * 2.5 + 12) * lidAmt));
        E.lid.setAttribute("transform", `rotate(${f2(E.side * cur.slant)})`);
        E.happy.style.opacity = clamp(cur.happy, 0, 1).toFixed(3);
        E.closed.style.opacity = clamp(closed - cur.happy, 0, 1).toFixed(3);
        E.spark.style.opacity = clamp(cur.spark * (1 - shapeFade), 0, 1).toFixed(3);
      });

      // whiskers: as her face goes round (walking up the screen) they come
      // along a little: the far cheek's (the way she goes) stay at its edge,
      // the near cheek's come round onto the face, shorter, seen end on. (The
      // way her head points, V.h: turning around it's all on its way over.)
      const wt = smooth(0, 40, gone) * Math.abs(V.h);
      const tickDx = R.tickEls.map((tick, i) => {
        const s = (i === 0 ? -1 : 1) * (other > 0.5 ? -1 : 1) * Math.sign(V.h); // the side it's on now, along her head
        const far = s > 0 ? wt : 0, near = s < 0 ? wt : 0;
        const dx = Math.sign(V.h) * (wt * 4 + far * 2 + near * 12), k = 1 + 0.15 * far - 0.55 * near;
        for (const line of tick.children) {
          if (!wt) { if (line.root) { line.removeAttribute("transform"); line.root = null; } continue; }
          line.root = line.root || line.getAttribute("d").match(/M(\S+) (\S+)/).slice(1).map(Number);
          const [x, y] = line.root;
          line.setAttribute("transform", `translate(${f2(x + dx)} ${f2(y)}) scale(${k.toFixed(3)} 1) translate(${-x} ${-y})`);
        }
        return turn * 7 + dx;
      });
      // (where things are in her face: carryEyes needs to know)
      R.tickAt = P.ticks.map((q, i) => {
        if (!q) return null;
        const o = P.ticks[1 - i];
        return [(o ? lerp(q[0], -o[0], other) : q[0]) + tickDx[i], o ? lerp(q[1], o[1], other) : q[1]];
      });
      // the fangs sit in her face too, so as it goes round they go round her
      // head with it, like the eyes: along the curve, and narrower side-on
      let fangX = P.fangs[0] * V.h + lookX + turn * 9, fangW = 1;
      if (gone > 0) {
        let vis;
        [fangX, vis] = goRound(fangX);
        fangW = Math.max(vis, 0.05);
      }
      const fangY = P.fangs[1] + cur.eyeY * 0.6 + lookY * 0.5 - 0.12 * gone;
      R.fangAt = [fangX, fangY, P.fangs[2] * (0.6 + 0.4 * fangs)];
      R.ticks.setAttribute("transform", `translate(${f2(turn * 7)} ${f2(0.3 * squeezeY + 2 * pk + low)})`);
      // (and like her eyes they're there or not, whatever the angle: lastOpen)
      R.ticks.style.opacity = (0.85 * (1 - clamp(cur.closed, 0, 1) * 0.4) * lastOpen).toFixed(3);

      // the little vampire fangs give way to the open mouth (yawning), and
      // to the little chewing one for as long as she smacks or chews (not just
      // while it's open, so they don't flicker between chews). With a letter in
      // her mouth they bite into its top edge (a little lower, over the paper).
      // As her face goes round (walking away) they go with her eyes: never
      // fangs on the back of her head, and never half there (lastOpen)
      const fangsShown = fangs * (1 - smooth(0, 0.25, Y.open)) * (1 - munch) * lastOpen;
      R.fangs.style.opacity = fangsShown.toFixed(3);
      R.fangs.style.display = fangsShown > 0.001 ? "" : "none";
      const fs = P.fangs[2];
      const bite = R.letter ? 3 * letter : 0;
      // on the pale paper they get a thin outline in her ink
      R.fangs.classList.toggle("biting", bite > 1.5);
      R.fangs.setAttribute(
        "transform",
        `translate(${f2(fangX)} ${f2(fangY + bite)}) scale(${(fs * (0.6 + 0.4 * fangs) * (1 + bite * 0.1) * fangW).toFixed(3)} ${f2(fs * (0.6 + 0.4 * fangs) * (1 + bite * 0.1))})`,
      );

      // a letter held in her mouth by its top edge: the top disappears into
      // her mouth, the rest hangs below. It hangs a little crooked, sways with
      // her steps and swings like a pendulum when she's carried around; the
      // mouth line stays put.
      if (R.letter) {
        const L = R.letter;
        L.g.style.display = L.lip.style.display = letter > 0.01 ? "" : "none";
        if (letter > 0.01) {
          const [lx, ly, ls] = P.letter;
          const steps = P.legs ? clamp(gaitPace / 40, 0, 1) * 5 * Math.sin(walkPhase) : 0;
          const rot = clamp((-6 + steps) * V.h - (sit ? sp.swing.x * 0.7 : 0) - tilt * 0.3, -16, 16);
          L.g.setAttribute(
            "transform",
            `translate(${f2(lx * V.h + lookX + turn * 9)} ${f2(ly + cur.eyeY * 0.6 + lookY * 0.5)}) scale(${f2(ls * (0.5 + 0.5 * letter))})`,
          );
          L.lip.setAttribute("transform", L.g.getAttribute("transform"));
          L.paper.setAttribute("transform", `rotate(${f2(rot)})`);
          // (it's out of her face, so it fades with it too)
          const faceOp = R.face.style.opacity === "" ? 1 : +R.face.style.opacity;
          L.g.style.opacity = (clamp(letter * 1.4, 0, 1) * faceOp).toFixed(3);
          L.lip.style.opacity = clamp(letter * 1.4, 0, 1).toFixed(3);
        }
      }

      // yawning mouth: it moves up into the face as it opens
      if (R.mouth) {
        const ch = P.smack ? chew : 0;
        const on = Y.open > 0.015 || ch > 0.04;
        const M = R.mouth;
        M.g.style.display = on ? "" : "none";
        const mx = YW.x + lookX * 0.6 + turn * 9, my = YW.y - YW.up * Y.raise + cur.eyeY * 0.5 + lookY * 0.4;
        mouthAt = { face: R.face, x: mx, y: my };
        if (on) {
          const m = ch > 0.04 ? mouthShape(P.smack.w, P.smack.h, ch) : mouthShape(YW.w, YW.h, Y.open);
          M.g.setAttribute("transform", `translate(${f2(mx)} ${f2(my)})`);
          // only a pixel or two open, it would be a thin red hairline: it fades in
          M.g.style.opacity = smooth(0.5, 3, m.h).toFixed(3);
          M.inside.setAttribute("d", m.d);
          M.clip.setAttribute("d", m.d);
          M.teeth.setAttribute("d", ch > 0.04 ? "" : m.fangs); // too small for fangs
          // the tongue lies in the bottom of the mouth
          M.tongue.setAttribute("cx", "0");
          M.tongue.setAttribute("cy", f2(m.h));
          M.tongue.setAttribute("rx", f2(m.hw * 0.75));
          M.tongue.setAttribute("ry", f2(m.h * 0.42));
        }
      }
    }

    requestAnimationFrame(frame);

    const api = {
      el: svg,
      get pose() { return pose; },
      get state() { return stateName; },
      // current (eased) values of the most telling parameters, for the dev panel
      params() {
        const keys = ["tilt", "turn", "lookX", "lookY", "eye", "lid", "slant", "earL", "earR", "tailAmp", "tailSpeed", "breathe"];
        const out = {};
        for (const k of keys) out[k] = cur[k];
        out.swing = sp.swing.x;
        out.sag = sp.sag.x;
        out.offX = sp.offX.x;
        out.offY = sp.offY.x;
        out.squash = sp.squash.x;
        return out;
      },
      // switch to a state; a state with the other pose also lies down / gets up
      setState(name, overrides = {}, quick = false) {
        if (!STATES[name]) return;
        stateName = name;
        setTargets(name, overrides);
        // (in a snap, the body takes its new shape at once too, or it would
        // grow into it after the pose has changed)
        if (quick) for (const k of ["leap", "run"]) cur[k] = target[k];
        api.setPose(STATES[name].pose, quick);
      },
      setPose(p, quick = false) {
        if (p === pose) return;
        yawn = smack = null; // changing pose swallows a yawn
        // a new change of mind finishes the old one (one that's only just begun
        // never happened)
        if (trans) shown = t - trans.t0 < 0.08 ? trans.from : trans.to;
        if (pose === "walk" && shown === "walk") {
          leaving = { pose: "walk", ...snapshot() };
          slope = 0;
          sp.slope.x = sp.slope.v = 0;
          for (const s of [sp.headFace, sp.face, sp.tailFace]) { s.x = facing; s.v = 0; }
        }
        pose = p;
        if (p === "walk") {
          leaving = null;
          // setting off up or down from standing, crouching...
          if (slope && shown !== "walk" && POSES[shown].mirror) {
            leaving = { pose: shown, ...snapshot() };
            faceWalk();
          }
        } else if (shown !== "walk") leaving = null;
        frozen.trans = null;
        trans = p === shown ? null : { from: shown, to: p, t0: t, dur: quick ? 0.12 : transDur(shown, p, held) };
      },
      // remember where the pointer went down; returns "head" | "body"
      // (tail and ears can't be grabbed at all, see styles.css)
      grab(clientX, clientY, targetEl) {
        const m = toPage(scene);
        let gx = 120, gy = 54;
        if (m) {
          const pt = svg.createSVGPoint();
          pt.x = clientX;
          pt.y = clientY;
          const q = pt.matrixTransform(m.inverse());
          gx = q.x;
          gy = q.y;
        }
        const on = (sel) => targetEl && targetEl.closest && targetEl.closest(sel);
        const from = trans ? trans.to : shown;
        let part;
        // lying (on her belly or her back): always by the head
        if (from === "loaf" || from === "back") part = "head";
        else if (from === "walk") {
          const lx = sp.face.x < 0 ? 240 - gx : gx; // undo the mirror
          part = lx > 112 && gy < 165 ? "head" : "body";
        } else if (from === "crouch" || from === "stand") {
          part = on(".head") ? "head" : "body"; // the head is drawn in front
        } else part = on(".head") || gy < 118 ? "head" : "body";
        grip = { part, x: gx, y: gy, from };
        return part;
      },
      setFangs(on) { fangsOn = !!on; },
      // a letter in her mouth (shows while she sits or walks). instant: no
      // little pop, e.g. when she comes back into view already carrying it
      setLetter(on, instant) {
        letterOn = !!on;
        if (instant) letter = letterOn ? 1 : 0;
      },
      // she puts the letter down: it drops out of her mouth onto the floor in
      // front of her and lies there (until openLetter or pickUpLetter)
      dropLetter() {
        if (!letterOn) return false;
        letterOn = false;
        const R = rigs[shown];
        const sm = scene.getCTM(), lm = R.letter && letter > 0.3 && R.letter.paper.getCTM();
        letter = 0;
        dropLetterAt(sm && lm ? sm.inverse().multiply(lm) : { a: 1.15, b: 0, e: 120, f: 175 });
        return true;
      },
      // the letter on the floor goes back into her mouth (she's picked up)
      pickUpLetter() {
        if (!floorLetter) return false;
        floorLetter.el.remove();
        floorLetter = null;
        api.setLetter(true, true);
        return true;
      },
      // open it: the letter on the floor (or in her mouth) unfolds into a note
      // above her with this message (below her, or to one side, when it doesn't
      // fit on the screen; room: see noteSpot)
      openLetter(text, room) {
        if (letterOn) { letterOn = false; letter = 0; }
        return openNote(text, room); // "above" | "below"
      },
      // she's another size, or somewhere else: the open note moves if it has to
      placeLetter(room) { return placeNote(room); }, // "above" | "below" | null
      // fold the note up again; then it's gone
      closeLetter() { if (note && note.tc == null) note.tc = t; },
      // no letter anywhere, right away
      clearLetter() {
        letterOn = false;
        letter = 0;
        if (floorLetter) { floorLetter.el.remove(); floorLetter = null; }
        if (note) { note.g.remove(); note = null; }
      },
      // where the letter is now: "mouth" | "floor" | "open" | null
      get letterAt() { return letterOn ? "mouth" : note && note.tc == null ? "open" : floorLetter ? "floor" : null; },
      // is this element part of the letter on the floor / the open note?
      letterPart(target) {
        if (!target || !target.closest) return null;
        return target.closest(".floor-letter") ? "floor" : target.closest(".note") ? "note" : null;
      },
      // scratch marks and hearts belong on the screen, not on the
      // cat: before she moves away this hands them over: a standalone <svg>
      // (same size and coordinates as the cat's own) holding the marks, plus
      // the floaters still in the air (for GadseRig.floaters().adopt), and
      // clears them here. null if there's nothing.
      takeMarks() {
        for (const R of Object.values(rigs)) (R.arms || []).forEach((a) => { if (a.mark) { endMark(a.mark); a.mark = null; } });
        const floating = floats.take(t);
        if (!marks.childElementCount && !floating.length) return null;
        const out = el("svg", { class: "cat", viewBox: "0 0 240 256" });
        out.appendChild(marks.cloneNode(true));
        marks.replaceChildren();
        return { svg: out, floaters: floating };
      },
      // walking: which way she faces (1 right, -1 left), how steeply she walks
      // up (down to -1) or down (up to 1) the screen, and how fast she goes
      get facing() { return facing; },
      setFacing(dir, steep = 0) {
        facing = dir < 0 ? -1 : 1;
        slope = clamp(steep, -1, 1);
        // not seen from the side yet: no turning around, just face that way
        if (!POSES[shown].mirror || (trans && !POSES[trans.from].mirror)) {
          faceWalk();
        }
      },
      setPace(pxPerSec) { pace = Math.max(0, pxPerSec); },
      // design sheet: hold a transition at one moment
      freeze({ trans: tr, yawn: yp, smack: sm, side = 1 } = {}) {
        if (sm != null) {
          smack = { t0: t, chews: [{ at: 0, dur: 1, big: 1 }], end: 2 };
          frozen.smack = sm;
        }
        if (yp != null) {
          yawn = { t0: t, dur: 2.8, side, big: 1 };
          frozen.yawn = yp;
        }
        if (tr) {
          const [from, to, p] = tr;
          shown = from;
          pose = to;
          trans = { from, to, t0: 0, dur: transDur(from, to, false) };
          frozen.trans = p;
        }
      },
      // while held: how far (px) her lowest dangling foot hangs below the
      // spot where she normally stands; 0 if no feet are out
      footDrop() {
        const R = rigs.sit;
        const m = toPage(scene);
        if (!R.feet || !m || sp.feetOut.x < 0.3) return 0;
        const inv = m.inverse();
        let low = -Infinity;
        for (const foot of R.feet) {
          if (foot.style.display === "none") continue;
          const b = foot.getBoundingClientRect();
          const pt = svg.createSVGPoint();
          pt.x = b.left + b.width / 2;
          pt.y = b.bottom;
          low = Math.max(low, pt.matrixTransform(inv).y);
        }
        return Math.max(0, low - 231);
      },
      // let go: she drops dy px. onMove(y) is called every frame with how far
      // above the landing spot she is (-dy … 0), to move her window
      fall(dy, onMove) {
        if (dy <= 0) return;
        fall.y = -dy;
        fall.v = 0;
        fall.onMove = onMove;
        fall.on = true;
        resume();
      },
      // out of sight or back in it (main.js): see mayPause
      setHidden(h) {
        hidden = !!h;
        if (!hidden) resume();
      },
      setHeld(h) {
        if (h) resume();
        if (held && !h && !fall.on) {
          sp.squash.x = 0.84; // land
          sp.squash.v = 0;
        }
        if (h) { fall.on = false; yawn = smack = null; } // caught mid-air; picked up mid-yawn
        held = h;
      },
      setVelocity(vx, vy) { vel.x = vx; vel.y = vy; },
      // puffed up into a ball (sitting): she swells and tips over backwards,
      // legs first; off, the air rushes out and she tips back
      setBall(on) { bal.on = !!on; resume(); },
      // she wriggles, trying to get back down
      ballTug(strength = 1) {
        sp.flip.v += (Math.random() < 0.5 ? -1 : 1) * 70 * strength;
        sp.feetSwing.v += 160 * strength;
        sp.earFlop.v += 60 * strength;
      },
      get ball() { return clamp(sp.puff.x, 0, 1); },
      // a big yawn, sitting or lying; false if she can't right now (walking,
      // held, asleep, mid-transition, already yawning...)
      yawn() {
        if (yawn || smack || held || fall.on || trans || letterOn || !POSES[shown].yawn) return false;
        if (cur.closed > 0.4 || cur.happy > 0.4 || cur.scratch > 0.2 || cur.paw > 0.2 || cur.stretch > 0.2) return false;
        yawn = { t0: t, dur: rand(2.5, 3.1), side: Math.random() < 0.5 ? -1 : 1, big: rand(0.88, 1) };
        blinkT = -1;
        return true;
      },
      // fast asleep she smacks her lips, dreaming of something tasty: three to
      // five little chews, no two alike; false if she isn't asleep
      smack() {
        if (smack || yawn || held || fall.on || trans || !POSES[shown].smack || cur.closed < 0.8) return false;
        const chews = [];
        const n = 3 + Math.floor(Math.random() * 3);
        let at = 0;
        for (let i = 0; i < n; i++) {
          const dur = rand(0.6, 0.78);
          chews.push({ at, dur, big: rand(0.75, 1) * (i === n - 1 ? 0.7 : 1) });
          at += dur + rand(0.06, 0.2) + (Math.random() < 0.25 ? 0.5 : 0);
        }
        smack = { t0: t, chews, end: at };
        return true;
      },
      // awake, sitting, she munches something: n quick chews, her head
      // nodding along. Returns how long it takes (s), or false if she can't
      // right now (not sitting yet, held, yawning...)
      chew(n = 6, onBite = null) {
        if (smack || yawn || held || fall.on || trans || shown !== "sit" || cur.closed > 0.4) return false;
        const chews = [];
        let at = 0;
        for (let i = 0; i < n; i++) {
          const dur = rand(0.3, 0.42);
          chews.push({ at, dur, big: rand(0.7, 1) * (i === n - 1 ? 0.6 : 1) });
          at += dur + rand(0.03, 0.12) + (i === 2 && Math.random() < 0.5 ? 0.35 : 0);
        }
        smack = { t0: t, chews, end: at, awake: true, onBite };
        return at;
      },
      twitchEar() { earTwitch = 1; },
      // pulling up short: a puff of dust and a wobble
      skid(strength = 0.4) { puffDust(strength); sp.jiggle.v += 0.7 * strength; },
      bump(amount = 1) { sp.squash.v -= 1.6 * amount; },
      // where her mouth is on the page right now (px), or null (no mouth in this pose)
      mouth() {
        const m = mouthAt && toPage(mouthAt.face);
        if (!m) return null;
        const s = svg.createSVGPoint();
        s.x = mouthAt.x;
        s.y = mouthAt.y;
        const p = s.matrixTransform(m);
        return [p.x, p.y, Math.hypot(m.a, m.b)];
      },
      // a heart floats up from her (side: -1 left / 1 right, leans that way)
      heart(side = 0, delay = 0) {
        const P = POSES[pose];
        floats.add({
          kind: "heart", d: heartPath(), t0: t + delay, life: rand(1.6, 2),
          x: (P.mirror && facing < 0 ? 240 - P.hearts[0] : P.hearts[0]) + side * 10 + rand(-22, 22), y: P.hearts[1] + rand(2, 14),
          drift: side * rand(4, 10) + rand(-5, 5), rot: rand(-14, 14), phase: rand(0, 6.28), size: rand(0.7, 0.85),
        });
      },
    };
    // whatever she's told, she's drawn again soon (see next); only asking
    // her something (the dev panel polls params) doesn't wake her
    const ASKING = new Set(["params", "mouth", "letterPart", "footDrop"]);
    for (const [k, d] of Object.entries(Object.getOwnPropertyDescriptors(api))) {
      if (typeof d.value === "function" && !ASKING.has(k)) api[k] = (...args) => { wake(); return d.value(...args); };
    }
    return api;
  }

  window.GadseRig = { create, STATES, floaters };
})();
