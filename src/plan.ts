// Decides what happens when: which scene shows each thing the owner says, where the cuts fall, and which sound goes with each.
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { LOCAL, run } from "./media.ts";
import type { Speech } from "./studio.ts";
import { facts, lines, type Fact, type Said } from "./words.ts";

export type Look = "spotlight" | "kinetic" | "studio" | "sticker";
/** open: person, product and headline together. behind: words stand behind the person. beside: the product appears next to them. split: person above, product below. hero: the product fills the screen. detail: close-ups of the product, edge to edge. */
export type Shot = { kind: "open" | "behind" | "beside" | "split" | "hero" | "detail"; t: number; d: number; text: string };
export type Line = { t: number; d: number; words: { w: string; t: number; hot: boolean; key: boolean }[] };
export type Plan = {
  total: number; out: number; clips: { t: number; d: number; from: number }[]; voice: { from: number; d: number } | null;
  /** The camera jumps to a new size at each of these times. */ cams: { t: number; z: number }[];
  shots: Shot[]; lines: Line[]; facts: string[]; said: string; sounds: { t: number; name: string; gain: number }[];
};
type Style = { order: Shot["kind"][]; zooms: number[] } & Record<"in" | "out" | "side" | "word" | "end" | "hook", string>;
const TEMPLATE = resolve(import.meta.dirname, "../template");
export const LOOKS: Record<Look, Style> = JSON.parse(readFileSync(join(TEMPLATE, "looks.json"), "utf8"));
const r2 = (n: number) => Math.round(n * 30) / 30; // whole frames
const END = 3.4;

