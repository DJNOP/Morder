import { clockSample, type ClockSample, type NightWatchProjection, type PlayerGameProjection, type PlayerSession } from "@morder/shared";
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
    expect(markup).toContain("Venter på forbindelse");
    expect(markup).not.toMatch(/<(button|input)/);
  });

  it("asks only for the name when a link already names the room", async () => {
    const { App } = await loadApp("?room=EFGH", stored);
    const markup = renderToStaticMarkup(<App />);
    expect(markup).toContain("Deltag i EFGH");
    expect(markup.match(/<input/g)).toHaveLength(1);
    expect(markup).toContain('name="displayName"');
    expect(markup).toContain("Skift rum");
    expect(markup).not.toContain("Venter på forbindelse");
  });

  it("asks for code and name without a link", async () => {
    const { App } = await loadApp();
    const markup = renderToStaticMarkup(<App />);
    expect(markup.match(/<input/g)).toHaveLength(2);
    expect(markup).not.toContain("Skift rum");
  });

  it("shows the error and an empty code for an invalid link", async () => {
    const { App } = await loadApp("?room=nope!", stored);
    const markup = renderToStaticMarkup(<App />);
    expect(markup).toContain("Linkets rumkode er ugyldig");
    expect(markup).toContain('name="roomCode"');
    expect(markup).not.toContain('value="ABCD"');
  });
});

