import { describe, expect, it } from "vitest";
import type { PlayerSession, RoleCounts } from "@morder/shared";
import { RoomManager, type RoomManagerEvent } from "../src/room-manager.js";

type StateEvent = Exclude<RoomManagerEvent, { type: "room-closed" }>;
type Trace = Array<{ at: number; payload: unknown }>;
interface HeldTimer { callback: () => void; dueAt: number; cancelled: boolean }

const HOST = "host-socket";
const [MURDERER, DOCTOR, SHERIFF, CIVILIAN] = [0, 1, 2, 3] as const;
const FOUR_ROLES: RoleCounts = { murderer: 1, doctor: 1, sheriff: 1, civilian: 1 };

// Drives RoomManager with a hand-held clock and scheduler. Timers never fire on
// their own: moving `now` past a deadline is exactly the "callback is late" state.
// random 0.999 keeps join order, so seats are dealt murderer, doctor, sheriff, civilian.
const startTable = (counts: RoleCounts) => {
  let now = 1_000;
  let ids = 0;
  let tokens = 0;
  const timers: HeldTimer[] = [];
  const events: Array<{ at: number; event: StateEvent }> = [];
  const manager = new RoomManager({
    createRoomCode: () => "ABCD",
    createPlayerId: () => `player-${++ids}`,
    createReconnectToken: () => `token-${String(++tokens).padStart(26, "0")}`,
    now: () => now,
    random: () => 0.999,
    schedule: (callback, delayMs) => {
      const timer: HeldTimer = { callback, dueAt: now + delayMs, cancelled: false };
      timers.push(timer);
      return timer as unknown as ReturnType<typeof setTimeout>;
    },
    cancelSchedule: (handle) => {
      (handle as unknown as HeldTimer).cancelled = true;
    },
  });
  manager.createRoom(HOST);
  const seats = Array.from({ length: Object.values(counts).reduce((a, b) => a + b) }, (_, index) => {
    const socket = `socket-${index + 1}`;
    const joined = manager.joinRoom(socket, { roomCode: "ABCD", displayName: `Seat ${index + 1}` });
    if (!joined.ok) throw new Error("Expected join to succeed.");
    return { socket, id: joined.session.self.id, token: joined.session.reconnectToken };
  });
  manager.lockRoom(HOST);
  manager.configureRoles(HOST, counts);
  manager.subscribe((event) => {
    if (event.type !== "room-closed") events.push({ at: now, event: structuredClone(event) });
  });
  expect(manager.startGame(HOST).ok).toBe(true);

  const pending = () => timers.filter((timer) => !timer.cancelled);
  const table = {
    manager,
    timers,
    events,
    pending,
    at: (time: number) => { now = time; },
    /** Release the single live timer at the current clock value. */
    fire: () => {
      const live = pending();
      expect(live).toHaveLength(1);
      live[0]!.cancelled = true;
      live[0]!.callback();
    },
    fireAt: (time: number) => { now = time; table.fire(); },
    select: (seat: number, target: number) =>
      manager.selectGameTarget(seats[seat]!.socket, seats[target]!.id),
    confirm: (seat: number) => manager.confirmGameSelection(seats[seat]!.socket),
    disconnect: (seat: number) => manager.handleDisconnect(seats[seat]!.socket),
    reconnect: (seat: number): PlayerSession => {
      seats[seat]!.socket += "-again";
      const { result } = manager.reconnectPlayer(seats[seat]!.socket, seats[seat]!.token);
      if (!result.ok) throw new Error("Expected reconnect to succeed.");
      return result.session;
    },
    hostTrace: (): Trace =>
      events.flatMap(({ at, event }) =>
        event.type === "lobby-updated" ? [{ at, payload: event.lobby }] : []),
    phoneTrace: (seat: number): Trace =>
      events.flatMap(({ at, event }) =>
        event.type === "player-state-updated" && event.playerState.self.id === seats[seat]!.id
          ? [{ at, payload: event.playerState }] : []),
  };
  return table;
};

type Night = "protected-kill" | "no-kill" | "unprotected-kill";

