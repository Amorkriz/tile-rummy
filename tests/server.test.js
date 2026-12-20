import test from 'node:test'
import assert from 'node:assert/strict'
import { Readable } from 'node:stream'
import { createRooms, createServer } from '../server.js'

const noShuffle = () => 0.9999999
const credentials = ({ code, token }) => ({ code, token })

function lobby(capacity = 2, rng = noShuffle, options = { turnSeconds: 60 }) {
  let now = 1_000_000
  const { execute, tick } = createRooms({ clock: () => now, rng })
  const first = execute('create', { name: '玩家', capacity, rounds: 1, ...options })
  const second = execute('join', { name: '玩家', code: first.code })
  const host = credentials(first)
  const guest = credentials(second)
  const state = who => execute('state', who)
  const start = fill => execute('start', { ...host, version: state(host).version, fill })
  const action = (who, action, version = state(who).version) =>
    execute('action', { ...who, version, action })
  return { execute, tick, wait: ms => { now += ms }, host, guest, state, start, action }
}

test('入座、重连和开局只发当前玩家的手牌', () => {
  const { execute, state, host, guest, start } = lobby(4)
  const initial = state(guest)
  assert.match(initial.code, /^\d{6}$/)
  assert.notEqual(host.token, guest.token)
  assert.deepEqual(initial.seats.map(s => s.name), ['玩家', '玩家2'])
  assert.equal(initial.deadline, 0)
  assert.equal(initial.me, 1)
  assert.equal(initial.game, null)
  assert.throws(() => state({ code: host.code }), /凭证/)
  assert.throws(() => execute('start', { ...guest, version: initial.version }), /房主/)
  assert.throws(() => execute('start', { ...host, version: 1 }), /更新/)
  const a = start(false)
  assert.equal(a.capacity, 2)
  assert.equal(a.deadline - a.now, 60_000)
  assert.equal(a.game.poolCount, 78)
  assert.deepEqual(a.game.pool, [])
  assert.equal(a.game.players[0].rack.length, 14)
  assert.equal(a.game.players[1].rackCount, 14)
  assert.deepEqual(a.game.players[1].rack, [])
  assert.equal(JSON.stringify(a).includes(guest.token), false)
  assert.equal(a.game.starter, a.game.turn)
  assert.deepEqual(state(host), a)
  assert.equal(state(guest).game.players[1].rack.length, 14)
  assert.throws(() => execute('join', { name: '晚到', code: a.code }), /已经开始/)
})

test('服务器核对出牌权限、牌的来源、破冰分值和操作版本', () => {
  const { state, host, guest, start, action } = lobby()
  const a = start()
  const version = a.version
  assert.equal(a.game.turn, 1)
  assert.throws(() => action(host, { type: 'draw' }), /轮到/)
  assert.throws(() => action(guest, { type: 'timeout', dirty: true }), /未知/)
  const play = ids => action(guest, { type: 'play', table: [ids] }, version)
  assert.throws(() => play([92, 93, 94]), /不可用/)
  assert.throws(() => play([87, 87, 89]), /重复/)
  assert.throws(() => play([78, 79, 80]), /破冰/)
  assert.equal(state(guest).version, version)
  const result = play([87, 88, 89])
  assert.equal(result.game.turn, 0)
  assert.ok(result.game.players[1].opened)
  assert.equal(result.game.players[1].rack.length, 11)
  assert.throws(() => play([87, 88, 89]), /更新/)
  action(host, { type: 'draw' })
  const visible = state(guest).game
  assert.deepEqual(visible.players[0].rack, [])
  assert.equal(visible.players[0].rackCount, 15)
  assert.deepEqual(visible.last, { type: 'draw', player: 0, count: 1, played: [] })
  assert.deepEqual(visible.table, [[87, 88, 89]])
})

test('超时由服务器判定，未完成的操作罚摸三张，撤回或空等只摸一张', () => {
  const { execute, host, guest, wait, start, action, state, tick } = lobby()
  const { version } = start()
  const dirty = (who, dirty, version) => execute('dirty', { ...who, dirty, version })
  assert.throws(() => dirty(host, true, version), /无法调整/)
  assert.equal(dirty(guest, true, version).version, version)
  wait(59_999)
  assert.equal(state(guest).game.turn, 1)
  wait(1)
  assert.throws(() => action(guest, { type: 'draw' }, version), /已更新/)
  assert.equal(state(guest).game.players[1].rack.length, 17)
  assert.deepEqual(state(host).game.table, [])
  assert.equal(state(host).game.last.type, 'timeout')
  dirty(host, true, version + 1)
  dirty(host, false, version + 1)
  wait(60_000)
  tick()
  assert.equal(state(host).game.players[0].rack.length, 15)
  assert.throws(() => dirty(guest, true, version), /已更新/)
  wait(60_000)
  tick()
  assert.equal(state(guest).game.players[1].rack.length, 18)
})

