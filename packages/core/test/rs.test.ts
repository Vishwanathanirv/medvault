import { describe, expect, it } from "vitest";
import { combine, split } from "../src/shamir";
import { protect, recover, RS_DATA, RS_N } from "../src/rs";

const rnd = (n: number, seed = 1) => {
  let s = seed;
  return Uint8Array.from({ length: n }, () => ((s = (Math.imul(s, 1103515245) + 12345) >>> 0) >>> 16) & 255);
};

describe("Reed-Solomon", () => {
  it("round-trips clean data", () => {
    const d = rnd(RS_DATA * 3);
    const r = recover(protect(d))!;
    expect(r.fixed).toBe(0);
    expect([...r.data]).toEqual([...d]);
  });

  it("fixes up to 16 wrong bytes in every block", () => {
    const k = 4;
    const d = rnd(RS_DATA * k, 7);
    const w = protect(d);
    // Hit 16 bytes of each block: byte i of block j sits at i*k + j.
    for (let j = 0; j < k; j++) for (let e = 0; e < 16; e++) w[((e * 15 + j * 3) % RS_N) * k + j] ^= 0x5a + e;
    const r = recover(w)!;
    expect(r).not.toBeNull();
    expect(r.fixed).toBe(16 * k);
    expect([...r.data]).toEqual([...d]);
  });

  it("survives a run of damaged bytes thanks to interleaving", () => {
    const k = 8;
    const d = rnd(RS_DATA * k, 3);
    const w = protect(d);
    for (let i = 400; i < 400 + 8 * 14; i++) w[i] ^= 0xff; // 14 bytes of damage per block, in one run
    expect([...recover(w)!.data]).toEqual([...d]);
  });

  it("gives up cleanly on 17 or more wrong bytes in a block, and on random bytes", () => {
    const d = rnd(RS_DATA, 9);
    const w = protect(d);
    for (let e = 0; e < 40; e++) w[e * 6] ^= 0x33 + e;
    expect(recover(w)).toBeNull();
    expect(recover(rnd(RS_N * 3, 11))).toBeNull();
  });
});

describe("splitting a key", () => {
  const secret = rnd(32, 5);
  const random = (n: number) => rnd(n, Math.floor(Math.random() * 1e9) + 1);
  it("any two of three rebuild it, one does not", () => {
    const sh = split(secret, 2, 3, random);
    for (const [a, b] of [[0, 1], [0, 2], [1, 2]]) expect([...combine([sh[a], sh[b]])]).toEqual([...secret]);
    expect([...combine([sh[0], sh[1], sh[2]])]).toEqual([...secret]);
    expect([...sh[0].subarray(1)]).not.toEqual([...secret]);
  });
  it("refuses shares that do not belong together or repeat", () => {
    const sh = split(secret, 2, 3, random);
    expect(() => combine([sh[0], sh[0]])).toThrow();
    expect(() => combine([sh[0], sh[1].subarray(0, 10)])).toThrow();
  });
});
