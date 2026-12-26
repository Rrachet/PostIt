import { Hono, type Context } from "hono";
import { getCookie, setCookie, deleteCookie } from "hono/cookie";
import { serve } from "@hono/node-server";
import { serveStatic } from "@hono/node-server/serve-static";
import { getConnInfo } from "@hono/node-server/conninfo";
import { createReadStream, createWriteStream, existsSync, mkdirSync, statSync, rmSync, renameSync } from "node:fs";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { join } from "node:path";
import { networkInterfaces } from "node:os";
import { config } from "./config.ts";
import * as d from "./db.ts";
import * as v from "./views.ts";
import { cleanPhone, showPhone, tidy, tidyPrice } from "./text.ts";
import { STYLES, type Style } from "./render.ts";
import { aiName, type Understanding } from "./understand.ts";
import { startWorker, stopWorker } from "./worker.ts";

type Env = { Variables: { user: { id: string; phone: string }; shop: d.Shop } };
type C = Context<Env>;
export const app = new Hono<Env>();

app.use(async (c, next) => {
  // Forms may only be sent from our own pages.
  if (!["GET", "HEAD"].includes(c.req.method) && ["cross-site", "same-site"].includes(c.req.header("sec-fetch-site") ?? "")) return c.text("Not allowed", 403);
  await next();
  c.header("Content-Security-Policy", "default-src 'self'; img-src 'self' blob:; media-src 'self' blob:; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'");
  c.header("X-Content-Type-Options", "nosniff"); c.header("Referrer-Policy", "same-origin");
  if (!c.req.path.startsWith("/static/")) c.header("Cache-Control", "private, no-store");
});
app.onError((e, c) => { console.error("[web]", e); return c.html(v.message("Something went wrong", "That's on us. Go back and try again."), 500); });
app.notFound((c) => c.html(v.message("Page not found", "That link doesn't open anything here."), 404));
app.use("/static/fonts/*", serveStatic({ root: "./template/fonts", rewriteRequestPath: (p) => p.replace("/static/fonts", "") }));
app.use("/static/*", serveStatic({ root: "./public", rewriteRequestPath: (p) => p.replace("/static", "") }));
app.get("/health", (c) => c.json({ ok: true }));
app.get("/privacy", (c) => c.html(v.privacy(aiName())));
app.get("/terms", (c) => c.html(v.terms()));

// ---- login ----
const tries = new Map<string, { n: number; until: number }>();
function tooMany(key: string, max: number) {
  const now = Date.now(); if (tries.size > 20_000) for (const [k, t] of tries) if (t.until < now) tries.delete(k);
  const t = tries.get(key); if (!t || t.until < now) { tries.set(key, { n: 1, until: now + 15 * 60_000 }); return false; }
  return ++t.n > max;
}
// Our proxy adds the real address last; anything before it was sent by the visitor and can't be trusted.
const address = (c: C) => (config.ipHeader && c.req.header(config.ipHeader)?.split(",").pop()?.trim()) || getConnInfo(c).remote.address;
const secure = (c: C) => (c.req.header("x-forwarded-proto") ?? new URL(c.req.url).protocol).startsWith("https");
const welcome = (c: C, user: string) => { setCookie(c, "s", d.startSession(user), { httpOnly: true, sameSite: "Lax", path: "/", secure: secure(c), maxAge: 90 * 86400 }); return c.redirect(d.getShop(user) ? "/new" : "/shop", 303); };
const me = (c: C) => d.sessionUser(getCookie(c, "s"));

