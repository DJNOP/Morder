import { MORNING_DURATION_MS, type PlayerAppearance } from "@morder/shared";
import boatsUrl from "./assets/baade.webp";
import folkAUrl from "./assets/folkA.webp";
import folkBUrl from "./assets/folkB.webp";
import harbourUrl from "./assets/havn.webp";
import skyUrl from "./assets/himmel.webp";
import housesUrl from "./assets/huse.webp";
import moreHousesUrl from "./assets/huse2.webp";
import { drawFigure, loadImage, makeCanvas, prepareFigures } from "./figure";
import { FACADES, H, W, type Place, type Town } from "./layout";
import { clamp, dayClock, doorAt, ease, mix, nearness, vary, type Moment } from "./moment";
import { planWalk, poseFigure, reactionFor, type FigurePose } from "./pose";

type Ctx = CanvasRenderingContext2D;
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

// Skyline of havn.webp, printed by art/build-harbour.mjs: the sun rises behind it and stars stay above it.
const SKYLINE: [number, number][] = [[0, 79], [40, 43], [80, 53], [120, 58], [160, 28], [200, 43], [240, 17], [280, 39], [320, 40], [360, 63], [400, 60], [440, 66], [480, 85], [520, 104], [560, 82], [600, 72], [640, 63], [680, 87], [720, 121], [760, 125], [800, 114], [840, 137], [880, 147], [920, 149], [960, 153], [1000, 165], [1040, 177], [1080, 176], [1120, 180], [1160, 178], [1200, 170], [1240, 168], [1280, 161], [1320, 154], [1360, 139], [1400, 145], [1440, 138], [1480, 127], [1520, 105], [1560, 104], [1600, 113], [1640, 109], [1680, 80], [1720, 83], [1760, 70], [1800, 79], [1840, 67], [1880, 71], [1920, 59]];
const skylineAt = (x: number) => { const i = Math.max(1, SKYLINE.findIndex(([px]) => px >= x)); const [a, b] = [SKYLINE[i - 1]!, SKYLINE[i]!]; return mix(a[1], b[1], (x - a[0]) / (b[0] - a[0])); };
const SUN_X = 1140;
const LAMP = { x: 428, y: 149 };
const HORIZON = 212;
const QUAY = 319;
/** Water without islands, banks or trees in it: this part may move. */
const OPEN = { left: 236, right: 1728, top: 241 };

export interface Boat { cell: readonly [number, number, number, number]; x: number; y: number; width: number; roll: number; turn: number; seen: number; speed: number }
/** Pixels per metre on the water shrink towards the horizon. Boats are 4.6, 8 and 9 metres long. */
const boatWidth = (metres: number, y: number) => (metres * 32 * (y - HORIZON)) / (334 - HORIZON);
/** Three boats as a function of the ambient clock alone: one under way, two riding at anchor. */
export const boatsAt = (clock: number): Boat[] => {
  const way = ((((clock * 5 + 700) % 650) + 650) % 650);
  const boat = (cell: Boat["cell"], metres: number, x: number, y: number, phase: number, sway: number, seen = 1, speed = 0): Boat => ({
    cell, x: x + sway * Math.sin(clock * 0.075 + phase), y: y + 0.9 * Math.sin(clock * 0.8 + phase), width: boatWidth(metres, y),
    roll: 0.014 * Math.sin(clock * 0.62 + phase) + 0.006 * Math.sin(clock * 1.37 + phase * 2),
    turn: 1 - 0.07 * (0.5 + 0.5 * Math.sin(clock * 0.075 + phase + 1.2)), seen, speed,
  });
  return [
    boat([759, 12, 293, 307], 9, 1452, 254, 0.4, 13),
    // The fishing boat keeps its course and light. It crosses x 960 to 310 only, clear of both anchored boats, and fades in haze at each end.
    boat([395, 75, 290, 243], 8, 960 - way, 277, 2.1, 0, clamp(Math.min(way, 650 - way) / 110), 5),
    boat([44, 242, 265, 77], 4.6, 1118, 306, 4.4, 9),
  ];
};

