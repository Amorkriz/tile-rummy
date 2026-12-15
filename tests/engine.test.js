import test from 'node:test'
import assert from 'node:assert/strict'
import { advance, createGame, meld, tile, validate } from '../engine.js'

const R = n => n - 1
const B = n => n + 12
const O = n => n + 25
const K = n => n + 38
const J = 104
const JJ = 105
const draw = { type: 'draw' }
const next = { type: 'next' }
const play = table => ({ type: 'play', table })

function scenario(table, rack, opened = true) {
  const state = createGame(['甲', '乙'], 1, () => 0)
  const occupied = new Set([...table.flat(), ...rack])
  const pool = Array.from({ length: 106 }, (_, i) => i).filter(id => !occupied.has(id))
  state.players[0] = { ...state.players[0], rack, opened }
  state.players[1].rack = pool.splice(-14)
  return { ...state, table, pool, turn: 0 }
}

function checkInventory(state) {
  const xp = state.players.length > 4
  const all = [...state.table.flat(), ...state.pool, ...state.players.flatMap(p => p.rack)]
  assert.deepEqual(all.sort((a, b) => a - b), Array.from({ length: xp ? 160 : 106 }, (_, i) => i))
  assert.equal(all.filter(id => tile(id).joker).length, xp ? 4 : 2)
  for (let color = 0; color < 4; color++) {
    for (let value = 1; value <= 13; value++) {
      const count = all.filter(id => tile(id).color === color && tile(id).value === value).length
      assert.equal(count, xp ? 3 : 2)
    }
  }
}

function returnOtherTiles(state) {
  const used = new Set(state.players.flatMap(p => p.rack))
  state.pool = Array.from({ length: 106 }, (_, i) => i).filter(id => !used.has(id))
}

test('每人发 14 张，抽先手的牌已归还，经典和扩展整副牌点色及数量正确', () => {
  for (let seats = 2; seats <= 6; seats++) {
    const names = Array.from({ length: seats }, (_, i) => String(i))
    for (const random of [0, 0.3, 0.7, 0.99999999]) {
      const state = createGame(names, 2, () => random)
      checkInventory(state)
      assert.equal(state.rounds, 2)
      assert.equal(state.pool.length, (seats < 5 ? 106 : 160) - 14 * seats)
      assert.ok(state.players.every(p => p.rack.length === 14 && !p.opened && !p.score && !p.wins))
      const points = state.firstDraw.map(id => tile(id).value)
      assert.equal(points.length, seats)
      assert.equal(new Set(points).size, seats)
      assert.ok(!points.includes(0))
      assert.equal(state.starter, points.indexOf(Math.max(...points)))
      assert.equal(state.turn, state.starter)
    }
  }
  for (const names of [[], ['甲'], Array(7).fill('甲')]) assert.throws(() => createGame(names))
  for (const rounds of [0, -2, 0.5, Infinity]) assert.throws(() => createGame(['甲', '乙'], rounds))
})

test('所有合法顺组的颜色、起止、长度及百搭位置', () => {
  for (const color of [R, B, O, K]) {
    for (let start = 1; start <= 11; ++start) {
      for (let end = start + 2; end <= 13; end++) {
        const values = Array.from({ length: end - start + 1 }, (_, i) => start + i)
        const ids = values.map(color)
        for (let j = -1; j < ids.length; j++) {
          const row = ids.slice()
          if (j !== -1) row[j] = J
          assert.deepEqual(meld(row), {
            type: 'run', values, colors: ids.map(id => tile(id).color),
            points: values.reduce((a, b) => a + b),
          })
        }
      }
    }
  }
})

test('群组要求三、四色同点，百搭可补缺色，多种解释按最高分', () => {
  for (let n = 1; n <= 13; n++) {
    for (const row of [[O(n), B(n), R(n)], [B(n), O(n), R(n), K(n)], [J, R(n), K(n)]]) {
      const group = meld(row)
      assert.equal(group.type, 'group')
      assert.equal(group.points, n * row.length)
      assert.equal(new Set(group.colors).size, row.length)
    }
  }
  assert.equal(meld([R(10), J, JJ]).points, 33)
  assert.equal(meld([J, JJ, R(10)]).points, 30)
  assert.equal(meld([J, JJ, 158, 159]).points, 52)
})

