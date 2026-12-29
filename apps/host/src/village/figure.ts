import { CLOTHING_COLOURS, type PlayerAppearance } from "@morder/shared";
import { clamp, mix } from "./moment";
import type { FigurePose, P2 } from "./pose";

// Inked figures. Faces come from the project's own painted folk sheets; bodies are drawn on the moving skeleton.
type Ctx = CanvasRenderingContext2D;
type Tone = [string, string, string];
const INK = "#120c18";
const TAU = Math.PI * 2;

const channel = (hex: string, i: number) => parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16);
const blend = (a: string, b: string, p: number) =>
  "#" + [0, 1, 2].map((i) => Math.round(mix(channel(a, i), channel(b, i), p)).toString(16).padStart(2, "0")).join("");
const tone = (hex: string): Tone => [blend(hex, "#120d24", 0.52), hex, blend(hex, "#ffe2b0", 0.26)];

/** Head cut-out: sheet, hair box, lower hair edge, neck box, chin. Pixels in the folk sheets. */
interface Head { sheet: "folkA" | "folkB"; x0: number; x1: number; top: number; hair: number; n0: number; n1: number; neck: number; cx: number; chin: number; braid?: [number, number, number, number] }
type Garment = "coat" | "coat-skirt" | "dress" | "sweater" | "apron";
export interface Look {
  head: Head; garment: Garment; main: Tone; lower: Tone; sleeve: Tone; skin: Tone; boots: Tone;
  shoulder: number; hip: number; under?: Tone; scarf?: Tone; wrap?: Tone; braces?: Tone; belt?: Tone; bag?: Tone; stripes?: string; mittens?: Tone;
}
const head = (sheet: Head["sheet"], x0: number, x1: number, top: number, hair: number, n0: number, n1: number, neck: number, cx: number, chin: number, braid?: Head["braid"]): Head =>
  ({ sheet, x0, x1, top, hair, n0, n1, neck, cx, chin, ...(braid ? { braid } : {}) });
type Extra = Partial<Record<"under" | "scarf" | "wrap" | "braces" | "belt" | "bag" | "mittens" | "sleeve", string>> & { stripes?: string; skin?: string; boots?: string };
const look = (h: Head, garment: Garment, main: string, lower: string, shoulder: number, hip: number, extra: Extra = {}): Look => {
  const { stripes, skin = "#dc9a72", boots = "#6b4429", sleeve = main, ...rest } = extra;
  const tones = Object.fromEntries(Object.entries(rest).map(([k, v]) => [k, tone(v)]));
  return { head: h, garment, main: tone(main), lower: tone(lower), sleeve: tone(sleeve), skin: tone(skin), boots: tone(boots), shoulder: shoulder * 1.1, hip: hip * 1.1, ...tones, ...(stripes ? { stripes } : {}) };
};
/** Sixteen townspeople: a face with its own build and clothes. */
export const LOOKS: Look[] = [
  look(head("folkA", 130, 273, 0, 78, 212, 246, 85, 227, 81), "coat-skirt", "#34655a", "#6a4356", 0.112, 0.085, { scarf: "#b8372f", belt: "#5a3a26" }),
  look(head("folkA", 620, 714, 4, 60, 644, 702, 101, 674, 93), "coat", "#44456a", "#66503a", 0.152, 0.108, { under: "#4a3528", scarf: "#b52f2c" }),
  look(head("folkA", 1068, 1146, 4, 57, 1092, 1131, 84, 1110, 78), "coat", "#7d5230", "#5a473a", 0.12, 0.084, { under: "#4c3b30", bag: "#8a5530" }),
  look(head("folkA", 1484, 1598, 5, 77, 1530, 1577, 89, 1556, 83), "dress", "#7e2f3b", "#7e2f3b", 0.13, 0.125, { sleeve: "#e0cfab", under: "#dcc79c" }),
  look(head("folkA", 198, 264, 442, 500, 211, 253, 519, 235, 511), "sweater", "#d99b22", "#5f5a66", 0.142, 0.096, { braces: "#80502f", skin: "#80503a" }),
  look(head("folkA", 612, 704, 446, 512, 650, 689, 523, 671, 518), "dress", "#2f625e", "#2f625e", 0.112, 0.1, { wrap: "#e6d6ae" }),
  look(head("folkA", 1060, 1144, 445, 510, 1088, 1127, 527, 1108, 521), "dress", "#5b3a5e", "#947688", 0.112, 0.1, { wrap: "#5f3b62" }),
  look(head("folkA", 1510, 1586, 443, 500, 1532, 1571, 522, 1551, 517), "sweater", "#6a7634", "#5f4835", 0.128, 0.088, { braces: "#9a6239" }),
  look(head("folkB", 186, 300, 0, 74, 214, 281, 97, 248, 88), "sweater", "#31543f", "#754f30", 0.158, 0.116, { braces: "#8a5a35", boots: "#c39a63" }),
  look(head("folkB", 628, 707, 3, 74, 654, 687, 85, 671, 82), "coat-skirt", "#c8922f", "#43618a", 0.108, 0.084, { belt: "#60412a", scarf: "#e8dcc0" }),
  look(head("folkB", 1070, 1144, 5, 58, 1092, 1125, 79, 1109, 74), "coat", "#514e58", "#55525c", 0.122, 0.084, { under: "#6a2430" }),
  look(head("folkB", 1476, 1586, 9, 74, 1530, 1571, 83, 1552, 80), "coat-skirt", "#e5a926", "#645e66", 0.116, 0.092, { belt: "#5f4129", scarf: "#4a4650", mittens: "#93323a" }),
  look(head("folkB", 186, 274, 446, 510, 226, 259, 521, 245, 516), "dress", "#873a4c", "#873a4c", 0.112, 0.1, { wrap: "#ead9ba", belt: "#4d3323", skin: "#a96b45" }),
  look(head("folkB", 624, 704, 446, 500, 648, 691, 518, 668, 514), "apron", "#dfcfb4", "#565260", 0.142, 0.104, { under: "#875230" }),
  look(head("folkB", 1062, 1146, 446, 512, 1092, 1129, 523, 1112, 517, [1066, 505, 1093, 556]), "dress", "#872b37", "#465488", 0.126, 0.118, { sleeve: "#e2d2b4", belt: "#5a2028" }),
  look(head("folkB", 1510, 1588, 442, 502, 1530, 1573, 516, 1551, 511), "sweater", "#e6dabd", "#bfa473", 0.122, 0.084, { stripes: "#3e5075", scarf: "#34466b", belt: "#5c3e28" }),
];

