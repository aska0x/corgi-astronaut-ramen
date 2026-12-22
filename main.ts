// Corgi Astronaut Slurping Ramen in Zero Gravity — one original picture,
// drawn entirely by this program (flat vector shapes, 2x supersampling,
// hand-rolled PNG encoder). No dependencies, no network, deterministic.
import { deflateSync } from "node:zlib";
import { writeFileSync, mkdirSync } from "node:fs";

const W = 1024, H = 1024, SS = 2; // output size, supersample factor
const SW = W * SS, SH = H * SS;
const px = new Float32Array(SW * SH * 3);

type Col = [number, number, number];
const C = (hex: string): Col => [
  parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16),
];
const mix = (a: Col, b: Col, t: number): Col =>
  [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

function blend(x: number, y: number, col: Col, alpha: number) {
  if (x < 0 || y < 0 || x >= SW || y >= SH || alpha <= 0) return;
  const i = (y * SW + x) * 3;
  px[i] += (col[0] - px[i]) * alpha;
  px[i + 1] += (col[1] - px[i + 1]) * alpha;
  px[i + 2] += (col[2] - px[i + 2]) * alpha;
}

// All shape coordinates are in output (1024) space; scaled by SS inside.
function fillEllipse(cx: number, cy: number, rx: number, ry: number, col: Col, alpha = 1, rot = 0) {
  const r = Math.max(rx, ry);
  const x0 = Math.floor((cx - r) * SS), x1 = Math.ceil((cx + r) * SS);
  const y0 = Math.floor((cy - r) * SS), y1 = Math.ceil((cy + r) * SS);
  const cos = Math.cos(rot), sin = Math.sin(rot);
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
    const dx = x / SS - cx, dy = y / SS - cy;
    const u = (dx * cos + dy * sin) / rx, v = (-dx * sin + dy * cos) / ry;
    if (u * u + v * v <= 1) blend(x, y, col, alpha);
  }
}
const disc = (cx: number, cy: number, r: number, col: Col, alpha = 1) =>
  fillEllipse(cx, cy, r, r, col, alpha);

function ring(cx: number, cy: number, r: number, wdt: number, col: Col, alpha = 1, a0 = 0, a1 = Math.PI * 2) {
  const steps = Math.max(24, Math.floor(r * SS * 2));
  for (let i = 0; i <= steps; i++) {
    const a = a0 + (a1 - a0) * (i / steps);
    disc(cx + Math.cos(a) * r, cy + Math.sin(a) * r, wdt / 2, col, alpha);
  }
}

function fillPoly(pts: [number, number][], col: Col, alpha = 1) {
  let minY = 1e9, maxY = -1e9;
  for (const p of pts) { minY = Math.min(minY, p[1]); maxY = Math.max(maxY, p[1]); }
  for (let y = Math.floor(minY * SS); y <= Math.ceil(maxY * SS); y++) {
    const yy = y / SS, xs: number[] = [];
    for (let i = 0; i < pts.length; i++) {
      const [x1, y1] = pts[i], [x2, y2] = pts[(i + 1) % pts.length];
      if ((y1 <= yy && y2 > yy) || (y2 <= yy && y1 > yy))
        xs.push(x1 + ((yy - y1) / (y2 - y1)) * (x2 - x1));
    }
    xs.sort((a, b) => a - b);
    for (let k = 0; k + 1 < xs.length; k += 2)
      for (let x = Math.floor(xs[k] * SS); x <= Math.ceil(xs[k + 1] * SS); x++)
        blend(x, y, col, alpha);
  }
}

function roundRect(x: number, y: number, w: number, h: number, r: number, col: Col, alpha = 1) {
  fillPoly([[x + r, y], [x + w - r, y], [x + w, y + r], [x + w, y + h - r],
    [x + w - r, y + h], [x + r, y + h], [x, y + h - r], [x, y + r]], col, alpha);
  disc(x + r, y + r, r, col, alpha); disc(x + w - r, y + r, r, col, alpha);
  disc(x + r, y + h - r, r, col, alpha); disc(x + w - r, y + h - r, r, col, alpha);
}

