import { durations, defaultSeconds } from './assets/turn-options.js'
import { createServer as httpServer } from 'node:http'
import { randomBytes, randomInt } from 'node:crypto'
import { existsSync, realpathSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { extname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createGame, advance } from './engine.js'
import { chooseMove } from './bot.js'

const IDLE_MS = 2 * 60 * 60_000
const HOST_GRACE_MS = 120_000
const BOT_NAMES = ['小岚', '阿洛', '青禾', '木木', '阿北']
const random = () => randomInt(2 ** 32) / 2 ** 32

class RequestError extends Error {
  constructor(status, message) {
    super(message)
    this.status = status
  }
}
function check(ok, text, status = 400) {
  if (!ok) throw new RequestError(status, text)
}

function makeSeat(input, seats, now, bot = false) {
  const base = typeof input === 'string' ? input.trim().normalize('NFC') : ''
  check(base && [...base].length <= 16 && !/[<>\p{Cc}\u202a-\u202e\u2066-\u2069]/u.test(base),
    '请输入 1 到 16 个字符的昵称')
  let name = base
  for (let i = 2; seats.some(s => s.name === name); i++) {
    name = [...base].slice(0, 16 - String(i).length).join('') + i
  }
  return { name, bot, token: bot ? null : randomBytes(24).toString('base64url'), seen: now }
}

// The shuffled pool, all strangers' rack IDs, and other seats' credentials
// stay server-side. The initial draw is public and is reshuffled before dealing.
function view(room, me, now) {
  const { code, seats, host, version, capacity, rounds, game, deadline } = room
  return {
    code, token: seats[me].token, me, host, version, capacity, rounds, deadline, now,
    turnSeconds: room.turnSeconds, hints: room.hints,
    autoPlay: true,
    ...(game && !game.over && game.turn === me ? { draft: room.draft, draftSeq: room.draftSeq } : {}),
    seats: seats.map(({ name, bot }) => ({ name, bot })),
    game: game && {
      players: game.players.map(({ name, rack, opened, score, wins }, i) => ({
        name, rack: i === me ? rack : [], rackCount: rack.length, opened, score, wins
      })),
      pool: [], poolCount: game.pool.length, table: game.table, turn: game.turn,
      rounds: game.rounds, gameNo: game.gameNo, over: game.over, finished: game.finished,
      history: game.history, winners: game.winners, firstDraw: game.firstDraw, starter: game.starter,
      passes: game.passes, last: game.last
    }
  }
}

function clearDraft(room) {
  room.dirty = false
  room.draft = null
  room.draftSeq = 0
}

// A draft can contain incomplete groups. Keep only the acting player's
// own tiles and the full public table, without revealing work to others.
function captureDraft(game, table) {
  if (!Array.isArray(table) || table.length > 160) return null
  const remaining = new Set(game.table.flat())
  const rack = new Set(game.players[game.turn].rack)
  for (const row of table) {
    if (!Array.isArray(row) || !row.length || row.length > 160) return null
    for (const id of row) if (!remaining.delete(id) && !rack.delete(id)) return null
  }
  return remaining.size ? null : table.map(row => row.slice())
}

function startTurn(room, now) {
  room.version++
  clearDraft(room)
  room.deadline = room.game.over || !room.turnSeconds ? 0 : now + room.turnSeconds * 1000
  room.botAt = !room.game.over && room.seats[room.game.turn].bot ? now + 1300 : 0
}

function clientAction(action, room, me) {
  const game = room.game
  check(game, '房间还未开局', 409)
  if (action?.type === 'next') {
    check(me === room.host, '只有房主可以开始下一局', 403)
    check(game.over && !game.finished, '当前不能开始下一局', 409)
    return { type: 'next' }
  }
  check(!game.over, '本局已结束', 409)
  check(me === game.turn, '还没轮到你', 403)
  if (action?.type === 'draw') return { type: 'draw' }
  check(action?.type === 'play', '未知的出牌方式')
  const { table } = action
  const available = new Set([...game.table.flat(), ...game.players[me].rack])
  check(Array.isArray(table) && table.length <= 53 && table.every(group =>
    Array.isArray(group) && group.length <= 13 && group.every(id => available.delete(id))
  ), '牌组包含重复或不可用的牌')
  return { type: 'play', table }
}

// Each command is synchronous, so validating the version and committing a turn
// cannot be interleaved with another request or with a timeout.
export function createRooms({ clock = Date.now, rng = random, maxRooms = 300 } = {}) {
  const rooms = new Map()

  function update(room, now) {
    if (now - room.seen >= IDLE_MS) {
      rooms.delete(room.code)
      return
    }
    if (!room.game || room.game.over) {
      if (now - room.seats[room.host].seen >= HOST_GRACE_MS) {
        const active = room.seats.findIndex(s => !s.bot && now - s.seen < HOST_GRACE_MS)
        if (active >= 0) {
          room.host = active
          room.version++
        }
      }
      return
    }
    if (room.deadline && now >= room.deadline) {
      room.game = advance(room.game, { type: 'timeout', dirty: room.dirty, table: room.draft }, rng)
    } else if (room.botAt && now >= room.botAt) {
      try {
        room.game = advance(room.game, chooseMove(room.game), rng)
      } catch {
        // A failed search should never leave a table waiting indefinitely.
        room.game = advance(room.game, { type: 'draw' }, rng)
      }
    } else return
    startTurn(room, clock())
  }

  function execute(op, data) {
    const now = clock()
    check(data && typeof data === 'object' && !Array.isArray(data), '无效的请求')
    if (op === 'create') {
      const { capacity, rounds = 1, turnSeconds = defaultSeconds, hints = true } = data
      check(durations.includes(turnSeconds) && typeof hints === 'boolean', '无效的回合设置')
      check(Number.isInteger(capacity) && capacity >= 2 && capacity <= 6, '请选择 2 到 6 名玩家')
      check(Number.isInteger(rounds) && rounds >= 1 && rounds <= 20, '请选择 1 到 20 轮')
      check(rooms.size < maxRooms, '房间已满，请稍后再试', 503)
      let code
      do { code = String(randomInt(100000, 1000000)) } while (rooms.has(code))
      const room = {
        code, capacity, rounds, turnSeconds, hints, seats: [makeSeat(data.name, [], now)], host: 0,
        version: 1, seen: now, game: null, deadline: 0
      }
      rooms.set(code, room)
      return view(room, 0, now)
    }

    check(['number', 'string'].includes(typeof data.code), '请填写六位房间号')
    const room = rooms.get(String(data.code))
    check(room && now - room.seen < IDLE_MS, '房间不存在或已过期', 404)
    const seats = room.seats
    if (op === 'join') {
      check(!room.game, '对局已经开始，暂时无法加入', 409)
      check(seats.length < room.capacity, '房间已满', 409)
      seats.push(makeSeat(data.name, seats, now))
      room.version++
      room.seen = now
      update(room, now)
      return view(room, seats.length - 1, now)
    }
    const me = seats.findIndex(s => !s.bot && s.token === data.token)
    check(me >= 0, '座位凭证已失效，请重新加入', 403)
    room.seen = seats[me].seen = now
    // Check deadlines here too, before accepting any move between timer ticks.
    update(room, now)
    if (op === 'state') return view(room, me, clock())
    if (op === 'leave') {
      const host = seats[room.host]
      if (!room.game) {
        seats.splice(me, 1)
      } else {
        seats[me].token = null
        seats[me].bot = true
        if (!room.game.over && room.game.turn === me) {
          clearDraft(room)
          room.botAt = Math.min(now + 1300, room.deadline || Infinity)
        }
      }
      room.host = me === room.host
        ? seats.findIndex(s => !s.bot) : seats.indexOf(host)
      if (room.host < 0) rooms.delete(room.code)
      room.version++
      return { ok: true }
    }
    check(data.version === room.version,
      '牌桌已更新，请同步后重试', 409)
    if (op === 'start') {
      check(me === room.host, '只有房主可以开局', 403)
      check(!room.game, '对局已经开始', 409)
      if (data.fill === false) {
        check(seats.length >= 2, '至少要有两名玩家才能开局')
        room.capacity = seats.length
      }
      let i = 0
      while (seats.length < room.capacity) seats.push(makeSeat(BOT_NAMES[i++], seats, now, true))
      room.game = createGame(seats.map(s => s.name), room.rounds, rng)
      startTurn(room, now)
    } else if (op === 'dirty') {
      check(room.game && !room.game.over && room.game.turn === me, '当前无法调整牌组', 409)
      check(typeof data.dirty === 'boolean', '无效的操作状态')
      // A slower request must never overwrite a newer edit or undo.
      const seq = data.seq ?? room.draftSeq + 1
      check(Number.isSafeInteger(seq) && seq > 0, '无效的摆牌序号')
      if (seq > room.draftSeq) {
        room.draftSeq = seq
        room.dirty = data.dirty
        room.draft = data.dirty ? captureDraft(room.game, data.table) : null
      }
    } else if (op === 'action') {
      const action = clientAction(data.action, room, me)
      try {
        room.game = advance(room.game, action, rng)
      } catch (error) {
        throw new RequestError(400, error.message)
      }
      startTurn(room, now)
    } else throw new RequestError(404, '未知请求')
    return view(room, me, clock())
  }

  function tick() {
    for (const room of rooms.values()) update(room, clock())
  }
  return { execute, tick }
}

const root = fileURLToPath(new URL('.', import.meta.url))
const staticFiles = new Set(['index.html', 'styles.css', 'app.js', 'audio.js', 'tiles.js',
  'engine.js', 'bot.js', 'icons.js'])
const mime = {
  '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp', '.jpg': 'image/jpeg',
  '.woff2': 'font/woff2', '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg', '.wav': 'audio/wav'
}

async function body(req) {
  check(/^application\/json(?:\s*;|$)/i.test(req.headers['content-type'] || ''), '请使用 JSON 格式', 415)
  const chunks = []
  let size = 0
  for await (const chunk of req) {
    size += chunk.length
    check(size <= 12288, '请求过大', 413)
    chunks.push(chunk)
  }
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8')) }
  catch { throw new RequestError(400, '无效的 JSON') }
}

export function createServer(options) {
  const rooms = createRooms(options)
  const server = httpServer(async (req, res) => {
    const json = (status, data) => {
      res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' })
      res.end(JSON.stringify(data))
    }
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Referrer-Policy', 'no-referrer')
    res.setHeader('Content-Security-Policy', "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' data: blob:; worker-src 'self' blob:; object-src 'none'; base-uri 'self'; frame-ancestors 'self'")
    try {
      const path = req.url.split('?')[0]
      if (path === '/api/health' && req.method === 'GET') return json(200, { ok: true })
      if (/^\/api\/(create|join|start|state|action|dirty|leave)$/.test(path)) {
        check(req.method === 'POST', '请使用 POST 请求', 405)
        return json(200, rooms.execute(path.slice(5), await body(req)))
      }
      check(req.method === 'GET' || req.method === 'HEAD', '不支持的请求方式', 405)
      const file = path === '/' ? 'index.html' : path === '/tutorial/' ? 'assets/tutorial/index.html' : path.slice(1)
      if (file === 'assets/tutorial/index.html') {
        res.setHeader('Content-Security-Policy', "default-src 'self'; media-src https://video.cogniflux.me; object-src 'none'; base-uri 'none'; frame-ancestors 'self'")
      }
      const type = mime[extname(file)]
      check(path.startsWith('/') && type && (staticFiles.has(file) ||
        /^assets\/(?:[\w-]+\/)*[\w-][\w.-]*$/.test(file)), '页面不存在', 404)
      const content = await readFile(resolve(root, file))
      res.writeHead(200, {
        'Content-Type': type + (type.startsWith('text/') ? '; charset=utf-8' : ''),
        'Content-Length': content.length, 'Cache-Control': 'no-cache'
      })
      res.end(req.method === 'HEAD' ? undefined : content)
    } catch (error) {
      if (error instanceof RequestError) return json(error.status, { error: error.message })
      if (error.code === 'ENOENT') return json(404, { error: '页面不存在' })
      json(500, { error: '服务器暂时无法处理请求' })
    }
  })
  let timer
  server.on('listening', () => { timer = setInterval(rooms.tick, 200).unref() })
  server.on('close', () => clearInterval(timer))
  return server
}

if (process.argv[1] && existsSync(process.argv[1]) && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const host = process.env.HOST || '127.0.0.1'
  const port = Number(process.env.PORT || 18316)
  createServer().listen(port, host, () => console.log(`http://${host}:${port}/`))
}
