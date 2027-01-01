// Gets the owner's photo, video and voice ready for the reel.
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import sharp from "sharp";
import { config } from "./config.ts";
import { LOCAL, run, tone, type VideoInfo } from "./media.ts";
import type { Said } from "./words.ts";

/** free: the whole product stands on its own. stand: it runs off the bottom edge. frame: it runs off other edges, so it is shown in a window. photo: no clean cut-out, so the tidied photo is used. */
export type Product = { file: string; kind: "free" | "stand" | "frame" | "photo"; ratio: number; /** Close-ups of the product, ready to fill the screen. */ details?: string[] };

/** What a mask tells us about how the product sits in the photo. */
export function judge(mask: Uint8Array, w: number, h: number): { kind: Product["kind"]; box: { left: number; top: number; width: number; height: number } } {
  let on = 0, unsure = 0, l = w, r = -1, t = h, b = -1; const edge = { l: 0, r: 0, t: 0, b: 0 }, m = Math.max(2, Math.round(Math.min(w, h) * 0.006));
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const a = mask[y * w + x]; if (a > 50 && a < 205) unsure++; if (a < 128) continue;
    on++; if (x < l) l = x; if (x > r) r = x; if (y < t) t = y; if (y > b) b = y;
    if (x < m) edge.l++; if (x >= w - m) edge.r++; if (y < m) edge.t++; if (y >= h - m) edge.b++;
  }
  const all = { left: 0, top: 0, width: w, height: h };
  if (on < w * h * 0.025 || on > w * h * 0.93 || unsure > on * 0.3) return { kind: "photo", box: all };
  const cut = (n: number, side: number) => n / m > side * 0.03;
  // A small piece that runs off the edge is rarely the whole product, so the photo is shown as it is.
  if (cut(edge.l, h) || cut(edge.r, h) || cut(edge.t, w)) return { kind: on < w * h * 0.3 ? "photo" : "frame", box: all };
  const pad = Math.round(Math.max(r - l, b - t) * 0.01), left = Math.max(0, l - pad), top = Math.max(0, t - pad), stand = cut(edge.b, w);
  return { kind: stand ? "stand" : "free", box: { left, top, width: Math.min(w, r + pad + 1) - left, height: (stand ? h : Math.min(h, b + pad + 1)) - top } };
}

