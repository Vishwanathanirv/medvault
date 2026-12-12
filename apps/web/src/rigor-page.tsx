import { useEffect, useState, type ReactNode } from "react";

type Q = { scan: string; setting: number; changedShare: number; psnr: number; ssim: number; chiP: number; chiPCover: number; chiPControl: number; pairTestSamples: number; rs: number; rsCover: number; rsControl: number; pngBytes: number };
type R = {
  generated: string;
  node: string;
  capacity: { scan: string; width: number; height: number; usableShare: number; tiers: { setting: number; fullBytes: number; emergencyBytes: number }[] }[];
  quality: Q[];
  headerCheck: { vaultsFlagged: number; vaults: number; scansFlagged: number; scans: number };
  roundTrip: { runs: number; fullRecovered: number; emergencyOnlyEmergencyFields: number; largestChangeToAnySample: number };
  speed: { fullKeyMs: number; emergencyKeyMs: number; argonProfiles: { full: string; emergency: string }; runs: { scan: string; pixels: number; embedMs: number; pngWriteMs: number; pngReadMs: number; extractMs: number }[] };
  payloadCurve: { scan: string; note: string; rows: { attachmentKB: number; packedBytes: number; setting: number | null }[] };
  hostile: { name: string; bytes: number; rejected: boolean; ms: number; why: string }[];
  wrongSecret: { rejectedWithTestKey: boolean; scanWithNoRecordRejected: boolean };
  damage: { kind: string; setting: number; noiseShare: number; trials: number; recovered: number }[];
  lossy: { jpegQuality: number; recovered: boolean; changedShare: number }[];
  passphrases: { text: string; bits: number }[];
};

const p = (x: number, d = 1) => `${(x * 100).toFixed(d)}%`;
const pv = (x: number) => (x < 0.001 ? "< 0.001" : x.toFixed(3));
const kb = (n: number) => (n >= 1024 ? `${(n / 1024).toFixed(1)} KB` : `${n} B`);

function Sec({ title, children, note }: { title: string; children: ReactNode; note?: ReactNode }) {
  return (
    <section className="mt-12">
      <h2 className="text-xl font-bold">{title}</h2>
      {note && <p className="mt-1 max-w-2xl text-[14.5px] text-muted">{note}</p>}
      <div className="mt-4 overflow-x-auto">{children}</div>
    </section>
  );
}
const Table = ({ head, rows }: { head: string[]; rows: ReactNode[][] }) => (
  <table className="mono w-full min-w-[34rem] border-collapse text-[13px]">
    <thead>
      <tr className="text-left text-faint">
        {head.map((h) => (
          <th key={h} className="border-b border-line px-2 py-2 font-medium">{h}</th>
        ))}
      </tr>
    </thead>
    <tbody>
      {rows.map((r, i) => (
        <tr key={i}>
          {r.map((c, j) => (
            <td key={j} className="border-b border-line/60 px-2 py-1.5">{c}</td>
          ))}
        </tr>
      ))}
    </tbody>
  </table>
);

