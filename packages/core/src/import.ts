import { deidentify, isDicom, parseDicom, PHI_TAGS, readPixels } from "./dicom";
import type { Gray } from "./gray";
import type { Raster } from "./png";

/** Maps stored values (8 to 16 bits) to 8 bits with a window, the way a viewer would. Without one, the range in use is shown. */
export function toEightBit(g: Gray, window?: { center: number; width: number }): Raster {
  let lo = Infinity;
  let hi = -Infinity;
  if (window && window.width > 0) {
    lo = window.center - window.width / 2;
    hi = window.center + window.width / 2;
  } else for (const v of g.data) {
    if (v < lo) lo = v;
    if (v > hi) hi = v;
  }
  const out = new Uint8Array(g.data.length);
  const span = Math.max(1, hi - lo);
  for (let i = 0; i < out.length; i++) out[i] = Math.max(0, Math.min(255, Math.round(((g.data[i] - lo) / span) * 255)));
  return { width: g.width, height: g.height, channels: 1, data: out };
}

export type DicomImport = { raster: Raster; modality: string; removed: string[]; bitsStored: number; reduced: boolean };

/**
 * Reads a single-frame DICOM file, turns its pixels into an 8-bit picture and reports which
 * identifying header fields it held. None of the header is carried into the picture, so the
 * output has no patient name, ID, birth date or hospital in plain text.
 */
export function importDicom(bytes: Uint8Array): DicomImport {
  if (!isDicom(bytes)) throw new Error("This is not a DICOM file.");
  const info = parseDicom(bytes);
  const removed = deidentify(bytes, info).removed.map((r) => PHI_TAGS[r.tag] ?? r.tag);
  const gray = readPixels(bytes, info);
  return { raster: toEightBit(gray, info.window), modality: info.modality, removed, bitsStored: info.bitsStored, reduced: info.bitsStored > 8 };
}
