# Project Dashboard

- **Updated:** 2026-12-28
- **Phase:** First real social playtest
- **Implementation state:** M1 implemented and technically verified; harbour-round
  draft candidate stacked on PR #12, not deployed, awaiting game, style and physical
  acceptance

## Current objective

Run the implemented four-role game with real people and learn whether it
creates useful face-to-face discussion without unacceptable interaction leaks,
confusion, timing friction, or local-network problems.

## Milestones

| Milestone | Goal | Status |
| --- | --- | --- |
| Foundation | Audit Buzz, define project records and architecture | Complete |
| M0a — Room and join foundation | Runnable host/player/server, rooms, names, lobby sync, reconnect | Complete |
| M0b — QR joining and LAN acceptance | Local QR, manual fallback, and real-phone same-Wi-Fi join | Complete |
| M0 — Multiplayer skeleton | Name, temporary photo, public lobby, reconnect, start/lock | Complete |
| M1 — Complete initial playable ruleset | Configurable Murderers, Doctors, Sheriffs, and Civilians through a complete game | Complete |
| First real social playtest | Test social behavior, leakage, usability, and desire for another round | Next |

## Current status

- Native npm workspaces now contain separate React/Vite host and phone clients,
  a Node/Socket.IO server, and a built shared TypeScript protocol package.
- `npm.cmd run dev` launches all three services after building shared contracts.
- `START_MORDER.cmd` launches that canonical development command in a dedicated
  window, waits for ports 3101/5183/5184 and the host page, then opens the host
  automatically. `STOP_MORDER.cmd` stops only the recorded Morder process tree.
  Repeated Start reuses the tracked session, and repeated Stop is harmless.
- Hosts create one ephemeral room with a random four-character code. Several
  rooms can coexist, and updates route only to the owning host.
- Players join by a validated room code and unique display name. The lobby has
  no fixed player capacity or four-slot presentation assumption.
- The host receives an explicitly constructed `PublicLobbyProjection`. A player
  receives only a private self/session response containing their reconnect
  capability. Internal room records are not shared protocol types.
- Reconnect capabilities live in the player browser's local storage. A refresh
  or brief interruption restores the same player, and a second use replaces the
  prior socket. Disconnected players remain reserved for the room lifetime;
  there is intentionally no short expiry policy yet.
- Host disconnect closes the room, invalidates reconnect capabilities, and
  notifies connected players. Server restart also loses all rooms.
- The server discovers usable LAN IPv4 candidates. The host shows a selectable
  room-specific URL using `?room=<code>` and a high-contrast SVG QR generated
  locally from that public URL. The player app prefills the code but still
  requires a display name. Manual URL and code entry remain available.
- A real phone successfully scanned the QR, reached the locally running player
  app over the same Wi-Fi, joined the room, and appeared in the host lobby.
  No address, room code, player name, or captured playtest data is retained.
- A joined phone can take or choose an image, preview a normalized JPEG, upload
  it over its own authenticated Socket.IO session, and replace it while the
  lobby is open. Normalization preserves aspect ratio, limits the long edge to
  512 px, and encodes JPEG at quality 0.82. The server independently requires
  JPEG data with a valid signature and a maximum payload of 400 KiB.
- Photo bytes live only in the authoritative in-memory room/player record. The
  public lobby contains only `photoVersion`; the host loads bytes from a scoped,
  versioned HTTP endpoint. Room closure or server restart deletes the bytes.
- The host can make the one-way server-authoritative `open` → `locked`
  transition. Photos remain optional. Locking rejects new joins and photo
  changes, keeps the roster fixed, and still permits valid existing-player
  reconnects without duplication. Phones receive only their own minimal state
  and the room status.
- After lock, the host configures exact counts of Murderers, Doctors, Sheriffs,
  and Civilians. The server rejects totals that do not match the roster, games
  without both sides, and configurations where Murderers already outnumber all
  non-Murderers.
- A focused server game engine owns random exact role assignment, legal
  targets, full living-team consensus, Doctor protection, Sheriff
  investigation, private voting, elimination, round progression, and strict
  win checks. Clocks, randomness, and scheduling are injected for deterministic
  tests without introducing a generic role or state-machine framework.
- The complete loop is implemented: night actions → private Sheriff result →
  public morning outcome → discussion → private voting →
  public vote outcome → next night or final result.
