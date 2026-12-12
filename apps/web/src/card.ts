import { encode } from "uqr";
import type { VaultRecord } from "@medvault/core";

export type Lang = "en" | "hi" | "es";
export const LANGS: { id: Lang; name: string }[] = [
  { id: "en", name: "English" },
  { id: "hi", name: "हिन्दी" },
  { id: "es", name: "Español" },
];

const WORDS: Record<Lang, { title: string; blood: string; allergies: string; contact: string; none: string; how: (url: string) => string; pin: string }> = {
  en: { title: "Emergency medical card", blood: "Blood group", allergies: "Severe allergies", contact: "Contact", none: "None recorded", how: (u) => `This person's record is inside their scan image. Open ${u}, choose Emergency PIN.`, pin: "PIN" },
  hi: { title: "आपातकालीन चिकित्सा कार्ड", blood: "रक्त समूह", allergies: "गंभीर एलर्जी", contact: "संपर्क", none: "कोई नहीं", how: (u) => `इस व्यक्ति का रिकॉर्ड उनकी स्कैन छवि के अंदर है। ${u} खोलें, आपातकालीन पिन चुनें।`, pin: "पिन" },
  es: { title: "Tarjeta médica de emergencia", blood: "Grupo sanguíneo", allergies: "Alergias graves", contact: "Contacto", none: "Ninguna registrada", how: (u) => `Los datos de esta persona están dentro de su imagen de escaneo. Abra ${u} y elija PIN de emergencia.`, pin: "PIN" },
};

export type CardOptions = { record: VaultRecord; lang: Lang; theme: "dark" | "light"; url: string; pin?: string };

const wrap = (ctx: OffscreenCanvasRenderingContext2D, text: string, x: number, y: number, max: number, line: number) => {
  const words = text.split(/\s+/);
  let cur = "";
  let yy = y;
  for (const w of words) {
    const t = cur ? `${cur} ${w}` : w;
    if (ctx.measureText(t).width > max && cur) {
      ctx.fillText(cur, x, yy);
      cur = w;
      yy += line;
    } else cur = t;
  }
  if (cur) ctx.fillText(cur, x, yy);
  return yy + line;
};

/** Draws the wallet card at 1011 x 638 pixels (85.6 x 54 mm at 300 dpi). It never contains the vault passphrase, and the PIN only if asked. */
export async function drawCard(o: CardOptions): Promise<Blob> {
  const W = 1011;
  const H = 638;
  const cv = new OffscreenCanvas(W, H);
  const ctx = cv.getContext("2d")!;
  const t = WORDS[o.lang];
  const dark = o.theme === "dark";
  const bg = dark ? "#0b0d10" : "#f6f8f7";
  const ink = dark ? "#eef2ef" : "#0b0d10";
  const mute = dark ? "#a4aca8" : "#4a524e";
  const line = dark ? "#2a3037" : "#cfd6d2";
  const accent = dark ? "#7df0c2" : "#0c7a52";
  const alert = dark ? "#ff6f61" : "#c0392b";
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = alert;
  ctx.fillRect(0, 0, W, 14);
  const sans = "'Segoe UI', 'Noto Sans', 'Noto Sans Devanagari', system-ui, sans-serif";
  ctx.textBaseline = "alphabetic";
  ctx.fillStyle = ink;
  ctx.font = `700 40px ${sans}`;
  ctx.fillText(t.title, 44, 78);
  if (o.record.name) {
    ctx.fillStyle = mute;
    ctx.font = `500 30px ${sans}`;
    ctx.fillText(o.record.name, 44, 124);
  }
  ctx.strokeStyle = line;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(44, 148);
  ctx.lineTo(W - 44, 148);
  ctx.stroke();

  ctx.fillStyle = mute;
  ctx.font = `600 22px ${sans}`;
  ctx.fillText(t.blood.toUpperCase(), 44, 196);
  ctx.fillStyle = alert;
  ctx.font = `800 88px ${sans}`;
  ctx.fillText(o.record.bloodGroup ?? "?", 44, 282);

  ctx.fillStyle = mute;
  ctx.font = `600 22px ${sans}`;
  ctx.fillText(t.allergies.toUpperCase(), 330, 196);
  ctx.fillStyle = ink;
  ctx.font = `600 30px ${sans}`;
  const allergies = o.record.allergies.map((a) => a.substance).join(", ") || t.none;
  wrap(ctx, allergies, 330, 238, 380, 38);

  ctx.fillStyle = mute;
  ctx.font = `600 22px ${sans}`;
  ctx.fillText(t.contact.toUpperCase(), 44, 340);
  ctx.fillStyle = ink;
  ctx.font = `600 30px ${sans}`;
  let y = 382;
  for (const c of o.record.contacts.slice(0, 2)) {
    ctx.fillText(`${c.name}${c.relation ? ` (${c.relation})` : ""}`, 44, y);
    ctx.fillStyle = accent;
    ctx.fillText(c.phone, 44, y + 36);
    ctx.fillStyle = ink;
    y += 84;
  }
  if (!o.record.contacts.length) {
    ctx.fillStyle = mute;
    ctx.fillText(t.none, 44, y);
  }

  // QR code to the app address only. It carries no record data.
  const qr = encode(o.url, { ecc: "M", border: 0 });
  const size = 200;
  const cell = Math.floor(size / qr.size);
  const qx = W - 44 - cell * qr.size;
  const qy = 190;
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(qx - 14, qy - 14, cell * qr.size + 28, cell * qr.size + 28);
  ctx.fillStyle = "#000000";
  for (let r = 0; r < qr.size; r++) for (let c = 0; c < qr.size; c++) if (qr.data[r][c]) ctx.fillRect(qx + c * cell, qy + r * cell, cell, cell);

  ctx.fillStyle = mute;
  ctx.font = `500 22px ${sans}`;
  wrap(ctx, t.how(o.url.replace(/^https?:\/\//, "").replace(/\/$/, "")), 44, H - 74, W - 88 - 260, 28);
  ctx.fillStyle = ink;
  ctx.font = `700 34px ${dark ? "'JetBrains Mono', Consolas, monospace" : "Consolas, monospace"}`;
  const pinText = o.pin ? `${t.pin} ${o.pin}` : `${t.pin} ______`;
  ctx.fillText(pinText, W - 44 - ctx.measureText(pinText).width, H - 44);
  return cv.convertToBlob({ type: "image/png" });
}
