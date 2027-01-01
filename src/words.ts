// Works with what the owner said: joins the recogniser's pieces into timed words, writes prices as figures, and finds the facts worth showing large.
import type { Lang } from "./catalogue.ts";

/** One spoken word. Times are seconds into the owner's video. */
export type Word = { w: string; s: number; e: number };
export type Fact = { text: string; s: number; e: number; score: number };
export type Said = { lang: Lang; words: Word[] };

/** Same letters, however they were typed or heard: no nukta, no nasal signs, no punctuation. */
const plain = (w: string) => w.normalize("NFD").replace(/[\u093c\u0901\u0902\u200b-\u200d]/g, "").normalize("NFC").toLowerCase().replace(/[^\p{L}\p{M}\p{N}₹%]/gu, "");
const set = (s: string) => new Set(s.split(" ").map(plain));

/** The recogniser returns pieces of words, each with its start time. A piece that starts with a space starts a word. */
export function joinPieces(tokens: string[], times: number[], offset = 0): Word[] {
  const out: Word[] = [];
  tokens.forEach((t, i) => {
    const at = offset + times[i];
    if (t.startsWith(" ") || !out.length) out.push({ w: t.trim(), s: at, e: at }); else out[out.length - 1].w = (out[out.length - 1].w + t).replace(/([\u0900-\u0903\u093e-\u094d\u0c3e-\u0c4d])\1+/g, "$1"); // a vowel sign heard twice
    out[out.length - 1].e = at;
  });
  const words = out.filter((x) => plain(x.w));
  words.forEach((x, i) => { x.e = Math.min(x.e + 0.35, words[i + 1]?.s ?? Infinity); });
  return words;
}

/* ---- numbers ---- */
type Num = { n: number; kind: "small" | "times" | "whole" };
const table = (s: string, from: number, by = 1) => s.split(" ").flatMap((w, i) => w.split("/").map((v): [string, Num] => [plain(v), { n: from + i * by, kind: "small" }]));
const NUMBERS: Record<Lang, Map<string, Num>> = {
  en: new Map([...table("one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen", 1), ...table("twenty thirty forty/fourty fifty sixty seventy eighty ninety", 20, 10),
    ["hundred", { n: 100, kind: "times" }], ["thousand", { n: 1000, kind: "times" }]]),
  hi: new Map([...table("एक दो तीन चार पांच छह/छः/छे/छ सात आठ नौ दस ग्यारह बारह तेरह चौदह पंद्रह/पन्द्रह सोलह सत्रह अठारह/अट्ठारह उन्नीस बीस इक्कीस बाईस/बाइस तेईस/तेइस चौबीस पच्चीस छब्बीस सत्ताईस/सत्ताइस अट्ठाईस/अट्ठाइस/अठ्ठाईस उनतीस/उन्तीस तीस इकतीस/इकत्तीस बत्तीस तैंतीस/तेंतीस चौंतीस पैंतीस छत्तीस सैंतीस अड़तीस उनतालीस/उन्तालीस चालीस इकतालीस बयालीस/बयालिस तैंतालीस/तिरालीस चौवालीस/चवालीस पैंतालीस छियालीस सैंतालीस अड़तालीस उनचास/उन्चास पचास इक्यावन बावन तिरपन/तिरेपन चौवन पचपन छप्पन सत्तावन अट्ठावन/अठावन उनसठ साठ इकसठ बासठ तिरसठ चौंसठ पैंसठ छियासठ सड़सठ अड़सठ उनहत्तर सत्तर इकहत्तर बहत्तर तिहत्तर चौहत्तर पचहत्तर छिहत्तर सतहत्तर अठहत्तर उन्यासी/उनासी अस्सी इक्यासी बयासी तिरासी चौरासी पचासी छियासी सत्तासी/सतासी अट्ठासी/अठासी नवासी नब्बे इक्यानवे/इक्यानबे बानवे/बानबे तिरानवे/तिरानबे चौरानवे/चौरानबे पचानवे/पंचानवे/पचानबे छियानवे/छियानबे सत्तानवे/सतानवे अट्ठानवे/अठानवे निन्यानवे/निन्यानबे", 1),
    ...["सौ"].map((w): [string, Num] => [w, { n: 100, kind: "times" }]), ...["हज़ार"].map((w): [string, Num] => [plain(w), { n: 1000, kind: "times" }]), [plain("डेढ़"), { n: 1.5, kind: "small" }], [plain("ढाई"), { n: 2.5, kind: "small" }]]),
  te: new Map([...table("ఒకటి/ఒక రెండు మూడు నాలుగు ఐదు/అయిదు ఆరు ఏడు ఎనిమిది తొమ్మిది పది పదకొండు పన్నెండు పదమూడు పద్నాలుగు/పధ్నాలుగు పదిహేను పదహారు పదిహేడు పద్దెనిమిది పంతొమ్మిది/పందొమ్మిది ఇరవై ముప్పై నలభై యాభై అరవై డెబ్బై ఎనభై తొంభై".split(" ").slice(0, 19).join(" "), 1), ...table("ఇరవై ముప్పై నలభై యాభై అరవై డెబ్బై ఎనభై తొంభై", 20, 10),
    [plain("వందల"), { n: 100, kind: "times" }], [plain("వేల"), { n: 1000, kind: "times" }], ...["వంద", "నూట"].map((w): [string, Num] => [plain(w), { n: 100, kind: "whole" }]), [plain("వెయ్యి"), { n: 1000, kind: "whole" }]]),
};
const RUPEES = set("rupees rupee rs रुपये रुपए रुपय रुपया रूपये रूपए రూపాయలు రూపాయల రూపాయలకు రూపాయలకే రూపాయి రూపాయలే"), PERCENT = set("percent प्रतिशत परसेंट पर्सेंट फ़ीसदी శాతం పర్సెంట్");
// "Three to five hundred" and "a hundred and a half" are not one plain figure, so they stay as words.
const UNSURE = set("to or half quarter point से या सवा पौने साढ़े साढे आधा నుంచి నుండి లేదా అర ముప్పావు పావు");

