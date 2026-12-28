import { MORNING_DURATION_MS } from "@morder/shared";
import folkAUrl from "./assets/folkA.webp";
import folkBUrl from "./assets/folkB.webp";
import housesUrl from "./assets/huse.webp";
import squareUrl from "./assets/plads.webp";
import propsUrl from "./assets/rekvisitter.webp";
import { drawFigure, makeCanvas, prepareFigures } from "./figure";
import { FACADES, H, HOMES, W, type Place, type Town } from "./layout";
import { clamp, dayClock, doorAt, ease, mix, nearness, vary, type Moment } from "./moment";
import { planWalk, poseFigure, reactionFor, type FigurePose } from "./pose";

type Ctx = CanvasRenderingContext2D;
type Image2D = HTMLImageElement;
const TAU = Math.PI * 2;

/** Alive, or the neighbour a public vote has just named: they are still standing there. */
const isPresent = (moment: Moment, seat: number) =>
  moment.seats[seat]!.alive || (moment.kind === "vote-result" && moment.focus === seat);

/** Every visible inhabitant at t seconds into the public moment. Used by the painter and by the test surface. */
export const figuresAt = (town: Town, moment: Moment, t: number, still = false): FigurePose[] => {
  if (moment.kind === "night") return [];
  const rank = nearness(town.places.map(({ spot }) => spot), moment.focus, moment.seats);
  const c = dayClock(moment, t);
  return town.places.filter(({ seat }) => isPresent(moment, seat) && c > doorAt(seat) + 0.12).map((place) => {
    const reaction = reactionFor(place, moment, town.places, rank);
    return poseFigure(place, moment, t, reaction, planWalk(place, reaction), still);
  });
};
/** The one still picture per moment for reduced motion: everybody is home or in place. */
const RESTING: Record<Moment["kind"], number> = { night: 12, morning: 5.9, discussion: 1.5, voting: 1.5, "vote-result": 1.4, result: 2 };
/** Voting shows the discussion's still picture, however long people talked. */
export const restingAt = (moment: Moment) => RESTING[moment.kind] - (moment.kind === "voting" ? moment.day - MORNING_DURATION_MS / 1000 : 0);

interface Home { canvas: HTMLCanvasElement; mirrored: boolean; w: number; h: number; panes: { x: number; y: number; w: number; h: number }[]; chimney: [number, number]; outside: HTMLCanvasElement; inside: HTMLCanvasElement }

const paintDoor = (colour: string, nr: number, inside: boolean) => {
  const w = 156; const h = 320; const [canvas, g] = makeCanvas(w, h);
  g.fillStyle = colour; g.fillRect(0, 0, w, h);
  if (inside) { g.fillStyle = "rgba(40,20,10,.38)"; g.fillRect(0, 0, w, h); }
  for (let i = 0; i < 5; i += 1) {
    g.fillStyle = i % 2 ? "rgba(255,240,210,.09)" : "rgba(20,8,20,.10)"; g.fillRect((i * w) / 5, 0, w / 5, h);
    g.strokeStyle = "rgba(22,12,16,.8)"; g.lineWidth = 3; g.beginPath(); g.moveTo((i * w) / 5, 0); g.lineTo((i * w) / 5 + 1, h); g.stroke();
    g.strokeStyle = "rgba(22,12,16,.32)"; g.lineWidth = 1.5;
    for (let k = 0; k < 4; k += 1) { const x = (i * w) / 5 + 7 + k * 6; const y = (i * 97 + k * 71 + nr * 37) % 230; g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(x + 4, y + 30, x - 1, y + 70); g.stroke(); }
  }
  g.strokeStyle = "#1b1217"; g.lineWidth = 3;
  if (inside) {
    g.fillStyle = colour; for (const y of [38, 246]) { g.fillRect(6, y, w - 12, 30); g.strokeRect(6, y, w - 12, 30); }
    g.beginPath(); g.moveTo(12, 246); g.lineTo(118, 68); g.lineTo(146, 68); g.lineTo(40, 246); g.closePath(); g.fill(); g.stroke();
  } else {
    g.fillStyle = "#2a2226"; for (const y of [48, 252]) { g.fillRect(0, y, 104, 11); g.beginPath(); g.arc(104, y + 5.5, 9, 0, TAU); g.fill(); }
    g.lineWidth = 5; g.strokeStyle = g.fillStyle = "#f3dfae"; g.save(); g.translate(w / 2, 118); g.beginPath();
    if (nr % 4 === 0) { g.arc(0, 0, 24, 0, TAU); g.moveTo(-24, 0); g.lineTo(24, 0); g.moveTo(0, -24); g.lineTo(0, 24); }
    else if (nr % 4 === 1) { g.moveTo(0, -30); g.lineTo(20, 0); g.lineTo(0, 30); g.lineTo(-20, 0); g.closePath(); }
    else if (nr % 4 === 2) { g.moveTo(0, 26); g.bezierCurveTo(-46, -6, -20, -36, 0, -12); g.bezierCurveTo(20, -36, 46, -6, 0, 26); }
    else for (let k = 0; k < 8; k += 1) { const v = (k * TAU) / 8; g.moveTo(Math.cos(v) * 8, Math.sin(v) * 8); g.lineTo(Math.cos(v) * 27, Math.sin(v) * 27); }
    g.stroke(); g.restore();
  }
  g.fillStyle = "#e6b955"; g.strokeStyle = "#2a1a10"; g.lineWidth = 3; g.beginPath(); g.arc(136, 176, 9, 0, TAU); g.fill(); g.stroke();
  g.lineWidth = 6; g.strokeStyle = "#1b1217"; g.strokeRect(2, 2, w - 4, h - 4);
  return canvas;
};

