// tiny-robot-first-loaf
// A tiny flour-dusted kitchen robot proudly presents its first,
// hilariously lopsided sourdough loaf. Dependency-free Node:
// hand-rolled rasteriser + hand-rolled PNG encoder, deterministic.

import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { deflateSync } from "node:zlib";

const W = 1024;
const H = 1024;
const pixels = new Uint8Array(W * H * 4);

type RGBA = [number, number, number, number];

const INK: RGBA = [18, 38, 44, 255];
const CREAM: RGBA = [250, 238, 214, 255];
const CORAL: RGBA = [244, 114, 84, 255];
const WOOD: RGBA = [146, 94, 56, 255];
const WOOD_DARK: RGBA = [104, 64, 38, 255];
const WHITE: RGBA = [255, 252, 244, 255];

// Deterministic seeded PRNG (mulberry32). No Date, no Math.random.
let seed = 0x5eed1234;
function rand(): number {
  seed |= 0;
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
function randRange(lo: number, hi: number): number {
  return lo + rand() * (hi - lo);
}

// ---- raster helpers -------------------------------------------------------

function setPx(x: number, y: number, c: RGBA): void {
  const xi = Math.round(x);
  const yi = Math.round(y);
  if (xi < 0 || xi >= W || yi < 0 || yi >= H) return;
  const i = (yi * W + xi) * 4;
  const a = c[3] / 255;
  if (a >= 1) {
    pixels[i] = c[0];
    pixels[i + 1] = c[1];
    pixels[i + 2] = c[2];
    pixels[i + 3] = 255;
  } else if (a > 0) {
    pixels[i] = Math.round(c[0] * a + pixels[i] * (1 - a));
    pixels[i + 1] = Math.round(c[1] * a + pixels[i + 1] * (1 - a));
    pixels[i + 2] = Math.round(c[2] * a + pixels[i + 2] * (1 - a));
    pixels[i + 3] = 255;
  }
}

function fillRect(x: number, y: number, w: number, h: number, c: RGBA): void {
  for (let yy = Math.floor(y); yy < y + h; yy++) {
    for (let xx = Math.floor(x); xx < x + w; xx++) setPx(xx, yy, c);
  }
}

function fillEllipse(cx: number, cy: number, rx: number, ry: number, c: RGBA): void {
  const x0 = Math.floor(cx - rx);
  const x1 = Math.ceil(cx + rx);
  const y0 = Math.floor(cy - ry);
  const y1 = Math.ceil(cy + ry);
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const dx = (x - cx) / rx;
      const dy = (y - cy) / ry;
      if (dx * dx + dy * dy <= 1) setPx(x, y, c);
    }
  }
}

function fillCircle(cx: number, cy: number, r: number, c: RGBA): void {
  fillEllipse(cx, cy, r, r, c);
}

function roundedRect(
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
  c: RGBA,
): void {
  for (let yy = Math.floor(y); yy < y + h; yy++) {
    for (let xx = Math.floor(x); xx < x + w; xx++) {
      const qx = Math.max(x + r - xx, 0, xx - (x + w - r));
      const qy = Math.max(y + r - yy, 0, yy - (y + h - r));
      if (qx * qx + qy * qy <= r * r) setPx(xx, yy, c);
    }
  }
}

function thickLine(
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  width: number,
  c: RGBA,
): void {
  const dist = Math.hypot(x1 - x0, y1 - y0);
  const steps = Math.max(1, Math.ceil(dist));
  for (let s = 0; s <= steps; s++) {
    const t = s / steps;
    fillCircle(x0 + (x1 - x0) * t, y0 + (y1 - y0) * t, width / 2, c);
  }
}

