import { T } from "/words.js";
const $ = (id) => document.getElementById(id), one = (q) => document.querySelector(q), all = (q) => [...document.querySelectorAll(q)];
const LANGS = ["en", "hi", "te"], STYLES = ["food", "fashion", "home", "services"], LIFE = 14 * 60_000; // the machine is switched off after 15 minutes
const MAX = { product: 30, headline: 40, closing: 60, said: 480 }, SCENE = { headline: 0, product: 1, closing: 2, said: 1 };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const store = { get: (k) => { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } }, set: (k, v) => { try { v ? localStorage.setItem(k, JSON.stringify(v)) : localStorage.removeItem(k); } catch { /* private mode */ } } };

let lang = LANGS.includes(store.get("lang")) ? store.get("lang") : "en";
let files = {}, box = null, plan = null, words = null, style = "home", result = null, clip = null, held = null, problem = null, status = null;
const step = () => document.body.dataset.step;
const go = (s) => { document.body.dataset.step = s; if (s !== "done") $("reel").pause(); scrollTo(0, 0); preview(); };
class Oops extends Error { constructor(code, text) { super(text ?? code); this.code = code; } }

/* ---- words on the page ---- */
function speak() {
  const t = T[lang]; document.documentElement.lang = lang;
  for (const el of all("[data-t]")) el.textContent = t[el.dataset.t];
  for (const el of all("[data-label]")) el.setAttribute("aria-label", t[el.dataset.label]);
  for (const b of all("[data-lang]")) b.setAttribute("aria-pressed", b.dataset.lang === lang);
  for (const k of ["photo", "video"]) if (files[k]) $(`${k}-card`).querySelector("small").textContent = t.tapChange;
  if (problem) say(problem); if (status) work(...status); if (words) write();
}
function say(e) {
  problem = e; $("error").hidden = !e; if (!e) return;
  $("error").firstElementChild.textContent = lang === "en" && e.message !== e.code ? e.message : T[lang].e[e.code] ?? T[lang].e.other;
  $("retry").hidden = !(step() === "add" && files.photo && files.video && ["net", "busy", "other"].includes(e.code)); $("error").scrollIntoView({ block: "nearest" });
}
function work(title, note, pct) {
  status = [title, note, pct]; const t = T[lang];
  if ($("work").textContent !== t[title]) $("work").textContent = t[title];
  $("work-note").textContent = t[note]; $("count").textContent = pct === undefined ? "" : `${Math.round(pct)}%`; $("set").style.setProperty("--done", pct ?? 0);
}
for (const b of all("[data-lang]")) b.addEventListener("click", () => { lang = b.dataset.lang; store.set("lang", lang); speak(); });

