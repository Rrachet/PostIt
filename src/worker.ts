import { join } from "node:path";
import { rmSync, existsSync } from "node:fs";
import * as d from "./db.ts";
import { config } from "./config.ts";
import { preparePhoto, probeVideo, stills, UserError, type VideoInfo } from "./media.ts";
import { manual, spaced, understand, type Understanding } from "./understand.ts";
import { render } from "./render.ts";
import { showPhone } from "./text.ts";

const REFUSED: Record<string, string> = {
  adult: "This looks like adult content", weapons: "This looks like a weapon", drugs: "This looks like illegal drugs",
  tobacco: "This looks like tobacco or vaping", hate: "This looks like hateful content", child_safety: "This may not be safe for children", other: "This isn't something we can use",
};
const refusal = (reason: string | null) => `${REFUSED[reason ?? "other"] ?? REFUSED.other}, which we don't make reels for. If that's wrong, try a clearer photo of just the product.`;
const seedOf = (s: string) => [...s].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7);

async function doUnderstand(job: d.Job & { reel: d.Reel }) {
  const dir = d.mediaDir(job.reel.media_id), shop = d.getShop(job.reel.user_id);
  const info = await probeVideo(join(dir, "video.raw"));
  await preparePhoto(join(dir, "photo.raw"), join(dir, "photo.jpg"));
  const pics = await stills(join(dir, "video.raw"), dir, info);
  if (!pics.length) throw new UserError("We couldn't read that video. Record it again and add the new one.");
  d.setInfo(job.reel_id, info);
  let u: Understanding, checked = true;
  try { u = await understand(join(dir, "photo.jpg"), pics, info.duration, shop?.lang ?? "en", seedOf(job.reel_id)); }
  catch (e) {
    if (job.attempts < 2) throw e;
    console.error("[understand] continuing by hand:", (e as Error).message);
    u = manual(info.duration); checked = false; // the content check runs again before rendering
  }
  if (!u.allowed) { d.failed(job, refusal(u.reason), false, "refused"); rmSync(dir, { recursive: true, force: true }); return; }
  d.understood(job, u, checked);
}

async function doRender(job: d.Job & { reel: d.Reel }) {
  const r = job.reel, shop = d.getShop(r.user_id), dir = d.mediaDir(r.media_id);
  if (!shop || !r.info || !existsSync(join(dir, "video.raw"))) { d.failed(job, "The photo and video for this reel have been removed. Start a new reel.", true); return; }
  const info: VideoInfo = JSON.parse(r.info), ai: Understanding | null = r.ai ? JSON.parse(r.ai) : null;
  if (!r.checked) {
    const u = await understand(join(dir, "photo.jpg"), await stills(join(dir, "video.raw"), dir, info), info.duration, shop.lang, 0);
    if (!u.allowed) { d.failed(job, refusal(u.reason), false, "refused"); return; }
    d.setChecked(r.id);
  }
  const work = join(config.dataDir, "work", r.id);
  let shown = 0;
  try {
    await render(work, {
      photo: join(dir, "photo.jpg"), video: join(dir, "video.raw"), info, moments: ai?.moments ?? spaced(info.duration), music: r.music,
      style: r.style, palette: r.palette, lang: shop.lang, headline: r.headline, product: r.product, price: r.price, offer: r.offer,
      shop: shop.name, area: [shop.area, shop.city].filter(Boolean).join(", "), phone: showPhone(shop.whatsapp), focus: ai?.focus ?? null,
    }, d.outFile(r.id, "mp4"), d.outFile(r.id, "jpg"), (p) => { if (p > shown) d.setProgress(r.id, (shown = p)); });
    d.finished(job);
  } finally { rmSync(work, { recursive: true, force: true }); }
}

let stopping = false;
async function loop(type: d.Job["type"], work: (j: d.Job & { reel: d.Reel }) => Promise<void>) {
  while (!stopping) {
    let job: ReturnType<typeof d.claim> = null;
    try { job = d.claim(type); } catch (e) { console.error("[worker]", e); }
    if (!job) { await new Promise((r) => setTimeout(r, 700)); continue; }
    const t = Date.now();
    try { await work(job); console.log(`[${type}] ${job.reel_id} finished in ${((Date.now() - t) / 1000).toFixed(1)}s`); }
    catch (e) {
      console.error(`[${type}] ${job.reel_id} attempt ${job.attempts}:`, (e as Error).message);
      if (e instanceof UserError) d.failed(job, e.message, false);
      else if (job.attempts < 2) d.retryLater(job);
      else d.failed(job, type === "render" ? "Something went wrong while making this reel. It hasn't used up one of today's reels." : "Something went wrong while reading your photo and video. Add them again.", true);
    }
  }
}
export function startWorker() {
  d.releaseJobs();
  // Separate slots, so nobody waits for another shop's render to see their details.
  void loop("understand", doUnderstand); void loop("render", doRender);
  const tidy = () => { try { d.cleanUp(); } catch (e) { console.error("[cleanup]", e); } };
  tidy(); setInterval(tidy, 3600_000).unref();
}
export const stopWorker = () => { stopping = true; };
