/// <reference lib="webworker" />
import {
  capacityOf, emergencyView, chiSquare, decodePng, encodePng, importDicom, isDicom, looksLikePng, makePhantom, masterFromShares, open, pngSize, psnr, rsEstimate, seal, shareMaster, ssim, wipe,
  MAX_PIXELS, MAX_SIDE, PngError, VaultError, type Capacity, type PhantomKind, type Raster, type Tier, type VaultRecord, type Kdf, REAL_KDF,
} from "@medvault/core";

/** Unit and browser tests build with a cheap key setting so they finish quickly. Real builds cannot reach it. */
const KDF: Kdf = import.meta.env.MODE === "e2e" ? { full: "test", emergency: "test" } : REAL_KDF;

export type Req =
  | { type: "cover"; bytes: Uint8Array }
  | { type: "raster"; raster: Raster }
  | { type: "phantom"; kind: PhantomKind }
  | { type: "seal"; raster: Raster; record: VaultRecord; passphrase: string; pin?: string; emergencyName: boolean; shares: boolean; tier?: Tier }
  | { type: "open"; bytes: Uint8Array; layer: 0 | 1; secret: { passphrase: string } | { pin: string } | { shares: string[] } }
  | { type: "lock" };
export type Msg = { id: number; kind: "progress"; stage: string; fraction: number } | { id: number; kind: "done"; result: unknown } | { id: number; kind: "error"; name: string; code?: string; message: string };

export type Prepared = { raster: Raster; capacity: Capacity; note?: { removed: string[]; modality: string; reduced: boolean } | { depthReduced: boolean; alphaDropped: boolean; stripped: string[] } };
export type Sealed = {
  png: Uint8Array;
  stego: Raster;
  tier: Tier;
  capacity: Capacity;
  changed: number;
  used: { fullBytes: number; emergencyBytes: number };
  quality: { psnr: number; ssim: number; chiP: number; chiPCover: number; rsStego: number; rsCover: number };
  shares?: string[];
};
export type Opened = { record: VaultRecord; layer: 0 | 1; tier: Tier; fixed: number };

/** The pair-of-values test is run on the first samples in reading order, where a plain sequential low-bit write would show up. */
const PREFIX = 65536;
const post = (m: Msg, transfer: Transferable[] = []) => (self as unknown as Worker).postMessage(m, transfer);

const MAX_SAMPLES = 33_554_432;
async function prepare(raster: Raster, note?: Prepared["note"]): Promise<Prepared> {
  if (raster.data.length > MAX_SAMPLES) throw new PngError("This picture is too large to process here. Use one under about 33 million samples, for example 3300 by 3300 in colour or 5800 by 5800 in gray.");
  if (!raster.width || !raster.height || raster.width > MAX_SIDE || raster.height > MAX_SIDE || raster.width * raster.height > MAX_PIXELS) throw new PngError(`Pictures larger than ${MAX_SIDE} by ${MAX_SIDE} pixels are not opened.`);
  return { raster, capacity: capacityOf(raster), note };
}

async function handle(id: number, r: Req) {
  const progress = (stage: string, fraction: number) => post({ id, kind: "progress", stage, fraction });
  switch (r.type) {
    case "cover": {
      if (r.bytes.length > 64 * 1024 * 1024) throw new PngError("That file is too large to be a scan.");
      if (isDicom(r.bytes)) {
        const d = importDicom(r.bytes);
        return prepare(d.raster, { removed: d.removed, modality: d.modality, reduced: d.reduced });
      }
      if (!looksLikePng(r.bytes)) throw new PngError("This file is not a PNG, JPEG or DICOM picture.");
      pngSize(r.bytes);
      const { raster, info } = await decodePng(r.bytes);
      return prepare(raster, { depthReduced: info.depthReduced, alphaDropped: info.alphaDropped, stripped: info.strippedChunks });
    }
    case "raster":
      return prepare(r.raster);
    case "phantom":
      return prepare(makePhantom(r.kind));
    case "seal": {
      const ev = emergencyView(r.record);
      if (!r.emergencyName) ev.name = undefined;
      const res = await seal({ cover: r.raster, full: { record: r.record, passphrase: r.passphrase }, emergency: r.pin ? { pin: r.pin, record: ev } : undefined, tier: r.tier, kdf: KDF, onProgress: progress });
      try {
        progress("Saving the picture", 0.5);
        const png = await encodePng(res.stego);
        // Open the saved picture again with the same key before offering it, so a bad lock cannot strand the record.
        progress("Checking that it opens", 0.7);
        const again = await open((await decodePng(png)).raster, 0, { master: res.master }, KDF);
        if (!again.record || again.tier !== res.tier) throw new VaultError("wrong-secret", "The saved picture did not open again. Nothing was kept.");
        wipe(again.master);
        progress("Measuring", 0.85);
        const quality = {
          psnr: psnr(r.raster.data, res.stego.data),
          ssim: ssim(r.raster, res.stego),
          chiP: chiSquare(res.stego.data.subarray(0, PREFIX)).p,
          chiPCover: chiSquare(r.raster.data.subarray(0, PREFIX)).p,
          rsStego: rsEstimate(res.stego),
          rsCover: rsEstimate(r.raster),
        };
        const shares = r.shares ? shareMaster(res.master) : undefined;
        const out: Sealed = { png, stego: res.stego, tier: res.tier, capacity: res.capacity, changed: res.changed, used: res.used, quality, shares };
        return out;
      } finally {
        wipe(res.master);
      }
    }
    case "open": {
      if (r.bytes.length > 64 * 1024 * 1024) throw new PngError("That file is too large to be a scan.");
      pngSize(r.bytes);
      const { raster } = await decodePng(r.bytes);
      let secret;
      if ("shares" in r.secret) secret = { master: masterFromShares(r.secret.shares) };
      else secret = r.secret;
      const o = await open(raster, r.layer, secret, KDF, progress);
      wipe(o.master);
      if ("master" in secret) wipe(secret.master);
      const out: Opened = { record: o.record, layer: o.layer, tier: o.tier, fixed: o.fixed };
      return out;
    }
    case "lock":
      return true;
  }
}

self.onmessage = async (e: MessageEvent<{ id: number; req: Req }>) => {
  const { id, req } = e.data;
  try {
    const result = await handle(id, req);
    const transfer: Transferable[] = [];
    const r = result as { raster?: Raster; stego?: Raster; png?: Uint8Array } | boolean;
    if (typeof r === "object") {
      if (r.raster) transfer.push(r.raster.data.buffer);
      if (r.stego) transfer.push(r.stego.data.buffer);
    }
    post({ id, kind: "done", result }, transfer);
  } catch (err) {
    const e2 = err as Error & { code?: string };
    post({ id, kind: "error", name: e2.name, code: e2.code, message: e2.message || "Something went wrong." });
  }
};
