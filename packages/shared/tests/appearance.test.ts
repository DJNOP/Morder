import { describe, expect, it } from "vitest";
import { CLOTHING_COLOURS, FIGURE_COUNT, LOOKS, isSetAppearanceRequest, lookOf, type PlayerAppearance } from "../src/index.js";

const accepts = (appearance: unknown) => isSetAppearanceRequest({ appearance });

describe("the look of a resident", () => {
  it("starts every seat as somebody else, with every choice in use", () => {
    const looks = Array.from({ length: FIGURE_COUNT }, (_, figure) => lookOf({ figure, colour: null }));
    expect(looks).toHaveLength(16);
    // Even the outline and the colour block alone tell all sixteen apart.
    expect(new Set(looks.map(({ body, outfit, colour }) => [body, outfit, colour].join())).size).toBe(16);
    for (const part of ["body", "outfit"] as const) expect(new Set(looks.map((look) => look[part]))).toEqual(new Set(LOOKS[part]));
    expect(new Set(looks.map(({ colour }) => colour)).size).toBe(Object.keys(CLOTHING_COLOURS).length);
    expect(looks.filter(({ outfit }) => outfit === "apron").length).toBeLessThan(5);
  });

  it("changes one part and leaves the other four", () => {
    const own: PlayerAppearance = { figure: 5, colour: null }, before = lookOf(own);
    const picks = { ...LOOKS, colour: Object.keys(CLOTHING_COLOURS) };
    for (const [part, values] of Object.entries(picks)) for (const pick of values) {
      expect(lookOf({ ...own, [part]: pick } as PlayerAppearance)).toEqual({ ...before, [part]: pick });
      expect(accepts({ ...own, [part]: pick })).toBe(true);
    }
  });

  it("takes an old choice of figure and colour as it was", () => {
    expect(accepts({ figure: 9, colour: "teal" })).toBe(true);
    expect(lookOf({ figure: 9, colour: "teal" })).toEqual({ ...lookOf({ figure: 9, colour: null }), colour: "teal" });
  });

  it.each([
    ["a part of the wrong kind", { body: "apron" }], ["half a pair", { face: "round" }], ["a pair that is not offered", { face: "round-copper" }],
    ["a number", { hair: 1 }], ["a list", { body: ["round"] }], ["null", { outfit: null }], ["an inherited name", { outfit: "toString" }],
    ["an unknown part", { role: "killer" }], ["an inherited part", { constructor: "round" }], ["an unknown colour", { colour: "white" }],
    ["one bad part among good ones", { body: "slim", face: "round-dark", hair: "bald-dark" }], ["a figure outside the sixteen", { figure: 16 }],
  ])("refuses %s", (_, wrong) => {
    expect(accepts({ figure: 1, colour: null, ...wrong })).toBe(false);
  });

  it("refuses a look without a figure or a colour, and anything beside the look", () => {
    for (const wrong of [null, [], "slim", {}, { figure: 1 }, { colour: null }, { body: "slim" }]) expect(accepts(wrong)).toBe(false);
    expect(accepts(JSON.parse('{"figure":1,"colour":null,"__proto__":{"body":"slim"}}'))).toBe(false);
    expect(isSetAppearanceRequest({ appearance: { figure: 1, colour: null }, playerId: "player-2" })).toBe(false);
  });
});
