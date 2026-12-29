# Morder

Morder is a local, browser-based social deduction game for people gathered in
the same room. A computer or TV shows the public game while each player uses a
phone for private information and actions.

> The software runs the game, but the people in the room are the game.

## Current state

Use the [current status](docs/STATUS.md) to find the playable version,
what was verified, and the next playtest.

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
3. Follow [Join and start a round](#join-and-start-a-round).
4. Double-click `STOP_MORDER.cmd` when finished.

Start uses the existing `npm.cmd run dev` stack and waits until the server,
host, and phone app are listening before opening the browser. Starting again
does not create a duplicate stack; it reopens the host for the existing tracked
session.

Stop terminates only the exact process tree recorded for the Morder launcher.
It never kills Node or npm processes by image name, so Buzz and unrelated
projects are left alone. Temporary session metadata lives in the ignored
`.morder-runtime/` directory. Running Stop when Morder is already stopped is
safe.

## Action map

Include the device and phase when an action could refer to more than one
screen. Check the named implementation and test on your current revision.

| Screen and phase | Visible action | Source | Check |
| --- | --- | --- | --- |
| Shared TV, discussion | **Start afstemning** | [PhaseNotice](apps/host/src/PhaseNotice.tsx) renders the button. [App](apps/host/src/App.tsx) sends `HOST_START_VOTING_EVENT`. | [Village test](apps/host/src/village/village.test.tsx) “counts a timed discussion down and leaves an untimed one to the host”. [Server test](apps/server/tests/server.test.ts) “runs the four-role loop with authoritative public and private projections”. |
| Private phone, voting, after the vote is saved | **Lås stemme** | [ChoiceList](apps/controller/src/ChoiceList.tsx) shows the button. [GameScreen](apps/controller/src/App.tsx) sends `PLAYER_CONFIRM_SELECTION_EVENT`. | [Phone test](apps/controller/src/App.test.tsx) “lets a saved vote be locked, without filler about the deadline”. |
| Private phone, Nattevagt | **Vælg et hus** or tap a numbered house | [GameScreen](apps/controller/src/App.tsx) sends `PLAYER_CHOOSE_HOUSE_EVENT` for the house selected in [ChoiceList](apps/controller/src/ChoiceList.tsx). | [Phone test](apps/controller/src/App.test.tsx) “still names and marks the Nattevagt's own choice”. [Server test](apps/server/tests/server.test.ts) “guards appearance, timing and the Nattevagt by connection and by value”. |
| Private phone, voting | **Hvem skal ud?** or tap a name | [GameScreen](apps/controller/src/App.tsx) sends `PLAYER_SELECT_TARGET_EVENT` for the player chosen in [ChoiceList](apps/controller/src/ChoiceList.tsx). | [Phone test](apps/controller/src/App.test.tsx) “never shows whom the vote is for, while only the owner's screen reader is told”. |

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
4. Follow [Join and start a round](#join-and-start-a-round).

### Join and start a round

1. On the shared screen, select **Opret rum**. Scan the QR code on each phone
   or open the displayed join link on the same Wi-Fi.
2. Enter a name, select **Deltag**, then choose a figure and clothing colour.
   The player appears on the shared screen.
3. For an optional portrait, open **Tilføj et billede (valgfrit)**, choose
   **Tag billede** or **Vælg billede**, and select **Gem billede** after previewing.
4. When everyone has joined, select **Alle er med**, set **Roller** and **Tider**,
   then select **Start spillet**. Follow the instructions on the screen and phones.
   Existing players can reconnect. The roster and portraits lock when the host
   selects **Alle er med**.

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
4. Record product acceptance separately from technical review. Keep `Now` while
   acceptance is pending. Use the approved integration target and workflow for
   scoped deliveries. Releases and deployment require separate authorisation.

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
- [GitHub Project: Morder Development](https://github.com/users/DJNOP/projects/3)
  — lightweight `Done` / `Now` / `Next` / `Later` roadmap.
- [Decisions](docs/DECISIONS.md) — deliberately accepted choices.
- [Architecture](docs/ARCHITECTURE.md) — implemented boundaries and future constraints.
- [Buzz audit](docs/BUZZ_AUDIT.md) — evidence and explicit reuse classification.
- [Ideas](docs/IDEAS.md) — hypotheses that are not committed work.
- [Agent guidance](AGENTS.md) — working rules for future repository sessions.
