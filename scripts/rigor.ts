/**
 * `npm run rigor` measures the engine and writes apps/web/public/rigor.json, which the /rigor page shows.
 * Every number on that page comes from this run. The scans are the three drawn phantoms in the core
 * package; no real patient scan is used. Quality figures use the cheap test key setting because the
 * key setting does not touch pixels; key timings use the real settings.
 */
import { deflateSync } from "node:zlib";
import { writeFileSync } from "node:fs";
import jpeg from "jpeg-js";
import {
  capacityOf, chiSquare, countChanged, crc32, decodePng, deriveMaster, emptyRecord, encodePng, layoutOf, makePhantom, naiveLsb, open, packRecord, readBits, recover, passphraseBits, pickTier, PHANTOMS, psnr, rsEstimate, seal, ssim,
  type Kdf, type PhantomKind, type Raster, type Tier, type VaultRecord,
} from "../packages/core/src/index";

const fast: Kdf = { full: "test", emergency: "test" };
const PASS = "amber-lantern-quartz-harbor-47";
const PIN = "482916";
const ms = (t0: number) => Math.round((performance.now() - t0) * 10) / 10;

const record = (): VaultRecord => ({
  ...emptyRecord(),
  name: "Synthetic Person",
  born: "1980-01-01",
  bloodGroup: "O+",
  allergies: [{ substance: "Penicillin", reaction: "Hives", severity: "severe" }],
  conditions: [{ name: "Asthma", since: "2011" }],
  medications: [{ name: "Salbutamol", dose: "100 mcg", schedule: "when needed" }],
  contacts: [{ name: "Test Contact", relation: "Sibling", phone: "+00 000 000 0000" }],
  notes: "Synthetic record for measurement.",
});

const same = (a: VaultRecord, b: VaultRecord) => JSON.stringify({ ...a, attachments: [] }) === JSON.stringify({ ...b, attachments: [] });

function pngChunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length);
  const dv = new DataView(out.buffer);
  dv.setUint32(0, data.length);
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  out.set(data, 8);
  dv.setUint32(8 + data.length, crc32(out, 4, 8 + data.length));
  return out;
}
function craftPng(width: number, height: number, idat: Uint8Array, bitDepth = 8, colorType = 0): Uint8Array {
  const ihdr = new Uint8Array(13);
  const dv = new DataView(ihdr.buffer);
  dv.setUint32(0, width);
  dv.setUint32(4, height);
  ihdr[8] = bitDepth;
  ihdr[9] = colorType;
  const parts = [Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10]), pngChunk("IHDR", ihdr), pngChunk("IDAT", idat), pngChunk("IEND", new Uint8Array())];
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}