const paintHome = (image: Image2D, index: number): Home => {
  const [facade, wall, doorColour] = HOMES[index]!;
  const { r, panes, things, chimney } = FACADES[facade]!;
  const w = r[2] - r[0]; const h = r[3] - r[1]; const mirrored = wall !== null;
  const [canvas, g] = makeCanvas(w, h);
  if (mirrored) { g.translate(w, 0); g.scale(-1, 1); }
  const copy = ([x0, y0, x1, y1]: readonly number[]) => g.drawImage(image, x0!, y0!, x1! - x0!, y1! - y0!, x0! - r[0], y0! - r[1], x1! - x0!, y1! - y0!);
  copy(r);
  if (wall) {
    g.save(); g.beginPath();
    ([[0.5, 0.09], [0.91, 0.5], [0.91, 0.865], [0.09, 0.865], [0.09, 0.5]] as const).forEach(([x, y]) => g.lineTo(x * w, y * h)); g.clip();
    g.globalCompositeOperation = "color"; g.globalAlpha = 0.85; g.fillStyle = wall; g.fillRect(0, 0, w, h); g.restore();
    g.globalCompositeOperation = "destination-in"; copy(r); g.globalCompositeOperation = "source-over";
    [...panes, ...things].forEach(copy);
  }
  const flip = (x: number) => (mirrored ? w - x : x);
  return {
    canvas, mirrored, w, h,
    panes: panes.map((p) => ({ x: mirrored ? w - (p[2] - r[0]) : p[0] - r[0], y: p[1] - r[1], w: p[2] - p[0], h: p[3] - p[1] })),
    chimney: [flip(chimney[0] - r[0]), chimney[1] - r[1]],
    outside: paintDoor(doorColour, index + 1, false), inside: paintDoor(doorColour, index + 1, true),
  };
};

