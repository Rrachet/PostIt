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

const { closeUps, joinVoice, keepTalk, moved, tighten } = await import("../src/studio.ts"), IG = await import("../src/instagram.ts"), { hook } = await import("../src/words.ts"), { execFileSync } = await import("node:child_process"), { mkdtempSync } = await import("node:fs"), { tmpdir } = await import("node:os");
const talk = (runs: [number, number][]) => ({ from: runs[0][0], to: runs.at(-1)![1], runs });
test("long pauses are taken out, and no word is ever cut", () => {
  const s = talk([[1, 3], [3.3, 4], [6, 8], [10, 12]]), keep = keepTalk(s, [], 14)!; assert.equal(keep.length, 3);
  for (const [a, b] of s.runs) assert.ok(keep.some((k) => k.from <= a && k.to >= b), `${a}-${b}`); assert.ok(keep.reduce((n, k) => n + k.to - k.from, 0) < 9.5);
  // A word the detector missed still stays.
  const word = { s: 4.9, e: 5.5 }, safe = keepTalk(s, [word], 14)!; assert.ok(safe.some((k) => k.from <= word.s && k.to >= word.e - 0.2));
  let r = 7; const rnd = () => (r = (r * 16807) % 2147483647) / 2147483647;
  for (let n = 0; n < 300; n++) { const runs: [number, number][] = []; let t = rnd(); while (t < 18) { const e = t + 0.05 + rnd() * 2; runs.push([t, e]); t = e + rnd() * 1.6; } const k = keepTalk(talk(runs), [], runs.at(-1)![1] + rnd()); if (!k) continue; for (const [a, b] of runs) assert.ok(k.some((x) => x.from <= a + 0.02 && x.to >= b - 0.04)); k.forEach((x, i) => assert.ok(x.to > x.from && (!i || x.from > k[i - 1].to), "pieces stay in order")); }
});
test("talking without long pauses, or nobody talking, is left alone", () => { assert.equal(keepTalk(talk([[0, 2], [2.4, 6]]), [], 8), null); assert.equal(keepTalk(null, [], 8), null); });
test("words, voice and video move together when a pause goes", () => {
  const speech = talk([[1, 3], [5, 7]]), keep = keepTalk(speech, [], 9)!, v = tighten(keep, { duration: 9, speech, said: { lang: "en", words: [{ w: "a", s: 1, e: 1.5 }, { w: "b", s: 5, e: 5.5 }] } });
  assert.ok(v.said!.words[1].s < 3.9 && v.said!.words[1].s > v.said!.words[0].e); assert.equal(v.joins.length, 1); assert.ok(Math.abs(moved(keep, 5) - v.said!.words[1].s) < 1e-9);
  for (const look of every) { const p = planReel(v.duration, v.speech, [], v.said, look, names, { joins: v.joins }); assert.ok(p.voice!.from + p.voice!.d <= v.duration + 0.05); assert.ok(p.cams.every((c, i) => !i || c.t > p.cams[i - 1].t)); }
});
test("the joined voice is as long as the joined video", async () => {
  const dir = mkdtempSync(`${tmpdir()}/v-`); execFileSync("ffmpeg", ["-v", "error", "-f", "lavfi", "-i", "sine=f=300:r=48000:d=9", `${dir}/a.wav`]); const keep = [{ from: 0.5, to: 2 }, { from: 4, to: 6.5 }, { from: 8, to: 9.1 }], f = await joinVoice(`${dir}/a.wav`, keep, dir);
  assert.ok(Math.abs(Number(execFileSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", f!])) - 5.1) < 0.01); assert.equal(await joinVoice(`${dir}/none.wav`, keep, dir), null);
});
test("close-ups come from the detailed part of the product, and plain or small photos get none", () => {
  const w = 300, h = 360, g = new Uint8Array(w * h), m = mask(w, h, 40, 40, 260, 340); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) g[y * w + x] = x > 150 && x < 260 ? ((x + y) % 2 ? 180 : 60) : 120;
  const s = closeUps(g, m, w, h, 5); assert.ok(s.length >= 1); assert.ok(s[0].left / 5 >= 130 && (s[0].left + s[0].width) / 5 <= 262, JSON.stringify(s)); assert.ok(Math.abs(s[0].height / s[0].width - 16 / 9) < 0.05);
  assert.deepEqual(closeUps(new Uint8Array(w * h).fill(120), m, w, h, 5), []); assert.deepEqual(closeUps(g, m, w, h, 2), []);
  for (const c of closeUps(g, m, w, h, 5, true)) assert.ok((c.top + c.height / 2) / 5 >= 40 + 300 * 0.55);
});
test("close-ups lead up to the price, and never overlap another scene", () => {
  for (const look of every) { const p = planReel(15, { from: 0.3, to: 14.6 }, [], say(TALK, 0.3, 14.6), look, names, { detail: true }), i = p.shots.findIndex((s) => s.kind === "detail"); assert.ok(i > 0, look); let at = 0; for (const s of p.shots) { assert.ok(s.t >= at - 0.01); at = s.t + s.d; }
    const q = planReel(8, null, [0, 2, 4, 6], null, look, names, { detail: true }); assert.ok(q.shots.some((s) => s.kind === "detail")); let u = 0; for (const s of q.shots) { assert.ok(s.t >= u - 0.01); u = s.t + s.d; } for (let t = 0; t < q.out; t += 0.1) assert.ok(q.clips.some((c) => t >= c.t && t <= c.t + c.d) || q.shots.some((s) => (s.kind === "hero" || s.kind === "detail") && t >= s.t - 0.01 && t <= s.t + s.d + 0.01), `nothing to see at ${t}`); }
  assert.ok(!planReel(15, { from: 0.3, to: 14.6 }, [], say(TALK, 0.3, 14.6), "studio", names).shots.some((s) => s.kind === "detail"));
});
test("the owner's own offer opens the reel, and the price waits", () => {
  assert.match(hook(say(TALK, 0, 14).words)!, /free|delivery/i); assert.equal(hook(say("Only ₹200 a kilo today", 0, 3).words), null); assert.equal(hook(say("Come and see us", 0, 3).words), null);
  const line = hook(say(TALK, 0.3, 14.6).words)!, p = planReel(15, { from: 0.3, to: 14.6 }, [], say(TALK, 0.3, 14.6), "studio", { headline: line, product: "Jalebi" }); assert.equal(p.shots.filter((s) => s.text === line).length, 1);
});
test("the Instagram caption holds the owner's facts once, and the checks catch a bad file", async () => {
  const c = IG.caption({ headline: "Free home delivery", product: "Jalebi", closing: "Message us to order", style: "food" }, ["₹200 a kilo", "Free home delivery"]); assert.match(c, /^Free home delivery\nJalebi \| ₹200 a kilo\nMessage us to order\n\n#jalebi #/); assert.ok(c.length < 2200 && c.match(/#/g)!.length <= 10);
  const dir = mkdtempSync(`${tmpdir()}/i-`), make = (f: string, ...x: string[]) => { execFileSync("ffmpeg", ["-v", "error", "-f", "lavfi", "-i", "testsrc=s=360x640:d=4", "-f", "lavfi", "-i", "sine=d=4", "-c:v", "libx264", "-c:a", "aac", ...x, `${dir}/${f}`]); return IG.problems(`${dir}/${f}`); };
  assert.deepEqual(await make("ok.mp4", "-pix_fmt", "yuv420p", "-movflags", "+faststart"), []); assert.ok((await make("bad.mp4", "-pix_fmt", "yuv444p")).length === 2);
  await IG.cover(`${dir}/ok.mp4`, 1, `${dir}/c.jpg`); assert.equal(readFileSync(`${dir}/c.jpg`)[0], 0xff);
});
