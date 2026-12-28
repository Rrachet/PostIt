import { test, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync, existsSync, mkdirSync, utimesSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
const dir = mkdtempSync(join(tmpdir(), "postit-")); process.env.DATA_DIR = dir; process.env.AI_MODE = "off";
const d = await import("../src/db.ts"), { app } = await import("../src/server.ts"), t = await import("../src/text.ts"), u = await import("../src/understand.ts"), { config } = await import("../src/config.ts");
after(() => rmSync(dir, { recursive: true, force: true }));

let n = 0;
const shopOf = (id: string, lang: "en" | "hi" = "en") => ({ user_id: id, name: "Test Shop", area: "Ameerpet", city: "Hyderabad", whatsapp: "9876543210", lang });
const owner = () => { const id = d.signUp(`98${String(10000000 + n++)}`, "password1")!; d.saveShop(shopOf(id)); return id; };
const details = { product: "Jalebi", headline: "Hot today", price: "", offer: "", style: "food" as const, caption: "" };
const info = { duration: 12, width: 1080, height: 1920, hdr: false };
const reviewed = (user: string) => { const r = d.newReel(user); writeFileSync(join(d.mediaDir(r), "video.raw"), "x"); d.setInfo(r, info); d.db.prepare("UPDATE reels SET status='needs_review' WHERE id=?").run(r); return r; };
const reset = () => d.db.exec("DELETE FROM usage; DELETE FROM jobs; DELETE FROM reels");
const env = { incoming: { socket: { remoteAddress: "127.0.0.1" } } };
const call = (path: string, user?: string, init: RequestInit = {}) => app.request(path, { ...init, headers: { ...(user ? { cookie: `s=${d.startSession(user)}` } : {}), ...init.headers } }, env as any);

test("the fourth reel of the day is refused and the typing is kept", () => {
  reset(); const a = owner();
  for (let i = 0; i < 3; i++) assert.equal(d.startRender(reviewed(a), a, details), null);
  const r = reviewed(a); assert.equal(d.startRender(r, a, { ...details, product: "Fourth" }), "yours");
  assert.equal(d.getReel(r, a)!.status, "needs_review"); assert.equal(d.getReel(r, a)!.product, "Fourth");
});
test("a double tap makes one reel and uses one go", () => {
  reset(); const a = owner(), r = reviewed(a); d.startRender(r, a, details); d.startRender(r, a, details);
  assert.equal(d.reelsLeft(a), 2); assert.equal(d.stats().waiting, 1);
});
test("our failure gives the go back; deleting a finished reel does not", () => {
  reset(); const a = owner(), r = reviewed(a); d.startRender(r, a, details); d.failed(d.claim("render")!, "x", true); assert.equal(d.reelsLeft(a), 3);
  assert.equal(d.startRender(r, a, details), null, "it can be tried again"); d.finished(d.claim("render")!); assert.ok(d.deleteReel(r, a)); assert.equal(d.reelsLeft(a), 2);
});
test("the daily total stops everyone", () => {
  reset(); const old = config.totalPerDay; config.totalPerDay = 2; const [a, b, c] = [owner(), owner(), owner()];
  assert.equal(d.startRender(reviewed(a), a, details), null); assert.equal(d.startRender(reviewed(b), b, details), null); assert.equal(d.startRender(reviewed(c), c, details), "total"); config.totalPerDay = old;
});
test("the pause switch stops new reels", () => { reset(); const a = owner(); d.setSetting("paused", "1"); assert.equal(d.startRender(reviewed(a), a, details), "paused"); d.setSetting("paused", "0"); });
test("days follow Indian time", () => { assert.equal(d.today(Date.UTC(2026, 11, 26, 18, 29)), "2026-12-26"); assert.equal(d.today(Date.UTC(2026, 11, 26, 18, 31)), "2026-12-27"); });
test("a job is taken by one worker, and again once its lock runs out", () => {
  reset(); const a = owner(); d.startRender(reviewed(a), a, details);
  const j = d.claim("render")!; assert.ok(j); assert.equal(d.claim("render"), null);
  const again = d.claim("render", Date.now() + 11 * 60_000)!; assert.equal(again.id, j.id); assert.equal(again.attempts, 2);
});
test("the same style never gets the same colours twice in a row", () => {
  reset(); const a = owner(), seen: number[] = [];
  for (let i = 0; i < 3; i++) { const r = reviewed(a); d.startRender(r, a, details); d.finished(d.claim("render")!); seen.push(d.getReel(r, a)!.palette); }
  assert.deepEqual(seen, [0, 1, 2]);
});
test("one owner can't see or change another's reel", async () => {
  reset(); const a = owner(), b = owner(), r = reviewed(a);
  writeFileSync(d.outFile(r, "mp4"), "video"); writeFileSync(d.outFile(r, "jpg"), "img"); writeFileSync(join(d.mediaDir(r), "photo.jpg"), "img");
  d.db.prepare("UPDATE reels SET status='ready' WHERE id=?").run(r);
  for (const p of ["", "/reel.mp4", "/reel.mp4?download=1", "/cover.jpg", "/photo.jpg"]) { assert.equal((await call(`/reels/${r}${p}`, b)).status, 404, p); assert.equal((await call(`/reels/${r}${p}`, a)).status, 200, p); assert.equal((await call(`/reels/${r}${p}`)).status, 303, p); }
  assert.equal((await call(`/api/reels/${r}`, b)).status, 404);
  for (const p of ["delete", "make", "retry", "another", "posted"]) await call(`/reels/${r}/${p}`, b, { method: "POST", body: new URLSearchParams({ product: "Hacked", headline: "x", v: "yes" }) });
  const x = d.getReel(r, a)!; assert.equal(x.status, "ready"); assert.equal(x.product, ""); assert.equal(x.posted, null); assert.equal(d.listReels(b).length, 0);
});
test("forms from other sites are refused", async () => { const a = owner(); assert.equal((await call("/delete-account", a, { method: "POST", headers: { "sec-fetch-site": "cross-site" } })).status, 403); assert.ok(d.getShop(a)); });
test("owner text is shown as text, not run as code", async () => {
  reset(); const a = owner(); d.saveShop({ ...shopOf(a), name: '<script>alert(1)</script>' }); const r = reviewed(a); d.db.prepare("UPDATE reels SET product='\"><img src=x onerror=alert(1)>' WHERE id=?").run(r);
  const h = await (await call(`/reels/${r}`, a)).text(); assert.ok(!h.includes("<script>alert") && !h.includes("<img src=x")); assert.ok(h.includes("&lt;script&gt;"));
});
test("uploads: size limit, both files, and consent", async () => {
  reset(); const a = owner(), { id } = await (await call("/api/reels", a, { method: "POST" })).json() as any;
  const start = (consent: boolean) => call(`/api/reels/${id}/start`, a, { method: "POST", body: JSON.stringify({ consent }), headers: { "content-type": "application/json" } });
  const old = config.photoMax; config.photoMax = 10; assert.equal((await call(`/api/reels/${id}/photo`, a, { method: "PUT", body: "x".repeat(50) })).status, 413); config.photoMax = old;
  assert.ok(!existsSync(join(d.mediaDir(id), "photo.raw"))); assert.equal((await start(true)).status, 400);
  for (const k of ["photo", "video"]) assert.equal((await call(`/api/reels/${id}/${k}`, a, { method: "PUT", body: "abc" })).status, 200);
  assert.equal((await start(false)).status, 400); assert.equal((await start(true)).status, 200); assert.equal(d.getReel(id, a)!.status, "understanding");
  assert.equal((await call(`/api/reels/${id}/photo`, a, { method: "PUT", body: "swap" })).status, 404, "no swapping files after the check has started");
});
test("password guessing is slowed down", async () => {
  const phone = "9811122233"; d.signUp(phone, "password1"); const go = (p: string) => call("/login", undefined, { method: "POST", body: new URLSearchParams({ phone, password: p }) });
  for (let i = 0; i < 10; i++) assert.equal((await go("wrong")).status, 401); assert.equal((await go("password1")).status, 429);
});
test("behind a proxy, one busy address doesn't lock out everyone", async () => {
  config.ipHeader = "x-forwarded-for"; let k = 0;
  const go = (ip: string) => call("/login", undefined, { method: "POST", headers: { "x-forwarded-for": ip }, body: new URLSearchParams({ phone: `97${10000000 + k++}`, password: "x" }) });
  for (let i = 0; i < 200; i++) assert.equal((await go(`${i}.1.1.1, 5.5.5.5`)).status, 401);
  assert.equal((await go("6.6.6.6, 5.5.5.5")).status, 429, "a made-up first address doesn't help"); assert.equal((await go("7.7.7.7")).status, 401); config.ipHeader = "";
});
test("video can be read in pieces, as iPhones need", async () => {
  reset(); const a = owner(), r = reviewed(a); writeFileSync(d.outFile(r, "mp4"), "0123456789"); d.db.prepare("UPDATE reels SET status='ready' WHERE id=?").run(r);
  const x = await call(`/reels/${r}/reel.mp4`, a, { headers: { range: "bytes=2-4" } }); assert.equal(x.status, 206); assert.equal(await x.text(), "234"); assert.equal(x.headers.get("content-range"), "bytes 2-4/10");
  assert.equal(await (await call(`/reels/${r}/reel.mp4`, a, { headers: { range: "bytes=-3" } })).text(), "789"); assert.equal((await call(`/reels/${r}/reel.mp4`, a, { headers: { range: "bytes=50-" } })).status, 416);
});
test("deleting an account removes everything", async () => {
  reset(); const a = owner(), r = reviewed(a); writeFileSync(d.outFile(r, "mp4"), "v"); const s = d.startSession(a);
  await call("/delete-account", a, { method: "POST" });
  assert.ok(!existsSync(d.outFile(r, "mp4")) && !existsSync(d.mediaDir(r))); assert.equal(d.getShop(a), undefined); assert.equal(d.sessionUser(s), undefined); assert.equal(d.getReel(r, a), undefined);
});
test("uploads go after 7 days, reels after 30", () => {
  reset(); const a = owner(), r = reviewed(a), day = 86400_000; writeFileSync(d.outFile(r, "mp4"), "v"); d.db.prepare("UPDATE reels SET status='ready' WHERE id=?").run(r);
  d.cleanUp(Date.now() + 6 * day); assert.ok(existsSync(d.mediaDir(r)));
  d.cleanUp(Date.now() + 8 * day); assert.ok(!existsSync(d.mediaDir(r)) && existsSync(d.outFile(r, "mp4"))); assert.equal(d.another(r, a), null);
  d.cleanUp(Date.now() + 31 * day); assert.ok(!existsSync(d.outFile(r, "mp4"))); assert.equal(d.getReel(r, a), undefined);
});
test("the AI's words can't carry prices or claims", () => {
  for (const s of ["Only ₹99", "50% off", "Best in city", "Pure silk", "100 g pack", "Lowest price", "सबसे अच्छा", "Free delivery", "Handmade with love"]) assert.ok(u.hasClaim(s), s);
  for (const s of ["Hot jalebi, all evening", "Red saree", "Come for a bite", "आज कुछ मीठा हो जाए"]) assert.ok(!u.hasClaim(s), s);
});
test("no built-in headline makes a claim or is too long", async () => {
  const { GROUPS, CLOSINGS } = await import("../src/catalogue.ts");
  for (const g of Object.values(GROUPS)) { for (const h of [...g.en, ...g.hi, ...g.te]) { assert.ok(!u.hasClaim(h), h); assert.ok([...h].length <= 40, h); } for (const [, en, hi, te] of g.items) for (const s of [en, hi, te]) assert.ok(s && [...s].length <= 30 && !u.hasClaim(s), s); }
  for (const l of Object.values(CLOSINGS)) for (const s of Object.values(l).flat()) assert.ok(!u.hasClaim(s) && [...s].length <= 60, s);
});
test("moments always fit the video", () => {
  assert.deepEqual(u.safeMoments([1, 1.5, 6, 9], 12), u.spaced(12)); assert.deepEqual(u.safeMoments([9, 1, 6, 3.5], 12), [1, 3.5, 6, 9]); assert.deepEqual(u.safeMoments([1, 4, 7, 11.5], 12), u.spaced(12));
  for (const dur of [7.8, 8, 10, 15, 20.5]) { const m = u.bestMoments(Array.from({ length: Math.floor(dur * 2) }, () => Math.random()), dur); assert.equal(m.length, 4); assert.ok(m.every((x) => x >= 0 && x + 2 <= dur), `${dur}: ${m}`); }
});
test("phone numbers and prices are tidied, words are not", () => {
  for (const s of ["98765 43210", "+91 98765-43210", "09876543210", "919876543210"]) assert.equal(t.cleanPhone(s), "9876543210");
  for (const s of ["12345", "1234567890", "", "98765432101"]) assert.equal(t.cleanPhone(s), null); assert.equal(t.cleanPhone("9198765432"), "9198765432");
  assert.equal(t.tidyPrice("120"), "₹120"); assert.equal(t.tidyPrice("1,299 / kg"), "₹1,299 / kg"); assert.equal(t.tidyPrice("From Rs 50"), "From Rs 50");
  const c = t.caption({ product: "जलेबी", headline: "मीठा", price: "₹120", offer: "", caption: "" }, shopOf("x", "hi")); assert.match(c, /wa\.me\/919876543210$/); assert.match(c, /₹120/);
});

test("a caption has no stray comma when the area is blank", () => {
  const c = t.caption({ product: "Jalebi", headline: "Hot today", price: "", offer: "", caption: "" }, { name: "Test Shop", area: "", city: "", whatsapp: "9876543210", lang: "en" });
  assert.match(c, /^Test Shop$/m);
});