export type Spot = { left: number; top: number; width: number; height: number };
/** Finds up to two upright parts of the photo that are nearly all product and full of detail: the weave, the glaze, the grain. Empty when the photo is too small, or too plain, to stand so close. */
export function closeUps(grey: Uint8Array, mask: Uint8Array | null, w: number, h: number, scale: number, low = false): Spot[] {
  const sums = (f: (i: number, x: number, y: number) => number) => { const s = new Float64Array((w + 1) * (h + 1)); for (let y = 0; y < h; y++) for (let x = 0, row = 0; x < w; x++) { row += f(y * w + x, x, y); s[(y + 1) * (w + 1) + x + 1] = s[y * (w + 1) + x + 1] + row; } return (l: number, t: number, a: number, b: number) => (s[(t + b) * (w + 1) + l + a] - s[t * (w + 1) + l + a] - s[(t + b) * (w + 1) + l] + s[t * (w + 1) + l]) / (a * b); };
  const on = sums((i) => (!mask || mask[i] > 127 ? 1 : 0)), fine = sums((i, x, y) => (x && y ? Math.abs(grey[i] - grey[i - 1]) + Math.abs(grey[i] - grey[i - w]) : 0));
  let t = h, b = 0, l = w, r = 0; for (let i = 0; i < w * h; i++) if (!mask || mask[i] > 127) { const x = i % w, y = (i - x) / w; if (y < t) t = y; if (y > b) b = y; if (x < l) l = x; if (x > r) r = x; } if (r <= l || b <= t) return [];
  const all: (Spot & { v: number })[] = [];
  for (const share of [0.6, 0.5, 0.4, 0.32, 0.25]) {
    const a = Math.round(Math.min((r - l) * share, ((b - t) * 0.8 * 9) / 16)), c = Math.round((a * 16) / 9); if (a * scale < 400 || a < 12) continue; // any smaller and it blurs
    for (let y = t; y + c <= b + 1; y += 4) for (let x = l; x + a <= r + 1; x += 4) { if (low && y + c / 2 < t + (b - t) * 0.6) continue; const cover = on(x, y, a, c), v = fine(x, y, a, c); if (cover >= 0.74 && v >= 4) all.push({ left: x, top: y, width: a, height: c, v: v * cover ** 3 * (0.7 + share) }); }
  }
  all.sort((x, y) => y.v - x.v); const first = all[0]; if (!first) return [];
  const second = all.find((s) => s.v > first.v * 0.45 && Math.max(0, Math.min(s.left + s.width, first.left + first.width) - Math.max(s.left, first.left)) * Math.max(0, Math.min(s.top + s.height, first.top + first.height) - Math.max(s.top, first.top)) < s.width * s.height * 0.3);
  return [first, ...(second ? [second] : [])].map((s) => ({ left: Math.round(s.left * scale), top: Math.round(s.top * scale), width: Math.floor(s.width * scale), height: Math.floor(s.height * scale) }));
}
/** Makes the close-ups. A photo with a person in it gets none, because they are about the product and never about someone's body. */
export async function details(photo: string, maskFile: string | null, dir: string, low: boolean): Promise<string[]> {
  try {
    const seen = join(dir, "photo-faces.json"); rmSync(seen, { force: true }); await child("person.ts", ["faces", photo, seen], 30_000); const look = JSON.parse(readFileSync(seen, "utf8")); if (!look.frames || look.faces.length) return [];
    const { width = 1, height = 1 } = await sharp(photo).metadata(), k = Math.max(1, Math.max(width, height) / 360), w = Math.round(width / k), h = Math.round(height / k), small = (f: string) => sharp(f).resize(w, h, { fit: "fill" }).toColourspace("b-w").removeAlpha().raw().toBuffer();
    const spots = closeUps(await small(photo), maskFile ? await small(maskFile) : null, w, h, k, low);
    return await Promise.all(spots.map(async (s, i) => { const f = join(dir, `detail${i}.jpg`); await sharp(photo).removeAlpha().extract({ ...s, width: Math.min(s.width, width - s.left), height: Math.min(s.height, height - s.top) }).resize(1080, 1920, { fit: "cover", kernel: "lanczos3" }).modulate({ saturation: 1.05 }).sharpen({ sigma: 1.4, m1: 0.5, m2: 2 }).jpeg({ quality: 93 }).toFile(f); return f; }));
  } catch (e) { console.error("[studio] close-ups:", (e as Error).message); return []; }
}