/** Cells in rekvisitter.webp: [x, y, w, h]. */
const PROPS = { birch: [97, 18, 394, 484], rowan: [515, 114, 509, 383], shrub: [1024, 206, 479, 291], crates: [27, 613, 485, 379], bench: [500, 582, 490, 402], planter: [1016, 591, 492, 395] } as const;
interface Prop { kind: keyof typeof PROPS; x: number; y: number; h: number; mirrored?: boolean; behind?: boolean; sway?: number }
/** A few unequal things around the edges. The middle and every name stay free. */
const furnish = ({ places, centre }: Town): Prop[] => {
  const at = (side: -1 | 1, row: number, inner: boolean) => places.filter((p) => p.side === side && p.row === row)
    .sort((a, b) => (Math.abs(a.x - W / 2) - Math.abs(b.x - W / 2)) * (inner ? 1 : -1))[0];
  const props: Prop[] = [
    { kind: "shrub", x: W / 2 - centre * 0.3, y: 384, h: 62 },
    { kind: "bench", x: W / 2 + centre * 0.24, y: 398, h: 74 },
  ];
  const [backLeft, backRight, outerRight, outerLeft] = [at(-1, 0, true), at(1, 0, true), at(1, 0, false), at(-1, 0, false)];
  if (backLeft) props.push({ kind: "birch", x: backLeft.x + backLeft.h * 0.42, y: backLeft.ground - backLeft.h * 0.1, h: backLeft.h * 1.42, behind: true, sway: 1 });
  if (outerRight) props.push({ kind: "rowan", x: outerRight.x + outerRight.h * 0.12, y: outerRight.ground - outerRight.h * 0.16, h: outerRight.h * 1.16, mirrored: true, behind: true, sway: 0.8 });
  if (outerLeft && outerLeft !== backLeft) props.push({ kind: "birch", x: outerLeft.x - outerLeft.h * 0.3, y: outerLeft.ground - outerLeft.h * 0.2, h: outerLeft.h * 1.12, mirrored: true, behind: true, sway: 0.9 });
  if (backRight) props.push({ kind: "crates", x: backRight.x - backRight.h * 0.62, y: backRight.ground + backRight.h * 0.1, h: backRight.h * 0.34, mirrored: true });
  const frontLeft = at(-1, 1, true); const frontRight = at(1, 1, true);
  if (frontLeft) props.push({ kind: "planter", x: frontLeft.x + frontLeft.h * 0.64, y: frontLeft.ground + frontLeft.h * 0.03, h: frontLeft.h * 0.36 });
  if (frontRight) props.push({ kind: "rowan", x: frontRight.x - frontRight.h * 0.36, y: frontRight.ground - frontRight.h * 0.12, h: frontRight.h * 0.98, behind: true, sway: 1 });
  return props;
};

// Skyline of plads.webp in canvas pixels: the sun rises behind it and stars stay above it.
const SKYLINE: [number, number][] = ([[0, 45], [50, 28], [85, 45], [165, 25], [225, 5], [275, 40], [300, 25], [350, 60], [440, 76], [560, 50], [640, 106], [700, 97], [760, 120], [830, 119], [900, 150], [925, 154], [955, 149], [992, 158], [1010, 152], [1050, 145], [1075, 148], [1100, 137], [1140, 137], [1185, 120], [1240, 115], [1320, 80], [1400, 75], [1470, 55], [1540, 65], [1672, 50]] as [number, number][])
  .map(([x, y]) => [x * (W / 1672), y * (H / 941)]);
const skylineAt = (x: number) => { const i = Math.max(1, SKYLINE.findIndex(([px]) => px >= x)); const [a, b] = [SKYLINE[i - 1]!, SKYLINE[i]!]; return mix(a[1], b[1], (x - a[0]) / (b[0] - a[0])); };
const SUN_X = 1140;
const LAMP = { x: 427, y: 147 };

const glow = (g: Ctx, x: number, y: number, r: number, rgb: string, a: number, flat = 1) => {
  if (a <= 0.003) return;
  g.save(); g.translate(x, y); g.scale(1, flat);
  const s = g.createRadialGradient(0, 0, 0, 0, 0, r);
  s.addColorStop(0, `rgba(${rgb},${a})`); s.addColorStop(0.4, `rgba(${rgb},${a * 0.45})`); s.addColorStop(1, `rgba(${rgb},0)`);
  g.fillStyle = s; g.fillRect(-r, -r, 2 * r, 2 * r); g.restore();
};

const load = (src: string) => new Promise<Image2D>((resolve, reject) => {
  const image = new Image();
  image.onload = () => resolve(image);
  image.onerror = () => reject(new Error("The village art could not be loaded."));
  image.src = src;
});

