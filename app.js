import { durations, defaultSeconds, turnFields, turnSummary, connectTurns } from './assets/turn-options.js'
import { publicMove, botDelay, pollDelay } from './assets/turns.js'
import { t, lang, resolveLanguage, setLanguage, count, tiles, message, playerName } from './assets/i18n.js'
import { tile, meld, createGame, validate, advance } from './engine.js'
import { chooseMove, nextHint } from './bot.js'
import { syncTiles, dragTile } from './tiles.js'
import { icon } from './icons.js'
import { unlock, settings, play } from './audio.js'

const $ = s=>document.querySelector(s)
const el=$('#app'), modal=$('#modal')
const escape = s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
const read=(key,defaultValue=null)=>{try{return JSON.parse(localStorage.getItem('tr.'+key))??defaultValue}catch{return defaultValue}}
const save=(key,val)=>{try{localStorage.setItem('tr.'+key,JSON.stringify(val))}catch{}}
const query=new URLSearchParams(location.search)
setLanguage(resolveLanguage(query.get('lang'),read('lang'),navigator.language))
if(query.get('lang')===lang)save('lang',lang)
function localizePage(){
  document.documentElement.lang=t('zh-CN','en')
  document.title=t('以色列麻将 · Tile Rummy','Tile Rummy · Play with friends')
  const description=$('meta[name="description"]')
  if(description)description.content=t('以色列麻将，可与电脑对战、同机轮流或在线邀请好友。','Play Tile Rummy with bots, pass one device around or invite friends to an online room.')
}
localizePage()
function updateURL(clearInvite=false){
  if(location.protocol==='file:')return
  const url=new URL(location.href)
  url.searchParams.set('lang',lang)
  if(clearInvite){
    url.searchParams.delete('room')
    url.searchParams.delete('online')
  }
  window.history.replaceState(null,'',url.href)
}
function languageButton(){
  return `<button data-act="language" class="tool language" lang="${t('en','zh-CN')}" aria-label="${t('Switch to English','切换到中文')}">${t('EN','中')}</button>`
}
const button=(act,label,ico='',cls='',disabled=false,description='')=>
  `<button class="${cls}" data-act="${act}" ${disabled?'disabled':''}${description?' aria-label="'+escape(description)+'"':''}>${ico?icon(ico):''}${label}</button>`
const tool=(act,label,ico)=>`<button class="tool" data-act="${act}" title="${label}" aria-label="${label}">${icon(ico)}</button>`
let sound=read('sound',true), music=read('music',false), config={size:3,rounds:1,shared:false,turnSeconds:defaultSeconds,hints:true,...read('config',{})}
if(!durations.includes(config.turnSeconds))config.turnSeconds=defaultSeconds
let localRules
const currentRules=()=>room??localRules
const hintsEnabled=()=>currentRules()?.hints!==false
const untimed=()=>currentRules()?.turnSeconds===0
let room=null, game=null, me=0, mode='', deadline=0, hidden=false, busy=false, warning=false
let draft=[], hand=[], selected=[], history=[], dragging=null, sortMode='color'
let toastTask,botTask,pollTask,serial=0,lastSuccess=0
let recentMoves=[], turnSound, pollingKey, pointerBoard, arrivalsUntil=0
const reduced=matchMedia('(prefers-reduced-motion: reduce)')
let draftSeq=0, syncState='', preview=null, highlighted=[]
const isMine=()=>!!game&&!hidden&&!game.over&&game.turn===me
const changed=()=>JSON.stringify(draft)!==JSON.stringify(game.table)
const active=()=>isMine()&&!busy&&Date.now()<deadline
const own=()=>game.players[me]
const countPool=()=>game.poolCount??game.pool.length
const compare=(a,b)=>{
  const u=tile(a),v=tile(b)
  return Number(u.joker)-Number(v.joker)||(sortMode==='color'?u.color-v.color||u.value-v.value:u.value-v.value||u.color-v.color)
}
const label=id=>tile(id).joker?t('百搭','Joker'):t(['红','蓝','橙','黑'],['Red ','Blue ','Orange ','Black '])[tile(id).color]+tile(id).value
settings(sound,music)

