# Current status

## Playable baseline

- Use draft [#15](https://github.com/DJNOP/Morder/pull/15), branch
  `codex/morder-anonymous-vote`, at
  `f545f9829a289e1e7993a1b7bdff72cfc6e86bef`. It includes the four-role game,
  the shared TV and private phone phases, and an anonymous ballot.
- [Integration #16](https://github.com/DJNOP/Morder/pull/16) merged the
  village, harbour round and synchronized phase clock into
  `studio/integration` at `25a804a0`. It predates the anonymous ballot.
- #15 passed 185 tests, type checking and production builds. Browser checks
  covered the TV and private ballot at two phone widths. A separate set of 15
  synthetic Socket.IO rounds checked privacy. An earlier physical same-Wi-Fi
  check covered QR joining
  and photo onboarding. A full in-room round on the current version is pending.

Check `git rev-parse --show-toplevel`, `git branch --show-current`,
`git rev-parse HEAD` and `git status --short` before using the checks below.
For a clean documentation-only descendant, the following must list no files.

```powershell
git diff --name-only f545f9829a289e1e7993a1b7bdff72cfc6e86bef HEAD -- . ':(exclude)AGENTS.md' ':(exclude)README.md' ':(exclude)docs/STATUS.md'
```

A missing baseline commit, a dirty checkout or a changed runtime requires
fresh verification.

## Focused checks

Build the shared package first with `npm.cmd run build --workspace @morder/shared`.
Run the applicable test from the repository root.

| Area | Source | Test command |
| --- | --- | --- |
| Night privacy and private actions | [Game engine](../apps/server/src/game-engine.ts) | `npm.cmd run test --workspace @morder/server -- tests/night-privacy.test.ts` |
| Server deadlines and clock | [Clock](../packages/shared/src/server-clock.ts) | `npm.cmd run test --workspace @morder/shared -- tests/server-clock.test.ts` |
| Anonymous phone ballot | [Choice list](../apps/controller/src/ChoiceList.tsx) | `npm.cmd run test --workspace @morder/controller -- src/App.test.tsx` |
| Public square and house placement | [Village](../apps/host/src/village/Village.tsx) | `npm.cmd run test --workspace @morder/host -- src/village/village.test.tsx -t Torvet` |

For a negative control, the night suite pairs a protected kill with no kill
and compares public traces. An unprotected kill first changes the trace at
morning. The clock suite checks that an expired private view stays expired
even when the two directions of the network have different delays.

## Next playtest

The earlier square layouts and painted street were set aside after visual
review. Local design tests now compare two original styles in a running room.
Check contact with the ground, whole figures in frame, and continuity into
discussion and voting. A full in-room round with physical phones and a TV is
still needed to assess phone tapping and gaze, readability, timing and pacing.

See [decisions](DECISIONS.md) and [ideas](IDEAS.md) for accepted behaviour and
future proposals. The [previous dated status](https://github.com/DJNOP/Morder/blob/f545f9829a289e1e7993a1b7bdff72cfc6e86bef/docs/STATUS.md)
retains the milestone and verification history.
