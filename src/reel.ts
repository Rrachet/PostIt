// Turns the finished prompt into a HyperFrames composition in one of the Template4U looks, and renders it.
import { copyFileSync, cpSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import sharp from "sharp";
import type { Lang } from "./catalogue.ts";
import { run } from "./media.ts";
import { hyperframes, type Style } from "./render.ts";
import { mixSound, type Plan, type Product, type Shape } from "./studio.ts";

const TEMPLATE = resolve(import.meta.dirname, "../template"), T4U = join(TEMPLATE, "template4u");
export const LOOK: Record<Style, string> = { food: "play", fashion: "warm", home: "swiss", services: "vignelli" };
export type Reel = { lang: Lang; style: Style; headline: string; product: string; closing: string; flip: number; music: string; shot: Product; video: string; refined: string; shape: Shape; plan: Plan };

/** A Template4U effect, made to work offline and on an upright screen. */
const effect = (name: string) => readFileSync(join(T4U, `${name}.html`), "utf8").replace(/<!--.*?-->/gs, "")
  .replace(/https:\/\/[^"')]+natural-paper\.png/, "media/grain.png").replace(/animation: grain-noise[^;]*;/, "").replace(/COLS = 16/, "COLS = 9").replace(/ROWS = 9;/, "ROWS = 16;")
  .replace("--grid-color: black", "--grid-color: #0a1e3d");

export async function compose(dir: string, r: Reel) {
  rmSync(dir, { recursive: true, force: true }); mkdirSync(join(dir, "media"), { recursive: true });
  cpSync(join(TEMPLATE, "fonts"), join(dir, "fonts"), { recursive: true }); copyFileSync(join(TEMPLATE, "gsap.min.js"), join(dir, "gsap.min.js")); copyFileSync(join(T4U, "swiss-grid.svg"), join(dir, "swiss-grid.svg"));
  copyFileSync(r.shot.file, join(dir, "media/product.png"));
  // The shadow is drawn once here, because blurring it again for every frame is slow.
  if (r.shot.kind === "free" || r.shot.kind === "stand") {
    const cut = await sharp(r.shot.file).resize(350, 350, { fit: "inside" }).ensureAlpha().extractChannel(3).toColourspace("b-w").raw().toBuffer({ resolveWithObject: true }), { width: sw, height: sh } = cut.info, pad = 40;
    const soft = await sharp(cut.data, { raw: { width: sw, height: sh, channels: 1 } }).extend({ top: pad, bottom: pad, left: pad, right: pad, background: "#000" }).blur(11).linear(0.34, 0).toColourspace("b-w").raw().toBuffer();
    const px = Buffer.alloc((sw + 2 * pad) * (sh + 2 * pad) * 4); for (let i = 0; i < px.length / 4; i++) px[i * 4 + 3] = soft[i];
    await sharp(px, { raw: { width: sw + 2 * pad, height: sh + 2 * pad, channels: 4 } }).extract({ left: pad / 2, top: pad / 2, width: sw + pad, height: sh + pad }).png().toFile(join(dir, "media/shadow.png"));
  } else await sharp({ create: { width: 2, height: 2, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } }).png().toFile(join(dir, "media/shadow.png"));
  const p = r.plan, look = LOOK[r.style], n = (x: number) => String(+x.toFixed(4));
  if (look === "warm") { const s = 400, b = Buffer.alloc(s * s, 0).map(() => Math.random() * 255); await sharp(b, { raw: { width: s, height: s, channels: 1 } }).png().toFile(join(dir, "media/grain.png")); }
  await Promise.all([
    mixSound(r.video, join(TEMPLATE, "music", `${r.music}.m4a`), p, join(dir, "media/sound.m4a")),
    ...p.clips.map((c, i) => run("ffmpeg", ["-v", "error", "-y", "-ss", n(c.from), "-i", r.refined, "-t", n(c.d + 0.1), "-an", "-c:v", "libx264", "-preset", "veryfast", "-crf", "15", "-g", "15", "-movflags", "+faststart", join(dir, `media/c${i}.mp4`)])),
  ]);
  const scene = `  <div id="show" class="scene clip" data-start="${n(p.show?.t ?? 0)}" data-duration="${n(p.show?.d ?? 0)}" data-track-index="1"><div class="back"></div><div class="item"><div class="pose"><img class="shade" src="media/shadow.png" alt=""><img src="media/product.png" alt=""><div class="shine"><div class="shimmer-sweep-target"></div></div></div></div><div class="fit" id="showText" data-max="230" data-min="64"><span></span></div></div>`;
  const clips = `  <div id="frame"></div>\n${p.clips.map((c, i) => `  <video id="take${i}" class="take clip" src="media/c${i}.mp4" muted playsinline data-start="${n(c.t)}" data-duration="${n(c.d)}" data-track-index="0"></video>`).join("\n")}\n  <div id="name"></div>`;
  const html = readFileSync(join(TEMPLATE, "reel.html"), "utf8")
    .replace("/*FONTS*/", () => readFileSync(join(TEMPLATE, "fonts.css"), "utf8")).replaceAll("/*TOTAL*/16", n(p.total)).replace("/*HOOK*/2", n(p.hook)).replace("/*OUTD*/3", n(p.total - p.out)).replace("/*OUT*/12", n(p.out))
    .replace("<!--CLIPS-->", () => clips).replace("<!--SHOW-->", () => p.show ? scene : "")
    .replace("<!--COMPONENTS-->", () => [effect("shimmer-sweep"), look === "warm" ? effect("grain-overlay") : "", look === "swiss" ? effect("grid-pixelate-wipe") : ""].join("\n"));
  writeFileSync(join(dir, "index.html"), html);
  writeFileSync(join(dir, "vars.json"), JSON.stringify({ look, flip: r.flip, lang: r.lang, headline: r.headline, product: r.product, closing: r.closing, kind: r.shot.kind,
    plan: JSON.stringify({ ...p, ratio: r.shot.ratio, shape: r.shape.h === 1920 ? "full" : r.shape.h === 1280 ? "tall" : "square" }) }));
}

export async function makeReel(dir: string, r: Reel, out: string, onProgress?: (p: number) => void) {
  await compose(dir, r);
  const tmp = join(dir, "out.mp4");
  await hyperframes(dir, ["render", ".", "-o", tmp, "--variables-file", "vars.json", "--strict-variables", "--fps", "30", "--video-bitrate", "10M"], (s) => { const m = [...s.matchAll(/(\d{1,3})\s?%/g)].pop(); if (m) onProgress?.(Math.min(99, Number(m[1]))); });
  const j = JSON.parse(await run("ffprobe", ["-v", "error", "-show_streams", "-show_format", "-of", "json", tmp])), v = j.streams.find((s: any) => s.codec_type === "video"), a = j.streams.find((s: any) => s.codec_type === "audio");
  if (!v || v.width !== 1080 || v.height !== 1920 || !a || Math.abs(Number(j.format.duration) - r.plan.total) > 0.25) throw new Error(`The finished file failed its check: ${v?.width}x${v?.height}, ${j.format.duration}s, sound ${!!a}`);
  // Copy, then swap into place, so nobody can open a half-written reel.
  copyFileSync(tmp, `${out}.part`); renameSync(`${out}.part`, out);
  return statSync(out).size;
}
