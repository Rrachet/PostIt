// Sends a made-up photo and video through the machine's own server and checks that a reel comes back.
import { spawn, execFileSync } from "node:child_process";
import { readFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
const key = "test-key-test-key-test-key", port = "8099", at = `http://127.0.0.1:${port}/${key}/`, dir = mkdtempSync(join(tmpdir(), "box-"));
execFileSync("ffmpeg", ["-v", "error", "-f", "lavfi", "-i", "testsrc2=s=720x1280:r=30:d=10", "-c:v", "libx264", "-pix_fmt", "yuv420p", `${dir}/v.mp4`]);
execFileSync("ffmpeg", ["-v", "error", "-f", "lavfi", "-i", "testsrc2=s=900x1200:d=1", "-frames:v", "1", `${dir}/p.jpg`]);
const p = spawn(process.execPath, ["src/box.ts"], { stdio: "inherit", env: { ...process.env, BOX_KEY: key, PORT: port } });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let ok = false;
try {
  for (let i = 0; i < 60; i++) { try { if ((await fetch(`${at}status`)).ok) break; } catch { /* still starting */ } await wait(500); }
  for (const [k, f] of [["photo", "p.jpg"], ["video", "v.mp4"]]) { const r = await fetch(at + k, { method: "PUT", body: readFileSync(`${dir}/${f}`) }); if (!r.ok) throw new Error(await r.text()); }
  const r = await fetch(`${at}make`, { method: "POST", body: JSON.stringify({ shop: "Test shop", area: "Test", whatsapp: "9876543210", product: "Test product" }) }); if (!r.ok) throw new Error(await r.text());
  for (const end = Date.now() + 6 * 60_000; Date.now() < end; await wait(1000)) {
    const s = await (await fetch(`${at}status`)).json();
    if (s.state === "ready") { ok = (await (await fetch(`${at}reel.mp4`)).arrayBuffer()).byteLength > 100_000; break; }
    if (s.state === "failed" || s.state === "refused") throw new Error(s.error);
  }
} finally { p.kill(); }
if (!ok) throw new Error("The test reel didn't arrive");
console.log("Test reel made.");
