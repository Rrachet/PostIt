// Runs once per deployment. It lays out the page, then sets up one machine with everything a reel needs and saves a copy of it.
// Each submission starts from that copy, so nothing is installed while a shop owner waits.
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Sandbox, Snapshot } from "@vercel/sandbox";

rmSync("dist", { recursive: true, force: true }); mkdirSync("dist/static", { recursive: true });
cpSync("web", "dist", { recursive: true });
for (const f of ["app.css", "photo.svg", "video.svg", "icon.svg", "icon-192.png", "icon-512.png"]) cpSync(`public/${f}`, `dist/static/${f}`);
cpSync("template/fonts", "dist/static/fonts", { recursive: true });
if (process.argv.includes("--page-only")) process.exit(0);

const pack = join(tmpdir(), "postit.tgz");
execFileSync("tar", ["czf", pack, "package.json", "package-lock.json", "src", "template", "scripts"]);

const box = await Sandbox.create({ name: `setup-${Date.now()}`, region: "bom1", resources: { vcpus: 4 }, timeout: 20 * 60_000, persistent: false });
try {
  await box.writeFiles([{ path: "/tmp/postit.tgz", content: readFileSync(pack) }]);
  await box.writeFiles([{ path: "/tmp/setup-box.sh", content: readFileSync("scripts/setup-box.sh") }]);
  const user = (await (await box.runCommand("id", ["-un"])).stdout()).trim();
  for (const [args, sudo] of [[["system", user], true], [["app"], false]]) {
    const done = await box.runCommand({ cmd: "bash", args: ["/tmp/setup-box.sh", ...args], sudo, stdout: process.stdout, stderr: process.stderr });
    if (done.exitCode !== 0) throw new Error(`Setting up the machine failed at "${args[0]}" with code ${done.exitCode}`);
  }
  const { snapshotId } = await box.snapshot({ expiration: 0 });
  writeFileSync("api/_machine.js", `export const snapshotId = ${JSON.stringify(snapshotId)};\n`);
  console.log("Machine saved:", snapshotId);
  // Keep this copy and the one the live site is still using. Older ones only take up space.
  try {
    const { snapshots } = await Snapshot.list({ limit: 50 });
    for (const s of snapshots.sort((a, b) => b.createdAt - a.createdAt).slice(2)) await (await Snapshot.get({ snapshotId: s.id })).delete();
  } catch (e) { console.log("Old copies were left in place:", e.message); }
} catch (e) { await box.stop().catch(() => {}); throw e; }