export function planReel(duration: number, speech: Speech, moments: number[], said: Said | null, look: Look, names: { headline: string; product: string }, more: { /** Where a pause was taken out. */ joins?: number[]; /** There are close-ups to show. */ detail?: boolean } = {}): Plan {
  const style = LOOKS[look], shots: Shot[] = [], add = (kind: Shot["kind"], t: number, d: number, text: string) => { const s = { kind, t: r2(t), d: r2(d), text }; shots.push(s); shots.sort((a, b) => a.t - b.t); return s; };
  let clips: Plan["clips"], voice: Plan["voice"] = null, end: number, known: Fact[] = [], rows: Line[] = [], turns: number[] = [];
  if (speech) {
    const from = r2(Math.max(0, speech.from - 0.25)), d = r2(Math.min(duration, speech.to + 0.5) - from), when = (s: number) => s - from; end = d;
    clips = [{ t: 0, d, from }]; voice = { from, d };
    known = said ? facts(said.words) : []; const spoken = said ? lines(said.words) : [], hot = (s: number) => known.some((f) => s >= f.s - 0.01 && s < f.e), size = (w: string) => [...w.replace(/[^\p{L}\p{M}\p{N}₹%]/gu, "")].length;
    rows = spoken.map((l, i) => {
      const t = r2(Math.max(0, when(l[0].s) - 0.06)), next = i + 1 < spoken.length ? r2(Math.max(0, when(spoken[i + 1][0].s) - 0.06)) : end, stop = Math.min(next, when(l.at(-1)!.e) + 0.6, end), long = Math.max(...l.map((x) => size(x.w)));
      const main = Math.max(0, ...l.filter((x) => hot(x.s)).map((x) => size(x.w))), key = main ? l.findIndex((x) => hot(x.s) && size(x.w) === main) : l.findLastIndex((x) => size(x.w) === long && long > 3);
      return { t, d: r2(Math.max(0.2, stop - t)), words: l.map((x, k) => ({ w: x.w, t: Math.max(t, when(x.s) - 0.04), hot: hot(x.s), key: k === key })) };
    }).filter((l) => l.t < end - 0.1);
    turns = rows.map((l) => l.t); const near = (t: number, lo: number, hi: number) => { const c = turns.filter((x) => x >= lo && x <= hi).sort((a, b) => Math.abs(a - t) - Math.abs(b - t)); return c[0] ?? Math.min(hi, Math.max(lo, t)); };

    // The headline opens the reel, over the person and with the product already in view.
    const open = end > 4 ? near(2, 1.6, 2.6) : end * 0.4; add("open", 0, open, names.headline);
    const told = known.filter((f) => f.text.toLowerCase() !== names.headline.trim().toLowerCase()); // the opening has said it already
    const best = [...told].sort((a, b) => b.score - a.score), free = (t: number, len: number) => t >= r2(open) + 0.3 && t + len <= end - 0.4 && shots.every((s) => t >= s.t + s.d + 0.25 || t + len <= s.t - 0.25);
    const fits = (f: Fact, len: number) => { for (let t = Math.max(when(f.s) - 0.12, open + 0.3); t < when(f.s) + 1.4; t += 0.1) if (free(t, len)) return t; return -1; };
    // The strongest fact gets the product to itself. The others take turns, in this template's order.
    const star = best.find((f) => fits(f, 2.2) >= 0); if (star) { const t = fits(star, 2.2); add("hero", t, 2.2, star.text); for (const d of [1.5, 1.1]) if (more.detail && !shots.some((s) => s.kind === "detail") && t - d >= r2(open) + 0.3) add("detail", t - d, d, ""); } // the close-ups lead up to it
    let turn = 0; for (const f of told) { if (f === star) continue; const len = Math.min(2.4, Math.max(1.7, f.e - f.s + 1)), t = fits(f, len); if (t >= 0) add(style.order[turn++ % style.order.length], t, len, f.text); }
    // Long stretches with only talking get the product too.
    for (let n = 0; n < 4; n++) {
      const edges = [...shots.map((s) => [s.t, s.t + s.d]), [end, end]], gaps = edges.slice(1).map(([t], i) => [edges[i][1], t]).sort((a, b) => b[1] - b[0] - a[1] + a[0]), [a, b] = gaps[0] ?? [0, 0]; if (b - a < 4.2) break;
      const has = (k: Shot["kind"]) => shots.some((s) => s.kind === k), kind = more.detail && !has("detail") ? "detail" : !has("hero") ? "hero" : !has("split") ? "split" : !has("beside") ? "beside" : style.order[n % style.order.length] === "behind" ? "split" : style.order[n % style.order.length];
      const len = kind === "detail" ? 1.6 : kind === "hero" ? 2 : 2.4, t = near((a + b - len) / 2, a + 1, b - len - 0.8); add(kind, t, len, kind === "detail" ? "" : names.product);
    }
  } else {
    // Nobody talks: the best moments of the video, cut to the beat of the music.
    const at = (t: number, d: number, i: number) => ({ t, d, from: r2(Math.max(0, Math.min(moments[i] ?? 0, duration - d - 0.05))) });
    clips = [at(0, 2, 0), at(2, 2, 1), at(4, 2, 2), at(8, 2, 3), at(10, 2, 0)]; end = 12;
    const late = more.detail ? 2 : 0; if (late) { for (const c of clips) if (c.t >= 8) c.t += 2; end = 14; add("detail", 6, 2, ""); }
    add("open", 0, 2, names.headline); add("beside", 4, 2, names.product); add("hero", 6 + late, 2, names.product); add("split", 8 + late, 2, names.product);
  }

  // Between scenes the picture punches in and out, at most every 1.3 seconds and always where a phrase starts.
  const cams: Plan["cams"] = []; let z = 0; const joins = more.joins ?? [], cam = (t: number, size?: number) => { cams.push({ t: r2(t), z: size ?? style.zooms[z++ % style.zooms.length] }); };
  for (const [i, s] of [...shots, null].entries()) {
    const before = shots[i - 1], a = before ? before.t + before.d : 0, b = s ? s.t : end;
    if (b - a > 0.1) { cam(a); let last = a; if (speech) for (const [t, join] of [...turns.map((t): [number, boolean] => [t, false]), ...joins.map((t): [number, boolean] => [t, true])].sort((x, y) => x[0] - y[0])) if (join ? t - last >= 0.4 && b - t >= 0.4 : t - last >= 1.3 && b - t >= 0.9 && !joins.some((j) => Math.abs(j - t) < 0.9)) { cam(t); last = t; } if (!speech) for (let t = a + 1; t < b - 0.5; t += 1) cam(t); }
    // Where a pause was taken out, the size changes too, so the join looks meant.
    if (s) { const size = s.kind === "beside" ? 1.22 : s.kind === "behind" ? 1.04 : 1; cam(s.t, size); if (s.kind !== "hero" && s.kind !== "detail") joins.filter((t) => t > s.t + 0.25 && t < s.t + s.d - 0.25).forEach((t, i) => cam(t, i % 2 ? size : size * 1.09)); }
  }
  const sounds: Plan["sounds"] = [{ t: 0.05, name: style.hook === "riser" ? "hit" : style.hook, gain: 0.55 }];
  for (const s of shots) {
    if (s.kind === "open") { sounds.push({ t: 0.35, name: "pop", gain: 0.5 }); continue; }
    const big = s.kind === "hero" || s.kind === "split"; sounds.push({ t: s.t - (big ? 0.2 : 0.05), name: big ? style.in : s.kind === "detail" ? "shutter" : style.side, gain: big ? 0.6 : 0.5 }); if (s.text) sounds.push({ t: s.t + 0.16, name: style.word, gain: 0.4 });
    if (s.kind === "detail") sounds.push({ t: s.t + s.d / 2 - 0.03, name: "shutter", gain: 0.3 });
    if (big && s.t + s.d < end - 0.2) sounds.push({ t: s.t + s.d - 0.15, name: style.out, gain: 0.42 });
  }
  for (const c of cams) if (c.t > 0.5 && !shots.some((s) => Math.abs(s.t - c.t) < 0.3 || Math.abs(s.t + s.d - c.t) < 0.3)) sounds.push({ t: c.t - 0.05, name: look === "spotlight" ? "tick" : "air", gain: 0.2 });
  sounds.push({ t: end - 0.95, name: "riser", gain: 0.3 }, { t: end, name: style.end, gain: 0.6 }, { t: end + 0.55, name: "sparkle", gain: 0.28 });
  return { total: r2(end + END), out: end, clips, voice, cams, shots, lines: rows, facts: [...known].sort((a, b) => b.score - a.score).slice(0, 3).sort((a, b) => a.s - b.s).map((f) => f.text), said: said?.lang ?? "", sounds: sounds.filter((s) => s.t >= 0).map((s) => ({ ...s, t: +s.t.toFixed(3) })) };
}

