import type { PlayerGameProjection, PlayerSession } from "@morder/shared";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";

// First render only. Socket events, timers and reconnects need a real browser.
const loadApp = async (search = "", stored: object | null = null) => {
  vi.resetModules();
  vi.stubGlobal("window", {
    location: { protocol: "http:", hostname: "localhost", search },
    localStorage: { getItem: () => stored && JSON.stringify(stored) },
  });
  return import("./App");
};
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

describe("first screen", () => {
  const stored = { roomCode: "ABCD", reconnectToken: "a".repeat(32) };

  it.each(["", "?room=ABCD"])("waits without controls while resuming (%s)", async (search) => {
    const { App } = await loadApp(search, stored);
    const markup = renderToStaticMarkup(<App />);
    expect(markup).toContain("Waiting for connection");
    expect(markup).not.toMatch(/<(button|input)/);
  });

  it("shows the join form for a link to another room", async () => {
    const { App } = await loadApp("?room=EFGH", stored);
    const markup = renderToStaticMarkup(<App />);
    expect(markup).toContain('value="EFGH"');
    expect(markup).not.toContain("Waiting for connection");
  });

  it("shows the error and an empty code for an invalid link", async () => {
    const { App } = await loadApp("?room=nope!", stored);
    const markup = renderToStaticMarkup(<App />);
    expect(markup).toContain("invalid room code");
    expect(markup).not.toContain('value="ABCD"');
  });
});

describe("timed views at the deadline", () => {
  const target = { id: "p2", displayName: "Grace", photoVersion: null };
  const teammate = { id: "p3", displayName: "Lin", photoVersion: null };
  const deadline = 50_000;
  const render = async (game: PlayerGameProjection, now: number) => {
    const { GameScreen } = await loadApp();
    vi.useFakeTimers({ now });
    const session: PlayerSession = {
      roomCode: "ABCD",
      roomStatus: "locked",
      reconnectToken: "a".repeat(32),
      self: { id: "p1", displayName: "Ada", photoVersion: null, connectionState: "connected", lifeState: "alive" },
      game,
    };
    return renderToStaticMarkup(<GameScreen session={session} isLive={() => true} onState={() => {}} />);
  };

  it.each<[string, PlayerGameProjection, RegExp]>([
    ["action", {
      phase: "night-actions", round: 1, deadline, role: "murderer", teammates: [teammate], candidates: [target],
      teamSelections: [{ player: teammate, targetPlayerId: "p2", confirmed: true }], ownSelection: "p2", confirmed: false,
    }, /Murderer|Grace|Lin|<button/],
    ["Sheriff result", { phase: "night-result", round: 1, deadline, investigation: { player: target, role: "murderer" } }, /Murderer|Grace|Sheriff/],
  ])("hides the %s exactly at the deadline", async (_name, game, secret) => {
    expect(await render(game, deadline - 1)).toMatch(secret);
    const expired = await render(game, deadline);
    expect(expired).not.toMatch(secret);
    expect(expired).toContain("Keep your phone private.");
  });

  it("keeps the ballot usable after the local deadline, because the server closes voting", async () => {
    const markup = await render({ phase: "voting", round: 1, deadline, candidates: [target], ownSelection: "p2", confirmed: false }, deadline + 1);
    expect(markup).toContain("Grace");
    expect(markup).toContain("Confirm vote");
    expect(markup).not.toContain("disabled");
  });
});
