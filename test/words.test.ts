import { test } from "node:test";
import assert from "node:assert/strict";
const { joinPieces, figure, withFigures, facts, retime, lines, spell, mend } = await import("../src/words.ts");
const say = (t: string) => t.split(" ").map((w, i) => ({ w, s: i * 0.4, e: i * 0.4 + 0.35 }));
const text = (w: { w: string }[]) => w.map((x) => x.w).join(" ");

test("pieces become words with times", () => {
  const w = joinPieces([" न", "म", "स्", "ते", " यह", " ", "ధ", "ర"], [0.1, 0.2, 0.3, 0.4, 0.8, 1, 1.1, 1.2], 2);
  assert.deepEqual(w.map((x) => x.w), ["नमस्ते", "यह", "ధర"]); assert.ok(Math.abs(w[0].s - 2.1) < 1e-9 && w[0].e <= w[1].s);
});
test("number words become figures, and doubtful ones do not", () => {
  const en = (s: string) => figure(s.split(" "), "en"), hi = (s: string) => figure(s.split(" "), "hi"), te = (s: string) => figure(s.split(" "), "te");
  assert.deepEqual(["five hundred", "two hundred and fifty", "ninety nine", "one thousand two hundred", "two fifty", "twelve thousand five hundred and one"].map(en), [500, 250, 99, 1200, 250, 12501]);
  assert.deepEqual(["पाँच सौ", "पाच सौ निन्यानवे", "डेढ़ सौ", "ढाई हज़ार", "एक हज़ार दो सौ", "पचास"].map(hi), [500, 599, 150, 2500, 1200, 50]);
  assert.deepEqual(["ఐదు వందల యాభై", "వంద", "నూట యాభై", "రెండు వేల ఐదు వందల", "వెయ్యి రెండు వందల", "ఇరవై ఐదు"].map(te), [550, 100, 150, 2500, 1200, 25]);
  assert.deepEqual([en("hundred"), en("five six hundred"), hi("सौ"), hi("चार पाँच सौ"), te("అదు వందల"), te("వందల"), hi("डेढ़"), en("")], Array(8).fill(null));
});
test("a price is only written as a figure when all of it was understood", () => {
  assert.equal(text(withFigures(say("only two hundred and fifty rupees a kilo"), "en")), "only ₹250 a kilo");
  assert.equal(text(withFigures(say("सिर्फ पाँच सौ निन्यानवे रुपये।"), "hi")), "सिर्फ ₹599।");
  assert.equal(text(withFigures(say("ఇరవై శాతం తగ్గింపు"), "te")), "20% తగ్గింపు");
  for (const [s, l] of [["కేవలం అదు వందల యాభై రూపాయలు", "te"], ["three to five hundred rupees", "en"], ["साढ़े तीन सौ रुपये", "hi"], ["सिर्फ सौ रुपये", "hi"]] as const) assert.equal(text(withFigures(say(s), l)), s);
});
test("the facts are the owner's own words, with what changes their meaning", () => {
  const f = (s: string, l: "en" | "hi" | "te") => facts(withFigures(say(s), l)).map((x) => x.text);
  assert.deepEqual(f("this is our fresh hand made jalebi. Made with pure ghee only two hundred and fifty rupees a kilo with free home delivery.", "en"), ["Hand made jalebi", "Pure ghee", "₹250 a kilo", "Free home delivery"]);
  assert.deepEqual(f("यह देखिए हमारी नई शुद्ध कॉटन साड़ी कीमत सिर्फ पाँच सौ निन्यानवे रुपये फ्री होम डिलीवरी भी है", "hi"), ["नई शुद्ध कॉटन साड़ी", "₹599", "फ्री होम डिलीवरी"]);
  assert.deepEqual(f("మా కొత్త కాటన్ చీర ధర కేవలం ఐదు వందల యాభై రూపాయలు ఇరవై శాతం తగ్గింపు ఉంది", "te"), ["కొత్త కాటన్ చీర", "₹550", "20% తగ్గింపు"]);
  assert.deepEqual(f("sarees from five hundred rupees", "en"), ["From ₹500"]); assert.deepEqual(f("पाँच सौ रुपये से शुरू", "hi"), ["₹500 से शुरू"]);
  assert.deepEqual(f("we do not have free delivery", "en"), []); assert.deepEqual(f("फ्री डिलीवरी नहीं है", "hi"), []); assert.deepEqual(f("hello friends how are you", "en"), []);
});
test("corrected words keep the timing of the voice", () => {
  const was = say("made with jailb pure ghee"), now = retime(was, "Made with jalebi and pure ghee.");
  assert.equal(text(now), "Made with jalebi and pure ghee."); assert.equal(now[0].s, was[0].s); assert.equal(now.at(-1)!.s, was[4].s); assert.ok(now[2].s >= was[2].s && now[3].e <= was[3].s);
  for (let i = 1; i < now.length; i++) assert.ok(now[i].s >= now[i - 1].s); assert.deepEqual(retime(was, "  "), []); assert.equal(retime(was, "entirely different words here now").length, 5);
});
test("subtitles are short and keep every word", () => { const w = say("Hello friends, this is our fresh hand made jalebi with pure ghee"), l = lines(w); assert.equal(text(l.flat()), text(w)); assert.ok(l.every((x) => x.length <= 4 && (text(x).length <= 20 || x.length === 1))); assert.equal(text(l[0]), "Hello friends, this"); });
test("a misheard product name is put right, and other words are left alone", () => { assert.equal(text(spell(say("hand made jailb, with jam and pure ghee"), "Jalebi")), "hand made jalebi, with jam and pure ghee"); assert.equal(text(spell(say("bring a sari"), "Saree")), "bring a sari"); assert.equal(text(mend(say("Hullo, क्री डिलीवरी"))), "Hello, फ्री डिलीवरी"); });
test("free home delivery is never cut down to free home", () => { const at = (t: string) => t.split(" ").map((w, i) => ({ w, s: i * 0.4, e: i * 0.4 + 0.35 })); assert.deepEqual(facts(at("you get free home today")).map((f) => f.text), []); assert.deepEqual(facts(mend(at("you get free home deliververy today"))).map((f) => f.text), ["Free home delivery"]); });
