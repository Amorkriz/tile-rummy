// Build a compact public record. Snapshots also contain racks and private drafts.
// Only use the committed table, the public move and the player's opening flag.
export function publicMove(before, after, consecutive = true) {
  const last = after.last
  if (!last) return null
  const exact = Boolean(consecutive && before && !before.over &&
    before.gameNo === after.gameNo && before.turn === last.player &&
    before.players.length === after.players.length)
  const {player, count} = last
  const move = {
    player, count, kind: last.type, automatic: Boolean(last.automatic),
    exact, played: [], from: [], to: []
  }
  if (last.type !== 'play') {
    if (!count) move.kind = 'pass'
    return move
  }

  const played = new Set(last.played)
  move.played = after.table.flat().filter(id => played.has(id))
  if (!exact) {
    // The room API returns only the latest play. A skipped poll cannot tell
    // which earlier player moved old tiles, so don't attribute those changes.
    move.to = after.table.filter(row => row.some(id => played.has(id)))
    return move
  }
  const signature = row => row.slice().sort((a,b) => a-b).join(',')
  const oldRows = new Set(before.table.map(signature))
  const newRows = new Set(after.table.map(signature))
  move.from = before.table.filter(row => !newRows.has(signature(row)))
  move.to = after.table.filter(row => !oldRows.has(signature(row)))
  if (!before.players[player].opened && after.players[player].opened) move.kind = 'open'
  else if (move.from.length) {
    // An extension keeps all old sets intact. Merging or splitting sets,
    // including freeing a joker, changes the membership of at least one set.
    const oldSets = new Set(move.from.map(signature))
    const preserved = move.to.filter(row => oldSets.has(signature(row.filter(id => !played.has(id)))))
    move.kind = preserved.length === move.from.length ? 'extend' : 'rearrange'
  }
  return move
}

// Time before a local bot acts. Leave more reading time after complex plays.
// Online deadlines are authoritative and never use this scheduler.
export function botDelay(previous) {
  if (!previous) return 2200
  if (!previous.played.length) return 2350
  return Math.min(4200, 2700 + 105*previous.played.length +
    150*previous.to.length + (previous.kind === 'rearrange' ? 500 : 0))
}

export function pollDelay(room, hidden) {
  if (hidden) return 3500
  const game = room.game
  if (!game || game.over || !room.seats[game.turn]?.bot) return 850
  const following = (game.turn+1)%room.seats.length
  return room.seats[following].bot ? 500 : 850
}
