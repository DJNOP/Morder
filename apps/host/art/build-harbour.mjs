// Builds the harbour art in src/village/assets from the project's own original drawings.
//   node art/build-harbour.mjs <ffmpeg> <harbour.png> <boats.png> <houses.png> <output folder>
// The harbour drawing already has a fine gravel square at the scale of the people on it, so its ground
// is used as drawn. Only the sky is taken apart, because the clouds move on their own.
import { spawnSync } from "node:child_process";
import { join } from "node:path";

const [ffmpeg, harbour, boats, houses, out] = process.argv.slice(2);
if (!out) throw new Error("Usage: build-harbour.mjs <ffmpeg> <harbour.png> <boats.png> <houses.png> <output folder>");
const run = (args, input) => {
  const done = spawnSync(ffmpeg, ["-v", "error", "-y", ...args], { input, maxBuffer: 1 << 28 });
  if (done.status !== 0) throw new Error(String(done.stderr));
  return done.stdout;
};
const save = (pixels, w, h, file, quality) =>
  run(["-f", "rawvideo", "-pix_fmt", "rgba", "-s", `${w}x${h}`, "-i", "-", "-c:v", "libwebp", "-quality", String(quality), "-compression_level", "6", "-frames:v", "1", join(out, file)], pixels);

const W = 1920; const H = 1080;
const art = new Uint8ClampedArray(run(["-i", harbour, "-vf", `scale=${W}:${H}:flags=lanczos`, "-f", "rawvideo", "-pix_fmt", "rgba", "-"]));
const at = (x, y) => (Math.min(H - 1, Math.max(0, Math.round(y))) * W + Math.min(W - 1, Math.max(0, Math.round(x)))) * 4;
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const ease = (x) => { const p = clamp(x); return p * p * (3 - 2 * p); };
/** Repeated box blur of an RGB field. */
const blur = (source, w, h, rx, ry) => {
  let a = Float32Array.from(source); let b = new Float32Array(a.length);
  const pass = (n, m, step, stride, r) => {
    for (let j = 0; j < m; j += 1) for (let c = 0; c < 3; c += 1) {
      const from = j * stride + c; let sum = 0;
      const get = (i) => a[from + Math.min(n - 1, Math.max(0, i)) * step];
      for (let i = -r; i <= r; i += 1) sum += get(i);
      for (let i = 0; i < n; i += 1) { b[from + i * step] = sum / (2 * r + 1); sum += get(i + r + 1) - get(i - r); }
    }
    [a, b] = [b, a];
  };
  for (let k = 0; k < 3; k += 1) { pass(w, h, 3, w * 3, rx); pass(h, w, w * 3, 3, ry); }
  return a;
};
// ---- Sky: the picture becomes transparent above the ridge; the clouds get their own layer ----
// The ridge is the drawing's own ink line, followed within a narrow band around these points.
const GUIDE = [[0, 66], [52, 35], [100, 57], [158, 28], [190, 42], [250, 12], [285, 42], [335, 32], [370, 62], [440, 66], [480, 84], [530, 98], [580, 74], [640, 57], [690, 90], [727, 120], [775, 122], [803, 114], [818, 120], [838, 135], [860, 141], [880, 145], [908, 141], [932, 154], [962, 151], [980, 160], [998, 163], [1015, 171], [1045, 177], [1092, 173], [1118, 178], [1140, 182], [1165, 175], [1190, 172], [1210, 166], [1232, 170], [1262, 157], [1300, 157], [1340, 150], [1360, 139], [1382, 143], [1420, 144], [1452, 134], [1505, 112], [1533, 95], [1608, 101], [1642, 94], [1694, 78], [1728, 67], [1800, 72], [1880, 68], [1919, 57]];
const guide = (x) => { const i = Math.max(1, GUIDE.findIndex(([px]) => px >= x)); const [p, q] = [GUIDE[i - 1], GUIDE[i]]; return p[1] + ((q[1] - p[1]) * (x - p[0])) / (q[0] - p[0]); };
const lum = (i) => art[i] * 0.3 + art[i + 1] * 0.59 + art[i + 2] * 0.11;
const BAND = 15; const paths = []; let costs = new Array(2 * BAND + 1).fill(0);
for (let x = 0; x < W; x += 1) {
  const from = []; const base = Math.round(guide(x)); const last = Math.round(guide(Math.max(0, x - 1)));
  costs = costs.map((_, j) => {
    let best = Infinity;
    for (let k = 0; k <= 2 * BAND; k += 1) { const step = Math.abs(base + j - last - k); const cost = step > 4 ? Infinity : costs[k] + step * 9; if (cost < best) { best = cost; from[j] = k; } }
    const y = base + j - BAND;
    return best + lum(at(x, y)) + (x > 740 && x < 1440 ? 7 : 0.5) * Math.abs(j - BAND); // the far, pale mountains have a weaker line
  });
  paths.push({ base, from });
}
const ridge = new Array(W); let j = costs.indexOf(Math.min(...costs));
for (let x = W - 1; x >= 0; x -= 1) { ridge[x] = Math.max(2, paths[x].base + j - BAND); j = paths[x].from[j]; }

