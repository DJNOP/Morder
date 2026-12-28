import { useEffect, useReducer, useRef, useState, type ChangeEvent, type FormEvent } from "react";
import {
  DISPLAY_NAME_MAX_LENGTH,
  PLAYER_CHOOSE_HOUSE_EVENT,
  PLAYER_CONFIRM_SELECTION_EVENT,
  PLAYER_JOIN_ROOM_EVENT,
  PLAYER_PHOTO_CONTENT_TYPE,
  PLAYER_PHOTO_UPLOAD_EVENT,
  PLAYER_RECONNECT_EVENT,
  PLAYER_ROOM_CLOSED_EVENT,
  PLAYER_SELECT_TARGET_EVENT,
  PLAYER_SET_APPEARANCE_EVENT,
  PLAYER_STATE_EVENT,
  buildPlayerPhotoUrl,
  normalizeRoomCode,
  parseRoomQuery,
  removeRoomQueryFromUrl,
  type GameCommandErrorCode,
  type JoinRoomErrorCode,
  type PlayerAppearance,
  type PlayerGameCommandResult,
  type PlayerPhotoUploadErrorCode,
  type PlayerSession,
  type PrivatePlayerState,
  type PublicGamePhase,
  type PublicOutcome,
  type RoomClosedNotice,
} from "@morder/shared";
import { AppearancePicker } from "./AppearancePicker";
import { ChoiceList, Portrait } from "./ChoiceList";
import { NightSlot, nightWords, roleLabel } from "./NightSlot";
import { preparePlayerPhoto } from "./photo-processing";
import { clearStoredSession, readStoredSession, sessionToResume, storeSession, type StoredPlayerSession } from "./session-storage";
import { playerSocket, serverUrl } from "./socket";

