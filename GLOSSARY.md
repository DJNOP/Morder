# Glossary

Settled terms only. Rules live in [Decisions](docs/DECISIONS.md) and wire types in
`packages/shared`.

- **Shared screen (host):** the public browser everyone can see. Treated as
  inspectable, so it never receives a secret during play.
- **Phone (controller):** one player's private browser client.
- **Projection:** the state the server builds for one recipient. Public for the
  shared screen, private per player.
- **Role:** Murderer, Doctor, Sheriff or Civilian. The first three are special roles
  with a night action.
- **Team:** all living players with the same special role.
- **Consensus:** every living member of a team has selected the same valid target at
  the deadline. Without it the team has no effect.
- **Selection:** a player's current target or vote. It counts at the deadline even
  if unconfirmed.
- **Confirmation:** locks a player's own selection. It never ends a phase early.
- **Deadline:** the server time at which a timed phase closes. Actions at or after
  it are rejected.
- **Night actions:** the 30-second phase in which teams choose targets.
- **Night result:** the 6-second phase after night actions, still shown as night, in
  which only the Sheriff team may see its investigation.
- **Morning:** the 6-second phase that first announces the night's public outcome.
- **Discussion:** the untimed phase that ends when the host starts voting.
- **Eliminated:** out of the game. The player's role stays secret until the final
  reveal.
- **Home:** the house on the shared screen that belongs to one player for the whole
  game. Its place follows the public join order and never reveals a role. It stays
  when the player is eliminated.
- **Public moment:** what everyone may see at one point in a round. Night actions and
  night result are one public moment, so the shared screen never marks the private
  Sheriff window.
- **Reconnect capability:** the private token that restores the same player.
