import { useEffect, useReducer, useRef, useState, type ChangeEvent, type FormEvent } from "react";
import {
  DISPLAY_NAME_MAX_LENGTH,
  PLAYER_CONFIRM_SELECTION_EVENT,
  PLAYER_JOIN_ROOM_EVENT,
  PLAYER_PHOTO_CONTENT_TYPE,
  PLAYER_PHOTO_UPLOAD_EVENT,
  PLAYER_RECONNECT_EVENT,
  PLAYER_ROOM_CLOSED_EVENT,
  PLAYER_SELECT_TARGET_EVENT,
  PLAYER_STATE_EVENT,
  buildPlayerPhotoUrl,
  normalizeRoomCode,
  parseRoomQuery,
  removeRoomQueryFromUrl,
  type GameCommandErrorCode,
  type PlayerGameCommandResult,
  type PlayerSession,
  type PrivatePlayerState,
  type PublicGamePhase,
  type PublicOutcome,
  type RoomClosedNotice,
} from "@morder/shared";
import { ChoiceList, Portrait } from "./ChoiceList";
import { preparePlayerPhoto } from "./photo-processing";
import { clearStoredSession, readStoredSession, sessionToResume, storeSession, type StoredPlayerSession } from "./session-storage";
import { playerSocket, serverUrl } from "./socket";

type ConnectionState = "connecting" | "connected" | "disconnected" | "error";
const INVALID_ROOM_LINK_MESSAGE = "This join link contains an invalid room code. Enter the code shown on the host.";
const roleLabel = { civilian: "Borger", murderer: "Morder", doctor: "Læge", sheriff: "Sherif" } as const;
const nightTask = { murderer: "Vælg et offer", doctor: "Vælg en, du vil beskytte", sheriff: "Vælg en, du vil undersøge" } as const;
// The same moment names and titles as the shared screen.
const momentLabel: Record<PublicGamePhase, string> = {
  "night-actions": "Nat", "night-result": "Nat", morning: "Morgen", discussion: "Dag", voting: "Afstemning", "vote-result": "Resultat", result: "Slut",
};
const commandError: Partial<Record<GameCommandErrorCode, string>> = {
  selection_confirmed: "Valget er låst og kan ikke skiftes.",
  invalid_phase: "Tiden er gået.",
  player_eliminated: "Du er ude af spillet.",
  invalid_target: "Den person kan ikke vælges.",
  selection_required: "Vælg en person først.",
};

const clearConsumedRoomQuery = () => {
  const nextUrl = removeRoomQueryFromUrl(window.location.href);
  const currentUrl = `${window.location.pathname}${window.location.search}${window.location.hash}`;
  if (nextUrl !== currentUrl) window.history.replaceState(window.history.state, "", nextUrl);
};

const useCountdown = (deadline?: number) => {
  const [, refresh] = useReducer((count: number) => count + 1, 0);
  useEffect(() => {
    if (deadline == null) return;
    const interval = window.setInterval(refresh, 250);
    const expiry = window.setTimeout(refresh, Math.max(0, deadline - Date.now()));
    // Timers are throttled or frozen in the background.
    document.addEventListener("visibilitychange", refresh);
    window.addEventListener("pageshow", refresh);
    return () => {
      window.clearInterval(interval); window.clearTimeout(expiry);
      document.removeEventListener("visibilitychange", refresh);
      window.removeEventListener("pageshow", refresh);
    };
  }, [deadline]);
  // Read the clock on every render, so a view that opens late is already expired. Zero means expired.
  return deadline == null ? null : Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
};

const outcomeTitle = (outcome: PublicOutcome, morning: boolean) => {
  if (outcome.kind === "eliminated") return `${outcome.player.displayName} er ${morning ? "død" : "stemt ud"}`;
  if (outcome.kind === "tie") return "Stemmerne stod lige";
  if (outcome.kind === "no-votes") return "Ingen stemte";
  return "Ingen døde i nat";
};

