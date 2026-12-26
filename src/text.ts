import type { Shop } from "./db.ts";

/** Indian mobile number as ten digits, or null. */
export function cleanPhone(s: string): string | null {
  const n = s.replace(/[^\d]/g, "").replace(/^(?:0091|91(?=\d{10}$)|0)/, "");
  return /^[6-9]\d{9}$/.test(n) ? n : null;
}
export const showPhone = (p: string) => `${p.slice(0, 5)} ${p.slice(5)}`;

/** Tidies spaces and removes invisible characters. Never changes the words. */
export const tidy = (s: unknown, max: number) => [...String(s ?? "").replace(/[\p{Cc}\u202a-\u202e\u2066-\u2069]/gu, " ").replace(/\s+/g, " ").trim()].slice(0, max).join("").trim();

/** "120" becomes "₹120". Anything else is left as typed. */
export const tidyPrice = (s: unknown) => { const t = tidy(s, 20); return /^\d[\d,]*(\.\d{1,2})?(\s*\/.*)?$/.test(t) ? `₹${t}`.slice(0, 21) : t; };

export function caption(r: { product: string; headline: string; price: string; offer: string; caption: string }, s: Shop): string {
  const hi = s.lang === "hi";
  const hello = hi ? `नमस्ते, मैंने आपकी रील देखी। मुझे ${r.product} के बारे में जानना है।` : `Hi, I saw your reel. I'd like to know about ${r.product}.`;
  return [
    r.caption || `${r.headline}\n${r.product}`,
    [r.price, r.offer].filter(Boolean).join("\n"),
    `${s.name}, ${[s.area, s.city].filter(Boolean).join(", ")}`,
    `${hi ? "WhatsApp करें" : "WhatsApp us"}: ${showPhone(s.whatsapp)}\nhttps://wa.me/91${s.whatsapp}?text=${encodeURIComponent(hello)}`,
  ].filter(Boolean).join("\n\n");
}
