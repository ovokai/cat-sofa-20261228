// One Image: The Cat Who Definitely Didn't Touch the Sofa
// Zero-dependency Node program: hand-draws a flat cartoon scene into a
// pixel buffer (2x supersampled for anti-aliasing), then encodes it as a
// 1024x1024 PNG with a small built-in PNG writer (zlib from node:zlib).
//
// The gag, staged for instant thumbnail reading:
//   left  - a big orange cat sitting bolt upright, paws neatly together,
//           huge innocent eyes looking up and AWAY from the sofa,
//           eyebrows raised, tiny "o" mouth... with a tuft of white
//           stuffing still stuck to one paw.
//   right - a deep-teal sofa in ruins: giant claw tears with stuffing
//           bursting out, a dark cat-shaped dent pressed into the seat
//           cushion, orange fur tufts everywhere, a toppled throw cushion
//           on the floor, and a trail of stuffing puffs leading from the
//           sofa straight to the cat. Even the picture on the wall hangs
//           crooked. No text anywhere.
import { deflateSync } from "node:zlib";
import { mkdirSync, readdirSync, rmSync, writeFileSync, chmodSync } from "node:fs";
import { join } from "node:path";

// ---------------------------------------------------------------- canvas
const W = 1024;          // final image size (kit gate: exactly 1024x1024)
const SS = 2;            // supersampling factor for anti-aliasing
const DW = W * SS;       // device-pixel width/height of the paint buffer
const buf = new Uint8Array(DW * DW * 3);

type RGB = [number, number, number];
const C = (hex: string): RGB => [
  parseInt(hex.slice(1, 3), 16),
  parseInt(hex.slice(3, 5), 16),
  parseInt(hex.slice(5, 7), 16),
];

// Deterministic RNG so every run produces byte-identical output.
let seed = 20261228;
const rnd = (): number => {
  seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

// Paint one device pixel with alpha blending.
function px(x: number, y: number, col: RGB, a: number): void {
  if (x < 0 || y < 0 || x >= DW || y >= DW || a <= 0) return;
  const i = (y * DW + x) * 3;
  if (a >= 1) { buf[i] = col[0]; buf[i + 1] = col[1]; buf[i + 2] = col[2]; return; }
  buf[i] = buf[i] + (col[0] - buf[i]) * a;
  buf[i + 1] = buf[i + 1] + (col[1] - buf[i + 1]) * a;
  buf[i + 2] = buf[i + 2] + (col[2] - buf[i + 2]) * a;
}

// ------------------------------------------------------- shape primitives
// All coordinates below are in final-image (1024) space; each primitive
// scales them by SS and rasterises by scanning its bounding box.

function fillEllipse(cx: number, cy: number, rx: number, ry: number, col: RGB, a = 1): void {
  const x0 = Math.floor((cx - rx) * SS), x1 = Math.ceil((cx + rx) * SS);
  const y0 = Math.floor((cy - ry) * SS), y1 = Math.ceil((cy + ry) * SS);
  for (let y = y0; y <= y1; y++) {
    const dy = (y / SS - cy) / ry;
    for (let x = x0; x <= x1; x++) {
      const dx = (x / SS - cx) / rx;
      if (dx * dx + dy * dy <= 1) px(x, y, col, a);
    }
  }
}

function fillRoundRect(x: number, y: number, w: number, h: number, r: number, col: RGB, a = 1): void {
  const x0 = Math.floor(x * SS), x1 = Math.ceil((x + w) * SS);
  const y0 = Math.floor(y * SS), y1 = Math.ceil((y + h) * SS);
  for (let py = y0; py <= y1; py++) {
    const fy = py / SS;
    for (let pxx = x0; pxx <= x1; pxx++) {
      const fx = pxx / SS;
      const qx = Math.max(x + r - fx, 0, fx - (x + w - r));
      const qy = Math.max(y + r - fy, 0, fy - (y + h - r));
      if (qx * qx + qy * qy <= r * r) px(pxx, py, col, a);
    }
  }
}

// Rounded rectangle rotated by `ang` radians around its centre (for the
// toppled throw cushion lying on the floor).
function fillRoundRectRot(cx: number, cy: number, w: number, h: number, r: number, ang: number, col: RGB, a = 1): void {
  const cos = Math.cos(-ang), sin = Math.sin(-ang);
  const ext = Math.hypot(w, h) / 2;
  const x0 = Math.floor((cx - ext) * SS), x1 = Math.ceil((cx + ext) * SS);
  const y0 = Math.floor((cy - ext) * SS), y1 = Math.ceil((cy + ext) * SS);
  for (let py = y0; py <= y1; py++) {
    for (let pxx = x0; pxx <= x1; pxx++) {
      const dx = pxx / SS - cx, dy = py / SS - cy;
      const lx = dx * cos - dy * sin, ly = dx * sin + dy * cos;
      const qx = Math.max(Math.abs(lx) - (w / 2 - r), 0);
      const qy = Math.max(Math.abs(ly) - (h / 2 - r), 0);
      if (qx * qx + qy * qy <= r * r) px(pxx, py, col, a);
    }
  }
}

function fillPoly(pts: Array<[number, number]>, col: RGB, a = 1): void {
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const [x, y] of pts) {
    minX = Math.min(minX, x); maxX = Math.max(maxX, x);
    minY = Math.min(minY, y); maxY = Math.max(maxY, y);
  }
  const x0 = Math.floor(minX * SS), x1 = Math.ceil(maxX * SS);
  const y0 = Math.floor(minY * SS), y1 = Math.ceil(maxY * SS);
  for (let py = y0; py <= y1; py++) {
    const fy = py / SS;
    for (let pxx = x0; pxx <= x1; pxx++) {
      const fx = pxx / SS;
      let inside = false;
      for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
        const [xi, yi] = pts[i], [xj, yj] = pts[j];
        if ((yi > fy) !== (yj > fy) && fx < ((xj - xi) * (fy - yi)) / (yj - yi) + xi) inside = !inside;
      }
      if (inside) px(pxx, py, col, a);
    }
  }
}

