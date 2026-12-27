// Starts one machine for one submission and tells the page where it is. The photo and video go straight to that machine.
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { Sandbox } from "@vercel/sandbox";
import { snapshotId } from "./_machine.js";

const PER_DEVICE = 5, PER_ADDRESS = 20, DAY = 86_400_000;
const no = (status, error) => Response.json({ error }, { status, headers: { "cache-control": "no-store" } });
const short = (s) => createHash("sha256").update(s).digest("hex").slice(0, 16);

export async function POST(req) {
  if (req.headers.get("sec-fetch-site") && req.headers.get("sec-fetch-site") !== "same-origin") return no(403, "Open PostIt and try from there.");
  const known = /(?:^|; )device=([0-9a-f-]{36})(?:;|$)/.exec(req.headers.get("cookie") ?? "")?.[1], device = known ?? randomUUID();
  const address = short(`postit:${(req.headers.get("x-forwarded-for") ?? "").split(",")[0].trim()}`), owner = short(device);

  try {
    // Many phones share one address on Indian mobile networks, so the limit per address is looser than per phone.
    const { sandboxes } = await Sandbox.list({ tags: { address }, limit: 50 });
    const today = sandboxes.filter((s) => s.createdAt > Date.now() - DAY);
    if (today.length >= PER_ADDRESS || today.filter((s) => s.tags?.device === owner).length >= PER_DEVICE) return no(429, "You've made all of today's free reels. Come back tomorrow for more.");
  } catch (e) { console.error("[start] counting:", e.message); }

  const key = randomBytes(24).toString("base64url");
  try {
    const box = await Sandbox.create({
      name: `reel-${randomUUID()}`, source: { type: "snapshot", snapshotId }, region: "bom1", ports: [8080], resources: { vcpus: 4 },
      timeout: 15 * 60_000, persistent: false, tags: { address, device: owner },
    });
    await box.runCommand({ cmd: "node", args: ["--disable-warning=ExperimentalWarning", "src/box.ts"], cwd: "/opt/postit", detached: true,
      env: { BOX_KEY: key, PORT: "8080", HOME: "/opt/postit/home", DATA_DIR: "/opt/postit/data" } });
    return Response.json({ url: `${box.domain(8080)}/${key}/`, name: box.name }, { headers: { "cache-control": "no-store",
      ...(known ? {} : { "set-cookie": `device=${device}; Path=/; Max-Age=31536000; HttpOnly; Secure; SameSite=Lax` }) } });
  } catch (e) {
    console.error("[start]", e);
    const code = e?.response?.status;
    if (code === 402) return no(503, "This month's free reels are used up. Come back in a few days.");
    return no(503, code === 429 ? "Lots of shops are making reels right now. Try again in a few minutes." : "We couldn't start your reel. Try again in a minute.");
  }
}