describe("timed views at the deadline", () => {
  const target = { id: "p2", displayName: "Grace", photoVersion: null };
  const teammate = { id: "p3", displayName: "Lin", photoVersion: null };
  const deadline = 50_000;
  const self = { id: "p1", displayName: "Ada", photoVersion: null };
  const houses = [self, target, teammate].map((player, i) => ({ ...player, number: i + 1 }));
  /** `now` is the server's time; null means no sample yet. `skew` is how wrong the phone's own clock is. */
  const render = async (game: PlayerGameProjection, now: number | null, nightWatch: NightWatchProjection | null = null, skew = 0) => {
    vi.useFakeTimers({ now: (now ?? 0) + skew });
    return renderWith(game, now === null ? null : clockSample(now, performance.now(), performance.now()), nightWatch);
  };
  const renderWith = async (game: PlayerGameProjection, clock: ClockSample | null, nightWatch: NightWatchProjection | null) => {
    const { GameScreen } = await loadApp();
    const session: PlayerSession = {
      roomCode: "ABCD",
      roomStatus: "locked",
      reconnectToken: "a".repeat(32),
      self: { ...self, appearance: { figure: 0, colour: null }, connectionState: "connected", lifeState: "alive" },
      game,
      nightWatch,
    };
    return renderToStaticMarkup(<GameScreen session={session} clock={clock} isLive={() => true} onState={() => {}} />);
  };

  it.each<[string, PlayerGameProjection, RegExp]>([
    ["action", {
      phase: "night-actions", round: 1, deadline, role: "murderer", teammates: [teammate], candidates: [target],
      teamSelections: [{ player: teammate, targetPlayerId: "p2", confirmed: true }], ownSelection: "p2", confirmed: false,
    }, /Morder|Grace|Lin|Hus|<button/],
    ["Sheriff result", { phase: "night-result", round: 1, deadline, investigation: { player: target, role: "murderer" } }, /Morder|Grace|Sherif/],
  ])("hides the %s exactly at the deadline", async (_name, game, secret) => {
    const watch = game.phase === "night-actions" ? { houses, chosenPlayerId: "p2" } : null;
    expect(await render(game, deadline - 1, watch)).toMatch(secret);
    const expired = await render(game, deadline, watch);
    expect(expired).not.toMatch(secret);
    expect(expired).toContain("Hold telefonen for dig selv.");
  });

  // Everything but the words inside the private slot.
  const outsideSlot = (markup: string) => markup.replace(/(<div class="night-slot">).*?(<\/div>)/, "$1$2");
  const team = { teammates: [teammate], teamSelections: [self, teammate].map((player) => ({ player, targetPlayerId: null, confirmed: false })) };
  const alone = { teammates: [], teamSelections: [] };
  const nightViews: PlayerGameProjection[] = [
    { phase: "night-actions", round: 1, deadline, role: "civilian" },
    { phase: "night-actions", round: 1, deadline, role: "murderer", ...team, candidates: [target], ownSelection: null, confirmed: false },
    { phase: "night-actions", round: 1, deadline, role: "doctor", ...alone, candidates: houses, ownSelection: "p2", confirmed: false },
    { phase: "night-actions", round: 1, deadline, role: "sheriff", ...alone, candidates: [target, teammate], ownSelection: "p2", confirmed: false },
  ];

  it.each([null, "p2"])("gives every role the same Nattevagt outside the private slot (chosen: %s)", async (chosenPlayerId) => {
    const views = await Promise.all(nightViews.map(async (game) => outsideSlot(await render(game, deadline - 9_000, { houses, chosenPlayerId }))));
    expect(new Set(views).size).toBe(1);
    expect(views[0]).toContain("Nattevagt");
    expect(views[0]!.match(/data-candidate-id/g)).toHaveLength(3);
    expect(views[0]).not.toMatch(/Lås|Borger|Morder|Læge|Sherif/);
    const expired = await Promise.all(nightViews.map((game) => render(game, deadline, { houses, chosenPlayerId })));
    expect(new Set(expired).size).toBe(1);
  });

  it.each([-45_000, 0, 45_000])("shows the server's countdown on a phone whose clock is %i ms off", async (skew) => {
    for (const game of nightViews) {
      const open = await render(game, deadline - 30_000, { houses, chosenPlayerId: null }, skew);
      expect(open).toContain(">30 sek.<");
      expect(open.match(/data-candidate-id/g)).toHaveLength(3);
      expect(await render(game, deadline, { houses, chosenPlayerId: null }, skew)).not.toMatch(/data-candidate-id/);
    }
  });

  describe("when the clock's reply was slow on the way back only", () => {
    // Asked at 1000, read by the server at 1020, received at 1220. The server's time is really 1000000 ahead.
    const slow = clockSample(1_001_020, 1_000, 1_220);
    const closing = 1_010_000;
    const at = async (monotonic: number, game: PlayerGameProjection) => {
      vi.useFakeTimers({ now: 0 });
      vi.advanceTimersByTime(monotonic);
      return renderWith({ ...game, deadline: closing } as PlayerGameProjection, slow, game.phase === "night-actions" ? { houses, chosenPlayerId: "p2" } : null);
    };

    it("closes every private night view by the server's deadline, not by the countdown's guess", async () => {
      const result: PlayerGameProjection = { phase: "night-result", round: 1, deadline, investigation: { player: target, role: "murderer" } };
      for (const game of [...nightViews, result]) {
        const open = await at(9_979, game);
        expect(open).toMatch(/Grace/);
        if (game.phase === "night-actions") expect(open).toContain(">1 sek.<");
        // The countdown's own guess would stay open until 10090.
        for (const time of [9_980, 10_000, 10_089]) expect(await at(time, game)).not.toMatch(/Grace|<button/);
      }
    });

    it("refuses a tap on a list that is still drawn at that moment", async () => {
      let tap = (_id: string) => {};
      vi.doMock("./ChoiceList", () => ({ Portrait: () => null, ChoiceList: (props: { onSelect: (id: string) => void }) => { tap = props.onSelect; return null; } }));
      try {
        await at(9_000, nightViews[0]!);
        const { playerSocket } = await import("./socket");
        const emit = vi.spyOn(playerSocket, "emit").mockReturnValue(playerSocket);
        vi.advanceTimersByTime(979);
        tap("p1");
        expect(emit).toHaveBeenCalledTimes(1);
        vi.advanceTimersByTime(1);
        tap("p3");
        expect(emit).toHaveBeenCalledTimes(1);
      } finally { vi.doUnmock("./ChoiceList"); }
    });
  });

  it("hides every night view behind the same words until the server's time is known", async () => {
    const results: PlayerGameProjection[] = [
      { phase: "night-result", round: 1, deadline },
      { phase: "night-result", round: 1, deadline, investigation: { player: target, role: "murderer" } },
    ];
    for (const games of [nightViews, results]) {
      const views = new Set(await Promise.all(games.map((game) => render(game, null, game.phase === "night-actions" ? { houses, chosenPlayerId: "p2" } : null))));
      expect(views.size).toBe(1);
      expect([...views][0]).not.toMatch(/Morder|Grace|Lin|Hus|sek\.|Intet nyt|<button/);
    }
  });

  it("keeps the ballot usable, without a time, until the server's time is known", async () => {
    const markup = await render({ phase: "voting", round: 1, deadline, candidates: [target], ownSelection: null, confirmed: false }, null);
    expect(markup).toContain('data-candidate-id="p2"');
    expect(markup).not.toMatch(/sek\.|disabled/);
  });

  it("tells a special role in the slot when the chosen house has no effect", async () => {
    expect(await render(nightViews[1]!, deadline - 1, { houses, chosenPlayerId: "p3" })).toContain("Morder: hus 3 tæller ikke");
    expect(await render(nightViews[2]!, deadline - 1, { houses, chosenPlayerId: "p2" })).not.toContain("tæller ikke");
  });

  it("gives only the Sheriff other words after the night, in the same picture", async () => {
    const own = await render({ phase: "night-result", round: 1, deadline, investigation: { player: target, role: "murderer" } }, deadline - 1);
    const other = await render({ phase: "night-result", round: 1, deadline }, deadline - 1);
    expect(own).toContain("Grace er Morder");
    expect(other).toContain("Intet nyt");
    expect(outsideSlot(own)).toBe(outsideSlot(other));
  });

  it("keeps the ballot usable after the local deadline, because the server closes voting", async () => {
    const markup = await render({ phase: "voting", round: 1, deadline, candidates: [target], ownSelection: "p2", confirmed: false }, deadline + 1);
    expect(markup).toContain("Grace");
    expect(markup).toContain("Lås stemme");
    expect(markup).not.toContain("disabled");
  });

  it.each([[false, "Stemme gemt"], [true, "Stemme låst"]])("draws a vote the server already holds, as after a reconnect, without naming it (locked: %s)", async (confirmed, receipt) => {
    const markup = await render({ phase: "voting", round: 1, deadline, candidates: [target, teammate], ownSelection: "p2", confirmed }, deadline - 1);
    expect(markup).toContain(receipt);
    // Once, as a row like the others.
    expect(visibleText(markup).match(/Grace/g)).toHaveLength(1);
    // Only the server's lock sends the eyes back to the shared screen. The time and the list's own name stay.
    expect(markup).toContain(`<div class="question"><h1>${confirmed ? "Se på TV’et" : "Hvem skal ud?"}</h1><div class="phone-time" role="timer">1 sek.</div></div>`);
    expect(markup).toContain('role="group" aria-label="Hvem skal ud?"'); expect(markup).toMatch(/aria-pressed="true"[^>]*data-candidate-id="p2"/);
  });
});

