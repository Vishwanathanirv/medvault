import type { VaultRecord } from "@medvault/core";

const initials = (n: string) => n.split(/\s+/).filter(Boolean).map((p) => `${p[0].toUpperCase()}.`).join(" ");
const maskPhone = (p: string) => `${"•".repeat(Math.max(0, p.replace(/\D/g, "").length - 2))}${p.replace(/\D/g, "").slice(-2)}`;

/** A text summary that is safer to paste into a chat or an email: names shortened to initials, phone numbers hidden except the last two digits. Attachments are listed by name only. */
export function maskedSummary(r: VaultRecord): string {
  const l: string[] = ["# Health summary (masked)", ""];
  if (r.name) l.push(`Name: ${initials(r.name)}`);
  if (r.born) l.push(`Born: ${r.born.slice(0, 4)}`);
  if (r.bloodGroup) l.push(`Blood group: ${r.bloodGroup}`);
  const sec = (title: string, rows: string[]) => rows.length && l.push("", `## ${title}`, ...rows.map((x) => `- ${x}`));
  sec("Allergies", r.allergies.map((a) => `${a.substance}${a.reaction ? `, ${a.reaction}` : ""} (${a.severity})`));
  sec("Conditions", r.conditions.map((c) => `${c.name}${c.since ? `, since ${c.since}` : ""}`));
  sec("Medications", r.medications.map((m) => [m.name, m.dose, m.schedule].filter(Boolean).join(", ")));
  sec("Vaccinations", r.vaccinations.map((v) => `${v.name}${v.date ? `, ${v.date}` : ""}`));
  sec("Emergency contacts", r.contacts.map((c) => `${initials(c.name)}${c.relation ? ` (${c.relation})` : ""}, phone ${maskPhone(c.phone)}`));
  sec("Files", r.attachments.map((a) => a.name));
  l.push("", "Names and phone numbers are shortened. Notes are left out.");
  return l.join("\n");
}