/** The figure a run of number words stands for, or null if there is any doubt. A wrong price is worse than a price in words. */
export function figure(words: string[], lang: Lang): number | null {
  const parts = words.map(plain).filter((w) => !(lang === "en" && w === "and")); let total = 0, now = 0, last = 0; // last: size of the last small number in this group
  if (!parts.length) return null;
  for (const [i, p] of parts.entries()) {
    if (/^\d+$/.test(p)) { if (parts.length > 1) return null; return Number(p); }
    const k = NUMBERS[lang].get(p); if (!k) return null;
    if (k.kind === "times") { if (!last) return null; if (k.n === 1000) { if (total) return null; total = now * 1000; now = 0; } else { if (now >= 100 || now === 0) return null; now *= 100; } last = 0; }
    else if (k.kind === "whole") { if (now || (k.n === 1000 && total)) return null; if (k.n === 1000) total = 1000; else now = 100; last = 0; }
    else {
      if (k.n % 1 && NUMBERS[lang].get(parts[i + 1])?.kind !== "times") return null;
      if (last) { // "twenty five", and "two fifty" for 250
        if (lang !== "hi" && last >= 20 && last % 10 === 0 && k.n < 10) now += k.n;
        else if (lang === "en" && i === 1 && last < 10 && k.n >= 10) now = last * 100 + k.n;
        else return null;
      } else now += k.n;
      last = k.n;
    }
  }
  const n = total + now; return n > 0 && Number.isInteger(n) ? n : null;
}

/** "five hundred rupees" becomes "₹500" and "twenty percent" becomes "20%". */
export function withFigures(words: Word[], lang: Lang): Word[] {
  const out: Word[] = [];
  for (const x of words) {
    const p = plain(x.w), money = RUPEES.has(p), pc = PERCENT.has(p);
    if (money || pc) {
      const run: Word[] = []; let i = out.length - 1;
      for (; i >= 0; i--) { const q = plain(out[i].w); if (!(NUMBERS[lang].has(q) || /^\d+$/.test(q) || (lang === "en" && q === "and" && run.length))) break; if (/[.!?।]$/.test(out[i].w)) break; run.unshift(out[i]); }
      while (run[0] && plain(run[0].w) === "and") { run.shift(); i++; }
      const n = figure(run.map((r) => r.w), lang);
      if (n !== null && !(out[i] && UNSURE.has(plain(out[i].w)))) {
        out.length = i + 1; const mark = /[.,!?।]+$/.exec(x.w)?.[0] ?? "";
        out.push({ w: (money ? `₹${n.toLocaleString("en-IN")}` : `${n}%`) + mark, s: run[0].s, e: x.e }); continue;
      }
    }
    out.push({ ...x });
  }
  return out;
}

