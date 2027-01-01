// Runs inside a machine that Vercel starts for one submission. It studies a photo and a video, offers a prompt, makes the reel, and is thrown away.
import { fork, type ChildProcess } from "node:child_process";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { createReadStream, createWriteStream, mkdirSync, rmSync, statSync } from "node:fs";
import { pipeline } from "node:stream/promises";
import { Transform } from "node:stream";
import { join } from "node:path";
import { config } from "./config.ts";
import { preparePhoto, probeVideo, stills, UserError, type VideoInfo } from "./media.ts";
import type { Understanding } from "./understand.ts";
import { STYLES, TRACKS, type Style } from "./render.ts";
import { planReel } from "./plan.ts";
import { LOOK, makeReel } from "./reel.ts";
import { caption, cover, problems } from "./instagram.ts";
import { cleanVoice, findFaces, findSpeech, hearWords, joinVoice, keepTalk, moved, placeFaces, productShot, refineVideo, shapeOf, tighten, type Face, type Keep, type Product, type Shape, type Speech } from "./studio.ts";
import { CLOSINGS, LANGS, type Lang } from "./catalogue.ts";
import { refusal, tidy } from "./text.ts";
import { hook, retime, spell, type Said } from "./words.ts";

const KEY = process.env.BOX_KEY ?? "";
if (!/^[\w-]{20,}$/.test(KEY)) throw new Error("BOX_KEY is missing");
const dir = join(config.dataDir, "job");
rmSync(dir, { recursive: true, force: true }); mkdirSync(dir, { recursive: true });
const at = (f: string) => join(dir, f);

type State = "waiting" | "looking" | "prompt" | "making" | "ready" | "failed" | "refused";
const job = { state: "waiting" as State, step: "", progress: 0, error: "", fault: "", got: { photo: false, video: false }, looks: 0, made: 0 };
type Studio = { shot: Product; shape: Shape; faces: Face[]; voice: string | null; keep: Keep | null };
let info: VideoInfo | null = null, ai: Understanding | null = null, reel: Record<string, unknown> | null = null;
let speech: Speech = null, said: Said | null = null, studio: Promise<Studio> | null = null;

let looker: ChildProcess | null = null;
const startLooker = () => { const c = looker = fork(join(import.meta.dirname, "looker.ts"), [], { execArgv: ["--disable-warning=ExperimentalWarning"] }); c.on("error", (e) => console.error("[box] looker:", e.message)); c.once("exit", () => { if (looker === c) looker = null; }); return c; };
/** Has the photo and stills studied in a separate process. */
const study = (...job: [string, { t: number; file: string }[], number, number]) => new Promise<Understanding>((ok, no) => {
  const c = looker ?? startLooker(), late = setTimeout(() => c.kill("SIGKILL"), 120_000); let seen: Understanding | null = null;
  c.once("message", (m: any) => { seen = m.seen; }); c.once("exit", () => { clearTimeout(late); seen ? ok(seen) : no(new Error("studying stopped early")); }); c.send(job);
});

const fail = (e: unknown) => {
  if (!(e instanceof UserError)) console.error("[box]", e);
  job.fault = `${job.state}-${job.step}`;
  job.state = "failed"; job.error = e instanceof UserError ? e.message : "Something went wrong. Try again.";
};

/** Studies the photo and video, and works out the prompt in every language. */
async function look() {
  try {
    job.step = "video"; info = await probeVideo(at("video.raw"));
    await studio?.catch(() => {}); studio = null; // an earlier try may still be using the files
    job.step = "photo"; await preparePhoto(at("photo.raw"), at("photo.jpg"));
    job.step = "video"; const pics = await stills(at("video.raw"), dir, info);
    if (!pics.length) throw new UserError("We couldn't read that video. Record it again and add the new one.");
    job.step = "words"; const [seen, heard] = await Promise.all([study(at("photo.jpg"), pics, info.duration, Date.now() % 997), findSpeech(at("video.raw"), dir).then(async (s) => ({ s, words: await hearWords(s, dir) }))]);
    if (!seen.allowed) { job.state = "refused"; job.error = refusal(seen.reason); return; }
    ai = seen; speech = heard.s; said = heard.words?.lang === "en" ? { lang: "en", words: spell(heard.words.words, seen.words.en.product) } : heard.words;
    // The owner's own best line opens the reel, in the language it was said in. It can be changed in the prompt.
    const line = said && hook(said.words); if (line) ai.words[said!.lang].headlines = [line, ...ai.words[said!.lang].headlines];
    job.state = "prompt";
    // The slow work starts while the owner reads the prompt. One after the other, because the cut-out needs most of the memory.
    const v = info; studio = (async () => {
      const shot = await productShot(at("photo.jpg"), dir, seen.style === "fashion" || !seen.confident), found = await findFaces(at("video.raw"), dir), shape = shapeOf(v, found);
      let voice = speech ? await cleanVoice(at("video.raw"), dir) : null, keep = voice ? pauses() : null; const short = keep && await joinVoice(voice!, keep, dir); if (short) voice = short; else keep = null;
      await refineVideo(at("video.raw"), v, dir, at("refined.mp4"), shape, keep); const k = keep;
      return { shot, voice, shape, keep, faces: placeFaces(k ? found.filter((f) => k.some((p) => f.t >= p.from && f.t <= p.to)).map((f) => ({ ...f, t: moved(k, f.t) })) : found, v, shape) };
    })();
    studio.catch((e) => console.error("[box] studio:", e));
  } catch (e) { fail(e); }
}

