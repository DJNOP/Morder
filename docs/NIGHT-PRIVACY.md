# Night privacy: technical comparison

- **Date:** 2026-12-28
- **Scope:** server behaviour at the `RoomManager` boundary, under the unchanged
  M1 rules and D-010
- **Not covered:** browser rendering, audio, physical phones, people in a room

## Question

Can the shared screen, or a phone that is not involved, tell from what the server
sends whether a Murderer acted, before the game announces the outcome?

## Method

Four fictional players hold fixed roles, with a hand-driven clock and a scheduler
that never fires by itself. The game starts at 1000 ms. The Doctor protects the
Civilian and the Sheriff investigates the Murderer. The Sheriff disconnects at
2200 ms and reconnects at 2600 ms in every variant.

| Variant | Difference | Morning |
| --- | --- | --- |
| A, protected kill | Murderer selects the Civilian and confirms | Nobody died |
| B, no kill | Murderer does nothing | Nobody died |
| Control, unprotected kill | Murderer as in A; Doctor protects themselves | Civilian eliminated |

Phases change at 31000, 37000 and 43000 ms. Traces are compared as logical time
plus complete payload, in order.

```powershell
npm.cmd run test --workspace @morder/server -- tests/night-privacy.test.ts
```

## Findings and fixes

| Finding before the change | Now |
| --- | --- |
| Host traces for A and B already matched. | Unchanged; pinned by test 1. |
| Every private action pushed a state update to every phone. The Civilian received 8 updates in A and 6 in B, so the count revealed activity although the content did not. | 4 in both, one per phase. A night change is pushed only to living, connected teammates; the actor gets the acknowledgement. Ballots push to nobody else. |
| Repeating a select or confirm pushed again. | Same acknowledgement, no push. |
| At or after a deadline, an action was still accepted until the timer callback ran. | Rejected as `invalid_phase` by the server clock. The rejection does not advance the phase. On-time unconfirmed choices still count. |
| A reconnect at 37000 ms could return the expired investigation until the callback ran. | A valid reconnect detaches any old socket, performs the overdue transition for the whole room, then restores the current view. The connection change and new phase reach the shared screen as one update; an ordinary reconnect still sends its usual update. A replaced socket gets nothing from the new phase, and the superseded callback does nothing. |

The unprotected kill first differs from B at 37000 ms, the correct announcement.

## Player order must not reveal roles

**Independently reviewed candidate correction.** The game stored players in
the shuffled order used to deal roles: Murderers first, then Doctors, Sheriffs and
Civilians. Target and voting lists followed that order, so comparing a phone's list
with the public join order could reveal roles, without sending another player's role as a field.

Roles are still dealt by the same shuffle with the same number of random draws. The
players are then stored in join order, so every list follows it. Filtered lists keep
the relative order of the remaining players, and the final reveal is now also in join
order. Who may be targeted, authorization, consensus and win rules are unchanged.

```powershell
npm.cmd run test --workspace @morder/server -- tests/role-order.test.ts
```

| Check, seats joining as A, B, C, D | Before | Candidate |
| --- | --- | --- |
| Doctor's night list and every voter's list, live and after reconnect, in four different deals | Join order in 0 of 4 deals | 4 of 4 |
| Exact role per seat, and three random draws per game | As expected | Same |
| Eight seats with two Murderers and two Doctors: night lists of both teams | Deal order | Join order |

The same test confirms that the Sheriff cannot pick themselves, a Murderer cannot pick
their team, a Doctor can pick themselves, and an eliminated player is no longer a target.

## Independent loopback check

An independent comparison used real Socket.IO connections over loopback on
the base and the final candidate:

| Observation | Before | After |
| --- | --- | --- |
| Public payload sequence at 31000, 37000 and 43000 ms, A against B | Identical | Identical |
| Extra pushes to the Civilian caused by private actions, A / B | 4 / 2 | 0 / 0 |

The loopback check confirms message delivery through the real transport. Test 6
also covers reconnect at the deadline. Wi-Fi, browser rendering and physical
phones still require separate checks.

## Remaining limits on the server side

- If the timer callback is late and nobody reconnects, phones that are already
  connected get no new state until it runs. Late actions are still refused, and the
  phone hides an expired night view itself (see below).
