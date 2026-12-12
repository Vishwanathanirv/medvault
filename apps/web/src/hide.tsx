import { MIN_FULL_BITS, PHANTOMS, strengthLabel, type PhantomKind, type Tier, type VaultRecord } from "@medvault/core";
import { RecordForm } from "./form";
import { download, kb } from "./pixels";
import { LANGS, type Lang } from "./card";
import { Drop, Gauge } from "./parts";
import type { Cover } from "./app";
import type { Sealed } from "./worker";

export type HideProps = {
  cover: Cover | null; onFile: (f: File) => void; onPhantom: (k: PhantomKind) => void;
  record: VaultRecord; setRecord: (r: VaultRecord) => void;
  pass: string; setPass: (s: string) => void; bits: number;
  emOn: boolean; setEmOn: (b: boolean) => void; pin: string; setPin: (s: string) => void; pinOk: boolean; emName: boolean; setEmName: (b: boolean) => void;
  shares: boolean; setShares: (b: boolean) => void;
  tier: "auto" | Tier; setTier: (t: "auto" | Tier) => void; chosenTier: Tier | null; need: { full: number; em: number }; fits: boolean;
  busy: boolean; onSeal: () => void;
  sealed: Sealed | null; cardUrl: string | null; cardLang: Lang; setCardLang: (l: Lang) => void; cardTheme: "dark" | "light"; setCardTheme: (t: "dark" | "light") => void; cardPin: boolean; setCardPin: (b: boolean) => void; hasPin: boolean;
  name: string; sizeNote: string | null;
};

