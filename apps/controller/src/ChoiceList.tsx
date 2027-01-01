import { buildPlayerPhotoUrl, type NightWatchHouse, type PublicPlayerIdentity } from "@morder/shared";
import { useState } from "react";
import { serverUrl } from "./socket";

export const Portrait = ({ player, roomCode }: { player: PublicPlayerIdentity; roomCode: string }) => {
  const url = player.photoVersion == null ? null : buildPlayerPhotoUrl(serverUrl, roomCode, player.id, player.photoVersion);
  const [failed, setFailed] = useState<string | null>(null);
  return (
    <span className="portrait" aria-hidden="true">
      {url && url !== failed
        ? <img src={url} alt="" data-photo="image" onError={() => setFailed(url)} />
        : <span data-photo="initial">{[...player.displayName][0]!.toUpperCase()}</span>}
    </span>
  );
};

export type Receipt = "none" | "pending" | "saved" | "locked";
export interface ChoiceListProps {
  kind: "vote" | "night";
  candidates: (PublicPlayerIdentity | NightWatchHouse)[];
  selfId: string;
  roomCode: string;
  /** What the server has acknowledged. Only this is ever called saved. */
  saved: string | null;
  /** What this phone has just sent and not yet heard back about. */
  pending: string | null;
  confirmed: boolean;
  /** What the list asks. It stays the name of the list for a screen reader when the heading moves on. */
  label: string;
  onSelect: (id: string) => void;
  onConfirm: () => void;
}

/**
 * One list with a fixed receipt. A saved choice always counts. A vote may also be locked, and
 * is never named or marked on the screen: only `aria-pressed` tells its owner which it is.
 * The Nattevagt takes one tap, shows its choice, and looks the same for every role.
 */
export const ChoiceList = ({ kind, candidates, selfId, roomCode, saved, pending, confirmed, label, onSelect, onConfirm }: ChoiceListProps) => {
  const nameOf = (id: string) => {
    const name = candidates.find((candidate) => candidate.id === id)?.displayName ?? "";
    return id === selfId ? `${name} (dig)` : name;
  };
  const vote = kind === "vote";
  const receipt: Receipt = pending ? "pending" : confirmed ? "locked" : saved ? "saved" : "none";
  const [title, detail] = vote ? {
    none: ["Du har ikke stemt", "Tryk på et navn."],
    pending: ["Gemmer …"],
    saved: ["Stemme gemt", "Tryk på et andet navn for at skifte."],
    locked: ["Stemme låst"],
  }[receipt] : [
    saved ? `Dit valg: ${nameOf(saved)}` : "Du har ikke valgt",
    pending ? `${saved ? "Skifter til" : "Sender"} ${nameOf(pending)} …` : saved ? "Tryk på et andet hus for at skifte." : "Tryk på et hus.",
  ];
  return (
    <>
      <div className="choice-list" role="group" aria-label={label}>
        {candidates.map((candidate) => (
          <button type="button" key={candidate.id} className="choice" aria-pressed={saved === candidate.id} disabled={confirmed}
            data-candidate-id={candidate.id} data-pending={(!vote && pending === candidate.id) || undefined} onClick={() => onSelect(candidate.id)}>
            <Portrait player={candidate} roomCode={roomCode} />
            <span className="choice-name">{"number" in candidate ? <small>Hus {candidate.number} </small> : null}{nameOf(candidate.id)}</span>
            {vote ? null : <span className="choice-mark" aria-hidden="true"><svg width="24" height="24" viewBox="0 0 24 24"><path d="M4 5 20 19M19 4 5 20" /></svg></span>}
          </button>
        ))}
      </div>
      <div className="receipt" data-receipt={receipt} data-saved-id={saved ?? undefined}>
        <p role="status"><strong>{title}</strong>{detail ? <span>{detail}</span> : null}</p>
        {vote && receipt === "saved" ? <button type="button" onClick={onConfirm}>Lås stemme</button> : null}
      </div>
    </>
  );
};