/* ---- the prompt: a sentence whose highlighted parts are the settings ---- */
const mine = () => words[lang];
const clock = (s) => `0:${String(Math.round(s)).padStart(2, "0")}`;
function write() {
  const t = T[lang], out = $("prompt"); out.lang = lang; out.classList.toggle("long", !!plan.said); out.replaceChildren();
  const field = (key) => {
    const s = document.createElement("span"); s.contentEditable = "true"; s.spellcheck = false; s.setAttribute("role", "textbox"); s.dataset.key = key; const said = key === "said"; s.dataset.blank = said ? t.noSaid : t.blank; s.textContent = said ? words.said : mine()[key]; if (said) s.lang = plan.said?.lang ?? lang;
    s.setAttribute("aria-label", { product: t.blank, headline: t.shuffle, closing: t.promptTip, said: t.saidLabel }[key]);
    s.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); s.blur(); } });
    s.addEventListener("beforeinput", (e) => {
      const add = e.data ?? e.dataTransfer?.getData("text/plain") ?? ""; if (!e.inputType.startsWith("insert") || e.isComposing) return;
      const room = MAX[key] - [...s.textContent].length + [...String(getSelection())].length;
      if (e.inputType === "insertFromPaste") { e.preventDefault(); document.execCommand("insertText", false, [...add.replace(/\s+/g, " ")].slice(0, Math.max(0, room)).join("")); } else if ([...add].length > room) e.preventDefault();
    });
    s.addEventListener("input", () => { if (!s.textContent.trim()) s.textContent = ""; if (said) { words.said = s.textContent.trim(); return keep(); } mine()[key] = s.textContent.trim(); if (key === "product") { for (const l of LANGS) if (!plan.words[l].product && !words[l].typed) words[l].product = mine().product; mine().typed = true; } if (problem?.code === "needName") say(null); paint(); keep(); });
    s.addEventListener("focus", () => { held = SCENE[key]; preview(); }); s.addEventListener("blur", () => { held = null; preview(); });
    return s;
  };
  for (const part of (plan.said ? t.promptSaid : plan.voice ? t.promptVoice : t.prompt).split(/(\{\w+\})/)) {
    if (part === "{product}") out.append(field("product"));
    else if (part === "{said}") out.append(field("said"));
    else if (part === "{closing}") out.append(field("closing"));
    else if (part === "{seconds}") out.append(String(plan.seconds));
    else if (part === "{times}") { const s = document.createElement("span"); s.className = "times"; s.textContent = plan.moments.map(clock).join(", "); out.append(s); }
    else if (part === "{style}") {
      const b = document.createElement("button"); b.className = "style"; b.title = t.styleLabel; b.textContent = t.styles[style]; b.setAttribute("aria-label", `${t.styles[style]}. ${t.styleLabel}`);
      b.addEventListener("click", () => { style = STYLES[(STYLES.indexOf(style) + 1) % 4]; write(); one(".style").focus(); held = 2; preview(); held = null; keep(); }); out.append(b);
    } else if (part === "{hook}") {
      const f = field("headline"), b = document.createElement("button"); b.className = "shuffle"; b.title = t.shuffle; b.setAttribute("aria-label", t.shuffle);
      b.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 11a8 8 0 1 0-2.3 6.3M20 5v6h-6"/></svg>';
      b.addEventListener("click", () => { const h = plan.words[lang].headlines; mine().headline = h[(h.indexOf(mine().headline) + 1) % h.length]; f.textContent = mine().headline; held = 0; preview(); held = null; keep(); });
      out.append(f, b);
    } else out.append(part);
  }
  // Keep the closing quote mark beside the words it belongs to.
  const sh = out.querySelector(".shuffle"), q = sh.nextSibling; if (q?.data?.startsWith("”")) { q.data = q.data.slice(1); sh.before("”"); }
  $("prompt-tip").textContent = plan.said ? t.promptTipSaid : t.promptTip; paint();
}
function paint() {
  const w = mine(), q = (c, s) => { const e = one(c); e.textContent = s; e.lang = lang; };
  q(".hook", w.headline); q(".tag", w.product); q(".closing", w.closing); q(".what", w.product); $("set").dataset.look = style; one(".closing").classList.toggle("long", [...w.closing].length > 24);
}
const keep = () => store.set("job", box && { ...box, words, style });

/* ---- the card plays the prompt: photo and first line, video and name, last line ---- */
let timer, scene = 0, shot = 0; const calm = matchMedia("(prefers-reduced-motion: reduce)");
function preview() {
  clearTimeout(timer); const set = $("set"), v = $("video-card").querySelector("video");
  if (step() !== "prompt") { set.dataset.scene = step() === "look" && v ? "1" : "0"; if (step() === "look") v?.play().catch(() => {}); return; }
  scene = held ?? scene; set.dataset.scene = scene;
  if (scene === 1 && v && plan) { v.currentTime = plan.moments[shot++ % plan.moments.length]; if (!calm.matches) v.play().catch(() => {}); }
  if (held === null && !calm.matches) timer = setTimeout(() => { scene = (scene + 1) % 3; preview(); }, 2400);
}

