// 牌的 id 表示一张实体牌。两张同色同点的牌不能共用 id。
// 0–103 为两套数字牌，104、105 为百搭。5–6 人另加一套数字牌和两张百搭。
const tiles = Array.from({ length: 160 }, (_, id) => {
  const joker = id === 104 || id === 105 || id >= 158
  const offset = id >= 106 ? id - 106 : id % 52
  return Object.freeze({
    color: joker ? -1 : Math.floor(offset / 13),
    value: joker ? 0 : offset % 13 + 1,
    joker,
  })
})

export function tile(id) {
  return Number.isInteger(id) ? tiles[id] : undefined
}

// 顺组依照输入顺序判断，百搭在首、尾的含义不同。群组中百搭可代表任意缺色。
// 若多张百搭允许两种解释，采用分值较高的牌型，平分时优先顺组。
export function meld(ids) {
  if (!Array.isArray(ids) || ids.length < 3 || ids.length > 13
    || new Set(ids).size !== ids.length) return null
  const faces = ids.map(tile)
  if (faces.includes(undefined)) return null
  const index = faces.findIndex(face => !face.joker)
  const anchor = faces[index]
  const start = anchor ? anchor.value - index : 0
  const n = faces.length
  let best = null
  if (start >= 1 && start + n - 1 <= 13 && faces.every((f, i) =>
    f.joker || (f.color === anchor.color && f.value === start + i))) {
    best = {
      type: 'run',
      points: n * (2 * start + n - 1) / 2,
      values: faces.map((_, i) => start + i),
      colors: Array(n).fill(anchor.color),
    }
  }
  const value = anchor?.value ?? 13
  if (n <= 4 && (!best || best.points < n * value)) {
    const missing = new Set([0, 1, 2, 3])
    for (const f of faces) {
      if (!f.joker && (f.value !== value || !missing.delete(f.color))) return best
    }
    const available = missing.values()
    best = {
      type: 'group',
      points: n * value,
      values: Array(n).fill(value),
      colors: faces.map(f => f.joker ? available.next().value : f.color),
    }
  }
  return best
}

function shuffle(ids, rng) {
  for (let i = ids.length - 1; i > 0; --i) {
    const j = Math.floor(rng() * (i + 1))
    const temp = ids[j]
    ids[j] = ids[i]
    ids[i] = temp
  }
}

function deal(game, rng) {
  const pool = Array.from({ length: game.players.length > 4 ? 160 : 106 }, (_, i) => i)
  shuffle(pool, rng)
  // 抽先手只比数字，抽中百搭或与前面的座位同点就重抽。
  const firstDraw = []
  const seen = new Set([0])
  let starter = 0
  for (const id of pool) {
    const value = tile(id).value
    if (seen.has(value)) continue
    seen.add(value)
    firstDraw.push(id)
    if (value > tile(firstDraw[starter]).value) starter = firstDraw.length - 1
    if (firstDraw.length === game.players.length) break
  }
  shuffle(pool, rng)
  const players = game.players.map(player => ({
    ...player, rack: pool.splice(-14), opened: false,
  }))
  return {
    ...game, players, gameNo: game.history.length + 1,
    starter, firstDraw, turn: starter, table: [], pool, passes: 0,
    over: false, finished: false, winners: [], last: null,
  }
}

export function createGame(names, rounds = 1, rng = Math.random) {
  if (!Array.isArray(names) || names.length < 2 || names.length > 6)
    throw new Error('需要 2 至 6 位玩家')
  if (!Number.isSafeInteger(rounds) || rounds < 1 || !Number.isSafeInteger(rounds * names.length))
    throw new Error('轮数必须是正整数')
  const players = names.map(name => ({ name, score: 0, wins: 0 }))
  return deal({ players, rounds, history: [] }, rng)
}

function unchanged(old, ids, info) {
  if (!old || ids.length !== old.length) return false
  if (ids.every((id, i) => id === old[i])) return true
  return info.type === 'group' && meld(old)?.type === 'group' && ids.every(id => old.includes(id))
}

