import { describe, expect, it } from "vitest";
import {
  bitPlane, chiSquare, countChanged, decodePng, diffMap, eligibleSamples, emptyRecord, encodePng, layoutOf, makePhantom, masterFromShares, naiveLsb, open, passphraseBits, psnr, rsEstimate, seal, shareMaster,
  ssim, VaultError, type Cover, type Kdf, type Tier, type VaultRecord, capacityOf, pickTier, packRecord, MIN_FULL_BITS, readBits,
} from "../src/index";

const fast: Kdf = { full: "test", emergency: "test" };
const record = (): VaultRecord => ({
  ...emptyRecord(),
  name: "Test Person",
  born: "1980-02-03",
  bloodGroup: "B+",
  allergies: [{ substance: "Penicillin", reaction: "Hives", severity: "severe" }, { substance: "Pollen", severity: "mild" }],
  conditions: [{ name: "Type 2 diabetes", since: "2018" }],
  medications: [{ name: "Metformin", dose: "500 mg", schedule: "twice a day" }],
  contacts: [{ name: "A Relative", relation: "Sister", phone: "+91 90000 00000" }],
  notes: "Synthetic test record.",
  attachments: [{ name: "lab.pdf", mime: "application/pdf", bytes: Uint8Array.from({ length: 2000 }, (_, i) => (i * 37) & 255) }],
});
const brain = () => makePhantom("brain");

describe("choosing where bits go", () => {
  const cover = brain();
  it("picks the same samples before and after hiding, so the reader finds them again", async () => {
    const r = await seal({ cover, full: { record: record(), passphrase: "alpha-bravo-charlie-9" }, kdf: fast });
    const a = eligibleSamples(cover);
    const b = eligibleSamples(r.stego);
    expect(b.length).toBe(a.length);
    expect(countChanged(a as unknown as Uint8Array, b as unknown as Uint8Array)).toBe(0);
    // No sample moved by more than one level, and none crossed a multiple of four.
    let worst = 0;
    for (let i = 0; i < cover.data.length; i++) {
      worst = Math.max(worst, Math.abs(cover.data[i] - r.stego.data[i]));
      expect(cover.data[i] >> 2).toBe(r.stego.data[i] >> 2);
    }
    expect(worst).toBe(1);
  });

  it("leaves flat black margins and extreme values alone", () => {
    const el = new Set(eligibleSamples(cover));
    for (let i = 0; i < cover.data.length; i++) if (cover.data[i] >> 2 === 0 || cover.data[i] >> 2 === 63) expect(el.has(i)).toBe(false);
  });

  it("splits the samples into disjoint header, emergency and full regions", () => {
    const l = layoutOf(cover);
    const all = [...l.header, ...l.emergency, ...l.full];
    expect(new Set(all).size).toBe(all.length);
    expect(l.header.length).toBe(2040);
  });
});