- The committed tests compare events leaving `RoomManager`. Packet timing and size
  on the network are not measured. An acting phone necessarily has its own traffic.
- Deadlines use the server's wall clock. A clock adjustment during a game moves
  them.
- A disconnect is public by design: the shared screen shows connection state.

## Phone view: candidate correction (issue #10)

Unit tests cover the first screen and hiding at the exact deadline. An independent
Edge replay over real loopback Socket.IO connections confirmed room switching,
same-room resume, and neutral display on loss of connection and at expiry.
A phone with an advanced clock could still vote while the server accepted votes.
Physical-device checks remain part of the social playtest.

- **Lost connection:** on a disconnect, or when the browser reports offline, the phone
  replaces the game view with a neutral waiting message without controls. The view
  returns only after the server accepts a new reconnect. State pushed before that
  answer is ignored, and commands are not queued while offline.
- **Replaced phone:** a page disconnected by the server stays neutral and does not
  reconnect by itself, so two tabs cannot keep taking the place from each other.
- **Expired night view:** role, team, targets and the Sheriff result disappear at the
  deadline by the phone's own clock, even if the next state is late. The clock is also
  read when a view opens and when the page becomes visible again. Once hidden, the
  view stays hidden for that phase, even if the phone's clock is turned back.

Limits:

- **Clock skew:** both clients compare their own clock with the server deadline. A
  phone that runs fast hides night views and stops sending night selections early. If
  it is ahead by the whole window, the player never sees that view. A phone that runs
  slow keeps the view until the server's next state. Voting shows a wrong countdown
  but stays usable until the server closes it. The server alone decides whether an
  action counts.
- **Undetected loss:** if neither the browser nor the connection reports a loss, the
  view stays until the deadline or the connection timeout.
- **Delivered data:** the server cannot recall what a phone has received. The
  correction concerns what is visible on the screen, not what is in browser memory.

## Client findings from source inspection only

Nothing below was observed in a browser or on a device.

- **Different phones at night:** special roles see target cards, team selections
  and a confirm button; Civilians see text only. Only the Sheriff may get a result
  panel, and eliminated players have a separate screen. Light, tapping and
  reactions can therefore reveal a role even though the server traces match.
- **Speech, audio and vibration:** the clients contain no such calls, so there is no
  sound cue to compare and none to cover the sound of tapping.
- **Motion:** the stylesheets define no animations or transitions, and no
  reduced-motion rule.

Whether people can actually read these signals is a question for the physical
playtest.

## Criteria for later visual trials

These are evaluation criteria, not runtime behaviour or a chosen direction. Several
alternatives come first; Nicholas chooses. For a fair comparison, every alternative:

- plays the same round: same roles, actions, timing and outcome;
- has one clear focal point per phase;
- uses short text that can be read across the room;
- asks for few steps on the phone;
- gives an explicit cue that discussion has started; and
- works with reduced motion without losing information.

Rendered review and physical acceptance are recorded separately from these tests.

## Cost of resolving a night

```powershell
node --import tsx scripts/measure-night.mjs
```

One local run on Node 24.21.0, after the change: 60 batches of 200 nights after 20
warm-up batches, with fixtures built outside the timing. Every team agrees on a
target. The delivery column runs the real deadline callback: resolution, host and
all phone projections, and JSON serialization. Socket.IO and the network are
excluded. Values are microseconds per night, taken from batch averages.

| Players | Resolve, median (p95) | Resolve + projections + JSON, median (p95) |
| --- | --- | --- |
| 4 | 0.83 (2.17) | 7.58 (10.80) |
| 12 | 1.35 (2.04) | 18.43 (25.00) |
| 24 | 2.24 (6.79) | 36.09 (55.34) |

On the base, the same benchmark gave delivery medians of 8.19, 19.44 and
43.98 µs. Tail measurements vary between runs. This benchmark informs the Rust
decision and has no timing threshold.

The rules took a median of 0.83–2.24 µs per night on the candidate. Projection
and JSON accounted for most of the measured work. This gives no measured reason
to start a Rust experiment. If a future workload establishes a need, the pure
night resolution in `apps/server/src/game-engine.ts` is a possible entry point
for a synthetic trial on a standard GitHub-hosted runner.