test('拒绝回绕、越界、混色顺组、重复颜色、散牌和错误 id', () => {
  for (const row of [
    [B(12), B(13), B(1)], [B(12), B(13), J], [J, O(1), O(2)],
    [B(3), B(2), B(1)], [B(1), R(2), B(3)], [K(3), K(5), K(6)],
    [R(3), R(3) + 52, O(3)], [R(2), B(2), O(2), K(2), J],
    [R(1), J, J], [R(1), B(1)], [K(1)], [], null, {},
    [B(1), B(2), -1], [160, B(2), B(3)], ['0', R(2), R(3)],
  ]) assert.equal(meld(row), null)
})

test('可合计多组破冰，百搭按代表牌计，破冰时不得碰桌牌或利用现有牌组凑分', () => {
  const pre = [R(7), B(7), O(7)]
  const first = [B(3), B(4), B(5)]
  const second = [K(5), J, K(7)]
  const high = [R(10), O(10), K(10)]
  const game = scenario([pre], [...first, ...second, ...high, K(7) + 52], false)
  const under = validate(game, [pre, first])
  assert.equal(under.ok, false)
  assert.equal(under.points, 12)
  const legal = [second, pre.slice().reverse(), first]
  assert.deepEqual(validate(game, legal), { ok: true, points: 30, played: [...second, ...first] })
  assert.equal(validate(game, [pre, high]).ok, true)
  assert.equal(validate(game, [[...pre, K(7)], high]).ok, false)
  const after = advance(game, play(legal))
  assert.equal(after.players[0].opened, true)
  assert.equal(after.players[1].opened, false)
  assert.equal(after.turn, 1)
  assert.deepEqual(after.players[0].rack, [...high, K(7) + 52])
  const back = advance(after, draw)
  assert.equal(validate(back, [[...pre, K(7) + 52], first, second]).ok, true)
  checkInventory(back)
})

test('破冰时不得改变桌上顺组百搭的位置、换走桌牌或交换同点同色副本', () => {
  const old = [J, R(2), R(3)]
  const opening = [O(10), K(10), B(10)]
  const state = scenario([old], [R(1), R(3) + 52, ...opening], false)
  assert.equal(validate(state, [old, opening]).ok, true)
  assert.equal(validate(state, [[R(2), R(3), J], opening]).ok, false)
  assert.equal(validate(state, [[R(1), R(2), R(3)], [...opening, J]]).ok, false)
  assert.equal(validate(state, [[J, R(2), R(3) + 52], opening]).ok, false)
})

function example(name, table, rack, end) {
  test(name, () => {
    const state = scenario(table, rack)
    const snapshot = structuredClone(state)
    const result = validate(state, end)
    assert.ok(result.ok, result.error)
    assert.deepEqual(new Set(result.played), new Set(rack))
    const after = advance(state, play(end))
    assert.deepEqual(state, snapshot)
    assert.deepEqual(after.table, end)
    assert.notEqual(after.table[0], end[0])
    assert.equal(after.over, true)
    assert.equal(after.history[0].winner, 0)
    assert.equal(after.last.count, rack.length)
    checkInventory(after)
  })
}

// 对应两本说明书第 2、3 页的六种重组。
example('同时接入顺组和群组',
  [[B(4), B(5), B(6)], [O(8), R(8), K(8)]], [B(3), B(8)],
  [[B(3), B(4), B(5), B(6)], [O(8), R(8), K(8), B(8)]])
example('取出四色群组的一张另组顺组',
  [[B(4), R(4), K(4), O(4)]], [B(3), B(5), B(6)],
  [[B(3), B(4), B(5), B(6)], [R(4), K(4), O(4)]])
example('顺组接尾后取首牌另组群组',
  [[B(8), B(9), B(10)]], [B(11), K(8), O(8)],
  [[B(9), B(10), B(11)], [B(8), K(8), O(8)]])
example('使用同色同点另一张分拆顺组',
  [[R(4), R(5), R(6), R(7), R(8)]], [R(6) + 52],
  [[R(4), R(5), R(6)], [R(6) + 52, R(7), R(8)]])