export function RigorPage() {
  const [r, setR] = useState<R | null>(null);
  const [err, setErr] = useState(false);
  useEffect(() => {
    fetch("/rigor.json", { cache: "no-store" }).then((x) => (x.ok ? x.json() : Promise.reject())).then(setR).catch(() => setErr(true));
  }, []);
  document.title = "MedVault · Measured";
  if (err) return <div className="p-8">The measurements could not be loaded.</div>;
  if (!r) return <div className="p-8 text-muted">Loading</div>;

  const guessDays = (r.speed.emergencyKeyMs * 1_000_000) / 1000 / 86400;
  const damage = (kind: string, setting: number) => r.damage.filter((d) => d.kind === kind && d.setting === setting);
  return (
    <div className="mx-auto max-w-4xl px-5 py-8 pb-24">
      <a href="/" className="text-sm text-muted hover:text-ink">Back to MedVault</a>
      <h1 className="mt-3 text-3xl font-extrabold tracking-tight">Measured</h1>
      <p className="mt-2 max-w-2xl text-[15px] text-muted">
        Every figure here was written by one run of <span className="mono">npm run rigor</span> on {r.generated} (Node {r.node}). The scans are three pictures drawn by code. No real patient scan was used, so none of this says how it behaves on a real one. Quality figures use a cheap key setting, since the key does not touch pixels. Key timings use the real settings.
      </p>

      <Sec title="Round trip" note="Each scan at each setting: the record is hidden, saved as a PNG, read back, and opened.">
        <Table
          head={["Runs", "Full record recovered", "Emergency layer showed only emergency fields", "Largest change to any sample"]}
          rows={[[r.roundTrip.runs, `${r.roundTrip.fullRecovered} of ${r.roundTrip.runs}`, `${r.roundTrip.emergencyOnlyEmergencyFields} of ${r.roundTrip.runs}`, `${r.roundTrip.largestChangeToAnySample} level`]]}
        />
      </Sec>

      <Sec title="Picture quality" note="PSNR above 52 dB and SSIM above 0.999 are the targets. The quietest setting meets both on all three scans. Busier settings trade quality for room.">
        <Table
          head={["Scan", "Setting", "Samples changed", "PSNR", "SSIM", "Both targets met", "Saved PNG"]}
          rows={r.quality.map((q) => [q.scan, q.setting, p(q.changedShare), `${q.psnr.toFixed(1)} dB`, q.ssim.toFixed(4), q.psnr > 52 && q.ssim > 0.999 ? "yes" : "no", kb(q.pngBytes)])}
        />
      </Sec>

      <Sec
        title="Can a detector tell?"
        note="Two standard tests. The pair test (chi-square) catches plain low-bit replacement written in order. The RS estimate guesses how many samples carry hidden bits. It is not zero here: a hidden record is detectable by RS at the busier settings, and the quietest setting is the one to prefer."
      >
        <Table
          head={["Scan", "Setting", "Pair test, scan alone", "Pair test, vault", "Pair test, plain sequential write", "RS, scan alone", "RS, vault", "RS, plain write"]}
          rows={r.quality.map((q) => [q.scan, q.setting, pv(q.chiPCover), pv(q.chiP), pv(q.chiPControl), q.rsCover.toFixed(3), q.rs.toFixed(3), q.rsControl.toFixed(3)])}
        />
        <p className="mt-3 max-w-2xl text-[13.5px] text-faint">
          A p near 1 means the test thinks the pairs were evened out. The plain write reads near 1 and the vault reads like the scan. The Brain scan has an RS reading of {r.quality.find((q) => q.scan.startsWith("Brain"))?.rsCover.toFixed(2)} before anything is hidden, so RS is unreliable on it.
        </p>
      </Sec>

      <Sec title="Room" note="Bytes the locked record may take, by setting. A larger or busier scan holds more.">
        <Table head={["Scan", "Size", "Usable samples", "Setting 1", "Setting 2", "Setting 3", "Setting 4"]} rows={r.capacity.map((c) => [c.scan, `${c.width}×${c.height}`, p(c.usableShare, 0), ...c.tiers.map((t) => `${kb(t.fullBytes)} / ${kb(t.emergencyBytes)}`)])} />
        <p className="mt-2 text-[13.5px] text-faint">Each cell: full vault / emergency layer.</p>
        <h3 className="mt-6 text-base font-bold">Record size against the setting it needs</h3>
        <p className="mt-1 text-[13.5px] text-muted">{r.payloadCurve.scan}. {r.payloadCurve.note}</p>
        <div className="mt-2">
          <Table head={["Attached file", "Packed record", "Setting used"]} rows={r.payloadCurve.rows.map((x) => [`${x.attachmentKB} KB`, kb(x.packedBytes), x.setting ?? "does not fit"])} />
        </div>
      </Sec>

      <Sec title="Speed" note={`The key is slow on purpose. The full-vault key (${r.speed.argonProfiles.full}) took ${(r.speed.fullKeyMs / 1000).toFixed(1)} s and the emergency key (${r.speed.argonProfiles.emergency}) took ${(r.speed.emergencyKeyMs / 1000).toFixed(1)} s, in plain JavaScript. A wrong passphrase costs the same time before it is refused.`}>
        <Table
          head={["Scan", "Pixels", "Hide", "Write PNG", "Read PNG", "Extract"]}
          rows={r.speed.runs.map((s) => [s.scan, s.pixels.toLocaleString(), `${s.embedMs} ms`, `${s.pngWriteMs} ms`, `${s.pngReadMs} ms`, `${s.extractMs} ms`])}
        />
      </Sec>

      <Sec title="Bad files" note="Refused before any key work, so they cost milliseconds, not seconds.">
        <Table head={["File", "Size", "Refused", "Time", "Why"]} rows={r.hostile.map((h) => [h.name, kb(h.bytes), h.rejected ? "yes" : "NO", `${h.ms} ms`, h.why])} />
      </Sec>

      <Sec
        title="Damage"
        note="Random noise on a share of all samples, four tries each, then opened. Flipping only the lowest bit is repaired by the error correction. Moving samples up or down a level is not: it changes which samples carry data, and the record is lost."
      >
        {(["lowest bit flipped", "up or down one level"] as const).map((k) =>
          [1, 3].map((s) => (
            <div key={`${k}${s}`} className="mb-4">
              <h3 className="text-sm font-semibold text-muted">{k}, setting {s}</h3>
              <Table head={["Noise on samples", "Recovered"]} rows={damage(k, s).map((d) => [p(d.noiseShare, 2), `${d.recovered} of ${d.trials}`])} />
            </div>
          )),
        )}
      </Sec>

      <Sec title="Recompression" note="The vault picture at setting 1, saved as a JPEG and then opened. No quality level kept the record.">
        <Table head={["JPEG quality", "Samples changed", "Record recovered"]} rows={r.lossy.map((l) => [l.jpegQuality, p(l.changedShare, 0), l.recovered ? "yes" : "no"])} />
      </Sec>

      <Sec title="Passphrase estimate" note="A rough guide built from runs of letters, common words and patterns. It is a heuristic, not a proof. The full vault needs about 50 bits.">
        <Table head={["Passphrase", "Bits"]} rows={r.passphrases.map((x) => [x.text, x.bits])} />
      </Sec>

      <Sec title="Limits">
        <ol className="grid max-w-2xl list-decimal gap-3 pl-5 text-[14.5px] text-muted">
          <li><b className="text-ink">Photos sent through chat apps are lost.</b> Checked: JPEG at every quality above removed the record. Send the PNG as a document.</li>
          <li><b className="text-ink">Any change of a sample's value is lost.</b> Checked: noise that moves samples one level broke every try, even at 0.05%. Only flipped low bits are repaired.</li>
          <li><b className="text-ink">Printing and scanning again loses it.</b> Stated, not measured.</li>
          <li><b className="text-ink">Anyone who knows the format can tell a vault is there, without a key.</b> Checked: a keyless test on the first block flagged {r.headerCheck.vaultsFlagged} of {r.headerCheck.vaults} vaults and {r.headerCheck.scansFlagged} of {r.headerCheck.scans} plain scans. The content stays locked. The existence does not.</li>
          <li><b className="text-ink">A detector may notice at busier settings.</b> Checked: the RS estimate rises with the setting. Use the quietest setting that fits.</li>
          <li><b className="text-ink">The 6-digit PIN can be guessed.</b> There are 1,000,000 PINs. At the {(r.speed.emergencyKeyMs / 1000).toFixed(1)} s measured here that is about {Math.round(guessDays)} days on one core of this code. Faster software and many machines cut that. Keep only blood group, severe allergies and contacts in that layer.</li>
          <li><b className="text-ink">Only drawn scans were measured.</b> Stated. Real scans differ.</li>
          <li><b className="text-ink">A personal record carrier.</b> It is not a hospital record system and not certified for HIPAA. The file holds your data, so anyone with the file and your passphrase has it.</li>
        </ol>
      </Sec>
    </div>
  );
}