/** Mixes the reel's sound: the cleaned voice in front, music that makes room for it, and a sound on each change. */
export async function mixSound(voice: string | null, music: string, p: Plan, dest: string) {
  const T = p.total, has = !!(p.voice && voice), names = [...new Set(p.sounds.map((s) => s.name))], first = has ? 2 : 1, ms = (t: number) => Math.round(t * 1000);
  // Seconds 2 to 10 of every track are four whole bars, so they repeat without a seam.
  const g = [`[0:a]aresample=48000,aformat=channel_layouts=stereo,atrim=2:10,asetpts=PTS-STARTPTS,aloop=loop=-1:size=384000,atrim=0:${T},volume=${has ? 0.7 : 0.9}[m]`];
  names.forEach((n, i) => { const uses = p.sounds.filter((s) => s.name === n); g.push(`[${first + i}:a]aresample=48000,aformat=channel_layouts=stereo,asplit=${uses.length}${uses.map((_, k) => `[r${i}_${k}]`).join("")}`); uses.forEach((s, k) => g.push(`[r${i}_${k}]volume=${s.gain},adelay=${ms(s.t)}:all=1[e${i}_${k}]`)); });
  const all = names.flatMap((n, i) => p.sounds.filter((s) => s.name === n).map((_, k) => `[e${i}_${k}]`)); g.push(`${all.join("")}amix=inputs=${all.length}:normalize=0:duration=longest,apad=whole_dur=${T},atrim=0:${T}[fx]`);
  if (has) g.push(`[1:a]atrim=${p.voice!.from}:${p.voice!.from + p.voice!.d},asetpts=PTS-STARTPTS,aresample=48000,aformat=channel_layouts=stereo,afade=t=in:d=0.04,afade=t=out:st=${(p.voice!.d - 0.15).toFixed(2)}:d=0.15,apad=whole_dur=${T},asplit=3[v][k1][k2]`, "[m][k1]sidechaincompress=threshold=0.012:ratio=12:attack=40:release=550[low]", "[fx][k2]sidechaincompress=threshold=0.05:ratio=2.5:attack=5:release=200[fl]", "[low][fl][v]amix=inputs=3:normalize=0:duration=first[mix]");
  else g.push("[m][fx]amix=inputs=2:normalize=0:duration=first[mix]");
  g.push(`[mix]alimiter=limit=0.86:level=0,afade=t=out:st=${(T - 0.9).toFixed(2)}:d=0.9[a]`);
  await run("ffmpeg", ["-v", "error", "-y", "-i", music, ...(has ? [...LOCAL, "-i", voice!] : []), ...names.flatMap((n) => ["-i", join(TEMPLATE, "sounds", `${n}.m4a`)]), "-filter_complex", g.join(";"), "-map", "[a]", "-t", String(T), "-c:a", "aac", "-b:a", "224k", dest], { timeout: 60_000 });
}