test('离开房间转让房主，开局后保留座次并自动托管', () => {
  const { execute, host, guest, start, state, wait, tick } = lobby(3, () => 0.5)
  const third = credentials(execute('join', { code: host.code, name: '小岛' }))
  execute('leave', guest)
  assert.equal(state(third).me, 1)
  const a = start()
  assert.equal(a.game.turn, 2)
  assert.ok(a.seats[2].bot)
  assert.throws(() => state({ code: host.code, token: null }), /凭证/)
  wait(1300)
  tick()
  assert.equal(state(third).game.turn, 0)
  execute('leave', host)
  assert.throws(() => state(host), /凭证/)
  const b = state(third)
  assert.equal(b.host, 1)
  assert.equal(b.me, 1)
  assert.ok(b.seats[0].bot)
  wait(1300)
  tick()
  assert.equal(state(third).game.turn, 1)
  execute('leave', third)
  assert.throws(() => state(third), /过期/)
})

test('失联房主交接，空闲房间到期清理', () => {
  const { execute, host, guest, wait, tick, state } = lobby()
  wait(120_001)
  const active = state(guest)
  assert.equal(active.host, 1)
  assert.equal(state(host).host, 1)
  execute('leave', host)
  assert.equal(state(guest).host, 0)
  assert.equal(state(guest).me, 0)
  assert.throws(() => execute('start', { ...guest, version: state(guest).version, fill: false }), /至少/)
  wait(2 * 60 * 60_000)
  tick()
  assert.throws(() => state(guest), /过期/)
})

test('牌库抽空后依次过牌，只有房主能开始下一局，满两局结算一轮', () => {
  const { host, guest, start, action } = lobby()
  let s = start()
  for (let gameNo = 1; gameNo <= 2; gameNo++) {
    assert.equal(s.game.gameNo, gameNo)
    for (let i = 0; i < 80; i++) {
      s = action(s.game.turn ? guest : host, { type: 'draw' }, s.version)
    }
    assert.ok(s.game.over)
    assert.equal(s.deadline, 0)
    assert.equal(s.game.history.length, gameNo)
    assert.ok(s.game.history[gameNo - 1].blocked)
    assert.throws(() => action(guest, { type: 'next' }), /房主/)
    if (gameNo === 1) s = action(host, { type: 'next' })
  }
  assert.ok(s.game.finished)
  assert.ok(s.game.winners.length)
  assert.throws(() => action(host, { type: 'next' }), /不能开始/)
})

// Exercise the HTTP transport without opening a port, even under a sandbox.
test('HTTP 接口拒绝错误内容类型和过大请求，只允许访问游戏资源', async () => {
  const server = createServer()
  const request = (method, url, data = '', type = 'application/json') =>
    new Promise(resolve => {
      const req = Object.assign(Readable.from([Buffer.from(data)]), {
        method, url, headers: { 'content-type': type }
      })
      const res = {
        headers: {}, setHeader(key, value) { this.headers[key] = value },
        writeHead(status, headers) { this.status = status; Object.assign(this.headers, headers) },
        end(payload) { resolve({ status: this.status, headers: this.headers, payload }) }
      }
      server.emit('request', req, res)
    })
  assert.equal((await request('GET', '/api/health')).status, 200)
  assert.equal((await request('GET', '/api/create')).status, 405)
  assert.equal((await request('POST', '/api/create', '{}', 'text/plain')).status, 415)
  assert.equal((await request('POST', '/api/create', 'x'.repeat(12289))).status, 413)
  assert.equal((await request('POST', '/api/create', '{')).status, 400)
  const post = body => request('POST', '/api/create', JSON.stringify(body))
  assert.equal((await post({ name: '<a>', capacity: 2 })).status, 400)
  assert.equal((await post({ name: '一', capacity: 7 })).status, 400)
  const a = await post({ name: '海风', capacity: 6 })
  assert.equal(a.status, 200)
  assert.equal(a.headers['Cache-Control'], 'no-store')
  const { code, token, version } = JSON.parse(a.payload)
  const response = await request('POST', '/api/start', JSON.stringify({ code, token, version }))
  const { game, seats } = JSON.parse(response.payload)
  assert.equal(game.poolCount, 76)
  assert.equal(seats.filter(s => s.bot).length, 5)
  for (const path of ['/server.js', '/package.json', '/assets/../server.js', '/.git/config']) {
    assert.equal((await request('GET', path)).status, 404)
  }
  const tutorial = await request('GET', '/tutorial/?lang=en')
  assert.equal(tutorial.status, 200)
  assert.match(tutorial.headers['Content-Type'], /text\/html/)
  assert.match(tutorial.headers['Content-Security-Policy'], /media-src https:\/\/video\.cogniflux\.me;/)
  const home = await request('GET', '/')
  assert.doesNotMatch(home.headers['Content-Security-Policy'], /video\.cogniflux/)
  for (const file of ['main.js', 'main.css', 'zh.jpg', 'en.jpg']) {
    assert.equal((await request('GET', '/assets/tutorial/' + file)).status, 200)
  }
  const script = await request('GET', '/engine.js?v=1')
  assert.equal(script.status, 200)
  assert.match(script.headers['Content-Type'], /javascript/)
})

