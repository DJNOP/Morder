# Current state

Moved from the README on 2026-12-10. This is the detailed list of what is
implemented; milestones, verification results, and the next task are in the
[status dashboard](STATUS.md).

M1, the complete initial four-role ruleset, is implemented and technically
verified:

- one command starts the host, phone/player client, and Socket.IO server;
- Windows launchers start the stack, open the host when it is ready, and stop
  only the tracked Morder process tree;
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
