import { tile, meld, validate } from './engine.js'

// Plan with counts of faces, so two copies of a tile do not double every branch.
// Assign the physical tile ids only after choosing a move.
const WILD = 52
const face = id => {
  const t = tile(id)
  return t.joker ? WILD : 13 * t.color + t.value - 1
}
const counts = () => new Int16Array(WILD + 1)
const lists = () => Array.from({ length: WILD + 1 }, () => [])
const penalty = f => f === WILD ? 30 : f % 13 + 1
const jokerIds = [104, 105, 158, 159]
function inspect(faces) {
  let wilds = 0
  return meld(faces.map(f => f === WILD ? jokerIds[wilds++] : f))
}

// Any run of six or more tiles can be partitioned into runs of size 3–5.
// Generate every such short run and group, including alternate joker positions.
function patterns() {
  const all = new Map()
  function add(faces) {
    const key = faces.join(',')
    if (all.has(key)) return
    const wilds = faces.filter(f => f === WILD).length
    if (wilds > jokerIds.length) return
    const points = inspect(faces).points
    all.set(key, { faces, wilds, points })
  }
  for (let n = 3; n <= 5; n++) {
    for (let f = 0; f < WILD; f++) {
      if (f % 13 + n > 13) continue
      for (let mask = 0; mask < (1 << n); mask++) {
        add(Array.from({ length: n }, (_, i) => mask & (1 << i) ? WILD : f + i))
      }
    }
  }
  for (let v = 0; v < 13; v++) {
    for (let mask = 0; mask < 16; mask++) {
      const numbers = [v, v + 13, v + 26, v + 39].filter((_, c) => mask & (1 << c))
      for (let n = Math.max(3, numbers.length); n <= 4; n++)
        add([...numbers, ...Array(n - numbers.length).fill(WILD)])
    }
  }
  return [...all.values()].sort((a, b) =>
    b.faces.length - a.faces.length || b.points - a.points)
}

const options = patterns()
function available(pattern, supply) {
  if (pattern.wilds > supply[WILD]) return false
  for (const f of pattern.faces) if (supply[f] < 1) return false
  return true
}

// First find disjoint sets entirely on the rack. Count the *represented*
// number for jokers and evaluate the 30-point condition over all sets together.
function pack(hand, length, threshold) {
  const choices = options.filter(p => available(p, hand))
  const rows = []
  let best = [], bestSize = 0, bestPoints = 0, budget = 15000
  function visit(start, size, points) {
    if (points >= threshold && (size > bestSize || size === bestSize && points > bestPoints)) {
      best = rows.slice()
      bestSize = size
      bestPoints = points
    }
    if (length - size < 3) return
    for (let i = start; i < choices.length && bestSize < length && --budget > 0; i++) {
      const p = choices[i]
      if (!available(p, hand)) continue
      for (const f of p.faces) hand[f]--
      rows.push(p.faces)
      visit(i, size + p.faces.length, points + p.points)
      rows.pop()
      for (const f of p.faces) hand[f]++
    }
  }
  visit(0, 0, 0)
  return best
}

// A search step proposes a new meld, then opens only the existing table sets
// needed to supply it. A positive balance is a loose tile that MUST be covered.
// A negative balance uses the player's rack. Repeated values remain fungible.
function rearrange(table, hand, length) {
  const groups = table.map(row => row.map(face))
  const sources = lists()
  const supply = hand.slice()
  groups.forEach((row, i) => {
    for (const f of row) {
      if (!sources[f].includes(i)) sources[f].push(i)
      supply[f]++
    }
  })
  const byFace = lists(), roots = []
  for (const p of options) {
    if (!available(p, supply)) continue
    const faces = p.faces
    let count = Math.min(hand[WILD], p.wilds)
    for (const f of faces) {
      if (f === WILD) continue
      byFace[f].push(faces)
      if (hand[f]) count++
    }
    if (p.wilds) byFace[WILD].push(faces)
    if (count) roots.push({ faces, priority: 10 * count - faces.length })
  }
  roots.sort((a, b) => b.priority - a.priority)

  const balance = counts(), opened = new Set(), rows = []
  let best = null, bestRank = 0, won = false, limit, budget

  function propose(faces) {
    rows.push(faces)
    for (const f of faces) balance[f]--
    cover(faces)
    for (const f of faces) balance[f]++
    rows.pop()
  }

  function cover(faces) {
    // A deficit can be supplied by different table sets with matching faces.
    for (const f of faces) {
      if (balance[f] >= -hand[f]) continue
      if (opened.size >= limit) return
      for (const i of sources[f]) {
        if (opened.has(i)) continue
        opened.add(i)
        for (const g of groups[i]) balance[g]++
        cover(faces)
        for (const g of groups[i]) balance[g]--
        opened.delete(i)
        if (won || budget <= 0) break
      }
      return
    }

    let needed = -1, used = 0, points = 0
    for (let f = 0; f <= WILD; f++) {
      if (balance[f] > 0) {
        if (needed < 0 || byFace[f].length < byFace[needed].length) needed = f
      } else {
        used -= balance[f]
        points -= balance[f] * penalty(f)
      }
    }
    if (needed < 0) {
      // For equal plays prefer spending high tiles and leaving the board still.
      const rank = 5000 * used + 10 * points - opened.size
      if (used && rank > bestRank) {
        best = { rows: rows.slice(), opened: [...opened] }
        bestRank = rank
        won = used === length
      }
      return
    }
    for (const next of byFace[needed]) {
      if (won || --budget <= 0) break
      propose(next)
    }
  }

  // Iterative deepening gives simple extensions priority over complex splits.
  // A deterministic work bound keeps hint latency independent of the clock.
  for (limit = 1; limit <= Math.min(4, table.length) && !won; limit++) {
    budget = 9000 * limit
    for (const root of roots) {
      if (won || --budget <= 0) break
      propose(root.faces)
    }
  }
  if (best) return best

  // Even on an unusually crowded board, never overlook a simple extension
  // because a branch with several wildcards used up the search budget.
  for (let i = 0; i < table.length; i++) {
    for (let f = 0; f <= WILD; f++) {
      if (!hand[f]) continue
      for (const row of [[f, ...groups[i]], [...groups[i], f]]) {
        if (inspect(row)) return { rows: [row], opened: [i] }
      }
    }
  }
  return null
}