/** The chosen colour goes on the main garment and the parts cut from the same cloth. Skin, hair, boots and trim stay. */
export const dressed = ({ figure, colour }: PlayerAppearance): Look => {
  const own = LOOKS[figure]!;
  if (!colour) return own;
  const cloth = tone(CLOTHING_COLOURS[colour]);
  const same = (part: Tone) => (part[1] === own.main[1] ? cloth : part);
  // A cape over other skirts is the main garment.
  const cape = own.wrap && own.lower[1] !== own.main[1];
  return { ...own, main: cloth, lower: same(own.lower), sleeve: same(own.sleeve), ...(cape ? { wrap: cloth } : {}) };
};

export const loadImage = (src: string) => new Promise<HTMLImageElement>((resolve, reject) => {
  const image = new Image();
  image.onload = () => resolve(image);
  image.onerror = () => reject(new Error("The village art could not be loaded."));
  image.src = src;
});
export interface FigureArt { heads: HTMLCanvasElement[]; weave: CanvasPattern }
export const makeCanvas = (w: number, h: number) => {
  const canvas = document.createElement("canvas");
  canvas.width = Math.ceil(w); canvas.height = Math.ceil(h);
  const g = canvas.getContext("2d")!;
  g.imageSmoothingQuality = "high";
  return [canvas, g] as const;
};
const PAD = 16;
const ART = 1.5; // heads are kept a little larger than they are shown
/** Each head is cut once and never warped: the painted face stays the same person in every pose. */
export const prepareFigures = (sheets: Record<"folkA" | "folkB", HTMLImageElement>, ctx: Ctx): FigureArt => {
  const heads = LOOKS.map(({ head: h }) => {
    const bottom = Math.max(h.neck, h.braid?.[3] ?? 0);
    const w = h.x1 - h.x0; const tall = bottom - h.top;
    const [cut, g] = makeCanvas((w + PAD * 2) * ART, (tall + PAD) * ART);
    g.scale(ART, ART); g.translate(PAD - h.x0, PAD / 2 - h.top);
    const taper = 9;
    g.beginPath();
    ([[h.x0, h.top], [h.x1, h.top], [h.x1, h.hair - 6], [h.x1 - 5, h.hair], [h.n1, h.hair], [h.n1 - 2, h.neck - taper], [h.cx + 7, h.neck], [h.cx - 7, h.neck], [h.n0 + 2, h.neck - taper], [h.n0, h.hair], [h.x0 + 5, h.hair], [h.x0, h.hair - 6]] as P2[]).forEach(([x, y]) => g.lineTo(x, y));
    if (h.braid) g.rect(h.braid[0], h.braid[1], h.braid[2] - h.braid[0], h.braid[3] - h.braid[1]);
    g.clip();
    g.drawImage(sheets[h.sheet], h.x0, h.top, w, tall, h.x0, h.top, w, tall);
    return cut;
  });
  const [tile, p] = makeCanvas(96, 96);
  let seed = 71;
  const next = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  p.lineCap = "round";
  for (let i = 0; i < 210; i += 1) {
    const x = next() * 96; const y = next() * 96; const l = 2 + next() * 5;
    p.strokeStyle = next() < 0.66 ? `rgba(10,6,20,${0.12 + next() * 0.26})` : `rgba(255,232,196,${0.05 + next() * 0.13})`;
    p.lineWidth = 0.5 + next() * 0.7; p.beginPath(); p.moveTo(x, y); p.lineTo(x + l * 0.5, y + l); p.stroke();
  }
  return { heads, weave: ctx.createPattern(tile, "repeat")! };
};

