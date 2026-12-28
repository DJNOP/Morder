import type { FinalRoleReveal } from "@morder/shared";
import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { PhaseNotice, roleNames, type PhaseNoticeProps } from "../PhaseNotice";
import { PlayerPortrait } from "../PlayerPortrait";
import { H, W, fitName, layoutTown } from "./layout";
import { cuesFor, dayClock, ease, momentFrom, type Moment } from "./moment";
import { boatsAt, figuresAt, loadPainter, restingAt, type Painter } from "./scene";
import { coastSamples, createSound, hashSamples, mixCues } from "./sound";

const measure = (() => {
  let context: CanvasRenderingContext2D | null | undefined;
  return (text: string) => {
    context ??= document.createElement("canvas").getContext("2d");
    context!.font = '700 100px "Palatino Linotype", Palatino, "Book Antiqua", Georgia, serif';
    return context!.measureText(text).width / 100;
  };
})();
const share = (value: number, whole: number) => `${(value / whole) * 100}%`;
const box = (x: number, y: number, w: number, h: number): CSSProperties => ({ left: share(x, W), top: share(y, H), width: share(w, W), height: share(h, H) });
const size = (px: number) => `${(px / W) * 100}cqw`;

let painterOnce: Promise<Painter> | undefined;
const testSurface = import.meta.env.DEV && new URLSearchParams(window.location.search).get("scene-test") === "1";

