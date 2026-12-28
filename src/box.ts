// Runs inside a machine that Vercel starts for one submission. It studies a photo and a video, offers a prompt, makes the reel, and is thrown away.
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { createReadStream, createWriteStream, mkdirSync, rmSync, statSync } from "node:fs";
import { pipeline } from "node:stream/promises";
import { Transform } from "node:stream";
import { join } from "node:path";
import { config } from "./config.ts";
import { load } from "./local-ai.ts";
import { preparePhoto, probeVideo, stills, UserError, type VideoInfo } from "./media.ts";
import { aiName, understand, type Understanding } from "./understand.ts";
import { render, STYLES, TRACKS, type Style } from "./render.ts";
import { CLOSINGS, LANGS, type Lang } from "./catalogue.ts";
import { refusal, tidy } from "./text.ts";

const KEY = process.env.BOX_KEY ?? "";
if (!/^[\w-]{20,}$/.test(KEY)) throw new Error("BOX_KEY is missing");
const dir = join(config.dataDir, "job");
rmSync(dir, { recursive: true, force: true }); mkdirSync(dir, { recursive: true });
const at = (f: string) => join(dir, f);

type State = "waiting" | "looking" | "prompt" | "making" | "ready" | "failed" | "refused";
const job = { state: "waiting" as State, step: "", progress: 0, error: "", got: { photo: false, video: false }, looks: 0, made: 0 };
let info: VideoInfo | null = null, ai: Understanding | null = null, reel: Record<string, unknown> | null = null;

const fail = (e: unknown) => {
  if (!(e instanceof UserError)) console.error("[box]", e);
  job.state = "failed"; job.error = e instanceof UserError ? e.message : "Something went wrong. Try again.";
};

/** Studies the photo and video, and works out the prompt in every language. */
async function look() {
  try {
    job.step = "video"; info = await probeVideo(at("video.raw"));
    job.step = "photo"; await preparePhoto(at("photo.raw"), at("photo.jpg"));
    job.step = "video"; const pics = await stills(at("video.raw"), dir, info);
    if (!pics.length) throw new UserError("We couldn't read that video. Record it again and add the new one.");
    job.step = "words"; const seen = await understand(at("photo.jpg"), pics, info.duration, "en", Date.now() % 997);
    if (!seen.allowed) { job.state = "refused"; job.error = refusal(seen.reason); return; }
    ai = seen; job.state = "prompt";
  } catch (e) { fail(e); }
}

/** The prompt as the owner left it. */
function read(b: any) {
  const lang: Lang = LANGS.includes(b.lang) ? b.lang : "en", style: Style = STYLES.includes(b.style) ? b.style : ai!.style;
  const product = tidy(b.product, 30) || ai!.words[lang].product;
  if (!product) throw new UserError("Type the product's name in the prompt.");
  return { lang, style, product, headline: tidy(b.headline, 40) || ai!.words[lang].headlines[0], closing: tidy(b.closing, 60) || CLOSINGS[lang][style][0] };
}

async function make(w: ReturnType<typeof read>) {
  try {
    const n = job.made++;
    await render(at("work"), {
      ...w, photo: at("photo.jpg"), video: at("video.raw"), info: info!, moments: ai!.moments, music: TRACKS[w.style][n % TRACKS[w.style].length], palette: n % 2,
      price: "", offer: "", shop: "", area: "", phone: "", focus: ai!.focus,
    }, at("reel.mp4"), at("cover.jpg"), (p) => { job.progress = Math.max(job.progress, p); });
    reel = { ...w, version: job.made, caption: [w.headline, w.product, w.closing].join("\n") };
    job.state = "ready";
  } catch (e) { fail(e); }
}

async function save(req: IncomingMessage, kind: "photo" | "video") {
  const max = kind === "photo" ? config.photoMax : config.videoMax;
  const big = new UserError(`That ${kind} is too big. Use one under ${max / 1048576} MB.`);
  if (Number(req.headers["content-length"]) > max) throw big;
  let n = 0;
  await pipeline(req, new Transform({ transform(c, _, next) { n += c.length; next(n > max ? big : null, c); } }), createWriteStream(at(`${kind}.raw`)));
  if (!n) throw new UserError(`That ${kind} is empty. Choose it again.`);
  job.got[kind] = true; ai = null; reel = null;
}

const send = (res: ServerResponse, code: number, body: unknown) => { res.writeHead(code, { "content-type": "application/json", "cache-control": "no-store" }); res.end(JSON.stringify(body)); };
const file = (res: ServerResponse, name: string, type: string) => { res.writeHead(200, { "content-type": type, "content-length": statSync(at(name)).size, "cache-control": "no-store" }); createReadStream(at(name)).pipe(res); };
const busy = () => job.state === "looking" || job.state === "making";

createServer(async (req, res) => {
  // The page lives on another address. The unguessable key in the path is what grants access.
  res.setHeader("access-control-allow-origin", "*"); res.setHeader("access-control-allow-methods", "GET, PUT, POST"); res.setHeader("access-control-allow-headers", "content-type"); res.setHeader("access-control-max-age", "600");
  if (req.method === "OPTIONS") { res.writeHead(204).end(); return; }
  const [, key, what] = (req.url ?? "").split("?")[0].split("/");
  if (key !== KEY) return send(res, 404, { error: "Not found" });
  try {
    if (req.method === "GET" && what === "status") return send(res, 200, {
      state: job.state, step: job.step, progress: job.progress, error: job.error, reel: job.state === "ready" ? reel : null,
      prompt: ai && { words: ai.words, style: ai.style, closings: CLOSINGS, moments: ai.moments },
    });
    if (req.method === "GET" && what === "reel.mp4" && job.state === "ready") return file(res, "reel.mp4", "video/mp4");
    if (req.method === "GET" && what === "photo.jpg" && ai) return file(res, "photo.jpg", "image/jpeg");
    if (busy()) return send(res, 409, { error: "Your reel is already being made." });
    if (req.method === "PUT" && (what === "photo" || what === "video")) { await save(req, what); return send(res, 200, {}); }
    if (req.method === "POST" && what === "look") {
      if (!job.got.photo || !job.got.video) throw new UserError("Add a photo and a video first.");
      if (++job.looks > 4) throw new UserError("That's enough changes. Start again with a new photo and video.");
      ai = null; reel = null; job.error = ""; job.state = "looking"; void look();
      return send(res, 202, {});
    }
    if (req.method === "POST" && what === "make") {
      let raw = ""; for await (const c of req) if ((raw += c).length > 8000) throw new UserError("That's too much text.");
      if (!ai) throw new UserError("Add a photo and a video first.");
      const words = read(JSON.parse(raw));
      if (job.made >= 4) throw new UserError("That's enough changes to this reel. Start a new one.");
      if (busy()) return send(res, 409, { error: "Your reel is already being made." });
      job.error = ""; job.progress = 0; job.state = "making"; void make(words);
      return send(res, 202, {});
    }
    send(res, 404, { error: "Not found" });
  } catch (e) {
    if (!(e instanceof UserError)) console.error("[box]", (e as Error).message);
    if (!res.headersSent) send(res, 400, { error: e instanceof UserError ? e.message : "The upload didn't finish. Try again." });
  }
}).listen(config.port, "0.0.0.0", () => console.log("ready"));

// Load the recognition model while the upload is still arriving.
if (aiName() === "local") load().catch((e) => console.error("[box] model:", e.message));