// Thick line with round caps (whiskers, stripes, seams, claw marks).
function capsule(x1: number, y1: number, x2: number, y2: number, width: number, col: RGB, a = 1): void {
  const r = width / 2;
  const minX = Math.min(x1, x2) - r, maxX = Math.max(x1, x2) + r;
  const minY = Math.min(y1, y2) - r, maxY = Math.max(y1, y2) + r;
  const vx = x2 - x1, vy = y2 - y1;
  const len2 = vx * vx + vy * vy || 1;
  for (let py = Math.floor(minY * SS); py <= Math.ceil(maxY * SS); py++) {
    const fy = py / SS;
    for (let pxx = Math.floor(minX * SS); pxx <= Math.ceil(maxX * SS); pxx++) {
      const fx = pxx / SS;
      let t = ((fx - x1) * vx + (fy - y1) * vy) / len2;
      t = Math.max(0, Math.min(1, t));
      const dx = fx - (x1 + t * vx), dy = fy - (y1 + t * vy);
      if (dx * dx + dy * dy <= r * r) px(pxx, py, col, a);
    }
  }
}

// Elliptical ring / arc stroke (brows, tail curl, dent rim, rug border).
function strokeEllipse(cx: number, cy: number, rx: number, ry: number, width: number, col: RGB, a = 1, a0 = 0, a1 = Math.PI * 2): void {
  const pad = width;
  const x0 = Math.floor((cx - rx - pad) * SS), x1 = Math.ceil((cx + rx + pad) * SS);
  const y0 = Math.floor((cy - ry - pad) * SS), y1 = Math.ceil((cy + ry + pad) * SS);
  for (let py = y0; py <= y1; py++) {
    const fy = py / SS;
    for (let pxx = x0; pxx <= x1; pxx++) {
      const fx = pxx / SS;
      const q = Math.hypot((fx - cx) / rx, (fy - cy) / ry);
      if (Math.abs(q - 1) * Math.min(rx, ry) > width / 2) continue;
      let ang = Math.atan2(fy - cy, fx - cx);
      if (ang < 0) ang += Math.PI * 2;
      let lo = a0, hi = a1;
      if (hi < lo) hi += Math.PI * 2;
      if ((ang >= lo && ang <= hi) || (ang + Math.PI * 2 >= lo && ang + Math.PI * 2 <= hi)) px(pxx, py, col, a);
    }
  }
}

