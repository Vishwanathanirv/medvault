import { useEffect, useMemo, useRef, useState } from "react";
import { bitPlane, diffMap, type Raster } from "@medvault/core";
import { toImageData } from "./pixels";

export type View = "scan" | "vault" | "split" | "diff" | "plane";
export const VIEWS: { id: View; label: string }[] = [
  { id: "scan", label: "Scan" },
  { id: "vault", label: "Vault" },
  { id: "split", label: "Split" },
  { id: "diff", label: "Changes ×100" },
  { id: "plane", label: "Bit plane" },
];

function Pic({ r, className, style }: { r: Raster; className?: string; style?: React.CSSProperties }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    c.width = r.width;
    c.height = r.height;
    c.getContext("2d")!.putImageData(toImageData(r), 0, 0);
  }, [r]);
  return <canvas ref={ref} className={`film ${className ?? ""}`} style={style} aria-hidden="true" />;
}

/** The stage: the scan, the vault picture, a split between them, the changed samples, or one bit plane. */
export function Viewer({ original, vault, view, plane, actual, label }: { original: Raster; vault: Raster | null; view: View; plane: number; actual: boolean; label: string }) {
  const [cut, setCut] = useState(50);
  const diff = useMemo(() => (vault && view === "diff" ? diffMap(original, vault, 100) : null), [original, vault, view]);
  const bits = useMemo(() => (view === "plane" ? bitPlane(vault ?? original, plane) : null), [original, vault, view, plane]);
  const size = actual ? { maxWidth: "none", maxHeight: "none" } : { maxWidth: "100%", maxHeight: "100%" };
  const shown = view === "diff" ? diff : view === "plane" ? bits : view === "vault" ? (vault ?? original) : original;
  return (
    <div className={`relative grid h-full w-full place-items-center ${actual ? "overflow-auto" : "overflow-hidden"}`} role="img" aria-label={label}>
      {view === "split" && vault ? (
        <div className="relative" style={{ ...size, aspectRatio: `${original.width} / ${original.height}`, height: actual ? original.height : "100%", maxWidth: "100%" }}>
          <Pic r={original} className="absolute inset-0 h-full w-full" />
          <Pic r={vault} className="absolute inset-0 h-full w-full" style={{ clipPath: `inset(0 0 0 ${cut}%)` }} />
          <div className="pointer-events-none absolute inset-y-0 w-px bg-accent" style={{ left: `${cut}%` }} />
          <input type="range" min={0} max={100} value={cut} onChange={(e) => setCut(+e.target.value)} aria-label="Split position: scan on the left, vault on the right" className="absolute inset-x-0 bottom-3 mx-auto w-2/3 accent-[var(--accent)]" />
        </div>
      ) : (
        shown && <Pic r={shown} style={size} />
      )}
    </div>
  );
}
