import type { Raster } from "./png";

/** Pictures drawn by code, not taken from anyone. They stand in for scans so the app can be tried with no file on hand. */
export type PhantomKind = "chest" | "brain" | "dental";
export const PHANTOMS: { kind: PhantomKind; name: string; width: number; height: number }[] = [
  { kind: "chest", name: "Chest X-ray (drawn)", width: 1024, height: 1024 },
  { kind: "brain", name: "Brain MRI (drawn)", width: 768, height: 768 },
  { kind: "dental", name: "Dental panoramic (drawn)", width: 1280, height: 640 },
];

const hash = (x: number, y: number, s: number) => {
  let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(s | 0, 2147483647);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};
const smooth = (t: number) => t * t * (3 - 2 * t);
function vnoise(x: number, y: number, s: number) {
  const xi = Math.floor(x), yi = Math.floor(y);
  const fx = smooth(x - xi), fy = smooth(y - yi);
  const a = hash(xi, yi, s), b = hash(xi + 1, yi, s), c = hash(xi, yi + 1, s), d = hash(xi + 1, yi + 1, s);
  return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
}
const fbm = (x: number, y: number, s: number, oct = 4) => {
  let v = 0, amp = 0.5, f = 1, norm = 0;
  for (let i = 0; i < oct; i++) {
    v += amp * vnoise(x * f, y * f, s + i * 17);
    norm += amp;
    amp *= 0.5;
    f *= 2;
  }
  return v / norm;
};
const step = (e0: number, e1: number, x: number) => smooth(Math.max(0, Math.min(1, (x - e0) / (e1 - e0))));
/** 1 inside an ellipse, fading to 0 across `edge`. */
const ell = (x: number, y: number, cx: number, cy: number, rx: number, ry: number, edge = 0.04) => {
  const d = Math.hypot((x - cx) / rx, (y - cy) / ry);
  return 1 - step(1 - edge / Math.min(rx, ry), 1 + edge / Math.min(rx, ry), d);
};
const grain = (px: number, py: number, s: number, sigma: number) => (hash(px, py, s) + hash(px, py, s + 1) + hash(px, py, s + 2) - 1.5) * 2 * sigma;

function chest(W: number, H: number, seed: number): Uint8Array {
  const out = new Uint8Array(W * H);
  for (let py = 0; py < H; py++)
    for (let px = 0; px < W; px++) {
      const x = (px / W) * 2 - 1, y = (py / H) * 2 - 1;
      const body = ell(x, y, 0, 0.05, 0.86, 1.0, 0.05);
      const tissue = 74 + 14 * fbm(x * 3, y * 3, seed, 3);
      const lungMask = Math.max(ell(x, y, -0.4, -0.06, 0.3, 0.56), ell(x, y, 0.4, -0.06, 0.3, 0.56)) * step(0.64, 0.5, y + 0.12 * x * x);
      const ridged = 1 - Math.abs(2 * fbm(x * 9, y * 9, seed + 5, 4) - 1);
      const vessels = Math.pow(ridged, 9) * 34;
      const lung = 38 + 10 * fbm(x * 5, y * 5, seed + 9, 3) + vessels;
      const heart = ell(x, y, -0.12, 0.28, 0.27, 0.3, 0.05) * 38;
      const spine = ell(x, y, 0, 0.05, 0.065, 0.9, 0.02) * (46 + 14 * Math.sin(y * 58));
      const arch = Math.abs(((y * 7.2 - 0.9 * x * x) % 1) - 0.5);
      const rib = Math.pow(Math.max(0, 1 - arch * 5), 3) * 26 * ell(x, y, 0, 0.0, 0.8, 0.72, 0.05);
      const clav = Math.pow(Math.max(0, 1 - Math.abs(y + 0.62 + 0.12 * Math.abs(x)) * 40), 2) * 40 * ell(x, y, 0, 0, 0.8, 1, 0.05);
      let v = body * (tissue * (1 - lungMask) + lung * lungMask + heart + spine + rib * (1 - 0.4 * lungMask) + clav) + (1 - body) * 11;
      v += grain(px, py, seed, 3.2);
      out[py * W + px] = Math.max(6, Math.min(250, Math.round(v)));
    }
  return out;
}