// A tapered claw slash: lens-shaped tear along a direction.
function slash(cx: number, cy: number, ang: number, len: number, wid: number, col: RGB, a = 1): void {
  const dx = Math.cos(ang), dy = Math.sin(ang);
  const nx = -dy, ny = dx;
  const pts: Array<[number, number]> = [];
  const N = 14;
  for (let i = 0; i <= N; i++) {
    const t = i / N, along = (t - 0.5) * len;
    const wHalf = Math.sin(t * Math.PI) * wid / 2;
    pts.push([cx + dx * along + nx * wHalf, cy + dy * along + ny * wHalf]);
  }
  for (let i = N; i >= 0; i--) {
    const t = i / N, along = (t - 0.5) * len;
    const wHalf = Math.sin(t * Math.PI) * wid / 2;
    pts.push([cx + dx * along - nx * wHalf, cy + dy * along - ny * wHalf]);
  }
  fillPoly(pts, col, a);
}

// A puff of white stuffing: cluster of overlapping soft circles.
function stuffing(cx: number, cy: number, scale: number): void {
  const white = C("#ffffff"), shade = C("#d9dee6");
  const blobs: Array<[number, number, number]> = [
    [0, 0, 26], [-24, 8, 19], [24, 6, 20], [-10, -16, 18], [14, -14, 17], [0, 14, 20],
  ];
  for (const [ox, oy, r] of blobs) fillEllipse(cx + ox * scale, cy + oy * scale + 4 * scale, r * scale, r * 0.82 * scale, shade);
  for (const [ox, oy, r] of blobs) fillEllipse(cx + ox * scale, cy + oy * scale, r * scale, r * 0.82 * scale, white);
}

// A fluffy tuft of shed orange fur: many short fine strands fanning out
// of a soft base, so it reads as fur rather than a tiny hand.
function furTuft(cx: number, cy: number, scale: number, col: RGB): void {
  fillEllipse(cx, cy + 3 * scale, 15 * scale, 8 * scale, col, 0.9);
  for (let i = 0; i < 11; i++) {
    const ang = -Math.PI / 2 + (i - 5) * 0.24 + (rnd() - 0.5) * 0.18;
    const len = (15 + rnd() * 13) * scale;
    capsule(cx, cy, cx + Math.cos(ang) * len, cy + Math.sin(ang) * len, 3.6 * scale, col);
  }
  fillEllipse(cx, cy, 10 * scale, 6 * scale, col);
}

// ---------------------------------------------------------------- palette
const INK = C("#2b2118");        // warm near-black outline
const WALL = C("#f4e3c2");       // cream wall
const WALL_D = C("#ecd7ae");
const FLOOR = C("#b57e4e");      // wood floor
const FLOOR_D = C("#9a683c");
const RUG = C("#b8433a");        // rust-red rug
const RUG_D = C("#93322c");
const SOFA = C("#1e6f6a");       // deep teal sofa
const SOFA_L = C("#2b8f88");     // lit cushion faces
const SOFA_D = C("#15504d");     // shadowed teal
const SOFA_XD = C("#0e3a38");    // deepest teal (the cat-shaped dent)
const TEAR = C("#fdf6e3");       // pale torn lining inside claw rips
const MUSTARD = C("#e8a91c");    // throw cushion
const MUSTARD_D = C("#c98d12");
const ORANGE = C("#f59a3c");     // the cat
const ORANGE_D = C("#d97c22");   // tabby stripes
const CREAM = C("#fff3df");      // cat chest / muzzle
const PINK = C("#f28ba8");

