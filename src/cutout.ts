// Finds the product in a photo and writes a mask of it. Runs on its own, because it needs several GB for a few seconds and the memory is only handed back when it exits.
import { join } from "node:path";
import sharp from "sharp";
import { config } from "./config.ts";

const MODEL = "onnx-community/BiRefNet_lite-ONNX"; // MIT licence
const [src, dest] = process.argv.slice(2);
const tf: any = await import("@huggingface/transformers");
tf.env.cacheDir = join(config.dataDir, "models"); tf.env.allowLocalModels = false;
const [model, processor] = await Promise.all([
  tf.AutoModel.from_pretrained(MODEL, { dtype: "fp32", session_options: { enableCpuMemArena: false, enableMemPattern: false } }), tf.AutoProcessor.from_pretrained(MODEL)]);
if (src) {
  const { data, info } = await sharp(src).removeAlpha().toColourspace("srgb").raw().toBuffer({ resolveWithObject: true });
  const { pixel_values } = await processor(new tf.RawImage(new Uint8ClampedArray(data), info.width, info.height, info.channels));
  const out = Object.values(await model({ input_image: pixel_values }))[0] as any;
  const mask = await tf.RawImage.fromTensor(out[0].sigmoid().mul(255).to("uint8"));
  await sharp(Buffer.from(mask.data), { raw: { width: mask.width, height: mask.height, channels: 1 } }).resize(info.width, info.height, { fit: "fill", kernel: "cubic" }).toColourspace("b-w").png().toFile(dest);
}
process.exit(0);