/** Tidies the photo's light and colour, then lifts the product off its background. worn: someone may be wearing it, so close-ups stay on its lower part. */
export async function productShot(photo: string, dir: string, worn = false): Promise<Product> {
  const tidy = join(dir, "tidy.png"), maskFile = join(dir, "mask.png"), file = join(dir, "product.png"); rmSync(maskFile, { force: true });
  // Gentle on purpose: customers must recognise the product's real colour.
  await sharp(photo).resize(1800, 1800, { fit: "inside", withoutEnlargement: true }).normalise({ lower: 0.5, upper: 99.5 }).modulate({ saturation: 1.05 }).sharpen({ sigma: 1, m1: 0.4, m2: 1.6 }).png({ compressionLevel: 3 }).toFile(tidy);
  let found: ReturnType<typeof judge> | null = null;
  const { width: w, height: h } = (await sharp(tidy).metadata()) as { width: number; height: number };
  try {
    await run(process.execPath, ["--disable-warning=ExperimentalWarning", resolve(import.meta.dirname, "cutout.ts"), tidy, maskFile], { timeout: 90_000, env: { ...process.env, MALLOC_ARENA_MAX: "1", MALLOC_MMAP_THRESHOLD_: "65536", MALLOC_TRIM_THRESHOLD_: "65536" } });
    const mask = await sharp(maskFile).toColourspace("b-w").raw().toBuffer();
    found = judge(mask, w, h);
    if (found.kind !== "photo") {
      // Pull the edge in slightly, so no halo of the old background is left.
      const rgb = await sharp(tidy).removeAlpha().toColourspace("srgb").raw().toBuffer(), rgba = Buffer.alloc(w * h * 4);
      for (let i = 0; i < w * h; i++) { rgba[i * 4] = rgb[i * 3]; rgba[i * 4 + 1] = rgb[i * 3 + 1]; rgba[i * 4 + 2] = rgb[i * 3 + 2]; rgba[i * 4 + 3] = Math.max(0, Math.min(255, (mask[i] - 70) * 1.65)); }
      const cut = await sharp(rgba, { raw: { width: w, height: h, channels: 4 } }).png({ compressionLevel: 1 }).toBuffer();
      await sharp(cut).extract(found.box).resize(1400, 1400, { fit: "inside", withoutEnlargement: false, kernel: "lanczos3" }).png({ compressionLevel: 6 }).toFile(file);
    }
  } catch (e) { console.error("[studio] cut-out:", (e as Error).message); found = null; }
  if (!found || found.kind === "photo") { await sharp(tidy).resize(1400, 1400, { fit: "inside", withoutEnlargement: true }).png().toFile(file);
    // The outline can be good even when the cut-out isn't used, for example when the product runs off the photo.
    let near: string[] = []; if (found && existsSync(maskFile)) { const on = (await sharp(maskFile).resize(64, 64, { fit: "fill" }).toColourspace("b-w").raw().toBuffer()).filter((x) => x > 127).length / 4096; if (on > 0.08 && on < 0.9) near = await details(photo, maskFile, dir, worn); }
    return { file, kind: "photo", ratio: w / h, details: near }; }
  return { file, kind: found.kind, ratio: found.box.width / found.box.height, details: await details(photo, maskFile, dir, worn) };
}

/** A face, as shares of the picture's width and height, at one moment of the video. */
export type Face = { t: number; x: number; y: number; w: number; h: number };
const mid = (a: number[]) => a.sort((x, y) => x - y)[a.length >> 1];
/** Finds the face of whoever is talking. Empty when nobody is clearly in the picture, such as in a video of the product alone. */
export async function findFaces(video: string, dir: string): Promise<Face[]> {
  const dest = join(dir, "faces.json"); rmSync(dest, { force: true });
  try { await child("person.ts", ["faces", video, dest], 60_000); const f: { frames: number; faces: Face[] } = JSON.parse(readFileSync(dest, "utf8")); return f.faces.length < Math.max(4, f.frames * 0.5) || mid(f.faces.map((x) => x.h)) < 0.04 ? [] : f.faces; }
  catch (e) { console.error("[studio] faces:", (e as Error).message); return []; }
}
const child = (file: string, args: string[], timeout: number) => run(process.execPath, ["--disable-warning=ExperimentalWarning", resolve(import.meta.dirname, file), ...args], { timeout });