// ------------------------------------------------------------------- room
function drawRoom(): void {
  // Wall with a soft vertical gradient feel (two flat bands + skirting).
  fillRoundRect(-10, -10, W + 20, 660, 0, WALL);
  fillRoundRect(-10, 470, W + 20, 180, 0, WALL_D, 0.55);
  fillRoundRect(-10, 628, W + 20, 26, 0, C("#e2c491"));
  capsule(0, 628, W, 628, 5, C("#c9a86f"));
  // Wood floor with plank seams.
  fillRoundRect(-10, 650, W + 20, W - 640, 0, FLOOR);
  for (let y = 712; y < W; y += 62) capsule(0, y, W, y, 4, FLOOR_D, 0.8);
  for (let i = 0; i < 7; i++) {
    const x = 60 + i * 150 + (i % 2) * 40;
    capsule(x, 650 + (i % 3) * 62, x, 712 + (i % 3) * 62, 4, FLOOR_D, 0.7);
  }
  // Rug under cat and sofa, with a darker border ring.
  fillEllipse(512, 872, 478, 128, RUG_D);
  fillEllipse(512, 866, 462, 118, RUG);
  strokeEllipse(512, 866, 420, 98, 7, C("#d97b5f"), 0.9);
  // A framed landscape picture, hanging noticeably crooked (more evidence).
  const pcx = 196, pcy = 196, pang = 0.16;
  fillRoundRectRot(pcx, pcy + 8, 252, 192, 10, pang, C("#000000"), 0.16);
  fillRoundRectRot(pcx, pcy, 252, 192, 10, pang, C("#7a4a26"));
  fillRoundRectRot(pcx, pcy, 222, 162, 6, pang, C("#bfe0ea"));
  // little hills + sun inside the frame, rotated with it
  const rot = (x: number, y: number): [number, number] => {
    const dx = x - pcx, dy = y - pcy;
    return [pcx + dx * Math.cos(pang) - dy * Math.sin(pang),
            pcy + dx * Math.sin(pang) + dy * Math.cos(pang)];
  };
  fillPoly([rot(96, 268), rot(180, 196), rot(252, 268)], C("#7fae5a"));
  fillPoly([rot(196, 268), rot(262, 210), rot(306, 268)], C("#5d9247"));
  const [sunX, sunY] = rot(262, 152);
  fillEllipse(sunX, sunY, 24, 24, C("#f6c945"));
  // Wall clock on the right, also slightly askew.
  fillEllipse(884, 168, 62, 62, C("#7a4a26"));
  fillEllipse(884, 168, 52, 52, C("#fff8ec"));
  capsule(884, 168, 884, 132, 8, INK);
  capsule(884, 168, 912, 184, 8, INK);
  fillEllipse(884, 168, 7, 7, INK);
}

