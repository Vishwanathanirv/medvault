import type { Raster } from "./png";

/** Measurements that show how much a picture changed, and whether standard hiding detectors can tell. */

export function psnr(a: Uint8Array, b: Uint8Array): number {
  if (a.length !== b.length) throw new RangeError("Different sizes.");
  let s = 0;
  for (let i = 0; i < a.length; i++) {
    const d = a[i] - b[i];
    s += d * d;
  }
  if (s === 0) return Infinity;
  return 10 * Math.log10((255 * 255) / (s / a.length));
}

/** Mean structural similarity over 8 by 8 windows, stepping 4 pixels, averaged over channels. 1 means identical. */
export function ssim(a: Raster, b: Raster): number {
  const { width: W, height: H, channels: C } = a;
  const c1 = (0.01 * 255) ** 2;
  const c2 = (0.03 * 255) ** 2;
  let total = 0;
  let count = 0;
  for (let ch = 0; ch < C; ch++) {
    for (let y = 0; y + 8 <= H; y += 4) {
      for (let x = 0; x + 8 <= W; x += 4) {
        let sa = 0, sb = 0, saa = 0, sbb = 0, sab = 0;
        for (let j = 0; j < 8; j++)
          for (let i = 0; i < 8; i++) {
            const k = ((y + j) * W + x + i) * C + ch;
            const p = a.data[k];
            const q = b.data[k];
            sa += p; sb += q; saa += p * p; sbb += q * q; sab += p * q;
          }
        const ma = sa / 64, mb = sb / 64;
        const va = saa / 64 - ma * ma, vb = sbb / 64 - mb * mb, cov = sab / 64 - ma * mb;
        total += ((2 * ma * mb + c1) * (2 * cov + c2)) / ((ma * ma + mb * mb + c1) * (va + vb + c2));
        count++;
      }
    }
  }
  return count ? total / count : 1;
}

// Regularised upper incomplete gamma Q(a, x), after Numerical Recipes.
function gammaQ(a: number, x: number): number {
  if (x <= 0) return 1;
  const lg = (() => {
    const c = [76.18009172947146, -86.5053203294168, 24.01409824083091, -1.231739572450155, 0.1208650973866179e-2, -0.5395239384953e-5];
    let y = a, t = a + 5.5;
    t -= (a + 0.5) * Math.log(t);
    let ser = 1.000000000190015;
    for (const k of c) ser += k / ++y;
    return -t + Math.log((2.506628274631 * ser) / a);
  })();
  if (x < a + 1) {
    let ap = a, sum = 1 / a, del = sum;
    for (let n = 0; n < 500; n++) {
      ap++;
      del *= x / ap;
      sum += del;
      if (Math.abs(del) < Math.abs(sum) * 1e-12) break;
    }
    return 1 - sum * Math.exp(-x + a * Math.log(x) - lg);
  }
  let b = x + 1 - a, c = 1 / 1e-300, d = 1 / b, h = d;
  for (let i = 1; i < 500; i++) {
    const an = -i * (i - a);
    b += 2;
    d = an * d + b;
    if (Math.abs(d) < 1e-300) d = 1e-300;
    c = b + an / c;
    if (Math.abs(c) < 1e-300) c = 1e-300;
    d = 1 / d;
    const del = d * c;
    h *= del;
    if (Math.abs(del - 1) < 1e-12) break;
  }
  return Math.exp(-x + a * Math.log(x) - lg) * h;
}

/**
 * The chi-square attack on pairs of values (2k, 2k+1). Plain LSB replacement makes each pair
 * equally common, so the result is near 1. A natural picture, and one hidden by +1 / -1
 * matching, stays near 0. `p` is the chance the pairs are equalised.
 */
export function chiSquare(samples: Uint8Array): { chi2: number; df: number; p: number } {
  const h = new Float64Array(256);
  for (const v of samples) h[v]++;
  let chi2 = 0;
  let df = 0;
  for (let k = 0; k < 128; k++) {
    const e = (h[2 * k] + h[2 * k + 1]) / 2;
    if (e < 4) continue;
    chi2 += (h[2 * k] - e) ** 2 / e;
    df++;
  }
  if (df < 2) return { chi2, df, p: 0 };
  return { chi2, df: df - 1, p: gammaQ((df - 1) / 2, chi2 / 2) };
}