export function HidePanel(p: HideProps) {
  const label = strengthLabel(p.bits);
  const strong = p.bits >= MIN_FULL_BITS;
  const room = p.cover && p.chosenTier !== null ? p.cover.capacity.tiers[p.chosenTier] : null;
  const canSeal = !!p.cover && strong && p.fits && (!p.emOn || p.pinOk) && !p.busy;
  const n = p.cover?.note;
  return (
    <div>
      <h2 className="text-lg font-bold">1. Scan</h2>
      {p.cover ? (
        <div className="mt-2 text-sm text-muted">
          <p>
            <span className="text-ink">{p.cover.name}</span>. {Math.round(p.cover.capacity.share * 100)}% of its samples are textured enough to carry a bit.
          </p>
          {n && "removed" in n && (
            <p className="mt-1">
              DICOM {n.modality}. Header fields not carried into the picture: {n.removed.length ? n.removed.join(", ") : "none found"}.{n.reduced ? " Pixel depth reduced to 8 bits." : ""}
            </p>
          )}
          {n && "depthReduced" in n && (n.depthReduced || n.alphaDropped || n.stripped.length > 0) && (
            <p className="mt-1">
              {[n.depthReduced && "16-bit values reduced to 8-bit", n.alphaDropped && "transparency removed", n.stripped.length > 0 && `metadata chunks dropped (${n.stripped.join(", ")})`].filter(Boolean).join("; ")}.
            </p>
          )}
        </div>
      ) : (
        <div className="mt-2">
          <Drop onFile={p.onFile} label="Choose a scan" hint="Or drop it on the stage" compact />
        </div>
      )}
      <div className="mt-3 flex flex-wrap gap-2">
        {PHANTOMS.map((s) => (
          <button key={s.kind} className="btn" onClick={() => p.onPhantom(s.kind)} disabled={p.busy}>
            {s.name}
          </button>
        ))}
      </div>
      <p className="mt-1.5 text-[12.5px] text-faint">Drawn by code. They are not anyone's scan.</p>

      {p.cover && (
        <>
          <h2 className="mt-8 text-lg font-bold">2. Record</h2>
          <div className="mt-3">
            <RecordForm value={p.record} onChange={p.setRecord} />
          </div>

          <h2 className="mt-8 text-lg font-bold">3. Locks</h2>
          <label className="mt-3 block">
            <span className="label">Passphrase</span>
            <input className="field mt-1" type="password" autoComplete="new-password" value={p.pass} onChange={(e) => p.setPass(e.target.value)} aria-describedby="strength" />
          </label>
          <div id="strength" className="mt-2">
            <div className="meter">
              <i style={{ width: `${Math.min(100, (p.bits / 80) * 100)}%`, background: strong ? "var(--accent)" : "var(--amber)" }} />
            </div>
            <p className="mt-1 text-[12.5px] text-muted">
              {p.pass ? `${label}, about ${Math.round(p.bits)} bits (an estimate).` : "Use several unrelated words."} {strong ? "" : `Needs about ${MIN_FULL_BITS} bits.`}
            </p>
          </div>

          <label className="mt-5 flex items-start gap-2.5">
            <input type="checkbox" aria-label="Emergency layer" className="mt-1 accent-[var(--accent)]" checked={p.emOn} onChange={(e) => p.setEmOn(e.target.checked)} />
            <span>
              <b>Emergency layer</b>
              <span className="block text-sm text-muted">A 6-digit PIN opens blood group, severe allergies and contacts only.</span>
            </span>
          </label>
          {p.emOn && (
            <div className="ml-6 mt-2">
              <p className="rounded-lg border border-coral/40 p-2.5 text-[13px] text-muted">
                <b className="text-coral">Read this.</b> A 6-digit PIN is for a quick ambulance look-up of blood group and allergies. Never put sensitive diagnoses in the emergency layer: a short PIN can be guessed if the file is stolen.
              </p>
              <label className="mt-2 block">
                <span className="label">PIN</span>
                <input className="field mono mt-1 w-40" inputMode="numeric" maxLength={6} autoComplete="off" value={p.pin} onChange={(e) => p.setPin(e.target.value.replace(/\D/g, ""))} />
              </label>
              <label className="mt-2 flex items-center gap-2 text-sm">
                <input type="checkbox" className="accent-[var(--accent)]" checked={p.emName} onChange={(e) => p.setEmName(e.target.checked)} /> Include my name
              </label>
            </div>
          )}
          <label className="mt-4 flex items-start gap-2.5">
            <input type="checkbox" aria-label="Recovery shares" className="mt-1 accent-[var(--accent)]" checked={p.shares} onChange={(e) => p.setShares(e.target.checked)} />
            <span>
              <b>Recovery shares</b>
              <span className="block text-sm text-muted">Three codes. Any two open the vault with no passphrase.</span>
            </span>
          </label>

          <h2 className="mt-8 text-lg font-bold">4. Setting</h2>
          <div className="mt-2 grid gap-1.5" role="radiogroup" aria-label="Setting">
            {(["auto", 0, 1, 2, 3] as const).map((t) => {
              const info = t === "auto" ? null : p.cover!.capacity.tiers[t];
              const active = p.tier === t;
              return (
                <button key={String(t)} role="radio" aria-checked={active} onClick={() => p.setTier(t)} className={`flex items-center justify-between rounded-lg border px-3 py-2 text-left text-sm ${active ? "border-accent bg-panel-2" : "border-line"}`}>
                  <span>{t === "auto" ? "Automatic: the quietest that fits" : `Setting ${t + 1}`}</span>
                  <span className="mono text-faint">{info ? `${kb(info.fullBytes)} full · ${kb(info.emergencyBytes)} emergency` : p.chosenTier !== null ? `uses ${p.chosenTier + 1}` : "does not fit"}</span>
                </button>
              );
            })}
          </div>
          <div className="mt-3">
            <div className="flex justify-between text-sm">
              <span>Record</span>
              <span className="mono">{kb(p.need.full)} of {room ? kb(room.fullBytes) : "0 B"}</span>
            </div>
            <div className="meter mt-1">
              <i style={{ width: `${room ? Math.min(100, (p.need.full / Math.max(1, room.fullBytes)) * 100) : 100}%`, background: p.fits ? "var(--accent)" : "var(--coral)" }} />
            </div>
            {p.emOn && <p className="mt-1 text-[12.5px] text-muted">Emergency layer: {kb(p.need.em)} of {room ? kb(room.emergencyBytes) : "0 B"}</p>}
            {p.sizeNote && <p className="mt-1 text-[13px] text-coral">{p.sizeNote}</p>}
            {!p.fits && !p.sizeNote && <p className="mt-1 text-[13px] text-coral">This does not fit. Remove a file, use a larger scan, or pick a busier setting.</p>}
          </div>

          <button className="btn btn-primary mt-6 w-full" disabled={!canSeal} onClick={p.onSeal}>
            Lock the record into the scan
          </button>
          <p className="mt-2 text-[12.5px] text-faint">Nothing leaves this page. The key takes a few seconds to work out, on purpose.</p>
        </>
      )}

      {p.sealed && <Result {...p} sealed={p.sealed} />}
    </div>
  );
}

