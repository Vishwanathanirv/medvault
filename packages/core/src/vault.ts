import { xchacha20poly1305 } from "@noble/ciphers/chacha.js";
import { sha256 } from "@noble/hashes/sha2.js";
import { blocksFor, CapacityError, keyedPositions, layoutOf, readBits, TIERS, writeBits, type Cover, type Layout } from "./carrier";
import { deriveMaster, PROFILES, subkeys, wipe, type Profile } from "./keys";
import { cleanRecord, emergencyView, packRecord, RecordError, unpackRecord, type VaultRecord } from "./record";
import { protect, recover, RS_DATA, RS_N } from "./rs";
import { MIN_FULL_BITS, passphraseBits } from "./strength";
import { combine, split } from "./shamir";

export type Random = (n: number) => Uint8Array;
/** Random bytes from the system. The platform hands out at most 65,536 at a time, so larger requests are filled in pieces. */
export const systemRandom: Random = (n) => {
  const out = new Uint8Array(n);
  for (let at = 0; at < n; at += 65536) globalThis.crypto.getRandomValues(out.subarray(at, Math.min(n, at + 65536)));
  return out;
};

const NONCE = 24;
const TAG = 16;
const LEN = 4;
/** Bytes of a block set that are not the record: nonce, tag and length. */
const OVERHEAD = NONCE + TAG + LEN;

export class VaultError extends Error {
  constructor(
    public code: "wrong-secret" | "too-big" | "weak",
    message: string,
  ) {
    super(message);
    this.name = "VaultError";
  }
}

export type Layer = 0 | 1; // 0 = full vault, 1 = emergency
export type Tier = 0 | 1 | 2 | 3;
export type Kdf = { full: Profile; emergency: Profile };
export const REAL_KDF: Kdf = { full: "full", emergency: "emergency" };

const aadOf = (c: Cover, layer: Layer, tier: Tier, profile: Profile) => {
  const a = new Uint8Array(3 + 3 + 9);
  a.set([0x4d, 0x56, 0x31, layer, tier, PROFILES[profile].id]);
  new DataView(a.buffer).setUint32(6, c.width);
  new DataView(a.buffer).setUint32(10, c.height);
  a[14] = c.channels;
  return a;
};

export type TierInfo = { tier: Tier; density: number; fullBytes: number; emergencyBytes: number };
export type Capacity = { width: number; height: number; channels: number; eligible: number; share: number; level: number; tiers: TierInfo[] };

/** How many bytes of compressed record each setting can hold. A setting needs at least one block per layer. */
export function capacityOf(c: Cover, layout: Layout = layoutOf(c)): Capacity {
  return {
    width: c.width,
    height: c.height,
    channels: c.channels,
    eligible: layout.eligible,
    share: layout.eligible / (c.width * c.height * c.channels),
    level: layout.level,
    tiers: ([0, 1, 2, 3] as Tier[]).map((tier) => ({
      tier,
      density: TIERS[tier],
      fullBytes: Math.max(0, blocksFor(layout.full.length, tier) * RS_DATA - OVERHEAD),
      emergencyBytes: Math.max(0, blocksFor(layout.emergency.length, tier) * RS_DATA - OVERHEAD),
    })),
  };
}

/** The quietest setting (fewest changed samples) that fits both layers. */
export function pickTier(cap: Capacity, needFull: number, needEmergency: number): Tier | null {
  for (const t of cap.tiers) if (t.fullBytes >= needFull && (needEmergency === 0 ? t.emergencyBytes >= 0 : t.emergencyBytes >= needEmergency) && t.fullBytes > 0 && t.emergencyBytes > 0) return t.tier;
  return null;
}

async function sealLayer(master: Uint8Array, layer: Layer, tier: Tier, c: Cover, region: Uint32Array, packed: Uint8Array, profile: Profile, random: Random): Promise<{ idx: Uint32Array; wire: Uint8Array }> {
  const blocks = blocksFor(region.length, tier);
  const room = blocks * RS_DATA;
  const plain = room - NONCE - TAG;
  if (blocks < 1 || packed.length + LEN > plain) throw new VaultError("too-big", "This record is too large for this picture at this setting.");
  const frame = random(plain);
  new DataView(frame.buffer, frame.byteOffset).setUint32(0, packed.length);
  frame.set(packed, LEN);
  const { coords, aead } = subkeys(master);
  const nonce = random(NONCE);
  const ct = xchacha20poly1305(aead, nonce, aadOf(c, layer, tier, profile)).encrypt(frame);
  const data = new Uint8Array(room);
  data.set(nonce);
  data.set(ct, NONCE);
  const wire = protect(data);
  const idx = keyedPositions(region, coords, wire.length * 8);
  wipe(coords, aead, frame);
  return { idx, wire };
}