function brain(W: number, H: number, seed: number): Uint8Array {
  const out = new Uint8Array(W * H);
  for (let py = 0; py < H; py++)
    for (let px = 0; px < W; px++) {
      const x = (px / W) * 2 - 1, y = (py / H) * 2 - 1;
      const head = ell(x, y, 0, 0, 0.72, 0.86, 0.02);
      const skull = ell(x, y, 0, 0, 0.66, 0.8, 0.015);
      const cortex = ell(x, y, 0, 0.01, 0.6, 0.74, 0.03);
      const warp = fbm(x * 4 + 2, y * 4, seed + 3, 3) * 0.6;
      const gyri = 0.5 + 0.5 * Math.sin(Math.hypot(x, y * 0.85) * 34 + warp * 9 + fbm(x * 7, y * 7, seed, 3) * 6);
      const white = ell(x, y, 0, 0.02, 0.46 + 0.04 * (gyri - 0.5), 0.6, 0.05);
      const vent = Math.max(ell(x, y, -0.09, -0.06, 0.07, 0.2, 0.025), ell(x, y, 0.09, -0.06, 0.07, 0.2, 0.025));
      const falx = Math.pow(Math.max(0, 1 - Math.abs(x) * 55), 2) * 0.5 * cortex;
      let v = 8;
      v += head * 105; // scalp
      v -= skull * 82; // dark skull ring inside the scalp
      v += skull * (cortex < 0.5 ? 0 : 0);
      v += cortex * (62 + 28 * gyri);
      v += white * 34;
      v -= vent * 100;
      v -= falx * 34;
      v += (fbm(x * 12, y * 12, seed + 11, 3) - 0.5) * 12 * cortex;
      v += grain(px, py, seed, 4.2);
      out[py * W + px] = Math.max(6, Math.min(250, Math.round(v)));
    }
  return out;
}

function dental(W: number, H: number, seed: number): Uint8Array {
  const out = new Uint8Array(W * H);
  for (let py = 0; py < H; py++)
    for (let px = 0; px < W; px++) {
      const x = (px / W) * 2 - 1, y = (py / H) * 2 - 1;
      let v = 52 + 24 * (1 - Math.abs(x)) + 12 * fbm(x * 3, y * 3, seed, 3);
      const trab = fbm(x * 38, y * 38, seed + 7, 3);
      // Jaw bone: two curved bands, upper and lower.
      const lowerBand = ell(x, y, 0, 0.42 + 0.34 * x * x, 0.88, 0.2, 0.03);
      const upperBand = ell(x, y, 0, -0.34 - 0.2 * x * x, 0.8, 0.18, 0.03);
      v += (lowerBand + upperBand) * (46 + 36 * trab);
      // Teeth: bright rounded blocks along both arches.
      const k = Math.round(x * 7.4);
      const cx = k / 7.4;
      if (Math.abs(k) <= 7 && Math.abs(k) >= 0) {
        for (const [cy, hh] of [[0.04 + 0.26 * cx * cx, 0.16], [-0.06 - 0.18 * cx * cx, 0.15]] as const) {
          const t = ell(x, y, cx, cy, 0.056, hh, 0.02);
          const enamel = ell(x, y, cx, cy - (cy > 0 ? 0.06 : -0.06), 0.05, hh * 0.55, 0.02);
          const canal = ell(x, y, cx, cy + (cy > 0 ? 0.08 : -0.08), 0.01, hh * 0.7, 0.01);
          v += t * 64 + enamel * 52 - canal * 40;
        }
      }
      const canalLow = Math.pow(Math.max(0, 1 - Math.abs(y - (0.62 + 0.3 * x * x)) * 38), 2) * 36 * Math.min(1, Math.abs(x) * 2);
      v -= canalLow;
      v += grain(px, py, seed, 4);
      out[py * W + px] = Math.max(6, Math.min(250, Math.round(v)));
    }
  return out;
}

export function makePhantom(kind: PhantomKind, seed = 1): Raster {
  const spec = PHANTOMS.find((p) => p.kind === kind)!;
  const f = { chest, brain, dental }[kind];
  return { width: spec.width, height: spec.height, channels: 1, data: f(spec.width, spec.height, seed) };
}
