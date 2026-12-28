import { MORNING_DURATION_MS, VOTING_DURATION_MS, type PublicLobbyProjection, type PublicOutcome } from "@morder/shared";

/**
 * The public moment the shared screen shows. Built from PublicLobbyProjection only:
 * phase, round, public life state and public outcome. Both night phases are one moment,
 * so nothing on the screen marks the private Sheriff window.
 */
export type MomentKind = "night" | "morning" | "discussion" | "voting" | "vote-result" | "result";
export interface Moment {
  key: string;
  kind: MomentKind;
  round: number;
  /** One entry per joined player, in public join order. Never filtered. */
  seats: { id: string; alive: boolean }[];
  outcome: PublicOutcome["kind"] | null;
  /** The seat a public outcome names. Discussion and voting remember the same morning's seat. */
  focus: number | null;
  /** The previous public moment ended in dusk, so this one opens from the dark. */
  fromDark: boolean;
  /** Seconds on the day clock when this moment starts. Voting takes over exactly where the discussion was. */
  day: number;
  /** The public deadline of this round's morning, which is when its discussion began. */
  morningEnds: number | null;
}

export const MAX_HOMES = 16;

const DAY_START: Record<MomentKind, number> = { night: 300, morning: 0, discussion: MORNING_DURATION_MS / 1000, voting: 100, "vote-result": 200, result: 300 };

/** `elapsed` is how long the previous moment has been shown. It only counts if this screen never saw the morning. */
export const momentFrom = (lobby: PublicLobbyProjection, previous?: Moment, elapsed = 0): Moment => {
  const game = lobby.game!;
  const kind: MomentKind = game.phase === "night-actions" || game.phase === "night-result" ? "night" : game.phase;
  const key = `${game.round}:${kind}`;
  const seats = lobby.players.map(({ id, lifeState }) => ({ id, alive: lifeState === "alive" }));
  let outcome: Moment["outcome"] = null;
  let focus: number | null = null;
  let day = DAY_START[kind];
  let morningEnds = game.phase === "morning" ? game.deadline : null;
  if ("outcome" in game) {
    outcome = game.outcome.kind;
    if (game.outcome.kind === "eliminated") {
      const { id } = game.outcome.player;
      focus = seats.findIndex((seat) => seat.id === id);
    }
  } else if ((game.phase === "discussion" || game.phase === "voting") && previous?.round === game.round && ["morning", "discussion", "voting"].includes(previous.kind)) {
    ({ outcome, focus, morningEnds } = previous);
    if (game.phase === "voting") {
      day = morningEnds == null ? previous.day + elapsed : DAY_START.discussion + Math.max(0, (game.deadline - VOTING_DURATION_MS - morningEnds) / 1000);
    }
  }
  if (previous?.key === key) ({ day, morningEnds } = previous);
  const fromDark = previous?.key === key ? previous.fromDark : kind === "night" || previous?.kind === "vote-result";
  const next = { key, kind, round: game.round, seats, outcome, focus, fromDark, day, morningEnds };
  // A repeated snapshot or a reconnect is the same moment: keep the identity, so nothing restarts.
  return previous && JSON.stringify(previous) === JSON.stringify(next) ? previous : next;
};

/** Seconds since dawn. Discussion and voting continue the morning's movement; later moments start settled. */
export const dayClock = (moment: Moment, t: number) => moment.day + t;

export const clamp = (x: number, a = 0, b = 1) => Math.min(b, Math.max(a, x));
export const ease = (x: number) => { const p = clamp(x); return p * p * (3 - 2 * p); };
export const mix = (a: number, b: number, p: number) => a + (b - a) * p;
/** Fixed variation from the public seat number. */
export const vary = (seat: number, salt: number) => {
  const x = Math.sin((seat + 1) * 127.1 + salt * 311.7) * 43758.5453;
  return x - Math.floor(x);
};

export const SEAT_DELAY = 0.115;
export const doorAt = (seat: number) => 0.25 + seat * SEAT_DELAY;
/** Each seat has its own stride: number of steps, cadence and leading foot. */
export const gait = (seat: number) => {
  const steps = vary(seat, 1) < 0.4 ? 7 : 6;
  const period = 0.345 + 0.055 * vary(seat, 2);
  const start = doorAt(seat) + 0.36;
  return { steps, period, swing: period * 0.86, start, lead: vary(seat, 3) < 0.5 ? 0 : 1, arrived: start + (steps + 1) * period };
};

/** Rank of every living seat by public distance to the focused seat; closest first. */
export const nearness = (points: { x: number; y: number }[], focus: number | null, seats: Moment["seats"]) => {
  const rank = seats.map(() => 99);
  const from = focus == null ? undefined : points[focus];
  if (!from) return rank;
  seats.map((seat, i) => ({ i, d: Math.hypot(points[i]!.x - from.x, points[i]!.y - from.y), alive: seat.alive }))
    .filter(({ i, alive }) => alive && i !== focus)
    .sort((a, b) => a.d - b.d || a.i - b.i)
    .forEach(({ i }, order) => { rank[i] = order; });
  return rank;
};

export interface Cue { name: "news" | "relief" | "call" | "door" | "step"; at: number; seat?: number }
/** Everything that can be heard in a moment, in seconds from its start. A function of the public moment only. */
export const cuesFor = ({ kind, seats, outcome }: Moment): Cue[] => {
  const cues: Cue[] = [];
  if (kind === "morning" || kind === "vote-result") cues.push({ name: outcome === "eliminated" ? "news" : "relief", at: 0.12 });
  if (kind === "voting") cues.push({ name: "call", at: 0.12 });
  if (kind === "result") cues.push({ name: "relief", at: 0.12 });
  if (kind === "morning") {
    seats.forEach(({ alive }, seat) => {
      if (!alive) return;
      const { start, period, swing, steps } = gait(seat);
      cues.push({ name: "door", at: doorAt(seat), seat });
      for (let k = 0; k <= steps; k += 1) cues.push({ name: "step", at: start + k * period + swing, seat });
    });
  }
  return cues.sort((a, b) => a.at - b.at);
};