test('摆牌私有且重连可恢复，到时提交最新合法摆法，仅推进一次', () => {
  const { execute, wait, tick, host, guest, state, action, start } = lobby()
  const {version} = start()
  const initial = [[87,88,89]], latest = [[87,88,89,90]]
  const send = (seq,table) => execute('dirty',{...guest, version, dirty:true, seq, table})
  send(1,initial)
  wait(59_999)
  send(3,latest)
  send(2,initial)
  assert.deepEqual(state(guest).draft,latest)
  assert.equal('draft' in state(host),false)
  assert.deepEqual(state(host).game.table,[])
  assert.equal(state(host).game.players[1].rackCount,14)
  wait(1)
  tick()
  tick()
  const after=state(guest)
  assert.equal(after.game.last.automatic,true)
  assert.equal(after.game.last.type,'play')
  assert.deepEqual(after.game.table,latest)
  assert.equal(after.game.players[1].rack.length,10)
  assert.equal(after.game.poolCount,78)
  assert.equal(after.game.players[1].opened,true)
  assert.equal(state(host).draft,null)
  assert.equal(after.version,version+1)
  assert.throws(()=>action(guest,{type:'play',table:latest},version),/更新/)
  wait(60_000)
  assert.equal(state(host).game.last.count,1)
})

test('新草稿覆盖旧方案，撤销、破冰不足、散牌、重复牌等均不能提交旧方案', () => {
  for(const table of [null, [[78,79,80]], [[87,88]], [[87,87,89]], [[92,93,94]]]){
    const { execute, wait, tick, host, guest, state, start } = lobby()
    const {version}=start()
    const edit = { ...guest,version,dirty:true,table:[[87,88,89]] }
    execute('dirty',{...edit,seq:1})
    execute('dirty',{...edit,seq:3,dirty:!!table,table})
    execute('dirty',{...edit,seq:2})
    wait(60_000)
    tick()
    assert.deepEqual(state(host).game.table,[])
    assert.equal(state(host).game.last.count,table?3:1)
    assert.equal(state(host).game.last.type,'timeout')
  }
})

test('手动摸牌或出牌优先，旧草稿不可跨回合自动出牌', () => {
  for(const manual of [{type:'draw'},{type:'play',table:[[87,88,89,90]]}]){
    const { execute, wait, tick, guest, state, action, start } = lobby()
    const {version}=start()
    execute('dirty',{...guest,version,dirty:true,table:[[87,88,89]]})
    action(guest,manual)
    wait(60_000)
    tick()
    assert.deepEqual(state(guest).game.table,manual.table??[])
    assert.equal(state(guest).draft,null)
    assert.equal(state(guest).game.last.count,1)
  }
})

test('新房默认 90 秒，计时和提示设置全桌一致，开局后无法通过操作覆盖', () => {
  const { execute } = createRooms()
  for (const opts of [{ turnSeconds: -1 }, { turnSeconds: null }, { turnSeconds: 61 }, { hints: 'false' }]) {
    assert.throws(() => execute('create', { name: '玩家', capacity: 2, ...opts }), /回合设置/)
  }
  for (const options of [{}, ...[60,90,120,150,180].map(turnSeconds => ({ turnSeconds, hints:false }))]) {
    const { state, guest, host, start, wait, tick } = lobby(2, noShuffle, options)
    const seconds = options.turnSeconds ?? 90
    assert.equal(state(guest).turnSeconds, seconds)
    const a = start()
    assert.equal(a.deadline - a.now, seconds * 1000)
    assert.equal(state(guest).hints, options.hints ?? true)
    wait(seconds * 1000 - 1)
    tick()
    assert.equal(state(host).game.turn, 1)
    wait(1)
    tick()
    assert.equal(state(host).game.turn, 0)
    assert.equal(state(guest).deadline - state(guest).now, seconds * 1000)
  }
})

test('不限时保留个人草稿，离座后电脑仍会接手', () => {
  const { state, guest, host, start, execute, wait, tick } = lobby(2, noShuffle, {turnSeconds:0, hints:false})
  const {version, deadline} = start()
  assert.equal(deadline, 0)
  execute('dirty', {...guest, version, dirty:true, seq:1, table:[[87,88,89]], hints:true})
  wait(600_000)
  tick()
  assert.deepEqual(state(guest).draft, [[87,88,89]])
  assert.equal(state(guest).hints, false)
  assert.equal('draft' in state(host), false)
  execute('leave', guest)
  wait(1301)
  tick()
  assert.equal(state(host).game.turn, 0)
  assert.equal(state(host).deadline, 0)
})
