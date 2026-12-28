import { cpSync, mkdirSync, readFileSync, writeFileSync, copyFileSync, rmSync, statSync, renameSync } from "node:fs";
import { join, resolve } from "node:path";
import { createRequire } from "node:module";
import sharp from "sharp";
import type { Lang } from "./catalogue.ts";
import { cutMoment, run, type VideoInfo } from "./media.ts";

export type Style = "food" | "fashion" | "home" | "services";
export const STYLES: Style[] = ["food", "fashion", "home", "services"];
export const TRACKS: Record<Style, string[]> = {
  food: ["bazaar", "tadka", "sunday"], fashion: ["resham", "mehfil", "tadka"],
  home: ["sunday", "shutter", "bazaar"], services: ["shutter", "sunday", "tadka"],
};
export type ReelInput = {
  photo: string; video: string; info: VideoInfo; moments: number[]; music: string;
  style: Style; palette: number; lang: Lang; headline: string; product: string; price: string; offer: string;
  shop: string; area: string; phone: string;
  /** Last line of the reel. When set, it takes the place of the shop name and WhatsApp button. */
  closing?: string; focus: { x: number; y: number } | null;
};

const TEMPLATE = resolve(import.meta.dirname, "../template");
const HF = createRequire(import.meta.url).resolve("hyperframes/package.json").replace(/package\.json$/, "");
const hfBin = () => { const bin = JSON.parse(readFileSync(join(HF, "package.json"), "utf8")).bin; return join(HF, typeof bin === "string" ? bin : bin.hyperframes); };

/** Where to place the photo so a crop of this shape keeps the most interesting part, such as a face or the product. */
async function placeIn(photo: string, w: number, h: number): Promise<string> {
  const { width, height } = await sharp(photo).metadata();
  const s = Math.max(w / width!, h / height!), spareX = Math.round(width! * s) - w, spareY = Math.round(height! * s) - h;
  const { info } = await sharp(photo).resize(w, h, { fit: "cover", position: "attention" }).raw().toBuffer({ resolveWithObject: true });
  const pct = (off: number | undefined, spare: number) => spare > 2 ? Math.min(100, Math.max(0, Math.round(Math.abs(off ?? 0) / spare * 100))) : 50;
  return `${pct(info.cropOffsetLeft, spareX)}% ${pct(info.cropOffsetTop, spareY)}%`;
}

/** Lays out one reel's folder: the template, its media and the values to show. */
export async function prepare(dir: string, r: ReelInput) {
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(join(dir, "media"), { recursive: true });
  cpSync(join(TEMPLATE, "fonts"), join(dir, "fonts"), { recursive: true });
  copyFileSync(join(TEMPLATE, "gsap.min.js"), join(dir, "gsap.min.js"));
  const hasOffer = !!(r.price || r.offer);
  let html = readFileSync(join(TEMPLATE, "index.html"), "utf8")
    .replace("/*FONTS*/", () => readFileSync(join(TEMPLATE, "fonts.css"), "utf8"))
    .replace("/*TAGDUR*/8", hasOffer ? "6" : "8");
  html = hasOffer ? html.replace(/<!--M4-->.*?<!--\/M4-->/s, "") : html.replace(/<!--OFFER-->.*?<!--\/OFFER-->/s, "");
  writeFileSync(join(dir, "index.html"), html);
  copyFileSync(r.photo, join(dir, "media/photo.jpg"));
  copyFileSync(join(TEMPLATE, "music", `${r.music}.m4a`), join(dir, "media/music.m4a"));
  await Promise.all(r.moments.slice(0, hasOffer ? 3 : 4).map((t, i) => cutMoment(r.video, t, r.info, join(dir, `media/m${i + 1}.mp4`))));
  const fixed = r.focus ? `${Math.round(r.focus.x * 100)}% ${Math.round(r.focus.y * 100)}%` : null;
  const [hookAt, prodAt, ctaAt] = await Promise.all([[1080, 1920], [900, 880], [1080, 520]].map(async ([w, h]) => fixed ?? placeIn(r.photo, w, h)));
  writeFileSync(join(dir, "vars.json"), JSON.stringify({
    style: r.style, palette: r.palette, lang: r.lang, headline: r.headline, product: r.product, price: r.price, offer: r.offer,
    shop: r.shop, area: r.area, phone: r.phone, closing: r.closing ?? "", cta: r.lang === "hi" ? "WhatsApp करें" : "WhatsApp us", hookAt, prodAt, ctaAt,
  }));
}

export async function hyperframes(dir: string, args: string[], onOut?: (s: string) => void) {
  return run(process.execPath, [hfBin(), ...args], {
    cwd: dir, timeout: 8 * 60_000, onOut,
    // No usage reporting and no update checks.
    env: { ...process.env, HYPERFRAMES_NO_TELEMETRY: "1", DO_NOT_TRACK: "1", HYPERFRAMES_NO_UPDATE_CHECK: "1", CI: "1" },
  });
}

export async function render(dir: string, r: ReelInput, out: string, cover: string, onProgress?: (p: number) => void) {
  await prepare(dir, r);
  const tmp = join(dir, "out.mp4");
  await hyperframes(dir, ["render", ".", "-o", tmp, "--variables-file", "vars.json", "--strict-variables", "--fps", "30", "--crf", "20"], (s) => {
    const m = [...s.matchAll(/(\d{1,3})\s?%/g)].pop();
    if (m) onProgress?.(Math.min(99, Number(m[1])));
  });
  const j = JSON.parse(await run("ffprobe", ["-v", "error", "-show_streams", "-show_format", "-of", "json", tmp]));
  const v = j.streams.find((s: any) => s.codec_type === "video"), a = j.streams.find((s: any) => s.codec_type === "audio");
  if (!v || v.width !== 1080 || v.height !== 1920 || !a || Math.abs(Number(j.format.duration) - 16) > 0.25)
    throw new Error(`The finished file failed its check: ${v?.width}x${v?.height}, ${j.format.duration}s, sound ${!!a}`);
  await run("ffmpeg", ["-v", "error", "-y", "-ss", "1.2", "-i", tmp, "-frames:v", "1", "-vf", "scale=720:-2", "-q:v", "3", join(dir, "cover.jpg")]);
  // Copy, then swap into place, so nobody can open a half-written reel.
  copyFileSync(tmp, `${out}.part`); renameSync(`${out}.part`, out);
  copyFileSync(join(dir, "cover.jpg"), cover);
  return statSync(out).size;
}
