// Runs inside a machine that Vercel starts for one submission. It takes a photo and a video, makes the reel, and is thrown away.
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
import { caption, cleanPhone, refusal, showPhone, tidy, tidyPrice } from "./text.ts";

const KEY = process.env.BOX_KEY ?? "";
if (!/^[\w-]{20,}$/.test(KEY)) throw new Error("BOX_KEY is missing");
const dir = join(config.dataDir, "job");
rmSync(dir, { recursive: true, force: true }); mkdirSync(dir, { recursive: true });
const at = (f: string) => join(dir, f);

type State = "waiting" | "looking" | "asking" | "making" | "ready" | "failed" | "refused";
const job = { state: "waiting" as State, progress: 0, error: "", got: { photo: false, video: false }, made: 0 };
let info: VideoInfo | null = null, ai: Understanding | null = null, shown: Record<string, unknown> | null = null;

const fail = (e: unknown) => {
  if (!(e instanceof UserError)) console.error("[box]", e);
  job.state = "failed"; job.error = e instanceof UserError ? e.message : "Something went wrong while making this reel. Try again.";
};

/** The words an owner typed. Anything blank is worked out from the photo. */
function read(b: any) {
  const shop = { name: tidy(b.shop, 40), area: tidy(b.area, 60), city: "", whatsapp: cleanPhone(String(b.whatsapp ?? "")) ?? "", lang: b.lang === "hi" ? "hi" as const : "en" as const };
  if (!shop.name) throw new UserError("Add your shop name.");
  if (!shop.whatsapp) throw new UserError("Enter a 10 digit Indian mobile number for WhatsApp.");
  return { shop, product: tidy(b.product, 30), headline: tidy(b.headline, 40), price: tidyPrice(b.price), offer: tidy(b.offer, 40), style: STYLES.includes(b.style) ? b.style as Style : null };
}

async function make(w: ReturnType<typeof read>) {
  try {
    if (!ai) {
      job.state = "looking";
      info = await probeVideo(at("video.raw"));
      await preparePhoto(at("photo.raw"), at("photo.jpg"));
      const pics = await stills(at("video.raw"), dir, info);
      if (!pics.length) throw new UserError("We couldn't read that video. Record it again and add the new one.");
      ai = await understand(at("photo.jpg"), pics, info.duration, w.shop.lang, Date.now() % 997);
    }
    if (!ai.allowed) { job.state = "refused"; job.error = refusal(ai.reason); return; }
    const product = w.product || ai.product, style = w.style ?? ai.style;
    if (!product) { job.state = "asking"; return; }
    const headline = w.headline || ai.headline || product;
    job.state = "making"; job.progress = 0;
    const n = job.made++;
    await render(at("work"), {
      photo: at("photo.jpg"), video: at("video.raw"), info: info!, moments: ai.moments, music: TRACKS[style][n % TRACKS[style].length], style, palette: n % 2, lang: w.shop.lang,
      headline, product, price: w.price, offer: w.offer, shop: w.shop.name, area: w.shop.area, phone: showPhone(w.shop.whatsapp), focus: ai.focus,
    }, at("reel.mp4"), at("cover.jpg"), (p) => { job.progress = Math.max(job.progress, p); });
    shown = { product, headline, price: w.price, offer: w.offer, style, version: job.made, caption: caption({ product, headline, price: w.price, offer: w.offer, caption: ai.caption }, w.shop) };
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
  job.got[kind] = true; ai = null; shown = null;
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
    if (req.method === "GET" && what === "status") return send(res, 200, { state: job.state, progress: job.progress, error: job.error, ...(job.state === "ready" ? shown : {}) });
    if (req.method === "GET" && what === "reel.mp4" && job.state === "ready") return file(res, "reel.mp4", "video/mp4");
    if (req.method === "GET" && what === "cover.jpg" && job.state === "ready") return file(res, "cover.jpg", "image/jpeg");
    if (busy()) return send(res, 409, { error: "Your reel is already being made." });
    if (req.method === "PUT" && (what === "photo" || what === "video")) { await save(req, what); return send(res, 200, {}); }
    if (req.method === "POST" && what === "make") {
      let raw = ""; for await (const c of req) if ((raw += c).length > 8000) throw new UserError("That's too much text.");
      const words = read(JSON.parse(raw));
      if (!job.got.photo || !job.got.video) throw new UserError("Add a photo and a video first.");
      if (job.state === "refused") return send(res, 409, { error: job.error });
      if (job.made >= 4) throw new UserError("That's enough changes to this reel. Start a new one.");
      job.error = ""; job.state = ai ? "making" : "looking"; void make(words);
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
