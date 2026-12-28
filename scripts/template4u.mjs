// Brings in the looks and effects from the Template4U repository. Runs when the reel machine is set up, so changes made there reach the next deployment.
// If the download fails, the copy kept in this repository is used.
import { mkdirSync, writeFileSync } from "node:fs";
const REPO = "Rrachet/Template4U", REF = process.env.TEMPLATE4U_REF ?? "HEAD", OUT = "template/template4u";
const FILES = { "shimmer-sweep.html": "registry/components/shimmer-sweep/shimmer-sweep.html", "grain-overlay.html": "registry/components/grain-overlay/grain-overlay.html",
  "grid-pixelate-wipe.html": "registry/components/grid-pixelate-wipe/grid-pixelate-wipe.html", "swiss-grid.svg": "registry/examples/swiss-grid/assets/swiss-grid.svg", LICENSE: "LICENSE" };
try {
  const got = await Promise.all(Object.entries(FILES).map(async ([name, path]) => {
    const r = await fetch(`https://raw.githubusercontent.com/${REPO}/${REF}/${path}`, { signal: AbortSignal.timeout(15_000) }); if (!r.ok) throw new Error(`${path}: ${r.status}`); return [name, await r.text()];
  }));
  mkdirSync(OUT, { recursive: true }); for (const [name, text] of got) writeFileSync(`${OUT}/${name}`, text);
  console.log(`Template4U: ${got.length} files from ${REPO}`);
} catch (e) { console.log("Template4U: using the saved copy.", e.message); }
