const f = document.getElementById("new");
if (f) {
  const error = document.getElementById("error"), button = f.querySelector("button"), prog = f.querySelector(".progress"), bar = prog.querySelector("progress"), word = prog.querySelector("p");
  const min = +f.dataset.min, max = +f.dataset.max;
  let id = null, sent = {}; // kept so a dropped upload carries on from where it stopped
  const say = (m) => { error.textContent = m; error.hidden = !m; if (m) error.scrollIntoView({ block: "center" }); };
  const show = (box, node, title, note) => { box.classList.add("done"); box.querySelector(".pick-view").replaceChildren(node); box.querySelector("b").textContent = title; box.querySelector("small").textContent = note; };

  f.elements.photo.addEventListener("change", () => {
    const file = f.elements.photo.files[0]; if (!file) return; say(""); sent.photo = false;
    const img = new Image(); img.alt = ""; img.src = URL.createObjectURL(file);
    show(document.getElementById("photo-pick"), img, "Photo added", "Tap to change it");
    if (file.size > 15 * 1048576) say("That photo is too big. Use one under 15 MB.");
  });
  f.elements.video.addEventListener("change", () => {
    const file = f.elements.video.files[0]; if (!file) return; say(""); sent.video = false;
    const vid = document.createElement("video"); vid.muted = true; vid.playsInline = true; vid.preload = "metadata"; vid.src = URL.createObjectURL(file) + "#t=0.5";
    const box = document.getElementById("video-pick"); show(box, vid, "Video added", "Tap to change it"); f.dataset.bad = "";
    vid.addEventListener("loadedmetadata", () => {
      const s = vid.duration; if (!Number.isFinite(s)) return;
      box.querySelector("b").textContent = `Video added, ${Math.round(s)} seconds`;
      f.dataset.bad = s < min - 0.3 ? `That video is ${Math.floor(s)} seconds. Add one between ${min} and ${max} seconds.` : s > max + 0.9 ? `That video is ${Math.round(s)} seconds. Trim it to ${max} seconds or less and add it again.` : "";
      say(f.dataset.bad);
    });
    if (file.size > 100 * 1048576) { f.dataset.bad = "That video is too big. Use one under 100 MB."; say(f.dataset.bad); }
  });

  const put = (kind, file, from, to) => new Promise((ok, fail) => {
    const x = new XMLHttpRequest(); x.open("PUT", `/api/reels/${id}/${kind}`);
    x.upload.onprogress = (e) => { if (e.lengthComputable) bar.value = from + (to - from) * e.loaded / e.total; };
    x.onload = () => { if (x.status < 300) return ok(); let m = ""; try { m = JSON.parse(x.responseText).error; } catch { /* not ours */ } if (x.status === 404) { id = null; sent = {}; } fail(new Error(m || "The upload didn't finish. Try again.")); };
    x.onerror = () => fail(new Error("The upload stopped. Check your signal and tap Continue to carry on."));
    x.send(file);
  });
  const post = async (url, body) => {
    let r; try { r = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body ?? {}) }); } catch { throw new Error("You seem to be offline. Check your signal and tap Continue."); }
    const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error || "That didn't work. Try again."); return j;
  };
  f.addEventListener("submit", async (e) => {
    e.preventDefault(); const photo = f.elements.photo.files[0], video = f.elements.video.files[0];
    if (!photo) return say("Add a photo of your product."); if (!video) return say("Add a short video of your product.");
    if (f.dataset.bad) return say(f.dataset.bad);
    if (!f.elements.consent.checked) return say("Tick the box to confirm you may use these.");
    say(""); button.hidden = true; prog.hidden = false;
    try {
      id ??= (await post("/api/reels")).id;
      if (!sent.photo) { word.textContent = "Uploading your photo"; await put("photo", photo, 0, 15); sent.photo = true; }
      if (!sent.video) { word.textContent = "Uploading your video"; await put("video", video, 15, 100); sent.video = true; }
      await post(`/api/reels/${id}/start`, { consent: true });
      location.href = `/reels/${id}`;
    } catch (err) { say(err.message); button.hidden = false; prog.hidden = true; }
  });
}