function notify(text,long=false){
  clearTimeout(toastTask)
  const node=$('#toast')
  node.textContent=text
  node.classList.add('show')
  toastTask=setTimeout(()=>node.classList.remove('show'),long?4100:2450)
}
function tools(){
  return `<div class="tools">${languageButton()}${tool('rules',t('游戏规则','How to play'),'book')}${tool('settings',t('声音设置','Sound settings'),'settings')}</div>`
}
function dialog(title,content,tag='',dismiss=true){
  if(localBot())clearTimeout(botTask)
  modal.dataset.tag=tag
  modal.innerHTML=`<header><h2>${title}</h2>${languageButton()}${dismiss?tool('close',t('关闭','Close'),'close'):''}</header>${content}`
  if(!modal.open)modal.showModal()
  modal.scrollTop=0
  connectTurns(modal,t,values=>Object.assign(config,values))
}
function close(){modal.close();modal.dataset.tag=''}
function piece(id,hero){
  const info=tile(id)
  if(hero!==undefined)return `<span data-piece="h${id}" data-value="${info.value}" data-color="${info.color}" data-hero="${hero}"></span>`
  return `<button aria-label="${label(id)}" aria-pressed="${selected.includes(id)}" class="piece ${selected.includes(id)?'selected':''} ${game.last?.played.includes(id)?'recent':''} ${highlighted.includes(id)?'suggested':''}" data-piece="${id}" data-value="${info.value}" data-color="${info.color}"></button>`
}
function home(){
  close()
  clearTimeout(botTask);clearTimeout(pollTask);serial++
  stopFeedback();recentMoves=[]
  game=room=null;mode='';hidden=busy=false;dragging=null
  $('#toast').classList.remove('show')
  renderHome()
}
function filmLink(){
  const root=location.protocol==='file:'?'https://cogniflux.me/rummy/':'./'
  return `<a class="tutorialLink" href="${root}tutorial/?lang=${lang}"><svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><circle cx="12" cy="12" r="9.5" stroke="currentColor" stroke-width="1.5" fill="none"/><path d="M10 7.8v8.4l6.4-4.2z" fill="currentColor"/></svg>${t('视频教程','Video tutorial')}<small>4:30</small></a>`
}
function renderHome(){
  el.innerHTML=`<section class="home">
    ${tools()}
    <div class="landing">
      <div class="display" aria-hidden="true">${piece(6,-1)}${piece(45,0)}${piece(19,1)}</div>
      <h1>${t('以色列麻将','Tile Rummy')}</h1>
      <div class="english">${t('Tile Rummy','2–6 Players')}</div>
      <nav>${button('local',t('本地游戏','Local game'),'local','primary')}${button('online',t('好友房间','Online room'),'users','outline')}</nav>
      ${filmLink()}
      <div class="resume">${read('local')?button('resume',t('继续本地对局','Resume game'),'undo','plain'):''}${read('session')?button('reconnect',t('返回房间 ','Rejoin ')+escape(read('session').code),'users','plain'):''}</div>
    </div></section>`
  syncTiles('deal')
}
function options(){
  return `<div class="formline"><b>${t('人数','Players')}</b><div class="choice">${[2,3,4,5,6].map(n=>button('size-'+n,n,'',config.size===n?'chosen':'')).join('')}</div></div>
  <div class="formline"><label for="rounds">${t('轮数','Rounds')}</label><select id="rounds">${Array.from({length:20},(_,i)=>`<option value="${i+1}" ${config.rounds===i+1?'selected':''}>${t((i+1)+' 轮',count(i+1,'round'))}</option>`).join('')}</select></div>
  ${turnFields(t,config)}
  <p class="sub" id="summary"></p>`
}
function summary(){
  if($('#summary'))$('#summary').textContent=t(
    `${config.size>4?'扩展 · 160 张牌':'经典 · 106 张牌'}　每轮 ${config.size} 局，共 ${config.size*config.rounds} 局`,
    `${config.size>4?'Extended · 160 tiles':'Classic · 106 tiles'} · ${config.size} games per round, ${config.size*config.rounds} total`)
}
function setup(){
  dialog(t('本地游戏','Local game'),`<div class="tabs">${button('solo',t('人机对战','Play bots'),'',!config.shared?'chosen':'')}${button('shared',t('同机轮流','Pass & play'),'',config.shared?'chosen':'')}</div>
    <p class="sub" id="modeinfo">${config.shared?t('换人时会遮住手牌，请将设备交给下一位玩家。','Racks are hidden between turns. Pass the device to the next player.'):t('你和电脑对战，人数包含你自己。','Play against bots. The player count includes you.')}</p>${options()}
    ${read('local')?t('<p class="notice">开始新对局将替换本地存档。</p>','<p class="notice">Starting a new game replaces your local save.</p>'):''}
    ${button('start',t('开始游戏','Start game'),'','primary wide')}`,'local')
  summary()
}
function online(join=false,code=''){
  if(location.protocol==='file:'){
    const url=new URL('https://cogniflux.me/rummy/')
    url.searchParams.set('lang',lang)
    if(join && /^\d{6}$/.test(code))url.searchParams.set('room',code)
    else url.searchParams.set('online','1')
    location.href=url.href
    return
  }
  if(read('session'))return dialog(t('已有房间','Active room'),`<p>${t(`房间 ${escape(read('session').code)} 仍有你的座位。`,`Your seat in room ${escape(read('session').code)} is still available.`)}</p>${button('reconnect',t('返回房间','Rejoin room'),'','primary wide')}${button('forget',t('退出原房间','Leave room'),'','wide')}`,'session')
  const name=$('#name')?.value??read('name','')
  dialog(t('好友房间','Online room'),`<div class="tabs">${button('create-tab',t('创建房间','Create room'),'',!join?'chosen':'')}${button('join-tab',t('加入房间','Join room'),'',join?'chosen':'')}</div>
    <label class="field">${t('昵称','Nickname')}<input id="name" autocomplete="nickname" maxlength="16" placeholder="${t('输入你的昵称','Enter a nickname')}" value="${escape(name)}"></label>
    ${join?`<label class="field">${t('房间号','Room code')}<input id="code" inputmode="numeric" autocomplete="off" maxlength="6" placeholder="${t('6 位房间号','Six-digit room code')}" value="${escape(code)}"></label>`:options()}
    <div class="err"></div>${button(join?'join':'create',join?t('加入房间','Join room'):t('创建房间','Create room'),'','primary wide')}`,'online')
  summary()
}
function lobby(){
  close()
  renderLobby()
}
function renderLobby(){
  const host=room.me===room.host, n=room.seats.length, full=n===room.capacity
  $('#toast').classList.remove('show')
  el.innerHTML=`<section class="home"><div class="lobby">
    <header>${tool('exit',t('离开房间','Leave room'),'back')}<h2>${t('好友房间','Online room')}</h2>${languageButton()}${tool('invite',t('复制邀请链接','Copy invite link'),'copy')}</header>
    <p class="sub">${t('房间号','Room code')}</p><button data-act="invite" class="code">${room.code}</button>
    <p>${t(`${room.capacity} 人桌 · ${room.rounds} 轮　`,`${room.capacity} players · ${count(room.rounds,'round')} `)}${button('invite',t('复制邀请链接','Copy invite link'),'copy','plain')}</p>
    <p class="sub">${turnSummary(t,room)}</p>
    <div class="seats">${Array.from({length:room.capacity},(_,i)=>{
      const seat=room.seats[i]
      return `<div>${seat?escape(seat.name):t('<small>等待加入</small>','<small>Open seat</small>')}<small>${room.me===i?t('你　','You '):''}${room.host===i?t('房主','Host'):''}</small></div>`
    }).join('')}</div>
    ${host?button('begin',full?t('开始游戏','Start game'):t('由电脑补齐并开始','Fill with bots and start'),'','primary wide')+(!full&&n>=2?button('nofill',t(`按现有 ${n} 人开始`,`Start with ${n} players`),'','wide'):''):t('<p>等待房主开始游戏</p>','<p>Waiting for the host to start…</p>')}
    </div></section>`
  syncTiles()
}
function rules(){
  dialog(t('游戏规则','How to play'),`<article>
    ${game||room?'':filmLink()}
    <h3>${t('先出完手牌就赢','Empty your rack first')}</h3>
    <p>${t('每人拿 14 张牌，抽到最大数字的先手，随后顺时针轮流。经典版 2–4 人，四色 1–13 各两套，另有两张百搭。5–6 人扩展使用三套和四张百搭。','Each player gets 14 tiles. The highest draw goes first, then play goes clockwise. For 2–4 players, there are two copies of numbers 1–13 in four colors, plus two jokers. For 5–6 players, use three copies and four jokers.')}</p>
    <div class="examples"><div><span>${t('顺组','Run')}</span><i>4</i><i>5</i><i>6</i></div><div><span>${t('群组','Group')}</span><i>7</i><i>7</i><i>7</i></div></div>
    <p>${t('顺组至少三张，同色连续递增，13 后不能接 1。群组为相同数字、颜色各异的三或四张。','A run is at least three consecutive numbers of the same color. You cannot follow 13 with 1. A group is three or four tiles with the same number in different colors.')}</p>
    <h3>${t('先破冰，再拆组','Open with 30 points')}</h3>
    <p>${t('首次出牌只能用手牌，一组或多组共计至少 30 点。此后每回合至少出一张手牌，可以拆分、补牌或重组。回合结束时所有桌牌都要组成合法牌组。','For your opening play, make one or more sets worth at least 30 points using only tiles from your rack. On later turns, play at least one tile from your rack. You may split, extend or rearrange sets as long as all sets are valid at the end of your turn.')}</p>
    <p>${t('百搭可代替任意一张牌，破冰按所代表的数字计。破冰后可用手牌或桌牌换出百搭，也可通过拆组取出，须当回合重新组牌。','A joker can stand for any tile. It scores the number it represents in your opening play. After opening, you can free a joker by replacing it with a rack or table tile, or by splitting a set. Reuse it in a valid set on the same turn.')}</p>
    <h3>${t('如何操作','Playing a turn')}</h3>
    <p>${t('依次点选多张牌，再点桌面空白处新建一组。也可拖动一张或多张牌到目标牌组，松手的位置决定插入顺序。选中桌牌后点「新建组」可以拆组。摆好的手牌可拖回牌架。','Select tiles in order and tap an empty space on the table to make a set. Drag one or more tiles into a set to insert them where you drop them. Select table tiles and tap New set to split them off. You can drag tiles you just played back to your rack.')}</p>
    <p>${game||room?turnSummary(t,currentRules()):t('开局前可设置每回合时间和出牌提示。好友房由房主统一设置。','Choose a turn limit and move hints before play. The host decides for the room.')}</p>
    ${!game&&!room||hintsEnabled()?`<p>${t('每点一次「提示」只摆一组或加一张。涉及多组的拆换会逐组高亮预览，点到最后一步才一起摆好。提示后仍可手动调整或撤销。','Hint places one set or adds one tile. For a move involving multiple sets, tap Next to preview each set. The final step moves them all together. You can still adjust or undo the move.')}</p>`:''}
    ${(game||room)&&untimed()?`<p>${t('本局不限时，请点「出牌」提交。点「摸牌」会放弃摆牌并结束回合。','No timer. Tap Play to submit. Draw discards your changes and ends your turn.')}</p>`:`<p>${t('限时回合结束时，合法牌组会自动出牌。好友房以服务器最后收到的桌面为准。没摆牌摸一张，未完成的桌面还原并罚摸三张。主动点「摸牌」会放弃摆牌并结束回合。','On timed turns, a valid play is submitted when the clock runs out. Online games use the last layout received by the server. If you make no move, you draw one tile. An incomplete move is undone and costs three draws. Tap Draw to discard your changes, draw one tile and end your turn.')}</p>`}
    <h3>${t('计分与胜负','Scoring and winning')}</h3>
    <p>${t('剩牌按数字扣分，百搭扣 30 分，赢家获得其他人扣分之和。牌库空后继续出牌，所有人连续过牌则剩牌点数最低者获胜，按差额算分。点数并列时按本局先手起的顺序决定。','Lose the face value of each tile left on your rack and 30 points per joker. The winner earns all points lost. Play continues when the pool is empty. If everyone passes in succession, the lowest rack total wins. Score the differences from that total. Ties go in turn order, starting with the first player.')}</p>
    <p>${t('每轮局数等于人数。先比胜局，再比累计积分，均相同则并列。抽先手时同点或百搭重抽。','Each round has one game per player. Most wins takes the match, with total points breaking ties. If both are tied, share the win. Draw again for a joker or duplicate number when choosing the starting player.')}</p>
    </article>`,'rules')
}
function audioPanel(){
  dialog(t('声音设置','Sound settings'),[['sound',t('游戏音效','Sound effects'),sound],['music',t('背景音乐','Background music'),music]].map(([key,name,on])=>`<div class="formline"><span>${name}</span><button role="switch" aria-checked="${on}" aria-label="${name}" class="switch" data-act="${key}"></button></div>`).join(''),'settings')
}
function standings(end=false){
  const last=game.history.at(-1)
  const title=!end?t('计分表','Scoreboard'):game.finished?t('比赛结束','Match over'):t('本局结束','Game over')
  const winners=end?(game.finished?game.winners:[last.winner]):[]
  const names=winners.map(i=>escape(nameAt(i))).join(t('、',', '))
  const outcome=winners.length>1?'share the win!':mode==='bot'&&winners[0]===0?'win!':'wins!'
  dialog(title,`${end?`<div class="winner">${icon('trophy')}${names} ${t('获胜',outcome)}</div><p class="sub">${last.blocked?t('牌库已空，全员过牌','Pool empty. Everyone passed.'):t('本局由 '+escape(nameAt(last.winner))+' 出完手牌',escape(nameAt(last.winner))+' cleared the rack.')}</p>`:''}
    ${end&&recentMoves.length?`<ol class="moveList finalMove">${moveItem(recentMoves[0])}</ol>`:''}
    <div class="score"><table><thead><tr><th>${t('玩家','Player')}</th>${game.players.map((p,i)=>`<th>${escape(nameAt(i))}</th>`).join('')}</tr></thead><tbody>
    ${game.history.map((g,i)=>`<tr><td>${t(`第 ${i+1} 局`,`Game ${i+1}`)}</td>${g.scores.map((n,j)=>`<td class="${j===g.winner?'best':''}">${n>0?'+':''}${n}</td>`).join('')}</tr>`).join('')}
    ${[t('积分','Points'),t('胜局','Wins')].map((word,i)=>`<tr><th>${word}</th>${game.players.map(p=>`<th>${i?p.wins:p.score}</th>`).join('')}</tr>`).join('')}
    </tbody></table></div>
    ${!end?`<p class="sub">${t('抽先手　','Opening draw · ')}${game.players.map((p,i)=>escape(nameAt(i))+' '+label(game.firstDraw[i])).join(t('　',' · '))}</p>`:''}
    ${end?(!game.finished?(!room||room.host===room.me?button('next',t('下一局','Next game'),'','primary wide'):t('<p>等待房主开启下一局</p>','<p>Waiting for the host to start the next game…</p>')):'')+button(!room?'home':game.finished?'leave':'exit',t('返回首页','Home'),'',game.finished?'primary wide':'wide'):''}`,end?'end':'score',!end)
}