describe("the words in the night slot", () => {
  type Night = Extract<PlayerGameProjection, { phase: "night-actions" }>;
  const houses = Array.from({ length: 16 }, (_, i) => ({ id: `p${i + 1}`, displayName: `Prøvespiller Langnavn X${String(i + 1).padStart(2, "0")}`.slice(0, 24), photoVersion: null, number: i + 1 }));
  /** members and targets are house numbers; the first member is this player. */
  const words = async (members: number[], targets: (number | null)[], chosen = targets[0] ?? null, role: "murderer" | "doctor" = "murderer") => {
    await loadApp();
    const { nightWords } = await import("./NightSlot");
    const at = (n: number) => houses[n - 1]!;
    const game: Night = {
      phase: "night-actions", round: 1, deadline: 1, role, teammates: members.slice(1).map(at), candidates: houses,
      teamSelections: members.map((n, i) => ({ player: at(n), targetPlayerId: targets[i] ? at(targets[i]).id : null, confirmed: false })),
      ownSelection: targets[0] ? at(targets[0]).id : null, confirmed: false,
    };
    return nightWords(game, { houses, chosenPlayerId: chosen ? at(chosen).id : null });
  };

  it("sums a team up in two lines that tell who is on it and whether it agrees", async () => {
    expect((await words([2, 5, 9], [null, null, null])).lines).toEqual(["Dit hold: hus 2, 5, 9", "Vælg alle det samme hus."]);
    expect((await words([2, 5, 9], [null, 4, 4])).lines[1]).toBe("2 af 3 har valgt hus 4.");
    expect((await words([2, 5, 9], [4, 7, 7])).lines[1]).toBe("Uenige: hus 7, 4");
    expect((await words([2, 5, 9], [4, 4, 4])).lines[1]).toBe("Enige: alle 3 på hus 4.");
    expect(await words([2, 5, 9], [null, 4, 4], 5)).toEqual({ title: "Morder: hus 5 tæller ikke", lines: ["Dit hold: hus 2, 5, 9", "2 af 3 har valgt hus 4."] });
  });

  it("stays as short as a Civilian's slot for the largest teams and the longest names", async () => {
    const { nightWords } = await import("./NightSlot");
    const odd = [1, 3, 5, 7, 9, 11, 13, 15];
    const all = Array.from({ length: 14 }, (_, i) => i + 1);
    const cases = [
      nightWords({ phase: "night-actions", round: 1, deadline: 1, role: "civilian" }, { houses, chosenPlayerId: "p1" }),
      await words(odd, [2, 4, 6, 8, 10, 12, 14, 16]), await words(odd, odd.map(() => 16)), await words(odd, [null, ...odd.slice(1).map(() => 16)], 15),
      await words(all, all.map((n) => 17 - n), 16, "doctor"), await words([14], [16]), await words([14], [null], 13),
    ];
    for (const { title, lines } of cases) {
      expect(title.length).toBeLessThanOrEqual(26);
      expect(lines).toHaveLength(2);
      // 39 characters of mostly digits measure about 241 of the 267 pixels a 320 pixel phone has.
      for (const line of lines) expect(line.length).toBeLessThanOrEqual(39);
      expect(title + lines.join()).not.toContain("Langnavn");
    }
    expect(cases[4]!.lines[0]).toBe("Dit hold: hus 1–14");
  });
});

