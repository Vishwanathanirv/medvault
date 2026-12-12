import type { Raster } from "@medvault/core";

/** A raster as something a canvas can draw. */
export function toImageData(r: Raster): ImageData {
  const out = new ImageData(r.width, r.height);
  const d = out.data;
  const n = r.width * r.height;
  if (r.channels === 1) for (let i = 0; i < n; i++) { const v = r.data[i]; d[i * 4] = v; d[i * 4 + 1] = v; d[i * 4 + 2] = v; d[i * 4 + 3] = 255; }
  else for (let i = 0; i < n; i++) { d[i * 4] = r.data[i * 3]; d[i * 4 + 1] = r.data[i * 3 + 1]; d[i * 4 + 2] = r.data[i * 3 + 2]; d[i * 4 + 3] = 255; }
  return out;
}

/**
 * Reads a JPEG, WebP or BMP the browser understands, without colour conversion or premultiplied
 * alpha, into 8-bit gray (when every pixel is gray) or RGB. The result is a new cover; it is the
 * saved vault PNG that must stay lossless.
 */
export async function rasterFromImage(file: Blob, maxSide = 4096): Promise<Raster> {
  const bmp = await createImageBitmap(file, { colorSpaceConversion: "none", premultiplyAlpha: "none" });
  try {
    if (bmp.width > maxSide || bmp.height > maxSide) throw new Error(`Pictures larger than ${maxSide} by ${maxSide} pixels are not opened.`);
    const cv = new OffscreenCanvas(bmp.width, bmp.height);
    const ctx = cv.getContext("2d", { colorSpace: "srgb", willReadFrequently: true })!;
    ctx.drawImage(bmp, 0, 0);
    const px = ctx.getImageData(0, 0, bmp.width, bmp.height).data;
    const n = bmp.width * bmp.height;
    let gray = true;
    for (let i = 0; i < n && gray; i++) if (px[i * 4] !== px[i * 4 + 1] || px[i * 4] !== px[i * 4 + 2]) gray = false;
    const out = new Uint8Array(n * (gray ? 1 : 3));
    for (let i = 0; i < n; i++) {
      if (gray) out[i] = px[i * 4];
      else { out[i * 3] = px[i * 4]; out[i * 3 + 1] = px[i * 4 + 1]; out[i * 3 + 2] = px[i * 4 + 2]; }
    }
    return { width: bmp.width, height: bmp.height, channels: gray ? 1 : 3, data: out };
  } finally {
    bmp.close();
  }
}

export const download = (name: string, bytes: Uint8Array | Blob, type = "application/octet-stream") => {
  const blob = bytes instanceof Blob ? bytes : new Blob([bytes as BlobPart], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
};

export const kb = (n: number) => (n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : n >= 1024 ? `${(n / 1024).toFixed(1)} KB` : `${n} B`);