function startLocal(resume=false){
  const saved=resume&&read('local')
  localRules=saved ? (saved.localRules??{turnSeconds:60,hints:true}) : {turnSeconds:config.turnSeconds,hints:config.hints}
  mode=saved?.mode??(config.shared?'shared':'bot')
  const names=Array.from({length:config.size},(_,i)=>mode==='shared'?'玩家 '+(i+1):['你','小岚','阿洛','青禾','木木','阿北'][i])
  save('config',config)
  startTurn(saved?.game??createGame(names,config.rounds))
}
function startTurn(next,consecutive=true){
  clearTimeout(botTask)
  stopFeedback()
  const move=publicMove(game,next,consecutive)
  if(!game||next.gameNo!==game.gameNo||!move)recentMoves=[]
  if(move)recentMoves=[move,...recentMoves.slice(0,23)]
  clearTimeout(toastTask)
  $('#toast').classList.remove('show')
  const present=!!move?.exact&&!document.hidden&&mode!=='shared'&&!next.over&&!modal.open
  if(dragging)suppress=performance.now()+160
  dragging=null;warning=false;preview=null;highlighted=[]
  draftSeq=room?.draftSeq??0;syncState=''
  game=next
  if(!room)save('local',game.finished?null:{game,mode,localRules})
  me=room?room.me:mode==='shared'?game.turn:0
  hidden=mode==='shared'&&!game.over
  deadline=room ? (untimed()?Infinity:Date.now()+room.deadline-room.now) : 0
  if(!game.last||game.over||mode==='shared'||['online','end'].includes(modal.dataset.tag))close()
  if(hidden)return passScreen()
  prepare(present)
}
function passScreen(){
  el.innerHTML=`<div class="home"><div class="tools">${languageButton()}</div><div class="pass"><div class="english">${t(`第 ${game.gameNo} 局`,`Game ${game.gameNo}`)}</div><h2>${t('请交给','Pass to ')}${escape(nameAt(me))}</h2>${button('ready',t('查看手牌','Show my rack'),'','primary wide')}${button('exit',t('保存并返回','Save and exit'),'','wide')}</div></div>`
  syncTiles('snap')
}
function prepare(present=false){
  hidden=false
  if(!room)deadline=untimed()?Infinity:Date.now()+localRules.turnSeconds*1000
  selected=[];history=[];draft=game.table
  hand=own().rack.slice().sort(compare)
  if(isMine()&&room?.draft){
    history.push([draft,hand])
    draft=room.draft
    const placed=new Set(draft.flat())
    hand=hand.filter(id=>!placed.has(id))
  }
  const show=present&&!reduced.matches
  board(!game.last?'deal':show?'turn':'snap')
  if(modal.open&&modal.dataset.tag==='moves'){
    if(isMine())close()
    else {
      const list=modal.querySelector('.moveList')
      const bottom=list.scrollTop>0?list.scrollHeight-list.scrollTop:0
      const scroll=modal.scrollTop
      moveHistory()
      if(bottom){
        const next=modal.querySelector('.moveList')
        next.scrollTop=next.scrollHeight-bottom
      }
      modal.scrollTop=scroll
    }
  }
  if(game.over){
    if(!document.hidden)play((game.finished?game.winners:[game.history.at(-1).winner]).includes(me)||mode==='shared'?'win':'lose')
    standings(true)
    return
  }
  if(!document.hidden){
    if(!game.last)play('deal')
    else if(recentMoves[0]?.exact){
      play(game.last.type==='play'?'meld':'draw')
      if(isMine()){
        const expected=game
        turnSound=setTimeout(()=>{if(game===expected&&isMine()&&!document.hidden)play('turn')},show?750:280)
      }
    }
  }
  scheduleBot()
}
function nameAt(i){return playerName(game.players[i].name,i,mode,room?.seats[i]?.bot)}
function moveText(move){
  const n=move.count, many=tiles(n)
  const verb={
    pass:t('过牌','passed'),
    draw:t('摸了 '+many,'drew '+many),
    timeout:t('超时摸了 '+many,'timed out and drew '+many),
    play:t('打出 '+many,'played '+many),
    open:t('破冰 · '+many,'opened with '+many),
    extend:t('加牌 · '+many,'added '+many),
    rearrange:t('重组 · '+many,'regrouped · '+many)
  }[move.kind]
  return (move.automatic?t('自动','auto-play · '):'')+verb
}
function miniTiles(ids,added=[]){
  return ids.map(id=>{
    const {joker,value,color}=tile(id)
    return `<i class="miniTile ${added.includes(id)?'added':''}" data-ink="${color}" aria-label="${label(id)}" title="${label(id)}">${joker?'✦':value}</i>`
  }).join('')
}
function moveHeading(move){
  return `<b>${escape(nameAt(move.player))}</b> <span>${moveText(move)}</span>`
}
function moveBar(){
  const move=recentMoves[0]
  const first=game.starter
  const ids=move?move.played:[game.firstDraw[first]]
  const heading=move?moveHeading(move):`<b>${escape(nameAt(first))}</b> ${t('抽到先手','drew highest')}`
  const readout=move?`${nameAt(move.player)} ${moveText(move)}`:nameAt(first)+t(' 抽到先手',' drew highest')
  const limit=innerWidth<440?3:innerWidth<710?5:8
  const detail=ids.length?' · '+ids.map(label).join(t('、',', ')):''
  return `<button class="moveBar" data-act="moves" aria-label="${escape(t('行动记录','Move history')+' · '+readout+detail)}">
    <span class="moveWho">${heading}</span>
    <span class="moveTiles">${miniTiles(ids.slice(0,limit))}${ids.length>limit?`<small>+${ids.length-limit}</small>`:''}</span>
    <span class="moveMore">${t('记录','History')}${icon('time')}</span></button>`
}
function moveItem(move){
  const rows=(caption,list,added)=>!list.length?'':`<div class="moveRows"><small>${caption}</small>
    <div>${list.map(row=>`<span>${miniTiles(row,added)}</span>`).join('')}</div></div>`
  return `<li><div class="moveTitle">${moveHeading(move)}</div>
    ${move.exact?'':`<small>${t('同步时仅收到最近一步','Only the latest move was available on sync.')}</small>`}
    ${rows(t('原牌组','Before'),move.from)}
    ${rows(t('现牌组','After'),move.to,move.played)}</li>`
}
function moveHistory(){
  if(!game||hidden)return
  const opening=game.firstDraw[game.starter]
  const note=localBot()?t('电脑已暂停，关闭后继续。','Bots pause while you read.'):
    t('回合计时继续。','The turn timer keeps running.')
  dialog(t('行动记录','Move history'),`<p class="sub">${note} ${t('金边标出新打出的牌。','Gold outlines mark newly played tiles.')}</p>
    <ol class="moveList">${recentMoves.map(moveItem).join('')}
      <li><b>${escape(nameAt(game.starter))}</b> ${t('抽到先手','drew highest')} ${miniTiles([opening])}</li>
    </ol>`,'moves')
}
function localBot(){
  return mode==='bot'&&game&&!game.over&&game.turn!==0
}
function scheduleBot(){
  clearTimeout(botTask)
  if(!localBot()||document.hidden||modal.open)return
  const expected=game
  botTask=setTimeout(()=>{
    if(expected!==game||!localBot()||document.hidden||modal.open)return
    act(chooseMove(expected))
  },botDelay(recentMoves[0]))
}
function stopFeedback(){
  clearTimeout(turnSound)
  arrivalsUntil=0
  document.querySelectorAll('.drawBack').forEach(node=>node.remove())
}
function animateDraw(move){
  if(move.player===me||move.played.length||!move.count||!Element.prototype.animate)return
  const origin=$('.pool').getBoundingClientRect()
  const dest=$(`.player[data-seat="${move.player}"]`).getBoundingClientRect()
  const x=origin.left+origin.width/2,y=origin.top+origin.height/2
  if(!origin.width||!dest.width)return
  const dx=dest.left+dest.width/2-x,dy=dest.top+dest.height/2-y
  for(let i=0;i<Math.min(3,move.count);i++){
    const node=document.createElement('i')
    node.className='drawBack'
    node.setAttribute('aria-hidden','true')
    node.style.left=x+'px'
    node.style.top=y+'px'
    el.append(node)
    const motion=node.animate([
      {transform:'scale(.45) rotate(-15deg)',opacity:0},
      {transform:`translate(${dx*.46}px,${dy*.45+23}px) scale(1.1) rotate(9deg)`,opacity:1,offset:.44},
      {transform:`translate(${dx}px,${dy}px) scale(.55)`,opacity:0}
    ],{duration:720,delay:i*90,easing:'ease-in-out',fill:'both'})
    motion.finished.then(()=>node.remove(),()=>node.remove())
  }
}
function board(style='move'){
  const mine=isMine()
  const move=recentMoves[0]
  const animate=style==='turn'
  const totalGames=game.rounds*game.players.length
  const progress=t(`第 ${game.gameNo} / ${totalGames} 局`,`<span class="gameWord">Game</span> ${game.gameNo}/${totalGames}`)
  const scoreLabel=t('计分表 · '+progress,`Scoreboard · Game ${game.gameNo} of ${totalGames}`)
  el.innerHTML=`<section class="game ${animate?'playingMove':''}">
    <div class="top">
      <div class="left">${tool('exit',t('返回首页','Home'),'back')}${button('score',progress,'trophy','plain',false,scoreLabel)}${room?'<span class="roomno">'+room.code+'</span>':''}</div>
      <div class="pool">${icon('tiles')} ${t('牌库','Pool')} <b>${countPool()}</b></div>${tools()}
    </div>
    <div class="players">${game.players.map((p,i)=>{
      const total=p.rackCount??p.rack.length
      return `<div data-seat="${i}" class="player ${game.turn===i?'active':''} ${move?.player===i?'acted':''}" title="${escape(nameAt(i))}　${p.opened?t('已破冰','Opened'):t('未破冰','Not open')} · ${t('积分 ','Score ')}${p.score}">
      <span>${escape(nameAt(i))}${room&&me===i?t(' (你)',' (you)'):''}</span>
      <small aria-label="${tiles(total)}">${total}<span class="unit">${t('张',total===1?'tile':'tiles')}</span>${p.opened?icon('check'):''}</small></div>`
    }).join('')}</div>
    <div class="announcement" role="status" aria-live="polite" aria-atomic="true">${moveBar()}</div>
    <div class="table" id="table"></div>
    <div class="status"><div class="ticker ${mine?'mine':''}">${icon('time')}<b id="clock"></b> <span>${mine?t('你的回合','Your turn'):escape(nameAt(game.turn))+t(' 的回合','’s turn')}</span></div>
      <div id="message"></div></div>
    <div id="rack"></div>
    <div class="bar"></div>
  </section>`
  redraw(style)
  if(animate){
    arrivalsUntil=performance.now()+1010
    animateDraw(move)
  }
  tick()
}
function sizeTable(){
  const table=$('#table'), rack=$('#rack')
  if(!table||!rack)return
  const width=rack.clientWidth-12
  const max=Math.min(73,innerHeight*.099)
  const cap=Math.max(7,Math.floor(width/Math.min(40,max)))
  let rows=Math.max(width<590?2:1,Math.ceil(hand.length/cap))
  const perRow=Math.max(1,Math.ceil(hand.length/rows))
  const w=Math.max(21,Math.floor(Math.min(max,width/perRow-3,(innerHeight*.275/rows-5)*.74)))
  rack.style.setProperty('--w',w+'px')
  rack.style.minHeight=Math.ceil((w*1.34+5)*Math.min(rows,2)+10)+'px'
  // Pack the groups into lines, progressively shrinking only when needed.
  const available=table.clientWidth-20
  let u=Math.min(57,innerHeight*.078,available/Math.max(5,...draft.map(g=>g.length))-3)
  const min=innerWidth<650?21:27
  for(;u>min;u--){
    let lines=1,x=0
    for(const row of draft){
      const span=(u+2)*row.length+19
      if(span+x>available){lines++;x=0}
      x+=span
    }
    if(lines*(u*1.34+23)<table.clientHeight-25)break
  }
  table.style.setProperty('--w',u+'px')
}
function redraw(style){
  const table=$('#table'),rack=$('#rack')
  const mine=isMine(), opened=own().opened
  const moves=changed(),checked=validate(game,draft)
  const canReturn=selected.length&&selected.every(id=>own().rack.includes(id)&&!hand.includes(id))
  const prior=table.scrollTop
  const move=recentMoves[0]
  const affected=!moves&&move?new Set(move.to):null
  table.innerHTML=draft.length?`<div class="spread">${draft.map((g,i)=>`<div data-group="${i}" class="group ${affected?.has(g)?'affected':''} ${style==='turn'?'landingSet':''} ${meld(g)?'':'invalid'} ${g.some(id=>own().rack.includes(id))?'changed':''}">${g.map(id=>piece(id)).join('')}</div>`).join('')}</div>`:
    `<div class="empty">${icon('tiles')}<b>${mine?t('首次出牌至少 30 点','Open with 30 points'):t('等待出牌','Waiting for a play')}</b><span>${mine?t('点选手牌后轻点此处，或直接拖到桌面','Select tiles and tap here, or drag them onto the table.'):t('每人 14 张牌，先出完手牌获胜','14 tiles each. Empty your rack first to win.')}</span></div>`
  rack.innerHTML=hand.map(id=>piece(id)).join('')
  const msg=!mine?game.over?t('本局结束','Game over'):opened?t('已破冰','Opened'):t('尚未破冰','Not open'):selected.length?t('已选 '+selected.length+' 张，点桌面新建组',`${selected.length} selected · Tap to make a set`):moves?
    checked.ok?`${opened?t('可出牌','Ready'):t('破冰成功','Opening ready')} · ${tiles(checked.played.length)}${t('，'+checked.points+' 点',', '+count(checked.points,'pt'))}`:message(checked.error):
    opened?t('可加牌或重组桌牌','Extend or rearrange sets'):t('破冰需要 30 点','30 points to open')
  const status=$('#message')
  status.textContent=msg
  status.className=mine&&moves&&!checked.ok?'warn':''
  if(mine)showSync(checked)
  const sortLabel=sortMode==='color'?t('按数字排序','Sort by number'):t('按颜色排序','Sort by color')
  $('.bar').innerHTML=`<div class="assist">${button('sort',sortMode==='color'?t('按数字','Number'):t('按颜色','Color'),'sort','textbtn',false,sortLabel)}
    ${hintsEnabled()?button('hint',preview?t('下一步','Next'):highlighted.length?t('再提示','Hint again'):t('提示','Hint'),'hint','textbtn',!mine||!hand.length):''}${button('undo',t('撤销','Undo'),'undo','textbtn',!mine||(!history.length&&!selected.length&&!preview))}
    ${moves?button('reset',t('还原','Reset'),'reset','textbtn'):''}</div>
    <div class="actions">${selected.length?button('new',t('新建组','New set'),'plus','compact'):''}
    ${canReturn?button('return',t('收回','Take back'),'','compact'):''}
    ${button('draw',countPool()?t('摸牌','Draw'):t('过牌','Pass'),'','outline',!mine)}
    ${button('submit',t('出牌','Play'),'','primary',!mine||!checked.ok)}</div>`
  sizeTable()
  table.scrollTop=prior
  if(style==='turn'&&table.scrollHeight>table.clientHeight){
    const target=table.querySelector('.piece.recent')||table.querySelector('.affected')
    if(target){
      const rect=target.getBoundingClientRect(),bounds=table.getBoundingClientRect()
      if(rect.bottom>bounds.bottom||rect.top<bounds.top)
        table.scrollTop+=rect.top-bounds.top-(bounds.height-rect.height)/2
    }
  }
  const source=style==='turn'&&move?.count &&
    (move.played.length?$(`.player[data-seat="${move.player}"]`):move.player===me?$('.pool'):null)
  syncTiles(style,source?source.getBoundingClientRect():null)
}
function tick(){
  const clock=$('#clock')
  if(globalThis.ClubTable?.replay){if(clock)clock.textContent='—';return}
  if(!clock||!game||game.over||hidden)return
  if(localBot()){
    clock.textContent='···'
    return
  }
  if(untimed()){
    clock.textContent='∞'
    clock.setAttribute('aria-label',t('不限时','No time limit'))
    return
  }
  const left=Math.max(0,Math.ceil((deadline-Date.now())/1000))
  clock.textContent=left+'s'
  clock.parentElement.classList.toggle('urgent',left<=10)
  if(isMine()&&left<=10&&!warning){warning=true;play('warning')}
  if(!left&&!room&&!busy)act({type:'timeout',dirty:changed(),table:draft})
  // During a rolling deployment, older rooms only support explicit plays.
  if(room&&!room.autoPlay&&active()&&deadline-Date.now()<750&&validate(game,draft).ok) {
    act({type:'play',table:draft})
  }
}
setInterval(tick,200)
function showSync(checked=validate(game,draft)){
  if(!isMine()||!$('#message'))return
  const note=$('#sync')||document.createElement('small')
  note.id='sync'
  note.textContent=syncState==='pending'?t('同步中…','Syncing…'):
    syncState==='failed'?t('未同步，请手动出牌','Not synced. Tap Play.'):
    untimed()?'':checked.ok?t('到时自动出牌','Auto-play when time runs out'):
    changed()?t('未完成，超时罚摸三张','Incomplete · Draw 3 on timeout'):''
  if(note.textContent)$('#message').append(note)
  else note.remove()
}
async function report(){
  if(globalThis.ClubTable?.replay||!room||!isMine())return
  const dirty=changed(),key=serial,seq=++draftSeq
  const request={...auth(),dirty,seq,table:dirty?draft:null}
  const current=()=>key===serial&&room?.version===request.version&&seq===draftSeq&&isMine()
  syncState='pending'
  for(let attempt=0;current();attempt++){
    try{
      const result=await api('dirty',request,2400)
      if(!current())return
      if(result.autoPlay&&result.draftSeq!==seq)throw Error('outdated')
      syncState=''
      showSync()
      return
    }catch{
      if(!current())return
      syncState='failed'
      showSync()
      if(Date.now()>=deadline)return
      await new Promise(resolve=>setTimeout(resolve,Math.min(1500,250*(attempt+1))))
    }
  }
}
function change(rows,rack,focus=[]){
  preview=null;highlighted=focus
  if(JSON.stringify(rows)===JSON.stringify(draft)){
    selected=[];hand=rack;redraw();return
  }
  history.push([draft,hand])
  draft=rows;hand=rack;selected=[]
  report();redraw();play('place')
}
function reset(once=false){
  if(!active())return
  const cancelPreview=once&&preview
  preview=null;highlighted=[]
  if(!cancelPreview&&(!once||!selected.length)){
    if(history.length)[draft,hand]=once?history.pop():history[0]
    if(!once)history=[]
  }
  selected=[];play('undo');report();redraw()
}
function hint(){
  if(!hintsEnabled()||!active())return
  if(draft.some(row=>!meld(row)))return notify(t('请先补齐红框内的牌组，或撤销这一步','Complete the sets outlined in red, or undo this move.'))
  const plan=preview||nextHint(game,draft,hand)
  if(!plan){
    if(validate(game,draft).ok)return notify(t('没有更多提示，可以出牌了','No more hints. Tap Play to submit.'))
    return notify(changed()?t('没有找到下一步，可以调整或还原桌面','No further move found. Adjust the tiles or tap Reset.'):t('暂时没找到合适的牌组，可以摸牌','No set found. Try drawing a tile.'))
  }
  const index=plan.index??0, group=plan.groups[index]
  const desc=group.map(label).join(t('、',', '))
  if(index+1<plan.groups.length){
    preview={...plan,index:index+1}
    selected=[];highlighted=group
    redraw()
    play('select')
    return notify(t(`拆组预览 ${index+1}/${plan.groups.length}　${desc}。点「下一步」继续`,`Preview ${index+1}/${plan.groups.length} · ${desc}. Tap Next to continue.`),true)
  }
  const used=new Set(plan.table.flat())
  const added=hand.filter(id=>used.has(id))
  change(plan.table,hand.filter(id=>!used.has(id)),group)
  const check=validate(game,draft)
  if(!check.ok)return notify(message(check.error)+t('，再点一次提示继续',' Tap Hint again to continue.'))
  if(plan.kind==='add')return notify(t('加上'+label(added[0])+'，组成 '+desc,`Added ${label(added[0])} · ${desc}`))
  if(plan.kind==='split')return notify(t('重组完成，最后一组为 ','Rearranged · Last set · ')+desc)
  notify((meld(group).type==='run'?t('顺组　','Run · '):t('群组　','Group · '))+desc)
}
function select(id){
  if(!active())return
  if(!own().opened&&!own().rack.includes(id))return notify(t('破冰后的回合才能移动桌上的牌','You can move table tiles after your opening turn.'))
  preview=null;highlighted=[]
  if(selected.includes(id))selected=selected.filter(n=>n!==id)
  else selected.push(id)
  play('select');redraw()
}
// Dropping on blank felt creates a group. The target slot is counted before
// extracting selected tiles, so reordering inside a single group also works.
function move(ids,to=-1,slot=Infinity){
  if(!active()||!ids.length)return
  if(!own().opened&&(ids.some(id=>!own().rack.includes(id))||draft[to]?.some(id=>!own().rack.includes(id))))
    return notify(t('破冰时只能用自己的手牌另组新牌','Open with new sets from your own rack.'))
  if(to===-2&&ids.some(id=>!own().rack.includes(id)))return notify(t('原有桌牌不能放回手中','You cannot return existing table tiles to your rack.'))
  const rest=arr=>arr.filter(id=>!ids.includes(id))
  const insert=arr=>[...rest(arr.slice(0,slot)),...ids,...rest(arr.slice(slot))]
  const rows=draft.map((g,i)=>to===i?insert(g):rest(g)).filter(g=>g.length)
  if(to===-1)rows.push(ids.slice())
  const rack=to===-2?insert(hand):rest(hand)
  if(to===-2&&ids.every(id=>hand.includes(id))){
    hand=rack;selected=[];redraw();play('place')
  }else change(rows,rack)
}
function destination(node,x,y,ids){
  const group=node?.closest('[data-group],#rack')
  if(group){
    const slot=[...group.querySelectorAll('[data-piece]')].filter(p=>{
      const r=p.getBoundingClientRect()
      return r.bottom<y || (r.top<=y&&r.left+r.width/2<x)
    }).length
    move(ids,group.id==='rack'?-2:+group.dataset.group,slot)
  }else if(node?.closest('#table'))move(ids)
  else redraw('move')
}
document.addEventListener('pointerdown',e=>{
  unlock()
  pointerBoard=e.target.closest('.game')
  // The DOM hit boxes already represent the final layout during a flight.
  // Settle the animation before a drag, without delaying the player's turn.
  if(performance.now()<arrivalsUntil&&e.target.closest('#rack,#table')){
    cancelMovement()
    if(e.target.closest('#table .piece')){
      pointerBoard=null
      suppress=performance.now()+180
      return
    }
  }
  const p=e.target.closest('button[data-piece]')
  if(!p||!active()||!e.isPrimary||e.button!==0)return
  const id=+p.dataset.piece
  if(!own().opened&&!own().rack.includes(id))return
  dragging={id,x:e.clientX,y:e.clientY,key:e.pointerId}
})
document.addEventListener('pointermove',e=>{
  if(!dragging||e.pointerId!==dragging.key)return
  const {x,y,id}=dragging
  if(!dragging.ids&&Math.hypot(e.clientX-x,e.clientY-y)<6)return
  if(!dragging.ids){
    dragging.ids=selected.includes(id)?selected.slice():[id]
    play('select')
  }
  dragging.ids.forEach((n,i)=>dragTile(n,e.clientX+(i-dragging.ids.indexOf(id))*26,e.clientY))
  const group=document.elementFromPoint(e.clientX,e.clientY)?.closest('[data-group],#rack')
  if(group!==$('.hover')){
    $('.hover')?.classList.remove('hover')
    group?.classList.add('hover')
  }
})
let suppress=0
document.addEventListener('pointerup',e=>{
  if(!dragging||dragging.key!==e.pointerId)return
  const {ids}=dragging
  dragging=null
  if(ids){
    $('.hover')?.classList.remove('hover')
    suppress=performance.now()+100
    destination(document.elementFromPoint(e.clientX,e.clientY),e.clientX,e.clientY,ids)
    if($('#table'))redraw()
  }
})
document.addEventListener('pointercancel',()=>{if(dragging){dragging=null;redraw()}})
function cancelMovement(){
  stopFeedback()
  $('.game')?.classList.remove('playingMove')
  if($('#table'))syncTiles('snap')
}
window.addEventListener('resize',()=>{
  if(!$('#table'))return
  $('.announcement').innerHTML=moveBar()
  sizeTable()
  cancelMovement()
})
reduced.addEventListener?.('change',cancelMovement)
modal.addEventListener('close',scheduleBot)
document.addEventListener('visibilitychange',()=>{
  cancelMovement()
  scheduleBot()
  if(!document.hidden&&room){
    clearTimeout(pollTask)
    poll(serial)
  }
})
document.addEventListener('scroll',e=>{if(['rack','table'].includes(e.target.id))syncTiles('snap')},true)