function polygon(points: Array<[number, number]>, c: RGBA): void {
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const [x, y] of points) {
    minX = Math.min(minX, x);
    maxX = Math.max(maxX, x);
    minY = Math.min(minY, y);
    maxY = Math.max(maxY, y);
  }
  for (let y = Math.floor(minY); y <= maxY; y++) {
    for (let x = Math.floor(minX); x <= maxX; x++) {
      let inside = false;
      for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
        const [xi, yi] = points[i];
        const [xj, yj] = points[j];
        if (
          yi > y !== yj > y &&
          x < ((xj - xi) * (y - yi)) / (yj - yi) + xi
        ) {
          inside = !inside;
        }
      }
      if (inside) setPx(x, y, c);
    }
  }
}

function triangle(
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  c: RGBA,
): void {
  polygon(
    [
      [x0, y0],
      [x1, y1],
      [x2, y2],
    ],
    c,
  );
}

// Elliptical arc stroke; angles in radians, 0 = east, positive = clockwise
// (screen coordinates, y down).
function arcStroke(
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  start: number,
  end: number,
  width: number,
  c: RGBA,
): void {
  const steps = Math.max(8, Math.ceil(Math.abs(end - start) * Math.max(rx, ry)));
  for (let s = 0; s <= steps; s++) {
    const a = start + ((end - start) * s) / steps;
    fillCircle(cx + Math.cos(a) * rx, cy + Math.sin(a) * ry, width / 2, c);
  }
}

function ringEllipse(
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  width: number,
  c: RGBA,
): void {
  arcStroke(cx, cy, rx, ry, 0, Math.PI * 2, width, c);
}

// Speckle dots inside an ellipse (flour dust, stars, texture).
function speckles(
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  count: number,
  rLo: number,
  rHi: number,
  c: RGBA,
): void {
  for (let n = 0; n < count; n++) {
    const a = rand() * Math.PI * 2;
    const d = Math.sqrt(rand());
    fillCircle(
      cx + Math.cos(a) * rx * d,
      cy + Math.sin(a) * ry * d,
      randRange(rLo, rHi),
      c,
    );
  }
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

// ---- PNG encoder (own CRC32 + node:zlib deflate) --------------------------

const crcTable = new Int32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  crcTable[n] = c;
}

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body), 0);
  return Buffer.concat([len, body, crc]);
}

