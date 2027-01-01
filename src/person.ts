// Finds the face of whoever is talking, and cuts them out of the video so that words can stand behind them. Runs on its own, so its memory is free again when it exits.
// With no arguments it only downloads the models. "faces <video> <answer.json>" or "cut <video> <jobs.json>".
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import * as ort from "onnxruntime-node";
import { config } from "./config.ts";
import { LOCAL, run } from "./media.ts";

const DIR = join(config.dataDir, "models/person");
const MODELS = {
  // YuNet face finder by Shiqi Yu, MIT. MODNet portrait matting by Zhanghan Ke and others, Apache 2.0.
  faces: ["https://huggingface.co/opencv/face_detection_yunet/resolve/3cc26e7f1014a5ee5d74a42acee58bafc9d0a310/face_detection_yunet_2023mar.onnx", "8f2383e4dd3cfbb4553ea8718107fc0423210dc964f9f4280604804ed2552fa4"],
  cut: ["https://huggingface.co/Xenova/modnet/resolve/fa2fa546052fba4c08921230a26cc69a333fca12/onnx/model.onnx", "07c308cf0fc7e6e8b2065a12ed7fc07e1de8febb7dc7839d7b7f15dd66584df9"],
} as const;
async function load(name: keyof typeof MODELS) {
  const [url, sum] = MODELS[name], file = join(DIR, `${name}.onnx`);
  if (!existsSync(file)) {
    mkdirSync(dirname(file), { recursive: true }); const r = await fetch(url); if (!r.ok) throw new Error(`${name}: ${r.status}`);
    const b = Buffer.from(await r.arrayBuffer()); if (createHash("sha256").update(b).digest("hex") !== sum) throw new Error(`${name} isn't the file we tested`);
    writeFileSync(`${file}.part`, b); renameSync(`${file}.part`, file);
  }
  return ort.InferenceSession.create(file, { intraOpNumThreads: 4 });
}
/** Hands over raw frames one at a time. */
async function* frames(args: string[], size: number) {
  const p = spawn("ffmpeg", ["-v", "error", ...args, "-f", "rawvideo", "-"], { stdio: ["ignore", "pipe", "inherit"] }), done = new Promise<number | null>((ok) => p.on("close", ok)); let held: Buffer[] = [], n = 0;
  for await (const c of p.stdout) { held.push(c); n += c.length; while (n >= size) { const all = Buffer.concat(held); yield all.subarray(0, size); held = [all.subarray(size)]; n -= size; } }
  if (await done) throw new Error("the video could not be read");
}

/** Faces four times a second. Places are shares of the picture's width and height. */
async function faces(video: string, dest: string) {
  const model = await load("faces"), S = 640, found: { t: number; x: number; y: number; w: number; h: number; p: number }[] = []; let i = 0;
  const j = JSON.parse(await run("ffprobe", ["-v", "error", ...LOCAL, "-select_streams", "v:0", "-show_streams", "-of", "json", video])).streams[0], turn = Math.abs(Number(j.side_data_list?.find((d: any) => d.rotation !== undefined)?.rotation ?? 0)) % 180 === 90;
  const [W, H] = turn ? [j.height, j.width] : [j.width, j.height], k = S / Math.max(W, H), w = Math.round(W * k), h = Math.round(H * k);
  // A photo has no length of its own, so it is shown for one frame.
  const still = ["png", "mjpeg"].includes(j.codec_name) && !(Number(j.nb_frames) > 1);
  for await (const f of frames([...(still ? ["-loop", "1", "-t", "0.25"] : []), ...LOCAL, "-i", video, "-an", "-vf", `fps=4,scale=${w}:${h},pad=${S}:${S}:0:0`, "-pix_fmt", "bgr24"], S * S * 3)) {
    const x = new Float32Array(3 * S * S); for (let p = 0; p < S * S; p++) for (let c = 0; c < 3; c++) x[c * S * S + p] = f[p * 3 + c];
    const o = await model.run({ input: new ort.Tensor("float32", x, [1, 3, S, S]) }); let best: (typeof found)[number] | null = null, top = 0;
    for (const s of [8, 16, 32]) {
      const n = S / s, cls = o[`cls_${s}`].data as Float32Array, obj = o[`obj_${s}`].data as Float32Array, box = o[`bbox_${s}`].data as Float32Array;
      for (let q = 0; q < n * n; q++) {
        const p = Math.sqrt(Math.max(0, cls[q]) * Math.max(0, obj[q])); if (p < 0.75) continue;
        const bw = Math.exp(box[q * 4 + 2]) * s, bh = Math.exp(box[q * 4 + 3]) * s, cx = ((q % n) + box[q * 4]) * s, cy = (Math.floor(q / n) + box[q * 4 + 1]) * s, rank = p * Math.sqrt(bw * bh);
        if (rank > top) { top = rank; best = { t: i / 4, x: (cx - bw / 2) / w, y: (cy - bh / 2) / h, w: bw / w, h: bh / h, p }; }
      }
    }
    if (best) found.push(best); i++;
  }
  writeFileSync(dest, JSON.stringify({ frames: i, faces: found }));
}

