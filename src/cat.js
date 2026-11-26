// Gadse – cat artwork. Builds the cat SVG with all poses and face variants.
// State is controlled from outside through attributes/classes on the <svg>:
//   data-pose = "sit" | "loaf" | "peek"
//   data-eyes = "open" | "half" | "closed" | "happy" | "wide"
//   classes   = blink, purr, dreamy, sleeping, held, pop, twitch, swish
//   style     = --lx / --ly (eye look offset in px)
//
// Style: a lumpy, hand-drawn black silhouette with grainy felt edges and
// mismatched cream ring eyes. No outlines. The edge "boils" slightly like
// hand-drawn animation (see startBoil).
(function () {
  // ---------- face ----------
  // eyes: [{x, y, r}, {x, y, r}] – deliberately not identical
  function eye({ x, y, r }) {
    return `
      <g class="eye">
        <circle class="e-open" cx="${x}" cy="${y}" r="${r}" />
        <circle class="e-wide" cx="${x}" cy="${y}" r="${r * 1.3}" />
        <ellipse class="e-half" cx="${x}" cy="${y + r * 0.32}" rx="${r}" ry="${r * 0.5}" />
        <path class="e-closed" d="M${x - r} ${y + 1} Q${x} ${y + r * 0.9} ${x + r} ${y - 1}" />
        <path class="e-happy" d="M${x - r} ${y + 4} Q${x} ${y - r} ${x + r} ${y + 3}" />
      </g>`;
  }

  function face({ eyes, nose, ticksL, ticksR, blush }) {
    const [a, b] = eyes;
    return `
      <g class="face" filter="url(#gadse-sketch)">
        <g class="eyes">${eye(a)}${eye(b)}</g>
        <ellipse class="nose" cx="${nose.x}" cy="${nose.y}" rx="2.8" ry="2.2" />
        <g class="ticks">
          <path d="M${ticksL.x} ${ticksL.y} l-9 -2" /><path d="M${ticksL.x + 1} ${ticksL.y + 7} l-9 1" />
          <path d="M${ticksR.x} ${ticksR.y} l9 -3" /><path d="M${ticksR.x - 1} ${ticksR.y + 7} l9 0" />
        </g>
        <g class="spark">
          <path d="M${a.x - a.r - 6} ${a.y - a.r - 2} l-4 -6" /><path d="M${a.x - a.r - 1} ${a.y - a.r - 7} l-1 -7" />
          <path d="M${b.x + b.r + 6} ${b.y - b.r - 2} l4 -6" /><path d="M${b.x + b.r + 1} ${b.y - b.r - 7} l1 -7" />
        </g>
        <g class="blush">
          <path d="M${blush[0]} ${blush[1]} l3 -5" /><path d="M${blush[0] + 6} ${blush[1]} l3 -5" />
          <path d="M${blush[2]} ${blush[3]} l3 -5" /><path d="M${blush[2] + 6} ${blush[3]} l3 -5" />
        </g>
      </g>`;
  }

  // ---------- poses ----------
  // Sitting, slightly turned: big round head on a lumpy sack of a body,
  // left ear straight up, right ear leaning out, thick tail curling up behind.
  const SIT = `
    <g class="pose pose-sit">
      <g class="breathe">
        <g class="sil" filter="url(#gadse-fur)">
          <g class="tail"><path class="tail-path" d="M168 182 C 200 192, 226 180, 223 154 C 222 142, 214 132, 205 131" /></g>
          <g class="ear-r-wrap"><path d="M128 60 C 136 48, 146 38, 160 33 C 162 48, 158 62, 150 74 Z" /></g>
          <path d="M58 28 C 70 36, 80 46, 88 55 L 80 80 L 52 74 C 52 58, 54 42, 58 28 Z" />
          <path d="M100 51
                   C 124 49, 146 56, 154 74
                   C 172 90, 190 118, 192 150
                   C 194 174, 186 191, 164 191
                   L 72 191
                   C 52 192, 42 184, 44 170
                   C 46 156, 40 142, 39 126
                   C 37 108, 42 90, 52 76
                   C 62 60, 80 52, 100 51 Z" />
          <path d="M60 191 C 56 182, 62 174, 74 176 C 84 177, 88 186, 84 191 Z" />
          <path d="M90 191 C 88 183, 96 177, 106 179 C 114 181, 116 188, 112 191 Z" />
        </g>
        ${face({
          eyes: [{ x: 76, y: 94, r: 12 }, { x: 117, y: 92, r: 13.5 }],
          nose: { x: 96, y: 106 },
          ticksL: { x: 46, y: 106 },
          ticksR: { x: 146, y: 104 },
          blush: [66, 117, 110, 116],
        })}
      </g>
    </g>`;

  // Lying flat like a loaf, head low on the left and resting on a stretched paw,
  // eyes peeking up, thick tail curled up at the back.
  const LOAF = `
    <g class="pose pose-loaf">
      <g class="breathe">
        <g class="sil" filter="url(#gadse-fur)">
          <g class="tail"><path class="tail-path" d="M196 150 C 206 122, 194 98, 208 76" /></g>
          <path d="M56 134 C 53 122, 55 110, 61 100 C 69 106, 78 113, 85 120 Z" />
          <g class="ear-r-wrap"><path d="M94 120 C 100 111, 107 105, 116 101 C 119 111, 118 121, 112 128 Z" /></g>
          <path d="M28 191
                   C 16 191, 14 178, 27 176
                   L 48 174
                   C 42 160, 45 140, 58 128
                   C 69 118, 84 115, 98 117
                   C 130 112, 172 116, 198 131
                   C 224 146, 228 182, 207 190
                   C 198 192, 186 191, 176 191 Z" />
        </g>
        ${face({
          eyes: [{ x: 64, y: 153, r: 11 }, { x: 97, y: 150, r: 12.5 }],
          nose: { x: 80, y: 165 },
          ticksL: { x: 34, y: 158 },
          ticksR: { x: 124, y: 156 },
          blush: [53, 174, 91, 172],
        })}
      </g>
    </g>`;

  const Z = (x, y, s) =>
    `<path d="M${x} ${y} l${7 * s} 0 l${-7 * s} ${8 * s} l${8 * s} 0" />`;

  const SVG = `
    <svg class="cat" viewBox="0 0 240 200" xmlns="http://www.w3.org/2000/svg" data-pose="sit" data-eyes="open">
      <defs>
        <!-- hand-drawn wobble + grainy felt edge -->
        <filter id="gadse-fur" x="-15%" y="-15%" width="130%" height="130%">
          <feTurbulence type="fractalNoise" baseFrequency="0.03" numOctaves="2" seed="4" result="wob" />
          <feDisplacementMap in="SourceGraphic" in2="wob" scale="8" xChannelSelector="R" yChannelSelector="G" result="w" />
          <feTurbulence class="boil" type="fractalNoise" baseFrequency="0.85" numOctaves="2" seed="1" result="grain" />
          <feDisplacementMap in="w" in2="grain" scale="3.4" xChannelSelector="R" yChannelSelector="G" />
        </filter>
        <!-- slightly wobbly lines for the face -->
        <filter id="gadse-sketch" x="-20%" y="-20%" width="140%" height="140%">
          <feTurbulence class="boil" type="fractalNoise" baseFrequency="0.09" numOctaves="1" seed="2" result="n" />
          <feDisplacementMap in="SourceGraphic" in2="n" scale="2.2" xChannelSelector="R" yChannelSelector="G" />
        </filter>
        <filter id="gadse-soft" x="-20%" y="-200%" width="140%" height="500%">
          <feGaussianBlur stdDeviation="3.5" />
        </filter>
        <clipPath id="gadse-peek-clip"><rect x="0" y="0" width="240" height="150" /></clipPath>
      </defs>

      <ellipse class="shadow" cx="122" cy="191" rx="82" ry="5" filter="url(#gadse-soft)" />

      <g class="pop-wrap">
        <g class="purr-wrap">
          <g class="dangle">
            <g class="peek-wrap">
              ${SIT}
              ${LOAF}
            </g>
          </g>
        </g>
      </g>

      <path class="ledge" d="M36 150 C 80 149, 160 151, 204 150" />

      <g class="dots">
        <circle cx="40" cy="44" r="4.2" /><circle cx="32" cy="29" r="4.6" /><circle cx="27" cy="13" r="5" />
      </g>
      <g class="zzz">
        <g>${Z(150, 110, 1)}</g><g>${Z(166, 92, 1.2)}</g><g>${Z(184, 70, 1.5)}</g>
      </g>
    </svg>`;

  // Line boil: re-seed the noise a few times per second so the edges shimmer
  // like hand-drawn animation frames.
  function startBoil(svg, fps = 6) {
    const nodes = svg.querySelectorAll("feTurbulence.boil");
    let frame = 0;
    return setInterval(() => {
      frame = (frame + 1) % 3;
      nodes.forEach((n, i) => n.setAttribute("seed", String(1 + frame + i * 3)));
    }, 1000 / fps);
  }

  function createCat(container, { boil = true } = {}) {
    container.insertAdjacentHTML("beforeend", SVG);
    const svg = container.lastElementChild;
    if (boil) startBoil(svg);
    return svg;
  }

  window.GadseArt = { createCat };
})();