/** Where the video sits in the reel (w, h, top), and which part of it is used (cx, cy: the middle of that part). */
export type Shape = { w: number; h: number; top: number; cx: number; cy: number };
/** Upright video fills the screen, cut around the face. Sideways or very small video becomes a wide picture on a soft backdrop, so it isn't stretched until it blurs. */
export function shapeOf(i: VideoInfo, faces: Face[] = []): Shape {
  const r = i.width / i.height, used = Math.min(i.width, i.height * 0.5625), full = r < 0.95 && used >= 440, w = 1080, h = full ? 1920 : r < 0.95 ? 1350 : 1180;
  const cx = faces.length ? mid(faces.map((f) => f.x + f.w / 2)) : 0.5, cy = faces.length ? mid(faces.map((f) => f.y + f.h / 2)) + 0.12 : 0.5, sw = Math.min(1, (w / h) / r), sh = Math.min(1, r / (w / h));
  return { w, h, top: full ? 0 : 330, cx: Math.min(1 - sw / 2, Math.max(sw / 2, cx)), cy: Math.min(1 - sh / 2, Math.max(sh / 2, cy)) };
}
/** Moves the faces from the owner's picture to places on the 1080 by 1920 reel. */
export function placeFaces(faces: Face[], i: VideoInfo, s: Shape): Face[] {
  const k = Math.max(s.w / i.width, s.h / i.height), W = i.width * k, H = i.height * k;
  return faces.map((f) => ({ t: f.t, x: f.x * W - (s.cx * W - s.w / 2), y: f.y * H - (s.cy * H - s.h / 2) + s.top, w: f.w * W, h: f.h * H }));
}

/* ---- pauses ---- */
/** The parts of the video that stay, in order. Times are whole frames. */
export type Keep = { from: number; to: number }[];
const frame = (t: number) => Math.round(t * 30);
/** Leaves out long pauses, the way an editor would. Anything that might be a word stays: both the voice detector and the recognised words have to agree that it is quiet. Null when there is nothing to take out. */
export function keepTalk(speech: Speech, words: { s: number; e: number }[], duration: number): Keep | null {
  if (!speech?.runs?.length) return null;
  // The end of a recognised word is a generous guess, so a little comes off it. The voice detector still guards the real end.
  const all = [...speech.runs, ...words.map((w): [number, number] => [w.s, Math.max(w.s + 0.1, w.e - 0.2)])].filter(([a, b]) => b > a).sort((a, b) => a[0] - b[0]), talk: [number, number][] = [];
  for (const [a, b] of all) { const last = talk.at(-1); if (last && a - last[1] <= 0.45) last[1] = Math.max(last[1], b); else talk.push([a, b]); }
  // A very short piece between two cuts would only flicker, so it keeps the pause before it.
  for (let i = talk.length - 1; i > 0; i--) if (talk[i][1] - talk[i][0] < 0.7 || talk[i - 1][1] - talk[i - 1][0] < 0.7) { talk[i - 1][1] = Math.max(talk[i][1], talk[i - 1][1]); talk.splice(i, 1); }
  if (talk.length < 2) return null; const end = Math.floor(duration * 30) / 30;
  return talk.map(([a, b], i) => ({ from: frame(i ? a - 0.13 : Math.max(0, a - 0.35)) / 30, to: i < talk.length - 1 ? frame(b + 0.15) / 30 : Math.min(end, frame(b + 0.6) / 30) }));
}
/** Where a moment of the owner's video ends up once the pauses are gone. */
export function moved(keep: Keep, t: number): number { let at = 0; for (const k of keep) { if (t < k.from) return at; if (t <= k.to) return at + t - k.from; at += k.to - k.from; } return at; }
/** Moves everything that is timed to the video without its pauses. joins: where two pieces meet. */
export function tighten(keep: Keep | null, v: { duration: number; speech: Speech; said: Said | null }) {
  if (!keep || !v.speech) return { ...v, joins: [] as number[] }; const at = (t: number) => moved(keep, t); let n = 0;
  return { duration: keep.reduce((s, k) => s + k.to - k.from, 0), speech: { from: at(v.speech.from), to: at(v.speech.to) }, said: v.said && { ...v.said, words: v.said.words.map((w) => ({ ...w, s: at(w.s), e: at(w.e) })) }, joins: keep.slice(0, -1).map((k) => (n += k.to - k.from)) };
}
/** The same pieces of the voice, joined without clicks. Null if it can't be done, and then the video keeps its pauses too. */
export async function joinVoice(voice: string, keep: Keep, dir: string): Promise<string | null> {
  const dest = join(dir, "voice-tight.wav"), parts = keep.map((k, i) => { const d = k.to - k.from; return `[0:a]atrim=${k.from.toFixed(5)}:${k.to.toFixed(5)},asetpts=PTS-STARTPTS,apad=whole_dur=${d.toFixed(5)},afade=t=in:d=0.012,afade=t=out:st=${(d - 0.02).toFixed(5)}:d=0.02[p${i}]`; });
  try { rmSync(dest, { force: true }); await run("ffmpeg", ["-v", "error", "-y", ...LOCAL, "-i", voice, "-filter_complex", `${parts.join(";")};${keep.map((_, i) => `[p${i}]`).join("")}concat=n=${keep.length}:v=0:a=1[o]`, "-map", "[o]", "-c:a", "pcm_s16le", dest], { timeout: 30_000 }); return dest; }
  catch (e) { console.error("[studio] pauses:", (e as Error).message); return null; }
}

