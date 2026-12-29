import { describe, expect, it } from "vitest";
import type { PhaseSeconds, PlayerAppearance, RoleCounts } from "@morder/shared";
import { RoomManager, type RoomManagerEvent } from "../src/room-manager.js";

const HOST = "host-socket";
interface HeldTimer { callback: () => void; dueAt: number }

/** Seats are dealt in join order: Murderers, Doctors, Sheriffs, Civilians. Nothing moves until `advance`. */
const startTable = (counts: RoleCounts, setup: { phaseSeconds?: PhaseSeconds; appearances?: PlayerAppearance[] } = {}) => {
  let now = 1_000;
  let ids = 0;
  let live: HeldTimer | null = null;
  const events: RoomManagerEvent[] = [];
  const manager = new RoomManager({
    createRoomCode: () => "ABCD",
    createPlayerId: () => `player-${++ids}`,
    createReconnectToken: () => `token-${String(ids).padStart(26, "0")}`,
    now: () => now,
    random: () => 0.999,
    schedule: (callback, delayMs) => (live = { callback, dueAt: now + delayMs }) as unknown as ReturnType<typeof setTimeout>,
    cancelSchedule: () => { live = null; },
  });
  manager.createRoom(HOST);
  const seats = Array.from({ length: Object.values(counts).reduce((a, b) => a + b) }, (_, i) => {
    const joined = manager.joinRoom(`socket-${i}`, { roomCode: "ABCD", displayName: `Seat ${i}` });
    if (!joined.ok) throw new Error("Expected join to succeed.");
    return { socket: `socket-${i}`, id: joined.session.self.id, token: joined.session.reconnectToken };
  });
  setup.appearances?.forEach((appearance, i) => manager.setPlayerAppearance(seats[i]!.socket, appearance));
  manager.lockRoom(HOST);
  manager.configureRoles(HOST, counts);
  if (setup.phaseSeconds) manager.configurePhaseSeconds(HOST, setup.phaseSeconds);
  manager.subscribe((event) => events.push(structuredClone(event)));
  expect(manager.startGame(HOST).ok).toBe(true);
  return {
    manager, seats, events,
    lobby: () => manager.getLobbyForHost(HOST)!,
    at: (time: number) => { now = time; },
    due: () => live?.dueAt ?? null,
    advance: () => { const timer = live!; live = null; now = timer.dueAt; timer.callback(); },
    watch: (seat: number, target: number) => manager.chooseNightHouse(seats[seat]!.socket, seats[target]!.id),
    /** A fresh authorised view, exactly as a returning phone gets it. */
    view: (seat: number) => {
      seats[seat]!.socket += "+";
      const { result } = manager.reconnectPlayer(seats[seat]!.socket, seats[seat]!.token);
      if (!result.ok) throw new Error("Expected reconnect to succeed.");
      return result.session;
    },
  };
};
const FOUR: RoleCounts = { murderer: 1, doctor: 1, sheriff: 1, civilian: 1 };
const [MURDERER, DOCTOR, SHERIFF, CIVILIAN] = [0, 1, 2, 3] as const;

