/** Deflate and inflate through the platform's own streams (no library), with a cap on how much may come out. */
export class TooBigError extends Error {
  constructor(message = "The data expands far beyond what a scan can hold.") {
    super(message);
    this.name = "TooBigError";
  }
}

type Format = "deflate" | "deflate-raw";

async function run(data: Uint8Array, stream: CompressionStream | DecompressionStream, limit: number): Promise<Uint8Array> {
  const reader = new Blob([data as BlobPart]).stream().pipeThrough(stream as unknown as ReadableWritablePair<Uint8Array, Uint8Array>).getReader();
  const parts: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.length;
    if (total > limit) {
      await reader.cancel().catch(() => undefined);
      throw new TooBigError();
    }
    parts.push(value);
  }
  const out = new Uint8Array(total);
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

export const deflate = (data: Uint8Array, format: Format = "deflate-raw") => run(data, new CompressionStream(format), Number.MAX_SAFE_INTEGER);

/** Inflates, and stops with a TooBigError as soon as the output passes `limit` bytes. */
export const inflate = (data: Uint8Array, limit: number, format: Format = "deflate-raw") => run(data, new DecompressionStream(format), limit);