function install(table, rack, { rows, opened }) {
  const ids = lists()
  for (const i of opened) for (const id of table[i]) ids[face(id)].push(id)
  for (const id of rack) ids[face(id)].push(id)
  const added = rows.map(row => row.map(f => ids[f].shift()))

  // Rejoin adjacent short runs, retaining the represented numbers for jokers.
  for (let i = 0; i < added.length; i++) {
    for (let j = i + 1; j < added.length; j++) {
      const a = added[i], b = added[j]
      const run = [a.concat(b), b.concat(a)].find(row => {
        const info = meld(row)
        return info?.type === 'run' && info.points === meld(a).points + meld(b).points
      })
      if (run) {
        added[i] = run
        added.splice(j, 1)
        j = i
      }
    }
  }

  // Keep unaffected groups in place to make the move easy to follow visually.
  const result = table.slice()
  for (const i of opened) {
    const overlap = row => row.filter(id => table[i].includes(id)).length
    added.sort((a, b) => overlap(b) - overlap(a))
    result[i] = added.shift()
  }
  return result.filter(Boolean).concat(added)
}

/** Suggest one full turn using only the public table and the active rack. */
export function chooseMove(game) {
  const player = game.players[game.turn]
  const draw = { type: 'draw' }
  if (game.over || !player?.rack?.length) return draw
  let rack = player.rack
  let table = game.table
  const hand = counts()
  for (const id of rack) hand[face(id)]++
  const rows = pack(hand, rack.length, player.opened ? 0 : 30)
  let move = rows.length ? { rows, opened: [] } : null
  while (rack.length) {
    if (!move && player.opened && table.length) move = rearrange(table, hand, rack.length)
    if (!move) break
    const next = install(table, rack, move)
    const result = validate(game, next)
    if (!result.ok || result.played.length <= player.rack.length - rack.length) break
    table = next
    const used = new Set(result.played)
    rack = rack.filter(id => !used.has(id))
    if (!player.opened) break
    hand.fill(0)
    for (const id of rack) hand[face(id)]++
    move = null
  }
  return table === game.table ? draw : { type: 'play', table: table.map(row => row.slice()) }
}

// A hint is one group or one extension, based on the player's *current*
// arrangement. Keep the bot's full-turn strategy separate from this UI.
export function nextHint(game, table, rack) {
  if (game.over || !rack.length || table.some(row => !meld(row))) return null
  const opened = game.players[game.turn].opened
  const hand = counts()
  for (const id of rack) hand[face(id)]++
  const left = opened ? 0 : Math.max(0, 30 - validate(game, table).points)
  const rows = pack(hand, rack.length, left)
  if (rows.length) {
    const added = install(table, rack, { rows, opened: [] }).slice(table.length)
    added.sort((a,b) => meld(b).points - meld(a).points)
    return { table: [...table, added[0]], groups: [added[0]], kind: 'new' }
  }
  if (!opened) return null
  for (const id of rack) {
    for (const row of table) {
      for (const extended of [[...row, id], [id, ...row]]) {
        if (meld(extended)) {
          return { table: table.map(g => g === row ? extended : g), groups: [extended], kind: 'add' }
        }
      }
    }
  }
  const move = rearrange(table, hand, rack.length)
  if (!move) return null
  const next = install(table, rack, move)
  if (!validate(game, next).ok) return null
  // Advise one resulting set at a time. Apply linked changes only after
  // the last preview, so a half-shown split cannot cause a timeout penalty.
  return { table: next, groups: next.filter(row => !table.includes(row)), kind: 'split' }
}