/* ---- photo and video ---- */
/** The strongest colour near the middle of the photo becomes the colour of the page. */
function tint(img) {
  const n = 48, c = document.createElement("canvas"); c.width = c.height = n; const g = c.getContext("2d", { willReadFrequently: true });
  try { g.drawImage(img, 0, 0, n, n); } catch { return; }
  const d = g.getImageData(0, 0, n, n).data, bins = Array.from({ length: 24 }, () => [0, 0, 0]); let total = 0;
  const lin = (x) => ((x /= 255) <= .04045 ? x / 12.92 : ((x + .055) / 1.055) ** 2.4);
  for (let i = 0; i < n * n; i++) {
    const [r, gr, b] = [lin(d[i * 4]), lin(d[i * 4 + 1]), lin(d[i * 4 + 2])];
    const l = Math.cbrt(.4122 * r + .5363 * gr + .0515 * b), m = Math.cbrt(.2119 * r + .6807 * gr + .1074 * b), s = Math.cbrt(.0883 * r + .2817 * gr + .63 * b);
    const A = 1.978 * l - 2.4286 * m + .4506 * s, B = .0259 * l + .7828 * m - .8087 * s, C = Math.hypot(A, B); if (C < .05) continue;
    const x = (i % n) / n - .5, y = Math.floor(i / n) / n - .5, w = C * Math.exp(-5 * (x * x + y * y)), h = (Math.atan2(B, A) * 180 / Math.PI + 360) % 360, k = bins[Math.floor(h / 15) % 24];
    k[0] += w; k[1] += w * A / C; k[2] += w * B / C; total += w;
  }
  if (total < 4) return; const best = bins.reduce((a, b) => (b[0] > a[0] ? b : a)); let h = (Math.atan2(best[2], best[1]) * 180 / Math.PI + 360) % 360;
  const root = document.documentElement.style, now = +(root.getPropertyValue("--hue") || 5); if (h - now > 180) h -= 360; if (now - h > 180) h += 360; // turn the short way round
  root.setProperty("--hue", h.toFixed(1)); const y = Math.max(0, 1 - Math.abs(((h + 360) % 360) - 98) / 45); // yellow only looks like yellow when it is light
  root.setProperty("--lum", (.77 + .1 * y).toFixed(3)); root.setProperty("--sat", (.15 + .02 * y).toFixed(3));
  setTimeout(() => { const g2 = document.createElement("canvas").getContext("2d"); g2.fillStyle = getComputedStyle(document.documentElement).backgroundColor; g2.fillRect(0, 0, 1, 1); const p = g2.getImageData(0, 0, 1, 1).data; one("[name=theme-color]").content = `rgb(${p[0]},${p[1]},${p[2]})`; }, 1500);
}
function put(kind, node) { const c = $(`${kind}-card`); c.classList.add("has"); c.querySelector(".media").replaceChildren(node); c.querySelector("small").textContent = T[lang].tapChange; }
function clear(kind) { const c = $(`${kind}-card`); files[kind] = null; $(kind).value = ""; c.classList.remove("has"); c.querySelector(".media").replaceChildren(); c.querySelector("small").textContent = T[lang][`${kind}Tip`]; }
function showPhoto(src) { const img = new Image(); img.alt = ""; img.crossOrigin = "anonymous"; img.onload = () => tint(img); img.src = src; put("photo", img); }
const ready = () => { if (files.photo && files.video && step() === "add") void begin(); };
function addPhoto(f) {
  if (!f) return; say(null); if (f.size > 15 * 1048576) { clear("photo"); return say(new Oops("bigPhoto")); }
  if (files.photo) drop(); files.photo = f; showPhoto(URL.createObjectURL(f)); ready();
}
function addVideo(f) {
  if (!f) return; say(null); if (f.size > 100 * 1048576) { clear("video"); return say(new Oops("bigVideo")); }
  if (files.video) drop(); files.video = null; const v = document.createElement("video"); Object.assign(v, { muted: true, playsInline: true, loop: true, preload: "auto" }); put("video", v);
  let settled = false; const ok = () => { if (settled) return; settled = true; files.video = f; ready(); };
  v.addEventListener("loadedmetadata", () => {
    const s = v.duration; if (Number.isFinite(s) && (s < 7.7 || s > 20.9)) { settled = true; clear("video"); return say(new Oops(s < 8 ? "short" : "long")); }
    if (!calm.matches) v.play().catch(() => {}); ok();
  });
  v.addEventListener("error", ok); setTimeout(ok, 4000); // some phones record a format the browser can't show, but the machine can still read it
  v.src = URL.createObjectURL(f);
}
$("photo").addEventListener("change", (e) => addPhoto(e.target.files[0])); $("video").addEventListener("change", (e) => addVideo(e.target.files[0]));
addEventListener("dragover", (e) => e.preventDefault());
addEventListener("drop", (e) => { e.preventDefault(); if (step() !== "add") return; for (const f of e.dataTransfer.files) f.type.startsWith("image/") ? addPhoto(f) : f.type.startsWith("video/") && addVideo(f); });