const SKY = 212;
// The painted sky, stretched down behind the mountains so that it is whole everywhere.
const smoothRidge = ridge.map((_, x) => { let sum = 0; for (let i = -30; i <= 30; i += 1) sum += ridge[Math.min(W - 1, Math.max(0, x + i))]; return sum / 61; });
const sky = new Float32Array(W * SKY * 3);
for (let x = 0; x < W; x += 1) for (let y = 0; y < SKY; y += 1) for (let c = 0; c < 3; c += 1) {
  const p = (y * Math.max(6, Math.min(smoothRidge[x], ridge[x]) - 5)) / (SKY - 1); const q = Math.floor(p);
  sky[(y * W + x) * 3 + c] = art[at(x, q) + c] * (1 - p + q) + art[at(x, q + 1) + c] * (p - q);
}
const calm = blur(sky, W, SKY, 130, 12);
const sheet = new Uint8ClampedArray(W * SKY * 2 * 4);
const cloudAt = (x, y) => { const i = y * W + x; return [clamp((Math.hypot(...[0, 1, 2].map((c) => sky[i * 3 + c] - calm[i * 3 + c])) - 6) / 24), i]; };
// The upper half is the open sky. Below it lies one 800 pixel cloud tile whose ends cross-fade.
for (let y = 0; y < SKY; y += 1) for (let x = 0; x < W; x += 1) {
  const i = y * W + x;
  for (let c = 0; c < 3; c += 1) sheet[i * 4 + c] = calm[i * 3 + c];
  sheet[i * 4 + 3] = 255;
  if (x >= 800) continue;
  const q = 1 - ease(x / 160); const [a, k] = cloudAt(560 + x, y); const [b, l] = q > 0 ? cloudAt(1360 + x, y) : [0, k];
  const weight = a * (1 - q) + b * q; const to = (SKY * W + i) * 4;
  for (let c = 0; c < 3; c += 1) sheet[to + c] = weight ? (sky[k * 3 + c] * a * (1 - q) + sky[l * 3 + c] * b * q) / weight : 0;
  sheet[to + 3] = 255 * weight;
}
for (let x = 0; x < W; x += 1) for (let y = 0; y <= ridge[x]; y += 1) art[at(x, y) + 3] = 255 * ease((y - ridge[x] + 2) / 2);
console.log(`SKYLINE ${JSON.stringify(Array.from({ length: 49 }, (_, i) => { const x = Math.min(W - 1, i * 40); return [x, ridge[x]]; }))}`);

save(art, W, H, "havn.webp", 84);
save(sheet, W, SKY * 2, "himmel.webp", 80);
for (const [input, file, width] of [[boats, "baade.webp", 1086], [houses, "huse2.webp", 1774]]) {
  run(["-i", input, "-vf", `scale=${width}:-2:flags=lanczos`, "-c:v", "libwebp", "-quality", "82", "-compression_level", "6", "-frames:v", "1", join(out, file)]);
}
