// Takes the street, fan and shop noise out of the owner's voice. Runs on its own, so its memory is free again when it exits.
// With no arguments it only downloads the model. Otherwise: <sound in, 48 kHz one-channel WAV> <sound out>.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, renameSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { config } from "./config.ts";

// DPDFNet by Ceva, Apache 2.0, in the ready-to-run copy by the sherpa-onnx project.
const URL = "https://github.com/k2-fsa/sherpa-onnx/releases/download/speech-enhancement-models/dpdfnet2_48khz_hr.onnx", SUM = "0b399f8a58dc4d70d8cd97541f5c39869406145193b957d00a03b66070944928", file = join(config.dataDir, "models/voice/dpdfnet2_48khz_hr.onnx");
if (!existsSync(file)) {
  mkdirSync(dirname(file), { recursive: true }); const r = await fetch(URL); if (!r.ok) throw new Error(`voice cleaner: ${r.status}`);
  const b = Buffer.from(await r.arrayBuffer()); if (createHash("sha256").update(b).digest("hex") !== SUM) throw new Error("The voice cleaner isn't the file we tested");
  writeFileSync(`${file}.part`, b); renameSync(`${file}.part`, file);
}
const [src, dest] = process.argv.slice(2);
if (src) {
  const sherpa: any = createRequire(import.meta.url)("sherpa-onnx-node"), { samples, sampleRate } = sherpa.readWave(src);
  const out = new sherpa.OfflineSpeechDenoiser({ model: { dpdfnet: { model: file, attenuationLimitDb: 40 }, numThreads: 4, provider: "cpu", debug: 0 } }).run({ samples, sampleRate, enableExternalBuffer: false });
  sherpa.writeWave(dest, { samples: out.samples, sampleRate: out.sampleRate });
}
process.exit(0);