app.get("/", (c) => c.redirect(me(c) ? "/new" : "/signup"));
app.get("/login", (c) => me(c) ? c.redirect("/new") : c.html(v.login("in")));
app.get("/signup", (c) => me(c) ? c.redirect("/new") : c.html(v.login("up")));
for (const mode of ["login", "signup"] as const) app.post(`/${mode}`, async (c) => {
  const f = await c.req.parseBody(), typed = tidy(f.phone, 16), phone = cleanPhone(typed), pw = String(f.password ?? "").slice(0, 100), m = mode === "login" ? "in" : "up";
  if (!phone) return c.html(v.login(m, "Enter a 10-digit Indian mobile number.", typed), 400);
  if (tooMany(`p:${phone}`, 10) || tooMany(`a:${address(c)}`, 200)) return c.html(v.login(m, "Too many tries. Wait 15 minutes, then try again.", typed), 429);
  if (mode === "login") { const u = d.logIn(phone, pw); return u ? welcome(c, u) : c.html(v.login("in", "That number and password don't match.", typed), 401); }
  if ([...pw].length < 8) return c.html(v.login("up", "Use a password of at least 8 characters.", typed), 400);
  const u = d.signUp(phone, pw);
  return u ? welcome(c, u) : c.html(v.login("up", "That number already has a login. Log in instead.", typed), 409);
});

// ---- everything below needs a login ----
app.use(async (c, next) => { const u = me(c); if (!u) return c.req.path.startsWith("/api/") ? c.json({ error: "Log in again to continue." }, 401) : c.redirect("/login", 303); c.set("user", u); await next(); });
app.post("/logout", (c) => { d.endSession(getCookie(c, "s")!); deleteCookie(c, "s"); return c.redirect("/login", 303); });
app.post("/delete-account", (c) => { d.deleteUser(c.var.user.id); deleteCookie(c, "s"); return c.html(v.message("Account deleted", "Your login, shop, uploads and reels have been removed.")); });
app.get("/shop", (c) => { const s = d.getShop(c.var.user.id); return c.html(v.shopForm(s ?? { whatsapp: c.var.user.phone }, !s)); });
app.post("/shop", async (c) => {
  const f = await c.req.parseBody(), first = !d.getShop(c.var.user.id), phone = cleanPhone(String(f.whatsapp ?? ""));
  const s: d.Shop = { user_id: c.var.user.id, name: tidy(f.name, 40), area: tidy(f.area, 30), city: tidy(f.city, 30), whatsapp: phone ?? "", lang: f.lang === "hi" ? "hi" : "en" };
  if (!s.name || !s.area || !s.city) return c.html(v.shopForm(s, first, "Fill in the shop name, area and city."), 400);
  if (!phone) return c.html(v.shopForm(s, first, "Enter a 10-digit WhatsApp number."), 400);
  d.saveShop(s); return c.redirect("/new", 303);
});
app.use(async (c, next) => { const s = d.getShop(c.var.user.id); if (!s) return c.redirect("/shop", 303); c.set("shop", s); await next(); });
app.get("/new", (c) => c.html(v.newReel(c.var.shop, d.reelsLeft(c.var.user.id), d.isPaused())));
app.get("/reels", (c) => c.html(v.reels(c.var.shop, d.listReels(c.var.user.id))));

const LIMIT: Record<d.Limit, string> = {
  paused: "New reels are paused for a little while. Your details are saved, so come back later.",
  yours: `You've made ${config.reelsPerDay} reels today. This one is saved in My reels. Come back tomorrow to make it.`,
  total: "We've reached today's free limit. Your reel is saved in My reels. Come back tomorrow.",
  uploads: `You've added ${config.uploadsPerDay} new products today. Come back tomorrow to add more.`,
};

