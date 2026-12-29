import { CLOTHING_COLOURS, DEFAULT_PHASE_SECONDS, FIGURE_COUNT, MORNING_DURATION_MS, VOTING_DURATION_MS, type ClothingColour, type PublicGameProjection, type PublicLobbyProjection } from "@morder/shared";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { LOOKS, dressed } from "./figure";
import { DOOR, FACADES, H, W, depthAt, fitName, layoutTown } from "./layout";
import { SEAT_DELAY, cuesFor, doorAt, gait, momentFrom, type Moment } from "./moment";
import { boatsAt, figuresAt, restingAt } from "./scene";
import { hashSamples, mixCues } from "./sound";

const lobbyOf = (n: number, game: PublicGameProjection, dead: number[] = []) => ({
  roomCode: "ABCD", roomStatus: "locked",
  players: Array.from({ length: n }, (_, i) => ({
    id: `seat-${i}`, displayName: `Spiller ${i}`, photoVersion: null, connectionState: "connected", lifeState: dead.includes(i) ? "eliminated" : "alive",
    appearance: { figure: i % FIGURE_COUNT, colour: null },
  })),
  phaseSeconds: DEFAULT_PHASE_SECONDS,
  game,
}) as unknown as PublicLobbyProjection;
const person = (i: number) => ({ id: `seat-${i}`, displayName: `Spiller ${i}`, photoVersion: null });
const night = { phase: "night-actions", round: 1, deadline: 1 } as const;
const death = { phase: "morning", round: 1, deadline: 3, outcome: { kind: "eliminated", player: person(5) } } as const;
const quiet = { phase: "morning", round: 1, deadline: 3, outcome: { kind: "no-death" } } as unknown as PublicGameProjection;
const talk = { phase: "discussion", round: 1 } as const;

describe("the public moment", () => {
  it("keeps both night phases as one silent, motionless moment", () => {
    const first = momentFrom(lobbyOf(7, night));
    expect(momentFrom(lobbyOf(7, { phase: "night-result", round: 1, deadline: 2 }), first)).toBe(first);
    expect(cuesFor(first)).toEqual([]);
    expect(figuresAt(layoutTown(7), first, 4)).toEqual([]);
  });

  it("is unchanged by a repeated snapshot, a reconnect and a new deadline", () => {
    const first = momentFrom(lobbyOf(7, { phase: "voting", round: 1, deadline: 4 }));
    const again = lobbyOf(7, { phase: "voting", round: 1, deadline: 9 });
    again.players[2]!.connectionState = "disconnected";
    expect(momentFrom(again, first)).toBe(first);
  });

  it("remembers the morning only into the same round's discussion", () => {
    const morning = momentFrom(lobbyOf(7, death, [5]));
    expect(momentFrom(lobbyOf(7, talk, [5]), morning)).toMatchObject({ focus: 5, outcome: "eliminated" });
    expect(momentFrom(lobbyOf(7, { ...talk, round: 2 }, [5]), morning)).toMatchObject({ focus: null, outcome: null });
    expect(momentFrom(lobbyOf(7, talk, [5]))).toMatchObject({ focus: null, outcome: null });
  });
});

