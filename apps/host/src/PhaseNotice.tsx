import type { GameRole, PublicLobbyProjection, PublicPlayerIdentity } from "@morder/shared";
import { clockText } from "./PhaseSettings";
import { PlayerPortrait } from "./PlayerPortrait";

export const roleNames: Record<GameRole, string> = { civilian: "Borger", murderer: "Morder", doctor: "Læge", sheriff: "Sherif" };

/** One title and at most one line. Phones use the same titles for the same moment. */
export const noticeFor = (game: NonNullable<PublicLobbyProjection["game"]>): { moment: string; title: string; line: string; person?: PublicPlayerIdentity } => {
  switch (game.phase) {
    case "night-actions":
    case "night-result": return { moment: "Nat", title: "Byen sover", line: "Se på telefonen." };
    case "morning": return game.outcome.kind === "eliminated"
      ? { moment: "Morgen", title: `${game.outcome.player.displayName} er død`, line: "", person: game.outcome.player }
      : { moment: "Morgen", title: "Ingen døde i nat", line: "" };
    case "discussion": return { moment: "Dag", title: "Tal sammen", line: "Læg telefonen fra dig." };
    case "voting": return { moment: "Afstemning", title: "Stem på din telefon", line: "" };
    case "vote-result": return game.outcome.kind === "eliminated"
      ? { moment: "Resultat", title: `${game.outcome.player.displayName} er stemt ud`, line: "", person: game.outcome.player }
      : { moment: "Resultat", title: game.outcome.kind === "tie" ? "Stemmerne stod lige" : "Ingen stemte", line: "Ingen er stemt ud." };
    case "result": return { moment: "Slut", title: game.winner === "murderers" ? "Morderne vinder" : "Byen vinder", line: "Se rollerne ved navnene." };
  }
};

export interface PhaseNoticeProps { lobby: PublicLobbyProjection; countdown: number | null; busy: boolean; error: string; onStartVoting: () => void }
export const PhaseNotice = ({ lobby, countdown, busy, error, onStartVoting }: PhaseNoticeProps) => {
  const game = lobby.game!;
  const { moment, title, line, person } = noticeFor(game);
  return (
    <section className="notice" data-phase={game.phase} data-focus={person ? "person" : "text"}>
      <p className="notice-round">Runde {game.round} · {moment}</p>
      {person ? <div className="notice-photo"><PlayerPortrait player={person} roomCode={lobby.roomCode} /></div> : null}
      <div className="notice-text"><h1 role="status">{title}</h1>{line ? <p>{line}</p> : null}</div>
      {(game.phase === "voting" || game.phase === "discussion") && countdown != null ? <div className="notice-time" role="timer" aria-label={`${countdown} sekunder tilbage`}>{clockText(countdown)}</div> : null}
      {game.phase === "discussion" ? <button type="button" onClick={onStartVoting} disabled={busy}>Start afstemning</button> : null}
      {error ? <p className="error" role="alert">{error}</p> : null}
    </section>
  );
};
