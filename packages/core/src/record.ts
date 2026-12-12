import { deflate, inflate } from "./zip";

/** A person's health summary. Each part maps to a FHIR R4 Patient Summary resource (see `toFhir`). */
export type Severity = "mild" | "moderate" | "severe";
export type Attachment = { name: string; mime: string; bytes: Uint8Array };
export type VaultRecord = {
  name?: string;
  born?: string;
  sex?: string;
  bloodGroup?: string;
  allergies: { substance: string; reaction?: string; severity: Severity }[];
  conditions: { name: string; since?: string }[];
  medications: { name: string; dose?: string; schedule?: string }[];
  vaccinations: { name: string; date?: string }[];
  contacts: { name: string; relation?: string; phone: string }[];
  notes?: string;
  attachments: Attachment[];
};

export const BLOOD_GROUPS = ["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"] as const;
export const MAX_ATTACHMENT_BYTES = 8 * 1024 * 1024;
export const MAX_UNPACKED = 16 * 1024 * 1024;
const LIM = { text: 200, notes: 4000, list: 100, files: 12, phone: 32 };

export const emptyRecord = (): VaultRecord => ({ allergies: [], conditions: [], medications: [], vaccinations: [], contacts: [], attachments: [] });

const txt = (v: unknown, max = LIM.text) => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : undefined);
const arr = (v: unknown): Record<string, unknown>[] => (Array.isArray(v) ? v.slice(0, LIM.list).filter((x): x is Record<string, unknown> => !!x && typeof x === "object") : []);

/** Rebuilds a record from anything, keeping only known fields at sane sizes. */
export function cleanRecord(x: unknown): VaultRecord {
  const o = (x && typeof x === "object" ? x : {}) as Record<string, unknown>;
  const r = emptyRecord();
  r.name = txt(o.name);
  r.born = txt(o.born, 10);
  r.sex = txt(o.sex, 20);
  const bg = txt(o.bloodGroup, 3);
  r.bloodGroup = bg && (BLOOD_GROUPS as readonly string[]).includes(bg) ? bg : undefined;
  r.allergies = arr(o.allergies).flatMap((a) => {
    const substance = txt(a.substance);
    return substance ? [{ substance, reaction: txt(a.reaction), severity: a.severity === "severe" || a.severity === "moderate" ? (a.severity as Severity) : ("mild" as Severity) }] : [];
  });
  r.conditions = arr(o.conditions).flatMap((a) => (txt(a.name) ? [{ name: txt(a.name)!, since: txt(a.since, 10) }] : []));
  r.medications = arr(o.medications).flatMap((a) => (txt(a.name) ? [{ name: txt(a.name)!, dose: txt(a.dose, 60), schedule: txt(a.schedule, 60) }] : []));
  r.vaccinations = arr(o.vaccinations).flatMap((a) => (txt(a.name) ? [{ name: txt(a.name)!, date: txt(a.date, 10) }] : []));
  r.contacts = arr(o.contacts).flatMap((a) => (txt(a.name) && txt(a.phone, LIM.phone) ? [{ name: txt(a.name)!, relation: txt(a.relation, 40), phone: txt(a.phone, LIM.phone)! }] : []));
  r.notes = txt(o.notes, LIM.notes);
  r.attachments = (Array.isArray(o.attachments) ? o.attachments : [])
    .slice(0, LIM.files)
    .flatMap((a) => {
      const f = a as Partial<Attachment>;
      return f && typeof f.name === "string" && f.bytes instanceof Uint8Array && f.bytes.length <= MAX_ATTACHMENT_BYTES ? [{ name: f.name.slice(0, 120), mime: (txt(f.mime, 80) ?? "application/octet-stream"), bytes: f.bytes }] : [];
    });
  return r;
}

/** What an ambulance crew needs and nothing more: blood group, severe allergies, a name and the contacts. */
export function emergencyView(r: VaultRecord): VaultRecord {
  const e = emptyRecord();
  e.name = r.name;
  e.bloodGroup = r.bloodGroup;
  e.allergies = r.allergies.filter((a) => a.severity === "severe");
  e.contacts = r.contacts.slice(0, 3);
  return e;
}

const te = new TextEncoder();
const td = new TextDecoder("utf-8", { fatal: true });

