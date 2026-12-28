import { describe, expect, it } from "vitest";
import type { RoleCounts } from "@morder/shared";
import { RoomManager } from "../src/room-manager.js";

const HOST = "host-socket";

// Seats join as A, B, C, ... and `random` is constant, so each value is one known shuffle.
const startTable = (counts: RoleCounts, random: number) => {
  let now = 1_000;
  let ids = 0;
  let draws = 0;
  let advance = () => {};
  const manager = new RoomManager({
    createRoomCode: () => "ABCD",
    createPlayerId: () => "ABCDEFGH"[ids++]!,
    createReconnectToken: () => `token-${ids}`.padEnd(32, "0"),
    now: () => now,
    random: () => { draws += 1; return random; },
    schedule: (callback, delayMs) => {
      advance = () => { now += delayMs; callback(); };
      return {} as ReturnType<typeof setTimeout>;
    },
    cancelSchedule: () => {},
  });
  manager.createRoom(HOST);
  const size = Object.values(counts).reduce((a, b) => a + b);
  const sessions = new Map(Array.from({ length: size }, () => {
    const socket = `socket-${ids}`;
    const joined = manager.joinRoom(socket, { roomCode: "ABCD", displayName: `Seat ${ids}` });
    if (!joined.ok) throw new Error("Expected join to succeed.");
    return [joined.session.self.id, { socket, token: joined.session.reconnectToken }];
  }));
  manager.lockRoom(HOST);
  manager.configureRoles(HOST, counts);
  expect(manager.startGame(HOST).ok).toBe(true);
  return {
    draws: () => draws,
    advance: (phases: number) => { for (let i = 0; i < phases; i += 1) advance(); },
    startVoting: () => expect(manager.startVoting(HOST).ok).toBe(true),
    lobby: () => manager.getLobbyForHost(HOST)!,
    select: (seat: string, target: string) => manager.selectGameTarget(sessions.get(seat)!.socket, target),
    /** The private view this seat gets back when it reconnects. */
    reconnect: (seat: string) => {
      const session = sessions.get(seat)!;
      manager.handleDisconnect(session.socket);
      session.socket += "-again";
      const { result } = manager.reconnectPlayer(session.socket, session.token);
      if (!result.ok) throw new Error("Expected reconnect to succeed.");
      return result.session.game;
    },
  };
};

const order = (players: Array<{ id: string }>) => players.map(({ id }) => id).join("");
const candidates = (game: unknown) => order((game as { candidates: Array<{ id: string }> }).candidates);
const without = (seats: string, ...removed: string[]) =>
  [...seats].filter((seat) => !removed.includes(seat)).join("");

describe("visible player order", () => {
  // `dealt` lists the seats holding murderer, doctor, sheriff, civilian. The mapping itself must not change.
  it.each([
    { random: 0, dealt: "BCDA" },
    { random: 0.26, dealt: "DCAB" },
    { random: 0.51, dealt: "ADBC" },
    { random: 0.74, dealt: "ABDC" },
  ])("keeps join order in every list when the deal is $dealt", ({ random, dealt }) => {
    const [murderer, doctor, sheriff, civilian] = [...dealt] as [string, string, string, string];
    const table = startTable({ murderer: 1, doctor: 1, sheriff: 1, civilian: 1 }, random);
    expect(table.draws()).toBe(3);
    expect(order(table.lobby().players)).toBe("ABCD");

    // Soft checks, so a regression reports every list it affects.
    const acted = table.select(doctor, doctor);
    expect(acted).toMatchObject({ ok: true, playerState: { game: { role: "doctor" } } });
    expect.soft(candidates(acted.ok && acted.playerState.game), "doctor").toBe("ABCD");
    expect.soft(candidates(table.reconnect(doctor)), "doctor reconnect").toBe("ABCD");
    expect.soft(candidates(table.reconnect(sheriff)), "sheriff").toBe(without("ABCD", sheriff));
    expect.soft(candidates(table.reconnect(murderer)), "murderer").toBe(without("ABCD", murderer));
    for (const seat of [sheriff, murderer]) {
      expect(table.select(seat, seat)).toMatchObject({ ok: false, error: { code: "invalid_target" } });
    }

    table.advance(3);
    table.startVoting();
    for (const voter of "ABCD") {
      const voted = table.select(voter, civilian);
      expect.soft(candidates(voted.ok && voted.playerState.game), `voter ${voter}`).toBe("ABCD");
      expect.soft(candidates(table.reconnect(voter)), `voter ${voter} reconnect`).toBe("ABCD");
    }

    // The Civilian is voted out: the remaining candidates keep their relative order.
    table.advance(2);
    const alive = without("ABCD", civilian);
    expect.soft(candidates(table.reconnect(doctor)), "doctor, round 2").toBe(alive);
    expect(table.select(doctor, civilian)).toMatchObject({ ok: false, error: { code: "invalid_target" } });
    table.advance(3);
    table.startVoting();
    for (const voter of alive) {
      expect.soft(candidates(table.reconnect(voter)), `voter ${voter}, round 2`).toBe(alive);
      table.select(voter, murderer);
    }
    table.advance(2);
    const result = table.lobby().game;
    if (result?.phase !== "result") throw new Error("Expected the game to be over.");
    expect(result.winner).toBe("non-murderers");
    expect.soft(order(result.reveal), "reveal").toBe("ABCD");
    expect(Object.fromEntries(result.reveal.map(({ id, role }) => [role, id])))
      .toStrictEqual({ murderer, doctor, sheriff, civilian });
  });

  it("keeps join order within teams and for a Murderer's filtered targets", () => {
    const table = startTable({ murderer: 2, doctor: 2, sheriff: 1, civilian: 3 }, 0);
    expect(table.draws()).toBe(7);
    // A constant 0 deals B, C, D, E, F, G, H, A.
    for (const { seat, mate, targets } of [
      { seat: "B", mate: "C", targets: "ADEFGH" },
      { seat: "C", mate: "B", targets: "ADEFGH" },
      { seat: "D", mate: "E", targets: "ABCDEFGH" },
      { seat: "E", mate: "D", targets: "ABCDEFGH" },
    ]) {
      const game = table.reconnect(seat);
      if (game?.phase !== "night-actions" || game.role === "civilian") throw new Error("Expected a night role.");
      expect.soft(order(game.candidates), `seat ${seat}`).toBe(targets);
      expect(order(game.teammates)).toBe(mate);
      expect(order(game.teamSelections.map(({ player }) => player))).toBe([seat, mate].sort().join(""));
    }
    expect(table.select("B", "C")).toMatchObject({ ok: false, error: { code: "invalid_target" } });
  });
});
