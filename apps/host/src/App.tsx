import { useEffect, useMemo, useReducer, useState } from "react";
import {
  HOST_CONFIGURE_PHASE_SECONDS_EVENT,
  HOST_CONFIGURE_ROLES_EVENT,
  HOST_CREATE_ROOM_EVENT,
  HOST_GET_NETWORK_ADDRESSES_EVENT,
  HOST_LOCK_ROOM_EVENT,
  HOST_LOBBY_STATE_EVENT,
  HOST_START_GAME_EVENT,
  HOST_START_VOTING_EVENT,
  MIN_PLAYERS_TO_LOCK,
  buildPlayerJoinUrl,
  type LocalNetworkAddress,
  type PublicLobbyPlayer,
  type PublicLobbyProjection,
  type RoleCounts,
  type RoleSetupProjection,
} from "@morder/shared";
import { JoinQrCode } from "./JoinQrCode";
import { PhaseNotice, roleNames } from "./PhaseNotice";
import { PhaseSettings } from "./PhaseSettings";
import { PlayerPortrait } from "./PlayerPortrait";
import { hostSocket, serverUrl } from "./socket";
import { MAX_HOMES } from "./village/moment";
import { Village } from "./village/Village";

type ConnectionState = "connecting" | "connected" | "disconnected" | "error";

const roleLabels: Record<keyof RoleCounts, string> = {
  civilian: "Borgere",
  murderer: "Mordere",
  doctor: "Læger",
  sheriff: "Sheriffer",
};
const roleAdvice = ({ counts, totalAssigned, playerCount, valid }: RoleSetupProjection) =>
  valid ? "Rollerne går op."
    : totalAssigned !== playerCount ? `Fordel præcis ${playerCount} roller.`
      : counts.murderer < 1 ? "Der skal være mindst én morder." : "Der kan ikke være flere mordere end andre spillere.";

const copyText = async (value: string) => {
  if (!navigator.clipboard?.writeText) throw new Error("Clipboard API unavailable.");
  await navigator.clipboard.writeText(value);
};

const useCountdown = (deadline?: number) => {
  const [, refresh] = useReducer((count: number) => count + 1, 0);
  useEffect(() => {
    if (!deadline) return;
    const timer = window.setInterval(refresh, 250);
    return () => window.clearInterval(timer);
  }, [deadline]);
  // Read the clock on every render: a stored time is stale when a deadline follows the untimed discussion.
  return deadline == null ? null : Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
};

const PlayerCard = ({ player, roomCode }: { player: PublicLobbyPlayer; roomCode: string }) => (
  <li className={`player player--${player.connectionState} player--${player.lifeState}`}>
    <div className="player-photo">
      <PlayerPortrait player={player} roomCode={roomCode} alt={`Foto af ${player.displayName}`} />
    </div>
    <div className="player-details">
      <strong>{player.displayName}</strong>
      <span><i className="player-dot" aria-hidden="true" />{player.connectionState === "connected" ? "Forbundet" : "Mistet forbindelse"}</span>
      {player.lifeState === "eliminated" ? <em>Ude</em> : null}
    </div>
  </li>
);

export const GameView = (props: {
  lobby: PublicLobbyProjection;
  busy: boolean;
  error: string;
  onStartVoting: () => void;
}) => {
  const { lobby } = props;
  const game = lobby.game!;
  const countdown = useCountdown("deadline" in game ? game.deadline : undefined);
  const notice = { ...props, countdown };
  // The plain roster has no size limit. It also takes over if the village art cannot be shown.
  const roster = (
    <main className="host-shell" lang="da">
      <div className="game-layout">
        <PhaseNotice {...notice} />
        <section className="players-card">
          <div className="players-heading">
            <div><p className="section-label">I live</p><h2>Spillere</h2></div>
            <strong>{lobby.players.filter((player) => player.lifeState === "alive").length}</strong>
          </div>
          <ul className="player-list">{lobby.players.map((player) => <PlayerCard key={player.id} player={player} roomCode={lobby.roomCode} />)}</ul>
          {game.phase === "result" ? (
            <div className="role-reveal">
              <h3>Roller</h3>
              {game.reveal.map((player) => (
                <p key={player.id}><strong>{player.displayName}</strong> · {roleNames[player.role]}{player.lifeState === "eliminated" ? " · ude" : ""}</p>
              ))}
            </div>
          ) : null}
        </section>
      </div>
    </main>
  );
  return lobby.players.length > MAX_HOMES ? roster : <Village {...notice} fallback={roster} />;
};

