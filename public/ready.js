import "./once.js";
const box = document.getElementById("ready"), share = document.getElementById("share"), copy = document.getElementById("copy"), cap = document.getElementById("caption");
copy.addEventListener("click", async () => {
  // The clipboard needs https; on plain http fall back to selecting the text.
  try { await navigator.clipboard.writeText(cap.value); } catch { cap.focus(); cap.select(); if (!document.execCommand("copy")) return; }
  copy.textContent = "Caption copied"; setTimeout(() => (copy.textContent = "Copy caption"), 2000);
});
// Phones only allow sharing right after a tap, so the file is fetched beforehand.
if (navigator.canShare?.({ files: [new File(["x"], "reel.mp4", { type: "video/mp4" })] })) {
  share.hidden = false; share.disabled = true; share.textContent = "Getting it ready to share";
  document.getElementById("download").className = "second";
  try {
    const file = new File([await (await fetch(box.dataset.src)).blob()], "reel.mp4", { type: "video/mp4" });
    share.disabled = false; share.textContent = "Share";
    share.addEventListener("click", async () => { try { await navigator.share({ files: [file], text: cap.value }); } catch { /* closed the share sheet */ } });
  } catch { share.hidden = true; document.getElementById("download").className = "main"; }
}
