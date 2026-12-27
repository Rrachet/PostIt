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

export function caption(r: { product: string; headline: string; price: string; offer: string; caption: string }, s: Pick<Shop, "name" | "area" | "city" | "whatsapp" | "lang">): string {
  const hi = s.lang === "hi";
  return [
    r.caption || `${r.headline}\n${r.product}`,
    [r.price, r.offer].filter(Boolean).join("\n"),
    [s.name, s.area, s.city].filter(Boolean).join(", "),
    `${hi ? "WhatsApp करें" : "WhatsApp us"}: ${showPhone(s.whatsapp)}\nhttps://wa.me/91${s.whatsapp}`,
  ].filter(Boolean).join("\n\n");
}

const REFUSED: Record<string, string> = {
  adult: "This looks like adult content", weapons: "This looks like a weapon", drugs: "This looks like illegal drugs",
  tobacco: "This looks like tobacco or vaping", hate: "This looks like hateful content", child_safety: "This may not be safe for children", other: "This isn't something we can use",
};
/** Why we turned a photo or video down, in words for its owner. */
export const refusal = (reason: string | null) => `${REFUSED[reason ?? "other"] ?? REFUSED.other}, which we don't make reels for. If that's wrong, try a clearer photo of just the product.`;
