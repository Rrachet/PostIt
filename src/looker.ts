// Studies one submission in its own process, so its memory is free again before the background is removed.
import { load } from "./local-ai.ts";
import { aiName, understand } from "./understand.ts";
process.on("message", async ([photo, pics, duration, seed]: [string, { t: number; file: string }[], number, number]) => {
  try { const seen = await understand(photo, pics, duration, "en", seed); process.send!({ seen }, () => process.exit(0)); }
  catch (e) { console.error("[looker]", e); process.exit(1); }
});
process.on("disconnect", () => process.exit(0));
// Load the recognition model while the upload is still arriving.
if (aiName() === "local") load().catch((e) => console.error("[looker] model:", e.message));