describe("Nattevagt", () => {
  it("offers every living role the same houses in the same order, and one tap is enough", () => {
    const table = startTable(FOUR);
    const houses = table.seats.map(({ id }) => id);
    for (const seat of [MURDERER, DOCTOR, SHERIFF, CIVILIAN]) {
      expect(table.view(seat).nightWatch?.houses.map(({ id }) => id)).toEqual(houses);
      // Every role may choose every house, itself included. The accepted view restores after a reconnect.
      for (const target of [0, 1, 2, 3]) {
        expect(table.watch(seat, target)).toMatchObject({ ok: true, playerState: { nightWatch: { chosenPlayerId: houses[target] } } });
        expect(table.view(seat).nightWatch).toEqual({ houses: expect.any(Array), chosenPlayerId: houses[target] });
      }
    }
    // One tap each, no confirmation: the Murderer is stopped by the Doctor, and the Sheriff gets the result.
    table.watch(MURDERER, CIVILIAN); table.watch(DOCTOR, CIVILIAN); table.watch(SHERIFF, MURDERER); table.watch(CIVILIAN, DOCTOR);
    table.advance();
    expect(table.view(SHERIFF).game).toMatchObject({ investigation: { player: { id: houses[MURDERER] }, role: "murderer" } });
    for (const seat of [MURDERER, DOCTOR, CIVILIAN]) expect(table.view(seat).game).not.toHaveProperty("investigation");
    expect(table.view(CIVILIAN).nightWatch).toBeNull();
    table.advance();
    expect(table.lobby().game).toMatchObject({ phase: "morning", outcome: { kind: "no-death" } });
  });

  it("drops the earlier target when the visible choice has no effect for the role", () => {
    const table = startTable({ murderer: 2, doctor: 0, sheriff: 1, civilian: 2 });
    table.watch(0, 4); table.watch(1, 4);
    table.watch(2, 0);
    // A Murderer looks at a teammate, and the Sheriff at their own house.
    expect(table.watch(1, 0)).toMatchObject({ ok: true, playerState: { game: { ownSelection: null }, nightWatch: { chosenPlayerId: "player-1" } } });
    expect(table.watch(2, 2)).toMatchObject({ ok: true, playerState: { game: { ownSelection: null }, nightWatch: { chosenPlayerId: "player-3" } } });
    table.advance();
    expect(table.view(2).game).not.toHaveProperty("investigation");
    table.advance();
    expect(table.lobby().game).toMatchObject({ outcome: { kind: "no-death" } });
  });

  it("closes for every role at the deadline without moving the phase", () => {
    const table = startTable(FOUR);
    for (const seat of [0, 1, 2, 3]) table.watch(seat, CIVILIAN);
    table.at(31_000);
    const sent = table.events.length;
    const answers = [0, 1, 2, 3].map((seat) => table.watch(seat, DOCTOR));
    expect(answers[0]).toMatchObject({ ok: false, error: { code: "invalid_phase" } });
    for (const answer of answers) expect(answer).toEqual(answers[0]);
    expect(table.events).toHaveLength(sent);
    expect(table.lobby().game).toEqual({ phase: "night-actions", round: 1, deadline: 31_000 });
  });

  it("refuses the eliminated, hides their house from the next night and renumbers nobody", () => {
    const table = startTable({ murderer: 1, doctor: 0, sheriff: 0, civilian: 4 });
    table.watch(0, 1);
    table.advance(); table.advance(); table.advance();
    table.manager.startVoting(HOST);
    table.advance(); table.advance();
    expect(table.lobby().game).toMatchObject({ phase: "night-actions", round: 2 });
    expect(table.watch(1, 0)).toMatchObject({ ok: false, error: { code: "player_eliminated" } });
    expect(table.watch(0, 1)).toMatchObject({ ok: false, error: { code: "invalid_target" } });
    expect(table.view(1).nightWatch).toBeNull();
    expect(table.view(2).nightWatch).toMatchObject({
      houses: [1, 3, 4, 5].map((number) => ({ id: `player-${number}`, number })), chosenPlayerId: null,
    });
  });

  it("shows nothing in public: no choice reaches the host or an uninvolved phone", () => {
    const quiet = startTable(FOUR);
    const busy = startTable(FOUR);
    const sent = busy.events.length;
    for (const [seat, target] of [[0, 0], [0, 1], [1, 3], [2, 2], [2, 0], [3, 3], [3, 1]] as const) expect(busy.watch(seat, target).ok).toBe(true);
    expect(busy.events).toHaveLength(sent);
    expect(busy.lobby()).toEqual(quiet.lobby());
    expect(JSON.stringify(busy.lobby())).not.toMatch(/watch|chosen|house|selection|target/i);
  });
});

describe("phase lengths", () => {
  const phaseSeconds = { night: 45, discussion: 90, voting: 20 };

  it("runs a whole round on the chosen lengths, and opens the vote at the discussion's deadline", () => {
    const table = startTable(FOUR, { phaseSeconds });
    const deadlines = [table.due()];
    for (let i = 0; i < 6; i += 1) { table.advance(); deadlines.push(table.due()); }
    // night 45, result 6, morning 6, discussion 90, vote 20, vote result 6, night 45
    expect(deadlines).toEqual([46_000, 52_000, 58_000, 148_000, 168_000, 174_000, 219_000]);
    expect(table.lobby().game).toMatchObject({ phase: "night-actions", round: 2 });
  });

  it("does not end a timed discussion early, but lets the host start the vote", () => {
    const table = startTable(FOUR, { phaseSeconds });
    table.advance(); table.advance(); table.advance();
    expect(table.lobby().game).toEqual({ phase: "discussion", round: 1, deadline: 148_000 });
    expect(table.view(0).game).toEqual({ phase: "discussion", round: 1, deadline: 148_000 });
    table.at(100_000);
    expect(table.watch(0, 1)).toMatchObject({ ok: false, error: { code: "invalid_phase" } });
    expect(table.lobby().game).toMatchObject({ phase: "discussion" });
    expect(table.manager.startVoting(HOST).ok).toBe(true);
    expect(table.due()).toBe(120_000);
  });

  it("leaves the default discussion to the host", () => {
    const table = startTable(FOUR);
    table.advance(); table.advance(); table.advance();
    expect(table.lobby().game).toEqual({ phase: "discussion", round: 1 });
    expect(table.due()).toBeNull();
  });
});

describe("appearance", () => {
  it("changes only how a player looks: same seat, same game, same private view", () => {
    const plain = startTable(FOUR);
    const dressed = startTable(FOUR, { appearances: [{ figure: 11, colour: "plum" }, { figure: 11, colour: null }] });
    const undress = (value: unknown) => JSON.stringify(value).replace(/"appearance":\{[^}]*\}/g, "");
    expect(dressed.lobby().players.map(({ appearance }) => appearance.figure)).toEqual([11, 11, 2, 3]);
    expect(plain.lobby().players.map(({ appearance }) => appearance)).toEqual([0, 1, 2, 3].map((figure) => ({ figure, colour: null })));
    expect(undress(dressed.events)).toBe(undress(plain.events));
    expect(dressed.view(0).self).toMatchObject({ id: "player-1", appearance: { figure: 11, colour: "plum" } });
  });
});
