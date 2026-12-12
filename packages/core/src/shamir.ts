import { mul, div } from "./gf";

/**
 * Splits a secret into `n` shares so that any `k` of them rebuild it and fewer than `k` reveal
 * nothing. Works byte by byte in GF(256). Each share is [x, ...bytes] with x from 1 to 255.
 */
export function split(secret: Uint8Array, k: number, n: number, random: (len: number) => Uint8Array): Uint8Array[] {
  if (!Number.isInteger(k) || !Number.isInteger(n) || k < 2 || n < k || n > 255) throw new RangeError("Needs 2 <= k <= n <= 255.");
  const shares = Array.from({ length: n }, (_, i) => {
    const s = new Uint8Array(secret.length + 1);
    s[0] = i + 1;
    return s;
  });
  for (let b = 0; b < secret.length; b++) {
    const coef = random(k - 1);
    for (const s of shares) {
      // Horner: secret + c1*x + c2*x^2 + ...
      let y = 0;
      for (let c = k - 2; c >= 0; c--) y = mul(y, s[0]) ^ coef[c];
      s[b + 1] = mul(y, s[0]) ^ secret[b];
    }
  }
  return shares;
}

/** Rebuilds the secret from at least `k` different shares. */
export function combine(shares: Uint8Array[]): Uint8Array {
  if (shares.length < 2) throw new RangeError("Needs at least two shares.");
  const len = shares[0].length;
  const xs = shares.map((s) => s[0]);
  if (shares.some((s) => s.length !== len) || new Set(xs).size !== xs.length || xs.includes(0)) throw new RangeError("These shares do not belong together.");
  const out = new Uint8Array(len - 1);
  for (let b = 0; b < out.length; b++) {
    let acc = 0;
    for (let i = 0; i < shares.length; i++) {
      let num = 1;
      let den = 1;
      for (let j = 0; j < shares.length; j++) {
        if (i === j) continue;
        num = mul(num, xs[j]);
        den = mul(den, xs[i] ^ xs[j]);
      }
      acc ^= mul(shares[i][b + 1], div(num, den));
    }
    out[b] = acc;
  }
  return out;
}
