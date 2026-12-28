import { buildPlayerPhotoUrl, type PublicPlayerIdentity } from "@morder/shared";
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
  candidates: PublicPlayerIdentity[];
  selfId: string;
  roomCode: string;
  /** What the server has acknowledged. Only this is ever called saved. */
  saved: string | null;
  /** What this phone has just sent and not yet heard back about. */
  pending: string | null;
  confirmed: boolean;
  labelledBy: string;
  onSelect: (id: string) => void;
  onConfirm: () => void;
}

/** One paper list with a fixed receipt. Locking is a choice: a saved selection counts either way. */
export const ChoiceList = ({ kind, candidates, selfId, roomCode, saved, pending, confirmed, labelledBy, onSelect, onConfirm }: ChoiceListProps) => {
  const nameOf = (id: string) => {
    const name = candidates.find((candidate) => candidate.id === id)?.displayName ?? "";
    return id === selfId ? `${name} (dig)` : name;
  };
  const vote = kind === "vote";
  const receipt: Receipt = pending ? "pending" : confirmed ? "locked" : saved ? "saved" : "none";
  const title = saved ? `${vote ? "Din stemme" : "Dit valg"}: ${nameOf(saved)}` : vote ? "Du har ikke stemt" : "Du har ikke valgt";
  const detail = {
    none: "Tryk på et navn.",
    pending: `${saved ? "Skifter til" : "Sender"} ${pending ? nameOf(pending) : ""} …`,
    saved: "Gemt. Tæller, når tiden er gået.",
    locked: "Låst. Tæller, når tiden er gået.",
  }[receipt];
  return (
    <>
      <div className="choice-list" role="group" aria-labelledby={labelledBy}>
        {candidates.map((candidate) => (
          <button type="button" key={candidate.id} className="choice" aria-pressed={saved === candidate.id} disabled={confirmed}
            data-candidate-id={candidate.id} data-pending={pending === candidate.id || undefined} onClick={() => onSelect(candidate.id)}>
            <Portrait player={candidate} roomCode={roomCode} />
            <span className="choice-name">{nameOf(candidate.id)}</span>
            <span className="choice-mark" aria-hidden="true"><svg width="24" height="24" viewBox="0 0 24 24"><path d="M4 5 20 19M19 4 5 20" /></svg></span>
          </button>
        ))}
      </div>
      <div className="receipt" data-receipt={receipt} data-saved-id={saved ?? undefined}>
        <p role="status"><strong>{title}</strong><span>{detail}</span></p>
        {receipt === "saved" ? <button type="button" onClick={onConfirm}>{vote ? "Lås stemme" : "Lås valg"}</button> : null}
      </div>
    </>
  );
};