// Thick stroked path through points (round caps/joins), optional taper.
function stroke(pts: [number, number][], wdt: number, col: Col, alpha = 1, taper = 0) {
  let total = 0; const seg: number[] = [];
  for (let i = 1; i < pts.length; i++) {
    const d = Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
    seg.push(d); total += d;
  }
  let done = 0;
  for (let i = 1; i < pts.length; i++) {
    const steps = Math.max(2, Math.ceil(seg[i - 1] * SS));
    for (let s = 0; s <= steps; s++) {
      const t = s / steps, gt = total ? (done + seg[i - 1] * t) / total : 0;
      const w = wdt * (1 - taper * gt);
      disc(pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * t,
           pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * t, w / 2, col, alpha);
    }
    done += seg[i - 1];
  }
}

function bez(p0: [number, number], p1: [number, number], p2: [number, number],
             p3: [number, number], wdt: number, col: Col, alpha = 1, taper = 0) {
  const pts: [number, number][] = [];
  for (let i = 0; i <= 60; i++) {
    const t = i / 60, u = 1 - t;
    pts.push([
      u * u * u * p0[0] + 3 * u * u * t * p1[0] + 3 * u * t * t * p2[0] + t * t * t * p3[0],
      u * u * u * p0[1] + 3 * u * u * t * p1[1] + 3 * u * t * t * p2[1] + t * t * t * p3[1],
    ]);
  }
  stroke(pts, wdt, col, alpha, taper);
}

// Deterministic PRNG for stars / speckles.
let seed = 20261223;
const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };

// Tiny stroke font for the cup label (only the letters we need).
const GLYPH: Record<string, [number, number, number, number][]> = {
  R: [[0, 0, 0, 1], [0, 0, .7, 0], [.7, 0, .7, .45], [.7, .45, 0, .45], [.35, .45, .75, 1]],
  A: [[0, 1, .4, 0], [.4, 0, .8, 1], [.18, .62, .62, .62]],
  M: [[0, 1, 0, 0], [0, 0, .4, .55], [.4, .55, .8, 0], [.8, 0, .8, 1]],
  E: [[.7, 0, 0, 0], [0, 0, 0, 1], [0, .5, .6, .5], [0, 1, .7, 1]],
  N: [[0, 1, 0, 0], [0, 0, .8, 1], [.8, 1, .8, 0]],
  "!": [[.1, 0, .1, .7]],
};
function text(s: string, x: number, y: number, size: number, col: Col, wdt = 5) {
  let cx = x;
  for (const ch of s) {
    if (ch === ".") { disc(cx + size * .1, y + size * .95, wdt * .7, col); cx += size * .35; continue; }
    const g = GLYPH[ch]; if (!g) { cx += size * .5; continue; }
    for (const [x1, y1, x2, y2] of g)
      stroke([[cx + x1 * size, y + y1 * size], [cx + x2 * size, y + y2 * size]], wdt, col);
    cx += size * 1.02;
  }
  return cx - x;
}

// ---------- palette ----------
const WALL_T = C("#1b4256"), WALL_B = C("#0b2233"), PANEL = C("#14364a");
const METAL = C("#9fb4c0"), METAL_D = C("#5d7684"), RIM_L = C("#d7e5ec");
const SPACE = C("#071426"), EARTH = C("#2e7fd9"), EARTH_D = C("#1b4f9e");
const LAND = C("#4caf6d"), LAND_D = C("#2e7d4f"), CLOUD = C("#ffffff");
const ORANGE = C("#e8913a"), ORANGE_D = C("#c46a1e"), CREAM = C("#fff3e0");
const SUIT = C("#f4f6f8"), SUIT_SH = C("#c9d6de"), SUIT_D = C("#8fa6b3");
const RED = C("#d63a2f"), RED_D = C("#a8261d"), NOODLE = C("#f7d774");
const NOODLE_D = C("#e0aa3e"), INK = C("#26313a"), PINK = C("#f6a5b8");

