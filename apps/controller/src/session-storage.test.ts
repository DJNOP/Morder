import { parseRoomQuery } from "@morder/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clearStoredSession, readStoredSession, sessionToResume, storeSession } from "./session-storage";

const roomA = { roomCode: "ABCD", reconnectToken: "a".repeat(32) };
const roomB = { roomCode: "EFGH", reconnectToken: "b".repeat(32) };

describe("resuming a stored session", () => {
  it.each([
    ["a bare URL", "", roomA],
    ["a link to the same room", "?room=abcd", roomA],
    ["a link to another room", "?room=EFGH", null],
    ["an invalid link", "?room=nope!", null],
    ["a repeated room parameter", "?room=ABCD&room=ABCD", null],
  ])("handles %s", (_name, search, expected) => {
    expect(sessionToResume(parseRoomQuery(search), roomA)).toEqual(expected);
  });

  it("has nothing to resume without a stored session", () => {
    expect(sessionToResume(parseRoomQuery(""), null)).toBeNull();
    expect(sessionToResume(parseRoomQuery("?room=ABCD"), null)).toBeNull();
  });
});

describe("clearing a stored session", () => {
  beforeEach(() => {
    const items = new Map<string, string>();
    vi.stubGlobal("window", {
      localStorage: {
        getItem: (key: string) => items.get(key) ?? null,
        setItem: (key: string, value: string) => items.set(key, value),
        removeItem: (key: string) => items.delete(key),
      },
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  it("clears only an exact room and token match", () => {
    storeSession(roomB);
    clearStoredSession(roomA);
    clearStoredSession({ ...roomB, reconnectToken: roomA.reconnectToken });
    clearStoredSession({ ...roomB, roomCode: roomA.roomCode });
    expect(readStoredSession()).toEqual(roomB);

    clearStoredSession(roomB);
    expect(readStoredSession()).toBeNull();
  });

  it("ignores unavailable storage", () => {
    vi.stubGlobal("window", { get localStorage() { throw new Error("blocked"); } });
    expect(() => { storeSession(roomA); clearStoredSession(roomA); }).not.toThrow();
    expect(readStoredSession()).toBeNull();
  });
});