describe("from discussion to voting", () => {
  const town = layoutTown(7);
  const morning = momentFrom(lobbyOf(7, death, [5]));
  const discussion = momentFrom(lobbyOf(7, talk, [5]), morning);
  const ballot = (after: number) => lobbyOf(7, { phase: "voting", round: 1, deadline: death.deadline + after * 1000 + VOTING_DURATION_MS }, [5]);

  it.each([0, 0.2, 1.5, 3, 40])("keeps every joint where it was when the host starts voting after %f s", (after) => {
    const voting = momentFrom(ballot(after), discussion);
    expect(voting).toMatchObject({ key: "1:voting", kind: "voting", focus: 5, outcome: "eliminated" });
    // The whole pose, and the movement onwards from it.
    for (const t of [0, 0.5, 2]) expect(figuresAt(town, voting, t)).toEqual(figuresAt(town, discussion, after + t));
    expect(figuresAt(town, voting, 0).some(({ seat }) => seat === 5)).toBe(false);
    expect(cuesFor(voting).map(({ name }) => name)).toEqual(["call"]);
    expect(momentFrom(ballot(after), voting)).toBe(voting);
  });

  it("starts from the real opening of the vote, whatever lengths the host has chosen", () => {
    const lobby = { ...lobbyOf(7, { phase: "voting", round: 1, deadline: death.deadline + 60_000 + 75_000 }, [5]), phaseSeconds: { night: 45, discussion: 60, voting: 75 } };
    const voting = momentFrom(lobby, discussion);
    expect(figuresAt(town, voting, 1)).toEqual(figuresAt(town, discussion, 61));
  });

  it("uses the shown time only when the morning was never seen", () => {
    expect(momentFrom(ballot(2), discussion, 99).day).toBe(8);
    const late = momentFrom(lobbyOf(7, talk, [5]));
    expect(figuresAt(town, momentFrom(ballot(2), late, 1.25), 0)).toEqual(figuresAt(town, late, 1.25));
  });

  it("shows the discussion's still picture under reduced motion", () => {
    const voting = momentFrom(ballot(0.2), discussion);
    expect(restingAt(voting) + voting.day).toBeCloseTo(restingAt(discussion) + discussion.day);
  });
});

describe.each([7, 14, 16])("a morning with %i homes", (n) => {
  const town = layoutTown(n);
  const moment = momentFrom(lobbyOf(n, death, [5]));

  it("opens every living home in public join order, and never the lost one", () => {
    const doors = cuesFor(moment).filter(({ name }) => name === "door");
    expect(doors.map(({ seat }) => seat)).toEqual([...Array(n).keys()].filter((seat) => seat !== 5));
    for (let seat = 1; seat < n; seat += 1) expect(doorAt(seat) - doorAt(seat - 1)).toBeCloseTo(SEAT_DELAY);
    expect(cuesFor(moment).some(({ seat }) => seat === 5)).toBe(false);
    for (const t of [0, 1, 3, 6, 9]) expect(figuresAt(town, moment, t).some(({ seat }) => seat === 5)).toBe(false);
  });

  it("plants the feet while they carry weight, and bends the knees", () => {
    for (const seat of [0, n - 1]) {
      const { start, arrived } = gait(seat);
      const bends: number[] = [];
      let compared = 0;
      let before: ReturnType<typeof figuresAt>[number] | undefined;
      for (let t = start; t < arrived; t += 1 / 60) {
        const figure = figuresAt(town, moment, t).find((one) => one.seat === seat)!;
        expect(figure.legs.some(({ planted }) => planted)).toBe(true);
        figure.legs.forEach(({ planted, toe, hip, knee, ankle }, i) => {
          const earlier = before?.legs[i];
          if (planted && earlier?.planted) {
            compared += 1;
            // Allows for the body growing slightly as it comes towards the camera.
            expect(Math.hypot(toe[0] - earlier.toe[0], toe[1] - earlier.toe[1])).toBeLessThan(0.35);
          }
          // Degrees as drawn. Walking towards the camera foreshortens the real bend.
          const turn = Math.atan2(ankle[1] - knee[1], ankle[0] - knee[0]) - Math.atan2(knee[1] - hip[1], knee[0] - hip[0]);
          bends.push(Math.abs(turn) * 180 / Math.PI);
        });
        before = figure;
      }
      expect(compared).toBeGreaterThan(60);
      expect(Math.max(...bends)).toBeGreaterThan(20);
      expect(Math.min(...bends)).toBeLessThan(8);
    }
  });

  it("makes the same frame and samples from the same public story, and others from another", () => {
    const twin = momentFrom(lobbyOf(n, structuredClone(death), [5]), momentFrom(lobbyOf(n, night)));
    expect(figuresAt(town, { ...twin }, 4.2)).toEqual(figuresAt(town, moment, 4.2));
    const hash = (one: Moment) => hashSamples(mixCues(cuesFor(one)));
    expect(hash(twin)).toBe(hash(moment));
    expect(hash(momentFrom(lobbyOf(n, quiet)))).not.toBe(hash(moment));
  });

  it("continues the morning's movement without a jump when the discussion starts", () => {
    const end = MORNING_DURATION_MS / 1000;
    const before = figuresAt(town, moment, end - 1 / 60);
    const after = figuresAt(town, momentFrom(lobbyOf(n, talk, [5]), moment), 0);
    before.forEach((figure, i) => expect(Math.hypot(after[i]!.x - figure.x, after[i]!.y - figure.y)).toBeLessThan(2));
  });
});