// ---- uploads ----
app.post("/api/reels", (c) => {
  if (d.isPaused()) return c.json({ error: LIMIT.paused }, 429);
  if (tooMany(`new:${c.var.user.id}`, 30)) return c.json({ error: "Too many tries. Wait 15 minutes, then try again." }, 429);
  return c.json({ id: d.newReel(c.var.user.id) });
});
app.put("/api/reels/:id/:kind{photo|video}", async (c) => {
  const r = d.getReel(c.req.param("id"), c.var.user.id), kind = c.req.param("kind"), max = kind === "photo" ? config.photoMax : config.videoMax;
  if (!r || r.status !== "uploading") return c.json({ error: "This upload has expired. Start again." }, 404);
  const big = `That ${kind} is too big. Use one under ${max / 1048576} MB.`;
  if (Number(c.req.header("content-length") ?? 0) > max) return c.json({ error: big }, 413);
  if (!c.req.raw.body) return c.json({ error: `The ${kind} was empty. Choose it again.` }, 400);
  const dest = join(d.mediaDir(r.media_id), `${kind}.raw`), part = `${dest}.${Math.random().toString(36).slice(2)}`;
  mkdirSync(d.mediaDir(r.media_id), { recursive: true });
  let n = 0; const over = new Error("too big");
  try {
    await pipeline(Readable.fromWeb(c.req.raw.body as any), new Transform({ transform(b, _, cb) { n += b.length; n > max ? cb(over) : cb(null, b); } }), createWriteStream(part));
    if (!n) throw new Error("empty");
    renameSync(part, dest); return c.json({ ok: true });
  } catch (e) { rmSync(part, { force: true }); return e === over ? c.json({ error: big }, 413) : c.json({ error: `The ${kind} didn't finish uploading. Try again.` }, 400); }
});
app.post("/api/reels/:id/start", async (c) => {
  const r = d.getReel(c.req.param("id"), c.var.user.id), body: any = await c.req.json().catch(() => ({}));
  if (!r) return c.json({ error: "This upload has expired. Start again." }, 404);
  if (body.consent !== true) return c.json({ error: "Tick the box to confirm you may use these." }, 400);
  if (r.status === "uploading" && !["photo.raw", "video.raw"].every((f) => existsSync(join(d.mediaDir(r.media_id), f)))) return c.json({ error: "Add both a photo and a video." }, 400);
  const limit = d.startUnderstanding(r.id, c.var.user.id);
  return limit ? c.json({ error: LIMIT[limit] }, 429) : c.json({ ok: true });
});
app.get("/api/reels/:id", (c) => { const r = d.getReel(c.req.param("id"), c.var.user.id); return r ? c.json({ status: r.status, progress: r.progress, ahead: r.status === "queued" ? d.queueAhead(r.id) : 0 }) : c.json({ error: "Not found" }, 404); });

// ---- one reel; another owner's reel looks exactly like one that doesn't exist ----
const mine = (c: C) => d.getReel(c.req.param("id")!, c.var.user.id);
app.get("/reels/:id", (c) => {
  const r = mine(c); if (!r) return c.notFound(); const s = c.var.shop;
  if (r.status === "uploading") return c.redirect("/new");
  if (r.status === "ready") return c.html(v.ready(s, r));
  if (r.status === "failed" || r.status === "refused") return c.html(v.problem(s, r));
  if (r.status !== "needs_review") return c.html(v.waiting(s, r, d.queueAhead(r.id)));
  const ai: Understanding | null = r.ai ? JSON.parse(r.ai) : null;
  return c.html(v.review(s, r, ai?.confident ? ai.product : "", LIMIT[c.req.query("limit") as d.Limit]));
});
function make(c: C, r: d.Reel, x: d.Details) { const limit = d.startRender(r.id, c.var.user.id, x); return c.redirect(`/reels/${r.id}${limit ? `?limit=${limit}` : ""}`, 303); }
app.post("/reels/:id/make", async (c) => {
  const r = mine(c); if (!r) return c.notFound(); const f = await c.req.parseBody();
  const x: d.Details = { product: tidy(f.product, 30), headline: tidy(f.headline, 40), price: tidyPrice(f.price), offer: tidy(f.offer, 40), style: STYLES.includes(f.style as Style) ? f.style as Style : r.style, caption: r.caption };
  if (x.product !== r.product) x.caption = ""; // the suggested caption was about something else
  if (!x.product || !x.headline) return c.html(v.review(c.var.shop, { ...r, ...x }, "", "Fill in the product name and the first line."), 400);
  return make(c, r, x);
});
app.post("/reels/:id/retry", (c) => { const r = mine(c); return r ? make(c, r, r) : c.notFound(); });
app.post("/reels/:id/another", (c) => { const n = d.another(c.req.param("id"), c.var.user.id); return n ? c.redirect(`/reels/${n}`, 303) : c.redirect(`/reels/${c.req.param("id")}`, 303); });
app.post("/reels/:id/posted", async (c) => { const f = await c.req.parseBody(); d.setPosted(c.req.param("id"), c.var.user.id, f.v === "yes" ? "yes" : "no"); return c.redirect(`/reels/${c.req.param("id")}#asked`, 303); });
app.post("/reels/:id/delete", (c) => { d.deleteReel(c.req.param("id"), c.var.user.id); return c.redirect("/reels", 303); });