function auth(){return {code:room.code,token:room.token,version:room.version}}
// The standalone table and its existing invites stay usable on their own.
function clubRoom(join=false, name='', seats) {
  if(globalThis.ClubTable || !(location.hostname==='cogniflux.me'||location.hostname==='localhost'&&location.port==='19371')
      || new URLSearchParams(location.search).has('legacy'))return false
  const url=new URL(join?'/room/join':'/room/new',location.origin)
  url.searchParams.set('game','rummy')
  url.searchParams.set('lang',lang)
  if(seats)url.searchParams.set('seats',seats)
  if(name)try{sessionStorage.setItem('tableclub.draft',name)}catch{}
  location.assign(url.href)
  return true
}
async function api(op,data,timeout=9000){
  if(globalThis.ClubTable)return ClubTable.request(op,data)
  const response=await fetch('./api/'+op,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data),signal:AbortSignal.timeout(timeout)})
  const state=await response.json()
  if(!response.ok)throw Object.assign(new Error(message(state.error)),{status:response.status})
  return state
}
function receive(state){
  lastSuccess=Date.now()
  if(room&&state.version<=room.version)return
  const previous=room
  room=state
  if(!globalThis.ClubTable)save('session',{code:room.code,token:room.token})
  mode='room'
  if(!room.game){
    const exiting=modal.dataset.tag==='exit'
    lobby()
    if(exiting)exitPanel()
  }else if(game&&!game.over&&state.game.gameNo===game.gameNo&&state.game.turn===game.turn&&state.deadline===previous.deadline&&
    (state.deadline||state.version===previous.version+1)){
    game=state.game;me=state.me;report()
  }else startTurn(room.game,!!previous&&state.version===previous.version+1)
}
async function poll(key){
  if(key!==serial||!room||pollingKey===key)return
  pollingKey=key
  try{
    const state=await api('state',auth())
    if(key===serial&&room)receive(state)
  }catch(err){
    if(key!==serial)return
    if(err.status===404||err.status===403){save('session',null);home();notify(err.message);return}
    if(Date.now()-lastSuccess>4000)notify(t('正在重新连接房间…','Reconnecting to the room…'))
  }finally{if(pollingKey===key)pollingKey=undefined}
  if(key===serial&&room)pollTask=setTimeout(()=>poll(key),pollDelay(room,document.hidden))
}
async function send(op,params){
  if(busy)return
  busy=true
  const key=serial
  try{
    const state=await api(op,{...(room?auth():{}),...params})
    if(key!==serial)return
    if(!room){
      if(modal.dataset.tag!=='online'&&op!=='state'){
        api('leave',{code:state.code,token:state.token}).catch(()=>{})
        return
      }
      close()
      updateURL(true)
      receive(state)
      pollTask=setTimeout(()=>poll(key),700)
    }else receive(state)
  }catch(err){
    if(key!==serial)return
    if(op==='state'&&[403,404].includes(err.status)){save('session',null);home()}
    const msg=err.status?err.message:t('无法连接服务器，请检查网络后重试','Cannot reach the server. Check your connection and try again.')
    if(modal.open&&$('.err'))$('.err').textContent=msg
    else notify(msg)
    play('error')
  }finally{if(key===serial)busy=false}
}
function act(action){
  if(busy||!game)return
  if(room)return send('action',{action})
  try{startTurn(advance(game,action))}
  catch(error){notify(message(error.message));play('error')}
}
function exitPanel(){
  if(globalThis.ClubTable)return ClubTable.menu()
  if(!room){home();return}
  if(game?.over){dialog(t('离开房间','Leave room'),t('<p>离开后下局将由电脑接手。</p>','<p>A bot will take your place in the next game.</p>')+button('leave',t('确认离开','Leave room'),'','primary wide')+button('backscore',t('取消','Cancel'),'','wide'),'end',false);return}
  dialog(t('离开房间','Leave room'),`<p>${game?t('离开后将由电脑接手你的牌。','A bot will take over your rack when you leave.'):t('离开后会释放你的座位。','Leaving will free up your seat.')}</p>${button('leave',t('确认离开','Leave room'),'','primary wide')}${button('close',t('取消','Cancel'),'','wide')}`,'exit')
}
function leave(){
  const session=read('session')
  if(session)api('leave',session).catch(()=>{})
  save('session',null);home()
}
async function invite(){
  const url=new URL(location.href)
  url.search='?room='+room.code+'&lang='+lang
  try{await navigator.clipboard.writeText(url.href);notify(t('已复制邀请链接','Invite link copied.'))}
  catch{invitePanel(url.href)}
}
function invitePanel(link){
  dialog(t('邀请好友','Invite friends'),`<p>${t('将链接发给好友，或输入房间号 ','Share this link or enter room code ')}${room.code}</p><input id="link" readonly value="${escape(link)}">`,'invite');$('#link').select()
}
function joinRoom(op){
  const name=$('#name').value.trim(),code=$('#code')?.value.trim()
  if(!name)return $('.err').textContent=t('请填写昵称','Enter your nickname.')
  if(op==='join'&&!/^\d{6}$/.test(code))return $('.err').textContent=t('请填写 6 位房间号','Enter a six-digit room code.')
  save('config',config);save('name',name)
  $('.err').textContent=t('连接中…','Connecting…')
  send(op,op==='join'?{name,code}:{name,rounds:config.rounds,capacity:config.size,turnSeconds:config.turnSeconds,hints:config.hints})
}
// Refresh the labels only. Starting a new turn here would discard an unplayed
// draft, change the deadline and potentially uncover a shared rack.
function switchLanguage(){
  const tag=modal.open?modal.dataset.tag:''
  const scroll=$('#table')?.scrollTop||0
  const rackScroll=$('#rack')?.scrollTop||0
  const joining=$('#code')
  const code=joining?.value
  const link=$('#link')?.value
  setLanguage(t('en','zh'))
  save('lang',lang)
  updateURL()
  localizePage()
  $('#toast').classList.remove('show')
  $('#toast').textContent=''
  if(hidden)passScreen()
  else if(game){
    board('snap')
    if($('#table')){
      $('#table').scrollTop=scroll
      $('#rack').scrollTop=rackScroll
      if(scroll||rackScroll)syncTiles('snap')
    }
  }
  else if(room)renderLobby()
  else renderHome()
  if(!modal.open)return
  const panels={
    local:setup,online:()=>online(!!joining,code),session:()=>online(),
    moves:moveHistory,rules,settings:audioPanel,score:()=>standings(),exit:exitPanel,
    end:()=>modal.querySelector('[data-act="backscore"]')?exitPanel():standings(true),
    invite:()=>{const url=new URL(link);url.searchParams.set('lang',lang);invitePanel(url.href)}
  }
  panels[tag]?.()
}
const actions={
  moves:moveHistory,language:switchLanguage,close,home,settings:audioPanel,rules,local:setup,online:()=>clubRoom()||online(),start:()=>startLocal(),resume:()=>startLocal(true),
  solo:()=>{config.shared=false;setup()},shared:()=>{config.shared=true;setup()},
  'create-tab':()=>online(),'join-tab':()=>online(true),create:()=>joinRoom('create'),join:()=>joinRoom('join'),
  begin:()=>send('start',{fill:true}),nofill:()=>send('start',{fill:false}),
  reconnect:()=>send('state',read('session')),invite,exit:exitPanel,leave,forget:leave,
  sound:()=>{sound=!sound;save('sound',sound);settings(sound,music);audioPanel();play('click')},
  music:()=>{music=!music;save('music',music);settings(sound,music);audioPanel()},
  ready:()=>prepare(),backscore:()=>standings(true),score:()=>standings(),next:()=>act({type:'next'}),new:()=>move(selected),return:()=>move(selected,-2),
  sort:()=>{sortMode=sortMode==='color'?'value':'color';hand=hand.slice().sort(compare);redraw();play('place')},
  reset:()=>reset(),undo:()=>reset(true),hint,
  draw:()=>{if(active())act({type:'draw'})},
  submit:()=>{if(active())act({type:'play',table:draft})}
}
document.addEventListener('click',e=>{
  if(performance.now()<suppress||!document.contains(e.target))return
  // Ignore a pointer press begun on the previous board. Keyboard clicks have detail 0.
  if(e.detail&&pointerBoard&&!pointerBoard.isConnected)return
  const node=e.target
  const p=node.closest('button[data-piece]')
  if(p)return select(+p.dataset.piece)
  const a=node.closest('[data-act]')?.dataset.act
  if(a){
    if(!['draw','undo','reset','submit','sort','hint','sound'].includes(a))play('click')
    if(a.startsWith('size-')){
      config.size=+a.slice(-1)
      $('.choice .chosen')?.classList.remove('chosen')
      node.closest('button').classList.add('chosen');summary()
    }else actions[a]?.()
  }else if(selected.length&&node.closest('#table,#rack')){
    destination(node,e.clientX,e.clientY,selected)
  }else if(node===modal&&modal.dataset.tag!=='end'){
    const r=modal.getBoundingClientRect()
    if(e.clientX<r.left||e.clientY<r.top||e.clientX>r.right||e.clientY>r.bottom)close()
  }
})
document.addEventListener('change',e=>{if(e.target.id==='rounds'){config.rounds=+e.target.value;summary()}})
modal.addEventListener('cancel',e=>{e.preventDefault();if(modal.dataset.tag!=='end')close()})
document.addEventListener('keydown',e=>{
  unlock()
  if(modal.open){
    if(e.key==='Enter'&&e.target.matches('#name,#code'))joinRoom($('#code')?'join':'create')
    return
  }
  if(e.key==='Escape'&&(selected.length||preview)){selected=[];preview=null;highlighted=[];redraw()}
  if(e.key==='Enter'&&selected.length&&!e.target.matches('button'))move(selected)
})
if(globalThis.ClubTable)ClubTable.mount(next=>{
  if(ClubTable.replay){mode='room';room=next;close();startTurn(next.game,false);return}
  receive(next)
  if(!ClubTable.replay)pollTask=setTimeout(()=>poll(serial),700)
})
else {
home()
const code=query.get('room')
if(/^\d{6}$/.test(code))online(true,code)
else if(query.get('online')==='1')online()
else if(['zh','en'].includes(query.get('tutorial'))&&location.protocol!=='file:'){
  location.replace('./tutorial/?lang='+query.get('tutorial'))
}
}