/** Steadies, cleans, sharpens and grades the whole video once. */
export async function refineVideo(src: string, info: VideoInfo, dir: string, dest: string, s = shapeOf(info), keep: Keep | null = null) {
  // Movement is limited to what the slight zoom hides, so no empty edge ever shows.
  const { w, h } = s, scale = Math.min(1, 1920 / Math.max(info.width, info.height)), shift = Math.max(4, Math.round(Math.min(info.width, info.height) * scale * 0.025)), base = `${tone(info.hdr)}fps=30,scale='min(iw,1920)':'min(ih,1920)':force_original_aspect_ratio=decrease:force_divisible_by=2,setsar=1`;
  // Phone videos from inside a shop are often dark. The middle tones are lifted by as much as this one needs, and the blacks stay black.
  let light = 1;
  try { const y = [...(await run("ffmpeg", ["-v", "error", ...LOCAL, "-i", src, "-an", "-vf", `${tone(info.hdr)}fps=1,scale=160:-2,signalstats,metadata=print:key=lavfi.signalstats.YAVG:file=-`, "-f", "null", "-"], { timeout: 40_000 })).matchAll(/YAVG=([\d.]+)/g)].map((m) => Number(m[1])); if (y.length) light = Math.min(1.35, Math.max(1, 1 + (105 - y.reduce((a, b) => a + b, 0) / y.length) / 130)); } catch { /* the light stays as it is */ }
  const small = Math.min(info.width, info.height) < 700, clean = small ? "hqdn3d=2.5:2:5:4,deblock=filter=weak:block=8" : "hqdn3d=1.8:1.5:4.5:4";
  const look = `${clean},scale=${w}:${h}:force_original_aspect_ratio=increase:flags=lanczos+accurate_rnd:out_color_matrix=bt709:out_range=tv,crop=${w}:${h}:'${s.cx.toFixed(4)}*iw-${w / 2}':'${s.cy.toFixed(4)}*ih-${h / 2}',cas=${small ? 0.65 : 0.5},unsharp=7:7:0.35:5:5:0,eq=gamma=${light.toFixed(3)}:contrast=1.05:saturation=1.1,curves=m='0/0 0.22/0.195 0.75/0.785 1/1',colorbalance=rm=0.015:bm=-0.02:rh=0.015:bh=-0.02,format=yuv420p${keep ? `,select='${keep.map((k) => `between(n,${frame(k.from)},${frame(k.to) - 1})`).join("+")}',setpts=N/(30*TB)` : ""}`;
  const out = ["-an", "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709", "-color_range", "tv", "-c:v", "libx264", "-preset", "veryfast", "-crf", "13", "-g", "15", "-movflags", "+faststart", dest];
  const go = (vf: string, rest: string[]) => run("ffmpeg", ["-v", "error", "-y", ...LOCAL, "-i", src, "-vf", vf, ...rest], { timeout: 180_000, cwd: dir });
  rmSync(join(dir, "steady.trf"), { force: true });
  try {
    await go(`${base},vidstabdetect=shakiness=6:accuracy=9:result=steady.trf`, ["-an", "-f", "null", "-"]);
    if (!existsSync(join(dir, "steady.trf"))) throw new Error("no motion data");
    await go(`${base},vidstabtransform=input=steady.trf:smoothing=18:optzoom=0:zoom=6:maxshift=${shift}:maxangle=0.012:interpol=bicubic,${look}`, out);
  } catch (e) { console.error("[studio] steadying:", (e as Error).message); await go(`${base},${look}`, out); }
}