// ------------------------------------------------------------------- sofa
function drawSofa(): void {
  // Ground shadow.
  fillEllipse(656, 806, 348, 44, C("#000000"), 0.20);
  // Wooden legs.
  for (const lx of [386, 902]) {
    fillPoly([[lx - 16, 742], [lx + 16, 742], [lx + 10, 806], [lx - 10, 806]], C("#6e421f"));
  }
  // Backrest block (dark outline pass first, then the teal body).
  fillRoundRect(352, 292, 618, 330, 56, INK);
  fillRoundRect(360, 300, 602, 314, 50, SOFA);
  // Two back cushions: left one plump and tidy, right one slumped.
  fillRoundRect(392, 326, 252, 238, 42, INK);
  fillRoundRect(398, 332, 240, 226, 38, SOFA_L);
  fillRoundRect(662, 338, 252, 238, 42, INK);
  fillRoundRect(668, 344, 240, 226, 38, SOFA_L);
  // Cushion buttons.
  for (const [bx, by] of [[518, 445], [788, 457]] as Array<[number, number]>) {
    fillEllipse(bx, by, 11, 11, SOFA_D);
    fillEllipse(bx, by, 5, 5, SOFA_XD);
  }
  // Seat base + two seat cushions.
  fillRoundRect(352, 600, 618, 158, 40, INK);
  fillRoundRect(360, 608, 602, 142, 34, SOFA);
  fillRoundRect(404, 556, 248, 104, 34, INK);
  fillRoundRect(410, 562, 236, 92, 30, SOFA_L);
  fillRoundRect(668, 562, 248, 104, 34, INK);
  fillRoundRect(674, 568, 236, 92, 30, SOFA_L);
  // Armrests (chunky, rounded) drawn over the cushions' outer edges.
  fillRoundRect(322, 428, 118, 318, 52, INK);
  fillRoundRect(330, 436, 102, 302, 46, SOFA);
  fillEllipse(381, 462, 46, 34, SOFA_L);
  fillRoundRect(876, 428, 118, 318, 52, INK);
  fillRoundRect(884, 436, 102, 302, 46, SOFA);
  fillEllipse(935, 462, 46, 34, SOFA_L);
  // Stitching seams down the base front.
  capsule(656, 690, 656, 742, 5, SOFA_D, 0.8);
}

