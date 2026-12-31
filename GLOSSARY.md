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
- **Nattevagt (night watch):** what every living player does at night: choose one house
  from the same list of living players' homes. For a special role the chosen house is also
  its selection when the role may target it. Otherwise the choice has no effect.
- **Team:** all living players with the same special role.
- **Consensus:** every living member of a team has selected the same valid target at
  the deadline. Without it the team has no effect.
- **Selection:** a special role's current valid target, or a player's current vote. It counts at the deadline even
  if unconfirmed.
- **Confirmation:** locks a player's own vote. It never ends a phase early. The Nattevagt
  has none.
- **Anonymous vote:** only the shared outcome of a vote is announced, never who voted for
  whom or how many have voted. The voter's own phone confirms that the vote is saved or
  locked, without showing the name.
- **Deadline:** the server time at which a timed phase closes. Actions at or after
  it are rejected.
- **Phase length:** how long night actions, discussion and voting last. The host sets it
  before the game starts. A discussion without a length is manual.
- **Night actions:** the timed phase of the Nattevagt, in which teams choose targets.
- **Night result:** the 6-second phase after night actions, still shown as night, in
  which only the Sheriff team may see its investigation.
- **Morning:** the 6-second phase that first announces the night's public outcome.
- **Discussion:** the phase that ends when the host starts voting, or at its deadline if
  the host has given it a length.
- **Eliminated:** out of the game. The player's role stays secret until the final
  reveal.
- **Home:** the house on the shared screen that belongs to one player for the whole
  game. Its place follows the public join order and never reveals a role. It stays
  when the player is eliminated.
- **Appearance:** a player's public figure and clothing colour. The player may change it
  until the game starts. It never depends on the role.
- **House number:** a home's place in the public join order. It stays the same all game.
- **Public moment:** what everyone may see at one point in a round. Night actions and
  night result are one public moment, so the shared screen never marks the private
  Sheriff window.
- **Reconnect capability:** the private token that restores the same player.