/** What a person looking at the phone can read. */
const visibleText = (markup: string) => markup.replace(/<[^>]*>/g, "|");
// Vitest empties imported stylesheets, so the file itself is read.
const readStyles = async () => {
  const fs = await vi.importActual<{ readFileSync: (path: URL, encoding: string) => string }>("node:fs");
  return fs.readFileSync(new URL("./styles.css", import.meta.url), "utf8");
};

describe("the choice list", () => {
  const ada = { id: "p1", displayName: "Ada", photoVersion: null };
  const twins = ["09", "10"].map((end, i) => ({ id: `p${i + 2}`, displayName: `Prøvespiller Langnavn ${end}`, photoVersion: i ? 3 : null }));
  const render = async (props: { saved?: string; pending?: string; confirmed?: boolean }, kind: "vote" | "night" = "vote") => {
    await loadApp();
    const { ChoiceList } = await import("./ChoiceList");
    return renderToStaticMarkup(
      <ChoiceList kind={kind} candidates={[ada, ...twins]} selfId="p1" roomCode="ABCD" saved={props.saved ?? null} pending={props.pending ?? null}
        confirmed={props.confirmed ?? false} label="Hvem skal ud?" onSelect={() => {}} onConfirm={() => {}} />,
    );
  };

  it("shows whole names, the room photo or an initial, and nothing chosen", async () => {
    const markup = await render({});
    for (const { displayName } of twins) expect(markup).toContain(displayName);
    expect(markup).toContain("Ada (dig)");
    expect(markup.match(/data-photo="image"/g)).toHaveLength(1);
    expect(markup).toContain('data-receipt="none"');
    expect(markup).toContain("Du har ikke stemt");
    expect(markup).not.toMatch(/Lås stemme|aria-pressed="true"/);
  });

  it("says saved only for what the server has acknowledged", async () => {
    const first = await render({ pending: "p2" });
    expect(first).toContain("Gemmer …");
    expect(first).not.toMatch(/data-receipt="saved"|Stemme gemt|aria-pressed="true"/);
    const change = await render({ saved: "p2", pending: "p3" });
    expect(change).toContain("Gemmer …");
    expect(change).toContain('data-saved-id="p2"');
    expect(change).not.toMatch(/data-receipt="saved"|Stemme gemt|Lås stemme/);
  });

  it("lets a saved vote be locked, without filler about the deadline", async () => {
    const saved = await render({ saved: "p2" });
    expect(saved).toContain('data-receipt="saved"');
    expect(saved).toContain("Stemme gemt");
    expect(saved).toContain("Tryk på et andet navn for at skifte.");
    expect(saved).toContain("Lås stemme");
    expect(saved).not.toContain("disabled");
    const locked = await render({ saved: "p2", confirmed: true });
    expect(locked).toContain("Stemme låst");
    expect(locked).not.toMatch(/Låst\.|for at skifte/);
    expect(saved + locked).not.toContain("tiden er gået");
    expect(locked.match(/<button[^>]* disabled=""/g)).toHaveLength(3);
    expect(locked).not.toContain("Lås stemme");
  });

  it("never shows whom the vote is for, while only the owner's screen reader is told", async () => {
    const rows = (markup: string) => markup.slice(0, markup.indexOf('<div class="receipt"'));
    const unmarked = (markup: string) => rows(markup).replace(/ (aria-pressed="(true|false)"|disabled="")/g, "");
    const empty = await render({});
    const steps = [{ pending: "p2" }, { saved: "p2" }, { saved: "p2", pending: "p3" }, { saved: "p3" }, { saved: "p3", confirmed: true }];
    for (const step of steps) {
      const markup = await render(step);
      // Apart from the state for assistive technology, every row is the row of an empty ballot.
      expect(unmarked(markup)).toBe(unmarked(empty));
      expect(visibleText(markup.slice(rows(markup).length))).not.toMatch(/Ada|Langnavn/);
      const pressed = [...markup.matchAll(/aria-pressed="true"[^>]*data-candidate-id="(\w+)"/g)].map((match) => match[1]);
      expect(pressed).toEqual(step.saved ? [step.saved] : []);
    }
    // So no style outside the Nattevagt may depend on that state. The ink is only drawn there.
    const pressedRules = (await readStyles()).split(/\r?\n/).filter((line) => line.includes(".choice") && line.includes("aria-pressed") && !line.startsWith("[data-night] "));
    expect(pressedRules).toEqual(['.choice[aria-pressed="true"] .choice-mark path {']);
    expect(empty).not.toContain("choice-mark");
  });

  it("still names and marks the Nattevagt's own choice", async () => {
    const change = await render({ saved: "p2", pending: "p3" }, "night");
    expect(change).toContain("Dit valg: Prøvespiller Langnavn 09");
    expect(change).toContain("Skifter til Prøvespiller Langnavn 10 …");
    expect(change).toMatch(/data-candidate-id="p3" data-pending="true"/);
    expect(change).toMatch(/aria-pressed="true"[^>]*data-candidate-id="p2"/);
    expect(change.match(/class="choice-mark"/g)).toHaveLength(3);
    expect(await render({ pending: "p3" }, "night")).toContain("Sender Prøvespiller Langnavn 10 …");
    expect(await render({ saved: "p2" }, "night")).toContain("Tryk på et andet hus for at skifte.");
    expect(await readStyles()).toMatch(/\[data-night\] \.choice\[aria-pressed="true"\] \{\s*background: #34364f;\s*font-weight: 800;/);
  });
});

describe("the figure picker", () => {
  it("shows every colour with a name, marks the choice without relying on colour, and says when it is saving", async () => {
    await loadApp();
    const { AppearancePicker } = await import("./AppearancePicker");
    const render = (pending: { figure: number; colour: "red" } | null) => renderToStaticMarkup(
      <AppearancePicker saved={{ figure: 2, colour: null }} pending={pending} locked={false} onChange={() => {}} />,
    );
    const saved = render(null);
    expect(saved.match(/class="swatch"/g)).toHaveLength(8);
    expect(saved).toContain("Figur 3 af 16, Eget tøj");
    expect(saved.match(/<svg/g)).toHaveLength(1);
    expect(saved).not.toContain("Gemmer");
    expect(render({ figure: 2, colour: "red" })).toMatch(/aria-label="Rød" aria-pressed="true".*Gemmer/);
  });
});