// ------------------------------------------------- the evidence (wreckage)
function drawEvidence(): void {
  // 1) Cat-shaped dent pressed into the right seat cushion: a dark curled
  //    silhouette (body, head, ears, tail) with a pale rim light below.
  const dent = SOFA_XD;
  strokeEllipse(772, 622, 100, 42, 7, C("#57b8ae"), 0.85, Math.PI * 0.08, Math.PI * 0.92); // rim light
  fillEllipse(762, 614, 92, 37, dent);                 // curled body
  fillEllipse(840, 598, 35, 31, dent);                 // head resting on paws
  fillPoly([[816, 580], [824, 546], [842, 572]], dent); // ear
  fillPoly([[844, 570], [862, 544], [866, 578]], dent); // ear
  strokeEllipse(690, 612, 32, 25, 15, dent, 1, Math.PI * 0.7, Math.PI * 1.75); // tail wrap
  // A peacefully closed eye pressed into the dent: someone slept here.
  strokeEllipse(846, 598, 13, 9, 5, C("#57b8ae"), 0.95, Math.PI * 0.15, Math.PI * 0.85);

  // 2) Giant claw tears. Each rip: dark outline slash, pale lining inside,
  //    and stuffing bursting from the biggest ones.
  const rip = (cx: number, cy: number, ang: number, len: number, wid: number): void => {
    slash(cx, cy, ang, len + 10, wid + 9, INK);
    slash(cx, cy, ang, len, wid, TEAR);
  };
  // Right back cushion: four long parallel rips, stuffing erupting.
  for (let i = 0; i < 4; i++) {
    rip(742 + i * 44, 452 - i * 6, 1.12, 196 - Math.abs(i - 1.5) * 26, 21);
  }
  stuffing(806, 404, 1.25);
  stuffing(748, 512, 0.95);
  stuffing(872, 486, 0.8);
  // Right armrest: another set of four, dragging downward.
  for (let i = 0; i < 4; i++) {
    rip(908 + i * 24, 586, 1.38, 150 - Math.abs(i - 1.5) * 18, 16);
  }
  stuffing(940, 528, 0.85);
  // Left back cushion got off lightly: just two small rips (contrast!).
  rip(486, 470, 1.05, 84, 13);
  rip(522, 478, 1.05, 70, 12);
  // Seat-front scratches on the base.
  for (let i = 0; i < 4; i++) rip(700 + i * 30, 716, 1.5, 62, 11);

  // 3) Orange fur tufts shed all over the teal (impossible to miss).
  const furSpots: Array<[number, number, number]> = [
    [470, 392, 1.0], [586, 520, 0.9], [700, 392, 1.1], [852, 560, 1.0],
    [430, 606, 0.95], [618, 622, 1.05], [724, 640, 0.9], [896, 640, 1.0],
    [381, 520, 0.9], [935, 680, 0.95], [560, 356, 0.85], [790, 356, 0.9],
  ];
  for (const [fx, fy, fs] of furSpots) furTuft(fx, fy, fs, ORANGE);
  // A few drifting in the air beside the sofa.
  furTuft(316, 380, 0.8, ORANGE);
  furTuft(348, 300, 0.65, ORANGE);
  furTuft(958, 340, 0.7, ORANGE);

  // 4) Toppled mustard throw cushion on the floor, torn, stuffing spilling.
  fillEllipse(612, 868, 150, 30, C("#000000"), 0.18);
  fillRoundRectRot(606, 812, 228, 150, 44, -0.32, INK);
  fillRoundRectRot(606, 812, 214, 136, 40, -0.32, MUSTARD);
  fillRoundRectRot(606, 812, 176, 100, 32, -0.32, MUSTARD_D, 0.45);
  rip(560, 792, 0.9, 96, 17);
  rip(596, 806, 0.9, 82, 15);
  stuffing(548, 758, 0.9);
  stuffing(676, 862, 0.75);
  furTuft(652, 776, 1.0, ORANGE);
  furTuft(540, 848, 0.9, ORANGE);

  // 5) Trail of stuffing puffs + paw prints from the sofa to the cat:
  //    the smoking-gun breadcrumb trail.
  stuffing(452, 806, 0.62);
  stuffing(392, 846, 0.55);
  stuffing(336, 820, 0.5);
  const paw = (cx: number, cy: number, s: number): void => {
    fillEllipse(cx, cy, 15 * s, 12 * s, C("#8a5a33"), 0.85);
    for (const [ox, oy] of [[-16, -13], [-6, -18], [5, -18], [15, -13]] as Array<[number, number]>) {
      fillEllipse(cx + ox * s, cy + oy * s, 6 * s, 7.5 * s, C("#8a5a33"), 0.85);
    }
  };
  paw(478, 856, 1.0);
  paw(416, 812, 0.95);
  paw(362, 864, 0.9);
  // Unravelled ball of yarn by the sofa leg, string snaking toward the cat.
  fillEllipse(952, 838, 40, 40, INK);
  fillEllipse(952, 838, 34, 34, C("#c94f6d"));
  strokeEllipse(952, 838, 26, 15, 5, C("#a83a55"), 1, 0.2, 2.9);
  strokeEllipse(952, 838, 15, 27, 5, C("#a83a55"), 1, 2.6, 5.6);
  capsule(920, 862, 856, 884, 6, C("#c94f6d"));
  capsule(856, 884, 806, 864, 6, C("#c94f6d"));
  capsule(806, 864, 764, 888, 6, C("#c94f6d"));
}