function send(c: C, file: string, type: string, name?: string) {
  if (!existsSync(file)) return c.notFound();
  const size = statSync(file).size, m = /^bytes=(\d*)-(\d*)$/.exec(c.req.header("range") ?? "");
  const h: Record<string, string> = { "Content-Type": type, "Accept-Ranges": "bytes" };
  if (name) h["Content-Disposition"] = `attachment; filename="reel.mp4"; filename*=UTF-8''${encodeURIComponent(name).replace(/['()*]/g, (x) => `%${x.charCodeAt(0).toString(16)}`)}`;
  let start = 0, end = size - 1, status: 200 | 206 = 200;
  if (m && (m[1] || m[2])) { // phones ask for video in pieces
    if (m[1]) { start = +m[1]; if (m[2]) end = Math.min(end, +m[2]); } else start = Math.max(0, size - +m[2]);
    if (start > end) return c.body(null, 416, { "Content-Range": `bytes */${size}` });
    status = 206; h["Content-Range"] = `bytes ${start}-${end}/${size}`;
  }
  h["Content-Length"] = String(end - start + 1);
  return c.body(c.req.method === "HEAD" ? null : Readable.toWeb(createReadStream(file, { start, end })) as any, status, h);
}
app.get("/reels/:id/reel.mp4", (c) => { const r = mine(c); return r?.status === "ready" ? send(c, d.outFile(r.id, "mp4"), "video/mp4", c.req.query("download") ? `${r.product} - ${c.var.shop.name}.mp4` : undefined) : c.notFound(); });
app.get("/reels/:id/cover.jpg", (c) => { const r = mine(c); return r?.status === "ready" ? send(c, d.outFile(r.id, "jpg"), "image/jpeg") : c.notFound(); });
app.get("/reels/:id/photo.jpg", (c) => { const r = mine(c); return r ? send(c, join(d.mediaDir(r.media_id), "photo.jpg"), "image/jpeg") : c.notFound(); });

if (import.meta.main) {
  startWorker();
  const server = serve({ fetch: app.fetch, port: config.port, hostname: process.env.HOST ?? "0.0.0.0" }, () => {
    const lan = Object.values(networkInterfaces()).flat().find((n) => n && n.family === "IPv4" && !n.internal)?.address;
    console.log(`PostIt is running.\n  On this computer:  http://localhost:${config.port}${lan ? `\n  On your phone:     http://${lan}:${config.port}  (same Wi-Fi)` : ""}\n  Understanding:     ${{ claude: `Claude (${config.aiModel})`, local: "on-device model (first use downloads about 200 MB)", off: "off, owners type the details" }[aiName()]}`);
    if (aiName() !== "off") import("./local-ai.ts").then((m) => m.load()).then(() => console.log("  On-device model is ready."), (e) => console.error("[ai] The on-device model couldn't load yet:", e.message));
  });
  for (const s of ["SIGINT", "SIGTERM"] as const) process.on(s, () => { stopWorker(); server.close(); setTimeout(() => process.exit(0), 300); });
}