export type SealOptions = {
  cover: Cover;
  full: { record: VaultRecord; passphrase: string };
  emergency?: { record?: VaultRecord; pin: string };
  tier?: Tier;
  kdf?: Kdf;
  random?: Random;
  onProgress?: (stage: string, fraction: number) => void;
};
export type SealResult = { stego: Cover; tier: Tier; capacity: Capacity; changed: number; master: Uint8Array; used: { fullBytes: number; emergencyBytes: number } };

/**
 * Hides the record in the picture. Both layers always take the same amount of room, whatever
 * they hold, and an unused emergency layer is filled with random bytes, so the picture does not
 * show whether an emergency layer exists or how big the record is.
 */
export async function seal(o: SealOptions): Promise<SealResult> {
  const random = o.random ?? systemRandom;
  const kdf = o.kdf ?? REAL_KDF;
  if (passphraseBits(o.full.passphrase) < MIN_FULL_BITS) throw new VaultError("weak", "That passphrase is too easy to guess. Use several unrelated words.");
  const layout = layoutOf(o.cover);
  const capacity = capacityOf(o.cover, layout);
  const fullPacked = await packRecord(o.full.record);
  const emRecord = o.emergency ? (o.emergency.record ?? emergencyView(o.full.record)) : undefined;
  const emPacked = emRecord ? await packRecord(emRecord) : undefined;
  const need = (p?: Uint8Array) => (p ? p.length + LEN : 0);
  const tier = o.tier ?? pickTier(capacity, need(fullPacked), need(emPacked));
  if (tier === null || tier === undefined) throw new VaultError("too-big", "This record does not fit in this picture, even at the busiest setting. Remove an attachment or use a larger scan.");
  const t = capacity.tiers[tier];
  if (fullPacked.length + LEN > t.fullBytes) throw new VaultError("too-big", "This record is too large for this picture at this setting.");
  if (emPacked && emPacked.length + LEN > t.emergencyBytes) throw new VaultError("too-big", "The emergency layer is too large for this picture. Keep it to blood group, severe allergies and contacts.");

  const stego: Cover = { ...o.cover, data: o.cover.data.slice() };
  const salt1 = random(32);
  const salt2 = random(32);
  o.onProgress?.("Deriving the vault key", 0);
  const master = await deriveMaster(o.full.passphrase, salt1, kdf.full, (p) => o.onProgress?.("Deriving the vault key", p));
  const full = await sealLayer(master, 0, tier, stego, layout.full, fullPacked, kdf.full, random);

  let emWire: Uint8Array;
  let emIdx: Uint32Array;
  if (emPacked && o.emergency) {
    o.onProgress?.("Deriving the emergency key", 0);
    const emMaster = await deriveMaster(o.emergency.pin, salt2, kdf.emergency, (p) => o.onProgress?.("Deriving the emergency key", p));
    ({ idx: emIdx, wire: emWire } = await sealLayer(emMaster, 1, tier, stego, layout.emergency, emPacked, kdf.emergency, random));
    wipe(emMaster);
  } else {
    // No emergency layer: random bytes with the same size, placed by a throwaway key.
    const blocks = blocksFor(layout.emergency.length, tier);
    emWire = random(blocks * RS_N);
    emIdx = keyedPositions(layout.emergency, random(32), emWire.length * 8);
  }

  o.onProgress?.("Hiding the bits", 0);
  const headerData = random(RS_DATA);
  headerData.set(salt1);
  headerData.set(salt2, 32);
  writeBits(stego, layout.header, protect(headerData), random);
  writeBits(stego, emIdx, emWire, random);
  writeBits(stego, full.idx, full.wire, random);

  let changed = 0;
  for (let i = 0; i < stego.data.length; i++) if (stego.data[i] !== o.cover.data[i]) changed++;
  return { stego, tier, capacity, changed, master, used: { fullBytes: fullPacked.length, emergencyBytes: emPacked?.length ?? 0 } };
}

