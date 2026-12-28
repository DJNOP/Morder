import { buildPlayerPhotoUrl, type PublicPlayerIdentity } from "@morder/shared";
import { useState } from "react";
import { serverUrl } from "./socket";

/** The player's own room photo, or their initial when there is none or it cannot be shown. */
export const PlayerPortrait = ({ player, roomCode, alt = "" }: { player: PublicPlayerIdentity; roomCode: string; alt?: string }) => {
  const url = player.photoVersion == null ? null : buildPlayerPhotoUrl(serverUrl, roomCode, player.id, player.photoVersion);
  const [failed, setFailed] = useState<string | null>(null);
  return url && url !== failed
    ? <img src={url} alt={alt} data-photo="image" onError={() => setFailed(url)} />
    : <span aria-hidden="true" data-photo="initial">{[...player.displayName][0]!.toUpperCase()}</span>;
};
