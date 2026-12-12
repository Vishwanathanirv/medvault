import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { emergencyView, emptyRecord, isDicom, looksLikePng, packRecord, passphraseBits, PHANTOMS, pickTier, type PhantomKind, type Raster, type Tier, type VaultRecord } from "@medvault/core";
import { Cancelled, lockEngine, run } from "./engine";
import { drawCard, type Lang } from "./card";
import { rasterFromImage } from "./pixels";
import { Viewer, VIEWS, type View } from "./viewer";
import { Drop, Progress, type Busy } from "./parts";
import { HidePanel } from "./hide";
import { OpenPanel } from "./open";
import type { Opened, Prepared, Sealed } from "./worker";

export type Cover = Prepared & { name: string };
const AUTO_LOCK_MS = 5 * 60 * 1000;
export const baseName = (n: string) => n.replace(/\.[^.]+$/, "").replace(/[^\w-]+/g, "-").slice(0, 40) || "scan";

export function App() {
  const [mode, setMode] = useState<"hide" | "open">("hide");
  const [busy, setBusy] = useState<Busy>(null);
  const cancel = useRef<() => void>(() => {});
  const busyRef = useRef(false);
  const gen = useRef(0);
  const [sizeNote, setSizeNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [help, setHelp] = useState(false);

  // Hide
  const [cover, setCover] = useState<Cover | null>(null);
  const [record, setRecord] = useState<VaultRecord>(emptyRecord());
  const [pass, setPass] = useState("");
  const [emOn, setEmOn] = useState(false);
  const [pin, setPin] = useState("");
  const [emName, setEmName] = useState(true);
  const [shares, setShares] = useState(false);
  const [tier, setTier] = useState<"auto" | Tier>("auto");
  const [need, setNeed] = useState({ full: 0, em: 0 });
  const [sealed, setSealed] = useState<Sealed | null>(null);
  const [view, setView] = useState<View>("scan");
  const [plane, setPlane] = useState(0);
  const [actual, setActual] = useState(false);
  const [cardLang, setCardLang] = useState<Lang>("en");
  const [cardTheme, setCardTheme] = useState<"dark" | "light">("dark");
  const [cardPin, setCardPin] = useState(false);
  const [cardUrl, setCardUrl] = useState<string | null>(null);
  const [keptPin, setKeptPin] = useState("");

  // Open
  const [file, setFile] = useState<{ name: string; bytes: Uint8Array; url: string } | null>(null);
  const [keyType, setKeyType] = useState<"passphrase" | "pin" | "shares">("passphrase");
  const [oPass, setOPass] = useState("");
  const [oPin, setOPin] = useState("");
  const [sA, setSA] = useState("");
  const [sB, setSB] = useState("");
  const [opened, setOpened] = useState<Opened | null>(null);

  const bits = passphraseBits(pass);
  const pinOk = /^\d{6}$/.test(pin);

  useEffect(() => {
    const t = setTimeout(async () => {
      try {
        const f = await packRecord(record);
        let e = 0;
        if (emOn) {
          const v = emergencyView(record);
          if (!emName) v.name = undefined;
          e = (await packRecord(v)).length + 4;
        }
        setNeed({ full: f.length + 4, em: e });
        setSizeNote(null);
      } catch (err) {
        setNeed({ full: Number.MAX_SAFE_INTEGER, em: 0 });
        setSizeNote(err instanceof Error ? err.message : "This record cannot be packed.");
      }
    }, 250);
    return () => clearTimeout(t);
  }, [record, emOn, emName]);

  const chosenTier = useMemo<Tier | null>(() => {
    if (!cover) return null;
    if (tier !== "auto") return tier;
    return pickTier(cover.capacity, need.full, need.em);
  }, [cover, tier, need]);
  const room = cover && chosenTier !== null ? cover.capacity.tiers[chosenTier] : null;
  const fits = !!room && need.full <= room.fullBytes && need.em <= room.emergencyBytes;

  const job = useCallback(async <T,>(start: () => { promise: Promise<T>; cancel: () => void }): Promise<T | undefined> => {
    setError(null);
    const mine = gen.current;
    busyRef.current = true;
    const j = start();
    cancel.current = j.cancel;
    try {
      const out = await j.promise;
      return mine === gen.current ? out : undefined;
    } catch (e) {
      if (!(e instanceof Cancelled) && mine === gen.current) setError(e instanceof Error ? e.message : "Something went wrong.");
      return undefined;
    } finally {
      busyRef.current = false;
      setBusy(null);
    }
  }, []);
  const progress = (stage: string, fraction: number) => setBusy({ stage, fraction });

  const lock = useCallback(() => {
    gen.current++;
    setOpened(null);
    setOPass("");
    setOPin("");
    setSA("");
    setSB("");
    setRecord(emptyRecord());
    setPass("");
    setPin("");
    setKeptPin("");
    setSealed(null);
    setCover(null);
    setCardUrl((old) => {
      if (old) URL.revokeObjectURL(old);
      return null;
    });
    setEmOn(false);
    setShares(false);
    setError(null);
    lockEngine();
    busyRef.current = false;
    setBusy(null);
  }, []);

  const useCover = (c: Prepared | undefined, name: string) => {
    if (!c) return;
    setCover({ ...c, name });
    setSealed(null);
    setView("scan");
    setCardUrl(null);
  };
  const loadScan = async (f: File) => {
    if (busyRef.current) return;
    setError(null);
    setBusy({ stage: "Reading the picture", fraction: 0.1 });
    const head = new Uint8Array(await f.slice(0, 160).arrayBuffer());
    if (looksLikePng(head) || isDicom(head)) {
      const bytes = new Uint8Array(await f.arrayBuffer());
      useCover(await job(() => run<Prepared>({ type: "cover", bytes })), f.name);
    } else {
      let raster: Raster;
      try {
        raster = await rasterFromImage(f);
      } catch (e) {
        setBusy(null);
        setError(e instanceof Error && /larger than/.test(e.message) ? e.message : "This file is not a picture the browser can read.");
        return;
      }
      useCover(await job(() => run<Prepared>({ type: "raster", raster })), f.name);
    }
  };
  const loadPhantom = async (kind: PhantomKind) => {
    if (busyRef.current) return;
    setBusy({ stage: "Drawing the scan", fraction: 0.2 });
    useCover(await job(() => run<Prepared>({ type: "phantom", kind })), PHANTOMS.find((p) => p.kind === kind)!.name);
  };

  const doSeal = async () => {
    if (!cover || chosenTier === null) return;
    setBusy({ stage: "Starting", fraction: 0 });
    const res = await job(() => run<Sealed>({ type: "seal", raster: cover.raster, record, passphrase: pass, pin: emOn ? pin : undefined, emergencyName: emName, shares, tier: tier === "auto" ? undefined : tier }, progress));
    if (res) {
      setSealed(res);
      setView("split");
      setKeptPin(emOn ? pin : "");
      setPass("");
      setPin("");
    }
  };

  const makeCard = useCallback(async () => {
    if (!sealed) return;
    const ev = emergencyView(record);
    if (!emName) ev.name = undefined;
    const blob = await drawCard({ record: ev, lang: cardLang, theme: cardTheme, url: location.origin + "/", pin: cardPin && keptPin ? keptPin : undefined });
    setCardUrl((old) => {
      if (old) URL.revokeObjectURL(old);
      return URL.createObjectURL(blob);
    });
  }, [sealed, record, emName, cardLang, cardTheme, cardPin, keptPin]);
  useEffect(() => {
    if (sealed && emOn) void makeCard();
  }, [sealed, emOn, makeCard]);

  const loadVault = async (f: File) => {
    if (busyRef.current) return;
    lock();
    const bytes = new Uint8Array(await f.arrayBuffer());
    setFile((old) => {
      if (old) URL.revokeObjectURL(old.url);
      return { name: f.name, bytes, url: URL.createObjectURL(new Blob([bytes as BlobPart], { type: "image/png" })) };
    });
    setError(null);
  };
  const unlock = async () => {
    if (!file) return;
    setBusy({ stage: "Starting", fraction: 0 });
    const secret = keyType === "passphrase" ? { passphrase: oPass } : keyType === "pin" ? { pin: oPin } : { shares: [sA, sB] };
    const res = await job(() => run<Opened>({ type: "open", bytes: file.bytes.slice(), layer: keyType === "pin" ? 1 : 0, secret }, progress));
    if (res) {
      setOpened(res);
      setOPass("");
      setOPin("");
      setSA("");
      setSB("");
    }
  };

  // Lock after five minutes in the background.
  useEffect(() => {
    let hiddenAt = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const onChange = () => {
      if (document.hidden) {
        hiddenAt = Date.now();
        timer = setTimeout(lock, AUTO_LOCK_MS);
      } else {
        clearTimeout(timer);
        if (hiddenAt && Date.now() - hiddenAt >= AUTO_LOCK_MS) lock();
        hiddenAt = 0;
      }
    };
    document.addEventListener("visibilitychange", onChange);
    return () => {
      document.removeEventListener("visibilitychange", onChange);
      clearTimeout(timer);
    };
  }, [lock]);

  // Keys, except while typing.
  const views = VIEWS.filter((v) => v.id === "scan" || v.id === "plane" || sealed);
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest("input,textarea,select") || e.metaKey || e.ctrlKey || e.altKey) return;
      const key = e.key.toLowerCase();
      if (e.key === "Escape") return setHelp(false);
      if (help) return void (e.key === "?" && setHelp(false));
      if (e.key === "?") return setHelp(true);
      if (key === "l") return lock();
      if (mode !== "hide" || !cover) return;
      const i = views.findIndex((v) => v.id === view);
      if (key === "j") setView(views[(i + 1) % views.length].id);
      else if (key === "k") setView(views[(i - 1 + views.length) % views.length].id);
      else if (key === "d" && sealed) setView((v) => (v === "diff" ? "split" : "diff"));
      else if (/^[0-7]$/.test(e.key)) {
        setPlane(+e.key);
        setView("plane");
      }
    };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [help, mode, cover, views, view, sealed, lock]);

  const showFile = mode === "open" && file;
  return (
    <div className="flex h-full flex-col">
      <header className="flex min-h-14 shrink-0 flex-wrap items-center justify-between gap-x-3 border-b border-line px-3 sm:px-4">
        <div className="flex items-center gap-3 sm:gap-4">
          <a href="/" className="text-lg font-extrabold tracking-tight">MedVault</a>
          <div className="seg" role="tablist" aria-label="Mode">
            <button role="tab" aria-selected={mode === "hide"} onClick={() => setMode("hide")}>Hide a record</button>
            <button role="tab" aria-selected={mode === "open"} onClick={() => setMode("open")}>Open a record</button>
          </div>
        </div>
        <nav className="flex items-center gap-1 text-sm">
          <button className="btn btn-quiet hidden sm:inline-flex" onClick={() => setHelp(true)}>Keys</button>
          <a className="btn btn-quiet" href="/rigor">Measured</a>
        </nav>
      </header>

      <main className="grid min-h-0 flex-1 lg:grid-cols-[1fr_460px]">
        <section className="relative flex min-h-[46vh] min-w-0 flex-col border-b border-line bg-black lg:border-b-0 lg:border-r" aria-label="Scan">
          {mode === "hide" && cover ? (
            <>
              <div className="flex flex-wrap items-center gap-2 border-b border-line bg-bg px-3 py-2">
                <div className="seg" role="group" aria-label="View">
                  {views.map((v) => (
                    <button key={v.id} aria-pressed={view === v.id} onClick={() => setView(v.id)}>{v.label}</button>
                  ))}
                </div>
                {view === "plane" && (
                  <label className="flex items-center gap-2 text-sm text-muted">
                    Bit {plane}
                    <input type="range" min={0} max={7} value={plane} onChange={(e) => setPlane(+e.target.value)} aria-label="Bit plane" className="accent-[var(--accent)]" />
                  </label>
                )}
                <button className="btn btn-quiet ml-auto" aria-pressed={actual} onClick={() => setActual((a) => !a)}>{actual ? "Fit" : "Actual size"}</button>
              </div>
              <div className="min-h-0 flex-1 p-2">
                <Viewer original={cover.raster} vault={sealed?.stego ?? null} view={view} plane={plane} actual={actual} label={`${cover.name}, ${cover.raster.width} by ${cover.raster.height}`} />
              </div>
              <div className="mono border-t border-line bg-bg px-3 py-1.5 text-[12.5px] text-faint">
                {cover.name} · {cover.raster.width}×{cover.raster.height} · {cover.raster.channels === 1 ? "gray" : "colour"}
              </div>
            </>
          ) : showFile ? (
            <div className="grid h-full place-items-center p-3">
              <img src={file.url} alt={`Picture to open: ${file.name}`} className="max-h-full max-w-full" style={{ imageRendering: "pixelated" }} />
            </div>
          ) : (
            <div className="p-4 lg:p-8">
              {mode === "hide" ? <Drop onFile={loadScan} label="Drop a scan here" hint="PNG, JPEG or DICOM, up to 4096 × 4096" /> : <Drop onFile={loadVault} label="Drop a vault picture here" hint="The PNG you saved from MedVault" />}
            </div>
          )}
        </section>

        <aside className="min-h-0 overflow-y-auto bg-bg px-5 py-5" aria-label="Controls">
          {busy && (
            <div className="mb-4">
              <Progress busy={busy} onCancel={() => cancel.current()} />
            </div>
          )}
          {error && (
            <p role="alert" className="mb-4 rounded-xl border border-coral/50 bg-panel-2 p-3 text-sm text-coral">
              {error}
            </p>
          )}
          {mode === "hide" ? (
            <HidePanel
              cover={cover} onFile={loadScan} onPhantom={loadPhantom}
              record={record} setRecord={setRecord}
              pass={pass} setPass={setPass} bits={bits}
              emOn={emOn} setEmOn={setEmOn} pin={pin} setPin={setPin} pinOk={pinOk} emName={emName} setEmName={setEmName}
              shares={shares} setShares={setShares}
              tier={tier} setTier={setTier} chosenTier={chosenTier} need={need} fits={fits}
              busy={!!busy} onSeal={doSeal}
              sealed={sealed} cardUrl={cardUrl} cardLang={cardLang} setCardLang={setCardLang} cardTheme={cardTheme} setCardTheme={setCardTheme} cardPin={cardPin} setCardPin={setCardPin} hasPin={!!keptPin} sizeNote={sizeNote}
              name={cover ? baseName(cover.name) : "scan"}
            />
          ) : (
            <OpenPanel
              file={file} onFile={loadVault}
              keyType={keyType} setKeyType={setKeyType}
              oPass={oPass} setOPass={setOPass} oPin={oPin} setOPin={setOPin} sA={sA} setSA={setSA} sB={sB} setSB={setSB}
              busy={!!busy} onUnlock={unlock} opened={opened} onLock={lock}
            />
          )}
        </aside>
      </main>

      {help && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-black/70 p-4" role="dialog" aria-modal="true" aria-label="Keyboard shortcuts" onClick={() => setHelp(false)}>
          <div className="w-full max-w-sm rounded-2xl border border-line-2 bg-panel p-5" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-baseline justify-between">
              <h2 className="text-lg font-bold">Keys</h2>
              <button autoFocus className="btn btn-quiet" onClick={() => setHelp(false)}>Close</button>
            </div>
            <dl className="mt-3 grid grid-cols-[3.5rem_1fr] gap-y-2 text-[14.5px]">
              {[["J", "Next view"], ["K", "Previous view"], ["D", "Show or hide the changes"], ["0 to 7", "Show that bit plane"], ["L", "Lock and clear"], ["?", "This list"]].map(([a, b]) => (
                <div key={a} className="contents">
                  <dt className="mono font-bold text-accent">{a}</dt>
                  <dd className="text-muted">{b}</dd>
                </div>
              ))}
            </dl>
          </div>
        </div>
      )}
    </div>
  );
}
