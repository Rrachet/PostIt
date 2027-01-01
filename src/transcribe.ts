// Writes down what the owner says, with the time of every word. Runs on its own, so its memory is free again when it exits.
// With no arguments it only downloads the models. Otherwise: <16 kHz sound file> <from> <to> <file for the answer>.
import { createHash } from "node:crypto";
import { createReadStream, createWriteStream, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { config } from "./config.ts";
import type { Lang } from "./catalogue.ts";
import { joinPieces, mend, withFigures, type Said } from "./words.ts";

// Hindi and Telugu: IndicConformer by AI4Bharat (MIT). English: FastConformer by NVIDIA (CC BY 4.0). Telling the language: Whisper small by OpenAI (Apache 2.0).
const FROM = "https://huggingface.co/parismitaglobalsolutions/indicconformer-sherpa-onnx/resolve/9721eb71eea141fae0982cfcdb9dd2e3d4953c4a/", DIR = join(config.dataDir, "models/speech");
const FILES: Record<string, string> = {
  "hi/model.int8.onnx": "915c71e04dd7e5378a4057fdebb252b3a587188e4e99db6d7ce0909ad5ad05fa", "te/model.int8.onnx": "710f176e33080f1be84b4f38bb5f33be3f522dcf4f191bf4d5cc89f7a85924f3", "tokens.txt": "ee60967630213f31951817ac8b402b92ec18cce80718a24a49b388e56672dfb2",
  "en/model.int8.onnx": "28b9261a53028a7c99ff0799f44fb53f19c78b68cc4cf40637ac9c16cb1fbc6f", "en/tokens.txt": "89c165b98df7af718ec0e872177279bfad4ade51331f1be92753c9583a1ef30d",
  "whisper-multilingual-swift/encoder.int8.onnx": "c4cd5d7edac73d7f2630706b8890d148321a7174085b83d11167838432866ed7", "whisper-multilingual-swift/decoder.int8.onnx": "193508bf805c3fb0212836c49515a4aad3465bf25afcaa069d745490a3d932ce",
};
const at = (f: string) => join(DIR, f);

async function fetchModels() {
  await Promise.all(Object.entries(FILES).map(async ([f, sum]) => {
    if (existsSync(at(f))) return; mkdirSync(dirname(at(f)), { recursive: true });
    const r = await fetch(FROM + f); if (!r.ok || !r.body) throw new Error(`${f}: ${r.status}`);
    await pipeline(Readable.fromWeb(r.body as any), createWriteStream(`${at(f)}.part`));
    const hash = createHash("sha256"); await pipeline(createReadStream(`${at(f)}.part`), hash); if (hash.digest("hex") !== sum) throw new Error(`${f} isn't the file we tested`);
    renameSync(`${at(f)}.part`, at(f));
  }));
}

// Whisper mixes up neighbouring languages, so its guess is read as the nearest of our three.
const NEAR: Record<string, Lang> = { en: "en", hi: "hi", ur: "hi", mr: "hi", ne: "hi", pa: "hi", sd: "hi", gu: "hi", sa: "hi", bn: "hi", te: "te", kn: "te", ta: "te", ml: "te", si: "te" };

await fetchModels();
const [pcm, from, to, dest] = process.argv.slice(2);
if (pcm) {
  const sherpa: any = createRequire(import.meta.url)("sherpa-onnx-node"), b = readFileSync(pcm), all = new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + (b.byteLength & ~3)));
  const start = Math.max(0, Number(from) - 0.3), samples = all.slice(Math.round(start * 16000), Math.round((Number(to) + 0.4) * 16000)), common = { numThreads: 4, provider: "cpu", debug: 0 };
  const hear = (r: any, s: Float32Array) => { const st = r.createStream(); st.acceptWaveform({ sampleRate: 16000, samples: s }); return st; };
  const w = at("whisper-multilingual-swift/"), ear = new sherpa.SpokenLanguageIdentification({ whisper: { encoder: `${w}encoder.int8.onnx`, decoder: `${w}decoder.int8.onnx` }, ...common });
  // Another language gets no subtitles, because writing it down as one of ours gives nonsense. It is only ruled out when two different parts of the talk agree.
  const half = Math.max(0, samples.length - 16000 * 8), guess = (s: Float32Array): Lang | undefined => NEAR[ear.compute(hear(ear, s))], lang = guess(samples.slice(0, 16000 * 12)) ?? guess(samples.slice(half));
  if (!lang) { writeFileSync(dest, JSON.stringify({ lang: "en", words: [] } satisfies Said)); process.exit(0); }
  const r = new sherpa.OfflineRecognizer({ featConfig: { sampleRate: 16000, featureDim: 80 }, modelConfig: { nemoCtc: { model: at(`${lang}/model.int8.onnx`) }, tokens: at(lang === "en" ? "en/tokens.txt" : "tokens.txt"), ...common } });
  const st = hear(r, samples); r.decode(st); const { tokens, timestamps } = r.getResult(st);
  writeFileSync(dest, JSON.stringify({ lang, words: mend(withFigures(joinPieces(tokens, timestamps, start), lang)) } satisfies Said));
}
process.exit(0);