// ---------- station wall ----------
for (let y = 0; y < SH; y++) {
  const col = mix(WALL_T, WALL_B, y / SH);
  for (let x = 0; x < SW; x++) blend(x, y, col, 1);
}
// wall panels + rivets
for (const px0 of [0, 300, 980]) stroke([[px0, 0], [px0, 1024]], 3, PANEL, .8);
for (const py0 of [120, 900]) stroke([[0, py0], [1024, py0]], 3, PANEL, .8);
for (let i = 0; i < 9; i++) {
  disc(24 + i * 122, 24, 5, METAL_D); disc(24 + i * 122, 1000, 5, METAL_D);
}
// ceiling pipe + blinking lights
stroke([[0, 62], [1024, 62]], 26, METAL_D);
stroke([[0, 54], [1024, 54]], 8, METAL, .8);
for (const [lx, lc] of [[120, "#ffd166"], [180, "#7be0a3"], [240, "#ff8fa3"]] as const) {
  disc(lx, 96, 10, C(lc)); disc(lx, 96, 20, C(lc), .18);
}
// floor-ish lower panel glow
fillEllipse(512, 1080, 640, 190, C("#1d5a74"), .35);

// ---------- big round window with Earth ----------
const WX = 688, WY = 352, WR = 268;
disc(WX, WY, WR + 26, C("#0a1a28"), .55);            // soft shadow
disc(WX, WY, WR, METAL_D);                            // rim
disc(WX, WY, WR - 14, METAL);
disc(WX, WY, WR - 34, SPACE);                         // glass / space
for (let i = 0; i < 16; i++) {                        // rim bolts
  const a = (i / 16) * Math.PI * 2;
  disc(WX + Math.cos(a) * (WR - 24), WY + Math.sin(a) * (WR - 24), 7, METAL_D);
  disc(WX + Math.cos(a) * (WR - 26), WY + Math.sin(a) * (WR - 26), 3, RIM_L);
}
ring(WX, WY, WR - 8, 6, RIM_L, .7, Math.PI * 1.05, Math.PI * 1.75); // rim highlight
// stars inside window
for (let i = 0; i < 130; i++) {
  const a = rnd() * Math.PI * 2, r = Math.sqrt(rnd()) * (WR - 48);
  const sx = WX + Math.cos(a) * r, sy = WY + Math.sin(a) * r;
  if (sy > WY + 60 && Math.hypot(sx - WX, sy - (WY + 330)) < 330) continue; // behind Earth
  disc(sx, sy, 1 + rnd() * 2.2, CLOUD, .35 + rnd() * .6);
}
// Earth: big limb rising through the lower window (clipped by re-masking)
const EX = WX - 6, EY = WY + 306, ER = 298;
for (let y = Math.floor((WY - WR) * SS); y <= Math.ceil((WY + WR) * SS); y++)
  for (let x = Math.floor((WX - WR) * SS); x <= Math.ceil((WX + WR) * SS); x++) {
    const dx = x / SS - WX, dy = y / SS - WY;
    if (dx * dx + dy * dy > (WR - 34) * (WR - 34)) continue;
    const ex = x / SS - EX, ey = y / SS - EY;
    const d = Math.hypot(ex, ey);
    if (d <= ER) {
      const t = Math.min(1, Math.max(0, (ey / ER + 1) / 2));
      blend(x, y, mix(C("#5db3f0"), EARTH_D, t * .85), 1);
    }
  }
