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
  type PlayerGameCommandResult,
  type PlayerSession,
  type PrivatePlayerState,
  type PublicOutcome,
  type PublicPlayerIdentity,
  type RoomClosedNotice,
} from "@morder/shared";
import { preparePlayerPhoto } from "./photo-processing";
import { clearStoredSession, readStoredSession, sessionToResume, storeSession, type StoredPlayerSession } from "./session-storage";
import { playerSocket, serverUrl } from "./socket";

type ConnectionState = "connecting" | "connected" | "disconnected" | "error";
const INVALID_ROOM_LINK_MESSAGE = "This join link contains an invalid room code. Enter the code shown on the host.";
const roleLabel = { civilian: "Civilian", murderer: "Murderer", doctor: "Doctor", sheriff: "Sheriff" } as const;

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

const outcomeText = (outcome: PublicOutcome) => {
  if (outcome.kind === "eliminated") return `${outcome.player.displayName} was eliminated.`;
  if (outcome.kind === "tie") return "The vote was tied. Nobody was eliminated.";
  if (outcome.kind === "no-votes") return "No votes were cast. Nobody was eliminated.";
  return "Nobody died.";
};

const PlayerPhoto = ({ player, roomCode }: { player: PublicPlayerIdentity; roomCode: string }) => (
  <div className="target-photo">
    {player.photoVersion == null ? <span>{player.displayName.slice(0, 1).toUpperCase()}</span> : <img src={buildPlayerPhotoUrl(serverUrl, roomCode, player.id, player.photoVersion)} alt="" />}
  </div>
);

