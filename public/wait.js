const el = document.getElementById("wait"), bar = el.querySelector("progress"), text = document.getElementById("wait-text");
const started = el.dataset.status;
async function check() {
  try {
    const r = await fetch(`/api/reels/${el.dataset.id}`);
    if (r.ok) {
      const s = await r.json();
      const moved = s.status !== started && !(["queued", "rendering"].includes(started) && ["queued", "rendering"].includes(s.status));
      if (moved) return location.reload();
      if (started !== "understanding") {
        bar.value = Math.max(3, s.progress);
        text.textContent = s.ahead ? `${s.ahead} ${s.ahead === 1 ? "reel is" : "reels are"} ahead of yours.` : "This usually takes a minute or two.";
      }
    } else if (r.status === 401 || r.status === 404) return location.reload();
  } catch { /* no signal; keep trying */ }
  setTimeout(check, 1500);
}
setTimeout(check, 1000);