describe("scale and perspective", () => {
  it.each([2, 7, 14, 16])("keeps people, doors and ground in one measure with %i homes", (n) => {
    const town = layoutTown(n);
    const talking = momentFrom(lobbyOf(n, talk));
    for (const place of town.places) {
      expect(place.door.h / place.h).toBeCloseTo(DOOR);
      // The same door at the same depth everywhere.
      const first = town.places[0]!;
      expect(place.door.h / first.door.h).toBeCloseTo(depthAt(place.ground) / depthAt(first.ground));
      expect(place.ground).toBeGreaterThan(348 + place.door.h);
    }
    const figures = figuresAt(town, talking, 30);
    expect(figures).toHaveLength(n);
    figures.forEach((figure) => {
      const { door, sign } = town.places[figure.seat]!;
      expect(figure.s / door.h).toBeGreaterThan(0.82);
      expect(figure.s / door.h).toBeLessThan(0.91);
      for (const { toe } of figure.legs) expect(toe[1]).toBeLessThan(sign.y);
    });
    // Nobody stands in anybody else.
    figures.forEach((a, i) => figures.slice(i + 1).forEach((b) => expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThan(a.s)));
  });

  it("gives every seat its own house, unmirrored", () => {
    expect(new Set(FACADES.map(({ sheet, r }) => [sheet, ...r].join())).size).toBe(16);
    for (const { r, door, panes } of FACADES) for (const [x0, y0, x1, y1] of [door, ...panes]) {
      expect(x0 >= r[0] && y0 >= r[1] && x1 <= r[2] && y1 <= r[3] && x0 < x1 && y0 < y1).toBe(true);
    }
  });

  it("moves the boats slowly, on open water, smaller farther out", () => {
    for (let t = 0; t < 700; t += 0.5) {
      const [now, next] = [boatsAt(t), boatsAt(t + 1 / 60)];
      now.forEach((boat, i) => {
        // The one jump, from bank to bank, is made while the boat is unseen.
        if (boat.seen > 0 && next[i]!.seen > 0) expect(Math.abs(next[i]!.x - boat.x)).toBeLessThan(0.2);
        expect(boat.y).toBeGreaterThan(241);
        expect(boat.y).toBeLessThan(319);
        expect(Math.abs(boat.roll)).toBeLessThan(0.03);
      });
    }
    const metre = boatsAt(0).map(({ width }, i) => width / [9, 8, 4.6][i]!);
    expect(metre[0]).toBeLessThan(metre[1]!);
    expect(metre[1]).toBeLessThan(metre[2]!);
    expect(boatsAt(60)[1]!.x).toBeLessThan(boatsAt(0)[1]!.x - 200);
  });
});

describe("clothes", () => {
  it("recolours cloth only, for every figure and colour", () => {
    for (let figure = 0; figure < FIGURE_COUNT; figure += 1) {
      expect(dressed({ figure, colour: null })).toBe(LOOKS[figure]);
      for (const colour of Object.keys(CLOTHING_COLOURS) as ClothingColour[]) {
        const look = dressed({ figure, colour });
        const { head, skin, boots, garment, shoulder, hip } = LOOKS[figure]!;
        expect(look).toMatchObject({ head, skin, boots, garment, shoulder, hip });
        expect(look.main[1]).toBe(CLOTHING_COLOURS[colour]);
      }
    }
  });

  it("never changes the public moment, its movement or its sound", () => {
    const plain = lobbyOf(7, death, [5]);
    const other = structuredClone(plain);
    other.players.forEach((player, i) => { player.appearance = { figure: 15 - i, colour: "plum" }; });
    expect(momentFrom(other)).toEqual(momentFrom(plain));
    expect(momentFrom(other, momentFrom(plain)).key).toBe("1:morning");
  });
});

