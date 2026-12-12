import type { Msg, Req } from "./worker";

/** Runs the heavy work in a Web Worker so the page never freezes, and lets the user cancel it. */
export class Cancelled extends Error {
  constructor() {
    super("Stopped.");
    this.name = "Cancelled";
  }
}
export class EngineError extends Error {
  constructor(
    message: string,
    public code?: string,
  ) {
    super(message);
    this.name = "EngineError";
  }
}

let worker: Worker | null = null;
let next = 1;
const pending = new Map<number, { resolve: (v: unknown) => void; reject: (e: Error) => void; progress?: (stage: string, fraction: number) => void }>();

function start(): Worker {
  const w = new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });
  w.onmessage = (e: MessageEvent<Msg>) => {
    const m = e.data;
    const p = pending.get(m.id);
    if (!p) return;
    if (m.kind === "progress") p.progress?.(m.stage, m.fraction);
    else {
      pending.delete(m.id);
      if (m.kind === "done") p.resolve(m.result);
      else p.reject(new EngineError(m.message, m.code));
    }
  };
  w.onerror = () => {
    for (const [id, p] of pending) {
      pending.delete(id);
      p.reject(new EngineError("The worker stopped unexpectedly."));
    }
    worker = null;
  };
  return w;
}

/** Starts a job. `cancel()` ends the worker (and with it any key material it held) and starts a fresh one next time. */
export function run<T>(req: Req, progress?: (stage: string, fraction: number) => void, timeoutMs = 180_000): { promise: Promise<T>; cancel: () => void } {
  worker ??= start();
  const id = next++;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const promise = new Promise<T>((resolve, reject) => {
    pending.set(id, { resolve: resolve as (v: unknown) => void, reject, progress });
    const transfer: Transferable[] = [];
    if (req.type === "raster") transfer.push(req.raster.data.buffer);
    worker!.postMessage({ id, req }, transfer);
    timer = setTimeout(() => {
      if (pending.delete(id)) {
        kill();
        reject(new EngineError("This took too long and was stopped."));
      }
    }, timeoutMs);
  }).finally(() => clearTimeout(timer));
  const cancel = () => {
    const p = pending.get(id);
    if (p) {
      pending.delete(id);
      kill();
      p.reject(new Cancelled());
    }
  };
  return { promise, cancel };
}

function kill() {
  worker?.terminate();
  worker = null;
  for (const [id, p] of pending) {
    pending.delete(id);
    p.reject(new Cancelled());
  }
}

/** Ends the worker, which drops everything it held. */
export const lockEngine = () => kill();