export const App = () => {
  const [connectionState, setConnectionState] = useState<ConnectionState>("connecting");
  const [connectionMessage, setConnectionMessage] = useState("Forbinder …");
  const [lobby, setLobby] = useState<PublicLobbyProjection>();
  const [isCreating, setIsCreating] = useState(false);
  const [networkAddresses, setNetworkAddresses] = useState<LocalNetworkAddress[] | null>(null);
  const [selectedAddress, setSelectedAddress] = useState("");
  const [copyStatus, setCopyStatus] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    const readNetworkAddresses = () => hostSocket.emit(HOST_GET_NETWORK_ADDRESSES_EVENT, (result) => {
      if (!active) return;
      const addresses = result.ok ? result.addresses : [];
      setNetworkAddresses(addresses);
      setSelectedAddress((current) => addresses.some((candidate) => candidate.address === current) ? current : addresses[0]?.address ?? window.location.hostname);
    });
    const onConnect = () => { setConnectionState("connected"); setConnectionMessage("Forbundet"); readNetworkAddresses(); };
    const onDisconnect = () => { setConnectionState("disconnected"); setConnectionMessage("Forbindelsen er væk. Rummet er lukket."); setLobby(undefined); setBusy(false); };
    const onConnectError = (nextError: Error) => { setConnectionState("error"); setConnectionMessage(`Serveren svarer ikke: ${nextError.message}`); };
    const onLobbyState = (nextLobby: PublicLobbyProjection) => { setLobby(nextLobby); setIsCreating(false); setBusy(false); setError(""); };
    hostSocket.on("connect", onConnect);
    hostSocket.on("disconnect", onDisconnect);
    hostSocket.on("connect_error", onConnectError);
    hostSocket.on(HOST_LOBBY_STATE_EVENT, onLobbyState);
    hostSocket.connect();
    return () => {
      active = false;
      hostSocket.off("connect", onConnect);
      hostSocket.off("disconnect", onDisconnect);
      hostSocket.off("connect_error", onConnectError);
      hostSocket.off(HOST_LOBBY_STATE_EVENT, onLobbyState);
      hostSocket.disconnect();
    };
  }, []);

  const runHostCommand = (emit: (done: (result: { ok: boolean; lobby?: PublicLobbyProjection; error?: { code: string } }) => void) => void) => {
    setBusy(true);
    setError("");
    emit((result) => {
      setBusy(false);
      if (result.ok && result.lobby) setLobby(result.lobby);
      // A timed discussion can open the vote just as the host presses the button. That is not an error.
      else if (result.error?.code !== "invalid_phase") setError("Det lykkedes ikke. Prøv igen.");
    });
  };
  const joinAddress = selectedAddress || window.location.hostname;
  const joinUrl = useMemo(() => lobby && networkAddresses !== null ? buildPlayerJoinUrl(joinAddress, lobby.roomCode) : "", [joinAddress, lobby, networkAddresses]);
  const usesLoopback = joinAddress === "localhost" || joinAddress === "127.0.0.1";

  const configureRole = (role: keyof RoleCounts, delta: number) => {
    if (!lobby?.roleSetup) return;
    const counts = { ...lobby.roleSetup.counts, [role]: Math.max(0, lobby.roleSetup.counts[role] + delta) };
    runHostCommand((done) => hostSocket.emit(HOST_CONFIGURE_ROLES_EVENT, { counts }, done));
  };

  if (lobby?.game) {
    return <GameView lobby={lobby} busy={busy} error={error} onStartVoting={() => runHostCommand((done) => hostSocket.emit(HOST_START_VOTING_EVENT, done))} />;
  }

  return (
    <main className="host-shell" lang="da">
      <header className="host-header">
        <div><p className="eyebrow">Morder</p><h1>{lobby?.roomStatus === "locked" ? "Gør spillet klar" : "Saml spillerne"}</h1></div>
        <div className={`connection connection--${connectionState}`} role="status" aria-live="polite"><span aria-hidden="true" />{connectionMessage}</div>
      </header>

      {!lobby ? (
        <section className="start-card">
          <p>Opret et rum. Spillerne scanner koden med telefonen på samme wi-fi.</p>
          <button type="button" onClick={() => {
            setIsCreating(true); setError("");
            hostSocket.emit(HOST_CREATE_ROOM_EVENT, (result) => { setIsCreating(false); result.ok ? setLobby(result.lobby) : setError("Rummet kunne ikke oprettes. Prøv igen."); });
          }} disabled={connectionState !== "connected" || isCreating}>{isCreating ? "Opretter …" : "Opret rum"}</button>
          {error ? <p className="error" role="alert">{error}</p> : null}
        </section>
      ) : (
        <div className="lobby-layout">
          <section className="join-card" aria-label={lobby.roomStatus === "open" ? "Deltag i rummet" : "Opsætning"}>
            <p className="section-label">Rumkode</p><strong className="room-code">{lobby.roomCode}</strong>
            {lobby.roomStatus === "open" ? (
              <>
                <p>Scan koden, og skriv dit navn.</p>
                {networkAddresses === null ? <p>Finder computeren på netværket …</p> : (
                  <>
                    <JoinQrCode joinUrl={joinUrl} roomCode={lobby.roomCode} />
                    {networkAddresses.length > 1 ? <label>Netværksadresse<select value={selectedAddress} onChange={(event) => { setSelectedAddress(event.target.value); setCopyStatus(""); }}>{networkAddresses.map((candidate) => <option key={candidate.address} value={candidate.address}>{candidate.address}{candidate.isPrivate ? " (hjemmenetværk)" : " (andet)"}</option>)}</select></label> : null}
                    <label>Link til spillere<div className="copy-row"><input value={joinUrl} readOnly onFocus={(event) => event.currentTarget.select()} /><button type="button" onClick={() => void copyText(joinUrl).then(() => setCopyStatus("Kopieret")).catch(() => setCopyStatus("Markér og kopiér linket"))}>Kopiér</button></div></label>
                    <span className="copy-status">{copyStatus}</span>
                    <p className={usesLoopback ? "warning" : "network-note"}>{usesLoopback ? "Linket virker kun på denne computer." : "Telefonerne skal være på samme wi-fi."}</p>
                  </>
                )}
              </>
            ) : lobby.roleSetup ? (
              <div className="role-setup">
                <h2>Roller</h2>
                {Object.keys(roleLabels).map((key) => {
                  const role = key as keyof RoleCounts;
                  return <div className="role-control" key={role}><strong>{roleLabels[role]}</strong><div><button type="button" aria-label={`${roleLabels[role]}: færre`} onClick={() => configureRole(role, -1)} disabled={busy || lobby.roleSetup!.counts[role] === 0}>−</button><span>{lobby.roleSetup!.counts[role]}</span><button type="button" aria-label={`${roleLabels[role]}: flere`} onClick={() => configureRole(role, 1)} disabled={busy}>+</button></div></div>;
                })}
                <p className={lobby.roleSetup.valid ? "valid" : "error"}>{roleAdvice(lobby.roleSetup)} {lobby.roleSetup.totalAssigned} af {lobby.roleSetup.playerCount} er fordelt.</p>
                <PhaseSettings value={lobby.phaseSeconds} busy={busy} onChange={(phaseSeconds) => runHostCommand((done) => hostSocket.emit(HOST_CONFIGURE_PHASE_SECONDS_EVENT, { phaseSeconds }, done))} />
                <button type="button" className="lock-button" disabled={!lobby.roleSetup.valid || busy} onClick={() => runHostCommand((done) => hostSocket.emit(HOST_START_GAME_EVENT, done))}>Start spillet</button>
                {error ? <p className="error" role="alert">{error}</p> : null}
              </div>
            ) : null}
          </section>

          <section className="players-card" aria-labelledby="players-heading">
            <div className="players-heading"><div><h2 id="players-heading">Spillere</h2></div><strong>{lobby.players.length}</strong></div>
            {lobby.players.length === 0 ? <p className="empty-state">Venter på den første spiller …</p> : <ul className="player-list">{lobby.players.map((player) => <PlayerCard key={player.id} player={player} roomCode={lobby.roomCode} />)}</ul>}
            {lobby.roomStatus === "open" ? (
              <div className="roster-controls"><p>{lobby.players.length < MIN_PLAYERS_TO_LOCK ? `I skal være mindst ${MIN_PLAYERS_TO_LOCK}.` : "Når I låser, kan der ikke komme flere med."}</p><button type="button" className="lock-button" onClick={() => runHostCommand((done) => hostSocket.emit(HOST_LOCK_ROOM_EVENT, done))} disabled={busy || lobby.players.length < MIN_PLAYERS_TO_LOCK}>Alle er med</button>{error ? <p className="error">{error}</p> : null}</div>
            ) : <div className="roster-locked-status">Holdet er låst. Vælg roller og tider.</div>}
          </section>
        </div>
      )}
    </main>
  );
};
