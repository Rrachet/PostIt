import { config } from "./config.ts";
import { join } from "node:path";
import sharp from "sharp";
import { BLOCKED, ITEMS, NOTHING, type Item } from "./catalogue.ts";

// SigLIP: a small open model that scores how well a picture matches a sentence.
const MODEL = "Xenova/siglip-base-patch16-224";
type Vec = Float32Array;
let loading: Promise<Loaded> | null = null;
type Loaded = { embed: (files: string[]) => Promise<Vec[]>; items: Vec[]; blocked: Vec[]; nothing: Vec[] };

const unit = (v: Float32Array): Vec => { let n = 0; for (const x of v) n += x * x; n = Math.sqrt(n) || 1; return v.map((x) => x / n); };
export const dot = (a: Vec, b: Vec) => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i] * b[i]; return s; };

export function load(): Promise<Loaded> {
  return (loading ??= (async () => {
    const tf: any = await import("@huggingface/transformers");
    tf.env.cacheDir = join(config.dataDir, "models");
    tf.env.allowLocalModels = false;
    const opts = { dtype: "q8" };
    const [tok, text, proc, vision] = await Promise.all([
      tf.AutoTokenizer.from_pretrained(MODEL), tf.SiglipTextModel.from_pretrained(MODEL, opts),
      tf.AutoProcessor.from_pretrained(MODEL), tf.SiglipVisionModel.from_pretrained(MODEL, opts)]);
    const rows = (t: any): Vec[] => { const [n, d] = t.dims; return Array.from({ length: n }, (_, i) => unit(Float32Array.from(t.data.slice(i * d, (i + 1) * d)))); };
    const words = async (list: string[]) => {
      const out: Vec[] = [];
      for (let i = 0; i < list.length; i += 16) out.push(...rows((await text(tok(list.slice(i, i + 16).map((s) => `a photo of ${s}`), { padding: "max_length", truncation: true }))).pooler_output));
      return out;
    };
    const embed = async (files: string[]) => {
      const out: Vec[] = [];
      for (let i = 0; i < files.length; i += 4) {
        const imgs = await Promise.all(files.slice(i, i + 4).map(async (f) => {
          const { data, info } = await sharp(f).resize(448, 448, { fit: "cover" }).removeAlpha().toColourspace("srgb").raw().toBuffer({ resolveWithObject: true });
          return new tf.RawImage(new Uint8ClampedArray(data), info.width, info.height, info.channels);
        }));
        out.push(...rows((await vision(await proc(imgs))).pooler_output));
      }
      return out;
    };
    const items = await words(ITEMS.map((i) => i.prompt)), blocked = await words(BLOCKED.map((b) => b[0])), nothing = await words(NOTHING);
    await text.dispose?.();
    return { embed, items, blocked, nothing };
  })().catch((e) => { loading = null; throw e; }));
}

export type LocalResult = { ranked: { item: Item; p: number }[]; pNothing: number; blocked: { reason: string; p: number; prompt: string }; photo: Vec; frames: Vec[] };

export async function look(photo: string, frames: string[]): Promise<LocalResult> {
  const m = await load();
  const [p, ...f] = await m.embed([photo, ...frames]);
  // The photo counts for most; the video settles close calls.
  const score = (t: Vec) => 0.7 * dot(p, t) + 0.3 * (f.length ? f.reduce((s, x) => s + dot(x, t), 0) / f.length : dot(p, t));
  const T = 100; // sharpens small similarity differences into probabilities
  const all = [...m.items.map(score), ...m.nothing.map(score)];
  const max = Math.max(...all), e = all.map((s) => Math.exp((s - max) * T)), sum = e.reduce((a, b) => a + b, 0);
  const ranked = ITEMS.map((item, i) => ({ item, p: e[i] / sum })).sort((a, b) => b.p - a.p);
  // Any single picture can trip the content check, compared with ordinary shop goods.
  let blocked = { reason: "", p: 0, prompt: "" };
  for (const v of [p, ...f]) {
    const ord = [...m.items, ...m.nothing].map((t) => dot(v, t)), bad = m.blocked.map((t) => dot(v, t));
    const mx = Math.max(...ord, ...bad), so = ord.reduce((s, x) => s + Math.exp((x - mx) * T), 0), sb = bad.map((x) => Math.exp((x - mx) * T));
    const total = so + sb.reduce((a, b) => a + b, 0);
    const byReason: Record<string, number> = {}; sb.forEach((x, i) => (byReason[BLOCKED[i][1]] = (byReason[BLOCKED[i][1]] ?? 0) + x / total));
    for (const [reason, pr] of Object.entries(byReason)) if (pr > blocked.p) blocked = { reason, p: pr, prompt: BLOCKED[sb.indexOf(Math.max(...sb))][0] };
  }
  return { ranked, pNothing: e.slice(ITEMS.length).reduce((a, b) => a + b, 0) / sum, blocked, photo: p, frames: f };
}