export const GameScreen = ({ session, isLive, onState }: { session: PlayerSession; isLive: () => boolean; onState: (state: PrivatePlayerState) => void }) => {
  const game = session.game!;
  const deadline = "deadline" in game ? game.deadline : undefined;
  const countdown = useCountdown(deadline);
  // Once expired, stay expired: turning the phone clock back must not bring a night view back.
  // This component is keyed by round and phase, so the next view starts fresh.
  const [expired, setExpired] = useState(countdown === 0);
  if (countdown === 0 && !expired) setExpired(true);
  const [error, setError] = useState("");
  // Sent, but not acknowledged yet. The receipt keeps showing what the server last confirmed.
  const [pending, setPending] = useState<string | null>(null);
  const lastSent = useRef(0);
  const interactive = game.phase === "night-actions" && game.role !== "civilian" || game.phase === "voting";
  const candidates = interactive ? game.candidates : [];
  const ownSelection = interactive ? game.ownSelection : null;
  const confirmed = interactive ? game.confirmed : false;

  // Socket.IO queues commands while offline, so nothing may be sent unless this view is still live.
  const canAct = () => {
    if (!isLive()) return false;
    // Only private night views close by the phone's clock. The server alone closes voting.
    const closed = game.phase === "night-actions" && Date.now() >= game.deadline;
    setError(closed ? "Tiden er gået." : "");
    return !closed;
  };
  const onResult = () => {
    const socketId = playerSocket.id;
    return (result: PlayerGameCommandResult) => {
      if (playerSocket.id !== socketId) return;
      if (result.ok) onState(result.playerState);
      else setError(commandError[result.error.code] ?? result.error.message);
    };
  };
  const select = (targetPlayerId: string) => {
    if (targetPlayerId === (pending ?? ownSelection) || !canAct()) return;
    const sent = ++lastSent.current;
    const finish = onResult();
    setPending(targetPlayerId);
    playerSocket.emit(PLAYER_SELECT_TARGET_EVENT, { targetPlayerId }, (result) => {
      if (sent === lastSent.current) setPending(null);
      finish(result);
    });
  };
  const confirm = () => {
    if (canAct()) playerSocket.emit(PLAYER_CONFIRM_SELECTION_EVENT, onResult());
  };

  const moment = momentLabel[game.phase === "eliminated" ? game.publicPhase : game.phase];
  const heading = <p className="section-label">Runde {game.round} · {moment}</p>;
  const calm = (title: string, line: string, person?: PublicOutcome & { kind: "eliminated" }) => (
    <section className="game-screen calm" data-phase={game.phase}>
      {heading}
      {person ? <Portrait player={person.player} roomCode={session.roomCode} /> : null}
      <h1>{title}</h1>
      {line ? <p>{line}</p> : null}
    </section>
  );
  const list = (kind: "vote" | "night") => (
    <ChoiceList kind={kind} candidates={candidates} selfId={session.self.id} roomCode={session.roomCode} saved={ownSelection} pending={pending}
      confirmed={confirmed} labelledBy="question" onSelect={select} onConfirm={confirm} />
  );
  const question = (title: string) => (
    <div className="question"><h1 id="question">{title}</h1><div className="phone-time" role="timer">{countdown} sek.</div></div>
  );

  if (game.phase === "eliminated") return calm("Du er ude", "Følg med på fællesskærmen.");
  if (game.phase === "result") return calm(game.winner === "murderers" ? "Morderne vinder" : "Byen vinder", "Se rollerne på fællesskærmen.");
  if (game.phase === "night-actions" && !expired) {
    const role = <div className="private-panel"><span>Din rolle</span><strong>{roleLabel[game.role]}</strong></div>;
    if (game.role === "civilian") {
      return <section className="game-screen calm" data-phase={game.phase}>{heading}{question("Byen sover")}{role}<p>Vent på morgenen. Hold telefonen for dig selv.</p></section>;
    }
    const nameOf = (id: string) => id === session.self.id ? session.self.displayName : candidates.find((candidate) => candidate.id === id)?.displayName ?? "valgt";
    return (
      <section className="game-screen" data-phase={game.phase}>
        {heading}{question(nightTask[game.role])}{role}
        {game.teammates.length ? (
          <div className="team-selections">
            <strong>Dit hold skal vælge den samme</strong>
            {game.teamSelections.filter(({ player }) => player.id !== session.self.id).map((selection) => <p key={selection.player.id}>{selection.player.displayName}: {selection.targetPlayerId ? nameOf(selection.targetPlayerId) : "har ikke valgt"}{selection.confirmed ? " · låst" : ""}</p>)}
          </div>
        ) : null}
        {error ? <p className="error" role="alert">{error}</p> : null}
        {list("night")}
      </section>
    );
  }
  // An expired night view falls back to the neutral text, even if the next state is late.
  if (game.phase === "night-actions" || game.phase === "night-result") {
    return !expired && "investigation" in game
      ? <section className="game-screen calm" data-phase={game.phase}>{heading}<h1>Byen sover</h1><div className="private-panel"><span>Kun du kan se dette</span><strong>{game.investigation.player.displayName} er {roleLabel[game.investigation.role]}</strong></div></section>
      : calm("Byen sover", "Vent på morgenen. Hold telefonen for dig selv.");
  }
  if (game.phase === "voting") {
    return <section className="game-screen" data-phase={game.phase}>{heading}{question("Hvem skal ud?")}{error ? <p className="error" role="alert">{error}</p> : null}{list("vote")}</section>;
  }
  if (game.phase === "discussion") return calm("Tal sammen", "Læg telefonen fra dig.");
  return calm(
    outcomeTitle(game.outcome, game.phase === "morning"),
    game.outcome.kind === "tie" || game.outcome.kind === "no-votes" ? "Ingen er stemt ud." : "",
    game.outcome.kind === "eliminated" ? game.outcome : undefined,
  );
};

