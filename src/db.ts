import { DatabaseSync } from "node:sqlite";
import { mkdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { randomBytes, scryptSync, timingSafeEqual, createHash } from "node:crypto";
import { config } from "./config.ts";
import type { Understanding } from "./understand.ts";
import { STYLES, TRACKS, type Style } from "./render.ts";

mkdirSync(join(config.dataDir, "media"), { recursive: true });
mkdirSync(join(config.dataDir, "out"), { recursive: true });
export const db = new DatabaseSync(join(config.dataDir, "postit.db"));
db.exec(`
PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;
CREATE TABLE IF NOT EXISTS users (id TEXT PRIMARY KEY, phone TEXT NOT NULL UNIQUE, pass TEXT NOT NULL, created INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS sessions (token TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, expires INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS shops (user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE, name TEXT NOT NULL, area TEXT NOT NULL, city TEXT NOT NULL, whatsapp TEXT NOT NULL, lang TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS reels (id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, media_id TEXT NOT NULL,
  status TEXT NOT NULL, error TEXT, info TEXT, ai TEXT, checked INTEGER NOT NULL DEFAULT 0,
  product TEXT NOT NULL DEFAULT '', headline TEXT NOT NULL DEFAULT '', price TEXT NOT NULL DEFAULT '', offer TEXT NOT NULL DEFAULT '',
  style TEXT NOT NULL DEFAULT 'home', palette INTEGER NOT NULL DEFAULT 0, music TEXT NOT NULL DEFAULT 'sunday', caption TEXT NOT NULL DEFAULT '',
  progress INTEGER NOT NULL DEFAULT 0, posted TEXT, created INTEGER NOT NULL, made INTEGER);
CREATE INDEX IF NOT EXISTS reels_user ON reels(user_id, created DESC);
CREATE TABLE IF NOT EXISTS jobs (id INTEGER PRIMARY KEY, reel_id TEXT NOT NULL REFERENCES reels(id) ON DELETE CASCADE, type TEXT NOT NULL, attempts INTEGER NOT NULL DEFAULT 0, locked_until INTEGER NOT NULL DEFAULT 0, UNIQUE(reel_id, type));
CREATE TABLE IF NOT EXISTS usage (reel_id TEXT NOT NULL, user_id TEXT NOT NULL, kind TEXT NOT NULL, day TEXT NOT NULL, PRIMARY KEY (reel_id, kind));
CREATE INDEX IF NOT EXISTS usage_day ON usage(day, kind, user_id);
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
`);

export type Status = "uploading" | "understanding" | "needs_review" | "queued" | "rendering" | "ready" | "failed" | "refused";
export type Shop = { user_id: string; name: string; area: string; city: string; whatsapp: string; lang: "en" | "hi" };
export type Reel = { id: string; user_id: string; media_id: string; status: Status; error: string | null; info: string | null; ai: string | null; checked: number;
  product: string; headline: string; price: string; offer: string; style: Style; palette: number; music: string; caption: string; progress: number; posted: string | null; created: number; made: number | null };

const id = () => randomBytes(12).toString("base64url");
const one = <T>(sql: string, ...a: any[]) => db.prepare(sql).get(...a) as T | undefined;
const all = <T>(sql: string, ...a: any[]) => db.prepare(sql).all(...a) as T[];
const exec = (sql: string, ...a: any[]) => db.prepare(sql).run(...a);
/** Runs as one unit, so two tabs can't both take the last reel of the day. */
function tx<T>(fn: () => T): T { db.exec("BEGIN IMMEDIATE"); try { const r = fn(); db.exec("COMMIT"); return r; } catch (e) { db.exec("ROLLBACK"); throw e; } }

/** Today in India, whatever the server's clock is set to. */
export const today = (now = Date.now()) => new Date(now + 5.5 * 3600_000).toISOString().slice(0, 10);

// ---- people ----
const hash = (pw: string, salt = randomBytes(16)) => `${salt.toString("hex")}:${scryptSync(pw, salt, 32).toString("hex")}`;
const DUMMY = hash("nobody");
export function signUp(phone: string, pw: string): string | null {
  if (one("SELECT 1 FROM users WHERE phone=?", phone)) return null;
  const u = id(); exec("INSERT INTO users VALUES (?,?,?,?)", u, phone, hash(pw), Date.now()); return u;
}
export function logIn(phone: string, pw: string): string | null {
  const u = one<{ id: string; pass: string }>("SELECT id, pass FROM users WHERE phone=?", phone);
  const [salt, want] = (u?.pass ?? DUMMY).split(":"); // same work either way, so timing gives nothing away
  const same = timingSafeEqual(scryptSync(pw, Buffer.from(salt, "hex"), 32), Buffer.from(want, "hex"));
  return u && same ? u.id : null;
}
export function setPassword(phone: string, pw: string) {
  const u = one<{ id: string }>("SELECT id FROM users WHERE phone=?", phone); if (!u) return false;
  exec("UPDATE users SET pass=? WHERE id=?", hash(pw), u.id); exec("DELETE FROM sessions WHERE user_id=?", u.id); return true;
}
const digest = (t: string) => createHash("sha256").update(t).digest("hex");
export function startSession(user: string) { const t = randomBytes(32).toString("base64url"); exec("INSERT INTO sessions VALUES (?,?,?)", digest(t), user, Date.now() + 90 * 86400_000); return t; }
export const sessionUser = (t?: string) => t ? one<{ id: string; phone: string }>("SELECT u.id, u.phone FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token=? AND s.expires>?", digest(t), Date.now()) : undefined;
export const endSession = (t: string) => exec("DELETE FROM sessions WHERE token=?", digest(t));
export const getShop = (user: string) => one<Shop>("SELECT * FROM shops WHERE user_id=?", user);
export const saveShop = (s: Shop) => exec("INSERT INTO shops VALUES (?,?,?,?,?,?) ON CONFLICT(user_id) DO UPDATE SET name=excluded.name, area=excluded.area, city=excluded.city, whatsapp=excluded.whatsapp, lang=excluded.lang", s.user_id, s.name, s.area, s.city, s.whatsapp, s.lang);
export function deleteUser(user: string) {
  const reels = all<Reel>("SELECT * FROM reels WHERE user_id=?", user);
  exec("DELETE FROM users WHERE id=?", user);
  for (const r of reels) { rmSync(mediaDir(r.media_id), { recursive: true, force: true }); removeOutput(r.id); }
}

// ---- files ----
export const mediaDir = (m: string) => join(config.dataDir, "media", m);
export const outFile = (r: string, ext: "mp4" | "jpg") => join(config.dataDir, "out", `${r}.${ext}`);
const removeOutput = (r: string) => { rmSync(outFile(r, "mp4"), { force: true }); rmSync(outFile(r, "jpg"), { force: true }); };

// ---- limits ----
const setting = (k: string) => one<{ value: string }>("SELECT value FROM settings WHERE key=?", k)?.value;
export const setSetting = (k: string, v: string) => exec("INSERT INTO settings VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value", k, v);
export const isPaused = () => config.paused || setting("paused") === "1";
const used = (kind: string, user?: string) => one<{ n: number }>(`SELECT count(*) n FROM usage WHERE day=? AND kind=?${user ? " AND user_id=?" : ""}`, today(), kind, ...(user ? [user] : []))!.n;
export const reelsLeft = (user: string) => Math.max(0, config.reelsPerDay - used("reel", user));
export type Limit = "paused" | "yours" | "total" | "uploads";

// ---- reels ----
export const getReel = (rid: string, user: string) => one<Reel>("SELECT * FROM reels WHERE id=? AND user_id=?", rid, user);
export const listReels = (user: string) => all<Reel>("SELECT * FROM reels WHERE user_id=? AND status<>'uploading' ORDER BY created DESC, rowid DESC", user);
export function newReel(user: string): string {
  const r = id(); exec("INSERT INTO reels (id,user_id,media_id,status,created) VALUES (?,?,?,'uploading',?)", r, user, r, Date.now());
  mkdirSync(mediaDir(r), { recursive: true }); return r;
}
export function startUnderstanding(rid: string, user: string): Limit | null {
  return tx(() => {
    if (isPaused()) return "paused";
    if (used("upload", user) >= config.uploadsPerDay) return "uploads";
    if (!exec("UPDATE reels SET status='understanding', error=NULL WHERE id=? AND user_id=? AND status='uploading'", rid, user).changes) return null;
    exec("INSERT OR REPLACE INTO usage VALUES (?,?,'upload',?)", rid, user, today());
    exec("INSERT OR REPLACE INTO jobs (reel_id,type) VALUES (?, 'understand')", rid);
    return null;
  });
}
export type Details = { product: string; headline: string; price: string; offer: string; style: Style; caption: string };
export function startRender(rid: string, user: string, d: Details): Limit | null {
  return tx(() => {
    const r = getReel(rid, user);
    if (!r || !["needs_review", "failed"].includes(r.status) || !r.info) return null; // a double tap changes nothing
    // Save first: if today's limit is reached the owner's typing is kept.
    exec("UPDATE reels SET product=?, headline=?, price=?, offer=?, style=?, caption=?, status='needs_review', error=NULL WHERE id=?", d.product, d.headline, d.price, d.offer, d.style, d.caption, rid);
    if (isPaused()) return "paused";
    if (used("reel", user) >= config.reelsPerDay) return "yours";
    if (used("reel") >= config.totalPerDay) return "total";
    const last = one<Reel>("SELECT * FROM reels WHERE user_id=? AND id<>? AND made IS NOT NULL AND style=? ORDER BY made DESC, rowid DESC", user, rid, d.style);
    const count = one<{ n: number }>("SELECT count(*) n FROM reels WHERE user_id=? AND made IS NOT NULL", user)!.n;
    exec("UPDATE reels SET status='queued', progress=0, palette=?, music=?, made=? WHERE id=?", last ? (last.palette + 1) % 3 : 0, TRACKS[d.style][count % 3], Date.now(), rid);
    exec("INSERT OR REPLACE INTO usage VALUES (?,?,'reel',?)", rid, user, today());
    exec("INSERT OR REPLACE INTO jobs (reel_id,type) VALUES (?, 'render')", rid);
    return null;
  });
}
/** Same photo and video, different look. It counts only when the owner taps Make my reel. */
export function another(rid: string, user: string): string | null {
  const r = getReel(rid, user); if (!r || r.status !== "ready" || !r.info) return null;
  const n = id(), style = STYLES[(STYLES.indexOf(r.style) + 1) % STYLES.length];
  exec(`INSERT INTO reels (id,user_id,media_id,status,info,ai,checked,product,headline,price,offer,style,caption,created) VALUES (?,?,?,'needs_review',?,?,?,?,?,?,?,?,?,?)`,
    n, user, r.media_id, r.info, r.ai, r.checked, r.product, r.headline, r.price, r.offer, style, r.caption, Date.now());
  return n;
}
export function deleteReel(rid: string, user: string) {
  const r = getReel(rid, user); if (!r || r.status === "rendering" || r.status === "understanding") return false;
  exec("DELETE FROM reels WHERE id=?", rid); removeOutput(rid);
  if (r.status === "queued") exec("DELETE FROM usage WHERE reel_id=? AND kind='reel'", rid);
  if (!one("SELECT 1 FROM reels WHERE media_id=?", r.media_id)) rmSync(mediaDir(r.media_id), { recursive: true, force: true });
  return true;
}
export const setPosted = (rid: string, user: string, v: "yes" | "no") => exec("UPDATE reels SET posted=? WHERE id=? AND user_id=? AND status='ready'", v, rid, user);
export const queueAhead = (rid: string) => one<{ n: number }>("SELECT count(*) n FROM jobs WHERE type='render' AND id < (SELECT id FROM jobs WHERE reel_id=? AND type='render')", rid)?.n ?? 0;

// ---- worker side ----
export type Job = { id: number; reel_id: string; type: "understand" | "render"; attempts: number };
const LEASE = 10 * 60_000;
export function claim(type: Job["type"], now = Date.now()): (Job & { reel: Reel }) | null {
  return tx(() => {
    const j = one<Job>("SELECT * FROM jobs WHERE type=? AND locked_until<? ORDER BY id LIMIT 1", type, now); if (!j) return null;
    exec("UPDATE jobs SET attempts=attempts+1, locked_until=? WHERE id=?", now + LEASE, j.id);
    if (type === "render") exec("UPDATE reels SET status='rendering' WHERE id=?", j.reel_id);
    return { ...j, attempts: j.attempts + 1, reel: one<Reel>("SELECT * FROM reels WHERE id=?", j.reel_id)! };
  });
}
/** Only one server runs at a time, so on start any job still locked belongs to one that stopped. */
export const releaseJobs = () => exec("UPDATE jobs SET locked_until=0");
export const retryLater = (j: Job) => exec("UPDATE jobs SET locked_until=? WHERE id=?", Date.now() + 2000, j.id);
const done = (j: Job) => exec("DELETE FROM jobs WHERE id=?", j.id);
export const setInfo = (rid: string, info: object) => exec("UPDATE reels SET info=? WHERE id=?", JSON.stringify(info), rid);
export const setProgress = (rid: string, p: number) => exec("UPDATE reels SET progress=? WHERE id=?", p, rid);
export const setChecked = (rid: string) => exec("UPDATE reels SET checked=1 WHERE id=?", rid);
export function understood(j: Job, u: Understanding, checked: boolean) {
  tx(() => { exec("UPDATE reels SET status='needs_review', ai=?, checked=?, product=?, headline=?, style=?, caption=? WHERE id=?", JSON.stringify(u), checked ? 1 : 0, u.product, u.headline, u.style, u.caption, j.reel_id); done(j); });
}
export function finished(j: Job) { tx(() => { exec("UPDATE reels SET status='ready', progress=100, error=NULL WHERE id=?", j.reel_id); done(j); }); }
/** `ours` means it wasn't the owner's fault, so it doesn't use up one of their goes. */
export function failed(j: Job, message: string, ours: boolean, status: "failed" | "refused" = "failed") {
  tx(() => {
    exec("UPDATE reels SET status=?, error=? WHERE id=?", status, message, j.reel_id);
    if (ours || j.type === "render") exec("DELETE FROM usage WHERE reel_id=? AND kind=?", j.reel_id, j.type === "render" ? "reel" : "upload");
    done(j);
  });
}

export function cleanUp(now = Date.now()) {
  exec("DELETE FROM sessions WHERE expires<?", now);
  const days = (n: number) => now - n * 86400_000;
  for (const r of all<Reel>("SELECT * FROM reels WHERE created<? AND id NOT IN (SELECT reel_id FROM jobs)", days(1))) {
    const stale = r.status === "uploading" || r.created < days(config.reelDays);
    if (stale) { exec("DELETE FROM reels WHERE id=?", r.id); removeOutput(r.id); }
  }
  // Uploads go after a week, or as soon as no reel uses them.
  for (const r of all<Reel>("SELECT * FROM reels WHERE info IS NOT NULL GROUP BY media_id HAVING min(created)<?", days(config.uploadDays))) {
    if (one("SELECT 1 FROM jobs j JOIN reels x ON x.id=j.reel_id WHERE x.media_id=?", r.media_id)) continue;
    rmSync(mediaDir(r.media_id), { recursive: true, force: true });
    exec("DELETE FROM reels WHERE media_id=? AND status NOT IN ('ready')", r.media_id);
    exec("UPDATE reels SET info=NULL WHERE media_id=?", r.media_id);
  }
}
export const stats = () => ({
  people: one<{ n: number }>("SELECT count(*) n FROM users")!.n, shops: one<{ n: number }>("SELECT count(*) n FROM shops")!.n,
  reelsToday: used("reel"), uploadsToday: used("upload"), paused: isPaused(),
  byStatus: Object.fromEntries(all<{ status: string; n: number }>("SELECT status, count(*) n FROM reels GROUP BY status").map((r) => [r.status, r.n])),
  posted: Object.fromEntries(all<{ posted: string; n: number }>("SELECT posted, count(*) n FROM reels WHERE posted IS NOT NULL GROUP BY posted").map((r) => [r.posted, r.n])),
  waiting: one<{ n: number }>("SELECT count(*) n FROM jobs")!.n,
});