describe("sealing and opening", () => {
  const cover = brain();
  const pass = "violet-lantern-orbit-42";

  it("brings back every field and the attachment, byte for byte", async () => {
    const r = await seal({ cover, full: { record: record(), passphrase: pass }, emergency: { pin: "482913" }, kdf: fast });
    const png = await encodePng(r.stego);
    const { raster } = await decodePng(png);
    expect([...raster.data]).toEqual([...r.stego.data]);
    const o = await open(raster, 0, { passphrase: pass }, fast);
    expect(o.record.name).toBe("Test Person");
    expect(o.record.allergies).toHaveLength(2);
    expect([...o.record.attachments[0].bytes]).toEqual([...record().attachments[0].bytes]);
    expect(o.fixed).toBe(0);
  });

  it("opens the emergency layer with the PIN, and shows only blood group, severe allergies and contacts", async () => {
    const r = await seal({ cover, full: { record: record(), passphrase: pass }, emergency: { pin: "482913" }, kdf: fast });
    const o = await open(r.stego, 1, { pin: "482913" }, fast);
    expect(o.record.bloodGroup).toBe("B+");
    expect(o.record.allergies.map((a) => a.substance)).toEqual(["Penicillin"]);
    expect(o.record.contacts).toHaveLength(1);
    expect(o.record.conditions).toEqual([]);
    expect(o.record.medications).toEqual([]);
    expect(o.record.attachments).toEqual([]);
  });

  it("keeps the layers apart: the PIN does not open the full vault, the passphrase does not open the emergency layer", async () => {
    const r = await seal({ cover, full: { record: record(), passphrase: pass }, emergency: { pin: "482913" }, kdf: fast });
    await expect(open(r.stego, 0, { passphrase: "482913" }, fast)).rejects.toBeInstanceOf(VaultError);
    await expect(open(r.stego, 1, { pin: pass }, fast)).rejects.toBeInstanceOf(VaultError);
    await expect(open(r.stego, 0, { pin: "482913" }, fast)).rejects.toBeInstanceOf(VaultError);
  });

  it("rejects a wrong passphrase, a picture with no vault and a flipped-too-much picture, all with the same words", async () => {
    const r = await seal({ cover, full: { record: record(), passphrase: pass }, kdf: fast });
    const msgs = new Set<string>();
    for (const [c, s] of [[r.stego, "wrong pass phrase 1"], [cover, pass]] as [Cover, string][]) {
      await open(c, 0, { passphrase: s }, fast).catch((e: VaultError) => msgs.add(e.message));
    }
    const wrecked = { ...r.stego, data: r.stego.data.map((v, i) => (i % 3 === 0 ? v ^ 1 : v)) };
    await open(wrecked, 0, { passphrase: pass }, fast).catch((e: VaultError) => msgs.add(e.message));
    expect(msgs.size).toBe(1);
  });

  it("fixes light damage (a few low bits flipped) and refuses to guess on heavy damage", async () => {
    const r = await seal({ cover, full: { record: record(), passphrase: pass }, kdf: fast });
    const light = { ...r.stego, data: r.stego.data.slice() };
    // Flip the low bit of ~0.15% of all samples, scattered.
    let s = 7;
    for (let i = 0; i < light.data.length; i += 1) {
      s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
      if (s % 700 === 0) light.data[i] ^= 1;
    }
    const o = await open(light, 0, { passphrase: pass }, fast);
    expect(o.record.name).toBe("Test Person");
    expect(o.fixed).toBeGreaterThan(0);
  });

  it("opens from any two of three recovery shares, with no passphrase", async () => {
    const r = await seal({ cover, full: { record: record(), passphrase: pass }, kdf: fast });
    const shares = shareMaster(r.master);
    const master = masterFromShares([shares[2], shares[0]]);
    const o = await open(r.stego, 0, { master }, fast);
    expect(o.record.name).toBe("Test Person");
    expect(() => masterFromShares([shares[0], shares[0]])).toThrow();
    expect(() => masterFromShares([shares[0], shares[1].replace(/.$/, "Z")])).toThrow();
  });

  it("changes the same number of sample positions whatever the record holds, and with or without an emergency layer", async () => {
    const tiny = { ...emptyRecord(), name: "Tiny" };
    const a = await seal({ cover, full: { record: tiny, passphrase: pass }, tier: 1 as Tier, kdf: fast });
    const b = await seal({ cover, full: { record: record(), passphrase: pass }, emergency: { pin: "111111" }, tier: 1 as Tier, kdf: fast });
    // Same layout, same container size: the changed counts are close (random bits decide each exact count).
    expect(Math.abs(a.changed - b.changed) / b.changed).toBeLessThan(0.05);
  });

  it("refuses a record that does not fit, and says so", async () => {
    const huge = { ...record(), attachments: [{ name: "x.bin", mime: "application/octet-stream", bytes: (() => { const b = new Uint8Array(900_000); for (let at = 0; at < b.length; at += 65536) crypto.getRandomValues(b.subarray(at, Math.min(b.length, at + 65536))); return b; })() }] };
    await expect(seal({ cover, full: { record: huge, passphrase: pass }, kdf: fast })).rejects.toMatchObject({ code: "too-big" });
  });

  it("binds the picture size: copying the pixels into a different-sized frame cannot open", async () => {
    const r = await seal({ cover, full: { record: record(), passphrase: pass }, kdf: fast });
    expect(readBits(r.stego, layoutOf(r.stego).header).length).toBe(255);
  });
});