// -------------------------------------------------------------------- cat
// Sitting bolt upright beside the sofa, paws together, wearing the most
// innocent face a cat can manufacture. Pupils point up and AWAY from the
// wreckage; a tuft of sofa stuffing is still stuck to one paw.
function drawCat(): void {
  const cx = 196; // cat centre x; base of the cat sits on the rug ~y 912
  fillEllipse(cx + 6, 916, 150, 30, C("#000000"), 0.20); // shadow

  // Tail curled around the side, striped, tip flicking up innocently.
  strokeEllipse(cx + 96, 856, 92, 52, 40, INK, 1, Math.PI * 0.55, Math.PI * 1.62);
  strokeEllipse(cx + 96, 856, 92, 52, 31, ORANGE, 1, Math.PI * 0.55, Math.PI * 1.62);
  for (const t of [0.78, 1.02, 1.26]) {
    const a = Math.PI * t;
    const tx = cx + 96 + Math.cos(a) * 92, ty = 856 + Math.sin(a) * 52;
    capsule(tx, ty - 14, tx, ty + 14, 10, ORANGE_D);
  }

  // Body: a plump upright teardrop (wide haunches, narrower shoulders).
  fillEllipse(cx, 792, 118, 128, INK);
  fillEllipse(cx, 788, 110, 121, ORANGE);
  fillEllipse(cx, 700, 92, 96, INK);
  fillEllipse(cx, 696, 85, 90, ORANGE);
  // Cream chest bib.
  fillEllipse(cx, 742, 52, 84, CREAM);
  // Haunch curves + tabby stripes on the flanks.
  strokeEllipse(cx - 78, 812, 44, 74, 7, ORANGE_D, 0.9, Math.PI * 0.6, Math.PI * 1.45);
  strokeEllipse(cx + 78, 812, 44, 74, 7, ORANGE_D, 0.9, Math.PI * 1.55, Math.PI * 0.4 + Math.PI * 2);
  for (const [sx, sy, ang] of [[cx - 88, 716, 0.5], [cx - 96, 756, 0.35], [cx + 88, 716, -0.5], [cx + 96, 756, -0.35]] as Array<[number, number, number]>) {
    capsule(sx, sy, sx + Math.sin(ang) * 34, sy + Math.cos(ang) * 30, 11, ORANGE_D);
  }
  // Front legs straight down, paws neatly together (butter wouldn't melt).
  for (const lx of [cx - 34, cx + 34]) {
    fillRoundRect(lx - 24, 764, 48, 138, 22, INK);
    fillRoundRect(lx - 18, 764, 36, 132, 17, ORANGE);
    fillEllipse(lx, 902, 30, 17, INK);
    fillEllipse(lx, 900, 25, 14, CREAM);
    capsule(lx - 9, 890, lx - 9, 902, 4, C("#d8c3a5"));
    capsule(lx + 9, 890, lx + 9, 902, 4, C("#d8c3a5"));
  }
  // THE smoking gun: white sofa stuffing stuck to the right paw.
  stuffing(cx + 52, 884, 0.62);
  furTuft(cx - 66, 916, 0.8, ORANGE);

  // Ears (tall, alert, halo-adjacent innocence).
  for (const s of [-1, 1]) {
    fillPoly([[cx + s * 108, 512], [cx + s * 96, 396], [cx + s * 34, 468]], INK);
    fillPoly([[cx + s * 100, 504], [cx + s * 91, 412], [cx + s * 42, 466]], ORANGE);
    fillPoly([[cx + s * 88, 492], [cx + s * 84, 436], [cx + s * 54, 468]], PINK);
  }
  // Head: big and round so the face reads at thumbnail size.
  fillEllipse(cx, 548, 126, 112, INK);
  fillEllipse(cx, 544, 118, 105, ORANGE);
  // Forehead tabby stripes.
  for (const ox of [-44, 0, 44]) capsule(cx + ox, 452, cx + ox * 0.9, 492, 11, ORANGE_D);
  // Cream muzzle.
  fillEllipse(cx, 606, 62, 42, CREAM);
  fillEllipse(cx - 66, 592, 30, 24, CREAM, 0.85);
  fillEllipse(cx + 66, 592, 30, 24, CREAM, 0.85);

  // Raised eyebrows: two high arcs of pure, wounded innocence.
  strokeEllipse(cx - 54, 512, 40, 30, 9, ORANGE_D, 1, Math.PI * 1.12, Math.PI * 1.88);
  strokeEllipse(cx + 54, 512, 40, 30, 9, ORANGE_D, 1, Math.PI * 1.12, Math.PI * 1.88);
  // Enormous eyes, pupils rolled up and AWAY from the sofa (to the left).
  for (const s of [-1, 1]) {
    const ex = cx + s * 54, ey = 548;
    fillEllipse(ex, ey, 37, 42, INK);
    fillEllipse(ex, ey, 33, 38, C("#ffffff"));
    fillEllipse(ex - 11, ey - 13, 17, 21, C("#3a2a18"));   // pupil, up-left
    fillEllipse(ex - 17, ey - 21, 6.5, 6.5, C("#ffffff")); // sparkle
    fillEllipse(ex - 4, ey - 4, 3.5, 3.5, C("#ffffff"));
    // Upper lid line, slightly drooped for extra pathos.
    strokeEllipse(ex, ey - 4, 34, 38, 6, INK, 1, Math.PI * 1.08, Math.PI * 1.92);
  }
  // Tiny pink nose + small "o" mouth of astonishment.
  fillPoly([[cx - 13, 592], [cx + 13, 592], [cx, 606]], PINK);
  fillEllipse(cx, 624, 10, 12, INK);
  fillEllipse(cx, 624, 6, 8, C("#8a4a3a"));
  // Whiskers, fanned wide and trembling with virtue.
  for (const s of [-1, 1]) {
    capsule(cx + s * 40, 600, cx + s * 138, 584, 4.5, C("#ffffff"));
    capsule(cx + s * 42, 612, cx + s * 140, 612, 4.5, C("#ffffff"));
    capsule(cx + s * 40, 624, cx + s * 134, 644, 4.5, C("#ffffff"));
  }
  // Rosy cheek blush: the finishing touch of the blameless.
  fillEllipse(cx - 88, 596, 20, 12, PINK, 0.55);
  fillEllipse(cx + 88, 596, 20, 12, PINK, 0.55);
}