// continents + clouds, only where inside both Earth and window
function onEarth(x: number, y: number) {
  return Math.hypot(x - EX, y - EY) < ER - 6 && Math.hypot(x - WX, y - WY) < WR - 40;
}
function blob(cx: number, cy: number, rx: number, ry: number, col: Col, alpha: number, rot = 0) {
  const r = Math.max(rx, ry);
  for (let y = Math.floor((cy - r) * SS); y <= Math.ceil((cy + r) * SS); y++)
    for (let x = Math.floor((cx - r) * SS); x <= Math.ceil((cx + r) * SS); x++) {
      const dx = x / SS - cx, dy = y / SS - cy;
      const u = (dx * Math.cos(rot) + dy * Math.sin(rot)) / rx;
      const v = (-dx * Math.sin(rot) + dy * Math.cos(rot)) / ry;
      if (u * u + v * v <= 1 && onEarth(x / SS, y / SS)) blend(x, y, col, alpha);
    }
}
blob(566, 478, 62, 44, LAND, 1, -.4); blob(606, 500, 44, 34, LAND_D, 1, .3);
blob(540, 512, 36, 28, LAND_D, 1, .5); blob(792, 456, 72, 48, LAND, 1, .25);
blob(846, 500, 46, 36, LAND_D, 1, -.3); blob(748, 512, 40, 30, LAND_D, 1, .4);
blob(688, 552, 60, 34, LAND, .95, .1); blob(640, 572, 38, 24, LAND_D, .95, -.2);
blob(512, 552, 34, 26, LAND_D, .95, .5); blob(884, 452, 30, 24, LAND, .9, .3);
// thin curved cloud bands (strokes, clipped by sampling onEarth)
function cloudBand(cx: number, cy: number, rx: number, ry: number, a0: number, a1: number, w: number, alpha: number) {
  for (let i = 0; i <= 90; i++) {
    const a = a0 + (a1 - a0) * (i / 90);
    const x = cx + Math.cos(a) * rx, y = cy + Math.sin(a) * ry;
    if (onEarth(x, y)) disc(x, y, w, CLOUD, alpha);
  }
}
cloudBand(640, 470, 130, 34, Math.PI * .95, Math.PI * 1.75, 7, .55);
cloudBand(790, 520, 120, 30, Math.PI * 1.05, Math.PI * 1.8, 6, .5);
cloudBand(610, 548, 150, 36, Math.PI * 1.0, Math.PI * 1.7, 7, .65);
cloudBand(850, 440, 80, 22, Math.PI * 1.0, Math.PI * 1.8, 6, .8);
blob(880, 520, 90, 110, C("#0a2c5e"), .28, .2); // terminator shade
// atmosphere glow along the limb
for (let i = 0; i <= 220; i++) { // atmosphere glow, clipped to the window
  const a = Math.PI * (1.14 + 0.72 * (i / 220));
  const gx = EX + Math.cos(a) * (ER - 2), gy = EY + Math.sin(a) * (ER - 2);
  if (Math.hypot(gx - WX, gy - WY) < WR - 38) disc(gx, gy, 4, C("#9fdcff"), .9);
  const hx = EX + Math.cos(a) * (ER + 8), hy = EY + Math.sin(a) * (ER + 8);
  if (Math.hypot(hx - WX, hy - WY) < WR - 42) disc(hx, hy, 8, C("#5db3f0"), .2);
}
// window glass sheen
fillEllipse(WX - 110, WY - 130, 150, 62, CLOUD, .06, -.6);
fillEllipse(WX - 150, WY - 90, 90, 34, CLOUD, .06, -.6);

// ---------- dotted orbit ring for the floating toppings ----------
for (let i = 0; i < 90; i++) {
  const a = (i / 90) * Math.PI * 2, rot = -0.24;
  const ox = Math.cos(a) * 445, oy = Math.sin(a) * 305;
  const x = 478 + ox * Math.cos(rot) - oy * Math.sin(rot);
  const y = 522 + ox * Math.sin(rot) + oy * Math.cos(rot);
  if (i % 2 === 0) disc(x, y, 3.2, C("#bfe3f2"), .4);
}

