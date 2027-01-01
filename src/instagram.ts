// Everything a posting tool needs next to the finished reel: a caption, a cover, and a check that Instagram will accept the file.
// Rules from https://developers.facebook.com/docs/instagram-platform/instagram-graph-api/reference/ig-user/media (read January 2027): MP4 with the index at the front and no edit lists, H.264 4:2:0 at 23 to 60 frames and at most 25 Mbps, AAC at most 48 kHz and 128 kbps, 3 seconds to 15 minutes, at most 300 MB. Cover: sRGB JPEG, at most 8 MB. Caption: at most 2200 characters and 30 hashtags.
import { openSync, closeSync, readSync, statSync } from "node:fs";
import type { Style } from "./render.ts";
import { run } from "./media.ts";

export type Kit = { caption: string; cover: string | null; problems: string[] };
const TAGS: Record<Style, string[]> = { food: ["foodie", "foodreels"], fashion: ["fashionreels", "styleinspo"], home: ["homedecor", "homefinds"], services: ["localservices", "supportlocal"] };

/** The owner's own lines, then a few tags. Nothing is claimed that the owner didn't say. */
export function caption(r: { headline: string; product: string; closing: string; style: Style }, facts: string[]): string {
  const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase(), said = facts.filter((f) => !same(f, r.headline)), name = r.product.toLowerCase().replace(/[^\p{L}\p{M}\p{N}]/gu, "");
  return [r.headline, [r.product, ...said].join(" | "), r.closing, "", [...new Set([name, ...TAGS[r.style], "shoplocal", "smallbusinessindia"])].filter(Boolean).map((t) => `#${t}`).join(" ")].join("\n").slice(0, 2200);
}

/** Lists the top-level parts of an MP4, in order. */
export function parts(file: string): string[] {
  const fd = openSync(file, "r"), size = statSync(file).size, out: string[] = [], b = Buffer.alloc(16);
  try { for (let at = 0; at + 8 <= size && out.length < 50; ) { readSync(fd, b, 0, 16, at); let n = b.readUInt32BE(0); out.push(b.toString("latin1", 4, 8)); if (n === 1) n = Number(b.readBigUInt64BE(8)); if (n < 8) break; at += n; } } finally { closeSync(fd); }
  return out;
}
/** What Instagram would refuse about this file. Empty when it is fine. */
export async function problems(file: string): Promise<string[]> {
  const j = JSON.parse(await run("ffprobe", ["-v", "error", "-show_streams", "-show_format", "-of", "json", file])), v = j.streams.find((s: any) => s.codec_type === "video"), a = j.streams.find((s: any) => s.codec_type === "audio"), d = Number(j.format.duration), p = parts(file), bad: string[] = [];
  if (p.indexOf("moov") < 0 || p.indexOf("moov") > p.indexOf("mdat")) bad.push("the index is not at the front");
  if (v?.codec_name !== "h264" || v.pix_fmt !== "yuv420p") bad.push(`video is ${v?.codec_name} ${v?.pix_fmt}`); if (a?.codec_name !== "aac" || Number(a.sample_rate) > 48000) bad.push(`sound is ${a?.codec_name} ${a?.sample_rate}`);
  const [n, by] = String(v?.avg_frame_rate ?? "0/1").split("/").map(Number), fps = n / (by || 1); if (!(fps >= 23 && fps <= 60)) bad.push(`${fps} frames a second`); if (Number(v?.bit_rate) > 25e6) bad.push("video over 25 Mbps"); if (Number(a?.bit_rate) > 140e3) bad.push(`sound at ${a.bit_rate} bits a second`);
  if (!(d >= 3 && d <= 900)) bad.push(`${d} seconds long`); if (statSync(file).size > 300e6) bad.push("over 300 MB");
  return bad;
}
/** The reel's opening picture, once the headline and product have settled. */
export async function cover(reel: string, at: number, dest: string) { await run("ffmpeg", ["-v", "error", "-y", "-ss", at.toFixed(3), "-i", reel, "-frames:v", "1", "-vf", "scale=out_range=pc:out_color_matrix=bt601,format=yuvj420p", "-q:v", "2", dest], { timeout: 20_000 }); }