const between = (a: P2, b: P2, p: number): P2 => [mix(a[0], b[0], p), mix(a[1], b[1], p)];
/** Smooth outline through all points. */
const smooth = (points: P2[], closed = true, path = new Path2D()) => {
  const n = points.length;
  const at = (i: number) => (closed ? points[(i + n) % n]! : points[clamp(i, 0, n - 1)]!);
  path.moveTo(...points[0]!);
  for (let i = 0; i < (closed ? n : n - 1); i += 1) {
    const [a, b, c, d] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
    path.bezierCurveTo(b[0] + (c[0] - a[0]) / 6, b[1] + (c[1] - a[1]) / 6, c[0] - (d[0] - b[0]) / 6, c[1] - (d[1] - b[1]) / 6, c[0], c[1]);
  }
  if (closed) path.closePath();
  return path;
};

export const drawFigure = (ctx: Ctx, art: FigureArt, p: FigurePose, sunX: number, appearance: PlayerAppearance) => {
  const L = dressed(appearance);
  const { s } = p;
  const u = s / 130; // line weight follows body size
  const lit = clamp((sunX - p.x) / 500, -1, 1); // the low sun warms the edge that faces it

  const line = (points: P2[], width: number, colour = INK, alpha = 1) => {
    ctx.globalAlpha = alpha; ctx.strokeStyle = colour; ctx.lineWidth = width * u; ctx.lineCap = ctx.lineJoin = "round";
    ctx.stroke(smooth(points, false)); ctx.globalAlpha = 1;
  };
  const shape = (path: Path2D, [dark, base, light]: Tone, depth: number, inside?: () => void) => {
    const d = depth * s;
    ctx.fillStyle = dark; ctx.fill(path);
    ctx.save(); ctx.clip(path);
    ctx.save(); ctx.translate(d * 0.3 * (lit || 0.4), -d * 0.12); ctx.fillStyle = base; ctx.fill(path);
    ctx.translate(d * 0.62 * (lit || 0.4), -d * 0.16); ctx.globalAlpha = 0.5; ctx.fillStyle = light; ctx.fill(path); ctx.restore();
    ctx.save(); ctx.translate(p.x, p.y); ctx.scale(u, u); ctx.fillStyle = art.weave; ctx.fillRect(-130, -190, 260, 230); ctx.restore();
    inside?.();
    ctx.save(); ctx.translate(-Math.sign(lit || 1) * 1.3 * u, 0.5 * u); ctx.globalAlpha = 0.55; ctx.strokeStyle = "#ffc27a"; ctx.lineWidth = 1.6 * u; ctx.stroke(path); ctx.restore();
    ctx.restore();
    ctx.strokeStyle = INK; ctx.lineWidth = 1.55 * u; ctx.lineJoin = "round"; ctx.stroke(path);
  };
  /** A limb with soft joints. Radii at start, above the joint, below it, and at the end. */
  const limb = (a: P2, m: P2, b: P2, r: [number, number, number, number], colours: Tone, inside?: () => void) => {
    const mid: P2[] = [a, between(a, m, 0.5), between(a, m, 0.86), between(between(a, b, 0.5), m, 0.93), between(b, m, 0.86), between(b, m, 0.5), b];
    const radius = [r[0], mix(r[0], r[1], 0.6), r[1], (r[1] + r[2]) / 2, r[2], mix(r[2], r[3], 0.5), r[3]];
    const l: P2[] = []; const k: P2[] = [];
    mid.forEach((q, i) => {
      const from = mid[Math.max(0, i - 1)]!; const to = mid[Math.min(mid.length - 1, i + 1)]!;
      const d = Math.hypot(to[0] - from[0], to[1] - from[1]) || 1;
      const nx = (-(to[1] - from[1]) / d) * radius[i]! * s; const ny = ((to[0] - from[0]) / d) * radius[i]! * s;
      l.push([q[0] + nx, q[1] + ny]); k.push([q[0] - nx, q[1] - ny]);
    });
    shape(smooth([...l, ...k.reverse()]), colours, r[1], () => {
      const w = r[1] * s;
      line([[m[0] - w, m[1] - w * 0.15], [m[0] - w * 0.1, m[1] + w * 0.18], [m[0] + w * 0.75, m[1] - w * 0.1]], 1, INK, 0.6);
      line([[m[0] - w * 0.8, m[1] + w * 0.5], [m[0] + w * 0.35, m[1] + w * 0.62]], 0.8, INK, 0.45);
      inside?.();
    });
  };

  // Body cross-section: seen width depends on how far the body has turned.
  const seen = (half: number, yaw: number) => Math.hypot(half * Math.sin(yaw), half * 0.74 * Math.cos(yaw)) * s;
  const edge = (c: P2, half: number, yaw: number, tilt: number, k: number, dy = 0): P2 => {
    const w = seen(half, yaw) * k;
    return [c[0] + w * Math.cos(tilt), c[1] + w * Math.sin(tilt) + dy * s];
  };
  const waistHalf = mix(L.hip, L.shoulder, 0.42) * (L.garment === "sweater" || L.garment === "apron" ? 1 : 0.86);
  const sh = (k: number, dy = 0) => edge(p.shoulders, L.shoulder, p.chestYaw, p.shoulderTilt, k, dy);
  const ch = (k: number, dy = 0) => edge(p.chest, L.shoulder * 0.93, p.chestYaw, p.shoulderTilt * 0.6, k, dy);
  const wa = (k: number, dy = 0) => edge(p.waist, waistHalf, (p.chestYaw + p.yaw) / 2, 0, k, dy);
  const hi = (k: number, dy = 0) => edge(p.pelvis, L.hip, p.yaw, p.hipTilt, k, dy);
  const front = Math.cos(p.chestYaw) * 0.6; // where the front seam sits across the width
  const torso = (low: number) => smooth([sh(-0.28, -0.03), sh(-0.8, -0.012), sh(-1.02, 0.03), ch(-1), wa(-1), hi(-1.02), hi(-0.98, low), hi(0, low + 0.012), hi(0.98, low), hi(1.02), wa(1), ch(1), sh(1.02, 0.03), sh(0.8, -0.012), sh(0.28, -0.03)]);

  // Cloth hem: carried by both legs, trailing the body and moved by the wind.
  const [legA, legB] = p.legs as [FigurePose["legs"][0], FigurePose["legs"][0]];
  const flow = (p.lag * 0.9 + p.wind * 0.014) * s;
  const hem = (low: number, flare: number, wave: number): P2[] => {
    const at = (leg: typeof legA) => (low < 0.5 ? between(leg.hip, leg.knee, low * 2) : between(leg.knee, leg.ankle, low * 2 - 1));
    const a = at(legA); const b = at(legB);
    const w = seen(L.hip + flare, p.yaw);
    const x0 = Math.min(p.pelvis[0] - w, a[0] - 0.045 * s, b[0] - 0.045 * s) + flow;
    const x1 = Math.max(p.pelvis[0] + w, a[0] + 0.045 * s, b[0] + 0.045 * s) + flow;
    const y = (a[1] + b[1]) / 2;
    return [0, 0.17, 0.35, 0.52, 0.7, 0.86, 1].map((q, i) => {
      const x = mix(x0, x1, q);
      const pushed = [a, b].reduce((sum, leg) => sum + (leg[1] - y) * Math.exp(-(((x - leg[0]) / (0.06 * s)) ** 2)), 0);
      return [x, y + pushed * 0.8 + s * (0.016 * Math.sin(q * Math.PI) + wave * Math.sin(i * 2.2 + p.seat + p.wind * 1.4))];
    });
  };
  const skirt = (from: (k: number) => P2, low: number, flare: number, colours: Tone, folds = 6) => {
    const bottom = hem(low, flare, 0.006);
    const a = from(-1.02); const b = from(1.02);
    const l = between(a, bottom[0]!, 0.42); const r = between(b, bottom[6]!, 0.42);
    shape(smooth([a, [l[0] - 0.012 * s, l[1]], ...bottom, [r[0] + 0.012 * s, r[1]], b, between(a, b, 0.5)]), colours, flare + 0.05, () => {
      for (let i = 1; i < folds; i += 1) {
        const q = i / folds; const top = between(a, b, 0.12 + q * 0.76); const end = bottom[Math.round(q * 6)]!;
        const m = between(top, end, 0.5);
        line([[mix(top[0], end[0], 0.12), mix(top[1], end[1], 0.12)], [m[0] + flow * 0.25, m[1]], end], i % 2 ? 1.5 : 0.9, INK, 0.62);
        if (i % 2) line([[top[0] + 2 * u, mix(top[1], end[1], 0.3)], [m[0] + 3 * u, m[1]], [end[0] + 3 * u, end[1]]], 1.6, colours[2], 0.35);
      }
    });
    return bottom;
  };

  const boot = (leg: typeof legA) => {
    const { ankle, toe, heel } = leg;
    const w = 0.03 * s;
    const wide = 0.034 * s;
    shape(smooth([[ankle[0] - w, ankle[1] - 0.05 * s], [ankle[0] - w * 1.05, ankle[1]], [heel[0] - w * 0.9, heel[1]], [toe[0] - wide, toe[1] - 0.012 * s], [toe[0] - wide * 0.7, toe[1] + 0.012 * s], [toe[0] + wide * 0.7, toe[1] + 0.012 * s], [toe[0] + wide, toe[1] - 0.012 * s], [heel[0] + w * 0.9, heel[1]], [ankle[0] + w * 1.05, ankle[1]], [ankle[0] + w, ankle[1] - 0.05 * s]]), L.boots, 0.03, () => {
      for (let i = 0; i < 3; i += 1) { const q = between(ankle, toe, 0.1 + i * 0.24); line([[q[0] - w * 0.5, q[1] - 0.01 * s], [q[0] + w * 0.5, q[1] - 0.004 * s]], 0.9, INK, 0.75); }
      line([[toe[0] - wide, toe[1] + 0.008 * s], [toe[0], toe[1] + 0.013 * s], [toe[0] + wide, toe[1] + 0.008 * s]], 1.7, "#1d110d", 0.9);
    });
  };
  const legs = [legA, legB].sort((a, b) => a.z - b.z);
  const trousers = L.garment === "coat" || L.garment === "sweater" || L.garment === "apron";
  const drawLegs = () => legs.forEach((leg) => {
    boot(leg);
    const thick = L.hip * 0.54;
    if (trousers) limb([leg.hip[0], leg.hip[1] - 0.02 * s], leg.knee, between(leg.knee, leg.ankle, 0.93), [thick * 1.08, thick * 0.94, thick * 0.84, thick * 0.78], L.lower, () => {
      const end = between(leg.knee, leg.ankle, 0.84); line([[end[0] - thick * s, end[1]], [end[0], end[1] + 3 * u], [end[0] + thick * s, end[1] - 1 * u]], 1.1, INK, 0.6);
    });
    else limb(leg.hip, leg.knee, leg.ankle, [0.04, 0.036, 0.032, 0.028], L.boots);
  });

  const drawArm = (arm: FigurePose["arms"][0]) => {
    const { shoulder, elbow, wrist } = arm;
    const thick = L.shoulder * 0.33;
    const d = Math.hypot(wrist[0] - elbow[0], wrist[1] - elbow[1]) || 1;
    const dir: P2 = d < 0.03 * s ? [0, 1] : [(wrist[0] - elbow[0]) / d, (wrist[1] - elbow[1]) / d];
    const palm: P2 = [wrist[0] + dir[0] * 0.022 * s, wrist[1] + dir[1] * 0.022 * s];
    const tip: P2 = [wrist[0] + dir[0] * 0.05 * s + p.lag * 6 * u, wrist[1] + dir[1] * 0.05 * s];
    const n: P2 = [-dir[1], dir[0]]; const hand = 0.019 * s;
    const colours = L.mittens ?? L.skin;
    shape(smooth([[wrist[0] + n[0] * hand * 0.8, wrist[1] + n[1] * hand * 0.8], [palm[0] + n[0] * hand * 1.15, palm[1] + n[1] * hand * 1.15], [tip[0] + n[0] * hand * 0.6, tip[1] + n[1] * hand * 0.6], [tip[0] - n[0] * hand * 0.6, tip[1] - n[1] * hand * 0.6], [palm[0] - n[0] * hand * 1.15, palm[1] - n[1] * hand * 1.15], [wrist[0] - n[0] * hand * 0.8, wrist[1] - n[1] * hand * 0.8]]), colours, 0.02, () => line([between(palm, tip, 0.2), tip], 0.8, INK, 0.6));
    limb([shoulder[0], shoulder[1] + 0.012 * s], elbow, between(elbow, wrist, 0.95), [thick * 1.02, thick * 0.92, thick * 0.84, thick * 0.74], L.sleeve, () => {
      const cuff = between(elbow, wrist, 0.78);
      line([[cuff[0] + n[0] * thick * s, cuff[1] + n[1] * thick * s], [cuff[0] - n[0] * thick * s, cuff[1] - n[1] * thick * s]], 1.3, INK, 0.7);
      if (L.stripes) for (const q of [0.3, 0.6, 0.85]) for (const [a, b] of [[shoulder, elbow], [elbow, wrist]] as const) { const c = between(a, b, q); line([[c[0] - thick * s, c[1]], [c[0] + thick * s, c[1] + 2 * u]], 3.6, L.stripes, 0.85); }
    });
  };

  /** Sleeve and body are one piece of cloth where they have the same colour: no ring around the shoulder. */
  const joinSleeve = (arm: FigurePose["arms"][0]) => {
    if (L.sleeve[1] !== L.main[1] || L.wrap || L.stripes) return;
    const [x, y] = between(arm.shoulder, p.shoulders, 0.22); const r = L.shoulder * 0.3 * s;
    ctx.fillStyle = blend(L.main[1], L.main[2], 0.45); ctx.beginPath(); ctx.ellipse(x, y + r * 0.75, r * 0.7, r * 0.9, 0, 0, TAU); ctx.fill();
    line([[arm.shoulder[0] + (p.shoulders[0] - arm.shoulder[0]) * 0.1, y + r * 1.5], [x, y + r * 2.1]], 1, INK, 0.55);
  };

  const seam = (c: (k: number, dy?: number) => P2, dy = 0) => c(front * 0.9, dy);
  const buttons = (places: P2[]) => places.forEach(([x, y]) => { ctx.fillStyle = "#e2b45a"; ctx.strokeStyle = INK; ctx.lineWidth = 0.8 * u; ctx.beginPath(); ctx.arc(x, y, 1.7 * u, 0, TAU); ctx.fill(); ctx.stroke(); });
  const drawBelt = () => { if (!L.belt) return; const y = [wa(-1.03, 0.012), wa(0, 0.022), wa(1.03, 0.012)]; line(y, 6.4, INK); line(y, 4.2, L.belt[1]); const b = seam(wa, 0.02); ctx.strokeStyle = "#e6b858"; ctx.lineWidth = 1.5 * u; ctx.strokeRect(b[0] - 2.8 * u, b[1] - 2.8 * u, 5.6 * u, 5.4 * u); };

  // ---- Painting order: behind, legs, body, arms, head, collar, raised hand ----
  const behind = p.arms.filter((arm) => arm.z < -0.075 * s / s);
  const over = p.arms.filter((arm) => !behind.includes(arm));
  if (L.garment === "coat") {
    const back = hem(0.68, 0.035, 0.004);
    ctx.fillStyle = blend(L.main[0], "#0c0818", 0.4); ctx.fill(smooth([wa(-0.9), ...back.map(([x, y]) => [x, y - 0.012 * s] as P2), wa(0.9)]));
  }
  behind.forEach(drawArm);
  drawLegs();
  if (L.scarf && L.garment === "coat-skirt" && !L.mittens && appearance.figure === 0) {
    // Long scarf: each piece follows where the shoulder was a little earlier, so it trails and settles.
    const from = sh(0.55, 0.0); const tail: P2[] = [from];
    for (let i = 1; i <= 6; i += 1) tail.push([from[0] + s * (0.026 * i * (0.6 + p.wind * 0.8) + p.lag * i * 0.35), from[1] + s * (0.043 * i - 0.012 * i * p.wind + 0.007 * Math.sin(i * 1.7 + p.wind * 3))]);
    const band = (k: number) => tail.map(([x, y], i) => [x + k * (3.4 + i * 0.55 + Math.sin(i * 1.9 + p.wind * 2) * 0.8) * u, y + k * 1.4 * u] as P2);
    const end = tail[6]!;
    for (let i = -2; i <= 2; i += 1) line([[end[0] + i * 2.6 * u, end[1]], [end[0] + (i * 3 + p.wind * 2) * u, end[1] + 8 * u]], 2, i % 2 ? L.scarf[0] : L.scarf[1]);
    shape(smooth([...band(-1), ...band(1).reverse()]), L.scarf, 0.03, () => { line(band(-0.35), 1, INK, 0.6); line(band(0.4), 0.9, INK, 0.45); });
  }
  if (L.garment === "dress") {
    skirt((k) => wa(k), 0.94, 0.075, L.lower, 7);
    shape(torso(-0.04), L.main, 0.1, () => { line([seam(sh, 0.02), seam(ch), seam(wa)], 1.2, INK, 0.75); buttons([seam(ch, -0.02), seam(ch, 0.02), seam(wa, -0.02)]); });
    if (L.under) {
      const low = hem(0.74, -0.012, 0.004);
      shape(smooth([wa(-0.72), hi(-0.86, 0.03), ...low.slice(1, 6), hi(0.86, 0.03), wa(0.72)]), L.under, 0.08, () => { line([hi(0.2, 0.02), hi(0.62, 0.02), hi(0.6, 0.085), hi(0.22, 0.085), hi(0.2, 0.02)], 1.1, INK, 0.7); });
      shape(smooth([ch(-0.42, -0.03), wa(-0.6), wa(0.6), ch(0.42, -0.03)]), L.main, 0.06);
    }
    drawBelt();
  } else if (L.garment === "coat-skirt") {
    skirt((k) => hi(k), 0.95, 0.055, L.lower, 6);
    const bottom = skirt((k) => wa(k), 0.6, 0.062, L.main, 5);
    shape(torso(-0.045), L.main, 0.1, () => { line([seam(sh, 0.02), seam(ch), seam(wa)], 1.6, INK); line([sh(-0.35, 0), ch(-0.5, -0.01), seam(ch, 0.01)], 1.2, INK, 0.8); line([sh(0.35, 0), ch(0.55, -0.01), seam(ch, 0.01)], 1.2, INK, 0.8); });
    line([seam(wa), seam(hi, 0.03), bottom[3]!], 2, INK, 0.9);
    buttons([seam(ch, 0.015), seam(wa, -0.022), seam(hi, 0.03)]);
    drawBelt();
  } else {
    shape(torso(L.garment === "sweater" ? 0.012 : 0), L.garment === "coat" ? L.under! : L.main, 0.12, () => {
      if (L.stripes) for (const [c, dy] of [[sh, 0.035], [ch, -0.012], [ch, 0.03], [wa, -0.03], [wa, 0.012], [hi, -0.04]] as const) line([c(-1.1, dy), c(0, dy + 0.012), c(1.1, dy)], 4.2, L.stripes, 0.9);
      else if (L.garment === "sweater") {
        for (const k of [-0.5, 0, 0.5]) line([ch(k, -0.06), ch(k + 0.06), wa(k - 0.04), hi(k)], 1, INK, 0.4);
        line([hi(-1, -0.006), hi(0, 0.004), hi(1, -0.006)], 1.4, INK, 0.7);
      } else if (L.garment === "coat") { line([seam(sh, 0.03), seam(ch), seam(wa), seam(hi)], 1.1, INK, 0.8); buttons([seam(ch, 0.01), seam(wa, -0.03), seam(wa, 0.02)]); }
    });
    if (L.garment === "coat") {
      // Two front panels that open as the legs pass between them.
      const bottom = hem(0.68, 0.045, 0.005);
      const gap = 0.2 + 0.1 * p.walking;
      for (const k of [-1, 1] as const) {
        const outer = k < 0 ? bottom.slice(0, 2) : bottom.slice(5).reverse();
        const inner: P2 = between(bottom[3]!, outer[0]!, 0.3 + gap * 0.5);
        const l = front * 0.55;
        shape(smooth([sh(k * 0.26, -0.03), sh(k * 0.8, -0.012), sh(k * 1.05, 0.03), ch(k * 1.04), wa(k * 1.08), hi(k * 1.14), between(hi(k * 1.16), outer[0]!, 0.5), outer[0]!, outer[1]!, inner, between(hi(k * 0.42 + l), inner, 0.45), hi(k * 0.36 + l), wa(k * 0.34 + l), ch(k * 0.32 + l)]), L.main, 0.09, () => {
          const mid = between(outer[0]!, inner, 0.5);
          line([wa(k * 0.8), hi(k * 0.86), mid], 1.5, INK, 0.65); line([wa(k * 0.62 + 0.1 * l), hi(k * 0.66), between(mid, inner, 0.5)], 0.9, INK, 0.5);
          line([hi(k * 0.6, -0.01), hi(k * 1.02, -0.02)], 1.8, INK, 0.7);
        });
        shape(smooth([sh(k * 0.22, -0.034), sh(k * 0.56, -0.004), ch(k * 0.68, -0.028), ch(k * 0.33 + l, 0.02), ch(k * 0.26 + l, -0.03)]), L.main, 0.03);
        if (!L.bag && L.scarf) buttons([ch(k * 0.55 + l * 0.5, 0.03), wa(k * 0.56 + l * 0.5, -0.012), wa(k * 0.56 + l * 0.5, 0.035)]);
      }
    }
    if (L.garment === "apron") {
      const low = hem(0.62, 0.012, 0.004);
      shape(smooth([ch(-0.5, -0.035), ch(-0.62, 0.03), wa(-0.98), hi(-1.04), ...low, hi(1.04), wa(0.98), ch(0.62, 0.03), ch(0.5, -0.035)]), L.under!, 0.1, () => { line([wa(-1), wa(0, 0.012), wa(1)], 2.4, INK, 0.8); line([hi(-0.2, 0.04), hi(0.36, 0.04), hi(0.34, 0.1), hi(-0.18, 0.1), hi(-0.2, 0.04)], 1.1, INK, 0.7); });
      for (const k of [-0.46, 0.46]) { line([sh(k, -0.02), ch(k, -0.03)], 4.6, INK); line([sh(k, -0.02), ch(k, -0.03)], 3, L.under![1]); }
    }
    if (L.braces) for (const k of [-0.5, 0.5]) { const strap = [sh(k * 0.95, -0.015), ch(k + front * 0.2), wa(k * 0.95 + front * 0.2), hi(k * 0.9, -0.01)]; line(strap, 5, INK); line(strap, 3.2, L.braces[1]); buttons([strap[3]!]); }
    if (L.belt) drawBelt();
  }
  if (L.bag) {
    const bag = hi(-1.25, 0.03);
    line([sh(0.7, -0.01), ch(0.1), wa(-0.7), bag], 5, INK); line([sh(0.7, -0.01), ch(0.1), wa(-0.7), bag], 3.2, L.bag[1]);
    const swing = p.lag * s * 0.5;
    shape(smooth([[bag[0] - 0.055 * s + swing, bag[1] - 0.02 * s], [bag[0] + 0.045 * s + swing, bag[1] - 0.028 * s], [bag[0] + 0.05 * s + swing, bag[1] + 0.055 * s], [bag[0] - 0.05 * s + swing, bag[1] + 0.06 * s]]), L.bag, 0.04, () => line([[bag[0] - 0.05 * s + swing, bag[1] + 0.02 * s], [bag[0] + swing, bag[1] + 0.03 * s], [bag[0] + 0.05 * s + swing, bag[1] + 0.016 * s]], 1.2, INK, 0.8));
  }

  const raised = over.filter((arm) => arm.wrist[1] < p.shoulders[1] + 0.03 * s);
  over.filter((arm) => !raised.includes(arm)).forEach((arm) => { drawArm(arm); joinSleeve(arm); });
  if (L.wrap) {
    const drift = flow * 0.35;
    const elbows = [...p.arms].sort((a, b) => a.elbow[0] - b.elbow[0]);
    const [a, b] = [elbows[0]!, elbows[1]!];
    const out = 0.045 * s;
    const low = Math.max(a.elbow[1], b.elbow[1]) + 0.02 * s;
    shape(smooth([sh(-0.3, -0.036), sh(-0.95, -0.02), [a.elbow[0] - out, (a.shoulder[1] + a.elbow[1]) / 2], [a.elbow[0] - out + drift, low], [mix(a.elbow[0], p.waist[0], 0.45) + drift, low + 0.03 * s], ch(-0.12, 0.03), sh(front * 0.4, 0.035), ch(0.12, 0.03), [mix(b.elbow[0], p.waist[0], 0.45) + drift, low + 0.03 * s], [b.elbow[0] + out + drift, low], [b.elbow[0] + out, (b.shoulder[1] + b.elbow[1]) / 2], sh(0.95, -0.02), sh(0.3, -0.036)]), L.wrap, 0.09, () => {
      for (const k of [-0.8, -0.5, 0.5, 0.8]) line([sh(k * 0.8, 0.01), [mix(p.chest[0], k < 0 ? a.elbow[0] : b.elbow[0], Math.abs(k)) + drift * 0.6, low]], 1.1, INK, 0.5);
    });
    for (const [e, k] of [[a, -1], [b, 1]] as const) for (let i = 0; i < 5; i += 1) {
      const x = e.elbow[0] + k * out - k * i * 0.02 * s + drift; const y = low + 0.004 * s + i * 0.006 * s;
      line([[x, y], [x + drift * 0.5 + p.wind * 1.5 * u, y + 0.03 * s]], 1.8, L.wrap[1]);
    }
  }

  // Head: the whole painted head, leading the body. It shifts and tips over the neck; the chin is the pivot.
  const { head: h } = L;
  const sprite = art.heads[appearance.figure]!;
  const k = s / 436 / ART;
  ctx.save();
  ctx.translate(p.neck[0] + p.head.yaw * 0.017 * s, p.neck[1] + p.head.nod * 0.022 * s);
  ctx.rotate(p.head.tilt + p.head.yaw * 0.035);
  ctx.scale(k * (1 - 0.025 * Math.abs(p.head.yaw)), k * (1 - 0.04 * Math.abs(p.head.nod)));
  // Neck drawn under the painted head, so a tilted head never comes loose.
  ctx.fillStyle = L.skin[0]; ctx.fillRect(-11 * ART, -8 * ART, 22 * ART, 26 * ART);
  ctx.drawImage(sprite, -(h.cx - h.x0 + PAD) * ART, -(h.chin - h.top + PAD / 2) * ART);
  ctx.restore();
  const collar = (colours: Tone, drop: number, wide: number) => shape(smooth([sh(-wide, -0.034), sh(-wide * 1.15, -0.018), sh(front * 0.3, drop), sh(wide * 1.15, -0.018), sh(wide, -0.034), sh(front * 0.3, -0.016)]), colours, 0.03, () => line([sh(-wide, -0.022), sh(front * 0.3, drop * 0.4), sh(wide, -0.022)], 1, INK, 0.6));
  if (L.scarf) collar(L.scarf, 0.036, 0.52);
  else if (L.garment === "sweater") collar(L.main, 0.008, 0.42);
  else collar(L.garment === "coat" ? tone("#e8dcc4") : L.wrap ?? L.sleeve, 0.02, 0.38);
  raised.forEach((arm) => { drawArm(arm); joinSleeve(arm); });
};
