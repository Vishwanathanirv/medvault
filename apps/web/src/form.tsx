import { cloneElement, useId, type ReactElement, type ReactNode } from "react";
import { BLOOD_GROUPS, MAX_ATTACHMENT_BYTES, type Severity, type VaultRecord } from "@medvault/core";
import { kb } from "./pixels";

type Field<T> = { key: keyof T & string; label: string; wide?: boolean; options?: readonly string[] };

function Rows<T extends object>({ title, items, onChange, blank, fields }: { title: string; items: T[]; onChange: (v: T[]) => void; blank: T; fields: Field<T>[] }) {
  return (
    <fieldset className="mt-5">
      <legend className="label">{title}</legend>
      <div className="mt-2 grid gap-2">
        {items.map((it, i) => (
          <div key={i} className="grid grid-cols-[1fr_auto] gap-2">
            <div className="grid gap-2 sm:grid-cols-2">
              {fields.map((f) =>
                f.options ? (
                  <select key={f.key} className="field" aria-label={`${title}: ${f.label}`} value={String((it as Record<string, unknown>)[f.key] ?? "")} onChange={(e) => onChange(items.map((x, j) => (j === i ? { ...x, [f.key]: e.target.value } : x)))}>
                    {f.options.map((o) => (
                      <option key={o}>{o}</option>
                    ))}
                  </select>
                ) : (
                  <input key={f.key} className={`field ${f.wide ? "sm:col-span-2" : ""}`} aria-label={`${title}: ${f.label}`} placeholder={f.label} value={String((it as Record<string, unknown>)[f.key] ?? "")} onChange={(e) => onChange(items.map((x, j) => (j === i ? { ...x, [f.key]: e.target.value } : x)))} />
                ),
              )}
            </div>
            <button className="btn btn-quiet" aria-label={`Remove from ${title}`} onClick={() => onChange(items.filter((_, j) => j !== i))}>
              Remove
            </button>
          </div>
        ))}
        <button className="btn btn-quiet w-fit" onClick={() => onChange([...items, { ...blank }])}>
          Add
        </button>
      </div>
    </fieldset>
  );
}

const Labeled = ({ label, children }: { label: string; children: ReactElement<{ id?: string }> }) => {
  const id = useId();
  return (
    <div>
      <label className="label" htmlFor={id}>
        {label}
      </label>
      <div className="mt-1">{cloneElement(children, { id })}</div>
    </div>
  );
};

