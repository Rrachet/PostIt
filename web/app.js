const $ = (id) => document.getElementById(id);
const form = $("form"), ask = $("ask"), edit = $("edit"), screens = ["form", "working", "ask", "done"];
const MIN = 8, MAX = 20, LIFE = 14 * 60_000; // the machine is switched off after 15 minutes
let box = null, sent = {}, bad = "", clip = null, seen = 0;

const show = (id) => { for (const s of screens) $(s).hidden = s !== id; scrollTo(0, 0); };
const say = (m) => { $("error").textContent = m; $("error").hidden = !m; if (m) $("error").scrollIntoView({ block: "center" }); };
const work = (title, text, value) => { $("work-title").textContent = title; $("work-text").textContent = text; if (value === undefined) $("bar").removeAttribute("value"); else $("bar").value = value; };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const store = { get: (k) => { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } }, set: (k, v) => { try { v ? localStorage.setItem(k, JSON.stringify(v)) : localStorage.removeItem(k); } catch { /* private mode */ } } };
const later = "Check your signal and tap Make my reel to carry on.";

// The board carries the shop's own name as it is typed.
const board = () => { const s = form.elements.shop.value.trim(); $("board-name").textContent = s || "Your product. A ready reel."; $("board-sub").textContent = s ? form.elements.area.value.trim() || "Free for every local shop" : "Free for every local shop"; };
const mine = store.get("shop"); if (mine) for (const k of ["shop", "whatsapp", "area", "lang"]) if (mine[k]) form.elements[k].value = mine[k];
form.addEventListener("input", board); board();

const picked = (id, node, title) => { const b = $(id); b.classList.add("done"); b.querySelector(".pick-view").replaceChildren(node); b.querySelector("b").textContent = title; b.querySelector("small").textContent = "Tap to change it"; };
form.elements.photo.addEventListener("change", () => {
  const f = form.elements.photo.files[0]; if (!f) return; sent.photo = false; say("");
  const img = new Image(); img.alt = ""; img.src = URL.createObjectURL(f); picked("photo-pick", img, "Photo added");
});
form.elements.video.addEventListener("change", () => {
  const f = form.elements.video.files[0]; if (!f) return; sent.video = false; bad = ""; say("");
  const v = document.createElement("video"); v.muted = true; v.playsInline = true; v.preload = "metadata"; v.src = `${URL.createObjectURL(f)}#t=0.5`; picked("video-pick", v, "Video added");
  if (f.size > 100 * 1048576) { bad = "That video is too big. Use one under 100 MB."; return say(bad); }
  v.addEventListener("loadedmetadata", () => {
    const s = v.duration; if (!Number.isFinite(s) || form.elements.video.files[0] !== f) return;
    $("video-pick").querySelector("b").textContent = `Video added, ${Math.round(s)} seconds`;
    bad = s < MIN - 0.3 ? `That video is ${Math.floor(s)} seconds. Add one between ${MIN} and ${MAX} seconds.` : s > MAX + 0.9 ? `That video is ${Math.round(s)} seconds. Trim it to ${MAX} seconds or less and add it again.` : "";
    say(bad);
  });
});

const drop = () => { if (box) navigator.sendBeacon("/api/stop", box.name); box = null; sent = {}; store.set("job", null); };
const alive = () => box && Date.now() - box.at < LIFE;

async function start() {
  if (alive()) return;
  sent = {};
  let r; try { r = await fetch("/api/start", { method: "POST" }); } catch { throw new Error(`You seem to be offline. ${later}`); }
  const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error || "We couldn't start your reel. Try again in a minute.");
  box = { ...j, at: Date.now() };
  for (let i = 0; i < 40; i++) { try { if ((await fetch(`${box.url}status`)).ok) return; } catch { /* still waking up */ } await wait(500); }
  drop(); throw new Error("We couldn't start your reel. Try again in a minute.");
}
const put = (kind, file, from, to) => new Promise((ok, no) => {
  const x = new XMLHttpRequest(); x.open("PUT", box.url + kind);
  x.upload.onprogress = (e) => { if (e.lengthComputable) $("bar").value = from + (to - from) * e.loaded / e.total; };
  x.onload = () => { if (x.status < 300) { sent[kind] = true; return ok(); } let m = ""; try { m = JSON.parse(x.responseText).error; } catch { /* not ours */ } no(new Error(m || `The upload didn't finish. ${later}`)); };
  x.onerror = () => no(new Error(`The upload stopped. ${later}`)); x.send(file);
});
async function make(words) {
  let r; try { r = await fetch(`${box.url}make`, { method: "POST", body: JSON.stringify(words) }); } catch { throw new Error(alive() ? `You seem to be offline. ${later}` : "This reel has expired. Start a new one."); }
  if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || "That didn't work. Try again.");
  box.words = words; store.set("job", box);
}

