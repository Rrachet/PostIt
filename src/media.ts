import { spawn } from "node:child_process";
import sharp from "sharp";
import { config } from "./config.ts";

/** Something is wrong with the owner's file. The message is shown to them. */
export class UserError extends Error {}

export function run(cmd: string, args: string[], opts: { timeout?: number; cwd?: string; env?: NodeJS.ProcessEnv; onOut?: (s: string) => void } = {}): Promise<string> {
  return new Promise((ok, fail) => {
    // Arguments are passed as a list, so file names and text never reach a shell.
    const p = spawn(cmd, args, { cwd: opts.cwd, env: opts.env ?? process.env, stdio: ["ignore", "pipe", "pipe"], detached: process.platform !== "win32" });
    let out = "", err = "", late = false;
    const timer = setTimeout(() => {
      late = true;
      try { process.platform === "win32" ? p.kill("SIGKILL") : process.kill(-p.pid!, "SIGKILL"); } catch { /* already gone */ }
    }, opts.timeout ?? 120_000);
    p.stdout.on("data", (d) => { out += d; opts.onOut?.(String(d)); });
    p.stderr.on("data", (d) => { err = (err + d).slice(-6000); opts.onOut?.(String(d)); });
    p.on("error", (e) => { clearTimeout(timer); fail(e); });
    p.on("close", (code) => {
      clearTimeout(timer);
      if (code === 0 && !late) ok(out);
      else fail(new Error(`${cmd} ${late ? "took too long" : `exited with ${code}`}: ${(err || out).slice(-1500)}`));
    });
  });
}

// Only read local files, whatever an uploaded file claims to contain.
export const LOCAL = ["-protocol_whitelist", "file"];

export type VideoInfo = { duration: number; width: number; height: number; hdr: boolean };

export async function probeVideo(path: string): Promise<VideoInfo> {
  let j: any;
  try {
    j = JSON.parse(await run("ffprobe", ["-v", "error", ...LOCAL, "-show_streams", "-show_format", "-of", "json", path], { timeout: 30_000 }));
  } catch { throw new UserError("We couldn't open that video. Record it again with your phone camera and add the new one."); }
  const formats = String(j.format?.format_name ?? "").split(",");
  const s = j.streams?.find((x: any) => x.codec_type === "video" && !x.disposition?.attached_pic);
  if (!s || !formats.some((f) => ["mov", "mp4", "matroska", "webm"].includes(f)))
    throw new UserError("That file isn't a video we can use. Add an MP4 or MOV from your phone.");
  const duration = Number(j.format?.duration ?? s.duration);
  if (!Number.isFinite(duration)) throw new UserError("We couldn't read that video. Record it again and add the new one.");
  if (duration < config.minVideo - 0.3) throw new UserError(`That video is ${Math.floor(duration)} seconds. Add one between ${config.minVideo} and ${config.maxVideo} seconds.`);
  if (duration > config.maxVideo + 0.9) throw new UserError(`That video is ${Math.round(duration)} seconds. Trim it to ${config.maxVideo} seconds or less and add it again.`);
  const rot = Math.abs(Number(s.side_data_list?.find((d: any) => d.rotation !== undefined)?.rotation ?? 0)) % 180;
  const [width, height] = rot === 90 ? [s.height, s.width] : [s.width, s.height];
  return { duration, width, height, hdr: ["smpte2084", "arib-std-b67"].includes(s.color_transfer) };
}

/** Straightens the photo, strips location data and saves a sensible size. */
export async function preparePhoto(src: string, dest: string) {
  try {
    const img = sharp(src, { limitInputPixels: 120_000_000, failOn: "error" });
    const meta = await img.metadata();
    if (!["jpeg", "png", "webp"].includes(meta.format ?? "")) throw new Error("format");
    if (Math.min(meta.width ?? 0, meta.height ?? 0) < 300) throw new UserError("That photo is too small to look good. Take a new one with your phone camera.");
    await img.rotate().flatten({ background: "#ffffff" }).resize(2560, 2560, { fit: "inside", withoutEnlargement: true }).jpeg({ quality: 90 }).toFile(dest);
  } catch (e) {
    if (e instanceof UserError) throw e;
    throw new UserError("We couldn't open that photo. Add a JPG or PNG from your phone.");
  }
}

export const tone = (hdr: boolean) => hdr ? "zscale=t=linear:npl=100,tonemap=hable:desat=0,zscale=p=bt709:t=bt709:m=bt709:r=tv," : "";

/** One small still every half second. Returns their times. */
export async function stills(video: string, dir: string, info: VideoInfo): Promise<{ t: number; file: string }[]> {
  await run("ffmpeg", ["-v", "error", "-y", ...LOCAL, "-i", video, "-an", "-vf", `${tone(info.hdr)}fps=2,scale=512:512:force_original_aspect_ratio=decrease,format=yuvj420p`, "-q:v", "4", `${dir}/still-%03d.jpg`], { timeout: 90_000 });
  const { readdirSync } = await import("node:fs");
  return readdirSync(dir).filter((f) => /^still-\d+\.jpg$/.test(f)).sort().map((f, i) => ({ t: i * 0.5, file: `${dir}/${f}` }));
}

/** Cuts a silent 2 second vertical piece. Sideways video sits on a blurred copy of itself. */
export async function cutMoment(video: string, start: number, info: VideoInfo, dest: string) {
  const at = Math.max(0, Math.min(start, info.duration - 2.05));
  const wide = info.width / info.height > 0.8;
  const base = `${tone(info.hdr)}fps=30,setsar=1`;
  const vf = wide
    ? `[0:v]${base},split[a][b];[a]scale=270:480:force_original_aspect_ratio=increase,crop=270:480,gblur=sigma=14,eq=brightness=-0.12,scale=1080:1920[bg];[b]scale=1080:1240:force_original_aspect_ratio=increase,crop=1080:1240[fg];[bg][fg]overlay=0:(H-h)/2,format=yuv420p[v]`
    : `[0:v]${base},scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920,format=yuv420p[v]`;
  await run("ffmpeg", ["-v", "error", "-y", "-ss", at.toFixed(2), ...LOCAL, "-i", video, "-filter_complex", vf, "-map", "[v]", "-an", "-t", "2.1",
    "-c:v", "libx264", "-preset", "veryfast", "-crf", "18", "-g", "30", "-movflags", "+faststart", dest], { timeout: 90_000 });
}