/** JSON for the text parts, then each file's bytes as they are, all deflated together. */
export async function packRecord(r: VaultRecord): Promise<Uint8Array> {
  const { attachments, ...rest } = cleanRecord(r);
  const json = te.encode(JSON.stringify(rest));
  const metas = attachments.map((a) => ({ n: te.encode(a.name), m: te.encode(a.mime), b: a.bytes }));
  let size = 4 + json.length + 4;
  for (const a of metas) size += 2 + a.n.length + 2 + a.m.length + 4 + a.b.length;
  if (size > MAX_UNPACKED) throw new RecordError("The record and its files add up to more than 16 MB before compression, which cannot be opened again. Remove a file.");
  const out = new Uint8Array(size);
  const dv = new DataView(out.buffer);
  let at = 0;
  dv.setUint32(at, json.length);
  at += 4;
  out.set(json, at);
  at += json.length;
  dv.setUint32(at, metas.length);
  at += 4;
  for (const a of metas) {
    dv.setUint16(at, a.n.length);
    out.set(a.n, (at += 2));
    at += a.n.length;
    dv.setUint16(at, a.m.length);
    out.set(a.m, (at += 2));
    at += a.m.length;
    dv.setUint32(at, a.b.length);
    out.set(a.b, (at += 4));
    at += a.b.length;
  }
  return deflate(out);
}

export class RecordError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "RecordError";
  }
}

export async function unpackRecord(packed: Uint8Array): Promise<VaultRecord> {
  const raw = await inflate(packed, MAX_UNPACKED);
  const dv = new DataView(raw.buffer, raw.byteOffset, raw.byteLength);
  const need = (at: number, n: number) => {
    if (at + n > raw.length) throw new RecordError("The record inside is damaged.");
  };
  let at = 0;
  need(at, 4);
  const jl = dv.getUint32(at);
  at += 4;
  need(at, jl);
  let base: unknown;
  try {
    base = JSON.parse(td.decode(raw.subarray(at, at + jl)));
  } catch {
    throw new RecordError("The record inside is damaged.");
  }
  at += jl;
  need(at, 4);
  const count = dv.getUint32(at);
  at += 4;
  if (count > LIM.files) throw new RecordError("The record inside is damaged.");
  const attachments: Attachment[] = [];
  for (let i = 0; i < count; i++) {
    need(at, 2);
    const nl = dv.getUint16(at);
    at += 2;
    need(at, nl);
    const name = td.decode(raw.subarray(at, at + nl));
    at += nl;
    need(at, 2);
    const ml = dv.getUint16(at);
    at += 2;
    need(at, ml);
    const mime = td.decode(raw.subarray(at, at + ml));
    at += ml;
    need(at, 4);
    const bl = dv.getUint32(at);
    at += 4;
    need(at, bl);
    attachments.push({ name, mime, bytes: raw.slice(at, at + bl) });
    at += bl;
  }
  return cleanRecord({ ...(base as object), attachments });
}

/** A FHIR R4 collection of the Patient Summary resources, for import into other health software. Attachments are listed by name only. */
export function toFhir(r: VaultRecord): object {
  const entry = (resource: object) => ({ resource });
  const patient = {
    resourceType: "Patient",
    id: "patient",
    ...(r.name ? { name: [{ text: r.name }] } : {}),
    ...(r.born ? { birthDate: r.born } : {}),
    ...(r.sex ? { gender: ({ male: "male", m: "male", female: "female", f: "female", other: "other" } as Record<string, string>)[r.sex.trim().toLowerCase()] ?? "unknown" } : {}),
    contact: r.contacts.map((c) => ({ ...(c.relation ? { relationship: [{ text: c.relation }] } : {}), name: { text: c.name }, telecom: [{ system: "phone", value: c.phone }] })),
  };
  return {
    resourceType: "Bundle",
    type: "collection",
    entry: [
      entry(patient),
      ...(r.bloodGroup
        ? [entry({ resourceType: "Observation", status: "final", code: { coding: [{ system: "http://loinc.org", code: "883-9", display: "ABO and Rh group [Type] in Blood" }] }, subject: { reference: "Patient/patient" }, valueCodeableConcept: { text: r.bloodGroup } })]
        : []),
      ...r.allergies.map((a) => entry({ resourceType: "AllergyIntolerance", patient: { reference: "Patient/patient" }, code: { text: a.substance }, criticality: a.severity === "severe" ? "high" : "low", ...(a.reaction ? { reaction: [{ manifestation: [{ text: a.reaction }], severity: a.severity }] } : {}) })),
      ...r.conditions.map((c) => entry({ resourceType: "Condition", subject: { reference: "Patient/patient" }, code: { text: c.name }, ...(c.since ? { onsetDateTime: c.since } : {}) })),
      ...r.medications.map((m) => entry({ resourceType: "MedicationStatement", status: "active", subject: { reference: "Patient/patient" }, medicationCodeableConcept: { text: m.name }, dosage: [{ text: [m.dose, m.schedule].filter(Boolean).join(", ") }] })),
      ...r.vaccinations.map((v) => entry({ resourceType: "Immunization", status: "completed", patient: { reference: "Patient/patient" }, vaccineCode: { text: v.name }, ...(v.date ? { occurrenceDateTime: v.date } : {}) })),
      ...r.attachments.map((a) => entry({ resourceType: "DocumentReference", status: "current", subject: { reference: "Patient/patient" }, description: a.name, content: [{ attachment: { contentType: a.mime, title: a.name, size: a.bytes.length } }] })),
    ],
  };
}