describe("Torvet", () => {
  it.each(Array.from({ length: 15 }, (_, i) => i + 2))("gives %i players a home each, inside the picture and apart", (n) => {
    const { places } = layoutTown(n);
    expect(places.map(({ seat }) => seat)).toEqual([...Array(n).keys()]);
    places.forEach(({ sign }, i) => {
      expect(sign.x).toBeGreaterThanOrEqual(0);
      expect(sign.x + sign.w).toBeLessThanOrEqual(W);
      expect(sign.y + sign.h).toBeLessThanOrEqual(H);
      places.slice(i + 1).forEach(({ sign: other }) => {
        const apart = sign.x + sign.w <= other.x || other.x + other.w <= sign.x || sign.y + sign.h <= other.y || other.y + other.h <= sign.y;
        expect(apart).toBe(true);
      });
    });
  });

  it("writes whole 24-character names readably on the smallest sign", () => {
    const { sign } = layoutTown(16).places[0]!;
    const measure = (text: string) => [...text].length * 0.56;
    for (const name of ["Prøvespiller Langnavn 09", "Prøvespiller Langnavn 10", "Wwwwwwwwwwwwwwwwwwwwwwww"]) {
      const { lines, size } = fitName(name, sign.w - 50, sign.h, measure);
      expect(lines.length).toBeLessThanOrEqual(2);
      expect(lines.join("").replaceAll(" ", "")).toBe(name.replaceAll(" ", ""));
      expect(size).toBeGreaterThan(14);
    }
  });
});

describe("the shared screen", () => {
  let GameView: (typeof import("../App"))["GameView"];
  beforeAll(async () => {
    vi.stubGlobal("window", { location: { protocol: "http:", hostname: "localhost", search: "" } });
    vi.stubGlobal("document", { createElement: () => ({ getContext: () => ({ measureText: (text: string) => ({ width: text.length * 56 }) }) }) });
    ({ GameView } = await import("../App"));
  });
  const render = (lobby: PublicLobbyProjection, clockOffset: number | null = 0) => renderToStaticMarkup(<GameView lobby={lobby} clockOffset={clockOffset} busy={false} error="" onStartVoting={() => {}} />);

  it("shows the ballot as one instruction and a timer, without progress", () => {
    const markup = render(lobbyOf(7, { phase: "voting", round: 1, deadline: performance.now() + 9_500 }));
    expect(markup).toContain("Stem på din telefon");
    expect(markup).toContain('role="timer"');
    expect(markup).not.toMatch(/låst|har stemt|af 7|<button[^>]*>Start/i);
  });

  it("counts a timed discussion down and leaves an untimed one to the host", () => {
    const untimed = render(lobbyOf(7, talk));
    expect(untimed).not.toContain('role="timer"');
    expect(untimed).toContain("Start afstemning");
    const timed = render(lobbyOf(7, { ...talk, deadline: performance.now() + 89_500 }));
    expect(render(lobbyOf(7, { ...talk, deadline: performance.now() + 89_500 }), null)).not.toContain('role="timer"');
    expect(timed).toContain(">1:30<");
    expect(timed).toContain("Start afstemning");
  });

  it("marks nothing at night: no clock, and the same picture in both night phases", () => {
    const [actions, result] = [night, { phase: "night-result", round: 1, deadline: 2 } as const].map((game) => render(lobbyOf(7, game)));
    expect(actions).not.toContain('role="timer"');
    expect(result!.replace("night-result", "night-actions")).toBe(actions);
  });

  it("names the person a public outcome is about", () => {
    expect(render(lobbyOf(7, death, [5]))).toContain("Spiller 5 er død");
    expect(render(lobbyOf(7, { phase: "vote-result", round: 1, deadline: 9, outcome: { kind: "tie" } }))).toContain("Stemmerne stod lige");
  });

  it("keeps every player in the list when there are more than 16", () => {
    const markup = render(lobbyOf(19, night));
    for (let i = 0; i < 19; i += 1) expect(markup).toContain(`Spiller ${i}<`);
    expect(markup).not.toContain("<canvas");
  });
});