// 每次提交一张完整的新桌面。仅依赖本家手牌、公共牌和破冰状态，客户端也可实时预检。
// 桌上每个 id（含百搭）必须在新桌面合法出现且只出现一次，故可以拆组、换牌，
// 但不能把百搭留在手中，也不能借重排之名取走其他玩家的牌。
export function validate(game, table) {
  const played = []
  let points = 0
  const fail = error => ({ ok: false, error, points, played })
  if (game.over || game.finished) return fail('本局已结束')
  const player = game.players[game.turn]
  if (!player || !Array.isArray(player.rack)) return fail('请等到你的回合')
  if (!Array.isArray(table) || table.length > 160) return fail('桌面格式有误')
  const rack = new Set(player.rack)
  const previous = new Map()
  for (const row of game.table) {
    for (const id of row) previous.set(id, row)
  }
  const seen = new Set()
  for (let i = 0; i < table.length; ++i) {
    const row = table[i]
    if (!Array.isArray(row) || row.length < 3 || row.length > 13)
      return fail(`第 ${i + 1} 组需要 3 至 13 张牌`)
    let old
    for (const id of row) {
      if (seen.has(id)) return fail('同一张牌不能重复使用')
      if (previous.has(id)) old = previous.get(id)
      else if (!rack.has(id)) return fail('只能使用自己的手牌和桌上的牌')
      seen.add(id)
    }
    const info = meld(row)
    if (!info) return fail(`第 ${i + 1} 组不符合顺组或群组规则`)
    if (!player.opened && old && !unchanged(old, row, info))
      return fail('破冰回合只能用自己的手牌另组新牌组')
    for (let j = 0; j < row.length; ++j) {
      if (rack.has(row[j])) {
        played.push(row[j])
        points += info.values[j]
      }
    }
  }
  if (seen.size !== previous.size + played.length)
    return fail('桌上的牌都必须留在合法牌组中，换出的百搭也要立即使用')
  if (!played.length) return fail('请至少打出一张手牌')
  if (!player.opened && points < 30) return fail(`破冰还差 ${30 - points} 点`)
  return { ok: true, points, played }
}

function settle(game, blocked) {
  const { players, starter } = game
  const remaining = players.map(p =>
    p.rack.reduce((sum, id) => sum + (tile(id).joker ? 30 : tile(id).value), 0))
  const low = Math.min(...remaining)
  let winner = game.turn
  if (blocked) {
    // 封局最低点相同时从本局先手起按出牌顺序决定。
    winner = players.map((_, i) => ((starter ?? 0) + i) % players.length)
      .find(i => remaining[i] === low)
  }
  const scores = remaining.map(n => low - n)
  scores[winner] = scores.reduce((sum, score) => sum - score, 0)
  players.forEach((player, i) => {
    player.score += scores[i]
    if (i === winner) player.wins++
  })
  game.history.push({ winner, scores, remaining, blocked })
  game.over = true
  game.finished = game.gameNo >= game.rounds * players.length
  if (game.finished) {
    const wins = Math.max(...players.map(p => p.wins))
    const best = Math.max(...players.filter(p => p.wins === wins).map(p => p.score))
    game.winners = players.flatMap((p, i) => p.wins === wins && p.score === best ? [i] : [])
  }
}

// 到时只检查当前桌面。合法时复用正常出牌与结算流程，不能回退到更早的摆法。
export function advance(game, action, rng = Math.random) {
  const type = action?.type
  if (game.finished) throw new Error('本场比赛已结束')
  if (type === 'next') {
    if (!game.over) throw new Error('本局还未结束')
    return deal(structuredClone(game), rng)
  }
  if (game.over) throw new Error('本局已结束')
  if (type !== 'play' && type !== 'draw' && type !== 'timeout') throw new Error('未知操作')

  const next = structuredClone(game)
  const index = next.turn
  const player = next.players[index]
  const result = type === 'draw' ? null : validate(game, action.table)
  if (type === 'play' && !result.ok) throw new Error(result.error)
  if (result?.ok) {
    const used = new Set(result.played)
    player.rack = player.rack.filter(id => !used.has(id))
    player.opened = true
    next.table = action.table.map(row => row.slice())
    next.last = { type: 'play', player: index, count: used.size, played: result.played }
    if (type === 'timeout') next.last.automatic = true
    next.passes = 0
    if (!player.rack.length) settle(next, false)
  } else {
    const wanted = type === 'timeout' && action.dirty ? 3 : 1
    const drawn = next.pool.splice(-wanted)
    player.rack.push(...drawn)
    next.last = { type, player: index, count: drawn.length, played: [] }
    // 牌库空时，摸牌按钮即声明无牌可出。所有座位连续声明后封局。
    next.passes = drawn.length ? 0 : (next.passes ?? 0) + 1
    if (next.passes >= next.players.length) settle(next, true)
  }
  if (!next.over) next.turn = (index + 1) % next.players.length
  return next
}