/* ---- facts ---- */
const FREE = set("free फ्री मुफ़्त मुफ्त ఫ్రీ ఉచిత ఉచితంగా"), HOME = set("home होम హోమ్"), DELIVERY = set("delivery डिलीवरी डिलिवरी డెలివరీ డెలివరి");
const KIND = set("fresh pure new handmade homemade organic original genuine शुद्ध ताज़ा ताज़ी ताज़े असली नया नई नए देसी ऑर्गेनिक ఆర్గానిక్ తాజా స్వచ్ఛమైన అసలైన కొత్త నాటు");
const MADE = set("cotton silk leather wooden wood brass copper ghee कॉटन सिल्क सूती रेशमी लेदर लकड़ी पीतल तांबे घी కాటన్ సిల్క్ పట్టు లెదర్ చెక్క ఇత్తడి రాగి నెయ్యి");
const OFFER = set("off discount offer sale छूट डिस्काउंट ऑफ़ ऑफर ऑफ़र सेल తగ్గింపు డిస్కౌంట్ ఆఫ్ ఆఫర్"), SURE = set("warranty guarantee गारंटी वारंटी గ్యారంటీ గ్యారెంటీ వారంటీ");
const NOT = set("no not without never don't isn't नहीं ना मत बिना  లేదు కాదు లేకుండా లేవు");
const EACH = set("kilo kg piece plate metre meter dozen litre set pair box packet किलो पीस प्लेट मीटर दर्जन लीटर सेट जोड़ी డజను కిలో");
const DULL = set("a an the and or of to for in on at with from by is are was it its this that these those our your my we you i has have have come here only just also very today है हैं और या का की के को में से पर भी ही यह ये वो हमारा हमारी हमारे आपका आपके आपकी तो जो आज सिर्फ़ सिर्फ केवल देखिए ఉంది ఉన్నాయి ఇది ఇవి మా మీ మరియు కూడా కేవలం ఈరోజు ఈ ఆ చూడండి ఉంటుంది so but then because they them their there all every please see look get buy call visit तो इसलिए क्योंकि लेकिन मगर वे उन इन सब सभी जो कि ఇవి అవి కాబట్టి అన్నీ అందరూ మీరు");

/** The things a customer wants to know, in the owner's own words: price, offer, delivery, what it's made of. */
export function facts(words: Word[]): Fact[] {
  const p = words.map((x) => plain(x.w)), ends = words.map((x) => /[.,!?।]$/.test(x.w)), found: (Fact & { a: number; b: number })[] = [];
  const denied = (a: number, b: number) => p.slice(Math.max(0, a - 3), b + 4).some((w, i) => NOT.has(w) && !ends.slice(Math.min(Math.max(0, a - 3) + i, b), Math.max(Math.max(0, a - 3) + i, a)).some(Boolean));
  const add = (a: number, b: number, score: number) => {
    while (a < b && [...words.slice(a, b + 1).map((x) => x.w).join(" ")].length > 24) a++;
    const text = words.slice(a, b + 1).map((x) => x.w.replace(/[.,!?।]+$/, "")).join(" "); if ([...text].length > 24 || denied(a, b)) return;
    found.push({ text: text[0].toUpperCase() + text.slice(1), s: words[a].s, e: words[b].e, score, a, b });
  };
  for (let i = 0; i < words.length; i++) {
    const next = (n: number) => (ends.slice(i, i + n).some(Boolean) ? "" : p[i + n] ?? "");
    if (p[i].startsWith("₹")) {
      // "From" and "a kilo" change what a price means, so they stay with it.
      let a = i, b = i; const starts = set("from से నుంచి నుండి");
      if (p[i - 1] === "from" && !ends[i - 1]) a--;
      if (["a", "per", "प्रति"].includes(next(1)) && next(2)) b += 2; else if (EACH.has(next(1))) b++; else if (starts.has(next(1)) && next(1) !== "from") b += next(2) === "शुरू" ? 2 : 1;
      if (EACH.has(p[i - 1] ?? "") && !ends[i - 1]) a--;
      add(a, b, 6);
    } else if (/^\d+%$/.test(p[i])) add(i, OFFER.has(next(1)) ? i + 1 : i, OFFER.has(next(1)) ? 6 : 1);
    else if (FREE.has(p[i])) { const n = HOME.has(next(1)) && DELIVERY.has(next(2)) ? 2 : DELIVERY.has(next(1)) || (next(1) && !DULL.has(next(1)) && !HOME.has(next(1))) ? 1 : 0; if (n) add(i, i + n, 5); }
    else if (HOME.has(p[i]) && DELIVERY.has(next(1)) && !FREE.has(p[i - 1] ?? "")) add(i, i + 1, 4);
    else if (["hand", "home"].includes(p[i]) && next(1) === "made") add(i, next(2) && !DULL.has(next(2)) ? i + 2 : i + 1, 4);
    else if (["हाथ", "घर"].includes(p[i]) && next(1) && /^बन|^बुन/.test(next(2))) add(i, i + 2, 4);
    else if (p[i] === "చేత్తో" && /^చేసిన|^నేసిన/.test(next(1))) add(i, i + 1, 4);
    else if (KIND.has(p[i]) || MADE.has(p[i])) {
      let b = i, n = 1; while (KIND.has(next(n)) || MADE.has(next(n))) b = i + n++;
      if (["hand", "home"].includes(next(n)) && next(n + 1) === "made") continue; // "fresh hand made" is found at the next word
      if (next(n) && !DULL.has(next(n)) && !/^[₹\d]/.test(next(n))) b = i + n;
      if (b > i || MADE.has(p[i])) add(i, b, words.slice(i, b + 1).some((_, k) => MADE.has(p[i + k])) ? 4 : 3); i = b;
    } else if (SURE.has(p[i])) add(Math.max(0, i - (ends[i - 1] ? 0 : 2)), i, 3);
  }
  // The strongest first, never two that share a word or say the same thing.
  const kept: typeof found = [];
  for (const f of found.sort((x, y) => y.score - x.score || x.s - y.s)) if (kept.length < 4 && !kept.some((k) => (f.a <= k.b && f.b >= k.a) || plain(k.text) === plain(f.text))) kept.push(f);
  return kept.sort((x, y) => x.s - y.s).map(({ text, s, e, score }) => ({ text, s, e, score }));
}

