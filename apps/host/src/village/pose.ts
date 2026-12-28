import { clamp, dayClock, ease, gait, mix, vary, type Moment } from "./moment";
import type { Place } from "./layout";

// A small biped in three dimensions: x to the right, y up, z towards the viewer. Lengths are in body heights.
// Every value is a function of (public seat, public moment, time), so any frame can be drawn on its own.
export type P2 = [number, number];
type P3 = [number, number, number];
const TILT = 0.41; // how much one unit of depth moves a ground point down the picture
const add = (a: P3, b: P3, k = 1): P3 => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
const dot = (a: P3, b: P3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const unit = (a: P3): P3 => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const forward = (yaw: number): P3 => [Math.cos(yaw), 0, Math.sin(yaw)];
/** +1 is the inhabitant's own right: left in the picture when facing the viewer. */
const across = (yaw: number): P3 => [-Math.sin(yaw), 0, Math.cos(yaw)];
const UP: P3 = [0, 1, 0];
const softMin = (k: number, ...v: number[]) => -Math.log(v.reduce((sum, x) => sum + Math.exp(-k * x), 0)) / k;

/** Two-bone joint that bends towards `pole`. */
const joint = (from: P3, wanted: P3, a: number, b: number, pole: P3): [P3, P3] => {
  const line = add(wanted, from, -1);
  const u = unit(line);
  const d = clamp(Math.hypot(...line), Math.abs(a - b) + 0.02, (a + b) * 0.998);
  const along = (a * a - b * b + d * d) / (2 * d);
  const out = unit(add(pole, u, -dot(pole, u)));
  return [add(add(from, u, along), out, Math.sqrt(Math.max(0, a * a - along * along))), add(from, u, d)];
};

export interface Reaction { kind: "shock" | "relief" | "fall" | "wonder"; at: number; strength: number; source: number }
interface Stride { from: number; to: number; x: number; y: number; yaw: number; lift: number }
interface FootState { x: number; y: number; yaw: number; lift: number; heel: number; planted: boolean }
interface Plan { start: [FootState, FootState]; strides: [Stride[], Stride[]]; facing: number; y0: number; y1: number; h: number }

/** 0.86 of the nearby door on the threshold, and only as much larger outside as the ground comes closer. */
const bodySize = (plan: Plan, y: number) => plan.h * mix(0.335, 0.346, clamp((y - plan.y0) / (plan.y1 - plan.y0), -0.1, 1.15));

export const planWalk = (place: Place, reaction: Reaction | null): Plan => {
  const { seat, door, spot, side, h, ground } = place;
  const g = gait(seat);
  const from: P2 = [door.x + door.w * 0.5, door.y + door.h * 0.985];
  const to: P2 = [spot.x, spot.y];
  const bend: P2 = [from[0] + (to[0] - from[0]) * 0.12, ground + h * (0.13 + 0.08 * vary(seat, 6))];
  const at = (u: number): P2 => [0, 1].map((i) => (1 - u) ** 2 * from[i]! + 2 * u * (1 - u) * bend[i]! + u * u * to[i]!) as P2;
  // Settled: turned towards the middle of the square, never all alike.
  const facing = Math.PI / 2 - side * -1 * (0.34 + 0.3 * vary(seat, 7));
  const plan: Plan = { start: [] as never, strides: [[], []], facing, y0: from[1], y1: to[1], h };
  const beside = (p: P2, yaw: number, foot: 0 | 1, gap: number, ahead = 0): P2 => {
    const s = bodySize(plan, p[1]);
    const n = across(yaw);
    const f = forward(yaw);
    const k = foot === 0 ? 1 : -1;
    return [p[0] + s * (n[0] * gap * k + f[0] * ahead), p[1] + s * TILT * (n[2] * gap * k + f[2] * ahead)];
  };
  const begin = Math.PI / 2;
  plan.start = ([0, 1] as const).map((foot) => {
    const [x, y] = beside(from, begin, foot, 0.035);
    return { x, y, yaw: begin, lift: 0, heel: 0, planted: true };
  }) as [FootState, FootState];
  const stance = 0.05 + 0.025 * vary(seat, 8);
  const frontFoot = vary(seat, 9) < 0.5 ? 0 : 1;
  for (let k = 0; k <= g.steps; k += 1) {
    const foot = ((g.lead + k) % 2) as 0 | 1;
    const last = k >= g.steps - 1;
    const u = last ? 1 : ((k + 1) / g.steps) ** (1.2 + 0.18 * vary(seat, 10)) + 0.018 * Math.sin(k * 2.3 + seat);
    const p = at(u);
    const q = at(Math.min(1, u + 0.02));
    const r = at(Math.min(1, u + 0.02) - 0.04);
    const yaw = last ? plan.facing + (foot === 0 ? 0.24 : -0.24) : Math.atan2((q[1] - r[1]) / TILT, q[0] - r[0]);
    const [x, y] = beside(p, last ? plan.facing : yaw, foot, last ? stance : 0.03, last ? (foot === frontFoot ? 0.045 : -0.02) : 0);
    plan.strides[foot].push({ from: g.start + k * g.period, to: g.start + k * g.period + g.swing, x, y, yaw, lift: last ? 0.03 : 0.068 + 0.02 * vary(seat, 11) });
  }
  if (reaction?.kind === "shock" && reaction.strength > 0.45) {
    // One real step back, away from the closed door or the named neighbour, and later home again.
    const foot = (Math.cos(reaction.source) * across(plan.facing)[0] > 0 ? 1 : 0) as 0 | 1;
    const home = plan.strides[foot].at(-1)!;
    const s = bodySize(plan, home.y) * 0.13 * reaction.strength;
    const back = { ...home, x: home.x - Math.cos(reaction.source) * s, y: home.y - Math.sin(reaction.source) * s * TILT };
    plan.strides[foot].push({ ...back, from: reaction.at + 0.14, to: reaction.at + 0.46, lift: 0.035 });
    plan.strides[foot].push({ ...home, from: reaction.at + 3.1, to: reaction.at + 3.6, lift: 0.025 });
  }
  return plan;
};

const footAt = (plan: Plan, foot: 0 | 1, t: number): FootState => {
  let { x, y, yaw } = plan.start[foot];
  for (const q of plan.strides[foot]) {
    if (t < q.from) return { x, y, yaw, lift: 0, heel: 0.5 * ease(1 - (q.from - t) / 0.13), planted: true };
    if (t < q.to) {
      const e = (t - q.from) / (q.to - q.from);
      const g = ease(e);
      return {
        x: mix(x, q.x, g), y: mix(y, q.y, g), yaw: mix(yaw, q.yaw, g), lift: 16 * e * e * (1 - e) * (1 - e) * q.lift,
        heel: 0.5 * (1 - e) ** 2 * (1 + 2 * e) - 1.5 * e * e * (1 - e) ** 2, planted: false,
      };
    }
    ({ x, y, yaw } = q);
  }
  return { x, y, yaw, lift: 0, heel: 0, planted: true };
};

/** The body is carried between the feet and arrives after them: planted feet never slide with it. */
const carried = (plan: Plan, t: number) => {
  let x = 0; let y = 0; let c = 0; let s = 0; let weight = 0;
  for (let i = -5; i <= 5; i += 1) {
    const w = 6 - Math.abs(i);
    const a = footAt(plan, 0, t + i * 0.042);
    const b = footAt(plan, 1, t + i * 0.042);
    x += w * (a.x + b.x) / 2; y += w * (a.y + b.y) / 2;
    c += w * (Math.cos(a.yaw) + Math.cos(b.yaw)); s += w * (Math.sin(a.yaw) + Math.sin(b.yaw));
    weight += w;
  }
  return { x: x / weight, y: y / weight, yaw: Math.atan2(s, c) };
};

/** A held value that now and then moves to a new one. Seats change at their own, unequal times. */
const wander = (seat: number, salt: number, clock: number, hold: number, travel: number, pick: (k: number) => number) => {
  const length = hold * (0.8 + 0.5 * vary(seat, salt));
  const at = clock / length + vary(seat, salt + 0.5);
  const k = Math.floor(at);
  return mix(pick(k - 1), pick(k), ease(((at - k) * length) / travel));
};
/** Sharp onset, slow release. Peaks at 1 when x = rise. */
const jolt = (x: number, rise: number) => (x <= 0 ? 0 : (x / rise) * Math.exp(1 - x / rise));
const held = (x: number, up: number, stay: number, down: number) => ease(x / up) * (1 - ease((x - up - stay) / down));

export interface FigurePose {
  seat: number; s: number; x: number; y: number; yaw: number; chestYaw: number; walking: number;
  pelvis: P2; waist: P2; chest: P2; shoulders: P2; neck: P2;
  hipTilt: number; shoulderTilt: number;
  legs: { hip: P2; knee: P2; ankle: P2; toe: P2; heel: P2; z: number; planted: boolean; lift: number }[];
  arms: { shoulder: P2; elbow: P2; wrist: P2; z: number }[];
  head: { yaw: number; tilt: number; nod: number };
  lag: number; wind: number;
}

export const poseFigure = (place: Place, moment: Moment, t: number, reaction: Reaction | null, plan = planWalk(place, reaction), still = false): FigurePose => {
  const { seat } = place;
  const c = dayClock(moment, t);
  const g = gait(seat);
  const r = reaction ? c - reaction.at : -1;
  const force = reaction?.strength ?? 0;
  const feet = [footAt(plan, 0, c), footAt(plan, 1, c)] as const;
  const root = carried(plan, c);
  const settled = ease((c - g.arrived + 0.35) / 0.9);
  const s = bodySize(plan, root.y);
  const breath = still ? 0 : Math.sin(c * (1.25 + 0.45 * vary(seat, 12)) + seat * 1.7);
  const windWave = still ? 0.3 : 0.55 * Math.sin(c * 1.3 - place.x * 0.004) + 0.3 * Math.sin(c * 2.9 - place.x * 0.007 + seat) + 0.35;

  // Weight: over the standing foot while walking; at rest one hip carries more, and that changes slowly.
  const stand = wander(seat, 20, c, 6.4, 1.5, (k) => (vary(seat * 31 + k, 21) < 0.5 ? -1 : 1) * (0.35 + 0.5 * vary(seat * 17 + k, 22)));
  const lifting = (feet[1].lift - feet[0].lift) * 5.2;
  const recoil = reaction?.kind === "shock" ? jolt(r, 0.24) * force : 0;
  const favour = clamp(lifting * (1 - settled) + stand * settled * (still ? 1 : 1 - 0.4 * recoil), -1, 1);
  const rx = root.x + (feet[0].x - feet[1].x) * 0.3 * favour;
  const ry = root.y + (feet[0].y - feet[1].y) * 0.3 * favour;

  // Gaze: the head leads, chest and hips follow a moment later and carry most of the turn.
  const toMiddle = -place.side;
  const look = (clock: number) => wander(seat, 30, clock, 4.6, 0.62, (k) => {
    const v = vary(seat * 13 + k, 31);
    return v < 0.42 ? toMiddle * (0.35 + 0.4 * vary(seat + k, 32)) : v < 0.62 ? 0.1 : v < 0.82 ? 0.75 : -0.75;
  });
  const sourceLook = reaction ? clamp(Math.cos(reaction.source) * 1.25, -1, 1) : 0;
  const notices = reaction?.kind === "shock" || reaction?.kind === "wonder";
  const attention = notices ? held(r + 0.18, 0.3, 2.3 + 1.8 * vary(seat, 33), 0.8) : 0;
  const headLook = mix(look(c) * settled, sourceLook, attention);
  const chestLook = mix(look(c - 0.34) * settled, sourceLook, notices ? held(r - 0.06, 0.45, 2.1 + 1.5 * vary(seat, 33), 0.9) : 0);

  const fall = reaction?.kind === "fall" ? ease((r - 0.35) / 1.3) : 0;
  const sigh = reaction?.kind === "relief" ? held(r, 0.55, 0.12, 0.75) * force : 0;
  const drop = reaction?.kind === "relief" ? held(r - 0.75, 0.5, 0.9, 1.6) * force : 0;
  const shrug = reaction?.kind === "wonder" ? held(r, 0.28, 0.35 + 0.4 * vary(seat, 34), 0.5) * force : 0;
  const gasp = reaction?.kind === "fall" ? jolt(r, 0.22) : recoil;

  const yaw = root.yaw - chestLook * 0.2;
  const F = forward(yaw);
  const N = across(yaw);
  const ground = (f: FootState): P3 => [(f.x - rx) / s, 0, (f.y - ry) / (s * TILT)];
  const ahead = feet.map((f) => dot(ground(f), F));
  const swing = clamp((ahead[0]! - ahead[1]!) * 1.15, -0.55, 0.55) * (1 - settled);
  // Hips follow the forward foot, the chest turns against them.
  const hipYaw = yaw + swing * 0.35;
  const chestYaw = yaw - swing * 0.6 - chestLook * 0.36 * settled;
  const project = (q: P3): P2 => [rx + s * q[0], ry - s * q[1] + s * TILT * q[2] * (1 - 0.88 * q[1])];

  const roll = clamp(lifting * 0.09, -0.1, 0.1) * (1 - settled) + favour * 0.075 * settled;
  const bones = feet.map((f, i) => {
    const k = i === 0 ? 1 : -1;
    const at = ground(f);
    const R = forward(f.yaw);
    const heel = Math.max(f.heel, 0);
    const toeUp = Math.min(f.heel, 0);
    const lift = add(at, UP, f.lift);
    const ankle = add(add(lift, R, -0.068 * Math.cos(heel) + 0.03 * Math.sin(heel)), UP, 0.05 + 0.075 * Math.sin(heel) - 0.02 * toeUp);
    const side = add([0, 0, 0], across(hipYaw), k * 0.052);
    const reach = Math.hypot(ankle[0] - side[0], ankle[2] - side[2]);
    return { f, k, ankle, side, R, lift, toeUp, max: ankle[1] + Math.sqrt(Math.max(0.01, 0.4835 ** 2 - reach * reach)) };
  });
  const crouch = 0.05 * gasp + 0.035 * fall + 0.012 * drop + 0.006 * (1 - settled);
  const hy = softMin(70, 0.522 - crouch + breath * 0.0012, bones[0]!.max, bones[1]!.max);

  const lean = 0.045 * (1 - settled) - 0.17 * gasp * (reaction?.kind === "fall" ? 0.5 : 1) + 0.17 * fall + 0.03 * drop - 0.035 * sigh + 0.02 * (vary(seat, 13) - 0.5);
  // Leaning back from the source, not merely backwards.
  const awayX = reaction?.kind === "shock" ? -Math.cos(reaction.source) * 0.12 * recoil : 0;
  const side = -favour * 0.05 * settled;
  const axis = unit(add(add([awayX, Math.cos(lean), 0], F, Math.sin(lean)), N, side));
  const lifted = breath * 0.0035 + 0.02 * sigh - 0.012 * drop + 0.03 * shrug + 0.024 * gasp - 0.014 * fall;
  const pelvis: P3 = [0, hy, 0];
  const waist = add(add(pelvis, axis, 0.105), F, -0.012);
  const chest = add(pelvis, axis, 0.215);
  const shoulders = add(pelvis, axis, 0.285 + lifted);
  const neck = add(add(pelvis, axis, 0.318 + lifted * 0.35), F, 0.012 + 0.03 * fall);
  const shoulderRoll = -roll * 0.75 + 0.02 * (vary(seat, 14) - 0.5);

  const habit = Math.floor(vary(seat, 15) * 6);
  const arms = [0, 1].map((i) => {
    const k = i === 0 ? 1 : -1;
    const M = across(chestYaw);
    const B = forward(chestYaw);
    const joint0 = add(add(shoulders, M, k * 0.098), UP, -0.018 + k * shoulderRoll * 0.1);
    // The arm answers the opposite foot; forearm bends more on the way forward.
    const forwardSwing = clamp((ahead[1 - i]! - ahead[i]!) * 0.95, -0.42, 0.5) * (1 - settled);
    const a = forwardSwing + 0.09 + breath * 0.012 + 0.12 * fall;
    const reach = 0.272 - 0.05 * Math.max(0, forwardSwing) - 0.012 * vary(seat, 16 + i);
    let hand = add(add(add(joint0, B, Math.sin(a) * reach), UP, -Math.cos(a) * reach), M, k * (0.032 + 0.01 * windWave + 0.05 * gasp + 0.07 * shrug));
    // A resting habit for some; it is let go as soon as something happens.
    const rest = settled * (1 - ease((r + 0.02) / 0.22) * (reaction ? 1 : 0) * (1 - ease((r - 5) / 1.2)));
    const towards = (target: P3, w: number) => { hand = add(hand, add(target, hand, -1), w); };
    const local = (m: number, up: number, f: number) => add(add(add(shoulders, M, m), UP, up), B, f);
    if (habit === 1 && i === seat % 2) towards(local(k * 0.115, -0.235, 0.035), rest);
    if (habit === 2) towards(local(k * 0.018, -0.215 + k * 0.008, 0.12), rest);
    if (habit === 3 && i === 1 - (seat % 2)) towards(local(k * 0.045, -0.075, 0.115), rest);
    if (habit === 4) towards(local(k * 0.09, -0.262, 0.07), rest);
    if (reaction?.kind === "shock" && i === (seat + 1) % 2) {
      const hold = held(r - 0.12, 0.34, 1.2 + 1.4 * vary(seat, 35), 0.9) * ease(force * 1.6);
      towards(vary(seat, 36) < 0.5 ? local(k * 0.012, 0.045, 0.125) : local(k * 0.03, -0.075, 0.12), hold);
    }
    if (reaction?.kind === "relief" && i === seat % 2 && vary(seat, 37) < 0.55) towards(local(k * 0.025, -0.08, 0.115), held(r - 0.2, 0.5, 0.9, 0.9));
    if (reaction?.kind === "fall" && i === seat % 2) towards(local(k * 0.02, 0.05, 0.12), held(r - 0.5, 0.6, 2.4, 1));
    if (reaction?.kind === "wonder") towards(local(k * 0.2, -0.17, 0.11), shrug);
    // A hanging arm bends out and back; a raised hand keeps its elbow down beside the ribs.
    const raised = ease((hand[1] - joint0[1] + 0.16) / 0.12);
    const pole = add(add([0, mix(-0.35, -1.6, raised), 0], B, mix(-0.7, 0.1, raised)), M, k * mix(0.75, 0.5, raised));
    const [elbow, wrist] = joint(joint0, hand, 0.148, 0.138, pole);
    return { shoulder: project(joint0), elbow: project(elbow), wrist: project(wrist), z: dot(add(wrist, shoulders, -1), [0, 0, 1]) };
  });

  const earlier = carried(plan, c - 0.16);
  return {
    seat, s, x: rx, y: ry, yaw, chestYaw, walking: 1 - settled,
    pelvis: project(pelvis), waist: project(waist), chest: project(chest), shoulders: project(shoulders), neck: project(neck),
    hipTilt: roll, shoulderTilt: shoulderRoll,
    legs: bones.map(({ f, k, ankle, side: hipSide, R, lift, toeUp }) => {
      const hip = add(add(pelvis, hipSide), UP, -k * roll * 0.12);
      const [knee, foot] = joint(hip, ankle, 0.247, 0.238, add(forward(hipYaw), R));
      return {
        hip: project(hip), knee: project(knee), ankle: project(foot), z: lift[2],
        toe: project(add(add(lift, R, 0.052), UP, 0.012 - 0.09 * toeUp)), heel: project(add(add(foot, R, -0.03), UP, -0.045)),
        planted: f.planted, lift: f.lift,
      };
    }),
    arms,
    head: {
      yaw: clamp(headLook * 0.9 + Math.cos(root.yaw) * 0.55 * (1 - settled * 0.45), -1, 1),
      tilt: shoulderRoll * 0.4 + favour * 0.035 * settled + headLook * 0.05 - awayX * 0.5 + 0.06 * drop * (seat % 2 ? 1 : -1),
      nod: 0.05 * (1 - settled) * Math.sin(((c - g.start) / g.period) * Math.PI * 2) * 0.3 + fall * 0.9 - gasp * 0.35 - sigh * 0.35 + drop * 0.3 + breath * 0.02,
    },
    lag: clamp((earlier.x - root.x) / s, -0.12, 0.12),
    wind: windWave,
  };
};

const REACTIONS: Record<string, Reaction["kind"]> = { eliminated: "shock", "no-death": "relief", tie: "wonder", "no-votes": "wonder" };
/** Who reacts to a public outcome, when and how strongly. Only public seats and public distances go in. */
export const reactionFor = (place: Place, moment: Moment, places: Place[], rank: number[]): Reaction | null => {
  const { seat } = place;
  if (!moment.outcome) return null;
  const voted = moment.kind === "vote-result";
  const focus = moment.focus == null ? undefined : places[moment.focus];
  if (focus === place) return voted ? { kind: "fall", at: dayClock(moment, 0.3), strength: 1, source: Math.PI / 2 } : null;
  const near = rank[seat]!;
  const after = voted ? dayClock(moment, 0.32) : gait(seat).arrived + 0.12;
  const to = focus ? (voted ? focus.spot : { x: focus.door.x + focus.door.w / 2, y: focus.ground }) : { x: 960, y: 640 };
  const source = Math.atan2((to.y - place.spot.y) / TILT, to.x - place.spot.x);
  const spread = focus ? Math.min(near, 8) * 0.09 : 0.45 * vary(seat, 40);
  const strength = focus ? (near < 3 ? 1 - near * 0.14 : 0.2 + 0.3 * vary(seat, 41)) : 0.45 + 0.55 * vary(seat, 41);
  return { kind: REACTIONS[moment.outcome]!, at: after + spread + 0.08 * vary(seat, 42), strength, source };
};