export const GameScreen = ({ session, isLive, onState }: { session: PlayerSession; isLive: () => boolean; onState: (state: PrivatePlayerState) => void }) => {
  const game = session.game!;
  const deadline = "deadline" in game ? game.deadline : undefined;
  const countdown = useCountdown(deadline);
  // Once expired, stay expired: turning the phone clock back must not bring a night view back.
  // This component is keyed by round and phase, so the next view starts fresh.
  const [expired, setExpired] = useState(countdown === 0);
  if (countdown === 0 && !expired) setExpired(true);
  const [error, setError] = useState("");
  const interactive = game.phase === "night-actions" && game.role !== "civilian" || game.phase === "voting";
  const candidates = interactive ? game.candidates : [];
  const ownSelection = interactive ? game.ownSelection : null;
  const confirmed = interactive ? game.confirmed : false;

  // Socket.IO queues commands while offline, so nothing may be sent unless this view is still live.
  const canAct = () => {
    if (!isLive()) return false;
    // Only private night views close by the phone's clock. The server alone closes voting.
    const closed = game.phase === "night-actions" && Date.now() >= game.deadline;
    setError(closed ? "Selections are not open in this phase." : "");
    return !closed;
  };
  const onResult = () => {
    const socketId = playerSocket.id;
    return (result: PlayerGameCommandResult) => {
      if (playerSocket.id !== socketId) return;
      if (result.ok) onState(result.playerState);
      else setError(result.error.message);
    };
  };
  const select = (targetPlayerId: string) => {
    if (canAct()) playerSocket.emit(PLAYER_SELECT_TARGET_EVENT, { targetPlayerId }, onResult());
  };
  const confirm = () => {
    if (canAct()) playerSocket.emit(PLAYER_CONFIRM_SELECTION_EVENT, onResult());
  };

  if (game.phase === "eliminated") {
    return <section className="confirmation-card game-card"><p className="section-label">Round {game.round}</p><h1>You are eliminated</h1><p>Follow the game on the shared screen.</p><div className="waiting waiting--locked">No more private actions or team information</div></section>;
  }
  if (game.phase === "result") {
    return <section className="confirmation-card game-card"><p className="section-label">Game finished</p><h1>{game.winner === "murderers" ? "Murderers win" : "Non-Murderers win"}</h1><p>The shared screen shows the final role reveal.</p></section>;
  }
  if (game.phase === "night-actions" && !expired) {
    return (
      <section className="confirmation-card game-card night-card">
        <p className="section-label">Round {game.round}</p><h1>Night</h1><div className="phone-countdown">{countdown}</div>
        <div className="private-panel"><span>Your private role</span><strong>{roleLabel[game.role]}</strong></div>
        {game.role === "civilian" ? <p>The night is in progress. Keep your phone private and wait for morning.</p> : (
          <>
            <p>{game.role === "murderer" ? "Agree on one non-Murderer to kill." : game.role === "doctor" ? "Agree on one living player to protect." : "Agree on one player to investigate."}</p>
            <div className="teammates"><strong>Your living team</strong><p>{game.teammates.length ? game.teammates.map((player) => player.displayName).join(", ") : "You are the only living member."}</p></div>
            <div className="target-grid">{candidates.map((candidate) => <button type="button" key={candidate.id} className={`target-card ${ownSelection === candidate.id ? "target-card--selected" : ""}`} onClick={() => select(candidate.id)} disabled={confirmed}><PlayerPhoto player={candidate} roomCode={session.roomCode} /><span>{candidate.displayName}</span></button>)}</div>
            <div className="team-selections"><strong>Team selections</strong>{game.teamSelections.map((selection) => <p key={selection.player.id}>{selection.player.displayName}: {selection.targetPlayerId ? selection.targetPlayerId === session.self.id ? session.self.displayName : candidates.find((candidate) => candidate.id === selection.targetPlayerId)?.displayName ?? "selected" : "no selection"}{selection.confirmed ? " · confirmed" : ""}</p>)}</div>
            <button type="button" className="save-photo-button" onClick={confirm} disabled={!ownSelection || confirmed}>{confirmed ? "Confirmed" : "Confirm selection"}</button>
          </>
        )}
        {error ? <p className="error">{error}</p> : null}
      </section>
    );
  }
  // An expired night view falls back to the neutral text, even if the next state is late.
  if (game.phase === "night-actions" || game.phase === "night-result") {
    return <section className="confirmation-card game-card night-card"><p className="section-label">Round {game.round}</p><h1>Night</h1><div className="phone-countdown">{expired ? 0 : countdown}</div>{!expired && "investigation" in game ? <div className="private-panel"><span>Private Sheriff result</span><strong>{game.investigation.player.displayName} is a {roleLabel[game.investigation.role]}.</strong></div> : <p>The night is still in progress. Keep your phone private.</p>}</section>;
  }
  if (game.phase === "voting") {
    return <section className="confirmation-card game-card"><p className="section-label">Round {game.round}</p><h1>Voting</h1><div className="phone-countdown">{countdown}</div><p>Select one living player. Your latest choice counts at the deadline even without Confirm.</p><div className="target-grid">{game.candidates.map((candidate) => <button type="button" key={candidate.id} className={`target-card ${game.ownSelection === candidate.id ? "target-card--selected" : ""}`} onClick={() => select(candidate.id)} disabled={game.confirmed}><PlayerPhoto player={candidate} roomCode={session.roomCode} /><span>{candidate.displayName}</span></button>)}</div><button type="button" className="save-photo-button" onClick={confirm} disabled={!game.ownSelection || game.confirmed}>{game.confirmed ? "Vote confirmed" : "Confirm vote"}</button>{error ? <p className="error">{error}</p> : null}</section>;
  }
  if (game.phase === "discussion") {
    return <section className="confirmation-card game-card day-card"><p className="section-label">Round {game.round}</p><h1>Discussion</h1><p>Talk to the room. Keep your phone down.</p><div className="waiting">The host will start voting when the room is ready.</div></section>;
  }
  return <section className="confirmation-card game-card day-card"><p className="section-label">Round {game.round}</p><h1>{game.phase === "morning" ? "Morning" : "Vote result"}</h1><div className="phone-countdown">{countdown}</div><p>{outcomeText(game.outcome)}</p><div className="waiting">Follow the public result on the shared screen.</div></section>;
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
  return (
    <main className="player-shell">
      <header><p className="eyebrow">Morder</p><div className={`connection connection--${connectionState}`} role="status"><span aria-hidden="true" />{connectionMessage}</div></header>
      {/* Kept mounted during a lobby reconnect: opening the camera can suspend the page and drop the connection. */}
      {session?.roomStatus === "open" ? <><input ref={cameraInputRef} hidden type="file" accept="image/*" capture="user" onChange={(event) => void preparePhoto(event)} /><input ref={galleryInputRef} hidden type="file" accept="image/*" onChange={(event) => void preparePhoto(event)} /></> : null}
      {isRestoring ? (
        <section className="confirmation-card"><p className="section-label">Player connection</p><h1>Waiting for connection</h1><div className="waiting">Your view stays hidden until this phone is back in the room.</div></section>
      ) : !session ? (
        <section className="join-card"><div><p className="section-label">Player connection</p><h1>Join the room</h1><p>Enter the name that should appear on the shared screen.</p></div><form onSubmit={joinRoom}><label>Room code<input name="roomCode" value={roomCode} onChange={(event) => { setRoomCode(event.target.value.toUpperCase().slice(0, 4)); setJoinError(""); }} autoComplete="off" autoCapitalize="characters" spellCheck={false} maxLength={4} placeholder="ABCD" required /></label><label>Display name<input name="displayName" value={displayName} onChange={(event) => setDisplayName(event.target.value)} autoComplete="nickname" maxLength={DISPLAY_NAME_MAX_LENGTH} placeholder="Your name" autoFocus={initialRoomQuery.status === "valid"} required /></label><button type="submit" disabled={connectionState !== "connected" || isJoining}>{isJoining ? "Joining…" : "Join room"}</button></form>{joinError ? <p className="error">{joinError}</p> : null}<p className="privacy-note">This creates a temporary room identity in this browser, not an account.</p></section>
      ) : session.game ? <GameScreen key={`${session.game.round}:${session.game.phase}`} session={session} isLive={isLive} onState={applyState} /> : (
        <section className="confirmation-card"><p className="section-label">Joined room {session.roomCode}</p><h1>{session.self.displayName}</h1><div className="photo-preview">{visiblePhotoUrl ? <img src={visiblePhotoUrl} alt="Your player photo" /> : <span>{session.self.displayName.slice(0, 1).toUpperCase()}</span>}</div>{session.roomStatus === "open" ? <><p>Add a quick photo so everyone can recognize you. It stays only in this room and is optional.</p><div className="photo-actions"><button type="button" onClick={() => cameraInputRef.current?.click()} disabled={connectionState !== "connected" || isPreparingPhoto || isUploadingPhoto}>Take photo</button><button type="button" className="secondary-button" onClick={() => galleryInputRef.current?.click()} disabled={connectionState !== "connected" || isPreparingPhoto || isUploadingPhoto}>Choose photo</button></div>{preparedPhoto ? <button type="button" className="save-photo-button" onClick={() => void uploadPhoto()} disabled={isUploadingPhoto}>{isUploadingPhoto ? "Saving…" : "Save photo"}</button> : null}{isPreparingPhoto ? <p className="photo-status">Preparing photo…</p> : null}{photoStatus ? <p className="photo-status">{photoStatus}</p> : null}{photoError ? <p className="error">{photoError}</p> : null}<div className="waiting">Waiting for the host to lock the roster</div></> : <><p>The roster is locked. Waiting for the host to configure and start the game.</p><div className="waiting waiting--locked">Roster locked · waiting</div></>}</section>
      )}
      <footer>Room server: {serverUrl}</footer>
    </main>
  );
};