/* ---- the machine ---- */
const alive = () => box && Date.now() - box.at < LIFE;
/** Tells us which step failed, so it can be fixed. Never sends the photo, video or words. */
const report = (e) => { if (box) navigator.sendBeacon("/api/stop", `${box.name} ${step()}-${e.fault || e.code || "page"}`); };
function drop() { if (box) navigator.sendBeacon("/api/stop", box.name); box = plan = words = result = null; store.set("job", null); }
const code = (s, m) => s === 429 ? (/tomorrow/.test(m) ? "limit" : "busy") : /month's/.test(m) ? "month" : /enough changes/.test(m) ? "many" : /Type the product/.test(m) ? "needName" : /photo/i.test(m) && !/video/i.test(m) ? "photo" : /video/i.test(m) && !/photo/i.test(m) ? "video" : "other";
async function call(url, options) {
  let r; try { r = await fetch(url, options); } catch { throw new Oops("net"); }
  if (!r.ok) { const m = (await r.json().catch(() => ({}))).error ?? ""; throw new Oops(code(r.status, m), m || undefined); } return r;
}
const send = (kind, from, to) => new Promise((ok, no) => {
  const x = new XMLHttpRequest(); x.open("PUT", box.url + kind); x.upload.onprogress = (e) => { if (e.lengthComputable) work("sending", "lookNote", from + (to - from) * e.loaded / e.total); };
  x.onload = () => { if (x.status < 300) return ok(); let m = ""; try { m = JSON.parse(x.responseText).error; } catch { /* not ours */ } no(new Oops(code(x.status, m), m || undefined)); }; x.onerror = () => no(new Oops("net")); x.send(files[kind]);
});
/** Starts a machine, hands it the photo and video, and waits for the prompt. */
async function study() {
  drop(); work("starting", "lookNote");
  const j = await (await call("/api/start", { method: "POST" })).json(); box = { ...j, at: Date.now() };
  for (let i = 0; ; i++) { try { if ((await fetch(`${box.url}status`)).ok) break; } catch { /* still waking up */ } if (i > 40) throw new Oops("other"); await wait(500); }
  work("sending", "lookNote", 0); await send("photo", 0, 15); await send("video", 15, 100); await call(`${box.url}look`, { method: "POST" });
  return follow();
}
/** Watches the machine until it has something for the owner. */
async function follow() {
  for (let lost = 0; ; await wait(900)) {
    let s; try { const r = await fetch(`${box.url}status`); if (!r.ok) throw 0; s = await r.json(); lost = 0; } catch { if (!alive()) { drop(); throw new Oops("expired"); } if (++lost === 5) work("offline", "offlineNote"); continue; }
    if (s.state === "looking") work({ photo: "seePhoto", video: "seeVideo", words: "seeWords" }[s.step] ?? "seePhoto", "lookNote");
    else if (s.state === "making") work("making", "makeNote", Math.max(1, s.progress));
    else if (s.state === "refused") { const e = new Oops("refused", s.error); report(e); drop(); throw e; }
    else if (s.state === "failed") throw Object.assign(new Oops(code(0, s.error), s.error), { fault: s.fault });
    else return s;
  }
}
function learn(s) {
  plan = s.prompt; style = plan.style;
  words = Object.fromEntries(LANGS.map((l) => [l, { product: plan.words[l].product, headline: plan.words[l].headlines[0], closing: plan.closings[l][style][0] }])); words.said = plan.said?.text ?? "";
}
async function begin() {
  say(null); go("look");
  try { learn(await study()); keep(); status = null; write(); scene = 0; go("prompt"); }
  catch (e) { const k = e.code; report(e); drop(); go("add"); if (k === "refused" || k === "photo") clear("photo"); if (k === "video") clear("video"); say(e instanceof Oops ? e : new Oops("other")); }
}
async function finish(s) {
  result = s.reel; work("fetching", "makeNote", 100);
  clip = new File([await (await call(`${box.url}reel.mp4`)).blob()], "reel.mp4", { type: "video/mp4" });
  const v = $("reel"); if (v.src) URL.revokeObjectURL(v.src); v.src = $("download").href = URL.createObjectURL(clip); v.hidden = false; v.muted = false;
  const can = !!navigator.canShare?.({ files: [clip] }) && matchMedia("(pointer: coarse)").matches; $("share").hidden = !can; $("download").classList.toggle("also", can); status = null; go("done"); v.play().catch(() => { v.muted = true; v.play().catch(() => {}); });
}
$("generate").addEventListener("click", async () => {
  const w = { ...mine(), lang, style, ...(plan?.said && { said: words.said }) }; if (!w.product) { one('[data-key="product"]').focus(); return say(new Oops("needName")); }
  say(null); go("make"); work("making", "makeNote", 0);
  try {
    if (!alive()) { // the owner took their time, so start a fresh machine and carry on with their words
      if (!files.photo || !files.video) { drop(); throw new Oops("expired"); }
      const [saved, look] = [words, style]; await study(); words = saved; style = look; plan ??= {}; }
    const was = plan; await call(`${box.url}make`, { method: "POST", body: JSON.stringify(w) }); plan = was; keep(); await finish(await follow());
  } catch (e) { report(e); const back = plan && words && box; go(back ? "prompt" : "add"); if (!back) for (const k of ["photo", "video"]) if (!files[k]) clear(k); say(e instanceof Oops ? e : new Oops("other")); }
});
$("retry").addEventListener("click", () => begin());
$("back").addEventListener("click", () => { $("reel").hidden = true; write(); go("prompt"); });
$("again").addEventListener("click", () => { drop(); clip = null; $("reel").hidden = true; say(null); clear("photo"); clear("video"); go("add"); });
$("share").addEventListener("click", async () => { try { await navigator.share({ files: [clip], text: result.caption }); } catch { /* closed the share sheet */ } });
$("copy").addEventListener("click", async () => {
  try { await navigator.clipboard.writeText(result.caption); } catch { const a = document.createElement("textarea"); a.value = result.caption; document.body.append(a); a.select(); document.execCommand("copy"); a.remove(); }
  $("copy").textContent = T[lang].copied; setTimeout(() => ($("copy").textContent = T[lang].copy), 2000);
});

speak();
// Reopening the page picks up where the owner left off.
const old = store.get("job");
if (old?.words && Date.now() - old.at < LIFE) (async () => {
  box = { url: old.url, name: old.name, at: old.at }; go("look"); work("starting", "lookNote");
  try {
    let s = await (await call(`${box.url}status`)).json(); if (!s.prompt) throw 0; learn(s); words = old.words; style = old.style; showPhoto(`${box.url}photo.jpg`);
    if (s.state === "making") { go("make"); s = await follow(); } if (s.state === "ready") { write(); return await finish(s); } status = null; write(); go("prompt");
  } catch (e) { if (plan && words && alive()) { write(); go("prompt"); return say(e instanceof Oops ? e : new Oops("other")); } drop(); clear("photo"); clear("video"); go("add"); }
})(); else store.set("job", null);