const F = (v: number, m: number) => (m === 0 ? v : m === 1 ? v ^ 1 : ((v + 1) ^ 1) - 1);
const MASK = [0, 1, 1, 0];

/** Fridrich's RS analysis: the estimated share of pixels carrying LSB-replacement data, 0 to 1. Works on one channel. */
export function rsEstimate(r: Raster, channel = 0): number {
  const { width: W, height: H, channels: C, data } = r;
  const px = new Uint8Array(W * H);
  for (let i = 0; i < px.length; i++) px[i] = data[i * C + channel];
  const measure = (flipAll: boolean) => {
    let rm = 0, sm = 0, rn = 0, sn = 0, groups = 0;
    const g = [0, 0, 0, 0];
    for (let y = 0; y < H; y++)
      for (let x = 0; x + 4 <= W; x += 4) {
        for (let i = 0; i < 4; i++) g[i] = px[y * W + x + i] ^ (flipAll ? 1 : 0);
        const f = (a: number[]) => Math.abs(a[1] - a[0]) + Math.abs(a[2] - a[1]) + Math.abs(a[3] - a[2]);
        const f0 = f(g);
        const fm = f(g.map((v, i) => F(v, MASK[i])));
        const fn = f(g.map((v, i) => F(v, MASK[i] ? -1 : 0)));
        if (fm > f0) rm++; else if (fm < f0) sm++;
        if (fn > f0) rn++; else if (fn < f0) sn++;
        groups++;
      }
    return { dm: (rm - sm) / groups, dn: (rn - sn) / groups };
  };
  const a = measure(false);
  const b = measure(true);
  const d0 = a.dm, d1 = b.dm, dn0 = a.dn, dn1 = b.dn;
  const A = 2 * (d1 + d0);
  const B = dn0 - dn1 - d1 - 3 * d0;
  const Cc = d0 - dn0;
  let z: number;
  if (Math.abs(A) < 1e-12) z = Math.abs(B) < 1e-12 ? 0 : -Cc / B;
  else {
    const disc = B * B - 4 * A * Cc;
    if (disc < 0) return 0;
    const r1 = (-B + Math.sqrt(disc)) / (2 * A);
    const r2 = (-B - Math.sqrt(disc)) / (2 * A);
    z = Math.abs(r1) < Math.abs(r2) ? r1 : r2;
  }
  const p = z / (z - 0.5);
  return Number.isFinite(p) ? Math.max(0, Math.min(1, p)) : 0;
}

/** One bit of every sample as a black and white picture (bit 0 is the lowest). */
export function bitPlane(r: Raster, bit: number): Raster {
  const out = new Uint8Array(r.width * r.height);
  for (let i = 0; i < out.length; i++) {
    let v = 0;
    for (let c = 0; c < r.channels; c++) v += r.data[i * r.channels + c];
    v = Math.round(v / r.channels);
    out[i] = (v >> bit) & 1 ? 255 : 0;
  }
  return { width: r.width, height: r.height, channels: 1, data: out };
}

/** Where two pictures differ, as a gray picture. A change of one level becomes `gain` levels bright. */
export function diffMap(a: Raster, b: Raster, gain = 100): Raster {
  const out = new Uint8Array(a.width * a.height);
  for (let i = 0; i < out.length; i++) {
    let d = 0;
    for (let c = 0; c < a.channels; c++) d = Math.max(d, Math.abs(a.data[i * a.channels + c] - b.data[i * a.channels + c]));
    out[i] = Math.min(255, d * gain);
  }
  return { width: a.width, height: a.height, channels: 1, data: out };
}

/** The crude method that detectors catch: overwrite the low bit of the first samples in reading order. Used only as a control in the benchmark. */
export function naiveLsb(r: Raster, bytes: Uint8Array): Raster {
  const data = r.data.slice();
  for (let i = 0; i < bytes.length * 8 && i < data.length; i++) data[i] = (data[i] & 0xfe) | ((bytes[i >> 3] >> (7 - (i & 7))) & 1);
  return { ...r, data };
}

export function countChanged(a: Uint8Array, b: Uint8Array): number {
  let n = 0;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) n++;
  return n;
}