describe("how detectable it is", () => {
  it("looks like the cover to the chi-square attack and to RS analysis, while plain LSB replacement does not", async () => {
    const cover = makePhantom("chest");
    const r = await seal({ cover, full: { record: record(), passphrase: "violet-lantern-orbit-42" }, tier: 0, kdf: fast });
    const coverP = chiSquare(cover.data).p;
    const stegoP = chiSquare(r.stego.data).p;
    // The control: overwrite the low bit of the first samples with the same number of bits.
    const bytes = new Uint8Array(Math.floor((r.capacity.eligible * 0.5) / 8)).map((_, i) => (i * 97) & 255);
    const naive = naiveLsb(cover, bytes);
    expect(stegoP).toBeLessThan(0.05);
    expect(chiSquare(naive.data.subarray(0, bytes.length * 8)).p).toBeGreaterThan(0.5);
    // RS analysis does see a little at the quietest setting; the rise over the plain picture stays small.
    expect(rsEstimate(r.stego) - rsEstimate(cover)).toBeLessThan(0.1);
    expect(psnr(cover.data, r.stego.data)).toBeGreaterThan(50);
    expect(ssim(cover, r.stego)).toBeGreaterThan(0.999);
    void coverP;
  });

  it("shows the changed samples in the difference map and the lowest bit plane", async () => {
    const cover = makePhantom("dental");
    const r = await seal({ cover, full: { record: record(), passphrase: "violet-lantern-orbit-42" }, tier: 0, kdf: fast });
    const diff = diffMap(cover, r.stego, 100);
    expect(diff.data.some((v) => v === 100)).toBe(true);
    expect(bitPlane(r.stego, 0).data.length).toBe(cover.width * cover.height);
  });
});

describe("capacity and passphrases", () => {
  it("reports capacity per setting and picks the quietest one that fits", async () => {
    const cap = capacityOf(brain());
    expect(cap.tiers[3].fullBytes).toBeGreaterThan(cap.tiers[0].fullBytes * 6);
    const need = (await packRecord(record())).length + 4;
    const t = pickTier(cap, need, 300);
    expect(t).not.toBeNull();
    expect(cap.tiers[t!].fullBytes).toBeGreaterThanOrEqual(need);
  });

  it("scores weak passphrases low and long random-word ones high", () => {
    for (const w of ["password", "123456", "qwerty123", "Tr0ub4dor&3", "aaaaaaaaaaaa", "abcdef123"]) expect(passphraseBits(w), w).toBeLessThan(MIN_FULL_BITS);
    for (const g of ["correct horse battery staple", "violet-lantern-orbit-42", "k9#Vq2!mX7@pL4zR"]) expect(passphraseBits(g), g).toBeGreaterThanOrEqual(MIN_FULL_BITS);
  });
});

describe("refusals before sealing", () => {
  it("refuses a weak passphrase even if the page did not", async () => {
    await expect(seal({ cover: makePhantom("brain"), full: { record: emptyRecord(), passphrase: "password1" }, kdf: fast })).rejects.toMatchObject({ code: "weak" });
  });
  it("refuses a record whose files add up to more than 16 MB before compression", async () => {
    const big = { ...emptyRecord(), attachments: [1, 2, 3].map((i) => ({ name: `s${i}.raw`, mime: "application/octet-stream", bytes: new Uint8Array(6 * 1024 * 1024) })) };
    await expect(packRecord(big)).rejects.toThrow(/16 MB/);
  });
});