const glow = (g: Ctx, x: number, y: number, r: number, rgb: string, a: number, flat = 1) => {
  if (a <= 0.003) return;
  g.save(); g.translate(x, y); g.scale(1, flat);
  const s = g.createRadialGradient(0, 0, 0, 0, 0, r);
  s.addColorStop(0, `rgba(${rgb},${a})`); s.addColorStop(0.4, `rgba(${rgb},${a * 0.45})`); s.addColorStop(1, `rgba(${rgb},0)`);
  g.fillStyle = s; g.fillRect(-r, -r, 2 * r, 2 * r); g.restore();
};

/** What the painter shows besides the public moment: the ambient clock and each seat's public clothes. */
export interface Ambient { clock: number; wardrobe: PlayerAppearance[] }
export type Painter = (ctx: Ctx, town: Town, moment: Moment, t: number, ambient: Ambient, still?: boolean) => void;
export const loadPainter = async (): Promise<Painter> => {
  const [harbour, sky, houses, moreHouses, folkA, folkB, boatSheet] = await Promise.all([harbourUrl, skyUrl, housesUrl, moreHousesUrl, folkAUrl, folkBUrl, boatsUrl].map(loadImage)) as [HTMLImageElement, HTMLImageElement, HTMLImageElement, HTMLImageElement, HTMLImageElement, HTMLImageElement, HTMLImageElement];
  const homes = FACADES.map(({ sheet, r, panes, chimney, colour }, i) => ({
    image: sheet === 0 ? houses : moreHouses, r,
    panes: panes.map((p) => ({ x: p[0] - r[0], y: p[1] - r[1], w: p[2] - p[0], h: p[3] - p[1] })),
    chimney: chimney && [chimney[0] - r[0], chimney[1] - r[1]] as const,
    outside: paintDoor(colour, i + 1, false), inside: paintDoor(colour, i + 1, true),
  }));
  const [light, lightCtx] = makeCanvas(W / 2, H / 2);
  const art = prepareFigures({ folkA, folkB }, lightCtx);
  const [puff, puffCtx] = makeCanvas(64, 64);
  glow(puffCtx, 32, 32, 32, "214,210,220", 0.55);
  let built: { town: Town; alive: string; layer: HTMLCanvasElement } | undefined;

  const drawBoat = (g: Ctx, { cell, x, y, width, roll, turn, seen, speed }: Boat, clock: number) => {
    if (seen <= 0) return;
    const [sx, sy, sw, sh] = cell; const k = width / sw; const w = width * turn;
    const deep = sh * 0.95; const hull = 72; // the keel stays under water; the hull is the part that mirrors
    g.save(); g.globalAlpha = 0.34 * seen;
    for (let i = 0; i < 12; i += 1) { // mirrored from the waterline downwards, broken by the same ripples as the water
      const wave = Math.sin(clock * 1.1 + i * 1.3 + x * 0.05) * (0.5 + i * 0.16) * k * 2.2;
      g.drawImage(boatSheet, sx, sy + deep - ((i + 1) * hull) / 12, sw, hull / 12, x - w / 2 + wave, y + (i * hull * k * 0.62) / 12, w, (hull * k * 0.62) / 12 + 0.6);
    }
    g.globalAlpha = 0.5 * seen; g.fillStyle = "#121a35"; g.beginPath(); g.ellipse(x, y + 0.6, w * 0.4, Math.max(1.2, width * 0.022), 0, 0, TAU); g.fill();
    if (speed > 0) { // the wake opens behind the stern
      g.lineCap = "round"; g.strokeStyle = "#dfe6f4";
      for (let i = 0; i < 9; i += 1) for (const side of [-1, 1]) {
        const back = w * (0.4 + i * 0.13) + ((clock * speed) % (w * 0.13)); const open = side * (1 + i * 0.75);
        g.globalAlpha = 0.34 * seen * (1 - i / 9); g.lineWidth = 1.1; g.beginPath(); g.moveTo(x + back, y + 1 + open); g.lineTo(x + back + w * 0.08, y + 1.3 + open * 1.08); g.stroke();
      }
    }
    g.globalAlpha = seen; g.translate(x, y); g.rotate(roll); g.drawImage(boatSheet, sx, sy, sw, deep, -w / 2, -deep * k, w, deep * k); g.restore();
    g.save(); g.globalAlpha = 0.45 * seen; g.strokeStyle = "#e8d9c4"; g.lineWidth = 0.9; g.beginPath(); g.moveTo(x - w * 0.38, y + 0.8); g.quadraticCurveTo(x, y + 1.8 + 0.4 * Math.sin(clock * 1.3), x + w * 0.37, y + 0.8); g.stroke(); g.restore();
  };

  const layerFor = (town: Town, moment: Moment) => {
    const alive = moment.seats.map((_, i) => (isPresent(moment, i) ? 1 : 0)).join("");
    if (built?.town === town && built.alive === alive) return built;
    const [layer, g] = makeCanvas(W, H);
    for (const p of town.places) {
      const pull = clamp((p.x - SUN_X) / 1000, -1, 1) * p.h * 0.2;
      g.save(); g.filter = "blur(5px)";
      const s = g.createLinearGradient(0, p.ground - p.h * 0.05, 0, p.ground + p.h * 0.3); s.addColorStop(0, "rgba(16,12,38,.72)"); s.addColorStop(1, "rgba(16,12,38,0)");
      const { r } = homes[p.seat]!; const half = (r[2] - r[0]) * p.scale * 0.46;
      g.fillStyle = s; g.beginPath(); g.moveTo(p.x - half, p.ground - p.h * 0.05); g.lineTo(p.x + half, p.ground - p.h * 0.05); g.lineTo(p.x + half + pull, p.ground + p.h * 0.3); g.lineTo(p.x - half + pull, p.ground + p.h * 0.3); g.fill();
      g.restore();
    }
    for (const p of [...town.places].sort((a, b) => a.ground - b.ground)) {
      const { image, r, panes } = homes[p.seat]!; const w = r[2] - r[0]; const h = r[3] - r[1];
      g.drawImage(image, r[0], r[1], w, h, p.left, p.top, w * p.scale, h * p.scale);
      if (alive[p.seat] === "0") for (const pane of panes) { g.fillStyle = "rgba(20,20,40,.84)"; g.fillRect(p.left + pane.x * p.scale, p.top + pane.y * p.scale, pane.w * p.scale, pane.h * p.scale); }
    }
    built = { town, alive, layer };
    return built;
  };

  const drawDoor = (ctx: Ctx, p: Place, angle: number) => {
    const home = homes[p.seat]!; const { x, y, w, h } = p.door;
    if (angle < 0.001) { ctx.drawImage(home.outside, x, y, w, h); return; }
    const texture = Math.cos(angle) >= 0 ? home.outside : home.inside; const strips = 20; const eye = y + h * 0.3;
    const point = (u: number) => { const s = 1 / (1 - Math.sin(angle) * u * 0.2); return [x + Math.cos(angle) * u * w * s, s] as const; };
    for (let i = 0; i < strips; i += 1) {
      const [a] = point(i / strips); const [b] = point((i + 1) / strips); const s = point((i + 0.5) / strips)[1];
      ctx.drawImage(texture, (i * texture.width) / strips, 0, texture.width / strips, texture.height, Math.min(a, b) - 0.3, eye - h * 0.3 * s, Math.abs(b - a) + 0.6, h * s);
    }
    const [end, s] = point(1); const thick = Math.sin(angle) * w * 0.07;
    ctx.fillStyle = "#2a1a18"; ctx.fillRect(end - thick / 2, eye - h * 0.3 * s, Math.max(thick, 0.8), h * s);
  };

  return (ctx, town, moment, t, { clock, wardrobe }, still = false) => {
    const { kind, seats } = moment;
    const c = dayClock(moment, t);
    const night = kind === "night";
    const dawn = night ? 0 : kind === "morning" ? ease(t / 5) : 1;
    const dark = 1 - dawn;
    const layer = layerFor(town, moment);
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalAlpha = 1; ctx.globalCompositeOperation = "source-over"; ctx.imageSmoothingQuality = "high";
    // Sky, drifting clouds, and the painted harbour, which is transparent above the ridge.
    ctx.drawImage(sky, 0, 0, W, HORIZON, 0, 0, W, HORIZON);
    for (let x = -((clock * 2.4) % 800); x < W; x += 800) ctx.drawImage(sky, 0, HORIZON, 800, HORIZON, x, 0, 800, HORIZON);
    ctx.drawImage(harbour, 0, 0, W, H);
    // Open water sways in thin bands, at most 2.4 pixels and most of all near the quay.
    for (let y = OPEN.top; y < QUAY; y += 3) {
      const near = (y - HORIZON) / (QUAY - HORIZON); const h = Math.min(3, QUAY - y);
      const dx = near * (1.6 * Math.sin(clock * 0.62 + y * 0.31) + 0.8 * Math.sin(clock * 1.07 - y * 0.17));
      ctx.drawImage(harbour, OPEN.left, y, OPEN.right - OPEN.left, h, OPEN.left + dx, y, OPEN.right - OPEN.left, h);
    }

    for (let i = 0; i < 90; i += 1) {
      const r = (i * 0.61803) % 1; const x = (i % 3 ? mix(930, 1370, r) : mix(260, 1700, r)) + 5 * Math.sin(clock * 0.5 + i); const y = 218 + ((i * 37) % 96);
      if (x < 590 && y < OPEN.top) continue; // the lighthouse island
      const a = (0.5 + 0.5 * Math.sin(clock * (0.9 + (i % 5) * 0.22) + i * 2.4)) ** 3 * 0.7;
      ctx.fillStyle = `rgba(255,${i % 3 ? 226 : 240},${i % 3 ? 170 : 225},${a})`; ctx.beginPath(); ctx.ellipse(x, y, 7 + (i % 4) * 5, 1.3, 0, 0, TAU); ctx.fill();
    }
    ctx.lineCap = "round";
    for (let i = 0; i < 34; i += 1) { // small waves catch the light as they reach the quay
      const lap = Math.sin(clock * 0.55 + i * 1.9); const x = mix(OPEN.left + 20, OPEN.right - 60, (i * 0.382) % 1); const y = QUAY - 4 + 2 * lap;
      ctx.strokeStyle = `rgba(255,232,200,${0.3 * (0.5 + 0.5 * lap) ** 2})`; ctx.lineWidth = 1.2; ctx.beginPath(); ctx.moveTo(x, y); ctx.quadraticCurveTo(x + 14, y - 1.5, x + 22 + 14 * vary(i, 70), y); ctx.stroke();
    }
    boatsAt(clock).forEach((boat) => drawBoat(ctx, boat, clock));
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
        drawFigure(ctx, art, pose, SUN_X, wardrobe[p.seat]!);
        const inside = 0.66 * (1 - ease(out / 0.4)) ;
        if (inside > 0.01) { ctx.globalCompositeOperation = "source-atop"; ctx.globalAlpha = 1; ctx.fillStyle = `rgba(26,13,16,${inside})`; ctx.beginPath(); ctx.rect(d.x, d.y, d.w, d.h); ctx.fill(); }
        ctx.restore();
      };
      if (out < 0.12) { person(); drawDoor(ctx, p, open * 1.9); } else { drawDoor(ctx, p, open * 1.9); person(); }
    }

    if (!still) for (const p of town.places) { // hearths are lit in every home that is lived in
      if (!seats[p.seat]!.alive || p.seat % 3 === 1) continue;
      const { chimney } = homes[p.seat]!; if (!chimney) continue;
      const x = p.left + chimney[0] * p.scale; const y = p.top + chimney[1] * p.scale;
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
      ctx.globalCompositeOperation = "source-over"; const s = ctx.createRadialGradient(SUN_X, y, 2, SUN_X, y, 33); s.addColorStop(0, "#fffbe2"); s.addColorStop(0.6, "#ffe9a6"); s.addColorStop(0.82, "#ffcf78"); s.addColorStop(1, "rgba(255,196,110,0)");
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
