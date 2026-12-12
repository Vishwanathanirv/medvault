import { toFhir } from "@medvault/core";
import { RecordView } from "./form";
import { download } from "./pixels";
import { maskedSummary } from "./summary";
import { Drop } from "./parts";
import type { Opened } from "./worker";

type KeyType = "passphrase" | "pin" | "shares";

export function OpenPanel(p: {
  file: { name: string } | null; onFile: (f: File) => void;
  keyType: KeyType; setKeyType: (k: KeyType) => void;
  oPass: string; setOPass: (s: string) => void; oPin: string; setOPin: (s: string) => void; sA: string; setSA: (s: string) => void; sB: string; setSB: (s: string) => void;
  busy: boolean; onUnlock: () => void; opened: Opened | null; onLock: () => void;
}) {
  const ready = !!p.file && !p.busy && (p.keyType === "passphrase" ? p.oPass.length > 0 : p.keyType === "pin" ? /^\d{6}$/.test(p.oPin) : p.sA.trim().length > 0 && p.sB.trim().length > 0);
  if (p.opened) {
    const r = p.opened.record;
    return (
      <div>
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-bold">{p.opened.layer === 1 ? "Emergency layer" : "Full vault"}</h2>
          <button className="btn" onClick={p.onLock}>Lock</button>
        </div>
        <p className="mt-1 text-[12.5px] text-faint">
          Setting {p.opened.tier + 1}. {p.opened.fixed ? `${p.opened.fixed} damaged bytes were repaired.` : "No damage found."} It locks itself after five minutes in the background.
        </p>
        <div className="mt-4">
          <RecordView r={r} />
        </div>
        {r.attachments.length > 0 && (
          <section className="mt-5">
            <h3 className="label">Files</h3>
            <ul className="mt-1.5 grid gap-1.5">
              {r.attachments.map((a) => (
                <li key={`${a.name}-${a.bytes.length}`} className="flex items-center justify-between rounded-lg bg-panel-2 px-3 py-2 text-sm">
                  <span className="truncate">{a.name}</span>
                  <button className="btn btn-quiet" onClick={() => download(a.name, a.bytes, a.mime)}>Save</button>
                </li>
              ))}
            </ul>
          </section>
        )}
        <div className="mt-6 flex flex-wrap gap-2">
          <button className="btn" onClick={() => navigator.clipboard.writeText(maskedSummary(r))}>Copy a masked summary</button>
          <button className="btn" onClick={() => download("summary-fhir.json", new TextEncoder().encode(JSON.stringify(toFhir(r), null, 2)), "application/fhir+json")}>Save as FHIR</button>
        </div>
        <p className="mt-2 text-[12.5px] text-faint">The FHIR file is not masked. This is a personal record carrier, not a hospital record system and not certified for HIPAA.</p>
      </div>
    );
  }
  return (
    <div>
      <h2 className="text-lg font-bold">Open a record</h2>
      {!p.file ? (
        <div className="mt-3">
          <Drop onFile={p.onFile} label="Choose the vault picture" hint="Or drop it on the stage" compact />
        </div>
      ) : (
        <p className="mt-2 text-sm text-muted">{p.file.name}</p>
      )}
      {p.file && (
        <>
          <div className="seg mt-4" role="tablist" aria-label="Unlock with">
            {([["passphrase", "Passphrase"], ["pin", "Emergency PIN"], ["shares", "Two shares"]] as const).map(([k, l]) => (
              <button key={k} role="tab" aria-selected={p.keyType === k} onClick={() => p.setKeyType(k)}>{l}</button>
            ))}
          </div>
          {p.keyType === "passphrase" && (
            <label className="mt-4 block">
              <span className="label">Passphrase</span>
              <input className="field mt-1" type="password" autoComplete="current-password" value={p.oPass} onChange={(e) => p.setOPass(e.target.value)} />
            </label>
          )}
          {p.keyType === "pin" && (
            <label className="mt-4 block">
              <span className="label">PIN</span>
              <input className="field mono mt-1 w-40" inputMode="numeric" maxLength={6} autoComplete="off" value={p.oPin} onChange={(e) => p.setOPin(e.target.value.replace(/\D/g, ""))} />
            </label>
          )}
          {p.keyType === "shares" && (
            <div className="mt-4 grid gap-3">
              <label className="block">
                <span className="label">First share</span>
                <input className="field mono mt-1" value={p.sA} onChange={(e) => p.setSA(e.target.value)} autoComplete="off" />
              </label>
              <label className="block">
                <span className="label">Second share</span>
                <input className="field mono mt-1" value={p.sB} onChange={(e) => p.setSB(e.target.value)} autoComplete="off" />
              </label>
            </div>
          )}
          <button className="btn btn-primary mt-5 w-full" disabled={!ready} onClick={p.onUnlock}>Open</button>
          <p className="mt-2 text-[12.5px] text-faint">{p.keyType === "pin" ? "The emergency key takes about ten seconds to work out. That is deliberate." : "The key takes a few seconds to work out. That is deliberate."}</p>
        </>
      )}
    </div>
  );
}