const pauses = () => keepTalk(speech, said?.words ?? [], info!.duration);
/** The prompt as the owner left it. */
function read(b: any) {
  const lang: Lang = LANGS.includes(b.lang) ? b.lang : "en", style: Style = STYLES.includes(b.style) ? b.style : ai!.style;
  const product = tidy(b.product, 30) || ai!.words[lang].product;
  if (!product) throw new UserError("Type the product's name in the prompt.");
  // The owner may have corrected the subtitles, or emptied them to have none.
  const text = typeof b.said === "string" ? tidy(b.said, 500) : null, spoken: Said | null = said && (text === null ? said : text ? { lang: said.lang, words: retime(said.words, text) } : null);
  return { lang, style, product, spoken, headline: tidy(b.headline, 40) || ai!.words[lang].headlines[0], closing: tidy(b.closing, 60) || CLOSINGS[lang][style][0] };
}

async function make({ spoken, ...w }: ReturnType<typeof read>) {
  try {
    const n = job.made++, begun = Date.now(), late = () => { job.progress = Math.max(job.progress, Math.min(35, Math.round((Date.now() - begun) / 1700))); };
    job.step = "studio"; const tick = setInterval(late, 1000); let ready: Studio;
    try { ready = await studio!; } finally { clearInterval(tick); }
    job.step = "reel"; const from = job.progress;
    const v = tighten(ready.keep, { duration: info!.duration, speech: ready.voice ? speech : null, said: ready.voice ? spoken : null });
    const plan = planReel(v.duration, v.speech, ai!.moments, v.said, LOOK[w.style], w, { joins: v.joins, detail: !!ready.shot.details?.length });
    await makeReel(at("work"), { ...w, ...ready, flip: n % 2, music: TRACKS[w.style][n % TRACKS[w.style].length], refined: at("refined.mp4"), plan }, at("reel.mp4"), (p) => { job.progress = Math.max(job.progress, Math.round(from + (100 - from) * p / 100)); });
    // The reel is finished by now, so a problem with the cover is only noted.
    let picture = true; try { await cover(at("reel.mp4"), Math.min(1.3, plan.shots[0].d - 0.15), at("cover.jpg")); } catch (e) { picture = false; console.error("[box] cover:", (e as Error).message); }
    const bad = await problems(at("reel.mp4")).catch((e) => [(e as Error).message]); if (bad.length) console.error("[box] instagram:", bad.join(", "));
    reel = { ...w, version: job.made, caption: caption(w, plan.facts), instagram: { ok: !bad.length, cover: picture ? "cover.jpg" : null } };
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

/** About how long the reel will be, for the prompt. */
const length = () => { const v = tighten(pauses(), { duration: info!.duration, speech, said }); return planReel(v.duration, v.speech, ai!.moments, v.said, LOOK[ai!.style], { headline: "", product: "" }, { joins: v.joins }).total; };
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
      state: job.state, step: job.step, progress: job.progress, error: job.error, fault: job.fault, reel: job.state === "ready" ? reel : null,
      prompt: ai && { words: ai.words, style: ai.style, closings: CLOSINGS, moments: ai.moments, voice: !!speech, said: said ? { lang: said.lang, text: said.words.map((x) => x.w).join(" ") } : null, seconds: Math.round(length()) },
    });
    if (req.method === "GET" && what === "reel.mp4" && job.state === "ready") return file(res, "reel.mp4", "video/mp4");
    if (req.method === "GET" && what === "cover.jpg" && job.state === "ready" && (reel as any)?.instagram.cover) return file(res, "cover.jpg", "image/jpeg");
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

startLooker();