/** Cuts the person out of the refined video for the moments when words stand behind them. Returns the files, or none if it can't be done. */
export async function cutPerson(refined: string, pieces: { from: number; d: number }[], s: Shape, dir: string): Promise<string[]> {
  if (!pieces.length) return []; const list = join(dir, "person.json"), files = pieces.map((_, i) => join(dir, `person${i}.webm`));
  try { writeFileSync(list, JSON.stringify(pieces.map((p, i) => ({ ...p, w: s.w, h: s.h, dest: files[i] })))); await child("person.ts", ["cut", refined, list], 150_000); return files; }
  catch (e) { console.error("[studio] person:", (e as Error).message); return []; }
}

/** FFmpeg's loudness measurements. Newer versions print more messages after them. */
export const measured = (log: string): Record<string, string> | null => { const all = log.match(/\{[^{}]*"input_i"[^{}]*\}/g); try { return all ? JSON.parse(all[all.length - 1]) : null; } catch { return null; } };

/** Takes the background noise out of the voice, then makes it clear, even and loud. If a step fails, the voice is kept as it was: only a video without sound gives null. */
export async function cleanVoice(video: string, dir: string): Promise<string | null> {
  const raw = join(dir, "voice-raw.wav"), quiet = join(dir, "voice-quiet.wav"), dest = join(dir, "voice.wav"); rmSync(dest, { force: true });
  try { await run("ffmpeg", ["-v", "error", "-y", ...LOCAL, "-i", video, "-map", "0:a:0", "-vn", "-ac", "1", "-ar", "48000", "-c:a", "pcm_s16le", raw], { timeout: 30_000 }); }
  catch (e) { if (!/matches no streams/.test((e as Error).message)) console.error("[studio] voice:", (e as Error).message); return null; }
  try {
    let from = quiet; try { await child("voice.ts", [raw, quiet], 90_000); } catch (e) { console.error("[studio] voice:", (e as Error).message); from = raw; }
    const shape = `highpass=f=85,${from === raw ? "afftdn=nr=14:nf=-32:tn=1," : ""}equalizer=f=280:t=q:w=1.1:g=-2.5,equalizer=f=3200:t=q:w=1:g=2.5,treble=f=9500:g=2,deesser=i=0.25,acompressor=threshold=0.09:ratio=3.2:attack=8:release=140:makeup=2`, level = "loudnorm=I=-14.5:TP=-1.5:LRA=8";
    // Measured first and then set in one step, so the level doesn't wander.
    const m = measured(await said(["-i", from, "-af", `${shape},${level}:print_format=json`, "-f", "null", "-"])); if (!m) console.error("[studio] voice: the loudness could not be measured");
    if (m && !Number.isFinite(Number(m.input_i))) return raw;
    await run("ffmpeg", ["-v", "error", "-y", "-i", from, "-af", `${shape},${level}${m ? `:measured_I=${m.input_i}:measured_TP=${m.input_tp}:measured_LRA=${m.input_lra}:measured_thresh=${m.input_thresh}:offset=${m.target_offset}:linear=true` : ""},aresample=48000,alimiter=limit=0.84:level=0`, "-c:a", "pcm_s16le", dest], { timeout: 60_000 });
    return dest;
  } catch (e) { console.error("[studio] voice:", (e as Error).message); return raw; }
}
/** FFmpeg prints its measurements as messages, so those are collected. */
async function said(args: string[]) { let s = ""; await run("ffmpeg", ["-hide_banner", "-nostats", ...args], { timeout: 60_000, onOut: (x) => { s += x; } }); return s; }