function Result(p: HideProps & { sealed: Sealed }) {
  const q = p.sealed.quality;
  const total = p.cover!.raster.data.length;
  const rise = q.rsStego - q.rsCover;
  return (
    <section className="mt-10 border-t border-line pt-6" aria-label="Result">
      <h2 className="text-lg font-bold">Done</h2>
      <p className="mt-1 text-sm text-muted">
        Setting {p.sealed.tier + 1}. {p.sealed.changed.toLocaleString()} of {total.toLocaleString()} samples changed by one level ({((p.sealed.changed / total) * 100).toFixed(1)}%).
      </p>
      <div className="mt-3 grid grid-cols-2 gap-2">
        <Gauge label="PSNR" value={`${q.psnr.toFixed(1)} dB`} target="52 dB" ok={q.psnr > 52} />
        <Gauge label="SSIM" value={q.ssim.toFixed(4)} target="0.999" ok={q.ssim > 0.999} />
        <Gauge label="Pair test" value={q.chiP < 0.001 ? "p < 0.001" : `p ${q.chiP.toFixed(3)}`} target="no more evened out than the scan" ok={!(q.chiP > 0.05 && q.chiP > q.chiPCover + 0.05)} note={`Scan alone: p ${q.chiPCover < 0.001 ? "< 0.001" : q.chiPCover.toFixed(3)}. This test only catches plain low-bit writes in order, so a pass here is not a sign of stealth.`} />
        <Gauge label="RS estimate" value={q.rsStego.toFixed(3)} target="our own limit: a rise of 0.1" ok={rise <= 0.1} note={`Scan alone: ${q.rsCover.toFixed(3)}`} />
      </div>
      {(q.psnr <= 52 || q.ssim <= 0.999 || rise > 0.1) && <p className="mt-2 text-[13px] text-amber">A quieter setting or a larger scan lowers these. They are measured on this picture, not promised. A detector may still find it.</p>}
      <button className="btn btn-primary mt-4 w-full" onClick={() => download(`${p.name}-vault.png`, p.sealed.png, "image/png")}>
        Download the vault picture ({kb(p.sealed.png.length)})
      </button>
      <p className="mt-2 rounded-lg border border-amber/40 p-2.5 text-[13px] text-muted">
        <b className="text-amber">Send it as a document or file</b>, not as a photo, and keep a copy: if the file is lost the record is gone. Chat apps and social media recompress photos, and that erases the record. Printing and re-scanning erases it too.
      </p>

      {p.sealed.shares && (
        <div className="mt-5">
          <h3 className="label">Recovery shares</h3>
          <p className="mt-1 text-[13px] text-muted">Any two open the vault. Give them to different people. They are shown once.</p>
          <ul className="mt-2 grid gap-1.5">
            {p.sealed.shares.map((s, i) => (
              <li key={s} className="flex items-center justify-between gap-2 rounded-lg bg-panel-2 px-3 py-2">
                <span className="mono break-all text-[12.5px]">{i + 1}. {s}</span>
                <button className="btn btn-quiet" onClick={() => navigator.clipboard.writeText(s)}>Copy</button>
              </li>
            ))}
          </ul>
        </div>
      )}

      {p.emOn && (
        <div className="mt-5">
          <h3 className="label">Wallet card</h3>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <div className="seg" role="group" aria-label="Card language">
              {LANGS.map((l) => (
                <button key={l.id} aria-pressed={p.cardLang === l.id} onClick={() => p.setCardLang(l.id)}>{l.name}</button>
              ))}
            </div>
            <div className="seg" role="group" aria-label="Card theme">
              {(["dark", "light"] as const).map((t) => (
                <button key={t} aria-pressed={p.cardTheme === t} onClick={() => p.setCardTheme(t)}>{t === "dark" ? "Dark" : "Light"}</button>
              ))}
            </div>
          </div>
          <label className="mt-2 flex items-center gap-2 text-sm">
            <input type="checkbox" className="accent-[var(--accent)]" checked={p.cardPin} disabled={!p.hasPin} onChange={(e) => p.setCardPin(e.target.checked)} /> Print the PIN on the card
          </label>
          {p.cardPin && <p className="mt-1 text-[12.5px] text-amber">Anyone who finds the card and the file can open the emergency layer.</p>}
          {p.cardUrl && <img src={p.cardUrl} alt="Emergency wallet card preview" className="mt-3 w-full rounded-xl border border-line" />}
          {p.cardUrl && (
            <a className="btn mt-2" href={p.cardUrl} download={`${p.name}-card.png`}>
              Download the card
            </a>
          )}
          <p className="mt-1 text-[12.5px] text-faint">The card never holds your passphrase. Its code leads to this page and carries no record.</p>
        </div>
      )}
    </section>
  );
}
