import test from 'node:test'
import assert from 'node:assert/strict'
import { createGame, validate, advance } from '../engine.js'
import { chooseMove, nextHint } from '../bot.js'

const red = n => n - 1
const blue = n => red(n) + 13
const orange = n => red(n) + 26
const black = n => red(n) + 39
const joker = 104

function position(rack, table = [], opened = true) {
  return { turn: 0, players: [{ rack, opened }], table }
}

function clear(rack, table = [], opened = true) {
  const game = position(rack, table, opened)
  const snapshot = structuredClone(game)
  const action = chooseMove(game)
  assert.equal(action.type, 'play')
  const result = validate(game, action.table)
  assert.ok(result.ok, result.error)
  assert.deepEqual(new Set(result.played), new Set(rack))
  assert.deepEqual(game, snapshot)
  return action.table
}

test('开局仅用手牌破冰，可合并点数，百搭按所代表数字计分', () => {
  const table = [[red(8), red(9), red(10)]]
  const short = position([red(11), blue(8), orange(8), black(8)], table, false)
  assert.deepEqual(chooseMove(short), { type: 'draw' })
  clear([red(4), blue(4), orange(4), red(6), blue(6), orange(6)], table, false)
  clear([blue(9), blue(10), joker], table, false)
  assert.deepEqual(chooseMove(position([blue(8), blue(9), joker], table, false)), { type: 'draw' })
})

test('可同时扩展顺组和群组、移出第四张牌、补入再移出', () => {
  clear([blue(3), blue(8)], [
    [blue(4), blue(5), blue(6)], [orange(8), red(8), black(8)],
  ])
  clear([blue(3), blue(5), blue(6)], [[blue(4), red(4), black(4), orange(4)]])
  clear([blue(11), black(8), orange(8)], [[blue(8), blue(9), blue(10)]])
})

test('可拆分顺组、使用重复牌、重组三个不同的牌组', () => {
  clear([red(6) + 52], [[red(4), red(5), red(6), red(7), red(8)]])
  clear([blue(1) + 52], [
    [orange(1), orange(2), orange(3), orange(4)],
    [blue(1), black(1), red(1), orange(1) + 52],
  ])
  clear([black(10), blue(5)], [
    [orange(5), orange(6), orange(7)],
    [red(5), red(6), red(7)],
    [black(5), black(6), black(7), black(8), black(9)],
  ])
})

test('换取百搭的四种情况，换出后均在同回合重新成组', () => {
  clear([black(3), orange(3), blue(10), blue(12)], [[red(3), blue(3), joker]])
  clear([red(1), red(7), blue(10), blue(12)], [[red(2), red(3), joker, red(5), red(6)]])
  clear([blue(5), red(8), red(10)], [[blue(6), blue(7), joker]])
  clear([red(8), red(10)], [
    [black(1), black(2), joker], [red(1), orange(1), blue(1)], [red(2), orange(2), blue(2)],
  ])
})

test('提示只读自己的手牌，编辑返回的桌面不会改动原始局面', () => {
  const game = position([blue(9), blue(10), blue(11)], [[red(10), red(11), red(12)]], false)
  game.players.push({ get rack() { throw Error('对手手牌不可见') } })
  Object.defineProperty(game, 'pool', { get() { throw Error('牌库顺序不可见') } })
  const { table } = chooseMove(game)
  table[0].pop()
  assert.equal(game.table[0].length, 3)
})

test('两人、四人、六人各打一轮，所有动作合法且整场可结算', () => {
  for (const seats of [2, 4, 6]) {
    let seed = 7
    const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32
    const names = Array.from({ length: seats }, (_, i) => '玩家' + (i + 1))
    let game = createGame(names, 1, random)
    for (let turn = 0; !game.finished && turn < 1000; turn++) {
      const action = game.over ? { type: 'next' } : chooseMove(game)
      game = advance(game, action, random)
    }
    assert.equal(game.finished, true)
    assert.equal(game.history.length, seats)
    assert.ok(game.winners.length > 0)
    assert.equal(game.players.reduce((sum, p) => sum + p.score, 0), 0)
  }
})

test('分次提示可累计破冰，每次只摆一组，保留已摆牌组', () => {
  const rack=[red(4),blue(4),orange(4),red(6),blue(6),orange(6)]
  const game=position(rack,[],false)
  const first=nextHint(game,[],rack)
  assert.equal(first.table.length,1)
  assert.equal(validate(game,first.table).ok,false)
  const hand=rack.filter(id=>!first.table.flat().includes(id))
  const second=nextHint(game,first.table,hand)
  assert.equal(second.table.length,2)
  assert.deepEqual(second.table[0],first.table[0])
  assert.equal(validate(game,second.table).points,30)
  assert.equal(validate(game,second.table).ok,true)
  assert.equal(nextHint(game,second.table,[]),null)
  assert.deepEqual(game.table,[])
})

test('分次提示每次只补一张，不能在破冰回合借桌牌或覆盖未完成的操作', () => {
  const table=[[red(4),red(5),red(6)],[blue(5),blue(6),blue(7)]]
  const rack=[red(3),blue(8)]
  const game=position(rack,table)
  const first=nextHint(game,table,rack)
  assert.equal(validate(game,first.table).played.length,1)
  const second=nextHint(game,first.table,[blue(8)])
  assert.equal(validate(game,second.table).played.length,2)
  assert.equal(nextHint(position(rack,table,false),table,rack),null)
  assert.equal(nextHint(game,[...table,[red(3)]],[blue(8)]),null)
})

test('必须联动拆牌时提供逐组预览，不改动原有桌面', () => {
  const table=[[red(4),red(5),red(6),red(7),red(8)]]
  const rack=[red(6)+52]
  const game=position(rack,table)
  const plan=nextHint(game,table,rack)
  assert.equal(plan.kind,'split')
  assert.equal(plan.groups.length,2)
  assert.equal(validate(game,plan.table).ok,true)
  assert.equal(table[0].length,5)
})
