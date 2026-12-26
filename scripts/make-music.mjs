// Makes the six backing tracks from scratch, so nobody has to credit or license music.
// 120 beats a minute: scene changes at 2, 5, 7, 9, 11 and 13 seconds all land on a beat.
import { writeFileSync, mkdirSync, rmSync } from "node:fs";
import { execFileSync } from "node:child_process";
const SR = 44100, LEN = 16, N = SR * LEN, BEAT = 0.5;
mkdirSync("template/music", { recursive: true });
const hz = (m) => 440 * 2 ** ((m - 69) / 12);
let seed = 7; const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x3fffffff) - 1;

function track(name, t) {
  const L = new Float32Array(N), R = new Float32Array(N);
  const add = (at, dur, f, pan = 0) => {
    const s = Math.floor(at * SR), n = Math.floor(dur * SR);
    for (let i = 0; i < n && s + i < N; i++) { const x = f(i / SR); L[s + i] += x * (1 - Math.max(0, pan)); R[s + i] += x * (1 + Math.min(0, pan)); }
  };
  const kick = (at, g = 0.8) => add(at, 0.35, (x) => g * Math.sin(2 * Math.PI * (48 * x + 14 * (1 - Math.exp(-x * 26)))) * Math.exp(-x * 9));
  const clap = (at, g = 0.3) => { let lp = 0; add(at, 0.2, (x) => { const n = rnd(); lp += 0.35 * (n - lp); return g * (n - lp) * Math.exp(-x * 24); }); };
  const hat = (at, g = 0.1) => { let p = 0; add(at, 0.06, (x) => { const n = rnd(), y = n - p; p = n; return g * y * Math.exp(-x * 75); }, 0.25); };
  // a tabla-like drum: pitch bends down then rings
  const dha = (at, f = 170, g = 0.4) => add(at, 0.4, (x) => g * Math.sin(2 * Math.PI * (f * x + 5 * (1 - Math.exp(-x * 18)))) * Math.exp(-x * 10), -0.2);
  const pluck = (at, m, g, dec = 5, bright = 0.5) => add(at, 0.9, (x) => { const w = 2 * Math.PI * hz(m) * x; return g * (Math.sin(w) + bright * Math.sin(2 * w) * Math.exp(-x * 6) + bright * 0.5 * Math.sin(3 * w) * Math.exp(-x * 9)) * Math.exp(-x * dec) * Math.min(1, x * 300); }, (m % 5 - 2) / 8);
  const pad = (at, dur, m, g) => add(at, dur, (x) => { const e = Math.min(1, x * 3, (dur - x) * 3), w = 2 * Math.PI * hz(m) * x; return g * e * (Math.sin(w) + 0.5 * Math.sin(w * 1.004) + 0.25 * Math.sin(2 * w)); });
  const bass = (at, dur, m, g = 0.32) => add(at, dur, (x) => { const w = 2 * Math.PI * hz(m) * x; return g * Math.tanh(1.6 * Math.sin(w)) * Math.min(1, x * 120, (dur - x) * 40); });
  for (let bar = 0; bar < 8; bar++) {
    const at = bar * 4 * BEAT, ch = t.chords[bar % t.chords.length], quiet = bar === 0;
    if (t.pad) ch.forEach((m) => pad(at, 2, m, t.pad));
    for (let s = 0; s < 16; s++) {
      const q = at + s * BEAT / 4;
      if (t.kick?.[s] && !(quiet && s > 0)) kick(q, t.kickGain ?? 0.8);
      if (t.clap?.[s] && !quiet) clap(q);
      if (t.hat?.[s] && !quiet) hat(q);
      if (t.dha?.[s]) dha(q, t.dha[s] > 1 ? 250 : 165, 0.36);
      const n = t.tune[(s + bar * 16) % t.tune.length];
      if (n !== null && n !== undefined) pluck(q, ch[0] + 12 + n, t.lead, t.decay, t.bright);
    }
    if (t.bass) t.bass.forEach(([s, l, o]) => bass(at + s * BEAT / 4, l * BEAT / 4, ch[0] - 12 + o));
  }
  kick(13, 1); ch0(pad, t); // land on the call to action
  let peak = 0; for (let i = 0; i < N; i++) { const f = Math.min(1, (LEN - i / SR) / 0.7); L[i] *= f; R[i] *= f; peak = Math.max(peak, Math.abs(L[i]), Math.abs(R[i])); }
  const b = Buffer.alloc(44 + N * 4); b.write("RIFF", 0); b.writeUInt32LE(36 + N * 4, 4); b.write("WAVEfmt ", 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(2, 22); b.writeUInt32LE(SR, 24); b.writeUInt32LE(SR * 4, 28); b.writeUInt16LE(4, 32); b.writeUInt16LE(16, 34); b.write("data", 36); b.writeUInt32LE(N * 4, 40);
  for (let i = 0; i < N; i++) { b.writeInt16LE(Math.round(L[i] / peak * 30000), 44 + i * 4); b.writeInt16LE(Math.round(R[i] / peak * 30000), 46 + i * 4); }
  const wav = `template/music/${name}.wav`; writeFileSync(wav, b);
  execFileSync("ffmpeg", ["-v", "error", "-y", "-i", wav, "-af", "loudnorm=I=-15:TP=-1.5:LRA=9", "-ar", "44100", "-c:a", "aac", "-b:a", "160k", `template/music/${name}.m4a`]); rmSync(wav);
}
const ch0 = (pad, t) => t.chords[0].forEach((m) => pad(13, 3, m, 0.05));
const x = (s) => [...s].map((c) => (c === "." ? 0 : Number(c)));
const _ = null;
track("bazaar", { chords: [[50,57,62],[50,57,62],[48,55,60],[50,57,62]], pad: .03, lead: .2, decay: 6, bright: .8, dha: x("1..2..1.1..21.2."), kick: x("1.......1......."), hat: x("..1...1...1...1."), tune: [0,_,2,3,_,5,_,3,2,_,0,_,_,_,_,_, 7,_,5,3,_,2,_,3,0,_,_,_,_,_,_,_] });
track("tadka", { chords: [[57,60,64],[53,57,60],[55,59,62],[57,60,64]], pad: .025, lead: .17, decay: 7, bright: .6, kick: x("1...1...1...1..."), clap: x("....1.......1..."), hat: x("..1...1...1...1."), dha: x("......2......2.1"), bass: [[0,3,0],[6,2,0],[8,3,0],[14,2,7]], tune: [0,_,_,3,_,_,7,_,_,5,_,3,_,_,_,_] });
track("resham", { chords: [[45,57,60,64],[41,57,60,65],[48,55,60,64],[43,55,59,62]], pad: .07, lead: .15, decay: 3, bright: .25, tune: [0,_,_,_,7,_,_,_,12,_,_,_,7,_,_,_], bass: [[0,14,12]] , kick: x("1..............."), kickGain: .35 });
track("mehfil", { chords: [[50,57,62,65],[46,58,62,65],[48,55,60,64],[45,57,61,64]], pad: .055, lead: .16, decay: 4, bright: .4, dha: x("1.....2...1....."), tune: [0,_,_,2,_,_,3,_,7,_,_,_,5,_,3,_] });
track("sunday", { chords: [[48,60,64,67],[45,57,60,64],[53,57,60,65],[55,59,62,67]], pad: .03, lead: .17, decay: 6, bright: .35, kick: x("1.......1......."), clap: x("....1.......1..."), hat: x("1.1.1.1.1.1.1.1."), bass: [[0,4,12],[8,4,12]], tune: [0,_,4,_,7,_,_,4,_,_,9,_,7,_,_,_] });
track("shutter", { chords: [[52,59,64],[52,59,64],[48,55,60],[50,57,62]], pad: .02, lead: .13, decay: 8, bright: .5, kick: x("1.....1.1......."), clap: x("....1.......1..1"), hat: x("1111111111111111"), bass: [[0,2,0],[3,2,0],[6,2,0],[10,2,3],[12,3,0]], tune: [0,_,_,_,_,_,3,_,_,_,_,_,5,_,_,_] });