- Night and voting last 30 seconds unless the host changes them. Sheriff result, morning, and vote result
  each last 6 seconds. Phases never advance early when everyone acts.
- Current unconfirmed selections count at the deadline; confirming locks the
  choice. Missing/disagreeing special-role selections produce no team action,
  no vote is an abstention, and tied highest votes eliminate nobody.
- Public host and recipient-specific phone projections are constructed
  separately. Active host payloads contain no roles, targets, consensus,
  Sheriff results, or ballots. Living daytime phone projections are identical
  and secret-free; eliminated phones receive no later team/action information.
  Final roles are exposed only by the authoritative result projection.
- Game reconnects preserve identity and the currently authorized view,
  including that player's active selection/confirmation state.
- Night privacy, first technical slice (issue #8, unmerged candidate on
  `codex/morder-8-night-privacy`): private actions no longer push updates to
  uninvolved phones, repeated actions push nothing, late actions are rejected by
  the server clock, and reconnect cannot restore an expired private view. A further
  candidate correction keeps player lists in join order, because the previous order
  revealed the role deal. Rules, shared protocol, and UI are unchanged. Evidence and limits are in
  [Night privacy](NIGHT-PRIVACY.md).
- Current-flow corrections (issue #10, unmerged candidate on
  `codex/morder-room-flow`, stacked on the night-privacy candidate): a join link for
  another room no longer resumes the stored room; the phone hides its private view on
  connection loss and hides expired night views; and the roster cannot be locked with
  fewer than two players. The three browser journeys passed with synthetic players. See D-009 and [Night privacy](NIGHT-PRIVACY.md).
- Living village (candidate in draft PR #12, awaiting physical acceptance; stacked on
  the corrections above): during a game with up to 16 players the shared
  screen is a harbour square with one home per player. It is driven only by
  `PublicLobbyProjection`. More than 16 players get the plain roster. See D-011.
