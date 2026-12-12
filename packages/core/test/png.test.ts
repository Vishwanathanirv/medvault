import { describe, expect, it } from "vitest";
import { decodePng, encodePng, PngError, crc32 } from "../src/png";
import { deflate } from "../src/zip";

const raster = (w: number, h: number, c: 1 | 3, seed = 1) => {
  let s = seed;
  const data = Uint8Array.from({ length: w * h * c }, (_, i) => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0), (i % 7 === 0 ? s >>> 24 : (s >>> 24) & 0xf0)));
  return { width: w, height: h, channels: c, data };
};

describe("PNG", () => {
  it("round-trips gray and RGB exactly, with no extra chunks", async () => {
    for (const c of [1, 3] as const) {
      const r = raster(37, 29, c);
      const png = await encodePng(r);
      const back = await decodePng(png);
      expect(back.raster.channels).toBe(c);
      expect([...back.raster.data]).toEqual([...r.data]);
      expect(back.info.strippedChunks).toEqual([]);
      const names = [];
      for (let at = 8; at < png.length; ) {
        const len = new DataView(png.buffer, png.byteOffset).getUint32(at);
        names.push(String.fromCharCode(...png.subarray(at + 4, at + 8)));
        at += 12 + len;
      }
      expect(names).toEqual(["IHDR", "IDAT", "IEND"]);
    }
  });

  it("refuses things that are not a safe picture, fast", async () => {
    const good = await encodePng(raster(8, 8, 1));
    const cases: [string, Uint8Array][] = [
      ["not a png", new TextEncoder().encode("GIF89a hello")],
      ["cut off", good.subarray(0, good.length - 20)],
      ["flipped byte", (() => { const b = good.slice(); b[good.length - 20] ^= 0xff; return b; })()],
    ];
    // A header that claims 65535 x 65535.
    const huge = good.slice();
    new DataView(huge.buffer).setUint32(16, 65535);
    new DataView(huge.buffer).setUint32(20, 65535);
    new DataView(huge.buffer).setUint32(29, crc32(huge, 12, 29));
    cases.push(["huge dimensions", huge]);
    for (const [name, bytes] of cases) {
      const t = performance.now();
      await expect(decodePng(bytes), name).rejects.toBeInstanceOf(PngError);
      expect(performance.now() - t, name).toBeLessThan(50);
    }
  });

  it("stops a deflate bomb at the size the header allows", async () => {
    // 8x8 gray says 72 raw bytes; the stream below inflates to 8 MB.
    const good = await encodePng(raster(8, 8, 1));
    const bomb = await deflate(new Uint8Array(8 * 1024 * 1024), "deflate");
    const head = good.subarray(0, 33);
    const idat = new Uint8Array(12 + bomb.length);
    new DataView(idat.buffer).setUint32(0, bomb.length);
    idat.set([73, 68, 65, 84], 4);
    idat.set(bomb, 8);
    new DataView(idat.buffer).setUint32(8 + bomb.length, crc32(idat, 4, 8 + bomb.length));
    const png = new Uint8Array([...head, ...idat, ...good.subarray(good.length - 12)]);
    await expect(decodePng(png)).rejects.toThrow(/expands/);
  });
});
