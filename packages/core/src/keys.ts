import { argon2idAsync } from "@noble/hashes/argon2.js";
import { hkdf } from "@noble/hashes/hkdf.js";
import { sha256 } from "@noble/hashes/sha2.js";
import { chacha20 } from "@noble/ciphers/chacha.js";

/** Argon2id cost. The emergency layer uses a short PIN, so it gets the heaviest setting. `test` exists only so unit tests run fast. */
export const PROFILES = {
  full: { m: 65536, t: 3, id: 1 },
  emergency: { m: 131072, t: 4, id: 2 },
  test: { m: 256, t: 1, id: 9 },
} as const;
export type Profile = keyof typeof PROFILES;

const enc = new TextEncoder();
export const utf8 = (s: string) => enc.encode(s);

/** A 256-bit key from a passphrase or PIN and a random 256-bit salt. Memory-hard, so guessing offline is expensive. */
export async function deriveMaster(secret: string, salt: Uint8Array, profile: Profile, onProgress?: (p: number) => void): Promise<Uint8Array> {
  if (salt.length !== 32) throw new RangeError("The salt must be 32 bytes.");
  const { m, t } = PROFILES[profile];
  return argon2idAsync(utf8(secret.normalize("NFKC")), salt, { t, m, p: 1, dkLen: 32, maxmem: 2 ** 32 - 1, onProgress });
}

/** Separate keys for separate jobs, so the key that places the bits is not the key that encrypts them. */
export function subkeys(master: Uint8Array): { coords: Uint8Array; aead: Uint8Array } {
  return {
    coords: hkdf(sha256, master, undefined, utf8("embed-coords"), 32),
    aead: hkdf(sha256, master, undefined, utf8("aead-key"), 32),
  };
}

/** A deterministic stream of random numbers from a 32-byte key (ChaCha20), the same on every machine. */
export class ChaChaRng {
  private buf = new Uint8Array(0);
  private at = 0;
  private counter = 0;
  private readonly zeros = new Uint8Array(65536);
  private readonly nonce = new Uint8Array(12);
  constructor(private readonly key: Uint8Array) {}
  private refill() {
    this.buf = chacha20(this.key, this.nonce, this.zeros, undefined, this.counter);
    this.counter += this.zeros.length / 64;
    this.at = 0;
  }
  u32(): number {
    if (this.at + 4 > this.buf.length) this.refill();
    const b = this.buf;
    const i = this.at;
    this.at += 4;
    return ((b[i] << 24) | (b[i + 1] << 16) | (b[i + 2] << 8) | b[i + 3]) >>> 0;
  }
  /** A number from 0 to n-1 with no modulo bias. */
  below(n: number): number {
    if (n <= 1) return 0;
    const limit = Math.floor(4294967296 / n) * n;
    let x = this.u32();
    while (x >= limit) x = this.u32();
    return x % n;
  }
}

export const publicKey = () => sha256(utf8("medvault/public-layout/v1"));

export const wipe = (...bufs: (Uint8Array | undefined)[]) => {
  for (const b of bufs) b?.fill(0);
};