- Harbour round (draft candidate stacked on PR #12; not part of PR #12 itself). See
  D-012:
  - **Join:** a valid QR link asks only for the name. "Skift rum" opens the code field.
    After joining, the player can choose a figure and clothing colour. The photo is an
    optional extra below.
  - **Nattevagt:** every living phone shows a dark list of all living homes. The compared
    regular phone cases used the same controls for each role, with different words in one
    fixed-size private slot. The slot names a team by house number, and the checked
    16-seat cases showed no role-specific scrolling. Reading differences remain open.
  - **Phase lengths:** the host sets them under "Tider" after the roster is locked. The
    server owns the deadlines, and a discussion with a length opens the vote by itself.
  - **Picture:** new harbour with a fine gravel square, sky, boats and eight more houses.
    Doors and people share one perspective scale. The central voting message is now a strip with the time.
  - **Language:** both apps are in Danish, including lobby and setup.

  - **Townspeople:** each face is one undistorted drawing. Chest and hips follow the head,
    and seats move at different times.
  - **Art source:** the project's own generated drawings, processed with
    `apps/host/art/build-harbour.mjs`. The original PNG files are not in the repository.

  One action or message per phase, with the same round line on both screens:

  | Phase | Shared screen | Living player's phone |
  | --- | --- | --- |
  | Night (both phases) | Byen sover. Se på telefonen. | Choose one house, then wait for the morning |
  | Morning | One result: who died, or nobody | The same result |
  | Discussion | Tal sammen, the host's button, and the time if a length is set | Put the phone away |
  | Voting | Stem på din telefon, and the time | Choose in the list; the latest saved choice counts, locked or not. The phone then says only that the vote is saved or locked |
  | Vote result and end | The public outcome, then winner and roles | The same outcome, then the winner |

- Phase clock (unmerged candidate on `codex/morder-phase-countdown`, on top of the harbour
  round): the TV and the phones count down on the server's clock instead of their own.
  - **Sample:** each connection asks for `clock:sample` when it connects and when the page
    becomes visible again. The answer is one number from the clock that sets the deadlines.
    It holds no room, player, role or action, and nothing is sent to anyone else.
  - **On the device:** time then advances with `performance.now()`. The device's wall clock
    is not used. The visible countdown adds half the round trip, so its error is at most
    1.5 seconds. A reply that is slower than 3 seconds or is not a valid time is refused,
    and the device asks again after 1 second.
  - **Private night views:** the action list and the Sheriff result close at the earliest
    moment the server can have reached the deadline, and later taps are refused. After a
    slow reply they can close up to one round trip early, before the countdown reaches
    zero.
  - **Without a sample:** the TV shows no time. Night views show the same neutral text for
    every role, and that is never treated as expired. The ballot stays usable. When a night
    view has expired, a later sample does not bring it back.
  - **Long lists:** the title and the time stay at the top of the Nattevagt and the vote.
  - This replaces the "Clock skew" limit and the "phone's own clock" wording in
    [Night privacy](NIGHT-PRIVACY.md). The server still decides whether an action counts.
- Anonymous vote (unmerged candidate on `codex/morder-anonymous-vote`, on top of the phase
  clock): a saved vote can no longer be read over a shoulder.
  - **Receipt:** "Gemmer …", then "Stemme gemt" with "Lås stemme", then "Stemme låst". It
    never names the person, also after a change or a reconnect.
  - **List:** no row is marked, and the ballot has no tick boxes. After locking, all rows
    are dimmed alike. The choice is still given to the voter's own screen reader.
  - **Limits:** someone who watches the tap can still see where it lands, and the usual
    keyboard focus ring stays. A voter who forgets the choice can tap a name again.
  - The Nattevagt still names and marks its choice. Server, vote rules and shared screen
    are unchanged.
- The village's development-only test surface is `window.__morderScene` with
  `?scene-test=1`: `snapshot()` and `seek(seconds)` in the visible public phase. It
  is removed when the game view closes and is not part of a production build.
  Voting continues the discussion's movement, so its snapshot keeps the morning's
  public `focusSeat` and `outcome`.
- A physical phone camera photo was uploaded from the uncommitted local build,
  appeared correctly oriented on the host, and remained visible when the host
  locked the roster. Independent browser checks verified pre-lock refresh,
  connected-player lock notification, post-lock refresh/reconnect, rejection
  of a separate new-browser join, and an unchanged one-player roster. The live
  smoke scenario verified binary photo replacement and photo-preserving
  reconnect; those two behaviors were not separately observed on the physical
  phone.
- Morder uses ports 5183 (host), 5184 (player), and 3101 (server), avoiding the
  active Buzz development stack on 5173/5174/3001.
- The [Morder Development GitHub Project](https://github.com/users/DJNOP/projects/3)
  provides a concise `Done` / `Now` / `Next` / `Later` visual roadmap linked to
  this repository. This document remains the detailed source of truth.

## Verification status

| Check | Result |
| --- | --- |
| Dependency install | `npm.cmd install` completed; 91 packages audited, 0 vulnerabilities reported. |
| Type safety | `npm.cmd run typecheck` passed for all four workspaces. |
| Automated tests | `npm.cmd test` passed: 3 controller tests, 1 host test, 44 server/domain/integration tests, and 6 shared tests (54 total). |
| Night privacy slice (2026-12-28) | On the final candidate, 62 tests passed across all workspaces, including 8 focused night-privacy tests. All four typechecks passed. The loopback check, performance measurement and remaining browser and device checks are in [Night privacy](NIGHT-PRIVACY.md). |
| Player order correction (2026-12-28) | Independently reviewed candidate: 67 tests passed across all workspaces, including 5 new role-order tests that failed before the fix. All four typechecks passed. |
| Current-flow corrections (2026-12-28) | Candidate: 83 tests passed across all workspaces (18 controller, 1 host, 58 server, 6 shared), and all four typechecks passed. Reconnect, offline and clock-change behaviour on the phone is not covered by these tests. |
| Living village (2026-12-28) | Draft PR #12. On the original verified source, 127 tests, all four typechecks, and the production build passed. Nine synthetic Socket.IO games at 7, 14 and 16 players verified the public rendering, relative cue times and audio samples. Public outcomes changed the scene and sound. QR, a room photo, an unlocked vote after a phone reconnect, and the final reveal were checked in browsers. A physical-device playtest remains open. |
| Harbour round (2026-12-28) | Draft candidate stacked on PR #12. After the latest corrections 156 tests passed (29 controller, 53 host, 68 server, 6 shared), and all four typechecks and the production build passed. Tests cover the night screens across roles, bounded team text for the largest teams in a 16-player room, stable house numbers, one-tap choice, reconnect, deadline refusal, unchanged public state after private actions, phase lengths, and appearance guards. Independent browser play on the reviewed runtime source covered nine rounds with 7, 14 and 16 players. Night choices and votes were accepted from the phone interface, including reconnect checks. Different private actions with the same public outcome matched the TV phase, movement and audio samples. The 16-player scene was captured and reviewed at 720p. Physical viewing distance and seated-phone observations remain open. |
| Phase clock (2026-12-28) | Candidate: 181 tests passed (36 controller, 53 host, 70 server, 22 shared). All four typechecks and the production build passed. Tests cover a phone clock 45 seconds behind and ahead, wall-clock changes, late, invalid and unevenly delayed replies, replies from a lost connection, the neutral view without a sample, and the unchanged deadline after a reconnect over Socket.IO. The first version (`1937620`) passed independent browser checks of clocks 45 seconds off, reconnect, the vote, and scrolling and keyboard focus at 320 and 390 pixels. That review also found that private views closed late when only the reply was delayed. The correction is covered by automated tests and awaits a new browser check. |
| Anonymous vote (2026-12-28) | Candidate: 185 tests passed (40 controller, 53 host, 70 server, 22 shared). All four typechecks and the production build passed. Tests cover the receipt and the rows while saving, saved, changed and locked, a vote the server already holds, and the unchanged Nattevagt choice. The new phone view has not yet been checked in a browser or on a physical phone. |
| Production build | `npm.cmd run build` passed for shared, server, host, and controller. |
| Root development command | `npm.cmd run dev` launched server, host, and player services on the documented ports. |
| Windows launcher lifecycle | Verified stopped → Start → duplicate Start → Stop → harmless Stop → Start again. The host opened at `http://localhost:5183/`, all three endpoints responded, session metadata was cleaned, all Morder ports were released, and an unrelated Node process remained running. |
| Live smoke | `npm.cmd run smoke` passed against the running local services: M0 onboarding plus the production-timed four-role loop, private Sheriff result, public secret absence, night resolution, daytime, private voting, mid-vote reconnect, elimination, winner, and final reveal. |
| Browser flow | Independently completed a four-player game across isolated browser origins, including the advertised LAN URL. A second two-player run verified invalid setup feedback, active-night reconnect, tied unconfirmed selections returning to a new round without elimination, unique unconfirmed votes counting at the deadline, elimination, and final result. |
| Physical phone/LAN | The earlier M0 physical check remains valid: a real phone scanned the QR, joined over Wi-Fi, uploaded a camera photo, and appeared on the host. The complete M1 game has not yet been played on physical phones; that is part of the next social playtest. |

## Next task

Try the harbour-round draft candidate on a real TV with phones in the same room.
Check whether players can read long nameplates from their seats, follow the townspeople at
the current camera distance, and use Nattevagt without cues from phone brightness or reading time.
The server accepts more than 16 players and displays the plain roster for those rooms.

The camera distance is still an open decision, and the physical playtest has not been held.
The phase-clock candidate changes neither.

Issues #8 and #10 are technical review candidates. The current-flow candidate is stacked on the night-privacy candidate. Physical-device acceptance stays part of the social playtest below.

### First real social playtest

**Purpose:** Find out whether the technically complete game works socially with
real people in one room.

**Scope:**

- play at least one complete game with real people using the shared screen and
  physical phones;
- observe comprehension, local-network reliability, camera/photo friction,
  timing, discussion quality, voting flow, and desire for another round;
- specifically watch whether phone use, screen brightness, tap count, reactions,
  or eliminated-player behavior reveals roles; and
- record evidence and concrete follow-up decisions without expanding roles
  during the playtest task.

**Constraints:**

- no new roles, generalized rules system, accounts, persistence, matchmaking,
  deployment, or speculative polish;
- use the actual local repository and physical devices on the same network;
  and
- treat observations as evidence, not automatic feature commitments.

**Acceptance checks:**

- at least one complete physical-device game reaches a final result;
- notable confusion, friction, leaks, and social reactions are recorded;
- participants' willingness to play another round is captured; and
- the next concrete task is chosen from playtest evidence.

**Stop condition:** Stop after recording the playtest findings and selecting
one evidence-backed next task. Do not implement fixes or add roles in the same
task.

## Decisions

Only deliberate decisions are summarized here. Full records are in
[Decisions](DECISIONS.md).

- Morder is an in-person shared-screen game with browser phones as private
  controllers.
- The server is authoritative, and clients receive least-information
  projections.
- The first target is ephemeral local multiplayer without accounts or long-term
  photo storage.
- The M0a foundation uses separate React/Vite host and phone clients, a
  Node/Socket.IO authority, strict TypeScript, native npm workspaces, and
  Vitest.
- Lobby reconnect identities last for the in-memory room lifetime and replace
  an earlier socket; they are not permanent users.
- The host generates its QR locally from the public player URL and keeps manual
  URL/code entry as a fallback.
- Temporary photos are optional, normalized on the phone, bounded again by the
  server, kept only in room memory, and fetched separately from lobby state.
- Roster lock is a one-way server-owned transition that rejects new joins and
  photo changes while preserving valid reconnects.
- M1 uses host-configurable Murderer, Doctor, Sheriff, and Civilian counts and
  is followed immediately by the first real social playtest.

## Open questions

- What practical minimum and maximum player counts work socially for this
  configurable ruleset?
- When should a host be allowed to remove an abandoned lobby identity?
- Should host refresh close the room initially, or is host recovery required
  before the first social playtest?
- Is the current 512 px / 400 KiB photo treatment and initial fallback
  sufficient across the phones used in the first social playtest?
- Does the Nattevagt hide roles in practice, or do reading time and repeated taps still
  give them away?
- Are Doctor self-protection, repeated protection, full-team consensus, and no
  elimination on a tied vote good social rules in practice?
- Should disconnected or absent living players continue to block team
  consensus and remain eligible voters, as they do in the current prototype?

## Ideas / later

- Internet-hosted rooms and remote play.
- Permanent profiles or avatars.
- Additional roles and configurable rule sets.
- Matchmaking, progression, cosmetics, monetisation, or analytics.
- Native mobile/TV apps and production deployment.

These are deliberately not current scope and are not GitHub work items.

## Lightweight GitHub workflow

Use GitHub issues only for the one or few concrete tasks currently ready to be
worked. Each issue should contain purpose, context, scope, constraints,
acceptance checks, and a stop condition. Keep hypotheses in `docs/IDEAS.md` and
promote one only after a decision or playtest makes it actionable. Use the
[Morder Development project](https://github.com/users/DJNOP/projects/3) as the
lightweight visual overview; `docs/STATUS.md` remains the detailed source of
truth.

## Current workflow behavior

Current for this checkout (workflow PR [#5](https://github.com/DJNOP/Morder/pull/5),
branch `codex/workflow-controls-20261008`): agent startup reads this status and only
the relevant `PRODUCT`/`ARCHITECTURE`/`DECISIONS` sections; `.codex/config.toml`
no longer overrides model or effort, so user settings apply; and
`.github/workflows/ci.yml` (job `verify`: Node 24, `npm ci`, shared build,
typecheck, tests, production build; read-only permissions) is a real workflow
definition. Evidence: the exact-head review and a passing `verify` check on
`34e98b0` were recorded on 2026-10-08. The live smoke scenario is not part of CI.
Current integration status comes from the PR and Git, not from this file. No
scientific, rendered, or physical playtest acceptance is implied; the product
priorities and the next task above are unchanged.

The two candidate blocks below are dated historical checkpoints. Their
"unmerged", "not yet reviewed or published", and "next setup step" wording
described the state when they were written and is superseded by the note above.

## Workflow setup candidate — 2026-09-22 (historical)

Personal development guidance now records coherent work packages, ordinary corrections,
routine GitHub delivery, review before acceptance/integration, and separate rules/privacy,
rendered, and physical social-playtest evidence. The repository fallback was Terra Medium
(removal is proposed in the candidate below). Diff/link review passed; no app or physical
playtest was run for these documentation/configuration edits. This setup branch is a
review candidate and does not replace unpublished gameplay or accepted rule decisions
in the normal checkout. Next setup step: review the draft PR, authorise integration,
and load the resulting checkout in a new task. Product priorities above are unchanged.

## Workflow controls candidate — 2026-10-08 (historical checkpoint)

Unmerged candidate on `codex/workflow-controls-20261008` (base `b281be2`): adds
`.github/workflows/ci.yml` (Node 24; `npm ci`, shared build, typecheck, tests,
production build; `contents: read`; pull requests and pushes to `main`; job
`verify`), removes the model/effort overrides from `.codex/config.toml` so user
settings apply, and makes the AGENTS startup reading selective. The live smoke
scenario is not in CI because it needs running services. Not yet reviewed or
published; product status and the next task above are unchanged.
