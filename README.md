# Morder

Morder is a local, browser-based social deduction game for people gathered in
the same room. A computer or TV shows the public game while each player uses a
phone for private information and actions.

> The software runs the game, but the people in the room are the game.

## Current state

M1, the complete initial four-role ruleset, is implemented and technically
verified:

- one command starts the host, phone/player client, and Socket.IO server;
- Windows launchers build and serve the game, open the host when it is ready,
  and stop only the tracked Morder process;
- a host creates an ephemeral room with a short non-ambiguous code;
- the host shows a locally generated QR code, room-specific LAN join URL, and
  live public lobby;
- players join with a validated display name;
- a phone can take or choose a photo, preview a browser-normalized JPEG, upload
  it through its authenticated Socket.IO session, and replace it while the
  lobby is open;
- the host shows temporary player photos separately from lightweight lobby
  projections, with an initial fallback when no photo exists;
- joins and connection changes appear on the host without a refresh;
- a private reconnect capability restores the same player after refresh or a
  brief connection loss instead of creating a duplicate;
- multiple rooms are isolated, and the lobby has no four-player assumption;
- the host receives an explicit public projection while each phone receives
  only its own private session; and
- the host can authoritatively lock the roster; new joins and photo changes are
  then rejected while existing players may reconnect;
- the host configures exact counts of Murderers, Doctors, Sheriffs, and
  Civilians before starting;
- the server assigns roles, validates targets, resolves full living-team
  consensus, applies protection, runs Sheriff investigations, counts private
  votes, eliminates players, and determines the winner;
- fixed server-owned timers run night, Sheriff result, morning, voting, and
  vote result phases without advancing early;
- the shared screen receives no live roles, targets, consensus, Sheriff result,
  or ballots; living daytime phones receive the same role-neutral projection;
- current unconfirmed choices count at the deadline, confirmation locks a
  choice, abstentions count as no vote, and a tied highest vote eliminates
  nobody;
- reconnect restores the current authorized game view and any current personal
  selection; final roles are revealed on the shared screen only at game end;
  and
- host disconnect or server restart closes the ephemeral room and deletes its
  in-memory photos.

The single next task is the first real social playtest. There is still no
persistent storage, account system, matchmaking, deployment platform, or role
system beyond the four initial roles.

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
  morder-runtime.mjs  Serves the built game for the Windows launcher
  smoke-lobby.mjs     Live room/join/reconnect smoke scenario
START_MORDER.cmd       Double-click Windows launcher
STOP_MORDER.cmd        Project-specific Windows shutdown
```

The repository uses native npm workspaces without a monorepo framework.

## Start and stop Morder on Windows

Run `npm.cmd install` once before the first start. The game screens are in
Danish, so the button names below are too.

1. Double-click `START_MORDER.cmd` in the repository root.
2. Answer **Who should be able to join?** Press Enter for this computer only, or
   type the number of the home network your phones use. The question is skipped
   if the computer has no private network address.
3. Wait for the build to finish. The shared screen then opens at
   [http://127.0.0.1:5183](http://127.0.0.1:5183).
4. Select **Opret rum**, then let phones scan the displayed QR code.
5. Each player enters a name and selects **Deltag**. A photo is optional: open
   **Tilføj et billede (valgfrit)**, use **Tag billede** or **Vælg billede**,
   check the preview and select **Gem billede**.
6. When everyone is present, select **Alle er med** on the shared screen. Set
   the role counts and select **Start spillet**. New players and photo changes
   are now rejected, but existing players can still reconnect.
7. Follow the phase instructions on the shared screen and phones.
8. Double-click `STOP_MORDER.cmd` when finished. This closes every room.

Start makes a production build and serves it from one hidden Node process. It
does not use the development servers. Starting again while the game runs reopens
the shared screen without a new build or question. To change who can join, or to
play newer code, stop first and then start again.

Stop ends only the process that Start recorded, after checking that it is still
this folder's game. Other Node processes are left alone. The record lives in the
ignored `.morder-runtime/` directory. Running Stop when Morder is already stopped
is safe.

Two environment variables change the start when set to `1`. `MORDER_LOCAL_ONLY`
skips the question and keeps the game on this computer. `MORDER_SKIP_BROWSER`
leaves the browser closed and does not wait for a key press after an error. They
apply to the terminal where they are set:

```powershell
$env:MORDER_LOCAL_ONLY = "1"
$env:MORDER_SKIP_BROWSER = "1"
.\START_MORDER.cmd
```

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

After changing the Windows launcher, the runtime or a development address, also
run the launcher tests:

```powershell
npm.cmd run test:launcher
```

They build the shared package and the server, then check served files, addresses
and safe start and stop. They do not start the real game. The start and stop
checks run only on Windows. Neither `npm.cmd test` nor CI includes these tests.

## Play with phones on the local network

Phones can join only a game started with `START_MORDER.cmd` and a network chosen
in step 2 above. You can choose at most one network, and only before the game
starts. Connect the computer and the phones to the same trusted home network. Do
not choose a VPN or a public network.

| Part | This computer only | Network chosen |
| --- | --- | --- |
| Shared screen, port 5183 | `127.0.0.1` | `127.0.0.1` |
| Phone page, port 5184 | `127.0.0.1` | The chosen address |
| Game server, port 3101 | `127.0.0.1` | `127.0.0.1` and the chosen address |

The shared screen always stays on the computer. Players scan the QR code or open
the link shown under it. The link has the form
`http://<chosen-address>:5184/?room=<room-code>` and prefills the room code. If
the shared screen says **Linket virker kun på denne computer.**, the game was
started for this computer only. Stop it and start again with a network.

The SVG QR is generated in the host browser from that public join URL; no
external QR service or private reconnect capability is involved. Joining
from a real phone on the same Wi-Fi was verified with an earlier version. The
built game started by `START_MORDER.cmd` has so far been tested only on loopback.
Guest-network client isolation, VPN adapters, or a firewall can prevent access.

## Command-line development

```powershell
npm.cmd run dev
```

This starts the server and both Vite development servers on `127.0.0.1` with the
same three ports. Phones cannot connect to them. Open the shared screen at
[http://127.0.0.1:5183](http://127.0.0.1:5183) and the player link on the same
computer. Use a separate browser profile for each test player, because a browser
profile remembers one player.

Press Ctrl+C in the terminal to stop. `STOP_MORDER.cmd` does not stop development
servers. Stop the development servers before using `START_MORDER.cmd`, and the
other way round, because both need the same ports.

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
- [GitHub Project: Morder Development](https://github.com/users/DJNOP/projects/3)
  — lightweight `Done` / `Now` / `Next` / `Later` roadmap.
- [Decisions](docs/DECISIONS.md) — deliberately accepted choices.
- [Architecture](docs/ARCHITECTURE.md) — implemented boundaries and future constraints.
- [Buzz audit](docs/BUZZ_AUDIT.md) — evidence and explicit reuse classification.
- [Ideas](docs/IDEAS.md) — hypotheses that are not committed work.
- [Agent guidance](AGENTS.md) — working rules for future repository sessions.
