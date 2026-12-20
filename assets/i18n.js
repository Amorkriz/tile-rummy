// One language per browser. Never write translated labels into a room or saved game.
export function resolveLanguage(query, saved, browser) {
  for (const value of [query, saved]) {
    if (value === 'zh' || value === 'en') return value
  }
  return /^en(?:-|$)/i.test(browser || '') ? 'en' : 'zh'
}
export let lang = 'zh'
export function setLanguage(value) {
  lang = value === 'en' ? 'en' : 'zh'
}
export const t = (zh, en) => lang === 'en' ? en : zh
export const count = (n, noun) => n + ' ' + noun + (n === 1 ? '' : 's')
export const tiles = n => t(n+' 张', count(n,'tile'))
const bots = {小岚:'Lan',阿洛:'Alo',青禾:'Qing',木木:'Mumu',阿北:'Bei'}

// Only machine-generated names are localized. A real person can choose any name.
export function playerName(name, index, mode, bot) {
  if (mode === 'shared') return t('玩家 ','Player ')+(index+1)
  if (mode === 'bot' && !index) return t('你','You')
  if (lang !== 'en' || (mode !== 'bot' && !bot)) return name
  const match = /^(小岚|阿洛|青禾|木木|阿北)(\d*)$/.exec(name)
  return match ? bots[match[1]] + match[2] : name
}

// The engine and server return the same Chinese validation messages.
const messages = {
  '请输入 1 到 16 个字符的昵称':'Enter a nickname of 1–16 characters without angle brackets.',
  '房间还未开局':'The game has not started yet.',
  '只有房主可以开始下一局':'Only the host can start the next game.',
  '当前不能开始下一局':'You cannot start another game yet.',
  '本局已结束':'This game is over.',
  '还没轮到你':'Wait for your turn.',
  '未知的出牌方式':'Unknown play.',
  '牌组包含重复或不可用的牌':'A tile is missing or used twice.',
  '无效的请求':'Invalid request.',
  '请选择 2 到 6 名玩家':'Choose 2–6 players.',
  '无效的回合设置':'Invalid turn settings.',
  '请选择 1 到 20 轮':'Choose 1–20 rounds.',
  '房间已满，请稍后再试':'All rooms are busy. Try again later.',
  '请填写六位房间号':'Enter a six-digit room code.',
  '房间不存在或已过期':'Room not found or expired. Check the code.',
  '对局已经开始，暂时无法加入':'This game has already started. You cannot join now.',
  '房间已满':'This room is full.',
  '座位凭证已失效，请重新加入':'Your session expired. Please rejoin the room.',
  '牌桌已更新，请同步后重试':'The table changed. Wait for it to sync, then try again.',
  '只有房主可以开局':'Only the host can start.',
  '对局已经开始':'The game has already started.',
  '至少要有两名玩家才能开局':'At least two players are needed to start.',
  '当前无法调整牌组':'You cannot move tiles right now.',
  '无效的操作状态':'Invalid move.',
  '无效的摆牌序号':'Invalid move number.',
  '未知请求':'Unknown request.',
  '请使用 JSON 格式':'Please send JSON data.',
  '请求过大':'This request is too large.',
  '无效的 JSON':'Invalid JSON data.',
  '请使用 POST 请求':'This request requires POST.',
  '不支持的请求方式':'Unsupported request method.',
  '页面不存在':'Page not found.',
  '服务器暂时无法处理请求':'Service unavailable. Please try again later.',
  '需要 2 至 6 位玩家':'Choose 2–6 players.',
  '轮数必须是正整数':'Choose a positive number of rounds.',
  '请等到你的回合':'Wait for your turn.',
  '桌面格式有误':'Invalid table layout.',
  '同一张牌不能重复使用':'A tile can only be used once.',
  '只能使用自己的手牌和桌上的牌':'Use only tiles from your rack or the table.',
  '破冰回合只能用自己的手牌另组新牌组':'Open with new sets from your own rack.',
  '桌上的牌都必须留在合法牌组中，换出的百搭也要立即使用':'Keep all table tiles in valid sets. Reuse any freed joker immediately.',
  '请至少打出一张手牌':'Play at least one tile from your rack.',
  '本场比赛已结束':'The match is over.',
  '本局还未结束':'This game is still in progress.',
  '未知操作':'Unknown action.'
}
export function message(text) {
  if (lang === 'zh') return text
  if (Object.hasOwn(messages,text)) return messages[text]
  let match = /^第 (\d+) 组需要 3 至 13 张牌$/.exec(text)
  if (match) return 'Set '+match[1]+' needs 3–13 tiles.'
  match = /^第 (\d+) 组不符合顺组或群组规则$/.exec(text)
  if (match) return 'Set '+match[1]+' must be a run or group.'
  match = /^破冰还差 (\d+) 点$/.exec(text)
  if (match) return match[1]+' more '+(match[1]==='1'?'point':'points')+' to open.'
  return 'Something went wrong. Please try again.'
}