export const App = () => {
  const [initialRoomQuery] = useState(() => parseRoomQuery(window.location.search));
  const [initialIdentity] = useState(() => sessionToResume(initialRoomQuery, readStoredSession()));
  const [connectionState, setConnectionState] = useState<ConnectionState>("connecting");
  const [connectionMessage, setConnectionMessage] = useState("Connecting to the room server…");
  const [session, setSession] = useState<PlayerSession>();
  const [roomCode, setRoomCode] = useState(() => initialRoomQuery.status === "valid" ? initialRoomQuery.roomCode : "");
  const [displayName, setDisplayName] = useState("");
  const [joinError, setJoinError] = useState(() => initialRoomQuery.status === "invalid" ? INVALID_ROOM_LINK_MESSAGE : "");
  const [isJoining, setIsJoining] = useState(false);
  // The phone has a place in a room, but no view authorised over the current connection.
  const [isRestoring, setIsRestoring] = useState(initialIdentity !== null);
  const [preparedPhoto, setPreparedPhoto] = useState<Blob>();
  const [previewUrl, setPreviewUrl] = useState("");
  const [photoError, setPhotoError] = useState("");
  const [photoStatus, setPhotoStatus] = useState("");
  const [isPreparingPhoto, setIsPreparingPhoto] = useState(false);
  const [isUploadingPhoto, setIsUploadingPhoto] = useState(false);
  const identityRef = useRef<StoredPlayerSession | null>(initialIdentity);
  const sessionSocketRef = useRef<string | undefined>(undefined);
  const sessionRef = useRef<PlayerSession | undefined>(undefined);
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const galleryInputRef = useRef<HTMLInputElement>(null);

  // A view may be shown or acted on only over the connection that authorised it.
  const isLive = () => playerSocket.connected && playerSocket.id === sessionSocketRef.current;

  const applyState = (state: PrivatePlayerState) => {
    const current = sessionRef.current;
    if (!isLive() || !current || current.roomCode !== state.roomCode || current.self.id !== state.self.id) return;
    const next = { ...state, reconnectToken: current.reconnectToken };
    sessionRef.current = next;
    setSession(next);
  };
  const enterSession = (next: PlayerSession) => {
    identityRef.current = { roomCode: next.roomCode, reconnectToken: next.reconnectToken };
    sessionSocketRef.current = playerSocket.id;
    sessionRef.current = next;
    setSession(next); setIsRestoring(false); setJoinError(""); setConnectionMessage("Connected to room");
    clearConsumedRoomQuery();
  };
  const leaveSession = (identity: StoredPlayerSession, reason: string, message: string) => {
    clearStoredSession(identity);
    identityRef.current = null; sessionSocketRef.current = undefined; sessionRef.current = undefined;
    setSession(undefined); setIsRestoring(false); setPreparedPhoto(undefined);
    setRoomCode(identity.roomCode); setJoinError(reason); setConnectionMessage(message);
  };

  useEffect(() => {
    if (!preparedPhoto) { setPreviewUrl(""); return; }
    const url = URL.createObjectURL(preparedPhoto);
    setPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [preparedPhoto]);

  useEffect(() => {
    let pausedOffline = false;
    const restoreSession = () => {
      const identity = identityRef.current;
      if (!identity) { setConnectionMessage("Connected — enter a room"); return; }
      const socketId = playerSocket.id;
      setConnectionMessage("Connected — restoring your place…");
      playerSocket.emit(PLAYER_RECONNECT_EVENT, { reconnectToken: identity.reconnectToken }, (result) => {
        if (playerSocket.id !== socketId) return;
        // The token is unchanged, so storage is left alone: another tab may have joined since.
        if (result.ok) enterSession(result.session);
        else leaveSession(identity, result.error.message, "Connected — join a room");
      });
    };
    const onConnect = () => { setConnectionState("connected"); restoreSession(); };
    const onDisconnect = (reason: string) => {
      setConnectionState("disconnected");
      // The server disconnects a phone whose place was opened elsewhere. Never take it back automatically.
      setConnectionMessage(reason === "io server disconnect" ? "Disconnected by the room server. Reload to use this page again." : "Connection lost — attempting to reconnect…");
      setIsRestoring(identityRef.current !== null); setIsJoining(false); setIsUploadingPhoto(false);
    };
    const onConnectError = (error: Error) => { setConnectionState("error"); setConnectionMessage(`Server unavailable: ${error.message}`); };
    const onRoomClosed = (notice: RoomClosedNotice) => {
      const identity = identityRef.current;
      if (identity?.roomCode === notice.roomCode) leaveSession(identity, notice.message, "Connected — room closed");
    };
    // The browser can report offline long before the transport notices.
    const onOffline = () => {
      if (!playerSocket.active) return;
      pausedOffline = true;
      playerSocket.disconnect();
    };
    const onOnline = () => {
      if (!pausedOffline) return;
      pausedOffline = false;
      playerSocket.connect();
    };
    playerSocket.on("connect", onConnect); playerSocket.on("disconnect", onDisconnect); playerSocket.on("connect_error", onConnectError); playerSocket.on(PLAYER_STATE_EVENT, applyState); playerSocket.on(PLAYER_ROOM_CLOSED_EVENT, onRoomClosed);
    window.addEventListener("offline", onOffline); window.addEventListener("online", onOnline);
    playerSocket.connect();
    return () => {
      window.removeEventListener("offline", onOffline); window.removeEventListener("online", onOnline);
      playerSocket.off("connect", onConnect); playerSocket.off("disconnect", onDisconnect); playerSocket.off("connect_error", onConnectError); playerSocket.off(PLAYER_STATE_EVENT, applyState); playerSocket.off(PLAYER_ROOM_CLOSED_EVENT, onRoomClosed); playerSocket.disconnect();
    };
  }, []);

  const joinRoom = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!playerSocket.connected || isJoining) return;
    const normalizedCode = normalizeRoomCode(roomCode); setRoomCode(normalizedCode); setJoinError(""); setIsJoining(true);
    const socketId = playerSocket.id;
    playerSocket.emit(PLAYER_JOIN_ROOM_EVENT, { roomCode: normalizedCode, displayName }, (result) => {
      if (playerSocket.id !== socketId) return;
      setIsJoining(false);
      if (result.ok) { enterSession(result.session); storeSession({ roomCode: result.session.roomCode, reconnectToken: result.session.reconnectToken }); }
      else setJoinError(result.error.message);
    });
  };

  const preparePhoto = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]; event.target.value = "";
    if (!file || session?.roomStatus !== "open") return;
    setPhotoError(""); setPhotoStatus(""); setIsPreparingPhoto(true);
    try { const photo = await preparePlayerPhoto(file); setPreparedPhoto(photo); setPhotoStatus("Preview ready — save it when you are happy."); }
    catch (error) { setPreparedPhoto(undefined); setPhotoError(error instanceof Error ? error.message : "The photo could not be prepared."); }
    finally { setIsPreparingPhoto(false); }
  };
  const uploadPhoto = async () => {
    const current = sessionRef.current;
    if (!current || current.roomStatus !== "open" || !preparedPhoto || !isLive() || isUploadingPhoto) return;
    const socketId = playerSocket.id;
    setPhotoError(""); setPhotoStatus(""); setIsUploadingPhoto(true);
    try {
      const data = await preparedPhoto.arrayBuffer();
      if (playerSocket.id !== socketId) return;
      playerSocket.emit(PLAYER_PHOTO_UPLOAD_EVENT, { contentType: PLAYER_PHOTO_CONTENT_TYPE, data }, (result) => {
        if (playerSocket.id !== socketId) return;
        setIsUploadingPhoto(false);
        if (!result.ok) { setPhotoError(result.error.message); return; }
        applyState(result.playerState); setPreparedPhoto(undefined); setPhotoStatus("Photo saved to this temporary room.");
      });
    } catch { setIsUploadingPhoto(false); setPhotoError("The prepared photo could not be read. Choose it again."); }
  };

  const savedPhotoUrl = session?.self.photoVersion == null ? "" : buildPlayerPhotoUrl(serverUrl, session.roomCode, session.self.id, session.self.photoVersion);
  const visiblePhotoUrl = previewUrl || savedPhotoUrl;
  const inGame = Boolean(session?.game);
  const inGameMessage = connectionState === "connected" ? (isRestoring ? "Finder din plads …" : "Forbundet") : connectionMessage.includes("Reload") ? "Åbnet et andet sted. Genindlæs siden." : "Ingen forbindelse. Prøver igen …";
  return (
    <main className={`player-shell${inGame ? " player-shell--game" : ""}`} lang={inGame ? "da" : undefined}>
      <header><p className="eyebrow">Morder</p><div className={`connection connection--${connectionState}`} role="status"><span aria-hidden="true" />{inGame ? inGameMessage : connectionMessage}</div></header>
      {/* Kept mounted during a lobby reconnect: opening the camera can suspend the page and drop the connection. */}
      {session?.roomStatus === "open" ? <><input ref={cameraInputRef} hidden type="file" accept="image/*" capture="user" onChange={(event) => void preparePhoto(event)} /><input ref={galleryInputRef} hidden type="file" accept="image/*" onChange={(event) => void preparePhoto(event)} /></> : null}
      {isRestoring && inGame ? (
        <section className="game-screen calm"><h1>Venter på forbindelse</h1><p>Dit spil er skjult, indtil telefonen er tilbage i rummet.</p></section>
      ) : isRestoring ? (
        <section className="confirmation-card"><p className="section-label">Player connection</p><h1>Waiting for connection</h1><div className="waiting">Your view stays hidden until this phone is back in the room.</div></section>
      ) : !session ? (
        <section className="join-card"><div><p className="section-label">Player connection</p><h1>Join the room</h1><p>Enter the name that should appear on the shared screen.</p></div><form onSubmit={joinRoom}><label>Room code<input name="roomCode" value={roomCode} onChange={(event) => { setRoomCode(event.target.value.toUpperCase().slice(0, 4)); setJoinError(""); }} autoComplete="off" autoCapitalize="characters" spellCheck={false} maxLength={4} placeholder="ABCD" required /></label><label>Display name<input name="displayName" value={displayName} onChange={(event) => setDisplayName(event.target.value)} autoComplete="nickname" maxLength={DISPLAY_NAME_MAX_LENGTH} placeholder="Your name" autoFocus={initialRoomQuery.status === "valid"} required /></label><button type="submit" disabled={connectionState !== "connected" || isJoining}>{isJoining ? "Joining…" : "Join room"}</button></form>{joinError ? <p className="error">{joinError}</p> : null}<p className="privacy-note">This creates a temporary room identity in this browser, not an account.</p></section>
      ) : session.game ? <GameScreen key={`${session.game.round}:${session.game.phase}`} session={session} isLive={isLive} onState={applyState} /> : (
        <section className="confirmation-card"><p className="section-label">Joined room {session.roomCode}</p><h1>{session.self.displayName}</h1><div className="photo-preview">{visiblePhotoUrl ? <img src={visiblePhotoUrl} alt="Your player photo" /> : <span>{session.self.displayName.slice(0, 1).toUpperCase()}</span>}</div>{session.roomStatus === "open" ? <><p>Add a quick photo so everyone can recognize you. It stays only in this room and is optional.</p><div className="photo-actions"><button type="button" onClick={() => cameraInputRef.current?.click()} disabled={connectionState !== "connected" || isPreparingPhoto || isUploadingPhoto}>Take photo</button><button type="button" className="secondary-button" onClick={() => galleryInputRef.current?.click()} disabled={connectionState !== "connected" || isPreparingPhoto || isUploadingPhoto}>Choose photo</button></div>{preparedPhoto ? <button type="button" className="save-photo-button" onClick={() => void uploadPhoto()} disabled={isUploadingPhoto}>{isUploadingPhoto ? "Saving…" : "Save photo"}</button> : null}{isPreparingPhoto ? <p className="photo-status">Preparing photo…</p> : null}{photoStatus ? <p className="photo-status">{photoStatus}</p> : null}{photoError ? <p className="error">{photoError}</p> : null}<div className="waiting">Waiting for the host to lock the roster</div></> : <><p>The roster is locked. Waiting for the host to configure and start the game.</p><div className="waiting waiting--locked">Roster locked · waiting</div></>}</section>
      )}
      {inGame ? null : <footer>Room server: {serverUrl}</footer>}
    </main>
  );
};