export function RecordForm({ value, onChange }: { value: VaultRecord; onChange: (r: VaultRecord) => void }) {
  const set = (p: Partial<VaultRecord>) => onChange({ ...value, ...p });
  return (
    <div>
      <div className="grid gap-3 sm:grid-cols-2">
        <Labeled label="Name">
          <input className="field" value={value.name ?? ""} onChange={(e) => set({ name: e.target.value })} autoComplete="off" />
        </Labeled>
        <Labeled label="Born">
          <input className="field" placeholder="YYYY-MM-DD" value={value.born ?? ""} onChange={(e) => set({ born: e.target.value })} autoComplete="off" />
        </Labeled>
        <Labeled label="Blood group">
          <select className="field" value={value.bloodGroup ?? ""} onChange={(e) => set({ bloodGroup: e.target.value || undefined })}>
            <option value="">Not set</option>
            {BLOOD_GROUPS.map((b) => (
              <option key={b}>{b}</option>
            ))}
          </select>
        </Labeled>
        <Labeled label="Sex">
          <input className="field" value={value.sex ?? ""} onChange={(e) => set({ sex: e.target.value })} autoComplete="off" />
        </Labeled>
      </div>
      <Rows title="Allergies" items={value.allergies} onChange={(allergies) => set({ allergies })} blank={{ substance: "", reaction: "", severity: "mild" as Severity }} fields={[{ key: "substance", label: "Substance" }, { key: "reaction", label: "Reaction" }, { key: "severity", label: "Severity", options: ["mild", "moderate", "severe"] }]} />
      <Rows title="Conditions" items={value.conditions} onChange={(conditions) => set({ conditions })} blank={{ name: "", since: "" }} fields={[{ key: "name", label: "Condition" }, { key: "since", label: "Since (year)" }]} />
      <Rows title="Medications" items={value.medications} onChange={(medications) => set({ medications })} blank={{ name: "", dose: "", schedule: "" }} fields={[{ key: "name", label: "Medicine" }, { key: "dose", label: "Dose" }, { key: "schedule", label: "When", wide: true }]} />
      <Rows title="Vaccinations" items={value.vaccinations} onChange={(vaccinations) => set({ vaccinations })} blank={{ name: "", date: "" }} fields={[{ key: "name", label: "Vaccine" }, { key: "date", label: "Date" }]} />
      <Rows title="Emergency contacts" items={value.contacts} onChange={(contacts) => set({ contacts })} blank={{ name: "", relation: "", phone: "" }} fields={[{ key: "name", label: "Name" }, { key: "relation", label: "Relation" }, { key: "phone", label: "Phone", wide: true }]} />
      <div className="mt-5">
        <label className="label" htmlFor="notes">
          Notes
        </label>
        <textarea id="notes" className="field mt-1 min-h-20" value={value.notes ?? ""} onChange={(e) => set({ notes: e.target.value })} />
      </div>
      <div className="mt-5">
        <div className="label">Files (lab reports, prescriptions)</div>
        <ul className="mt-2 grid gap-1.5">
          {value.attachments.map((a, i) => (
            <li key={i} className="flex items-center justify-between rounded-lg bg-panel-2 px-3 py-2 text-sm">
              <span className="truncate">{a.name}</span>
              <span className="flex items-center gap-2">
                <span className="mono text-faint">{kb(a.bytes.length)}</span>
                <button className="btn btn-quiet" aria-label={`Remove ${a.name}`} onClick={() => set({ attachments: value.attachments.filter((_, j) => j !== i) })}>
                  Remove
                </button>
              </span>
            </li>
          ))}
        </ul>
        <label className="btn mt-2 w-fit cursor-pointer">
          Add a file
          <input
            type="file"
            className="sr-only"
            multiple
            onChange={async (e) => {
              const files = [...(e.target.files ?? [])].filter((f) => f.size <= MAX_ATTACHMENT_BYTES);
              const added = await Promise.all(files.map(async (f) => ({ name: f.name, mime: f.type || "application/octet-stream", bytes: new Uint8Array(await f.arrayBuffer()) })));
              set({ attachments: [...value.attachments, ...added].slice(0, 12) });
              e.target.value = "";
            }}
          />
        </label>
        <p className="mt-1.5 text-[12.5px] text-faint">Up to 8 MB each. Files are compressed before they are locked.</p>
      </div>
    </div>
  );
}

const sev = { severe: "text-coral", moderate: "text-amber", mild: "text-muted" } as const;

export function RecordView({ r }: { r: VaultRecord }) {
  const sec = (title: string, rows: ReactNode[]) =>
    rows.length ? (
      <section className="mt-5">
        <h3 className="label">{title}</h3>
        <ul className="mt-1.5 grid gap-1 text-[15px]">
          {rows.map((x, i) => (
            <li key={i}>{x}</li>
          ))}
        </ul>
      </section>
    ) : null;
  return (
    <div>
      <div className="flex items-end justify-between gap-4">
        <div>
          <div className="text-xl font-bold">{r.name ?? "Unnamed"}</div>
          <div className="mt-0.5 text-sm text-muted">{[r.born, r.sex].filter(Boolean).join(" · ")}</div>
        </div>
        {r.bloodGroup && <div className="mono text-4xl font-bold text-coral" aria-label={`Blood group ${r.bloodGroup}`}>{r.bloodGroup}</div>}
      </div>
      {sec("Allergies", r.allergies.map((a) => <span key={a.substance}><b className={sev[a.severity]}>{a.severity}</b> {a.substance}{a.reaction ? `, ${a.reaction}` : ""}</span>))}
      {sec("Conditions", r.conditions.map((c) => `${c.name}${c.since ? `, since ${c.since}` : ""}`))}
      {sec("Medications", r.medications.map((m) => [m.name, m.dose, m.schedule].filter(Boolean).join(", ")))}
      {sec("Vaccinations", r.vaccinations.map((v) => `${v.name}${v.date ? `, ${v.date}` : ""}`))}
      {sec("Emergency contacts", r.contacts.map((c) => `${c.name}${c.relation ? ` (${c.relation})` : ""}, ${c.phone}`))}
      {r.notes && <section className="mt-5"><h3 className="label">Notes</h3><p className="mt-1.5 whitespace-pre-wrap text-[15px]">{r.notes}</p></section>}
    </div>
  );
}
