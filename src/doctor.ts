// Checks that this computer has what PostIt needs.
import { run } from "./media.ts";
import { hyperframes } from "./render.ts";
let bad = 0;
const check = async (name: string, fn: () => Promise<string>, fix: string) => { try { console.log(`OK       ${name}: ${await fn()}`); } catch (e) { bad++; console.log(`MISSING  ${name}\n         ${fix}`); if (e instanceof Error) console.log(e.message.slice(-600)); } };
await check("Node.js", async () => { const [a, b] = process.versions.node.split(".").map(Number); if (a < 22 || (a === 22 && b < 19)) throw 0; return process.versions.node; }, "Install Node 22.19 or newer from https://nodejs.org");
for (const t of ["ffmpeg", "ffprobe"]) await check(t, async () => (await run(t, ["-version"])).split("\n")[0].split(" ").slice(0, 3).join(" "), "Mac: brew install ffmpeg    Windows: winget install ffmpeg    Ubuntu: sudo apt install ffmpeg");
await check("Video cutting (libx264)", async () => { if (!(await run("ffmpeg", ["-hide_banner", "-encoders"])).includes("libx264")) throw 0; return "yes"; }, "Install a full build of FFmpeg.");
await check("Chrome for rendering", async () => { await hyperframes(process.cwd(), ["browser", "ensure"]); return "ready"; }, "Run: npx hyperframes browser ensure");
console.log(bad ? `\n${bad} thing(s) to fix.` : "\nEverything is ready. Run: npm start"); process.exitCode = bad ? 1 : 0;