// ---------- safety tether curling to the wall ----------
bez([196, 500], [90, 430], [150, 300], [84, 196], 9, C("#e8b13c"));
bez([196, 500], [90, 430], [150, 300], [84, 196], 3.5, C("#fff0c0"));
disc(84, 196, 17, METAL_D); disc(84, 196, 10, METAL); disc(80, 192, 4, RIM_L);

// ---------- backpack (life support) ----------
roundRect(138, 462, 128, 208, 34, SUIT_SH);
roundRect(138, 462, 128, 208, 34, SUIT_D, .25);
roundRect(158, 486, 88, 60, 14, METAL);
disc(182, 516, 12, RED); disc(216, 516, 12, C("#39c26d"));
roundRect(158, 562, 88, 18, 9, METAL_D);
roundRect(158, 592, 88, 18, 9, METAL_D);
stroke([[150, 462], [150, 670]], 6, RIM_L, .8);

// ---------- legs kicking in zero-g (short corgi legs in suit) ----------
// far leg, bent up
stroke([[330, 700], [262, 762], [300, 828]], 74, SUIT_SH);
stroke([[330, 700], [262, 762], [300, 828]], 74, SUIT_D, .18);
fillEllipse(312, 842, 52, 34, RED, 1, .5);            // boot
fillEllipse(300, 832, 40, 24, C("#ef6a5a"), 1, .5);
// near leg, stretched out
stroke([[500, 706], [572, 772], [540, 848]], 80, SUIT);
fillEllipse(532, 864, 56, 36, RED, 1, -.35);
fillEllipse(520, 852, 42, 25, C("#ef6a5a"), 1, -.35);
ring(545, 800, 40, 10, SUIT_D, .8, .4, 2.4);          // suit cuff wrinkles

// ---------- torso: puffy tiny suit, tilted as it floats ----------
fillEllipse(412, 606, 192, 158, SUIT, 1, -0.28);
fillEllipse(412, 606, 192, 158, SUIT_SH, .28, -0.28); // soft shading base
fillEllipse(392, 578, 168, 132, SUIT, 1, -0.28);      // lit top
fillEllipse(430, 648, 118, 92, CREAM, .9, -0.28);     // belly patch
ring(412, 606, 176, 7, SUIT_D, .55, 2.5, 4.4);        // seam
// chest control panel
roundRect(424, 512, 108, 82, 16, METAL_D);
roundRect(432, 520, 92, 66, 12, C("#22333f"));
disc(454, 542, 11, RED); disc(484, 542, 11, C("#ffd166")); disc(514, 542, 11, C("#39c26d"));
roundRect(444, 564, 70, 10, 5, C("#7be0a3"));
roundRect(444, 564, 44, 10, 5, C("#d8ffe9"));
// mission patch: tiny ramen bowl badge
disc(322, 540, 30, C("#1b4f9e")); ring(322, 540, 30, 5, C("#ffd166"));
fillEllipse(322, 546, 17, 9, CLOUD); fillEllipse(322, 541, 17, 6, NOODLE);
stroke([[330, 528], [340, 516]], 4, C("#ffd166"));
// belt + hose from backpack to chest
stroke([[300, 688], [420, 724], [540, 680]], 20, SUIT_D, .9);
roundRect(398, 696, 52, 34, 8, METAL);
bez([250, 520], [320, 470], [400, 500], [448, 545], 15, SUIT_D);
bez([250, 520], [320, 470], [400, 500], [448, 545], 6, RIM_L, .8);

// ---------- left arm reaching under the floating cup ----------
stroke([[296, 636], [404, 752], [548, 768]], 70, SUIT_D, .55); // sleeve outline
stroke([[296, 636], [404, 752], [548, 768]], 60, SUIT);
stroke([[316, 664], [420, 764], [540, 778]], 22, SUIT_SH, .8);  // sleeve shade
fillEllipse(566, 766, 38, 30, ORANGE, 1, -.2);        // paw cupping the cup
fillEllipse(566, 766, 38, 30, ORANGE_D, .15, -.2);
for (const dx of [-15, 0, 15]) stroke([[566 + dx, 748], [566 + dx, 732]], 5, ORANGE_D, .8);

