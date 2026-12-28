import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
const { judge, planReel, shapeOf, speechRange } = await import("../src/studio.ts");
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
test("with a voice, every piece of video stays in step with it and nothing is left out", () => {
  for (const [dur, from, to] of [[8, 0, 8], [10, 1, 3], [15, 1.8, 11.5], [16.7, 0.2, 16.5], [20, 0, 20], [12, 6, 6.8]]) {
    const p = planReel(dur, { from, to }, []), v = p.voice!;
    assert.ok(v.from <= Math.max(0, from - 0.1) && v.from + v.d >= to - 0.04, "all of the speech is kept");
    for (const c of p.clips) { assert.ok(Math.abs((c.from - v.from) - (c.t - v.t)) < 0.04, "lips match"); assert.ok(c.d > 0.3 && c.from >= 0 && c.from + c.d <= dur + 0.05); }
    assert.ok(p.out >= v.t + v.d - 0.05 && p.total - p.out > 3 && p.hook >= 0.6);
    const parts = [...p.clips, ...(p.show ? [p.show] : [])].sort((a, b) => a.t - b.t); let at = p.hook; for (const c of parts) { assert.ok(Math.abs(c.t - at) < 0.05, "no gaps"); at = c.t + c.d; } assert.ok(Math.abs(at - p.out) < 0.05);
  }
});
test("without a voice, the best shots are used and fit the video", () => { const p = planReel(8, null, [0, 2, 4, 6]); assert.equal(p.voice, null); assert.equal(p.clips.length, 4); for (const c of p.clips) assert.ok(c.from + c.d <= 8); });
test("only sharp upright video fills the screen", () => {
  const v = (width: number, height: number) => shapeOf({ width, height, duration: 10, hdr: false }).h;
  assert.deepEqual([v(1080, 1920), v(360, 640), v(360, 480), v(1920, 1080)], [1920, 1280, 1280, 960]);
});
test("the Template4U files the reel needs are here", () => { for (const f of ["shimmer-sweep.html", "grain-overlay.html", "grid-pixelate-wipe.html", "swiss-grid.svg", "LICENSE"]) assert.ok(existsSync(`template/template4u/${f}`)); assert.match(readFileSync("template/template4u/shimmer-sweep.html", "utf8"), /shimmer-pos/); });