async function follow(back) {
  show("working"); work("Looking at your product", "Keep this page open.");
  for (let lost = 0; ; await wait(1500)) {
    let s; try { const r = await fetch(`${box.url}status`); if (!r.ok) throw 0; s = await r.json(); lost = 0; } catch {
      if (!alive()) { drop(); show("form"); return say("This reel ran out of time. Tap Make my reel to start again."); }
      if (++lost === 6) work("Waiting for your signal", "We'll carry on as soon as you're back online."); continue;
    }
    if (s.state === "looking") work("Looking at your product", "Keep this page open.");
    else if (s.state === "making") work("Making your reel", "This usually takes a minute or two. Keep this page open.", Math.max(3, s.progress));
    else if (s.state === "asking") { show("ask"); ask.elements.product.focus(); return; }
    else if (s.state === "ready") { try { return await finished(s); } catch { work("Getting your reel", "Almost there."); } }
    else if (s.state === "waiting") { show("form"); return; }
    else { if (s.state === "refused") drop(); show(back); return say(s.error); }
  }
}

async function finished(s) {
  if (seen !== s.version || !clip) {
    work("Getting your reel", "Almost there.");
    const r = await fetch(`${box.url}reel.mp4`); if (!r.ok) throw 0;
    clip = new File([await r.blob()], "reel.mp4", { type: "video/mp4" }); seen = s.version;
    if ($("reel").src) URL.revokeObjectURL($("reel").src);
    $("reel").src = $("download").href = URL.createObjectURL(clip);
  }
  $("done-title").textContent = s.product; $("caption").value = s.caption;
  for (const k of ["product", "headline", "price", "offer", "style"]) edit.elements[k].value = s[k];
  const can = !!navigator.canShare?.({ files: [clip] }); $("share").hidden = !can; $("download").className = can ? "second link" : "main";
  $("edit-box").open = false; show("done");
}

const words = (extra) => ({ ...Object.fromEntries(["shop", "whatsapp", "area", "price", "offer", "lang"].map((k) => [k, form.elements[k].value])), ...extra });

form.addEventListener("submit", async (e) => {
  e.preventDefault(); const el = form.elements, photo = el.photo.files[0], video = el.video.files[0];
  if (!photo) return say("Add a photo of your product."); if (photo.size > 15 * 1048576) return say("That photo is too big. Use one under 15 MB.");
  if (!video) return say("Add a short video of your product."); if (bad) return say(bad);
  if (!el.shop.value.trim()) return say("Add your shop name.");
  if (!/^(?:0091|91(?=\d{10}$)|0)?[6-9]\d{9}$/.test(el.whatsapp.value.replace(/\D/g, ""))) return say("Enter a 10 digit Indian mobile number for WhatsApp.");
  if (!el.consent.checked) return say("Tick the box to confirm you may use these.");
  say(""); store.set("shop", { shop: el.shop.value, whatsapp: el.whatsapp.value, area: el.area.value, lang: el.lang.value });
  show("working"); work("Getting ready", "Keep this page open.");
  try {
    await start(); work("Sending your photo and video", "Keep this page open.", 0);
    if (!sent.photo) await put("photo", photo, 0, 15);
    if (!sent.video) await put("video", video, 15, 100);
    await make(words()); await follow("form");
  } catch (err) { show("form"); say(err.message); }
});
ask.addEventListener("submit", async (e) => {
  e.preventDefault(); const product = ask.elements.product.value.trim(); if (!product) return say("Type the product's name."); say("");
  try { await make({ ...box.words, product }); await follow("ask"); } catch (err) { say(err.message); }
});
edit.addEventListener("submit", async (e) => {
  e.preventDefault(); say(""); if (!box) return say("This reel has expired. Start a new one to make changes.");
  const x = {}; for (const k of ["product", "headline", "price", "offer", "style"]) x[k] = edit.elements[k].value;
  $("reel").pause(); try { await make({ ...box.words, ...x }); await follow("done"); } catch (err) { say(err.message); }
});
$("again").addEventListener("click", () => {
  drop(); clip = null; bad = ""; say(""); for (const k of ["photo", "video"]) { form.elements[k].value = ""; const b = $(`${k}-pick`); b.classList.remove("done"); b.querySelector(".pick-view").replaceChildren(); b.querySelector("b").textContent = `Add a ${k}`; b.querySelector("small").textContent = k === "photo" ? "One product, close up, in good light" : "10 to 15 seconds, phone upright"; }
  form.elements.price.value = form.elements.offer.value = ""; form.elements.consent.checked = false; ask.elements.product.value = ""; show("form");
});
$("share").addEventListener("click", async () => { try { await navigator.share({ files: [clip], text: $("caption").value }); } catch { /* closed the share sheet */ } });
$("copy").addEventListener("click", async () => {
  const c = $("caption"); try { await navigator.clipboard.writeText(c.value); } catch { c.focus(); c.select(); if (!document.execCommand("copy")) return; }
  $("copy").textContent = "Caption copied"; setTimeout(() => ($("copy").textContent = "Copy caption"), 2000);
});

// Reopening the page picks up a reel that is still being made.
const old = store.get("job");
if (old && Date.now() - old.at < LIFE) { box = old; void follow("form"); } else store.set("job", null);
