import { EXP, mul, div } from "./gf";

/**
 * Reed-Solomon over GF(256), 32 parity bytes per 255-byte block: any 16 wrong bytes per block are
 * found and fixed. Blocks are interleaved when written out, so a run of damaged bytes (a
 * smudged corner of the picture) is spread across many blocks instead of overwhelming one.
 */
export const RS_N = 255;
export const RS_PARITY = 32;
export const RS_DATA = RS_N - RS_PARITY;

const GEN = (() => {
  let g = [1];
  for (let i = 0; i < RS_PARITY; i++) {
    const next = new Array(g.length + 1).fill(0);
    for (let j = 0; j < g.length; j++) {
      next[j] ^= g[j];
      next[j + 1] ^= mul(g[j], EXP[i]);
    }
    g = next;
  }
  return g; // highest power first
})();

/** One block: 223 data bytes in, 255 bytes out (data, then parity). */
export function encodeBlock(data: Uint8Array): Uint8Array {
  if (data.length !== RS_DATA) throw new RangeError("A block holds exactly 223 bytes.");
  const out = new Uint8Array(RS_N);
  out.set(data);
  const rem = new Uint8Array(RS_PARITY);
  for (let i = 0; i < RS_DATA; i++) {
    const f = data[i] ^ rem[0];
    rem.copyWithin(0, 1);
    rem[RS_PARITY - 1] = 0;
    if (f) for (let j = 0; j < RS_PARITY; j++) rem[j] ^= mul(GEN[j + 1], f);
  }
  out.set(rem, RS_DATA);
  return out;
}

const evalPoly = (p: number[] | Uint8Array, x: number) => {
  let y = 0;
  for (let i = 0; i < p.length; i++) y = mul(y, x) ^ p[i];
  return y;
};

const evalAsc = (p: number[], x: number) => {
  let y = 0;
  for (let i = p.length - 1; i >= 0; i--) y = mul(y, x) ^ p[i];
  return y;
};

/** Fixes one 255-byte block in place. Returns how many bytes were wrong, or null when there were too many to fix. */
export function decodeBlock(block: Uint8Array): number | null {
  const S: number[] = [];
  let clean = true;
  for (let j = 0; j < RS_PARITY; j++) {
    S.push(evalPoly(block, EXP[j]));
    if (S[j]) clean = false;
  }
  if (clean) return 0;

  // Berlekamp-Massey, with polynomials stored lowest power first: the error locator C.
  let C = [1];
  let B = [1];
  let L = 0;
  let m = 1;
  let b = 1;
  for (let n = 0; n < RS_PARITY; n++) {
    let d = S[n];
    for (let i = 1; i <= L; i++) d ^= mul(C[i] ?? 0, S[n - i]);
    if (d === 0) {
      m++;
      continue;
    }
    const coef = div(d, b);
    const next = C.slice();
    while (next.length < B.length + m) next.push(0);
    for (let i = 0; i < B.length; i++) next[i + m] ^= mul(coef, B[i]);
    if (2 * L <= n) {
      B = C;
      L = n + 1 - L;
      b = d;
      m = 1;
    } else m++;
    C = next;
  }
  while (C.length > 1 && C[C.length - 1] === 0) C.pop();
  if (L < 1 || L * 2 > RS_PARITY || C.length - 1 !== L) return null;

  // Chien search: a root of the locator at alpha^-p means byte 254-p is wrong.
  const powers: number[] = [];
  for (let p = 0; p < RS_N; p++) if (evalAsc(C, EXP[(255 - p) % 255]) === 0) powers.push(p);
  if (powers.length !== L) return null;

  // Forney: the size of each error. Omega = S(x) * C(x) mod x^32.
  const omega: number[] = new Array(RS_PARITY).fill(0);
  for (let i = 0; i < RS_PARITY; i++) for (let j = 0; j < C.length && i + j < RS_PARITY; j++) omega[i + j] ^= mul(S[i], C[j]);
  const dC: number[] = [];
  for (let i = 1; i < C.length; i += 2) dC[i - 1] = C[i];
  for (let i = 0; i < dC.length; i++) dC[i] ??= 0;
  for (const p of powers) {
    const X = EXP[p];
    const xInv = EXP[(255 - p) % 255];
    const den = evalAsc(dC, xInv);
    if (den === 0) return null;
    block[RS_N - 1 - p] ^= div(mul(X, evalAsc(omega, xInv)), den);
  }
  for (let j = 0; j < RS_PARITY; j++) if (evalPoly(block, EXP[j]) !== 0) return null;
  return L;
}

/** How many 255-byte blocks fit in this many bytes. */
export const blocksIn = (bytes: number) => Math.floor(bytes / RS_N);

/** Protects `data` (a multiple of 223 bytes) and returns blocks*255 interleaved bytes. */
export function protect(data: Uint8Array): Uint8Array {
  if (data.length % RS_DATA) throw new RangeError("Data must fill whole blocks.");
  const k = data.length / RS_DATA;
  const out = new Uint8Array(k * RS_N);
  for (let j = 0; j < k; j++) {
    const b = encodeBlock(data.subarray(j * RS_DATA, (j + 1) * RS_DATA));
    for (let i = 0; i < RS_N; i++) out[i * k + j] = b[i];
  }
  return out;
}

/** Undoes `protect`. Returns the data and how many bytes had to be fixed, or null if any block is beyond repair. */
export function recover(wire: Uint8Array): { data: Uint8Array; fixed: number } | null {
  if (wire.length % RS_N || !wire.length) return null;
  const k = wire.length / RS_N;
  const data = new Uint8Array(k * RS_DATA);
  const b = new Uint8Array(RS_N);
  let fixed = 0;
  for (let j = 0; j < k; j++) {
    for (let i = 0; i < RS_N; i++) b[i] = wire[i * k + j];
    const n = decodeBlock(b);
    if (n === null) return null;
    fixed += n;
    data.set(b.subarray(0, RS_DATA), j * RS_DATA);
  }
  return { data, fixed };
}
