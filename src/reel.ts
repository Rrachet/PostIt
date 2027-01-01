// Turns the finished prompt into a HyperFrames composition in one of the saved templates, and renders it.
import { copyFileSync, cpSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import sharp from "sharp";
import type { Lang } from "./catalogue.ts";
import { run } from "./media.ts";
import { mixSound, type Look, type Plan } from "./plan.ts";
import { hyperframes, type Style } from "./render.ts";
import { cutPerson, type Face, type Product, type Shape } from "./studio.ts";

const TEMPLATE = resolve(import.meta.dirname, "../template"), T4U = join(TEMPLATE, "template4u");
export const LOOK: Record<Style, Look> = { food: "sticker", fashion: "studio", home: "kinetic", services: "spotlight" };
export type Reel = { lang: Lang; style: Style; headline: string; product: string; closing: string; flip: number; music: string; shot: Product; voice: string | null; refined: string; shape: Shape; faces: Face[]; plan: Plan };

type Box = { x: number; y: number; w: number; h: number };
/** A face this large leaves no room for the product next to it, so the product gets half the screen instead. */
export const closeUp = (f: Box | null) => !!f && f.w > 400;
/** Where the face is during part of the reel. */
export function faceAt(faces: Face[], from: number, d: number): Box | null {
  let near = faces.filter((f) => f.t >= from - 0.2 && f.t <= from + d + 0.2); if (!near.length) near = [...faces].sort((a, b) => Math.abs(a.t - from) - Math.abs(b.t - from)).slice(0, 3); if (!near.length) return null;
  const m = (k: keyof Box) => Math.round(near.map((f) => f[k]).sort((a, b) => a - b)[near.length >> 1]); return { x: m("x"), y: m("y"), w: m("w"), h: m("h") };
}
/** The highest the hair reaches, so that words can start above it. */
export const headTop = (f: Box) => f.y - f.h * 0.38;

/** The product's own colour. The backdrops and key words are built from it. */
export async function tint(file: string): Promise<{ h: number; s: number; l: number }> {
  const { data, info } = await sharp(file).resize(90, 90, { fit: "inside" }).ensureAlpha().toColourspace("srgb").raw().toBuffer({ resolveWithObject: true }), bins = Array.from({ length: 24 }, () => ({ w: 0, x: 0, y: 0, s: 0 })); let light = 0, n = 0, colour = 0;
  for (let i = 0; i < data.length; i += info.channels) {
    if (data[i + 3] < 200) continue; const [r, g, b] = [data[i] / 255, data[i + 1] / 255, data[i + 2] / 255], hi = Math.max(r, g, b), lo = Math.min(r, g, b), c = hi - lo, l = (hi + lo) / 2; light += l; n++; if (c < 0.12) continue;
    const h = 60 * (hi === r ? ((g - b) / c + 6) % 6 : hi === g ? (b - r) / c + 2 : (r - g) / c + 4), k = bins[Math.floor(h / 15) % 24]; k.w += c; k.x += c * Math.cos((h * Math.PI) / 180); k.y += c * Math.sin((h * Math.PI) / 180); k.s += c * (c / (1 - Math.abs(2 * l - 1) + 1e-6)); colour += c;
  }
  const top = bins.reduce((a, b) => (b.w > a.w ? b : a)), l = n ? light / n : 0.5; if (!n || colour / n < 0.05) return { h: 36, s: 0, l };
  return { h: Math.round((Math.atan2(top.y, top.x) * 180) / Math.PI + 360) % 360, s: top.s / top.w, l };
}

/** Everything drawn from the product's outline: a shadow, a white sticker edge, and small copies that float at different depths. These are made once, because blurring again for every frame is slow. */
async function pieces(r: Reel, dir: string) {
  const at = (f: string) => join(dir, "media", f), clean = r.shot.kind === "free" || r.shot.kind === "stand"; copyFileSync(r.shot.file, at("product.png"));
  if (!clean) { const none = await sharp({ create: { width: 2, height: 2, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } }).png().toBuffer(); for (const f of ["shadow.png", "sticker.png", "bit.png", "bitblur.png"]) writeFileSync(at(f), none); return; }
  const small = await sharp(r.shot.file).resize(350, 350, { fit: "inside" }).ensureAlpha().extractChannel(3).toColourspace("b-w").raw().toBuffer({ resolveWithObject: true }), { width: sw, height: sh } = small.info, pad = 40;
  const soft = await sharp(small.data, { raw: { width: sw, height: sh, channels: 1 } }).extend({ top: pad, bottom: pad, left: pad, right: pad, background: "#000" }).blur(11).linear(0.4, 0).toColourspace("b-w").raw().toBuffer();
  const px = Buffer.alloc((sw + 2 * pad) * (sh + 2 * pad) * 4); for (let i = 0; i < px.length / 4; i++) px[i * 4 + 3] = soft[i];
  await sharp(px, { raw: { width: sw + 2 * pad, height: sh + 2 * pad, channels: 4 } }).extract({ left: pad / 2, top: pad / 2, width: sw + pad, height: sh + pad }).png().toFile(at("shadow.png"));
  // The sticker edge is the outline grown by blurring it and keeping everything it touched.
  const big = await sharp(r.shot.file).resize(1000, 1000, { fit: "inside" }).ensureAlpha().png().toBuffer({ resolveWithObject: true }), e = 40, W = big.info.width + 2 * e, H = big.info.height + 2 * e;
  const grown = await sharp(await sharp(big.data).extractChannel(3).toColourspace("b-w").raw().toBuffer(), { raw: { width: big.info.width, height: big.info.height, channels: 1 } }).extend({ top: e, bottom: e, left: e, right: e, background: "#000" }).blur(12).linear(9, -60).toColourspace("b-w").raw().toBuffer();
  const edge = Buffer.alloc(W * H * 4, 255); for (let i = 0; i < W * H; i++) edge[i * 4 + 3] = grown[i];
  await sharp(edge, { raw: { width: W, height: H, channels: 4 } }).composite([{ input: big.data, left: e, top: e }]).png({ compressionLevel: 6 }).toFile(at("sticker.png"));
  const bit = await sharp(r.shot.file).resize(240, 240, { fit: "inside" }).extend({ top: 40, bottom: 40, left: 40, right: 40, background: { r: 0, g: 0, b: 0, alpha: 0 } }).png().toBuffer(); await sharp(bit).blur(1.2).png().toFile(at("bit.png")); await sharp(bit).blur(8).png().toFile(at("bitblur.png"));
}

/** A Template4U effect, made to work offline. */
const effect = (name: string) => readFileSync(join(T4U, `${name}.html`), "utf8").replace(/<!--.*?-->/gs, "").replace(/https:\/\/[^"')]+natural-paper\.png/, "media/grain.png").replace(/animation: grain-noise[^;]*;/, "");

export async function compose(dir: string, r: Reel) {
  rmSync(dir, { recursive: true, force: true }); mkdirSync(join(dir, "media"), { recursive: true });
  cpSync(join(TEMPLATE, "fonts"), join(dir, "fonts"), { recursive: true }); copyFileSync(join(TEMPLATE, "gsap.min.js"), join(dir, "gsap.min.js"));
  const p = r.plan, look = LOOK[r.style], n = (x: number) => String(+x.toFixed(4)), src = (t: number) => { const c = p.clips.findLast((c) => t >= c.t - 0.01) ?? p.clips[0]; return c.from + t - c.t; };
  // Words go behind the person only when there is room above their head.
  const shots = p.shots.map((s) => { const face = faceAt(r.faces, src(s.t), s.d); return { ...s, kind: s.kind === "beside" && closeUp(face) ? "split" as const : s.kind, face, top: face ? headTop(face) : 0, who: !!face && (s.kind === "open" || s.kind === "behind") && headTop(face) >= 340 }; });
  const cams = p.cams.map((c, i) => ({ ...c, z: shots.some((s) => s.kind === "split" && p.shots.some((o) => o.t === s.t && o.kind === "beside") && c.t >= s.t - 0.01 && c.t < s.t + s.d - 0.01) ? 1 : c.z, face: faceAt(r.faces, src(c.t), Math.min(1.5, (p.cams[i + 1]?.t ?? p.out) - c.t)) })), behind = shots.filter((s) => s.who);
  { const s = 300, b = Buffer.alloc(s * s, 0).map(() => 90 + Math.random() * 76); await sharp(b, { raw: { width: s, height: s, channels: 1 } }).png().toFile(join(dir, "media/grain.png")); }
  const [colour, people] = await Promise.all([tint(r.shot.file), cutPerson(r.refined, behind.map((s) => ({ from: src(s.t), d: s.d + 0.1 })), r.shape, dir), pieces(r, dir),
    mixSound(r.voice, join(TEMPLATE, "music", `${r.music}.m4a`), p, join(dir, "media/sound.m4a")),
    run("ffmpeg", ["-v", "error", "-y", "-ss", n(p.clips[0].from + 1), "-i", r.refined, "-frames:v", "1", "-vf", "scale=108:192:force_original_aspect_ratio=increase,crop=108:192,gblur=sigma=7,scale=1080:1920:flags=bicubic,eq=brightness=-0.12:saturation=1.2", "-q:v", "3", join(dir, "media/back.jpg")])]);
  copyFileSync(r.refined, join(dir, "media/video.mp4")); const details = r.shot.details ?? []; details.forEach((f, i) => copyFileSync(f, join(dir, `media/detail${i}.jpg`)));
  const video = (cls: string, file: string, t: number, d: number, track: number, from = 0) => `<video id="${cls}${track}-${n(t).replace(".", "_")}" class="${cls} clip" src="${file}" muted playsinline data-start="${n(t)}" data-duration="${n(d)}" data-media-start="${n(from)}" data-track-index="${track}"></video>`;
  const html = readFileSync(join(TEMPLATE, "reel.html"), "utf8").replace("/*FONTS*/", () => readFileSync(join(TEMPLATE, "fonts.css"), "utf8") + readFileSync(join(TEMPLATE, "reel-fonts.css"), "utf8")).replaceAll("/*TOTAL*/16", n(p.total))
    .replace("<!--CLIPS-->", () => p.clips.map((c) => video("take", "media/video.mp4", c.t, c.d, 0, c.from)).join("")).replace("<!--PEOPLE-->", () => people.map((f, i) => video("who", (renameSync(f, join(dir, `media/p${i}.webm`)), `media/p${i}.webm`), behind[i].t, behind[i].d, 1)).join(""))
    .replace("<!--COMPONENTS-->", () => [effect("shimmer-sweep"), look === "studio" ? effect("grain-overlay") : ""].join("\n"));
  writeFileSync(join(dir, "index.html"), html);
  if (!people.length) for (const s of shots) s.who = false;
  writeFileSync(join(dir, "vars.json"), JSON.stringify({ look, flip: r.flip, lang: r.lang, headline: r.headline, product: r.product, closing: r.closing, kind: r.shot.kind, plan: JSON.stringify({ ...p, shots, cams, ratio: r.shot.ratio, details: details.length, shape: r.shape, tint: colour }) }));
}

export async function makeReel(dir: string, r: Reel, out: string, onProgress?: (p: number) => void) {
  await compose(dir, r);
  const tmp = join(dir, "out.mp4");
  await hyperframes(dir, ["render", ".", "-o", tmp, "--variables-file", "vars.json", "--strict-variables", "--fps", "30", "--video-bitrate", "14M"], (s) => { const m = [...s.matchAll(/(\d{1,3})\s?%/g)].pop(); if (m) onProgress?.(Math.min(99, Number(m[1]))); });
  const j = JSON.parse(await run("ffprobe", ["-v", "error", "-show_streams", "-show_format", "-of", "json", tmp])), v = j.streams.find((s: any) => s.codec_type === "video"), a = j.streams.find((s: any) => s.codec_type === "audio");
  if (!v || v.width !== 1080 || v.height !== 1920 || !a || Math.abs(Number(j.format.duration) - r.plan.total) > 0.25) throw new Error(`The finished file failed its check: ${v?.width}x${v?.height}, ${j.format.duration}s, sound ${!!a}`);
  // Instagram wants the index at the front, no edit lists, and 128 kbps sound. Made beside the old one and then swapped, so nobody can open a half-written reel.
  await run("ffmpeg", ["-v", "error", "-y", "-i", tmp, "-map", "0:v:0", "-map", "0:a:0", "-c:v", "copy", "-c:a", "aac", "-b:a", "128k", "-use_editlist", "0", "-movflags", "+faststart+negative_cts_offsets", "-f", "mp4", `${out}.part`], { timeout: 30_000 }); renameSync(`${out}.part`, out);
  return statSync(out).size;
}
