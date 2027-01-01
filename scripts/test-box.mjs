// Sends a made-up photo and video through the machine's own server and checks that a reel comes back.
import { spawn, execFileSync } from "node:child_process";
import { existsSync, readFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
const key = "test-key-test-key-test-key", port = "8099", at = `http://127.0.0.1:${port}/${key}/`, dir = mkdtempSync(join(tmpdir(), "box-"));
execFileSync("ffmpeg", ["-v", "error", "-f", "lavfi", "-i", "testsrc2=s=720x1280:r=30:d=10", "-i", "scripts/test-voice.m4a", "-c:a", "aac", "-c:v", "libx264", "-pix_fmt", "yuv420p", `${dir}/v.mp4`]);
execFileSync("ffmpeg", ["-v", "error", "-f", "lavfi", "-i", "testsrc2=s=900x1200:d=1", "-frames:v", "1", `${dir}/p.jpg`]);
const p = spawn(process.execPath, ["src/box.ts"], { stdio: "inherit", env: { ...process.env, BOX_KEY: key, PORT: port } });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let ok = false;
try {
  for (let i = 0; i < 60; i++) { try { if ((await fetch(`${at}status`)).ok) break; } catch { /* still starting */ } await wait(500); }
  for (const [k, f] of [["photo", "p.jpg"], ["video", "v.mp4"]]) { const r = await fetch(at + k, { method: "PUT", body: readFileSync(`${dir}/${f}`) }); if (!r.ok) throw new Error(await r.text()); }
  const post = async (what, body) => { const r = await fetch(at + what, { method: "POST", body: JSON.stringify(body) }); if (!r.ok) throw new Error(await r.text()); };
  await post("look", {});
  for (const end = Date.now() + 6 * 60_000; Date.now() < end; await wait(1000)) {
    const s = await (await fetch(`${at}status`)).json();
    if (s.state === "prompt" && !s.prompt.voice) throw new Error("The voice in the test video was not heard");
    if (s.state === "prompt" && !/country/i.test(s.prompt.said?.text ?? "")) throw new Error(`The words in the test video were not understood: ${JSON.stringify(s.prompt.said)}`);
    if (s.state === "prompt") await post("make", { lang: "te", product: "Test product", headline: s.prompt.words.te.headlines[0], closing: s.prompt.closings.te[s.prompt.style][0] });
    if (s.state === "ready") { ok = (await (await fetch(`${at}reel.mp4`)).arrayBuffer()).byteLength > 100_000;
      const kit = (await (await fetch(`${at}status`)).json()).reel.instagram; if (!kit.ok || !kit.cover || !(await fetch(at + kit.cover)).ok) throw new Error(`The reel is not ready for Instagram: ${JSON.stringify(kit)}`);
      // This file only exists when every step of the voice cleaning worked.
      if (!existsSync(join(process.env.DATA_DIR ?? ".data", "job/voice.wav"))) throw new Error("The voice in the test video was not cleaned"); break; }
    if (s.state === "failed" || s.state === "refused") throw new Error(s.error);
  }
} finally { p.kill(); }
if (!ok) throw new Error("The test reel didn't arrive");
console.log("Test reel made.");
