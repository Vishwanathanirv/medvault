import { ChaChaRng, publicKey } from "./keys";
import type { Raster } from "./png";

/**
 * Where the hidden bits go. The rules, in order:
 *
 * 1. Only "textured" samples may carry bits: not pure black or white, and not among the flattest
 *    35% of the rest. Flat black margins and smooth backgrounds stay untouched. Texture is judged on each sample's
 *    top six bits (value >> 2), and a change never crosses a multiple of four, so the choice of
 *    samples is the same before and after hiding. That is what lets the reader find them again.
 * 2. A fixed public shuffle sets aside 2,040 positions for one error-corrected block that holds two random salts, then splits the rest
 *    into an emergency region (a quarter) and a full-vault region (three quarters).
 * 3. Inside its region, each layer's bits are scattered by a shuffle seeded from that layer's key.
 * 4. A bit is written by LSB matching: if the low bit is wrong, add or subtract one at random.
 */
export type Cover = Raster;

export const MIN_TEXTURE = 2;
/** One Reed-Solomon block of random-looking bytes: the two salts, then padding. */
export const HEADER_BITS = 255 * 8;
export const TIERS = [1 / 8, 1 / 4, 1 / 2, 1] as const;
export const BLOCK_BITS = 255 * 8;

export class CapacityError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CapacityError";
  }
}

/** The share of usable samples, quietest first, that is left unused. Flat areas stay untouched. */
export const FLAT_SHARE = 0.35;

/** How much each sample differs from its eight neighbours, on top-six-bit values; 255 marks a sample that may not carry a bit. */
function texture(c: Cover): Uint8Array {
  const { width: W, height: H, channels: C, data } = c;
  const N = W * H;
  const out = new Uint8Array(N * C);
  const g = new Uint8Array(N);
  for (let ch = 0; ch < C; ch++) {
    for (let p = 0; p < N; p++) g[p] = data[p * C + ch] >> 2;
    for (let y = 0; y < H; y++) {
      const y0 = y ? y - 1 : 0;
      const y1 = y < H - 1 ? y + 1 : y;
      for (let x = 0; x < W; x++) {
        const p = y * W + x;
        const v = g[p];
        if (v === 0 || v === 63) {
          out[ch * N + p] = 255;
          continue;
        }
        const x0 = x ? x - 1 : 0;
        const x1 = x < W - 1 ? x + 1 : x;
        let s = 0;
        for (const yy of [y0, y, y1])
          for (const xx of [x0, x, x1]) {
            if (yy === y && xx === x) continue;
            const d = g[yy * W + xx] - v;
            s += d < 0 ? -d : d;
          }
        out[ch * N + p] = s > 254 ? 254 : s;
      }
    }
  }
  return out;
}

/** Indices (channel-major: channel * pixels + pixel) of samples that may carry a bit, and the texture level they had to reach. */
export function eligibleSamples(c: Cover): Uint32Array & { level?: number } {
  const s = texture(c);
  const hist = new Uint32Array(256);
  let usable = 0;
  for (let i = 0; i < s.length; i++)
    if (s[i] !== 255) {
      hist[s[i]]++;
      usable++;
    }
  let level = MIN_TEXTURE;
  let run = 0;
  for (let v = 0; v < 255; v++) {
    run += hist[v];
    if (run >= usable * FLAT_SHARE) {
      level = Math.max(MIN_TEXTURE, v + 1);
      break;
    }
  }
  const out = new Uint32Array(usable) as Uint32Array & { level?: number };
  let n = 0;
  for (let i = 0; i < s.length; i++) if (s[i] !== 255 && s[i] >= level) out[n++] = i;
  const trimmed = out.subarray(0, n) as Uint32Array & { level?: number };
  trimmed.level = level;
  return trimmed;
}

export type Layout = { header: Uint32Array; emergency: Uint32Array; full: Uint32Array; eligible: number; level: number };

export function layoutOf(c: Cover): Layout {
  const found = eligibleSamples(c);
  const level = found.level ?? MIN_TEXTURE;
  const el = found.slice();
  if (el.length < HEADER_BITS + 8 * BLOCK_BITS) throw new CapacityError("This picture has too little texture to hide a record in. Use a larger or more detailed scan.");
  const rng = new ChaChaRng(publicKey());
  for (let i = el.length - 1; i > 0; i--) {
    const j = rng.below(i + 1);
    const t = el[i];
    el[i] = el[j];
    el[j] = t;
  }
  const rest = el.subarray(HEADER_BITS);
  const nE = Math.ceil(rest.length / 4);
  const emergency = new Uint32Array(nE);
  const full = new Uint32Array(rest.length - nE);
  let e = 0;
  let f = 0;
  for (let j = 0; j < rest.length; j++) (j % 4 === 0 ? emergency : full)[j % 4 === 0 ? e++ : f++] = rest[j];
  return { header: el.slice(0, HEADER_BITS), emergency, full, eligible: el.length, level };
}

export const blocksFor = (regionLength: number, tier: number) => Math.floor((regionLength * TIERS[tier]) / BLOCK_BITS);

/** The first `count` positions of a shuffle of `region` seeded by `key`. The same key always gives the same order. */
export function keyedPositions(region: Uint32Array, key: Uint8Array, count: number): Uint32Array {
  const a = region.slice();
  const rng = new ChaChaRng(key);
  const n = Math.min(count, a.length);
  for (let i = 0; i < n; i++) {
    const j = i + rng.below(a.length - i);
    const t = a[i];
    a[i] = a[j];
    a[j] = t;
  }
  return a.subarray(0, n);
}

/** Writes `bytes` (most significant bit first) into the samples at `idx` by LSB matching. `coin` supplies random bits for the +1 / -1 choice. */
export function writeBits(c: Cover, idx: Uint32Array, bytes: Uint8Array, coin: (n: number) => Uint8Array): void {
  if (idx.length < bytes.length * 8) throw new CapacityError("Not enough room for these bits.");
  const { width: W, height: H, channels: C, data } = c;
  const N = W * H;
  const flips = coin(bytes.length);
  for (let i = 0; i < bytes.length * 8; i++) {
    const bit = (bytes[i >> 3] >> (7 - (i & 7))) & 1;
    const k = idx[i];
    const ch = Math.floor(k / N);
    const off = (k - ch * N) * C + ch;
    const v = data[off];
    if ((v & 1) === bit) continue;
    const m = v & 3;
    if (m === 0) data[off] = v + 1;
    else if (m === 3) data[off] = v - 1;
    else data[off] = (flips[i >> 3] >> (i & 7)) & 1 ? v + 1 : v - 1;
  }
}

export function readBits(c: Cover, idx: Uint32Array): Uint8Array {
  const { width: W, height: H, channels: C, data } = c;
  const N = W * H;
  void H;
  const out = new Uint8Array(idx.length >> 3);
  for (let i = 0; i < out.length * 8; i++) {
    const k = idx[i];
    const ch = Math.floor(k / N);
    out[i >> 3] |= (data[(k - ch * N) * C + ch] & 1) << (7 - (i & 7));
  }
  return out;
}
