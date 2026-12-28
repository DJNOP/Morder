import type { NightWatchProjection, PlayerGameProjection } from "@morder/shared";

export const roleLabel = { civilian: "Borger", murderer: "Morder", doctor: "Læge", sheriff: "Sherif" } as const;
const task = { civilian: "hold øje", murderer: "vælg et offer", doctor: "beskyt et hus", sheriff: "undersøg et hus" } as const;

/** The private slot at night. Its size and tone are fixed and it never scrolls, so its shape says nothing about the role. */
export const NightSlot = ({ label, title, lines }: { label: string; title: string; lines: string[] }) => (
  <div className="night-slot"><span>{label}</span><strong>{title}</strong>{lines.map((line) => <p key={line}>{line}</p>)}</div>
);

/** 2, 5, 9–12: three or more neighbours become one range. */
const numbers = (list: number[]) => {
  const sorted = [...list].sort((a, b) => a - b);
  const runs: number[][] = [];
  for (const n of sorted) { const last = runs.at(-1); if (last?.at(-1) === n - 1) last.push(n); else runs.push([n]); }
  return runs.map((run) => (run.length > 2 ? `${run[0]}–${run.at(-1)}` : run.join(", "))).join(", ");
};

/**
 * One title and always two short lines, for every role. Houses are named by their number in the list below,
 * so neither long names nor a large team can make one role's slot longer than the others.
 */
export const nightWords = (game: Extract<PlayerGameProjection, { phase: "night-actions" }>, watch: NightWatchProjection): { title: string; lines: [string, string] } => {
  const numberOf = (id: string) => watch.houses.find((house) => house.id === id)?.number ?? 0;
  const role = roleLabel[game.role];
  const title = `${role}: ${task[game.role]}`;
  if (game.role === "civilian") return { title, lines: ["Du vælger alene.", "Valget har ingen virkning."] };
  const wasted = watch.chosenPlayerId !== null && game.ownSelection === null;
  const heading = wasted ? `${role}: hus ${numberOf(watch.chosenPlayerId!)} tæller ikke` : title;
  if (!game.teammates.length) {
    return { title: heading, lines: ["Du vælger alene.", game.ownSelection ? `Du har valgt hus ${numberOf(game.ownSelection)}.` : wasted ? "Vælg et andet hus." : "Du har ikke valgt endnu."] };
  }
  const team = game.teamSelections;
  const votes = new Map<number, number>();
  for (const { targetPlayerId } of team) if (targetPlayerId) votes.set(numberOf(targetPlayerId), (votes.get(numberOf(targetPlayerId)) ?? 0) + 1);
  // The most chosen house first, then the lowest number: everybody on the team reads the same order.
  const houses = [...votes].sort(([a, m], [b, n]) => n - m || a - b).map(([house]) => house);
  const count = votes.get(houses[0]!) ?? 0;
  const agreement = houses.length === 0 ? "Vælg alle det samme hus."
    : houses.length > 1 ? `Uenige: hus ${houses.slice(0, 4).join(", ")}${houses.length > 4 ? " m.fl." : ""}`
    : count === team.length ? `Enige: alle ${count} på hus ${houses[0]}.`
    : `${count} af ${team.length} har valgt hus ${houses[0]}.`;
  return { title: heading, lines: [`Dit hold: hus ${numbers(team.map(({ player }) => numberOf(player.id)))}`, agreement] };
};
