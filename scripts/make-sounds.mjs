// Makes the short sounds that go with cuts and text from scratch, so nobody has to credit or license them.
import { writeFileSync, mkdirSync, rmSync } from "node:fs";
import { execFileSync } from "node:child_process";
const SR = 48000, TAU = Math.PI * 2; mkdirSync("template/sounds", { recursive: true });
let seed = 11; const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x3fffffff) - 1;
/** Noise through a band that moves: the base of every whoosh and paper sound. */
const band = (n, freq, q) => { let lo = 0, bp = 0; const out = new Float32Array(n); for (let i = 0; i < n; i++) { const f = 2 * Math.sin(Math.PI * Math.min(0.24, freq(i / n) / SR)); lo += f * bp; const hi = rnd() - lo - q * bp; bp += f * hi; out[i] = bp; } return out; };
function save(name, dur, make, peak = 0.8) {
  const n = Math.floor(dur * SR), [L, R] = make(n), max = Math.max(...[L, R].map((c) => c.reduce((m, x) => Math.max(m, Math.abs(x)), 1e-6))), b = Buffer.alloc(44 + n * 4), wav = `template/sounds/${name}.wav`;
  b.write("RIFF", 0); b.writeUInt32LE(36 + n * 4, 4); b.write("WAVEfmt ", 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(2, 22); b.writeUInt32LE(SR, 24); b.writeUInt32LE(SR * 4, 28); b.writeUInt16LE(4, 32); b.writeUInt16LE(16, 34); b.write("data", 36); b.writeUInt32LE(n * 4, 40);
  for (let i = 0; i < n; i++) { const end = Math.min(1, (n - i) / 480); for (const [c, d] of [[0, L], [1, R]]) b.writeInt16LE(Math.round((d[i] / max) * peak * end * 32000), 44 + i * 4 + c * 2); }
  writeFileSync(wav, b); execFileSync("ffmpeg", ["-v", "error", "-y", "-i", wav, "-c:a", "aac", "-b:a", "160k", `template/sounds/${name}.m4a`]); rmSync(wav);
}
const pan = (x, at) => { const n = x.length; return [x.map((v, i) => v * Math.cos(at(i / n) * Math.PI / 2)), x.map((v, i) => v * Math.sin(at(i / n) * Math.PI / 2))]; };
const both = (x) => [x, x], tone = (n, f) => Float32Array.from({ length: n }, (_, i) => f(i / SR, i / n));
const bell = (u, at, w) => Math.exp(-(((u - at) / w) ** 2));

save("whoosh", 0.55, (n) => pan(band(n, (u) => 500 + 5200 * bell(u, 0.5, 0.25), 0.5).map((v, i) => v * bell(i / n, 0.48, 0.2)), (u) => 0.2 + 0.6 * u));
save("whip", 0.3, (n) => pan(band(n, (u) => 1500 + 8500 * bell(u, 0.6, 0.2), 0.35).map((v, i) => v * bell(i / n, 0.58, 0.14)), (u) => 0.8 - 0.6 * u));
save("air", 0.8, (n) => pan(band(n, (u) => 260 + 1500 * u, 0.9).map((v, i) => v * bell(i / n, 0.55, 0.24)), (u) => 0.35 + 0.3 * u));
save("brush", 0.6, (n) => pan(band(n, (u) => 2600 + 900 * Math.sin(u * 9), 0.8).map((v, i) => { const u = i / n; return v * bell(u, 0.42, 0.24) * (0.55 + 0.45 * Math.sin(u * 95 + 3 * Math.sin(u * 23))); }), (u) => 0.9 - 0.8 * u));
save("rip", 0.42, (n) => { let g = 0; return pan(band(n, (u) => 2200 + 2600 * u, 0.6).map((v, i) => { if (i % 190 === 0) g = 0.25 + 0.75 * Math.abs(rnd()); const u = i / n; return v * g * Math.min(1, u * 14) * (1 - u) ** 0.7; }), (u) => 0.25 + 0.5 * u); });
save("pop", 0.16, (n) => both(tone(n, (t) => Math.sin(TAU * (420 * t + 34 * (1 - Math.exp(-t * 60)))) * Math.exp(-t * 34) * Math.min(1, t * 900))));
save("tick", 0.07, (n) => both(tone(n, (t) => (Math.sin(TAU * 2300 * t) * 0.6 + rnd() * 0.5) * Math.exp(-t * 130))));
save("hit", 0.95, (n) => { const air = band(n, () => 1800, 0.8); return both(tone(n, (t) => Math.sin(TAU * (44 * t + 5 * (1 - Math.exp(-t * 22)))) * Math.exp(-t * 4.6)).map((v, i) => v + air[i] * 0.5 * Math.exp(-(i / SR) * 30))); });
save("shutter", 0.2, (n) => both(tone(n, (t) => rnd() * (Math.exp(-t * 170) + 0.8 * (t > 0.075 ? Math.exp(-(t - 0.075) * 120) : 0)) + 0.4 * Math.sin(TAU * 190 * t) * Math.exp(-t * 60))));
save("sparkle", 0.95, (n) => { const L = new Float32Array(n), R = new Float32Array(n); [1568, 2093, 2637, 3136, 4186].forEach((f, k) => { const s = Math.floor(k * 0.055 * SR); for (let i = s; i < n; i++) { const t = (i - s) / SR, v = (Math.sin(TAU * f * t) + 0.35 * Math.sin(TAU * f * 2.01 * t)) * Math.exp(-t * 6.5) * Math.min(1, t * 500); L[i] += v * (1 - k * 0.15); R[i] += v * (0.4 + k * 0.15); } }); return [L, R]; }, 0.6);
save("riser", 1.0, (n) => both(band(n, (u) => 300 + 6500 * u * u, 0.4).map((v, i) => v * (i / n) ** 2.4 * (i / n > 0.97 ? (1 - i / n) / 0.03 : 1))));