const playNight = (night: Night) => {
  const table = startTable(FOUR_ROLES);
  table.at(1_500);
  table.select(DOCTOR, night === "unprotected-kill" ? DOCTOR : CIVILIAN);
  table.at(1_600);
  table.select(SHERIFF, MURDERER);
  if (night !== "no-kill") {
    table.at(1_800);
    expect(table.select(MURDERER, CIVILIAN).ok).toBe(true);
    table.at(1_900);
    expect(table.confirm(MURDERER).ok).toBe(true);
  }
  table.at(2_200);
  table.disconnect(SHERIFF);
  table.at(2_600);
  table.reconnect(SHERIFF);
  table.fireAt(31_000);
  table.fireAt(37_000);
  table.fireAt(43_000);
  return table;
};

const before = (trace: Trace, time: number) => trace.filter(({ at }) => at < time);

const lobby = (game: unknown, sheriffConnection = "connected") => ({
  roomCode: "ABCD",
  roomStatus: "locked",
  players: [1, 2, 3, 4].map((seat) => ({
    id: `player-${seat}`,
    displayName: `Seat ${seat}`,
    connectionState: seat === 3 ? sheriffConnection : "connected",
    photoVersion: null,
    lifeState: "alive",
    appearance: { figure: seat - 1, colour: null },
  })),
  phaseSeconds: { night: 30, discussion: null, voting: 30 },
  roleSetup: null,
  game,
});

const civilianPhone = (game: unknown, nightWatch: unknown = null) => ({
  roomCode: "ABCD",
  roomStatus: "locked",
  self: {
    id: "player-4",
    displayName: "Seat 4",
    connectionState: "connected",
    photoVersion: null,
    lifeState: "alive",
    appearance: { figure: 3, colour: null },
  },
  game,
  nightWatch,
});

const NIGHT = { phase: "night-actions", round: 1, deadline: 31_000 };
const NIGHT_RESULT = { phase: "night-result", round: 1, deadline: 37_000 };
const QUIET_MORNING = { phase: "morning", round: 1, deadline: 43_000, outcome: { kind: "no-death" } };
const DISCUSSION = { phase: "discussion", round: 1 };