export type Secret = { passphrase: string } | { pin: string } | { master: Uint8Array };
export type Opened = { record: VaultRecord; layer: Layer; tier: Tier; fixed: number; master: Uint8Array };

export const WRONG = "That is the wrong passphrase, or this picture holds no MedVault record, or it was compressed after it was saved (for example by a chat app).";

/** Opens one layer. Wrong secret, wrong picture and damaged picture all give the same answer. */
export async function open(c: Cover, layer: Layer, secret: Secret, kdf: Kdf = REAL_KDF, onProgress?: (stage: string, fraction: number) => void): Promise<Opened> {
  const layout = layoutOf(c);
  const profile = layer === 0 ? kdf.full : kdf.emergency;
  let master: Uint8Array;
  if ("master" in secret) master = secret.master.slice();
  else {
    const header = recover(readBits(c, layout.header));
    if (!header) throw new VaultError("wrong-secret", WRONG);
    const salt = header.data.subarray(layer === 0 ? 0 : 32, layer === 0 ? 32 : 64);
    const pw = "passphrase" in secret ? secret.passphrase : secret.pin;
    onProgress?.("Deriving the key", 0);
    master = await deriveMaster(pw, salt, profile, (p) => onProgress?.("Deriving the key", p));
  }
  const { coords, aead } = subkeys(master);
  const region = layer === 0 ? layout.full : layout.emergency;
  try {
    for (const tier of [0, 1, 2, 3] as Tier[]) {
      const blocks = blocksFor(region.length, tier);
      if (blocks < 1) continue;
      const wire = readBits(c, keyedPositions(region, coords, blocks * RS_N * 8));
      const rec = recover(wire);
      if (!rec) continue;
      let frame: Uint8Array;
      try {
        frame = xchacha20poly1305(aead, rec.data.subarray(0, NONCE), aadOf(c, layer, tier, profile)).decrypt(rec.data.subarray(NONCE));
      } catch {
        continue;
      }
      const len = new DataView(frame.buffer, frame.byteOffset).getUint32(0);
      if (len > frame.length - LEN) continue;
      try {
        const record = await unpackRecord(frame.subarray(LEN, LEN + len));
        return { record, layer, tier, fixed: rec.fixed, master };
      } catch (e) {
        if (e instanceof RecordError || (e as Error).name === "TooBigError") continue;
        throw e;
      }
    }
  } finally {
    wipe(coords, aead);
  }
  wipe(master);
  throw new VaultError("wrong-secret", WRONG);
}

/** Splits the vault key so that any two of three shares open the vault with no passphrase. */
export function shareMaster(master: Uint8Array, random: Random = systemRandom): string[] {
  return split(master, 2, 3, random).map(encodeShare);
}
export function masterFromShares(shares: string[]): Uint8Array {
  return combine(shares.map(decodeShare));
}

const B32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
function encodeShare(s: Uint8Array): string {
  const body = new Uint8Array(s.length + 2);
  body.set(s);
  body.set(sha256(s).subarray(0, 2), s.length);
  let bits = 0;
  let v = 0;
  let out = "";
  for (const b of body) {
    v = (v << 8) | b;
    bits += 8;
    while (bits >= 5) {
      out += B32[(v >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits) out += B32[(v << (5 - bits)) & 31];
  return "MVS1-" + out.match(/.{1,5}/g)!.join("-");
}
function decodeShare(text: string): Uint8Array {
  const t = text.trim().toUpperCase().replace(/\s+/g, "");
  if (!t.startsWith("MVS1-")) throw new VaultError("wrong-secret", "That is not a MedVault recovery share.");
  const chars = t.slice(5).replace(/-/g, "");
  let bits = 0;
  let v = 0;
  const out: number[] = [];
  for (const ch of chars) {
    const i = B32.indexOf(ch);
    if (i < 0) throw new VaultError("wrong-secret", "That recovery share has a mistyped character.");
    v = (v << 5) | i;
    bits += 5;
    if (bits >= 8) {
      out.push((v >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  const body = Uint8Array.from(out);
  const s = body.subarray(0, 33);
  const check = sha256(s).subarray(0, 2);
  if (body.length < 35 || body[33] !== check[0] || body[34] !== check[1]) throw new VaultError("wrong-secret", "That recovery share has a mistyped character.");
  return s.slice();
}

export { CapacityError, cleanRecord };