function encodePNG(): Buffer {
  const raw = Buffer.alloc(H * (1 + W * 4));
  for (let y = 0; y < H; y++) {
    raw[y * (1 + W * 4)] = 0; // filter: none
    raw.set(pixels.subarray(y * W * 4, (y + 1) * W * 4), y * (1 + W * 4) + 1);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(W, 0);
  ihdr.writeUInt32BE(H, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // colour type RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk("IHDR", ihdr),
    pngChunk("IDAT", deflateSync(raw, { level: 9 })),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
}

// ---- background: night kitchen, oven, counter, stool ----------------------

function drawBackground(): void {
  // Vertical gradient, warm spotlight glow, vignette — per pixel.
  for (let y = 0; y < H; y++) {
    const t = y / H;
    let r: number;
    let g: number;
    let b: number;
    if (t < 0.62) {
      const u = t / 0.62;
      r = lerp(20, 29, u); // #14313d -> #1d4a4a
      g = lerp(49, 74, u);
      b = lerp(61, 74, u);
    } else {
      const u = (t - 0.62) / 0.38;
      r = lerp(29, 66, u); // warm lower wall
      g = lerp(74, 56, u);
      b = lerp(74, 44, u);
    }
    for (let x = 0; x < W; x++) {
      const i = (y * W + x) * 4;
      // Warm radial glow from the pendant lamp, top-left.
      const dLamp = Math.hypot(x - 235, y - 150);
      const glow = Math.max(0, 1 - dLamp / 760);
      const warm = glow * glow * 62;
      // Gentle oven glow spilling from the right.
      const dOven = Math.hypot(x - 780, y - 560);
      const ovenGlow = Math.max(0, 1 - dOven / 560);
      const ovenWarm = ovenGlow * ovenGlow * 34;
      // Vignette.
      const dCentre = Math.hypot(x - 512, y - 500) / 760;
      const vig = 1 - 0.34 * Math.max(0, dCentre - 0.45);
      pixels[i] = Math.min(255, (r + warm + ovenWarm) * vig);
      pixels[i + 1] = Math.min(255, (g + warm * 0.72 + ovenWarm * 0.45) * vig);
      pixels[i + 2] = Math.min(255, (b + warm * 0.34) * vig);
      pixels[i + 3] = 255;
    }
  }

  // Faint wall tiles.
  const tile: RGBA = [210, 235, 230, 16];
  for (let x = 64; x < W; x += 128) fillRect(x, 0, 2, 880, tile);
  for (let y = 96; y < 880; y += 128) fillRect(0, y, W, 2, tile);

  // Tiny night sparkles high on the wall.
  speckles(512, 110, 500, 95, 42, 1.2, 2.6, [255, 240, 200, 90]);

  // Spotlight cone from the lamp.
  polygon(
    [
      [196, 128],
      [282, 128],
      [560, 860],
      [30, 860],
    ],
    [255, 214, 150, 26],
  );

  // Shelf with jars, top-right (kept small, no clutter).
  fillRect(688, 208, 286, 14, WOOD_DARK);
  fillRect(688, 208, 286, 5, WOOD);
  const jarCols: RGBA[] = [
    [232, 184, 110, 255],
    [168, 205, 190, 255],
    [240, 150, 120, 255],
    [250, 238, 214, 255],
  ];
  for (let j = 0; j < 4; j++) {
    const jx = 712 + j * 68;
    const jh = 52 + (j % 2) * 18;
    roundedRect(jx, 208 - jh, 46, jh, 10, jarCols[j]);
    roundedRect(jx + 4, 208 - jh - 10, 38, 14, 6, WOOD_DARK);
    fillRect(jx + 8, 208 - jh + 12, 8, jh - 26, [255, 255, 255, 70]);
  }

  // Pendant lamp, top-left.
  thickLine(238, 0, 238, 96, 7, INK);
  fillCircle(238, 150, 74, [255, 196, 110, 52]); // halo
  fillCircle(238, 150, 46, [255, 214, 140, 60]);
  polygon(
    [
      [196, 92],
      [282, 92],
      [322, 158],
      [156, 158],
    ],
    [216, 92, 66, 255],
  );
  polygon(
    [
      [196, 92],
      [238, 92],
      [238, 158],
      [156, 158],
    ],
    [244, 128, 92, 255],
  );
  fillRect(156, 152, 166, 10, [150, 58, 40, 255]);
  fillCircle(238, 168, 24, [255, 226, 160, 255]); // bulb
  fillCircle(230, 160, 8, WHITE);

  // ---- brick oven, right side ----
  // Soft shadow + body.
  roundedRect(568, 268, 424, 626, 120, [10, 26, 30, 90]);
  roundedRect(556, 252, 424, 632, 120, [128, 66, 48, 255]);
  roundedRect(556, 252, 424, 632, 120, [0, 0, 0, 0]); // no-op keeps shape honest
  // Brick courses.
  const mortar: RGBA = [74, 36, 28, 160];
  for (let y = 300; y < 880; y += 46) {
    fillRect(566, y, 404, 4, mortar);
    const offset = ((y / 46) | 0) % 2 === 0 ? 0 : 52;
    for (let x = 618 + offset; x < 960; x += 104) {
      fillRect(x, y - 42, 4, 42, mortar);
    }
  }
  // Warm rim light on the oven's left edge.
  arcStroke(768, 568, 212, 316, Math.PI * 0.62, Math.PI * 1.38, 9, [
    255, 170, 105, 120,
  ]);

  // Arched mouth with glowing interior.
  fillEllipse(772, 572, 196, 252, [52, 26, 20, 255]);
  fillEllipse(772, 578, 176, 232, [214, 96, 38, 255]);
  fillEllipse(772, 596, 148, 198, [245, 140, 52, 255]);
  fillEllipse(772, 640, 112, 150, [255, 183, 84, 255]);
  // Flames.
  const flameCols: RGBA[] = [
    [255, 120, 44, 255],
    [255, 168, 64, 255],
    [255, 214, 120, 255],
  ];
  for (let f = 0; f < 5; f++) {
    const fx = 680 + f * 46;
    const fh = 92 + (f % 3) * 34;
    triangle(fx - 24, 792, fx + 24, 792, fx + (f % 2 ? 8 : -8), 792 - fh, flameCols[f % 3]);
    triangle(fx - 12, 792, fx + 12, 792, fx, 792 - fh * 0.58, flameCols[(f + 1) % 3]);
  }
  // Logs.
  thickLine(668, 800, 806, 778, 30, [70, 40, 26, 255]);
  thickLine(716, 818, 862, 796, 28, [88, 50, 30, 255]);
  fillCircle(668, 800, 15, [196, 140, 92, 255]);
  fillCircle(862, 796, 14, [196, 140, 92, 255]);
  // Stone arch trim.
  arcStroke(772, 572, 196, 252, Math.PI, Math.PI * 2, 20, [176, 120, 92, 255]);
  arcStroke(772, 572, 196, 252, Math.PI * 1.04, Math.PI * 1.96, 7, [
    255, 205, 150, 160,
  ]);
  // Hearth ledge.
  roundedRect(596, 830, 360, 34, 14, [96, 52, 40, 255]);
  roundedRect(596, 830, 360, 12, 6, [150, 92, 66, 255]);

  // ---- wooden counter / floor band ----
  fillRect(0, 880, W, 144, [110, 70, 42, 255]);
  fillRect(0, 880, W, 12, [168, 112, 66, 255]);
  fillRect(0, 892, W, 4, [84, 50, 30, 255]);
  for (let x = 40; x < W; x += 170) {
    fillRect(x, 896, 4, 128, [84, 50, 30, 150]);
  }
  fillRect(0, 952, W, 3, [84, 50, 30, 110]);
  speckles(512, 950, 500, 66, 60, 1, 2.4, [70, 42, 24, 90]);

  // Soft oval shadow where the stool and robot will stand.
  fillEllipse(310, 918, 190, 30, [20, 30, 28, 110]);
  fillEllipse(310, 914, 140, 22, [20, 30, 28, 90]);

  // ---- little wooden stool (robot stands tiptoe on it) ----
  thickLine(238, 822, 214, 912, 22, WOOD_DARK);
  thickLine(382, 822, 408, 912, 22, WOOD_DARK);
  thickLine(228, 876, 396, 876, 14, WOOD);
  roundedRect(206, 792, 208, 36, 16, WOOD_DARK);
  roundedRect(206, 792, 208, 24, 12, WOOD);
  roundedRect(220, 796, 180, 8, 4, [196, 140, 88, 255]);
  fillCircle(244, 808, 5, WOOD_DARK);
  fillCircle(376, 808, 5, WOOD_DARK);
}

drawBackground();

// ---- hero: tiny robot, tray, lopsided loaf --------------------------------

function drawLoaf(): void {
  const crustDark: RGBA = [122, 66, 28, 255];
  const crust: RGBA = [196, 118, 48, 255];
  const crustLight: RGBA = [232, 162, 82, 255];
  const crustPale: RGBA = [250, 205, 140, 255];

  // Dark outline pass: same blobs, slightly larger, offset down.
  fillCircle(548, 408, 138, crustDark);
  fillEllipse(700, 450, 238, 128, crustDark);
  fillEllipse(872, 512, 98, 140, crustDark);
  fillEllipse(892, 618, 52, 62, crustDark); // drooping drip over the tray edge

  // Golden body: one tall proud end, one end sagging with pride.
  fillCircle(548, 398, 130, crust);
  fillEllipse(700, 440, 230, 120, crust);
  fillEllipse(870, 502, 90, 132, crust);
  fillEllipse(890, 610, 44, 56, crust);

  // Baked gradient: pale crown, deep base.
  fillEllipse(560, 348, 104, 74, crustLight);
  fillEllipse(700, 392, 196, 76, crustLight);
  fillEllipse(868, 452, 66, 82, crustLight);
  fillEllipse(540, 322, 66, 42, crustPale);
  fillEllipse(676, 362, 128, 44, crustPale);
  fillEllipse(690, 516, 210, 46, [160, 88, 36, 150]);
  fillEllipse(878, 586, 62, 52, [160, 88, 36, 130]);
  // Warm oven rim on the right flank.
  arcStroke(870, 502, 90, 132, -0.9, 0.9, 10, [255, 190, 110, 170]);
  arcStroke(548, 398, 130, 130, Math.PI * 1.05, Math.PI * 1.55, 8, [
    255, 224, 170, 150,
  ]);

  // Three pale score slashes, following the loaf's sag.
  const slash: RGBA = [252, 228, 178, 255];
  const slashShade: RGBA = [168, 96, 40, 255];
  const slashes: Array<[number, number, number, number]> = [
    [500, 330, 586, 386],
    [636, 356, 728, 412],
    [788, 398, 862, 462],
  ];
  for (const [x0, y0, x1, y1] of slashes) {
    thickLine(x0, y0 + 7, x1, y1 + 7, 17, slashShade);
    thickLine(x0, y0, x1, y1, 15, slash);
    thickLine(x0 + 8, y0 - 3, x1 - 10, y1 - 6, 6, WHITE);
  }

  // Flour dusting on the crown.
  speckles(600, 330, 190, 52, 130, 1.4, 4.2, [255, 248, 232, 190]);
  speckles(830, 420, 80, 60, 46, 1.4, 3.6, [255, 248, 232, 170]);

  // Steam curls; the middle one blooms into a heart.
  const steam: RGBA = [240, 250, 250, 150];
  arcStroke(520, 238, 34, 52, Math.PI * 0.15, Math.PI * 1.5, 13, steam);
  arcStroke(548, 168, 26, 40, Math.PI * 1.1, Math.PI * 2.35, 11, steam);
  arcStroke(820, 300, 30, 46, Math.PI * 0.2, Math.PI * 1.55, 12, steam);
  arcStroke(796, 238, 22, 34, Math.PI * 1.05, Math.PI * 2.3, 10, steam);
  // Heart of steam above the loaf's proud end.
  const heart: RGBA = [255, 238, 232, 205];
  fillCircle(652, 212, 30, heart);
  fillCircle(706, 212, 30, heart);
  triangle(624, 224, 734, 224, 679, 292, heart);
  fillCircle(642, 200, 9, [255, 255, 255, 190]);
}

function drawRobotAndLoaf(): void {
  // Soft shadow cast by the tray on the oven glow.
  fillEllipse(660, 640, 280, 34, [24, 34, 32, 80]);

  // ---- stubby legs, tiptoe on the stool ----
  thickLine(268, 748, 262, 792, 34, CORAL);
  thickLine(352, 748, 362, 790, 34, CORAL);
  // Feet pointed like a ballet dancer reaching up.
  fillEllipse(258, 796, 34, 15, INK);
  fillEllipse(366, 794, 34, 15, INK);
  fillEllipse(250, 790, 20, 8, [52, 84, 92, 255]);
  fillEllipse(358, 788, 20, 8, [52, 84, 92, 255]);

  // ---- round cream body with coral apron ----
  fillEllipse(310, 668, 122, 130, INK);
  fillEllipse(310, 662, 116, 124, CREAM);
  fillEllipse(310, 700, 92, 88, CORAL); // apron
  fillEllipse(310, 682, 92, 78, [248, 134, 102, 255]);
  arcStroke(310, 662, 116, 124, Math.PI * 0.08, Math.PI * 0.62, 9, [
    255, 190, 130, 140,
  ]); // oven rim light
  // Apron pocket with a tiny wheat sprig.
  roundedRect(272, 706, 76, 58, 12, [214, 84, 60, 255]);
  roundedRect(272, 706, 76, 16, 8, [188, 66, 46, 255]);
  thickLine(310, 712, 310, 684, 5, [226, 178, 92, 255]);
  for (let g = 0; g < 3; g++) {
    fillEllipse(298, 692 - g * 8, 9, 5, [240, 196, 110, 255]);
    fillEllipse(322, 692 - g * 8, 9, 5, [240, 196, 110, 255]);
  }
  // Flour handprint slapped on the belly.
  const flour: RGBA = [255, 250, 238, 215];
  fillEllipse(378, 648, 17, 20, flour);
  for (let f = 0; f < 4; f++) {
    fillEllipse(362 + f * 11, 620 - (f % 2) * 5, 5, 11, flour);
  }
  fillEllipse(356, 644, 6, 12, flour);

  // ---- antenna with a cherry tip, springing from behind the hat ----
  arcStroke(408, 430, 58, 74, Math.PI * 1.28, Math.PI * 1.86, 9, INK);
  fillCircle(462, 364, 21, [214, 52, 66, 255]);
  fillCircle(462, 364, 21, [0, 0, 0, 0]);
  fillCircle(454, 356, 7, WHITE);
  fillEllipse(478, 346, 16, 8, [92, 168, 96, 255]);

  // ---- big round head, dark teal face screen ----
  fillEllipse(310, 478, 140, 126, INK);
  fillEllipse(310, 472, 134, 120, CREAM);
  fillEllipse(272, 420, 74, 52, [255, 248, 230, 255]); // crown sheen
  // Ear knobs.
  fillCircle(178, 486, 24, CORAL);
  fillCircle(178, 486, 12, [188, 66, 46, 255]);
  fillCircle(444, 486, 24, CORAL);
  fillCircle(444, 486, 12, [188, 66, 46, 255]);
  // Face screen.
  fillEllipse(322, 488, 108, 92, [16, 44, 52, 255]);
  fillEllipse(322, 480, 100, 84, [22, 58, 66, 255]);
  arcStroke(322, 488, 108, 92, Math.PI * 1.12, Math.PI * 1.62, 7, [
    150, 220, 214, 130,
  ]); // screen glint

  // Huge glossy eyes, gazing up-right at the loaf.
  for (const ex of [282, 366]) {
    fillEllipse(ex, 472, 30, 38, WHITE);
    fillEllipse(ex + 11, 458, 17, 23, [14, 30, 36, 255]);
    fillCircle(ex + 17, 449, 7, WHITE);
    fillCircle(ex + 4, 468, 4, [190, 235, 230, 255]);
  }
  // Raised proud brows.
  arcStroke(282, 428, 30, 16, Math.PI * 1.12, Math.PI * 1.82, 8, [
    160, 230, 220, 255,
  ]);
  arcStroke(366, 428, 30, 16, Math.PI * 1.18, Math.PI * 1.88, 8, [
    160, 230, 220, 255,
  ]);
  // Small open proud smile.
  fillEllipse(330, 540, 24, 18, [120, 40, 36, 255]);
  fillEllipse(330, 548, 16, 10, [244, 130, 110, 255]);
  arcStroke(330, 528, 30, 20, Math.PI * 0.12, Math.PI * 0.88, 7, [
    255, 214, 170, 255,
  ]);
  // Rosy cheeks.
  fillCircle(240, 526, 20, [250, 140, 130, 165]);
  fillCircle(412, 526, 20, [250, 140, 130, 165]);

  // ---- chef hat, askew and flour-dusted ----
  // Puffy crown leaning left.
  fillCircle(196, 330, 56, INK);
  fillCircle(262, 302, 66, INK);
  fillCircle(330, 322, 52, INK);
  fillCircle(196, 324, 52, WHITE);
  fillCircle(262, 296, 62, WHITE);
  fillCircle(330, 316, 48, WHITE);
  fillEllipse(238, 282, 44, 30, [255, 255, 255, 255]);
  fillEllipse(306, 348, 52, 30, [232, 226, 214, 255]); // hat shadow fold
  // Tilted band.
  polygon(
    [
      [168, 366],
      [372, 330],
      [382, 384],
      [180, 424],
    ],
    INK,
  );
  polygon(
    [
      [176, 368],
      [366, 334],
      [374, 380],
      [186, 416],
    ],
    [252, 248, 238, 255],
  );
  polygon(
    [
      [176, 398],
      [372, 362],
      [374, 380],
      [186, 416],
    ],
    [226, 218, 200, 255],
  );

  // Coral scarf at the neck, tail fluttering.
  fillEllipse(310, 592, 84, 30, [214, 84, 60, 255]);
  fillEllipse(310, 584, 84, 28, CORAL);
  polygon(
    [
      [238, 596],
      [196, 664],
      [232, 676],
      [268, 612],
    ],
    CORAL,
  );
  polygon(
    [
      [196, 664],
      [232, 676],
      [224, 648],
      [206, 642],
    ],
    [214, 84, 60, 255],
  );
  fillCircle(356, 590, 17, [248, 170, 90, 255]); // scarf knot button

  // ---- thin arms stretched right, holding the tray up ----
  thickLine(404, 626, 528, 578, 26, INK);
  thickLine(404, 626, 528, 578, 19, CREAM);
  thickLine(398, 690, 618, 606, 26, INK);
  thickLine(398, 690, 618, 606, 19, CREAM);
  fillCircle(452, 604, 17, CORAL); // elbow joints
  fillCircle(508, 648, 17, CORAL);

  // ---- wooden peel / tray, tilted down to the right ----
  polygon(
    [
      [392, 556],
      [924, 606],
      [924, 640],
      [392, 592],
    ],
    WOOD_DARK,
  );
  polygon(
    [
      [392, 548],
      [924, 598],
      [924, 628],
      [392, 580],
    ],
    [188, 130, 76, 255],
  );
  polygon(
    [
      [392, 548],
      [924, 598],
      [924, 610],
      [392, 562],
    ],
    [216, 160, 98, 255],
  );
  // Tray plank lines following the tilt.
  thickLine(430, 566, 900, 614, 4, [146, 94, 56, 170]);
  thickLine(430, 578, 900, 626, 4, [146, 94, 56, 130]);
  // Handle stub in the robot's grip.
  roundedRect(352, 544, 62, 30, 14, WOOD_DARK);
  roundedRect(352, 544, 62, 18, 9, WOOD);

  // The loaf itself, dominating the right half.
  drawLoaf();

  // Hands gripping over the tray edge.
  for (const [hx, hy] of [
    [528, 578],
    [618, 606],
  ] as Array<[number, number]>) {
    fillCircle(hx, hy, 24, INK);
    fillCircle(hx, hy - 3, 20, CREAM);
    for (let f = 0; f < 3; f++) {
      thickLine(hx - 12 + f * 12, hy - 14, hx - 12 + f * 12, hy + 6, 7, CREAM);
    }
  }

  // Flour dust settled on hat, head and shoulders.
  speckles(262, 300, 108, 52, 70, 1.4, 4, [255, 252, 244, 200]);
  speckles(310, 420, 110, 44, 44, 1.2, 3.4, flour);
  speckles(310, 612, 104, 34, 40, 1.2, 3.2, flour);
  // A little flour puff still hanging in the air by the tray.
  fillCircle(470, 520, 26, [255, 250, 238, 90]);
  fillCircle(500, 500, 18, [255, 250, 238, 80]);
  fillCircle(444, 496, 15, [255, 250, 238, 80]);

  // ---- foreground props ----
  // Tipped flour sack, bottom-left, with a white spill.
  fillEllipse(112, 962, 118, 34, [255, 250, 238, 235]);
  fillEllipse(176, 946, 66, 22, [255, 250, 238, 200]);
  polygon(
    [
      [34, 966],
      [52, 848],
      [128, 822],
      [188, 880],
      [176, 966],
    ],
    [222, 196, 156, 255],
  );
  polygon(
    [
      [52, 848],
      [128, 822],
      [150, 862],
      [76, 888],
    ],
    [240, 220, 184, 255],
  );
  fillEllipse(112, 856, 52, 26, [255, 250, 238, 255]); // flour heaped in the mouth
  arcStroke(108, 918, 44, 34, Math.PI * 0.1, Math.PI * 0.9, 6, [
    178, 146, 104, 255,
  ]); // sack seam smile
  speckles(112, 930, 70, 40, 36, 1.2, 3.4, [255, 252, 244, 190]);
  // Tiny flour footprints marching to the stool.
  for (let s = 0; s < 4; s++) {
    fillEllipse(216 + s * 34, 952 - (s % 2) * 16, 13, 8, [
      255, 250, 238, 190,
    ]);
  }

  // Rolling pin resting on the counter.
  fillEllipse(560, 972, 128, 16, [20, 30, 28, 100]);
  roundedRect(452, 940, 216, 44, 22, [206, 158, 102, 255]);
  roundedRect(452, 940, 216, 18, 9, [232, 188, 132, 255]);
  roundedRect(414, 952, 44, 20, 10, WOOD_DARK);
  roundedRect(664, 952, 44, 20, 10, WOOD_DARK);
  speckles(560, 956, 96, 14, 30, 1.2, 3, flour);

  // Wheat stalks leaning at bottom-right.
  for (let s = 0; s < 4; s++) {
    const bx = 884 + s * 30;
    const lean = -34 + s * 16;
    thickLine(bx, 1006, bx + lean, 884, 6, [206, 164, 84, 255]);
    for (let g = 0; g < 4; g++) {
      const gy = 884 + g * 26;
      const gx = bx + lean * (1 - g / 5);
      fillEllipse(gx - 13, gy, 15, 8, [232, 188, 104, 255]);
      fillEllipse(gx + 13, gy, 15, 8, [240, 202, 122, 255]);
    }
    fillEllipse(bx + lean, 868, 10, 20, [246, 214, 138, 255]);
  }

  // Final warm sparkle dust in the spotlight.
  speckles(330, 520, 300, 420, 56, 1, 2.6, [255, 226, 170, 90]);
}

drawRobotAndLoaf();

// ---- output ---------------------------------------------------------------

const scriptPath = fileURLToPath(import.meta.url);
const outputDir = process.env.MAKEFUN_OUTPUT_DIR ?? "/output";
mkdirSync(outputDir, { recursive: true });
if (pixels.length !== W * H * 4) {
  throw new Error(`pixel buffer length ${pixels.length} !== ${W * H * 4}`);
}
const png = encodePNG();
const pngSignature = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
for (let i = 0; i < pngSignature.length; i++) {
  if (png[i] !== pngSignature[i]) {
    throw new Error(`PNG signature mismatch at byte ${i}`);
  }
}
if (png.length > 1024 * 1024) {
  throw new Error(`entry.png is ${png.length} bytes, over the 1 MiB limit`);
}
writeFileSync(join(outputDir, "entry.png"), png);
console.log(`wrote ${join(outputDir, "entry.png")} from ${scriptPath} (${png.length} bytes)`);