describe("night privacy", () => {
  it("1: the public host trace is identical for a protected kill and no kill", () => {
    const protectedKill = playNight("protected-kill").hostTrace();
    const noKill = playNight("no-kill").hostTrace();

    expect(protectedKill).toStrictEqual([
      { at: 1_000, payload: lobby(NIGHT) },
      { at: 2_200, payload: lobby(NIGHT, "disconnected") },
      { at: 2_600, payload: lobby(NIGHT) },
      { at: 31_000, payload: lobby(NIGHT_RESULT) },
      { at: 37_000, payload: lobby(QUIET_MORNING) },
      { at: 43_000, payload: lobby(DISCUSSION) },
    ]);
    expect(JSON.stringify(protectedKill)).toBe(JSON.stringify(noKill));
  });

  it("2: an uninvolved phone gets the same trace and no event caused by an action", () => {
    const protectedKill = playNight("protected-kill").phoneTrace(CIVILIAN);
    const noKill = playNight("no-kill").phoneTrace(CIVILIAN);

    expect(protectedKill).toStrictEqual([
      { at: 1_000, payload: civilianPhone({ ...NIGHT, role: "civilian" }, {
        houses: [1, 2, 3, 4].map((seat) => ({ id: `player-${seat}`, displayName: `Seat ${seat}`, photoVersion: null, number: seat })),
        chosenPlayerId: null,
      }) },
      { at: 31_000, payload: civilianPhone(NIGHT_RESULT) },
      { at: 37_000, payload: civilianPhone(QUIET_MORNING) },
      { at: 43_000, payload: civilianPhone(DISCUSSION) },
    ]);
    expect(JSON.stringify(protectedKill)).toBe(JSON.stringify(noKill));
  });

  it("3: repeated select and confirm return the same ACK and push nothing", () => {
    // Two Murderers, so a redundant teammate push would be visible.
    const table = startTable({ murderer: 2, doctor: 1, sheriff: 0, civilian: 2 });
    const selected = table.select(0, 4);
    expect(selected).toMatchObject({
      ok: true,
      playerState: { self: { id: "player-1" }, game: { ownSelection: "player-5", confirmed: false } },
    });
    let sent = table.events.length;
    expect(table.select(0, 4)).toStrictEqual(selected);
    expect(table.events).toHaveLength(sent);

    const confirmed = table.confirm(0);
    expect(confirmed).toMatchObject({
      ok: true,
      playerState: { self: { id: "player-1" }, game: { ownSelection: "player-5", confirmed: true } },
    });
    sent = table.events.length;
    expect(table.confirm(0)).toStrictEqual(confirmed);
    expect(table.select(0, 4)).toMatchObject({ ok: false, error: { code: "selection_confirmed" } });
    expect(table.events).toHaveLength(sent);
  });

  it("4: reconnect just before a deadline restores exactly the authorized private state", () => {
    const table = startTable(FOUR_ROLES);
    table.select(SHERIFF, MURDERER);
    table.confirm(SHERIFF);
    table.disconnect(SHERIFF);
    table.at(30_999);
    expect(table.reconnect(SHERIFF).game).toMatchObject({
      ...NIGHT,
      role: "sheriff",
      ownSelection: "player-1",
      confirmed: true,
    });

    table.fireAt(31_000);
    table.disconnect(SHERIFF);
    table.at(36_999);
    expect(table.reconnect(SHERIFF).game).toStrictEqual({
      ...NIGHT_RESULT,
      investigation: {
        player: { id: "player-1", displayName: "Seat 1", photoVersion: null },
        role: "murderer",
      },
    });
  });

  it("5: a held callback never extends the action window, and on-time choices still count", () => {
    const table = startTable(FOUR_ROLES);
    const expectClosed = (seat: number, newTarget: number) => {
      const sent = table.events.length;
      for (const result of [table.select(seat, newTarget), table.confirm(seat)]) {
        expect(result).toMatchObject({ ok: false, error: { code: "invalid_phase" } });
      }
      expect(table.events).toHaveLength(sent);
    };

    table.at(30_999);
    table.select(MURDERER, CIVILIAN);
    table.select(SHERIFF, MURDERER);
    for (const late of [31_000, 31_400]) {
      table.at(late);
      expectClosed(MURDERER, DOCTOR);
      expectClosed(SHERIFF, DOCTOR);
      expectClosed(DOCTOR, CIVILIAN);
      // A private action must not move the public phase either.
      expect(table.manager.getLobbyForHost(HOST)?.game).toStrictEqual(NIGHT);
    }
    table.fire();
    expect(table.phoneTrace(SHERIFF).at(-1)?.payload).toMatchObject({
      game: { phase: "night-result", investigation: { player: { id: "player-1" } } },
    });
    table.fireAt(37_400);
    expect(table.manager.getLobbyForHost(HOST)?.game).toMatchObject({
      phase: "morning",
      outcome: { kind: "eliminated", player: { id: "player-4" } },
    });

    table.fireAt(43_400);
    table.at(50_000);
    expect(table.manager.startVoting(HOST).ok).toBe(true);
    table.at(79_999);
    table.select(DOCTOR, MURDERER);
    for (const late of [80_000, 80_400]) {
      table.at(late);
      expectClosed(DOCTOR, SHERIFF);
      expectClosed(MURDERER, DOCTOR);
    }
    table.fire();
    expect(table.manager.getLobbyForHost(HOST)?.game).toMatchObject({
      phase: "vote-result",
      outcome: { kind: "eliminated", player: { id: "player-1" } },
    });
  });

  it("6: the investigation reaches only the Sheriff and only inside its window", () => {
    const table = startTable(FOUR_ROLES);
    table.select(SHERIFF, MURDERER);
    table.fireAt(31_000);

    table.at(36_999);
    for (const seat of [MURDERER, DOCTOR, CIVILIAN]) {
      table.disconnect(seat);
      expect(table.reconnect(seat).game).toStrictEqual(NIGHT_RESULT);
    }
    expect(table.reconnect(SHERIFF).game).toHaveProperty("investigation");

    table.disconnect(SHERIFF);
    table.at(37_000);
    const held = table.pending()[0]!;
    const sent = table.events.length;
    // An unknown capability is not a valid reconnect and must not move the game.
    expect(table.manager.reconnectPlayer("stranger", "unknown").result.ok).toBe(false);
    expect(table.events).toHaveLength(sent);

    expect(table.reconnect(SHERIFF).game).toStrictEqual(QUIET_MORNING);
    const atBoundary = JSON.stringify(table.events.slice(sent));
    expect(atBoundary).not.toContain("investigation");
    for (const seat of [MURDERER, DOCTOR, CIVILIAN]) {
      expect(table.phoneTrace(seat).filter(({ at }) => at === 37_000)).toMatchObject([
        { payload: { game: QUIET_MORNING } },
      ]);
    }
    expect(table.manager.getLobbyForHost(HOST)?.game).toStrictEqual(QUIET_MORNING);

    // The superseded callback is inert, even if it is released once the next phase is due.
    expect(table.pending()).toHaveLength(1);
    const delivered = table.events.length;
    held.callback();
    table.at(43_000);
    held.callback();
    expect(table.events).toHaveLength(delivered);
    expect(table.pending()).toHaveLength(1);
    table.fire();
    expect(table.manager.getLobbyForHost(HOST)?.game).toStrictEqual(DISCUSSION);
    expect(table.pending()).toHaveLength(0);

    // Replacing a live Sheriff socket as the window opens: only the new socket may see the result.
    const takeover = startTable(FOUR_ROLES);
    takeover.select(SHERIFF, MURDERER);
    takeover.at(31_000);
    const late = takeover.pending()[0]!;
    const start = takeover.events.length;
    expect(takeover.reconnect(SHERIFF).game).toHaveProperty("investigation");
    const sentOnTakeover = takeover.events.slice(start).map(({ event }) => event);
    expect(sentOnTakeover.filter(({ type }) => type === "lobby-updated")).toStrictEqual([
      { type: "lobby-updated", hostSocketId: HOST, lobby: lobby(NIGHT_RESULT) },
    ]);
    const phones = sentOnTakeover.flatMap((event) =>
      event.type === "player-state-updated" ? [event] : []);
    expect(phones.map(({ playerSocketId }) => playerSocketId)).toStrictEqual([
      "socket-1", "socket-2", "socket-3-again", "socket-4",
    ]);
    expect(phones.filter(({ playerState }) => JSON.stringify(playerState).includes("investigation"))
      .map(({ playerSocketId }) => playerSocketId)).toStrictEqual(["socket-3-again"]);
    const settled = takeover.events.length;
    late.callback();
    expect(takeover.events).toHaveLength(settled);
    expect(takeover.pending()).toHaveLength(1);
  });

  it("control: an unprotected kill first differs at the morning boundary", () => {
    const kill = playNight("unprotected-kill");
    const noKill = playNight("no-kill");
    for (const trace of ["hostTrace", "phoneTrace"] as const) {
      const [killed, quiet] = [kill[trace](CIVILIAN), noKill[trace](CIVILIAN)];
      expect(before(killed, 37_000)).toStrictEqual(before(quiet, 37_000));
      expect(JSON.stringify(before(killed, 37_000))).not.toContain("eliminated");
      expect(killed.map(({ at }) => at)).toStrictEqual(quiet.map(({ at }) => at));
    }
    expect(kill.hostTrace().find(({ at }) => at === 37_000)?.payload).toMatchObject({
      players: [{}, {}, {}, { lifeState: "eliminated" }],
      game: { phase: "morning", outcome: { kind: "eliminated", player: { id: "player-4" } } },
    });
  });

  it("control: only a living, connected teammate is pushed a night change, and ballots stay private", () => {
    const table = startTable({ murderer: 2, doctor: 1, sheriff: 0, civilian: 2 });
    const pushedBy = (action: () => { ok: boolean }) => {
      const sent = table.events.length;
      expect(action().ok).toBe(true);
      return table.events.slice(sent).map(({ event }) => event);
    };
    const teammateSees = (confirmed: boolean) => [{
      type: "player-state-updated",
      playerState: {
        self: { id: "player-2" },
        game: { ownSelection: null, teamSelections: [{ targetPlayerId: "player-5", confirmed }, {}] },
      },
    }];
    expect(pushedBy(() => table.select(0, 4))).toMatchObject(teammateSees(false));
    expect(pushedBy(() => table.confirm(0))).toMatchObject(teammateSees(true));
    table.disconnect(0);
    expect(pushedBy(() => table.select(1, 3))).toEqual([]);
    table.reconnect(0);

    table.fireAt(31_000);
    table.fireAt(37_000);
    table.fireAt(43_000);
    table.manager.startVoting(HOST);
    for (const seat of [0, 1, 2, 3, 4]) {
      expect(pushedBy(() => table.select(seat, 0))).toEqual([]);
      expect(pushedBy(() => table.confirm(seat))).toEqual([]);
    }
    table.fireAt(73_000);
    table.fireAt(79_000);
    expect(table.manager.getLobbyForHost(HOST)?.game).toMatchObject({ phase: "night-actions", round: 2 });
    // The eliminated former teammate learns nothing about the next night.
    expect(pushedBy(() => table.select(1, 3))).toEqual([]);
  });
});
