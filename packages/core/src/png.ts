import { deflate, inflate, TooBigError } from "./zip";

/**
 * A small, strict PNG reader and writer. Writing it here, instead of asking a canvas to save the
 * picture, is what keeps every hidden bit: a canvas can premultiply alpha and convert colour
 * profiles, which changes pixel values. Output has no ancillary chunks (no timestamps, text,
 * EXIF or colour profile), only the header, the pixels and the end marker.
 */

export class PngError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PngError";
  }
}

export const MAX_SIDE = 4096;
export const MAX_PIXELS = 4096 * 4096;
const SIGNATURE = [137, 80, 78, 71, 13, 10, 26, 10];

export type Raster = { width: number; height: number; channels: 1 | 3; data: Uint8Array };
export type PngInfo = { bitDepth: number; colorType: number; alphaDropped: boolean; depthReduced: boolean; strippedChunks: string[] };

const CRC = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
export function crc32(b: Uint8Array, start = 0, end = b.length): number {
  let c = 0xffffffff;
  for (let i = start; i < end; i++) c = CRC[(c ^ b[i]) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

const u32 = (b: Uint8Array, at: number) => ((b[at] << 24) | (b[at + 1] << 16) | (b[at + 2] << 8) | b[at + 3]) >>> 0;
const type4 = (b: Uint8Array, at: number) => String.fromCharCode(b[at], b[at + 1], b[at + 2], b[at + 3]);

export const looksLikePng = (b: Uint8Array) => b.length >= 8 && SIGNATURE.every((v, i) => b[i] === v);

/** Reads the width and height without decoding anything, so oversized files are refused first. */
export function pngSize(b: Uint8Array): { width: number; height: number } {
  if (!looksLikePng(b) || b.length < 33 || type4(b, 12) !== "IHDR") throw new PngError("This is not a PNG picture.");
  return { width: u32(b, 16), height: u32(b, 20) };
}

/** Decodes a non-interlaced PNG to 8-bit gray or RGB. Alpha is dropped; 16-bit values keep their high byte. */
export async function decodePng(b: Uint8Array): Promise<{ raster: Raster; info: PngInfo }> {
  if (!looksLikePng(b)) throw new PngError("This is not a PNG picture.");
  const { width, height } = pngSize(b);
  if (!width || !height || width > MAX_SIDE || height > MAX_SIDE || width * height > MAX_PIXELS) throw new PngError(`Pictures larger than ${MAX_SIDE} by ${MAX_SIDE} pixels are not opened.`);
  const bitDepth = b[24];
  const colorType = b[25];
  if (b[26] !== 0 || b[27] !== 0) throw new PngError("Unsupported PNG compression or filter method.");
  if (b[28] !== 0) throw new PngError("Interlaced PNG files are not supported. Save the picture without interlacing.");
  const samples = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[colorType as 0 | 2 | 3 | 4 | 6];
  const depthOk = (colorType === 3 ? [8] : [8, 16]).includes(bitDepth);
  if (!samples || !depthOk) throw new PngError("Only 8-bit and 16-bit gray, colour and 8-bit palette PNG files are supported.");

  const idat: Uint8Array[] = [];
  let idatLen = 0;
  let palette: Uint8Array | null = null;
  const stripped: string[] = [];
  let at = 8;
  let ended = false;
  while (at + 12 <= b.length) {
    const len = u32(b, at);
    const type = type4(b, at + 4);
    if (len > b.length - at - 12) throw new PngError("The PNG file is cut off.");
    if (crc32(b, at + 4, at + 8 + len) !== u32(b, at + 8 + len)) throw new PngError("The PNG file is damaged (checksum mismatch).");
    const body = b.subarray(at + 8, at + 8 + len);
    if (type === "IDAT") {
      idat.push(body);
      idatLen += len;
    } else if (type === "PLTE") palette = body;
    else if (type === "IEND") {
      ended = true;
      break;
    } else if (type !== "IHDR") stripped.push(type);
    at += 12 + len;
  }
  if (!ended || !idatLen) throw new PngError("The PNG file is cut off.");
  if (colorType === 3 && (!palette || palette.length < 3 || palette.length > 768)) throw new PngError("The PNG palette is missing.");

  const bpp = (samples * bitDepth) / 8;
  const rowBytes = width * bpp;
  const rawSize = height * (rowBytes + 1);
  const joined = new Uint8Array(idatLen);
  let o = 0;
  for (const p of idat) {
    joined.set(p, o);
    o += p.length;
  }
  let raw: Uint8Array;
  try {
    raw = await inflate(joined, rawSize + 16, "deflate");
  } catch (e) {
    if (e instanceof TooBigError) throw new PngError("The picture data expands to more than its header allows.");
    throw new PngError("The PNG picture data is damaged.");
  }
  if (raw.length < rawSize) throw new PngError("The PNG file is cut off.");

  // Undo the row filters.
  const px = new Uint8Array(height * rowBytes);
  const step = Math.max(1, bpp);
  for (let y = 0; y < height; y++) {
    const f = raw[y * (rowBytes + 1)];
    const src = y * (rowBytes + 1) + 1;
    const dst = y * rowBytes;
    const prev = dst - rowBytes;
    for (let i = 0; i < rowBytes; i++) {
      const x = raw[src + i];
      const a = i >= step ? px[dst + i - step] : 0;
      const up = y ? px[prev + i] : 0;
      const c = y && i >= step ? px[prev + i - step] : 0;
      let v: number;
      switch (f) {
        case 0: v = x; break;
        case 1: v = x + a; break;
        case 2: v = x + up; break;
        case 3: v = x + ((a + up) >> 1); break;
        case 4: {
          const p = a + up - c;
          const pa = Math.abs(p - a);
          const pb = Math.abs(p - up);
          const pc = Math.abs(p - c);
          v = x + (pa <= pb && pa <= pc ? a : pb <= pc ? up : c);
          break;
        }
        default: throw new PngError("The PNG file is damaged (bad row filter).");
      }
      px[dst + i] = v & 255;
    }
  }

  // To 8-bit gray or RGB, dropping alpha.
  const n = width * height;
  const hi = bitDepth === 16 ? 2 : 1;
  const colour = colorType === 2 || colorType === 6 || colorType === 3;
  const channels = colour ? 3 : 1;
  const out = new Uint8Array(n * channels);
  for (let p = 0; p < n; p++) {
    if (colorType === 3) {
      const i = px[p] * 3;
      out[p * 3] = palette![i] ?? 0;
      out[p * 3 + 1] = palette![i + 1] ?? 0;
      out[p * 3 + 2] = palette![i + 2] ?? 0;
    } else if (channels === 3) for (let c = 0; c < 3; c++) out[p * 3 + c] = px[(p * samples + c) * hi];
    else out[p] = px[p * samples * hi];
  }
  return {
    raster: { width, height, channels: channels as 1 | 3, data: out },
    info: { bitDepth, colorType, alphaDropped: colorType === 4 || colorType === 6, depthReduced: bitDepth === 16, strippedChunks: stripped },
  };
}

function chunk(type: string, body: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + body.length);
  const dv = new DataView(out.buffer);
  dv.setUint32(0, body.length);
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  out.set(body, 8);
  dv.setUint32(8 + body.length, crc32(out, 4, 8 + body.length));
  return out;
}

/** Writes an 8-bit gray or RGB PNG with nothing but the header, the pixels and the end marker. */
export async function encodePng(r: Raster): Promise<Uint8Array> {
  const { width, height, channels, data } = r;
  if (data.length !== width * height * channels) throw new PngError("The picture size does not match its pixels.");
  const rowBytes = width * channels;
  const raw = new Uint8Array(height * (rowBytes + 1));
  const cand = Array.from({ length: 5 }, () => new Uint8Array(rowBytes));
  for (let y = 0; y < height; y++) {
    let best = 0;
    let bestScore = Infinity;
    for (let f = 0; f < 5; f++) {
      const row = cand[f];
      let score = 0;
      for (let i = 0; i < rowBytes; i++) {
        const x = data[y * rowBytes + i];
        const a = i >= channels ? data[y * rowBytes + i - channels] : 0;
        const up = y ? data[(y - 1) * rowBytes + i] : 0;
        const c = y && i >= channels ? data[(y - 1) * rowBytes + i - channels] : 0;
        let pred = 0;
        if (f === 1) pred = a;
        else if (f === 2) pred = up;
        else if (f === 3) pred = (a + up) >> 1;
        else if (f === 4) {
          const p = a + up - c;
          const pa = Math.abs(p - a);
          const pb = Math.abs(p - up);
          const pc = Math.abs(p - c);
          pred = pa <= pb && pa <= pc ? a : pb <= pc ? up : c;
        }
        const v = (x - pred) & 255;
        row[i] = v;
        score += v < 128 ? v : 256 - v;
      }
      if (score < bestScore) {
        bestScore = score;
        best = f;
      }
    }
    raw[y * (rowBytes + 1)] = best;
    raw.set(cand[best], y * (rowBytes + 1) + 1);
  }
  const head = new Uint8Array(13);
  const dv = new DataView(head.buffer);
  dv.setUint32(0, width);
  dv.setUint32(4, height);
  head[8] = 8;
  head[9] = channels === 3 ? 2 : 0;
  const parts = [Uint8Array.from(SIGNATURE), chunk("IHDR", head), chunk("IDAT", await deflate(raw, "deflate")), chunk("IEND", new Uint8Array(0))];
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}
