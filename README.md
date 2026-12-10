# Morder

Morder is a local, browser-based social deduction game for people gathered in
the same room. A computer or TV shows the public game while each player uses a
phone for private information and actions.

> The software runs the game, but the people in the room are the game.

## Status

Morder is a personal project in progress. The first playable ruleset is
implemented: a host creates a room, players join from their phones by QR code,
and the server runs a complete game with Murderer, Doctor, Sheriff, and
Civilian roles through night, discussion, and voting phases.

According to the [status dashboard](docs/STATUS.md), the complete game has not
yet been played by a group of people on physical phones; that playtest is the
next step. Everything runs on one computer on a local network: there is no
persistent storage, account system, matchmaking, or hosted deployment, and no
roles beyond the four initial ones.

The detailed list of implemented behaviour is in
[docs/CURRENT_STATE.md](docs/CURRENT_STATE.md).

## Run it locally

Requirements: npm and Node.js `^20.19.0` or `>=22.12.0`, which the Vite
version in the lockfile requires.

```powershell
npm install
npm run dev
```

`npm run dev` builds the shared package and starts three processes: the
Socket.IO server on port 3101, the shared host screen on port 5183, and the
phone client on port 5184.

1. Open the host at [http://localhost:5183](http://localhost:5183) and select
   **Create room**.
2. Connect the phones to the same trusted local network, then scan the QR code
   shown on the host or open the join URL the host displays.
3. Each player enters a name, joins, and can take or choose a photo.
4. On the host, select **Lock roster**, set the four role counts, and select
   **Start game**. Then follow the phase instructions on the shared screen and
   the phones.

On Windows, use `npm.cmd` in place of `npm` if PowerShell blocks `npm.ps1`, or
use the `START_MORDER.cmd` and `STOP_MORDER.cmd` launchers. The sections below
describe the launchers, local-network play, and the automated checks in more
detail.

## Stack

- TypeScript, organised as native npm workspaces.
- Host screen and phone client: React 19 with Vite 8.
- Server: Node.js with Socket.IO 4. Room, game, and photo state is held in
  memory only.
- Tests: Vitest. A GitHub Actions workflow runs `npm ci`, typecheck, the tests,
  and the production build.

## Repository layout

```text
apps/
  host/         React/Vite public shared-screen lobby
  controller/   React/Vite private phone join and session confirmation
  server/       Node HTTP + Socket.IO room authority and LAN discovery
packages/
  shared/       Typed wire protocol, validation, and join-URL utilities
scripts/
  dev.mjs             Minimal multi-process development launcher
  morder-session.ps1  Windows session tracking and safe start/stop helper
  smoke-lobby.mjs     Live room/join/reconnect smoke scenario
START_MORDER.cmd       Double-click Windows launcher
STOP_MORDER.cmd        Project-specific Windows shutdown
```

The repository uses native npm workspaces without a monorepo framework.

## Start and stop Morder on Windows

The simplest local workflow is:

1. Double-click `START_MORDER.cmd` in the repository root.
2. Wait for the shared host to open automatically at
   [http://localhost:5183](http://localhost:5183).
3. Select **Create room**, then let phones scan the displayed QR code.
4. Each player enters a name, joins, and uses **Take photo** or **Choose photo**.
5. The player previews and saves the photo; the host lobby updates immediately.
6. When everyone is present, the host selects **Lock roster**, configures the
   four role counts, and selects **Start game**.
7. Follow the phase instructions on the shared screen and phones.
8. Double-click `STOP_MORDER.cmd` when finished.

Start uses the existing `npm.cmd run dev` stack and waits until the server,
host, and phone app are listening before opening the browser. Starting again
does not create a duplicate stack; it reopens the host for the existing tracked
session.

Stop terminates only the exact process tree recorded for the Morder launcher.
It never kills Node or npm processes by image name, so Buzz and unrelated
projects are left alone. Temporary session metadata lives in the ignored
`.morder-runtime/` directory. Running Stop when Morder is already stopped is
safe.

## Install and validate

The current toolchain requires Node.js `^20.19.0` or `>=22.12.0`. It was
implemented and validated with Node.js `v24.15.0` and npm `11.12.1`.

```powershell
npm.cmd install
npm.cmd run typecheck
npm.cmd test
npm.cmd run build
```

On Windows, `npm.cmd` avoids execution-policy problems that may block
`npm.ps1`. There is no formatter or linter yet; the current automated gates are
strict TypeScript, Vitest tests, production builds, and the live smoke scenario.
GitHub Actions CI runs `npm ci`, the shared build, typecheck, tests, and the
production build on a clean Node 24 checkout; the smoke scenario needs running
services and stays local.

## Command-line development and local-network play

1. Connect the computer and player phones to the same trusted local network.
2. Either use `START_MORDER.cmd`, or start all three processes from a terminal
   in the repository root:

   ```powershell
   npm.cmd run dev
   ```

3. If using the terminal command, open the host at
   [http://localhost:5183](http://localhost:5183). The Windows launcher opens it
   automatically.
4. Select **Create room**.
5. Scan the displayed QR code with a phone camera, or open the displayed player
   join URL. It uses the form
   `http://<local-ip>:5184/?room=<room-code>` and prefills the room code.
6. Enter a display name and join. The player should appear immediately on the
   host.
7. Take or choose a photo, check the preview, and save it. A player can replace
   it until the host locks the roster.
8. Select **Lock roster** on the host when onboarding is complete. Configure
   the exact role counts, start the game, and follow the phase prompts.
   Existing players can refresh/reconnect afterward, but new players and photo
   changes are rejected.

The Socket.IO server listens on `0.0.0.0:3101`; the host and player Vite servers
listen on `0.0.0.0:5183` and `0.0.0.0:5184`. These Morder-specific ports avoid
colliding with the local Buzz development stack.

The SVG QR is generated in the host browser from that public join URL; no
external QR service or private reconnect capability is involved. If several
local addresses exist, the host allows choosing one and updates the QR. If none
is detected, it shows a browser-hostname fallback and warns when that is
loopback. Same-Wi-Fi phone joining has been physically verified. Guest-network
client isolation, VPN adapters, or a firewall can still prevent access on a
different network.

## Live smoke check

With `npm.cmd run dev` running in one terminal, run in another:

```powershell
npm.cmd run smoke
```

The smoke scenario checks both pages, isolated rooms, five-player onboarding,
photo upload/replacement, reconnect, roster locking, the complete timed
four-role loop, private Sheriff result, public projection secrecy, a mid-vote
reconnect, elimination, winner resolution, and final role reveal. It takes
about 80 seconds because it uses the production timers.

## Validation sequence

1. **M0 — Multiplayer skeleton:** complete.
2. **M1 — Complete initial playable ruleset:** implemented and technically
   verified with Murderer, Doctor, Sheriff, and Civilian.
3. **First real social playtest:** next; test social energy, interaction
   leakage, comprehension, timing, network friction, and desire for another
   round before expanding scope.

## Development workflow

Start with the outcome agreed with Nicholas and the current product/decision
records. Reuse [Project #3](https://github.com/users/DJNOP/projects/3) and relevant
existing items after verifying identity, association, and status. Ideas and
future roles are not implementation authority.

1. Record the agreed outcome, scope, hard constraints, and acceptance evidence
   in the relevant issue/item; implementation suggestions remain adaptable.
2. Complete inspection, implementation, necessary supporting changes, focused
   validation, rendered review, and ordinary corrections as one work package.
   Use the existing `Now` state for authorised active work and keep progress and
   the next unfinished step in `docs/STATUS.md`.
3. Deliver the validated candidate as a draft PR with branch/commit, actual
   checks, non-private evidence, uncertainty, and local test steps. Routine
   branches, scoped commits, non-force feature-branch pushes, and linked tracking
   updates are included unless explicitly local-only.
4. Nicholas reviews and accepts, then authorises integration. Keep `Now` and add
   a review-pending note while awaiting review; do not invent a column. Tests or
   a draft PR do not authorise `Done`, issue closure, merge, or deployment.

For UI work, establish the in-room player task and accepted information model.
Reuse `START_MORDER.cmd` / `STOP_MORDER.cmd` and the existing smoke/validation
flows with synthetic players/photos. Inspect public host/TV and isolated phone
sessions at relevant sizes. Check applicable focus/accessibility, loading/error,
phase/waiting/elimination, selection versus confirmation, deadlines, outcomes,
and reconnect states. Verify that public and private projections contain only
authorised information; do not hide received secrets with styling. Reconcile
rule, early-advancement, Civilian, and public announcement changes with accepted
decisions before treating them as presentation work.

Distinguish build/type checks, deterministic rules/privacy tests, rendered visual
review, and physical social playtesting. Only the latter can establish in-room
pacing, covert interaction leakage, phone friction, and willingness to replay.
Fix demonstrated in-scope defects; use relevant installed skills and existing
tools without requiring a design skill for every edit. Preserve temporary-photo
boundaries and stop at the agreed outcome.

## Project records

- [Product](docs/PRODUCT.md) — durable purpose, experience principles, and scope.
- [Status dashboard](docs/STATUS.md) — verified state, milestones, and one next task.
- [Current state](docs/CURRENT_STATE.md) — detailed list of implemented behaviour,
  moved from this README.
- [GitHub Project: Morder Development](https://github.com/users/DJNOP/projects/3)
  — lightweight `Done` / `Now` / `Next` / `Later` roadmap.
- [Decisions](docs/DECISIONS.md) — deliberately accepted choices.
- [Architecture](docs/ARCHITECTURE.md) — implemented boundaries and future constraints.
- [Buzz audit](docs/BUZZ_AUDIT.md) — evidence and explicit reuse classification.
- [Ideas](docs/IDEAS.md) — hypotheses that are not committed work.
- [Agent guidance](AGENTS.md) — working rules for future repository sessions.