async function main() {
  const out: Record<string, unknown> = {
    generated: new Date().toISOString().slice(0, 10),
    node: process.version,
  };

  // 1. Capacity per scan and setting.
  const covers: Record<PhantomKind, Raster> = { chest: makePhantom("chest"), brain: makePhantom("brain"), dental: makePhantom("dental") };
  out.capacity = PHANTOMS.map((p) => {
    const c = capacityOf(covers[p.kind]);
    return { scan: p.name, width: c.width, height: c.height, usableShare: c.share, tiers: c.tiers.map((t) => ({ setting: t.tier + 1, fullBytes: t.fullBytes, emergencyBytes: t.emergencyBytes })) };
  });

  // 2. Quality, detectability, and round trip, per scan and setting.
  const quality: unknown[] = [];
  let roundTrips = 0;
  const headerSeen = (c: Raster) => recover(readBits(c, layoutOf(c).header)) !== null;
  let vaultsFlagged = 0;
  let roundTripPass = 0;
  let emergencyPass = 0;
  let maxStep = 0;
  for (const p of PHANTOMS) {
    const cover = covers[p.kind];
    const rsCover = rsEstimate(cover);
    for (const tier of [0, 1, 2, 3] as Tier[]) {
      const r = await seal({ cover, full: { record: record(), passphrase: PASS }, emergency: { pin: PIN }, tier, kdf: fast });
      let step = 0;
      for (let i = 0; i < cover.data.length; i++) step = Math.max(step, Math.abs(cover.data[i] - r.stego.data[i]));
      maxStep = Math.max(maxStep, step);
      // Control: as many random bits written by plain sequential low-bit replacement, which is the case the pair test was built for.
      const L = Math.floor(r.changed / 8) * 8;
      const control = naiveLsb(cover, fillRandom(L / 8));
      const png = await encodePng(r.stego);
      const back = (await decodePng(png)).raster;
      roundTrips++;
      if (headerSeen(r.stego)) vaultsFlagged++;
      const o = await open(back, 0, { passphrase: PASS }, fast);
      if (same(o.record, record()) && o.tier === tier) roundTripPass++;
      const e = await open(back, 1, { pin: PIN }, fast);
      if (e.record.bloodGroup === "O+" && e.record.name === "Synthetic Person" && e.record.notes === undefined && e.record.conditions.length === 0) emergencyPass++;
      quality.push({
        scan: p.name,
        setting: tier + 1,
        changedShare: r.changed / cover.data.length,
        psnr: psnr(cover.data, r.stego.data),
        ssim: ssim(cover, r.stego),
        chiP: chiSquare(r.stego.data.subarray(0, L)).p,
        chiPCover: chiSquare(cover.data.subarray(0, L)).p,
        chiPControl: chiSquare(control.data.subarray(0, L)).p,
        pairTestSamples: L,
        rs: rsEstimate(r.stego),
        rsCover,
        rsControl: rsEstimate(control),
        pngBytes: png.length,
      });
    }
  }
  out.quality = quality;
  out.headerCheck = { vaultsFlagged, vaults: roundTrips, scansFlagged: PHANTOMS.filter((p) => headerSeen(covers[p.kind])).length, scans: PHANTOMS.length };
  out.roundTrip = { runs: roundTrips, fullRecovered: roundTripPass, emergencyOnlyEmergencyFields: emergencyPass, largestChangeToAnySample: maxStep };

  // 3. Speed.
  const t0 = performance.now();
  await deriveMaster(PASS, new Uint8Array(32), "full");
  const fullKey = ms(t0);
  const t1 = performance.now();
  await deriveMaster(PIN, new Uint8Array(32), "emergency");
  const emKey = ms(t1);
  const speed: unknown[] = [];
  for (const p of PHANTOMS) {
    const cover = covers[p.kind];
    const ta = performance.now();
    const r = await seal({ cover, full: { record: record(), passphrase: PASS }, kdf: fast });
    const sealMs = ms(ta);
    const tb = performance.now();
    const png = await encodePng(r.stego);
    const encMs = ms(tb);
    const tc = performance.now();
    const back = (await decodePng(png)).raster;
    const decMs = ms(tc);
    const td = performance.now();
    await open(back, 0, { passphrase: PASS }, fast);
    const openMs = ms(td);
    speed.push({ scan: p.name, pixels: cover.width * cover.height, embedMs: sealMs, pngWriteMs: encMs, pngReadMs: decMs, extractMs: openMs });
  }
  out.speed = { fullKeyMs: fullKey, emergencyKeyMs: emKey, argonProfiles: { full: "64 MB, 3 passes", emergency: "128 MB, 4 passes" }, runs: speed };

  // 4. Payload against capacity (chest, incompressible attachment, worst case).
  const curve: unknown[] = [];
  for (const kb of [1, 4, 8, 16, 24, 32, 48]) {
    const rec = { ...record(), attachments: [{ name: "x.bin", mime: "application/octet-stream", bytes: fillRandom(kb * 1024) }] };
    const need = (await packRecord(rec)).length + 4;
    const t = pickTier(capacityOf(covers.chest), need, 0);
    curve.push({ attachmentKB: kb, packedBytes: need, setting: t === null ? null : t + 1 });
  }
  out.payloadCurve = { scan: "Chest X-ray", note: "Attachment bytes are random, so they cannot be compressed.", rows: curve };

  // 5. Hostile input.
  const hostile: unknown[] = [];
  const time = async (name: string, bytes: Uint8Array, why: string) => {
    const t = performance.now();
    let rejected = false;
    let message = "";
    try {
      await decodePng(bytes);
    } catch (e) {
      rejected = true;
      message = (e as Error).message;
    }
    hostile.push({ name, bytes: bytes.length, rejected, ms: ms(t), why, message });
  };
  await time("PNG that claims 65535 by 65535", craftPng(65535, 65535, deflateSync(Buffer.alloc(16))), "Size limit is checked before any pixel memory is reserved.");
  await time("Compression bomb (about 240 MB from a small file)", craftPng(1000, 1000, deflateSync(Buffer.alloc(240_000_000))), "Inflation stops at the size the header promises.");
  await time("Text file renamed to .png", new TextEncoder().encode("GIF89a this is not a png ".repeat(40)), "The first eight bytes must be the PNG signature.");
  const good = await encodePng(covers.dental);
  await time("PNG cut off in the middle", good.slice(0, Math.floor(good.length / 2)), "A missing end or bad checksum is refused.");
  const flipped = good.slice();
  flipped[Math.floor(flipped.length / 2)] ^= 0xff;
  await time("PNG with a damaged checksum", flipped, "Every chunk checksum is verified.");
  await time("Empty file", new Uint8Array(), "No bytes, nothing to read.");
  out.hostile = hostile;

  // 6. Wrong passphrase and no record.
  const sealed = await seal({ cover: covers.dental, full: { record: record(), passphrase: PASS }, kdf: fast });
  const tw = performance.now();
  let wrong = false;
  try {
    await open(sealed.stego, 0, { passphrase: "not-the-passphrase-at-all" }, fast);
  } catch {
    wrong = true;
  }
  const wrongFast = ms(tw);
  const tn = performance.now();
  let blank = false;
  try {
    await open(covers.chest, 0, { passphrase: PASS }, fast);
  } catch {
    blank = true;
  }
  out.wrongSecret = { rejectedWithTestKey: wrong, ms: wrongFast, scanWithNoRecordRejected: blank, msNoRecord: ms(tn), realKeyNote: "With the real key settings a wrong passphrase costs one full key derivation before it is refused." };

  // 7. Damage tolerance. Two kinds of noise on a share of ALL samples: flipping only the lowest bit, and moving a sample up or down one level.
  const damage: unknown[] = [];
  for (const kind of ["lowest bit flipped", "up or down one level"] as const) {
    for (const tier of [0, 2] as Tier[]) {
      const r = await seal({ cover: covers.chest, full: { record: record(), passphrase: PASS }, tier, kdf: fast });
      for (const share of [0, 0.0005, 0.002, 0.01, 0.03]) {
        let ok = 0;
        const trials = 4;
        for (let k = 0; k < trials; k++) {
          const noisy: Raster = { ...r.stego, data: r.stego.data.slice() };
          const rnd = fillRandom(noisy.data.length * 4);
          const dv = new DataView(rnd.buffer);
          for (let i = 0; i < noisy.data.length; i++) {
            const u = dv.getUint32(i * 4);
            if (u / 0x100000000 < share) {
              const v = noisy.data[i];
              noisy.data[i] = kind === "lowest bit flipped" ? v ^ 1 : v === 0 ? 1 : v === 255 ? 254 : v + (u & 1 ? 1 : -1);
            }
          }
          try {
            const o = await open(noisy, 0, { passphrase: PASS }, fast);
            if (same(o.record, record())) ok++;
          } catch {
            /* counted as not recovered */
          }
        }
        damage.push({ kind, setting: tier + 1, noiseShare: share, trials, recovered: ok });
      }
    }
  }
  out.damage = damage;

  // 8. Lossy recompression. A JPEG of the vault picture.
  const lossy: unknown[] = [];
  const chest = covers.chest;
  const rs = await seal({ cover: chest, full: { record: record(), passphrase: PASS }, tier: 0, kdf: fast });
  for (const quality of [100, 95, 75]) {
    const rgba = new Uint8Array(chest.width * chest.height * 4);
    for (let i = 0; i < chest.width * chest.height; i++) {
      const v = rs.stego.data[i];
      rgba[i * 4] = v;
      rgba[i * 4 + 1] = v;
      rgba[i * 4 + 2] = v;
      rgba[i * 4 + 3] = 255;
    }
    const enc = jpeg.encode({ data: rgba, width: chest.width, height: chest.height }, quality);
    const dec = jpeg.decode(enc.data, { useTArray: true });
    const data = new Uint8Array(chest.width * chest.height);
    for (let i = 0; i < data.length; i++) data[i] = dec.data[i * 4];
    let recovered = false;
    try {
      const o = await open({ ...chest, data }, 0, { passphrase: PASS }, fast);
      recovered = same(o.record, record());
    } catch {
      recovered = false;
    }
    lossy.push({ jpegQuality: quality, recovered, changedShare: countChanged(rs.stego.data, data) / data.length });
  }
  out.lossy = lossy;

  // 9. Passphrase estimator, on made-up examples.
  out.passphrases = ["password", "Password1!", "qwertyuiop", "correct horse battery", "amber-lantern-quartz-harbor-47"].map((s) => ({ text: s, bits: Math.round(passphraseBits(s)) }));

  writeFileSync(new URL("../apps/web/public/rigor.json", import.meta.url), JSON.stringify(out, null, 1) + "\n");
  console.log("wrote apps/web/public/rigor.json");
}

function fillRandom(n: number): Uint8Array {
  const b = new Uint8Array(n);
  for (let o = 0; o < n; o += 65536) crypto.getRandomValues(b.subarray(o, Math.min(n, o + 65536)));
  return b;
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