example('拆分顺组和群组再合并',
  [[O(1), O(2), O(3), O(4)], [B(1), K(1), R(1), O(1) + 52]], [B(1) + 52],
  [[K(1), B(1), O(1) + 52], [O(2), O(3), O(4)], [B(1) + 52, R(1), O(1)]])
example('拆分三个顺组形成三群一顺',
  [[O(5), O(6), O(7)], [R(5), R(6), R(7)], [K(5), K(6), K(7), K(8), K(9)]], [K(10), B(5)],
  [[B(5), O(5), R(5), K(5)], [O(6), R(6), K(6)], [O(7), R(7), K(7)], [K(8), K(9), K(10)]])

// 第 3、4 页换百搭的示例均补上回合结束前的合法去向。
for (const [color, colors] of [['黑', [K(3)]], ['橙', [O(3)]], ['黑和橙', [K(3), O(3)]]]) {
  example('用' + color + '色手牌补群组缺色并重用百搭',
    [[R(3), B(3), J]], [...colors, B(11), B(13)],
    [[R(3), B(3), ...colors], [B(11), J, B(13)]])
}
example('拆为两个顺组并重用百搭',
  [[R(2), R(3), J, R(5), R(6)]], [R(1), R(7), O(9), O(10)],
  [[R(1), R(2), R(3)], [R(5), R(6), R(7)], [O(9), O(10), J]])
example('从另一端延长顺组并重用百搭',
  [[B(6), B(7), J]], [B(5), R(3), B(3)],
  [[B(5), B(6), B(7)], [R(3), B(3), J]])
example('把桌牌分别移入两个群组并重用百搭',
  [[K(1), K(2), J], [B(1), O(1), R(1)], [B(2), O(2), R(2)]], [O(5), B(5)],
  [[K(1), B(1), O(1), R(1)], [K(2), B(2), O(2), R(2)], [O(5), B(5), J]])
example('用其他桌牌换出百搭，新组不一定要包含本家手牌',
  [[R(3), B(3), J], [K(3), K(4), K(5), K(6)], [O(7), O(8), O(9), O(10), O(11)]], [K(7)],
  [[R(3), B(3), K(3)], [K(4), K(5), K(6), K(7)], [O(7), O(8), J], [O(9), O(10), O(11)]])

test('不能只调桌牌、藏百搭、借用陌生牌、重复利用或留下散牌；错误提交不改局面', () => {
  const old = [K(1), K(2), J]
  const more = [B(7), B(8), B(9)]
  const game = scenario([old], [...more, K(3)])
  const copy = structuredClone(game)
  for (const end of [
    [old], [more], [[K(1), K(2), K(3)], more], [old, more, more],
    [old, [...more, B(10)]], [old, more, [K(3)]], [old, null], 'x', null,
  ]) {
    assert.equal(validate(game, end).ok, false)
    assert.throws(() => advance(game, play(end)))
  }
  assert.deepEqual(game, copy)
  assert.throws(() => advance(game, next))
  assert.throws(() => advance(game, { type: 'deal' }))
})

test('摸牌立即换人，普通超时摸一张，未完成操作恢复后罚摸三张，最多摸至库空', () => {
  const state = createGame(['甲', '乙', '丙'], 1, () => 0)
  for (const [action, count] of [
    [draw, 1], [{ type: 'timeout', dirty: false }, 1], [{ type: 'timeout', dirty: true }, 3],
  ]) {
    const start = state.turn
    const after = advance(state, { ...action, table: [[J]] })
    assert.equal(after.turn, (start + 1) % 3)
    assert.equal(after.players[start].rack.length, 14 + count)
    assert.equal(after.last.count, count)
    assert.deepEqual(after.table, state.table)
    assert.deepEqual(after.last.played, [])
    assert.equal(after.pool.length, state.pool.length - count)
    checkInventory(after)
  }
  const low = advance({ ...state, pool: [J, JJ] }, { type: 'timeout', dirty: true })
  assert.equal(low.last.count, 2)
  assert.equal(low.passes, 0)
})