// ------------------------------------------------------------- PNG writer
const crcTable = new Int32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  crcTable[n] = c;
}
function crc32(data: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < data.length; i++) c = crcTable[(c ^ data[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length);
  const view = new DataView(out.buffer);
  view.setUint32(0, data.length);
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  out.set(data, 8);
  view.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)));
  return out;
}
function encodePng(): Uint8Array {
  // Downsample the supersampled buffer (2x2 box average) to 1024x1024,
  // prefixing each scanline with filter byte 0.
  const raw = new Uint8Array(W * (1 + W * 3));
  for (let y = 0; y < W; y++) {
    const rowOff = y * (1 + W * 3);
    raw[rowOff] = 0;
    for (let x = 0; x < W; x++) {
      for (let ch = 0; ch < 3; ch++) {
        let sum = 0;
        for (let dy = 0; dy < SS; dy++)
          for (let dx = 0; dx < SS; dx++)
            sum += buf[((y * SS + dy) * DW + (x * SS + dx)) * 3 + ch];
        raw[rowOff + 1 + x * 3 + ch] = Math.round(sum / (SS * SS));
      }
    }
  }
  const ihdr = new Uint8Array(13);
  const iv = new DataView(ihdr.buffer);
  iv.setUint32(0, W);
  iv.setUint32(4, W);
  ihdr[8] = 8;  // bit depth
  ihdr[9] = 2;  // colour type: truecolour RGB
  const parts = [
    new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(raw, { level: 9 })),
    chunk("IEND", new Uint8Array(0)),
  ];
  const total = parts.reduce((n, p) => n + p.length, 0);
  const png = new Uint8Array(total);
  let off = 0;
  for (const p of parts) { png.set(p, off); off += p.length; }
  return png;
}

// -------------------------------------------------------------------- main
function main(): void {
  drawRoom();
  drawSofa();
  drawEvidence();
  drawCat();
  const png = encodePng();

  // Grader sandbox: cwd=/, entry dir read-only, output dir is provided via
  // MAKEFUN_OUTPUT_DIR. Locally, fall back to ./output next to the cwd.
  const outDir = process.env.MAKEFUN_OUTPUT_DIR || join(process.cwd(), "output");
  mkdirSync(outDir, { recursive: true });
  // Clear only the contents, never the output directory itself.
  for (const name of readdirSync(outDir)) {
    rmSync(join(outDir, name), { recursive: true, force: true });
  }
  const outPath = join(outDir, "entry.png");
  writeFileSync(outPath, png);
  chmodSync(outPath, 0o644);
  console.log(`wrote ${outPath} (${png.length} bytes, ${W}x${W})`);
}

main();
