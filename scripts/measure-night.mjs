// Local timing of one night resolution. Informational only: no thresholds.
// Needs the built shared package. Run from the repository root:
//   node --import tsx scripts/measure-night.mjs
import { performance } from "node:perf_hooks";
import { advanceTimedPhase, createGame, selectTarget } from "../apps/server/src/game-engine.ts";
import { RoomManager } from "../apps/server/src/room-manager.ts";

const TABLES = [
  { murderer: 1, doctor: 1, sheriff: 1, civilian: 1 },
  { murderer: 2, doctor: 1, sheriff: 1, civilian: 8 },
  { murderer: 4, doctor: 2, sheriff: 2, civilian: 16 },
];
const BATCH = 200;
const WARMUP_BATCHES = 20;
const BATCHES = 60;
const NIGHT_MS = 30_000;
const keepOrder = () => 0.999;

// Seats are dealt murderers, doctors, sheriffs, civilians. Every team agrees:
// murderers and doctors pick the last civilian, sheriffs investigate seat 0.
const choices = ({ murderer, doctor, sheriff, civilian }) => {
  const last = murderer + doctor + sheriff + civilian - 1;
  return Array.from({ length: murderer + doctor + sheriff }, (_, seat) =>
    [seat, seat < murderer + doctor ? last : 0]);
};
const size = (counts) => Object.values(counts).reduce((sum, count) => sum + count);

const resolutionFixture = (counts) => {
  const sources = Array.from({ length: size(counts) }, (_, seat) =>
    ({ id: `player-${seat}`, displayName: `Seat ${seat}`, photoVersion: null }));
  const { game } = createGame(sources, counts, 0, keepOrder);
  for (const [seat, target] of choices(counts)) selectTarget(game, `player-${seat}`, `player-${target}`);
  return () => advanceTimedPhase(game, NIGHT_MS);
};

let serializedChars = 0;
const deliveryFixture = (counts) => {
  let now = 0;
  let id = 0;
  let onDeadline;
  const manager = new RoomManager({
    createRoomCode: () => "ABCD",
    createPlayerId: () => `player-${id++}`,
    now: () => now,
    random: keepOrder,
    schedule: (callback) => { onDeadline = callback; return {}; },
    cancelSchedule: () => {},
  });
  manager.createRoom("host");
  for (let seat = 0; seat < size(counts); seat += 1) {
    manager.joinRoom(`socket-${seat}`, { roomCode: "ABCD", displayName: `Seat ${seat}` });
  }
  manager.lockRoom("host");
  manager.configureRoles("host", counts);
  manager.startGame("host");
  for (const [seat, target] of choices(counts)) manager.selectGameTarget(`socket-${seat}`, `player-${target}`);
  manager.subscribe((event) => {
    serializedChars += JSON.stringify(event.lobby ?? event.playerState).length;
  });
  now = NIGHT_MS;
  return onDeadline;
};

const measure = (makeFixture, counts) => {
  const samples = [];
  for (let batch = -WARMUP_BATCHES; batch < BATCHES; batch += 1) {
    const runs = Array.from({ length: BATCH }, () => makeFixture(counts));
    const started = performance.now();
    for (const run of runs) run();
    const elapsedUs = ((performance.now() - started) * 1_000) / BATCH;
    if (batch >= 0) samples.push(elapsedUs);
  }
  samples.sort((a, b) => a - b);
  const at = (quantile) => Number(samples[Math.floor((samples.length - 1) * quantile)].toFixed(2));
  return { median: at(0.5), p95: at(0.95) };
};

console.log(`Node ${process.version}; ${BATCHES} batches of ${BATCH} after ${WARMUP_BATCHES} warm-up; microseconds per night`);
console.table(TABLES.map((counts) => {
  const resolution = measure(resolutionFixture, counts);
  serializedChars = 0;
  const delivery = measure(deliveryFixture, counts);
  return {
    players: size(counts),
    "resolve median": resolution.median,
    "resolve p95": resolution.p95,
    "resolve+project+JSON median": delivery.median,
    "resolve+project+JSON p95": delivery.p95,
    "JSON chars": serializedChars / ((BATCHES + WARMUP_BATCHES) * BATCH),
  };
}));