/** The owner may correct the words. Words left alone keep their times, and the rest share the time in between. */
export function retime(was: Word[], text: string): Word[] {
  const now = text.split(/\s+/).filter(Boolean); if (!now.length || !was.length) return [];
  const a = was.map((x) => plain(x.w)), b = now.map(plain), n = a.length, m = b.length, L = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) L[i][j] = a[i] === b[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
  const pair = new Array<number>(m).fill(-1); for (let i = 0, j = 0; i < n && j < m;) if (a[i] === b[j]) pair[j++] = i++; else if (L[i + 1][j] >= L[i][j + 1]) i++; else j++;
  const out: Word[] = [];
  for (let j = 0; j < m;) {
    if (pair[j] >= 0) { out.push({ w: now[j], s: was[pair[j]].s, e: was[pair[j]].e }); j++; continue; }
    let k = j; while (k < m && pair[k] < 0) k++;
    const lo = j ? pair[j - 1] + 1 : 0, hi = k < m ? pair[k] - 1 : n - 1; // the old words these replace
    const from = lo <= hi ? was[lo].s : out.at(-1)?.e ?? was[0].s, to = Math.max(from + 0.05 * (k - j), lo <= hi ? was[hi].e : k < m ? was[pair[k]].s : was[n - 1].e);
    for (let q = j; q < k; q++) out.push({ w: now[q], s: from + ((to - from) * (q - j)) / (k - j), e: from + ((to - from) * (q - j + 1)) / (k - j) });
    j = k;
  }
  return out;
}

/** The recogniser can misspell an English product name. If a word has the same consonants as the product we saw, it is that product: "jailb" is "jalebi". */
export function spell(words: Word[], product: string): Word[] {
  const bones = (w: string) => plain(w).replace(/[^a-z]|[aeiouy]/g, "").replace(/(.)\1+/g, "$1"), names = product.split(/\s+/).filter((n) => bones(n).length >= 3);
  return words.map((x) => { const p = plain(x.w), n = names.find((n) => p !== plain(n) && p[0] === plain(n)[0] && Math.abs(p.length - plain(n).length) <= 2 && bones(p) === bones(n)); return n ? { ...x, w: n.toLowerCase() + (/[.,!?]+$/.exec(x.w)?.[0] ?? "") } : x; });
}

const MISHEARD: Record<string, string> = { "क्री": "फ्री", hullo: "Hello", deliververy: "delivery", holloa: "Hello" };
/** Puts right what the recogniser often gets wrong and nobody would say. */
export const mend = (words: Word[]): Word[] => words.map((x) => { const m = MISHEARD[plain(x.w)]; return m ? { ...x, w: m + (/[.,!?।]+$/.exec(x.w)?.[0] ?? "") } : x; });

const STOPS = set("है हैं था थे ఉంది ఉన్నాయి ఉన్నాం రండి చూడండి");
/** The owner's own strongest line for the opening: an offer, something free, or how it is made. The price is kept for later in the reel. Null when nothing said is strong enough, or when it is all there is to show. */
export function hook(words: Word[]): string | null { const all = facts(words), strong = all.filter((f) => f.score >= 4 && !/^₹|₹/.test(f.text)); return all.length > 1 && strong[0] ? strong[0].text : null; }

/** Splits the words into subtitles of a few words, breaking where the speaker does. */
export function lines(words: Word[], room = 20): Word[][] {
  const out: Word[][] = [];
  words.forEach((x, i) => {
    const line = out.at(-1), before = words[i - 1];
    if (!line || line.length >= 4 || [...line.map((y) => y.w).join(" "), ...x.w].length + 1 > room || x.s - before.e > 0.35 || /[.!?।]$/.test(before.w) || (/,$/.test(before.w) && line.length > 2) || STOPS.has(plain(before.w)) || (FREE.has(plain(x.w)) && line.length > 1)) out.push([x]); else line.push(x);
  });
  return out;
}