export type Painter = (ctx: Ctx, town: Town, moment: Moment, t: number, still?: boolean) => void;
export const loadPainter = async (): Promise<Painter> => {
  const [square, houses, folkA, folkB, propSheet] = await Promise.all([squareUrl, housesUrl, folkAUrl, folkBUrl, propsUrl].map(load)) as [Image2D, Image2D, Image2D, Image2D, Image2D];
  const homes = HOMES.map((_, i) => paintHome(houses, i));
  const [light, lightCtx] = makeCanvas(W / 2, H / 2);
  const art = prepareFigures({ folkA, folkB }, lightCtx);
  // The prop sheet is painted for neutral light; it is deepened once to sit in the evening-toned square.
  const [props, propsCtx] = makeCanvas(propSheet.naturalWidth, propSheet.naturalHeight);
  propsCtx.filter = "brightness(.66) contrast(1.22) saturate(1.3)"; propsCtx.drawImage(propSheet, 0, 0);
  const [puff, puffCtx] = makeCanvas(64, 64);
  glow(puffCtx, 32, 32, 32, "214,210,220", 0.55);
  let built: { town: Town; alive: string; layer: HTMLCanvasElement; props: Prop[] } | undefined;

  const drawProp = (g: Ctx, prop: Prop, clock: number) => {
    const [sx, sy, sw, sh] = PROPS[prop.kind]; const k = prop.h / sh; const w = sw * k;
    g.save(); g.translate(prop.x, prop.y); if (prop.mirrored) g.scale(-1, 1);
    g.fillStyle = "rgba(14,9,26,.4)"; g.beginPath(); g.ellipse(-w * (prop.kind === "birch" ? 0.22 : 0.04), -2, w * 0.34, prop.h * 0.045, 0, 0, TAU); g.fill();
    if (!prop.sway) g.drawImage(props, sx, sy, sw, sh, -w / 2, -prop.h, w, prop.h);
    else {
      // The lowest third is root and trunk and never moves; the crown bends more the higher it gets.
      const strips = 22; const wind = prop.sway * (0.6 * Math.sin(clock * 0.9 + prop.x) + 0.4 * Math.sin(clock * 1.7 + prop.x * 2) + 0.5);
      for (let i = 0; i < strips; i += 1) {
        const up = clamp((1 - (i + 0.5) / strips - 0.34) / 0.66);
        const dx = prop.h * (0.02 * wind * up * up + 0.0035 * up * Math.sin(clock * 3.1 + i * 0.7 + prop.x) * prop.sway);
        g.drawImage(props, sx, sy + (i * sh) / strips, sw, sh / strips, -w / 2 + dx, -prop.h + (i * prop.h) / strips, w, prop.h / strips + 0.7);
      }
    }
    g.restore();
  };

  const layerFor = (town: Town, moment: Moment) => {
    const alive = moment.seats.map((_, i) => (isPresent(moment, i) ? 1 : 0)).join("");
    if (built?.town === town && built.alive === alive) return built;
    const [layer, g] = makeCanvas(W, H);
    for (const p of town.places) {
      const pull = clamp((p.x - SUN_X) / 1000, -1, 1) * p.h * 0.2;
      g.save(); g.filter = "blur(5px)";
      const s = g.createLinearGradient(0, p.ground - p.h * 0.05, 0, p.ground + p.h * 0.3); s.addColorStop(0, "rgba(16,12,38,.72)"); s.addColorStop(1, "rgba(16,12,38,0)");
      const half = (homes[p.seat]!.w * p.scale) * 0.46;
      g.fillStyle = s; g.beginPath(); g.moveTo(p.x - half, p.ground - p.h * 0.05); g.lineTo(p.x + half, p.ground - p.h * 0.05); g.lineTo(p.x + half + pull, p.ground + p.h * 0.3); g.lineTo(p.x - half + pull, p.ground + p.h * 0.3); g.fill();
      g.restore();
    }
    const props_ = furnish(town);
    const items = [
      ...town.places.map((p) => ({ y: p.ground, paint: () => {
        const home = homes[p.seat]!;
        g.drawImage(home.canvas, p.left, p.top, home.w * p.scale, home.h * p.scale);
        if (alive[p.seat] === "0") for (const pane of home.panes) { g.fillStyle = "rgba(20,20,40,.84)"; g.fillRect(p.left + pane.x * p.scale, p.top + pane.y * p.scale, pane.w * p.scale, pane.h * p.scale); }
      } })),
      ...props_.filter((prop) => !prop.behind).map((prop) => ({ y: prop.y, paint: () => drawProp(g, prop, 0) })),
    ].sort((a, b) => a.y - b.y);
    items.forEach(({ paint }) => paint());
    built = { town, alive, layer, props: props_ };
    return built;
  };

  const drawDoor = (ctx: Ctx, p: Place, angle: number) => {
    const home = homes[p.seat]!; const { x, y, w, h } = p.door;
    const hinge = home.mirrored ? x + w : x; const way = home.mirrored ? -1 : 1;
    if (angle < 0.001) { ctx.save(); if (home.mirrored) { ctx.translate(2 * x + w, 0); ctx.scale(-1, 1); } ctx.drawImage(home.outside, x, y, w, h); ctx.restore(); return; }
    const texture = Math.cos(angle) >= 0 ? home.outside : home.inside; const strips = 20; const eye = y + h * 0.3;
    const point = (u: number) => { const s = 1 / (1 - Math.sin(angle) * u * 0.2); return [hinge + way * Math.cos(angle) * u * w * s, s] as const; };
    for (let i = 0; i < strips; i += 1) {
      const [a] = point(i / strips); const [b] = point((i + 1) / strips); const s = point((i + 0.5) / strips)[1];
      ctx.drawImage(texture, (i * texture.width) / strips, 0, texture.width / strips, texture.height, Math.min(a, b) - 0.3, eye - h * 0.3 * s, Math.abs(b - a) + 0.6, h * s);
    }
    const [end, s] = point(1); const thick = Math.sin(angle) * w * 0.07;
    ctx.fillStyle = "#2a1a18"; ctx.fillRect(end - thick / 2, eye - h * 0.3 * s, Math.max(thick, 0.8), h * s);
  };

  return (ctx, town, moment, t, still = false) => {
    const { kind, seats } = moment;
    const c = dayClock(moment, t);
    const night = kind === "night";
    const dawn = night ? 0 : kind === "morning" ? ease(t / 5) : 1;
    const dark = 1 - dawn;
    const clock = still ? 0 : c;
    const layer = layerFor(town, moment);
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalAlpha = 1; ctx.globalCompositeOperation = "source-over"; ctx.imageSmoothingQuality = "high";
    ctx.drawImage(square, 0, 0, W, H);

    for (let i = 0; i < 90; i += 1) {
      const r = (i * 0.61803) % 1; const x = (i % 3 ? mix(930, 1370, r) : mix(20, 1900, r)) + 5 * Math.sin(clock * 0.5 + i); const y = 218 + ((i * 37) % 96);
      const a = (0.5 + 0.5 * Math.sin(clock * (0.9 + (i % 5) * 0.22) + i * 2.4)) ** 3 * 0.7;
      ctx.fillStyle = `rgba(255,${i % 3 ? 226 : 240},${i % 3 ? 170 : 225},${a})`; ctx.beginPath(); ctx.ellipse(x, y, 7 + (i % 4) * 5, 1.3, 0, 0, TAU); ctx.fill();
    }
    layer.props.filter((prop) => prop.behind).sort((a, b) => a.y - b.y).forEach((prop) => drawProp(ctx, prop, clock));
    ctx.drawImage(layer.layer, 0, 0);

    const figures = figuresAt(town, moment, t, still);
    const opened = town.places.map(({ seat }) => (night || !isPresent(moment, seat) ? 0 : ease((c - doorAt(seat)) / 0.8)));
    for (const p of town.places) {
      const open = opened[p.seat]!; const d = p.door;
      if (open > 0) {
        const s = ctx.createLinearGradient(0, d.y, 0, d.y + d.h); s.addColorStop(0, "#8a4d1e"); s.addColorStop(0.6, "#57290f"); s.addColorStop(1, "#2c140b");
        ctx.fillStyle = s; ctx.fillRect(d.x, d.y, d.w, d.h);
        ctx.save(); ctx.beginPath(); ctx.rect(d.x, d.y, d.w, d.h); ctx.clip();
        ctx.fillStyle = "#6b3c1c"; ctx.beginPath(); ctx.moveTo(d.x + d.w * 0.2, d.y + d.h * 0.84); ctx.lineTo(d.x + d.w * 0.8, d.y + d.h * 0.84); ctx.lineTo(d.x + d.w, d.y + d.h); ctx.lineTo(d.x, d.y + d.h); ctx.fill();
        glow(ctx, d.x + d.w / 2, d.y + d.h * 0.3, d.w * 0.8, "255,190,96", 0.8 * (0.35 + 0.65 * dark)); ctx.restore();
      }
      const pose = figures.find((figure) => figure.seat === p.seat);
      const out = pose ? clamp((pose.y - (d.y + d.h)) / (p.spot.y - d.y - d.h)) : 0;
      const person = () => {
        if (!pose) return;
        ctx.save();
        if (out < 0.55) { // the door frame hides both sides until the threshold is passed
          const air = ease((out - 0.1) / 0.32) * p.h * 0.4;
          ctx.beginPath(); ctx.rect(d.x - air, d.y - air * 0.6, d.w + 2 * air, p.h * 2); ctx.clip();
        }
        // Contact under each boot, and the long soft shadow the low sun throws towards us.
        const solid = clamp(out * 4 + 0.25);
        glow(ctx, pose.x - clamp((SUN_X - pose.x) / 900, -1, 1) * pose.s * 0.13, pose.y + pose.s * 0.06, pose.s * 0.27, "14,9,26", 0.7 * solid * (0.4 + 0.6 * dawn), 0.42);
        for (const leg of pose.legs) { ctx.fillStyle = `rgba(10,6,20,${0.6 * solid * (1 - clamp(leg.lift * 12, 0, 0.7))})`; ctx.beginPath(); ctx.ellipse((leg.toe[0] + leg.heel[0]) / 2, Math.max(leg.toe[1], leg.heel[1]) + leg.lift * pose.s + 1, pose.s * 0.052, pose.s * 0.016, 0, 0, TAU); ctx.fill(); }
        drawFigure(ctx, art, pose, SUN_X);
        const inside = 0.66 * (1 - ease(out / 0.4)) ;
        if (inside > 0.01) { ctx.globalCompositeOperation = "source-atop"; ctx.globalAlpha = 1; ctx.fillStyle = `rgba(26,13,16,${inside})`; ctx.beginPath(); ctx.rect(d.x, d.y, d.w, d.h); ctx.fill(); }
        ctx.restore();
      };
      if (out < 0.12) { person(); drawDoor(ctx, p, open * 1.9); } else { drawDoor(ctx, p, open * 1.9); person(); }
    }

    if (!still) for (const p of town.places) { // hearths are lit in every home that is lived in
      if (!seats[p.seat]!.alive || p.seat % 3 === 1) continue;
      const home = homes[p.seat]!; const x = p.left + home.chimney[0] * p.scale; const y = p.top + home.chimney[1] * p.scale;
      for (let i = 0; i < 6; i += 1) {
        const q = (clock * (0.085 + 0.03 * vary(p.seat, 50)) + i / 6 + vary(p.seat, 51)) % 1; const r = p.h * (0.035 + 0.13 * q);
        ctx.globalAlpha = 0.42 * Math.sin(Math.PI * q) ** 0.8 * (1 - q * 0.4);
        ctx.drawImage(puff, x + p.h * (0.2 * q * q + 0.02 * Math.sin(q * 7 + p.seat)) - r, y - p.h * 0.42 * q - r, 2 * r, 2 * r);
      }
      ctx.globalAlpha = 1;
    }

    // Light: evening blue, lamps, windows and the lighthouse, multiplied over the whole picture.
    const g = lightCtx; const [m1, m2] = [ease(dawn * 2), ease(dawn * 2 - 1)];
    const tint = ([[56, 205, 255], [70, 158, 255], [122, 172, 255]] as const).map(([a, b, z]) => Math.round(m1 < 1 ? mix(a, b, m1) : mix(b, z, m2)));
    g.setTransform(0.5, 0, 0, 0.5, 0, 0); g.globalCompositeOperation = "source-over"; g.fillStyle = `rgb(${tint.join()})`; g.fillRect(0, 0, W, H);
    g.globalCompositeOperation = "lighter";
    if (dark > 0) for (const p of town.places) {
      if (isPresent(moment, p.seat)) for (const pane of homes[p.seat]!.panes) glow(g, p.left + (pane.x + pane.w / 2) * p.scale, p.top + (pane.y + pane.h / 2) * p.scale, p.h * 0.3, "255,176,84", 0.95 * dark);
      glow(g, p.door.x + p.door.w / 2, p.ground, p.h * 0.5, "255,170,86", 0.85 * opened[p.seat]! * dark, 0.7);
    }
    // One slow turn in eleven seconds. Towards us the lamp swells softly; it never flashes.
    const turn = (still ? 2.6 : clock * (TAU / 11)) - 2.5; const reach = Math.cos(turn); const end = LAMP.x + reach * 1150; const endY = LAMP.y + 14 + 26 * Math.sin(turn);
    const beam = (h: Ctx, a: number) => {
      if (Math.abs(reach) < 0.02) return;
      const s = h.createLinearGradient(LAMP.x, 0, end, 0); s.addColorStop(0, `rgba(255,226,160,${a * 0.4})`); s.addColorStop(1, "rgba(255,226,160,0)"); h.fillStyle = s;
      for (let b = 1; b > 0.1; b -= 0.2) { h.beginPath(); h.moveTo(LAMP.x, LAMP.y - 3); h.lineTo(end, endY - 62 * b); h.lineTo(end, endY + 62 * b); h.lineTo(LAMP.x, LAMP.y + 3); h.fill(); }
    };
    glow(g, LAMP.x, LAMP.y, 170, "255,214,140", dark);
    beam(g, 0.4 * dark);
    ctx.globalCompositeOperation = "multiply"; ctx.drawImage(light, 0, 0, W, H);

    if (dark > 0) {
      // A darker sky at night, and stars that come out one by one.
      const s = ctx.createLinearGradient(0, 0, 0, 215); s.addColorStop(0, `rgba(96,100,150,${dark})`); s.addColorStop(1, `rgba(150,140,190,${dark})`);
      ctx.save(); ctx.beginPath(); ctx.moveTo(0, 0); SKYLINE.forEach(([x, y]) => ctx.lineTo(x, y)); ctx.lineTo(W, 0); ctx.clip();
      ctx.globalAlpha = dark; ctx.globalCompositeOperation = "multiply"; ctx.fillStyle = s; ctx.fillRect(0, 0, W, 215); ctx.globalAlpha = 1; ctx.restore();
      ctx.globalCompositeOperation = "lighter";
      for (let i = 0; i < 80; i += 1) {
        const x = W * vary(i, 60); const y = 6 + 150 * vary(i, 61) ** 1.3;
        if (y > skylineAt(x) - 8) continue;
        const appears = night ? ease((t - 1 - 13 * vary(i, 62)) / 2.8) : 1;
        const a = appears * dark ** 2 * (0.45 + 0.5 * vary(i, 63)) * (still ? 0.85 : 0.8 + 0.2 * Math.sin(clock * (0.5 + 0.7 * vary(i, 64)) + i));
        const r = 0.8 + 1.1 * vary(i, 65) ** 2;
        ctx.fillStyle = `rgba(255,246,222,${a})`; ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.fill();
        if (r > 1.4) glow(ctx, x, y, 8, "220,226,255", a * 0.4);
      }
    }
    ctx.globalCompositeOperation = "lighter";
    beam(ctx, 0.17 * dark);
    glow(ctx, LAMP.x, LAMP.y, 58 + 46 * Math.max(0, Math.sin(turn)) ** 2, "255,220,150", 0.62 * dark);

    if (!night) {
      // The sun is a disk that climbs from behind the ridge, and stays where the morning left it.
      const climb = kind === "morning" ? ease((t + 0.35) / 6.6) : 1; const y = 214 - 116 * climb;
      const sky = new Path2D(); sky.moveTo(0, 0); SKYLINE.forEach(([x, sy]) => sky.lineTo(x, sy)); sky.lineTo(W, 0);
      ctx.save(); ctx.clip(sky); ctx.globalCompositeOperation = "screen"; glow(ctx, SUN_X, y, 250, "255,196,120", 0.5 + 0.2 * climb);
      ctx.globalCompositeOperation = "source-over"; const s = ctx.createRadialGradient(SUN_X, y, 2, SUN_X, y, 33); s.addColorStop(0, "#fffbe2"); s.addColorStop(0.72, "#ffe9a6"); s.addColorStop(0.95, "#ffcf78"); s.addColorStop(1, "rgba(255,196,110,0)");
      ctx.fillStyle = s; ctx.beginPath(); ctx.arc(SUN_X, y, 33, 0, TAU); ctx.fill(); ctx.restore();
      ctx.globalCompositeOperation = "soft-light"; glow(ctx, SUN_X, 200, 1500, "255,226,160", 0.72 * dawn);
      ctx.globalCompositeOperation = "screen"; glow(ctx, SUN_X, 224, 330, "255,190,110", 0.34 * climb, 0.42);
    }
    ctx.globalCompositeOperation = "source-over";
    // Dusk closes a voting day; the next moment opens from it. Same course whatever the vote gave.
    const dusk = kind === "vote-result" ? ease((t - 4.7) / 1.2) : moment.fromDark ? 1 - ease(t / 1.5) : 0;
    if (dusk > 0 && !still) { ctx.fillStyle = `rgba(13,12,28,${0.95 * dusk})`; ctx.fillRect(0, 0, W, H); }
  };
};