test('牌库空后继续，出牌清零连续过牌；封局按与最低余牌差计分，百搭 30 点', () => {
  let state = createGame(['甲', '乙', '丙'])
  state.pool = [O(2)]
  state.turn = 0
  state.players[0].rack = [R(2)]
  state.players[1].rack = [K(1), J]
  state.players[2].rack = [B(9), B(10), B(11), B(1)]
  state = advance(state, draw)
  assert.equal(state.passes, 0)
  state = advance(state, draw)
  assert.equal(state.passes, 1)
  state = advance(state, play([[B(9), B(10), B(11)]]))
  assert.equal(state.passes, 0)
  state = advance(advance(state, draw), draw)
  assert.equal(state.over, false)
  state = advance(state, draw)
  assert.deepEqual(state.history[0], {
    blocked: true, winner: 2, remaining: [4, 31, 1], scores: [-3, -30, 33],
  })
  assert.equal(state.finished, false)
  assert.throws(() => advance(state, draw))
  const second = advance(state, next)
  assert.equal(second.gameNo, 2)
  assert.equal(second.passes, 0)
  assert.equal(second.players[2].wins, 1)
  assert.ok(second.players.every(p => !p.opened))
  checkInventory(second)
})

test('封局最低点并列时从先手开始判定，所有人同点时本局均为 0 分', () => {
  let state = scenario([], [R(6)])
  state.players[1].rack = [B(6)]
  state.pool = []
  state.starter = 1
  state = advance(advance(state, draw), draw)
  assert.equal(state.history[0].winner, 1)
  assert.deepEqual(state.history[0].scores, [0, 0])
})

test('复算说明书四人一轮四局计分表，核验累计、守恒和冠军', () => {
  let state = createGame(['甲', '乙', '丙', '丁'])
  const expected = [[24, -5, -16, -3], [-6, -11, 22, -5], [-32, -13, -2, 47], [-10, -25, 41, -6]]
  for (const [i, scores] of expected.entries()) {
    if (i) state = advance(state, next)
    assert.equal(state.gameNo, i + 1)
    state.turn = scores.findIndex(s => s > 0)
    const final = [B(11) + 52, B(12) + 52, B(13) + 52]
    scores.forEach((score, idx) => {
      const rack = []
      let left = -score
      for (let n = 13; left > 0; n--) {
        if (n > left) continue
        rack.push(idx * 13 + n - 1)
        left -= n
      }
      state.players[idx].rack = score > 0 ? final : rack
    })
    returnOtherTiles(state)
    state = advance(state, play([final]))
    checkInventory(state)
    assert.equal(state.over, true)
    assert.equal(state.finished, i === 3)
    assert.deepEqual(state.history[i].scores, scores)
    assert.equal(state.players.reduce((sum, p) => sum + p.score, 0), 0)
  }
  assert.deepEqual(state.players.map(p => p.score), [-24, -54, 45, 33])
  assert.deepEqual(state.players.map(p => p.wins), [1, 0, 2, 1])
  assert.deepEqual(state.winners, [2])
  assert.throws(() => advance(state, next))
})

test('先比胜局再比积分，两者相同并列；轮数乘人数决定总局数', () => {
  for (const [gameWinners, losses, winners] of [
    [[0, 0, 0, 1], [1, 1, 1, 30], [0]],
    [[0, 0, 1, 1], [1, 2, 3, 30], [1]],
    [[0, 0, 1, 1], [1, 2, 1, 2], [0, 1]],
  ]) {
    let state = createGame(['甲', '乙'], 2)
    const last = [K(10), K(11), K(12)]
    for (const [i, loss] of losses.entries()) {
      if (i) state = advance(state, next)
      const winner = gameWinners[i]
      state.turn = winner
      state.players[winner].rack = last
      state.players[1 - winner].rack = [loss === 30 ? J : R(loss)]
      returnOtherTiles(state)
      state = advance(state, play([last]))
      checkInventory(state)
      assert.equal(state.finished, i === 3)
    }
    assert.deepEqual(state.winners, winners)
  }
})

test('到点提交合法桌面，最后一张自动出完，得分与手动出牌完全一致', () => {
  const state = scenario([[R(4), R(5), R(6)]], [R(7)])
  const table = [[R(4), R(5), R(6), R(7)]]
  const actual = advance(state, { type: 'timeout', dirty: true, table })
  const expected = advance(state, play(table))
  assert.equal(actual.last.automatic, true)
  delete actual.last.automatic
  assert.deepEqual(actual, expected)
  assert.equal(actual.over, true)
  checkInventory(actual)
})