// ---------- floating instant ramen cup ----------
fillEllipse(672, 842, 108, 20, C("#000000"), .22);   // soft shadow blob
fillPoly([[568, 646], [776, 646], [738, 816], [606, 816]], RED);
fillPoly([[568, 646], [640, 646], [626, 816], [606, 816]], RED_D, .55); // shade side
fillPoly([[578, 700], [766, 700], [758, 744], [586, 744]], CREAM);     // label band
text("RAMEN", 604, 706, 34, RED_D, 6);
disc(672, 786, 17, C("#ffd166"));                     // egg-yolk logo dot
ring(672, 786, 24, 5, CREAM, .9);
fillEllipse(672, 646, 104, 30, C("#f2b04e"));         // broth surface
fillEllipse(672, 646, 104, 30, C("#c47a1e"), .35);
fillEllipse(672, 642, 88, 23, C("#f7c873"));
// noodle mound + toppings in the cup
for (let i = 0; i < 7; i++) {
  const nx = 606 + i * 22;
  bez([nx, 648], [nx + 12, 618], [nx + 26, 652], [nx + 34, 640], 9, i % 2 ? NOODLE : NOODLE_D);
}
disc(626, 632, 15, CLOUD); ring(626, 632, 8, 5, PINK);            // narutomaki
fillEllipse(716, 634, 20, 14, CLOUD); disc(716, 634, 8, C("#f59e0b")); // egg
for (const [gx, gy] of [[656, 626], [688, 640], [640, 648]] as const)
  ring(gx, gy, 6, 4, C("#39c26d"));                               // spring onion

// ---------- noodles escaping in zero-g ----------
// strands hanging from the chopstick bundle back into the cup
for (let i = 0; i < 6; i++) {
  const sx = 628 + i * 9, ex = 612 + i * 22;
  bez([sx, 548], [sx - 26 + i * 8, 596], [ex + 20, 606], [ex, 642], 8,
      i % 2 ? NOODLE_D : NOODLE);
}
// the great slurp: one long strand looping from bundle to mouth
// a loose strand drifting away, curling like a ribbon
bez([700, 620], [790, 560], [760, 470], [838, 430], 8, NOODLE);
bez([838, 430], [884, 408], [884, 452], [846, 462], 8, NOODLE_D);

