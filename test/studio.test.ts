import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
const { judge, measured, placeFaces, shapeOf, speechRange } = await import("../src/studio.ts"), { LOOKS, planReel } = await import("../src/plan.ts"), { closeUp, faceAt, headTop } = await import("../src/reel.ts");
type Look = keyof typeof LOOKS; const names = { headline: "Fresh today", product: "Jalebi" }, every = Object.keys(LOOKS) as Look[];
const mask = (w: number, h: number, l: number, t: number, r: number, b: number) => { const m = new Uint8Array(w * h); for (let y = t; y < b; y++) for (let x = l; x < r; x++) m[y * w + x] = 255; return m; };

test("a whole product stands free, one cut off by the photo does not", () => {
  assert.equal(judge(mask(400, 400, 100, 100, 300, 300), 400, 400).kind, "free");
  assert.equal(judge(mask(400, 400, 100, 100, 300, 400), 400, 400).kind, "stand");
  assert.equal(judge(mask(400, 400, 0, 100, 300, 300), 400, 400).kind, "frame");
  assert.equal(judge(mask(400, 400, 0, 0, 0, 0), 400, 400).kind, "photo");
  assert.equal(judge(mask(400, 400, 0, 0, 400, 400), 400, 400).kind, "photo");
  assert.equal(judge(new Uint8Array(160000).fill(120), 400, 400).kind, "photo");
});
test("the voice runs from the first word to the last, and noise is not a voice", () => {
  const p = new Array(300).fill(0.02); assert.equal(speechRange(p), null);
  p[5] = 0.9; assert.equal(speechRange(p), null); p.fill(0.9, 50, 100).fill(0.9, 150, 200);
  const s = speechRange(p)!; assert.ok(Math.abs(s.from - 1.6) < 0.05 && Math.abs(s.to - 6.4) < 0.05);
});
const say = (text: string, from: number, to: number) => { const w = text.split(" "), k = (to - from) / w.length; return { lang: "en" as const, words: w.map((x, i) => ({ w: x, s: from + i * k, e: from + (i + 0.9) * k })) }; };
const TALK = "Hello friends, we make fresh jalebi every morning. Only ₹200 a kilo today, with free home delivery. It is pure ghee and very tasty, so come to our shop now.";
test("with a voice, the video stays in step with it and nothing is left out", () => {
  for (const look of every) for (const [dur, from, to] of [[8, 0, 8], [10, 1, 3], [15, 1.8, 11.5], [16.7, 0.2, 16.5], [20, 0, 20], [12, 6, 6.8]]) for (const said of [null, say(TALK, from, to)]) {
    const p = planReel(dur, { from, to }, [], said, look, names), v = p.voice!;
    assert.ok(v.from <= Math.max(0, from - 0.1) && v.from + v.d >= to - 0.04, "all of the speech is kept"); assert.equal(p.clips.length, 1); assert.equal(p.clips[0].from, v.from); assert.equal(p.clips[0].t, 0); assert.ok(v.from + v.d <= dur + 0.05);
    let at = 0; for (const s of p.shots) { assert.ok(s.t >= at - 0.01 && s.d > 0, "scenes never overlap"); at = s.t + s.d; } assert.ok(at <= p.out + 0.05 && p.total - p.out > 3); assert.equal(p.shots[0].kind, "open");
    assert.ok(p.cams[0].t === 0 && p.cams.every((c, i) => !i || c.t > p.cams[i - 1].t), "the camera only moves forward"); assert.ok(p.sounds.every((s) => s.t >= 0 && s.t < p.total));
  }
});
test("the strongest fact gets the product to itself, as it is spoken", () => { for (const look of every) { const p = planReel(15, { from: 0.3, to: 14.6 }, [], say(TALK, 0.3, 14.6), look, names), hero = p.shots.find((s) => s.kind === "hero")!; assert.match(hero.text, /₹200/); assert.ok(p.shots.length >= 3 && p.facts.length >= 2); } });
test("a long talk without facts still shows the product, and the picture keeps changing", () => { const p = planReel(18, { from: 0, to: 18 }, [], null, "kinetic", names); assert.ok(p.shots.filter((s) => s.kind !== "open" && s.text === "Jalebi").length >= 2); });
test("every template names scenes and sounds that exist", () => { for (const l of every) { const s = LOOKS[l]; for (const k of ["in", "out", "side", "word", "end", "hook"] as const) assert.ok(existsSync(`template/sounds/${s[k]}.m4a`), `${l} ${k}`); assert.ok(s.order.every((o) => ["behind", "beside", "split"].includes(o))); } });
test("without a voice, the best shots are used and fit the video", () => { for (const look of every) { const p = planReel(8, null, [0, 2, 4, 6], null, look, names); assert.equal(p.voice, null); for (const c of p.clips) assert.ok(c.from >= 0 && c.from + c.d <= 8); } });
const size = (width: number, height: number) => ({ width, height, duration: 10, hdr: false });
test("only sharp upright video fills the screen", () => assert.deepEqual([[1080, 1920], [480, 848], [360, 640], [1080, 1350], [1920, 1080]].map(([w, h]) => shapeOf(size(w, h)).h), [1920, 1920, 1350, 1920, 1180]));
test("the picture is cut around the face, and never past its edge", () => {
  const face = { t: 0, x: 0.8, y: 0.2, w: 0.1, h: 0.2 }, i = size(1920, 1080), s = shapeOf(i, [face]), [f] = placeFaces([face], i, s); assert.ok(f.x > 100 && f.x + f.w < 1000, `${f.x}`); assert.ok(f.y >= s.top);
  const edge = shapeOf(i, [{ ...face, x: 0.95 }]); assert.ok(edge.cx <= 1 && edge.cx > 0.6);
});
test("the face is found for the right moment", () => { const at = (t: number, x: number) => ({ t, x, y: 500, w: 200, h: 260 }), all = [at(0, 100), at(1, 100), at(2, 100), at(8, 700), at(9, 700)]; assert.equal(faceAt(all, 0, 2)!.x, 100); assert.equal(faceAt(all, 8, 1)!.x, 700); assert.equal(faceAt([], 0, 2), null); assert.ok(headTop(faceAt(all, 0, 2)!) < 500); assert.ok(!closeUp(null) && !closeUp({ x: 0, y: 0, w: 220, h: 300 }) && closeUp({ x: 0, y: 0, w: 520, h: 700 })); });
test("the loudness is read, whatever FFmpeg prints around it", () => {
  const j = '{\n\t"input_i" : "-20.1",\n\t"target_offset" : "0.2"\n}'; for (const log of [`[Parsed_loudnorm_8] \n${j}\n`, `x {y} ${j}\n[out#0/null @ 0x1] video:0KiB audio:984KiB muxing overhead: unknown\n`]) assert.equal(measured(log)?.input_i, "-20.1"); assert.equal(measured("nothing here"), null);
});
test("the Template4U files the reel needs are here", () => { for (const f of ["shimmer-sweep.html", "grain-overlay.html", "LICENSE"]) assert.ok(existsSync(`template/template4u/${f}`)); assert.match(readFileSync("template/template4u/shimmer-sweep.html", "utf8"), /shimmer-pos/); });