/** runs: every stretch that could be speech, even faint ones. */
export type Speech = { from: number; to: number; runs?: [number, number][] } | null;
/** Turns speech chances, one per 32 ms, into the stretch from the first word to the last. */
export function speechRange(p: number[], step = 0.032): Speech {
  const runs: [number, number][] = []; let at = -1;
  for (let i = 0; i <= p.length; i++) { if (p[i] > 0.35) { if (at < 0) at = i; } else if (at >= 0) { if ((i - at) * step >= 0.16) runs.push([at, i]); at = -1; } }
  const spoken = runs.reduce((s, [a, b]) => s + (b - a) * step, 0);
  if (spoken < 0.7) return null; const faint: [number, number][] = []; p.forEach((x, i) => { if (x <= 0.15) return; const last = faint.at(-1); if (last && i * step - last[1] < 0.001) last[1] = (i + 1) * step; else faint.push([i * step, (i + 1) * step]); });
  const from = runs[0][0] * step, to = runs.at(-1)![1] * step; return { from, to, runs: faint.filter(([a, b]) => b > from && a < to) };
}

let vad: Promise<any> | null = null;
export const loadVad = () => (vad ??= (async () => {
  const tf: any = await import("@huggingface/transformers"); tf.env.cacheDir = join(config.dataDir, "models"); tf.env.allowLocalModels = false;
  return { tf, model: await tf.AutoModel.from_pretrained("onnx-community/silero-vad", { config: { model_type: "custom" }, dtype: "fp32" }) }; // MIT licence
})().catch((e) => { vad = null; throw e; }));

/** Finds where someone is talking in the video, if anyone is. */
export async function findSpeech(video: string, dir: string): Promise<Speech> {
  const pcm = join(dir, "speech.f32");
  try {
    await run("ffmpeg", ["-v", "error", "-y", ...LOCAL, "-i", video, "-map", "0:a:0", "-vn", "-ac", "1", "-ar", "16000", "-af", "highpass=f=80,dynaudnorm=g=15", "-f", "f32le", pcm], { timeout: 30_000 });
    const b = readFileSync(pcm), a = new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + (b.byteLength & ~3)));
    const { tf, model } = await loadVad(), sr = new tf.Tensor("int64", [16000n], []), p: number[] = [];
    let state = new tf.Tensor("float32", new Float32Array(256), [2, 1, 128]);
    for (let i = 0; i + 512 <= a.length; i += 512) { const o = await model({ input: new tf.Tensor("float32", a.slice(i, i + 512), [1, 512]), sr, state }); state = o.stateN; p.push(o.output.data[0]); }
    return speechRange(p);
  } catch (e) { if (!/matches no streams/.test((e as Error).message)) console.error("[studio] speech:", (e as Error).message); return null; }
}

/** Writes down what is said in the video. The reel can still be made without it, so a failure only means no subtitles. */
export async function hearWords(speech: Speech, dir: string): Promise<Said | null> {
  if (!speech) return null; const dest = join(dir, "said.json"); rmSync(dest, { force: true });
  try {
    await run(process.execPath, ["--disable-warning=ExperimentalWarning", resolve(import.meta.dirname, "transcribe.ts"), join(dir, "speech.f32"), String(speech.from), String(speech.to), dest], { timeout: 60_000 });
    const said: Said = JSON.parse(readFileSync(dest, "utf8")); return said.words.length > 1 ? said : null;
  } catch (e) { console.error("[studio] words:", (e as Error).message); return null; }
}