/** The public game as one living square. Everything here comes from the public lobby projection. */
export const Village = ({ fallback, ...notice }: PhaseNoticeProps & { fallback: ReactNode }) => {
  const { lobby } = notice;
  const { players } = lobby;
  const game = lobby.game!;
  const town = useMemo(() => layoutTown(players.length), [players.length]);
  const clock = useRef<{ key: string; startedAt: number; frozen: number | null }>({ key: "", startedAt: 0, frozen: null });
  const elapsed = () => clock.current.frozen ?? (performance.now() - clock.current.startedAt) / 1000;
  const lastMoment = useRef<Moment | undefined>(undefined);
  lastMoment.current = momentFrom(lobby, lastMoment.current, elapsed());
  const moment = lastMoment.current;
  // Clothes are public and fixed during a game. They never enter the moment, so they cannot move or sound anything.
  const wardrobe = useRef(players.map(({ appearance }) => appearance));
  wardrobe.current = players.map(({ appearance }) => appearance);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [painter, setPainter] = useState<Painter>();
  const [failed, setFailed] = useState(false);
  const [sound] = useState(createSound);
  const [soundOn, setSoundOn] = useState(false);
  const cueLog = useRef<{ key: string; round: number; kind: string; cues: ReturnType<typeof cuesFor>; samples: string }[]>([]);

  useEffect(() => {
    let active = true;
    painterOnce ??= loadPainter();
    painterOnce.then((ready) => { if (active) setPainter(() => ready); }, () => { painterOnce = undefined; if (active) setFailed(true); });
    return () => { active = false; sound.close(); };
  }, [sound]);

  // A new public moment starts the clock and its sound once. Repeated snapshots and reconnects keep both running.
  useEffect(() => {
    if (clock.current.key === moment.key) return;
    clock.current = { key: moment.key, startedAt: performance.now(), frozen: null };
    const cues = cuesFor(moment);
    const samples = mixCues(cues);
    sound.enter(samples, clock.current.startedAt);
    if (testSurface) cueLog.current.push({ key: moment.key, round: moment.round, kind: moment.kind, cues, samples: hashSamples(samples) });
  }, [moment, sound]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!painter || !canvas) return;
    const ctx = canvas.getContext("2d")!;
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)");
    let frame = 0;
    // The last live picture dissolves into the new moment, so nobody jumps when the public phase changes.
    // Voting continues the discussion's own movement, so there a dissolve would only show everybody twice.
    const continued = moment.kind === "voting" && canvas.dataset.painted === `${moment.round}:discussion`;
    let before: HTMLCanvasElement | undefined;
    if (!continued && canvas.dataset.painted && canvas.dataset.painted !== moment.key && !calm.matches) {
      before = document.createElement("canvas"); before.width = W; before.height = H; before.getContext("2d")!.drawImage(canvas, 0, 0);
    }
    canvas.dataset.painted = moment.key;
    // Water, clouds and boats follow one clock through the whole game, whatever phase it is in.
    const ambientClock = () => clock.current.frozen !== null ? dayClock(moment, clock.current.frozen) : calm.matches ? 40 : performance.now() / 1000;
    const paint = () => {
      const still = calm.matches && clock.current.frozen === null;
      const t = still ? restingAt(moment) : elapsed();
      painter(ctx, town, moment, t, { clock: ambientClock(), wardrobe: wardrobe.current }, still);
      if (before && clock.current.frozen === null && t < 0.6) { ctx.globalAlpha = 1 - ease(t / 0.6); ctx.drawImage(before, 0, 0); ctx.globalAlpha = 1; }
    };
    const run = () => { paint(); if (!calm.matches && clock.current.frozen === null) frame = requestAnimationFrame(run); };
    const restart = () => { cancelAnimationFrame(frame); run(); };
    calm.addEventListener("change", restart);
    run();
    if (testSurface) {
      (window as unknown as Record<string, unknown>).__morderScene = {
        /** Freeze the visible public moment at `seconds` and draw it with the normal painter. null resumes. */
        seek: (seconds: number | null) => { clock.current.frozen = seconds; restart(); return true; },
        snapshot: () => {
          const t = calm.matches && clock.current.frozen === null ? restingAt(moment) : elapsed();
          const round = (x: number) => Math.round(x * 1000) / 1000;
          return {
            key: moment.key, phase: moment.kind, round: moment.round, t: round(t), frozen: clock.current.frozen !== null, reducedMotion: calm.matches,
            seats: moment.seats.map(({ id, alive }, seat) => ({ seat, id, alive, home: { x: round(town.places[seat]!.x), y: round(town.places[seat]!.ground) } })),
            focusSeat: moment.focus, outcome: moment.outcome,
            figures: figuresAt(town, moment, t, calm.matches && clock.current.frozen === null).map((p) => ({
              seat: p.seat, x: round(p.x), y: round(p.y), walking: round(p.walking), headYaw: round(p.head.yaw), chest: p.chest.map(round),
              feet: p.legs.map((leg) => ({ x: round(leg.toe[0]), y: round(leg.toe[1]), planted: leg.planted })), knees: p.legs.map((leg) => leg.knee.map(round)), wrists: p.arms.map((arm) => arm.wrist.map(round)),
            })),
            boats: boatsAt(ambientClock()).map((boat) => ({ x: round(boat.x), y: round(boat.y), width: round(boat.width), roll: round(boat.roll) })),
            doors: town.places.map(({ door, ground, h }) => ({ height: round(door.h), ground: round(ground), nominal: round(h) })),
            wardrobe: structuredClone(wardrobe.current),
            cueLog: structuredClone(cueLog.current), coast: hashSamples(coastSamples()), sound: sound.isOn(),
          };
        },
      };
    }
    return () => {
      cancelAnimationFrame(frame); calm.removeEventListener("change", restart);
      // A closed or new room must never answer with this one's picture.
      if (testSurface) delete (window as unknown as Record<string, unknown>).__morderScene;
    };
  }, [painter, town, moment, sound]);

  if (failed) return fallback;
  const reveal = new Map<string, FinalRoleReveal>(game.phase === "result" ? game.reveal.map((entry) => [entry.id, entry]) : []);
  return (
    <main className="town" data-moment={moment.kind} data-round={moment.round} lang="da">
      <div className="town-stage">
        <canvas ref={canvasRef} width={W} height={H} aria-hidden="true" />
        <ul className="homes" aria-label="Spillere">
          {players.map((player, seat) => {
            const place = town.places[seat]!;
            const { lines, size: letters } = fitName(player.displayName, place.sign.w - 14, place.sign.h - 8, measure);
            const role = reveal.get(player.id);
            const out = player.lifeState === "eliminated";
            const { photo } = place;
            return (
              <li key={player.id} data-player-id={player.id} data-seat={seat} data-life={player.lifeState}>
                <div className="home-photo" style={{ ...box(photo.x, photo.y, photo.size, photo.size), fontSize: size(photo.size * 0.6) }}><PlayerPortrait player={player} roomCode={lobby.roomCode} /></div>
                {role || out ? <span className="home-tag" style={{ left: share(photo.x + photo.size / 2, W), top: share(photo.y + photo.size, H) }}>{[role ? roleNames[role.role] : "", out ? "ude" : ""].filter(Boolean).join(" · ")}</span> : null}
                <strong className="home-name" style={{ ...box(place.sign.x, place.sign.y, place.sign.w, place.sign.h), fontSize: size(letters) }}>{lines.map((text, i) => <span key={i}>{text}</span>)}</strong>
              </li>
            );
          })}
        </ul>
        <PhaseNotice {...notice} />
        <button type="button" className="sound-button" aria-pressed={soundOn} onClick={() => { sound.setOn(!soundOn); setSoundOn(!soundOn); }}>{soundOn ? "Slå lyd fra" : "Slå lyd til"}</button>
      </div>
    </main>
  );
};
