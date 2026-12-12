import { useState } from "react";

export type Busy = { stage: string; fraction: number } | null;

export function Drop({ onFile, label, hint, compact }: { onFile: (f: File) => void; label: string; hint?: string; compact?: boolean }) {
  const [over, setOver] = useState(false);
  return (
    <label
      className={`grid cursor-pointer place-items-center rounded-2xl border border-dashed text-center transition-colors ${over ? "border-accent bg-panel-2" : "border-line-2"} ${compact ? "px-4 py-5" : "h-full min-h-72 px-6 py-10"}`}
      onDragOver={(e) => {
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        const f = e.dataTransfer.files[0];
        if (f) onFile(f);
      }}
    >
      <span>
        <span className="block text-lg font-semibold">{label}</span>
        {hint && <span className="mt-1 block text-sm text-muted">{hint}</span>}
      </span>
      <input
        type="file"
        className="sr-only"
        accept=".png,.jpg,.jpeg,.webp,.bmp,.dcm,image/*,application/dicom"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) onFile(f);
          e.target.value = "";
        }}
      />
    </label>
  );
}

export function Progress({ busy, onCancel }: { busy: NonNullable<Busy>; onCancel: () => void }) {
  return (
    <div role="status" className="rounded-xl border border-line bg-panel-2 p-3">
      <div className="flex items-center justify-between text-sm">
        <span>{busy.stage}</span>
        <button className="btn btn-quiet" onClick={onCancel}>Cancel</button>
      </div>
      <div className="meter mt-2">
        <i style={{ width: `${Math.round(busy.fraction * 100)}%`, background: "var(--accent)" }} />
      </div>
    </div>
  );
}

export function Gauge({ label, value, target, ok, note }: { label: string; value: string; target: string; ok: boolean; note?: string }) {
  return (
    <div className="rounded-xl border border-line bg-panel-2 p-3">
      <div className="label">{label}</div>
      <div className="mono mt-1 text-xl font-bold" style={{ color: ok ? "var(--accent)" : "var(--amber)" }}>{value}</div>
      <div className="mt-0.5 text-[12.5px] text-faint">{ok ? "Meets" : "Misses"} {target}</div>
      {note && <div className="mt-1 text-[12.5px] text-muted">{note}</div>}
    </div>
  );
}