// ---------- corgi head inside the glass helmet ----------
const HX = 352, HY = 338;
// ears (big, upright — pure corgi)
fillPoly([[258, 330], [238, 176], [330, 262]], ORANGE);
fillPoly([[446, 330], [466, 176], [374, 262]], ORANGE);
fillPoly([[268, 306], [256, 210], [316, 268]], PINK);
fillPoly([[436, 306], [448, 210], [388, 268]], PINK);
stroke([[258, 330], [238, 176], [330, 262]], 7, ORANGE_D, .7);
stroke([[446, 330], [466, 176], [374, 262]], 7, ORANGE_D, .7);
// head + white blaze + muzzle
fillEllipse(HX, 372, 122, 108, ORANGE);
fillEllipse(HX, 372, 122, 108, ORANGE_D, .16);
fillEllipse(HX, 352, 104, 88, ORANGE);
fillPoly([[HX - 26, 282], [HX + 26, 282], [HX + 40, 420], [HX - 40, 420]], CREAM);
fillEllipse(HX, 428, 66, 46, CREAM);
// cheeks / blush
fillEllipse(HX - 84, 416, 26, 16, PINK, .75);
fillEllipse(HX + 84, 416, 26, 16, PINK, .75);
// eyes: big, shiny, glancing right at the noodles
for (const ex of [HX - 52, HX + 52]) {
  fillEllipse(ex, 366, 21, 26, C("#ffffff"));
  disc(ex + 8, 370, 13, INK);
  disc(ex + 12, 362, 5, C("#ffffff"));
  bez([ex - 20, 340], [ex - 6, 326], [ex + 8, 326], [ex + 20, 338], 7, ORANGE_D); // happy brow
}
// nose + open slurping mouth + tongue
fillEllipse(HX, 416, 22, 15, INK);
disc(HX - 7, 410, 6, C("#5a6a75"));
fillEllipse(HX + 26, 452, 30, 20, C("#7a2e22"));       // open mouth (slurp!)
fillEllipse(HX + 30, 462, 20, 11, C("#f2829b"));      // tongue
bez([HX - 44, 444], [HX - 20, 462], [HX - 2, 458], [HX + 4, 446], 6, INK);
// helmet glass + rim
disc(HX, HY, 172, C("#bfe3f2"), .13);
ring(HX, HY, 172, 17, METAL);
ring(HX, HY, 172, 6, RIM_L, .9, Math.PI * 1.08, Math.PI * 1.62);
ring(HX, HY, 158, 4, C("#ffffff"), .5, Math.PI * 1.1, Math.PI * 1.55);
fillEllipse(HX - 96, HY - 104, 62, 26, C("#ffffff"), .28, -.6); // glass sheen
disc(HX - 172, HY + 40, 16, METAL_D); disc(HX + 172, HY + 40, 16, METAL_D); // side lamps
disc(HX - 172, HY + 40, 8, C("#ffd166")); disc(HX + 172, HY + 40, 8, C("#ffd166"));
// narutomaki stuck to the outside of the glass — the gag
// the great slurp, drawn over the helmet rim: bundle -> high loop -> mouth
bez([648, 542], [612, 380], [492, 392], [448, 448], 14, NOODLE_D);
bez([648, 542], [612, 380], [492, 392], [448, 448], 10, NOODLE);
bez([648, 542], [612, 380], [492, 392], [448, 448], 4, C("#ffe9a8"));
bez([638, 554], [596, 430], [512, 452], [456, 472], 8, NOODLE_D);
bez([638, 554], [596, 430], [512, 452], [456, 472], 5, NOODLE);
disc(496, 248, 31, CLOUD); ring(496, 248, 31, 5, C("#e8d8c8"));
ring(496, 248, 17, 8, PINK); disc(496, 248, 7, PINK);

// ---------- right arm + paw gripping the chopsticks ----------
stroke([[528, 572], [584, 540], [618, 516]], 64, SUIT);
ring(600, 528, 34, 11, SUIT_D, .85, -1.2, 1.6);       // cuff
// chopsticks (drawn under the paw, tips in the noodle bundle)
stroke([[548, 438], [656, 556]], 10, C("#8a5a2b"));
stroke([[548, 438], [656, 556]], 4, C("#c98d4b"));
stroke([[584, 428], [676, 546]], 10, C("#8a5a2b"));
stroke([[584, 428], [676, 546]], 4, C("#c98d4b"));
disc(650, 546, 17, NOODLE); disc(650, 546, 17, NOODLE_D, .35); // gripped bundle
fillEllipse(614, 512, 38, 30, ORANGE, 1, -.5);        // paw over sticks
for (const t of [-14, 2, 18])
  stroke([[614 + t, 492], [622 + t, 474]], 6, ORANGE_D, .85);

