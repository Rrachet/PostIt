// Gets the owner's photo, video and voice ready for the reel.
import { existsSync, readFileSync, rmSync } from "node:fs";
import { join, resolve } from "node:path";
import sharp from "sharp";
import { config } from "./config.ts";
import { LOCAL, run, tone, type VideoInfo } from "./media.ts";
import { facts, lines, type Fact, type Said } from "./words.ts";

/** free: the whole product stands on its own. stand: it runs off the bottom edge. frame: it runs off other edges, so it is shown in a window. photo: no clean cut-out, so the tidied photo is used. */
export type Product = { file: string; kind: "free" | "stand" | "frame" | "photo"; ratio: number };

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
  if (cut(edge.l, h) || cut(edge.r, h) || cut(edge.t, w)) return { kind: "frame", box: all };
  const pad = Math.round(Math.max(r - l, b - t) * 0.01), left = Math.max(0, l - pad), top = Math.max(0, t - pad), stand = cut(edge.b, w);
  return { kind: stand ? "stand" : "free", box: { left, top, width: Math.min(w, r + pad + 1) - left, height: (stand ? h : Math.min(h, b + pad + 1)) - top } };
}

/** Tidies the photo's light and colour, then lifts the product off its background. */
export async function productShot(photo: string, dir: string): Promise<Product> {
  const tidy = join(dir, "tidy.png"), maskFile = join(dir, "mask.png"), file = join(dir, "product.png");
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
  if (!found || found.kind === "photo") { await sharp(tidy).resize(1400, 1400, { fit: "inside", withoutEnlargement: true }).png().toFile(file); return { file, kind: "photo", ratio: w / h }; }
  return { file, kind: found.kind, ratio: found.box.width / found.box.height };
}

export type Shape = { w: number; h: number };
/** Sharp upright video fills the screen. Anything smaller sits in a card, so it isn't stretched until it blurs. */
export function shapeOf(i: VideoInfo): Shape {
  const r = i.width / i.height;
  return r < 0.65 && i.width >= 700 ? { w: 1080, h: 1920 } : r < 0.9 ? { w: 960, h: 1280 } : { w: 960, h: 960 };
}

/** Steadies, cleans, sharpens and balances the whole video once. The reel's pieces are cut from the result. */
export async function refineVideo(src: string, info: VideoInfo, dir: string, dest: string) {
  // Movement is limited to what the slight zoom hides, so no empty edge ever shows.
  const { w, h } = shapeOf(info), scale = Math.min(1, 1920 / Math.max(info.width, info.height)), shift = Math.max(4, Math.round(Math.min(info.width, info.height) * scale * 0.025)), base = `${tone(info.hdr)}fps=30,scale='min(iw,1920)':'min(ih,1920)':force_original_aspect_ratio=decrease:force_divisible_by=2,setsar=1`;
  const look = `scale=${w}:${h}:force_original_aspect_ratio=increase:flags=lanczos+accurate_rnd:out_color_matrix=bt709:out_range=tv,crop=${w}:${h},cas=0.5,normalize=smoothing=120:strength=0.18:independence=0,eq=saturation=1.03,format=yuv420p`;
  const out = ["-an", "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709", "-color_range", "tv", "-c:v", "libx264", "-preset", "veryfast", "-crf", "15", "-g", "15", "-movflags", "+faststart", dest];
  const go = (vf: string, rest: string[]) => run("ffmpeg", ["-v", "error", "-y", ...LOCAL, "-i", src, "-vf", vf, ...rest], { timeout: 150_000, cwd: dir });
  try {
    await go(`${base},vidstabdetect=shakiness=6:accuracy=9:result=steady.trf`, ["-an", "-f", "null", "-"]);
    if (!existsSync(join(dir, "steady.trf"))) throw new Error("no motion data");
    await go(`${base},vidstabtransform=input=steady.trf:smoothing=14:optzoom=0:zoom=9:maxshift=${shift}:maxangle=0.012:interpol=bicubic,hqdn3d=1.5:1.5:4:4,${look}`, out);
  } catch (e) { console.error("[studio] steadying:", (e as Error).message); await go(`${base},hqdn3d=1.5:1.5:4:4,${look}`, out); }
}