/** Writes pieces of the video in which only the person is left. Each job: where to start, how long, and the file. */
async function cut(video: string, list: string) {
  const model = await load("cut"), jobs: { from: number; d: number; dest: string; w: number; h: number }[] = JSON.parse(readFileSync(list, "utf8"));
  for (const job of jobs) {
    const w = 384, h = 672, gray = `${job.dest}.gray`, mask: Buffer[] = []; let was: Float32Array | null = null;
    for await (const f of frames(["-ss", job.from.toFixed(4), ...LOCAL, "-i", video, "-t", job.d.toFixed(4), "-an", "-vf", `scale=${w}:${h}:flags=area`, "-pix_fmt", "rgb24"], w * h * 3)) {
      const x = new Float32Array(3 * w * h); for (let p = 0; p < w * h; p++) for (let c = 0; c < 3; c++) x[c * w * h + p] = f[p * 3 + c] / 127.5 - 1;
      const a = (await model.run({ input: new ort.Tensor("float32", x, [1, 3, h, w]) })).output.data as Float32Array, out = Buffer.alloc(w * h);
      // A little of the last mask is kept, so the edge doesn't shimmer.
      for (let p = 0; p < w * h; p++) { const v: number = was && Math.abs(was[p] - a[p]) < 0.5 ? a[p] * 0.7 + was[p] * 0.3 : a[p]; a[p] = v; out[p] = Math.max(0, Math.min(255, (v - 0.12) * 310)); }
      was = a; mask.push(out);
    }
    writeFileSync(gray, Buffer.concat(mask));
    await run("ffmpeg", ["-v", "error", "-y", "-ss", job.from.toFixed(4), ...LOCAL, "-i", video, "-f", "rawvideo", "-pix_fmt", "gray", "-s", `${w}x${h}`, "-r", "30", "-i", gray, "-filter_complex", `[1:v]scale=${job.w}:${job.h}:flags=bicubic,format=gray[m];[0:v]format=yuv420p[v];[v][m]alphamerge,format=yuva420p[o]`,
      "-map", "[o]", "-frames:v", String(mask.length), "-an", "-c:v", "libvpx-vp9", "-auto-alt-ref", "0", "-deadline", "realtime", "-cpu-used", "7", "-row-mt", "1", "-threads", "4", "-crf", "18", "-b:v", "0", "-g", "15", job.dest], { timeout: 120_000 });
  }
}

const [what, video, dest] = process.argv.slice(2);
if (what === "faces") await faces(video, dest); else if (what === "cut") await cut(video, dest); else await Promise.all([load("faces"), load("cut")]);
process.exit(0);