// ---------- floating toppings: a tiny ramen solar system ----------
function narutomaki(x: number, y: number, r: number) {
  disc(x, y, r, CLOUD); ring(x, y, r, 4, C("#e8d8c8"));
  ring(x, y, r * .55, r * .3, PINK); disc(x, y, r * .24, PINK);
}
function eggHalf(x: number, y: number, r: number, rot: number) {
  fillEllipse(x, y, r, r * .78, CLOUD, 1, rot);
  fillEllipse(x, y, r * .48, r * .4, C("#f59e0b"), 1, rot);
  fillEllipse(x - r * .15, y - r * .15, r * .16, r * .12, C("#ffd166"), 1, rot);
}
narutomaki(150, 760, 26);
eggHalf(872, 716, 34, .5);
eggHalf(128, 428, 26, -.6);
narutomaki(908, 300, 22);
for (const [gx, gy, gr] of [[238, 884, 13], [812, 848, 15], [932, 540, 12],
                            [96, 596, 12], [560, 150, 13], [330, 96, 11]] as const) {
  disc(gx, gy, gr, C("#39c26d")); disc(gx - gr * .3, gy - gr * .3, gr * .35, C("#8fe6ae"));
}
for (const [ox, oy] of [[430, 128], [880, 640], [196, 660], [760, 168]] as const)
  ring(ox, oy, 11, 6, C("#2e9e57"));                  // spring-onion rings
// drifting broth droplets
for (const [dx, dy, dr] of [[520, 640, 9], [792, 596, 7], [600, 392, 7],
                            [452, 806, 8], [848, 392, 6], [268, 520, 6]] as const) {
  disc(dx, dy, dr, C("#f2b04e"), .9); disc(dx - dr * .3, dy - dr * .3, dr * .35, C("#ffe9a8"));
}
// floating juice pouch with straw, bottom-left
roundRect(96, 812, 74, 96, 14, C("#7c4dff"));
roundRect(96, 812, 74, 30, 14, C("#9d7bff"));
disc(133, 866, 17, C("#ffd166"));
stroke([[150, 812], [176, 768]], 9, C("#ff8fa3"));

// ---------- warm light from the window + vignette ----------
fillEllipse(760, 420, 420, 360, C("#ffe9b8"), .07);
for (let y = 0; y < SH; y += 2) for (let x = 0; x < SW; x += 2) {
  const d = Math.hypot(x / SS - 512, y / SS - 500) / 760;
  if (d > .72) {
    const a = Math.min(.34, (d - .72) * .8);
    blend(x, y, C("#04101c"), a); blend(x + 1, y, C("#04101c"), a);
    blend(x, y + 1, C("#04101c"), a); blend(x + 1, y + 1, C("#04101c"), a);
  }
}

// ---------- downsample + PNG encode ----------
const raw = Buffer.alloc(H * (1 + W * 3));
for (let y = 0; y < H; y++) {
  raw[y * (1 + W * 3)] = 0;
  for (let x = 0; x < W; x++) {
    let r = 0, g = 0, b = 0;
    for (let dy = 0; dy < SS; dy++) for (let dx = 0; dx < SS; dx++) {
      const i = ((y * SS + dy) * SW + x * SS + dx) * 3;
      r += px[i]; g += px[i + 1]; b += px[i + 2];
    }
    const o = y * (1 + W * 3) + 1 + x * 3, n = SS * SS;
    raw[o] = Math.round(r / n); raw[o + 1] = Math.round(g / n); raw[o + 2] = Math.round(b / n);
  }
}
const CRC_TABLE = new Int32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  CRC_TABLE[n] = c;
}
function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}
const ihdr = Buffer.alloc(13);
ihdr.writeUInt32BE(W, 0); ihdr.writeUInt32BE(H, 4);
ihdr[8] = 8; ihdr[9] = 2; // 8-bit RGB
const png = Buffer.concat([
  Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
  chunk("IHDR", ihdr),
  chunk("IDAT", deflateSync(raw, { level: 9 })),
  chunk("IEND", Buffer.alloc(0)),
]);

// Grader runs from a read-only cwd: write /output first, local copy only as fallback.
try {
  mkdirSync("/output", { recursive: true });
  writeFileSync("/output/entry.png", png);
  console.log(`wrote /output/entry.png (${png.length} bytes, ${W}x${H})`);
} catch {
  writeFileSync("entry.png", png);
  console.log(`wrote entry.png (${png.length} bytes, ${W}x${H})`);
}