export type Speech = { from: number; to: number } | null;
/** Turns speech chances, one per 32 ms, into the stretch from the first word to the last. */
export function speechRange(p: number[], step = 0.032): Speech {
  const runs: [number, number][] = []; let at = -1;
  for (let i = 0; i <= p.length; i++) { if (p[i] > 0.35) { if (at < 0) at = i; } else if (at >= 0) { if ((i - at) * step >= 0.16) runs.push([at, i]); at = -1; } }
  const spoken = runs.reduce((s, [a, b]) => s + (b - a) * step, 0);
  return spoken < 0.7 ? null : { from: runs[0][0] * step, to: runs.at(-1)![1] * step };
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

type Clip = { t: number; d: number; from: number };
export type Line = { t: number; d: number; words: { w: string; t: number; hot: boolean }[] };
/** big: facts shown large as they are spoken. lines: subtitles. facts: what the last scene repeats. */
export type Plan = { total: number; hook: number; out: number; show: { t: number; d: number; text?: string } | null; clips: Clip[]; voice: { t: number; from: number; d: number } | null; big: { t: number; d: number; text: string }[]; lines: Line[]; facts: string[]; said: string };
const r2 = (n: number) => Math.round(n * 30) / 30; // whole frames
/** Lays out the reel. With a voice, the video runs in step with it from start to end, and the scenes follow what is said. Without one, it cuts between the best shots. */
export function planReel(duration: number, speech: Speech, moments: number[], said: Said | null = null): Plan {
  if (speech) {
    const from = r2(Math.max(0, speech.from - 0.2)), d = r2(Math.min(duration, speech.to + 0.4) - from), start = 0.4, end = r2(start + d), hook = r2(Math.min(said ? 1.8 : 2.2, start + d * 0.4));
    const at = (t: number, d: number) => ({ t: r2(t), d: r2(d), from: r2(from + t - start) }), body = end - hook, when = (s: number) => s - from + start, len = 2.4;
    const known = said ? facts(said.words) : [], best = [...known].sort((a, b) => b.score - a.score);
    // The product comes back on screen as the strongest fact is spoken.
    const star = best.find((f) => when(f.s) - 0.15 >= hook + 1.2 && when(f.s) - 0.15 + len <= end - 0.8);
    const show = star ? { t: r2(when(star.s) - 0.15), d: len, text: star.text } : body > 7 ? { t: r2(hook + body * 0.55), d: len } : null;
    const clips = show ? [at(hook, show.t - hook), at(show.t + show.d, end - show.t - show.d)] : [at(hook, body)], big: Plan["big"] = [];
    for (const f of known) {
      if (f === star) continue;
      for (const c of clips) {
        const t = r2(Math.max(when(f.s) - 0.1, c.t + 0.25, big.length ? big.at(-1)!.t + big.at(-1)!.d + 0.1 : 0)), stop = r2(Math.min(t + 2.3, c.t + c.d - 0.1));
        if (when(f.s) < c.t + c.d - 0.3 && t - when(f.s) < 1.6 && stop - t >= 1) { big.push({ t, d: r2(stop - t), text: f.text }); break; }
      }
    }
    const inFact = (s: number) => known.some((f: Fact) => s >= f.s - 0.01 && s < f.e), rows = said ? lines(said.words) : [];
    const text = rows.map((l, i): Line => {
      const t = r2(Math.max(0, when(l[0].s) - 0.06)), next = i + 1 < rows.length ? r2(Math.max(0, when(rows[i + 1][0].s) - 0.06)) : end, stop = Math.min(next, when(l.at(-1)!.e) + 0.5, end);
      return { t, d: r2(Math.max(0.2, stop - t)), words: l.map((x) => ({ w: x.w, t: Math.max(t, when(x.s) - 0.04), hot: inFact(x.s) })) };
    }).filter((l) => l.t < end - 0.1);
    return { total: r2(end + 3.2), hook, out: end, show, voice: { t: start, from, d }, clips, big, lines: text, facts: known.filter((f) => best.slice(0, 3).includes(f)).map((f) => f.text), said: said?.lang ?? "" };
  }
  const hook = 2, show = { t: 6, d: 2 }, clip = (t: number, i: number) => ({ t, d: 2, from: Math.max(0, Math.min(moments[i], duration - 2.05)) });
  return { total: 15.5, hook, show, out: 12, voice: null, clips: [clip(2, 0), clip(4, 1), clip(8, 2), clip(10, 3)], big: [], lines: [], facts: [], said: "" };
}

/** Mixes the reel's sound: the owner's voice, cleaned and made louder, over music that drops while they talk. */
export async function mixSound(video: string, music: string, p: Plan, dest: string) {
  const T = p.total, out = `afade=t=out:st=${(T - 0.9).toFixed(2)}:d=0.9`;
  // Seconds 2 to 10 of every track are four whole bars, so they repeat without a seam.
  const bed = `[0:a]aresample=48000,atrim=2:10,asetpts=PTS-STARTPTS,aloop=loop=-1:size=384000,atrim=0:${T}`;
  const graph = !p.voice ? `${bed},${out}[a]` : `${bed},volume=0.75[m];
[1:a:0]atrim=${p.voice.from}:${p.voice.from + p.voice.d},asetpts=PTS-STARTPTS,aresample=48000,aformat=channel_layouts=stereo,highpass=f=85,afftdn=nr=14:nf=-32:tn=1,loudnorm=I=-15:TP=-2:LRA=7,aresample=48000,afade=t=in:d=0.08,afade=t=out:st=${(p.voice.d - 0.15).toFixed(2)}:d=0.15,adelay=${Math.round(p.voice.t * 1000)}:all=1,apad=whole_dur=${T},asplit[v][key];
[m][key]sidechaincompress=threshold=0.012:ratio=14:attack=60:release=700[low];[low][v]amix=inputs=2:normalize=0:duration=first,alimiter=limit=0.89:level=0,${out}[a]`;
  await run("ffmpeg", ["-v", "error", "-y", "-i", music, ...(p.voice ? [...LOCAL, "-i", video] : []), "-filter_complex", graph.replace(/\n/g, ""), "-map", "[a]", "-t", String(T), "-c:a", "aac", "-b:a", "192k", dest], { timeout: 60_000 });
}