type ConnectionState = "connecting" | "connected" | "disconnected" | "error";
const INVALID_ROOM_LINK_MESSAGE = "Linkets rumkode er ugyldig. Skriv koden fra fællesskærmen.";
const joinErrors: Partial<Record<JoinRoomErrorCode, string>> = {
  invalid_room_code: "Skriv de fire tegn fra fællesskærmen.",
  room_not_found: "Rummet findes ikke. Tjek koden.",
  room_locked: "Spillet er låst. Der kan ikke komme flere med.",
  invalid_display_name: "Brug 1–24 bogstaver eller tal i navnet.",
  duplicate_display_name: "Navnet er taget. Skriv et andet.",
};
const photoErrors: Partial<Record<PlayerPhotoUploadErrorCode, string>> = {
  room_locked: "Holdet er låst, så billedet kan ikke skiftes.",
  photo_too_large: "Billedet er for stort. Vælg et andet.",
};
// The same moment names and titles as the shared screen.
const momentLabel: Record<PublicGamePhase, string> = {
  "night-actions": "Nat", "night-result": "Nat", morning: "Morgen", discussion: "Dag", voting: "Afstemning", "vote-result": "Resultat", result: "Slut",
};
const commandError: Partial<Record<GameCommandErrorCode, string>> = {
  selection_confirmed: "Valget er låst og kan ikke skiftes.",
  invalid_phase: "Tiden er gået.",
  player_eliminated: "Du er ude af spillet.",
  invalid_target: "Det kan ikke vælges.",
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
  const watch = session.nightWatch;
  const vote = game.phase === "voting" ? game : null;
  const candidates = vote?.candidates ?? watch?.houses ?? [];
  const ownSelection = vote ? vote.ownSelection : watch?.chosenPlayerId ?? null;
  const confirmed = vote?.confirmed ?? false;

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
      else setError(commandError[result.error.code] ?? "Valget blev ikke gemt. Prøv igen.");
    };
  };
  const select = (targetPlayerId: string) => {
    if (targetPlayerId === (pending ?? ownSelection) || !canAct()) return;
    const sent = ++lastSent.current;
    const finish = onResult();
    setPending(targetPlayerId);
    playerSocket.emit(vote ? PLAYER_SELECT_TARGET_EVENT : PLAYER_CHOOSE_HOUSE_EVENT, { targetPlayerId }, (result) => {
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
  if (game.phase === "night-actions" && !expired && watch) {
    return (
      <section className="game-screen" data-phase={game.phase}>
        <p className="section-label">Runde {game.round} · Nattevagt</p>{question("Vælg et hus")}
        <NightSlot label="Din rolle" {...nightWords(game, watch)} />
        <p className="night-error" role="alert">{error}</p>
        {list("night")}
      </section>
    );
  }
  // An expired night view falls back to the neutral text, even if the next state is late.
  if (game.phase === "night-actions" || game.phase === "night-result") {
    // One picture for everybody. Only a Sheriff with a result has other words in the slot.
    const news = !expired && "investigation" in game ? `${game.investigation.player.displayName} er ${roleLabel[game.investigation.role]}` : "Intet nyt";
    return (
      <section className="game-screen calm" data-phase={game.phase}>
        {heading}<h1>Byen sover</h1>
        <NightSlot label="Kun du kan se dette" title={news} lines={[]} />
        <p>Vent på morgenen. Hold telefonen for dig selv.</p>
      </section>
    );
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
  const [connectionMessage, setConnectionMessage] = useState("Forbinder …");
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
  const [pendingLook, setPendingLook] = useState<PlayerAppearance | null>(null);
  const [lookError, setLookError] = useState("");
  const lastLook = useRef(0);
  // A valid join link already names the room, so the first screen asks for one thing only.
  const [editingCode, setEditingCode] = useState(initialRoomQuery.status !== "valid");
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
    setSession(next); setIsRestoring(false); setJoinError(""); setPendingLook(null); setConnectionMessage("Forbundet");
    clearConsumedRoomQuery();
  };
  const leaveSession = (identity: StoredPlayerSession, reason: string, message: string) => {
    clearStoredSession(identity);
    identityRef.current = null; sessionSocketRef.current = undefined; sessionRef.current = undefined;
    setSession(undefined); setIsRestoring(false); setPreparedPhoto(undefined);
    setPendingLook(null); setEditingCode(true);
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
      if (!identity) { setConnectionMessage("Forbundet"); return; }
      const socketId = playerSocket.id;
      setConnectionMessage("Finder din plads …");
      playerSocket.emit(PLAYER_RECONNECT_EVENT, { reconnectToken: identity.reconnectToken }, (result) => {
        if (playerSocket.id !== socketId) return;
        // The token is unchanged, so storage is left alone: another tab may have joined since.
        if (result.ok) enterSession(result.session);
        else leaveSession(identity, "Din tidligere plads findes ikke længere. Deltag igen.", "Forbundet");
      });
    };
    const onConnect = () => { setConnectionState("connected"); restoreSession(); };
    const onDisconnect = (reason: string) => {
      setConnectionState("disconnected");
      // The server disconnects a phone whose place was opened elsewhere. Never take it back automatically.
      setConnectionMessage(reason === "io server disconnect" ? "Åbnet et andet sted. Genindlæs siden." : "Ingen forbindelse. Prøver igen …");
      setIsRestoring(identityRef.current !== null); setIsJoining(false); setIsUploadingPhoto(false); setPendingLook(null);
    };
    const onConnectError = () => { setConnectionState("error"); setConnectionMessage("Serveren svarer ikke. Prøver igen …"); };
    const onRoomClosed = (notice: RoomClosedNotice) => {
      const identity = identityRef.current;
      if (identity?.roomCode === notice.roomCode) leaveSession(identity, "Rummet er lukket. Spørg efter en ny kode.", "Forbundet");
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
      else {
        setJoinError(joinErrors[result.error.code] ?? "Du kunne ikke komme med. Prøv igen.");
        if (result.error.code === "room_not_found" || result.error.code === "invalid_room_code") setEditingCode(true);
      }
    });
  };

  const changeLook = (appearance: PlayerAppearance) => {
    if (!isLive()) return;
    const socketId = playerSocket.id;
    const sent = ++lastLook.current;
    setLookError(""); setPendingLook(appearance);
    playerSocket.emit(PLAYER_SET_APPEARANCE_EVENT, { appearance }, (result) => {
      if (playerSocket.id !== socketId) return;
      if (result.ok) applyState(result.playerState);
      if (sent !== lastLook.current) return;
      // Without an acknowledgement the picture goes back to what everybody else sees.
      setPendingLook(null);
      if (!result.ok) setLookError(result.error.code === "game_already_started" ? "Spillet er i gang." : "Valget blev ikke gemt. Prøv igen.");
    });
  };

  const preparePhoto = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]; event.target.value = "";
    if (!file || session?.roomStatus !== "open") return;
    setPhotoError(""); setPhotoStatus(""); setIsPreparingPhoto(true);
    try { const photo = await preparePlayerPhoto(file); setPreparedPhoto(photo); setPhotoStatus("Se billedet, og gem det."); }
    catch (error) { setPreparedPhoto(undefined); console.warn(error); setPhotoError("Billedet kunne ikke bruges. Vælg et andet."); }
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
        if (!result.ok) { setPhotoError(photoErrors[result.error.code] ?? "Billedet blev ikke gemt. Prøv igen."); return; }
        applyState(result.playerState); setPreparedPhoto(undefined); setPhotoStatus("Billedet er gemt i rummet.");
      });
    } catch { setIsUploadingPhoto(false); setPhotoError("Billedet kunne ikke læses. Vælg det igen."); }
  };

  const savedPhotoUrl = session?.self.photoVersion == null ? "" : buildPlayerPhotoUrl(serverUrl, session.roomCode, session.self.id, session.self.photoVersion);
  const visiblePhotoUrl = previewUrl || savedPhotoUrl;
  const inGame = Boolean(session?.game);
  const phase = session?.game?.phase === "eliminated" ? session.game.publicPhase : session?.game?.phase;
  const night = phase === "night-actions" || phase === "night-result";
  const photoBusy = connectionState !== "connected" || isPreparingPhoto || isUploadingPhoto;
  return (
    <main className={`player-shell${inGame ? " player-shell--game" : ""}`} data-night={night || undefined}>
      <header><p className="eyebrow">Morder</p><div className={`connection connection--${connectionState}`} role="status"><span aria-hidden="true" />{connectionMessage}</div></header>
      {/* Kept mounted during a lobby reconnect: opening the camera can suspend the page and drop the connection. */}
      {session?.roomStatus === "open" ? <><input ref={cameraInputRef} hidden type="file" accept="image/*" capture="user" onChange={(event) => void preparePhoto(event)} /><input ref={galleryInputRef} hidden type="file" accept="image/*" onChange={(event) => void preparePhoto(event)} /></> : null}
      {isRestoring && inGame ? (
        <section className="game-screen calm"><h1>Venter på forbindelse</h1><p>Dit spil er skjult, indtil telefonen er tilbage i rummet.</p></section>
      ) : isRestoring ? (
        <section className="confirmation-card"><h1>Venter på forbindelse</h1><div className="waiting">Du får din plads igen, når telefonen er tilbage i rummet.</div></section>
      ) : !session ? (
        <section className="join-card">
          <h1>{editingCode ? "Deltag" : `Deltag i ${roomCode}`}</h1>
          <form onSubmit={joinRoom}>
            {editingCode ? <label>Rumkode<input name="roomCode" value={roomCode} onChange={(event) => { setRoomCode(event.target.value.toUpperCase().slice(0, 4)); setJoinError(""); }} autoComplete="off" autoCapitalize="characters" spellCheck={false} maxLength={4} placeholder="ABCD" required /></label> : null}
            <label>Dit navn<input name="displayName" value={displayName} onChange={(event) => setDisplayName(event.target.value)} autoComplete="nickname" maxLength={DISPLAY_NAME_MAX_LENGTH} autoFocus={!editingCode} enterKeyHint="go" required /></label>
            {joinError ? <p className="error" role="alert">{joinError}</p> : null}
            <button type="submit" disabled={connectionState !== "connected" || isJoining}>{isJoining ? "Deltager …" : "Deltag"}</button>
          </form>
          {editingCode ? null : <button type="button" className="link-button" onClick={() => setEditingCode(true)}>Skift rum</button>}
        </section>
      ) : session.game ? <GameScreen key={`${session.game.round}:${session.game.phase}`} session={session} isLive={isLive} onState={applyState} /> : (
        <section className="confirmation-card">
          <p className="section-label">Rum {session.roomCode}</p>
          <h1>Du er med, {session.self.displayName}</h1>
          <p className="next-step">{session.roomStatus === "open" ? "Vælg din figur, mens I venter på de andre." : "Alle er med. Spillet starter på fællesskærmen."}</p>
          <AppearancePicker saved={session.self.appearance} pending={pendingLook} locked={connectionState !== "connected"} onChange={changeLook} />
          {lookError ? <p className="error" role="alert">{lookError}</p> : null}
          {session.roomStatus === "open" ? (
            <details className="photo-option">
              <summary>{savedPhotoUrl ? "Skift billede" : "Tilføj et billede (valgfrit)"}</summary>
              <p>Så kan de andre genkende dig. Alle kan se billedet. Det bliver kun i dette rum og er valgfrit.</p>
              {visiblePhotoUrl ? <div className="photo-preview"><img src={visiblePhotoUrl} alt="Dit billede" /></div> : null}
              <div className="photo-actions">
                <button type="button" className="secondary-button" onClick={() => cameraInputRef.current?.click()} disabled={photoBusy}>Tag billede</button>
                <button type="button" className="secondary-button" onClick={() => galleryInputRef.current?.click()} disabled={photoBusy}>Vælg billede</button>
              </div>
              {preparedPhoto ? <button type="button" className="save-photo-button" onClick={() => void uploadPhoto()} disabled={isUploadingPhoto}>{isUploadingPhoto ? "Gemmer …" : "Gem billede"}</button> : null}
              {isPreparingPhoto ? <p className="photo-status">Gør billedet klar …</p> : null}
              {photoStatus ? <p className="photo-status" role="status">{photoStatus}</p> : null}
              {photoError ? <p className="error" role="alert">{photoError}</p> : null}
            </details>
          ) : null}
        </section>
      )}
    </main>
  );
};
