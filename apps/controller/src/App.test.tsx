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
    }, /Morder|Grace|Lin|<button/],
    ["Sheriff result", { phase: "night-result", round: 1, deadline, investigation: { player: target, role: "murderer" } }, /Morder|Grace|Sherif/],
  ])("hides the %s exactly at the deadline", async (_name, game, secret) => {
    expect(await render(game, deadline - 1)).toMatch(secret);
    const expired = await render(game, deadline);
    expect(expired).not.toMatch(secret);
    expect(expired).toContain("Hold telefonen for dig selv.");
  });

  it("keeps the ballot usable after the local deadline, because the server closes voting", async () => {
    const markup = await render({ phase: "voting", round: 1, deadline, candidates: [target], ownSelection: "p2", confirmed: false }, deadline + 1);
    expect(markup).toContain("Grace");
    expect(markup).toContain("Lås stemme");
    expect(markup).not.toContain("disabled");
  });
});

describe("the choice list", () => {
  const ada = { id: "p1", displayName: "Ada", photoVersion: null };
  const twins = ["09", "10"].map((end, i) => ({ id: `p${i + 2}`, displayName: `Prøvespiller Langnavn ${end}`, photoVersion: i ? 3 : null }));
  const render = async (props: { saved?: string; pending?: string; confirmed?: boolean }) => {
    await loadApp();
    const { ChoiceList } = await import("./ChoiceList");
    return renderToStaticMarkup(
      <ChoiceList kind="vote" candidates={[ada, ...twins]} selfId="p1" roomCode="ABCD" saved={props.saved ?? null} pending={props.pending ?? null}
        confirmed={props.confirmed ?? false} labelledBy="q" onSelect={() => {}} onConfirm={() => {}} />,
    );
  };

  it("shows whole names, the room photo or an initial, and nothing chosen", async () => {
    const markup = await render({});
    for (const { displayName } of twins) expect(markup).toContain(displayName);
    expect(markup).toContain("Ada (dig)");
    expect(markup.match(/data-photo="image"/g)).toHaveLength(1);
    expect(markup).toContain('data-receipt="none"');
    expect(markup).toContain("Du har ikke stemt");
    expect(markup).not.toMatch(/Gemt|Lås stemme|aria-pressed="true"/);
  });

  it("says saved only for what the server has acknowledged", async () => {
    const first = await render({ pending: "p2" });
    expect(first).toContain("Du har ikke stemt");
    expect(first).not.toMatch(/Gemt|aria-pressed="true"/);
    const change = await render({ saved: "p2", pending: "p3" });
    expect(change).toContain("Din stemme: Prøvespiller Langnavn 09");
    expect(change).toContain("Skifter til Prøvespiller Langnavn 10");
    expect(change).toContain('data-saved-id="p2"');
    expect(change).not.toMatch(/Gemt|Lås stemme/);
  });

  it("counts a saved vote whether or not it is locked", async () => {
    const saved = await render({ saved: "p2" });
    expect(saved).toContain("Gemt. Tæller, når tiden er gået.");
    expect(saved).toContain("Lås stemme");
    const locked = await render({ saved: "p2", confirmed: true });
    expect(locked).toContain("Låst. Tæller, når tiden er gået.");
    expect(locked.match(/<button[^>]* disabled=""/g)).toHaveLength(3);
    expect(locked).not.toContain("Lås stemme");
  });
});
