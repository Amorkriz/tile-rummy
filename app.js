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
const colorNames=['红','蓝','橙','黑']
const button=(act,label,ico='',cls='',disabled=false)=>`<button class="${cls}" data-act="${act}" ${disabled?'disabled':''}>${ico?icon(ico):''}${label}</button>`
const tool=(act,label,ico)=>`<button class="tool" data-act="${act}" title="${label}" aria-label="${label}">${icon(ico)}</button>`
let sound=read('sound',true), music=read('music',false), config=read('config',{size:3,rounds:1,shared:false})
let room=null, game=null, me=0, mode='', deadline=0, hidden=false, busy=false, warning=false
let draft=[], hand=[], selected=[], history=[], dragging=null, sortMode='color'
let toastTask,botTask,pollTask,serial=0,lastSuccess=0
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
const label=id=>tile(id).joker?'百搭':colorNames[tile(id).color]+tile(id).value
settings(sound,music)

function notify(message,long=false){
  clearTimeout(toastTask)
  const node=$('#toast')
  node.textContent=message
  node.classList.add('show')
  toastTask=setTimeout(()=>node.classList.remove('show'),long?4100:2450)
}
function tools(){
  return `<div class="tools">${tool('rules','游戏规则','book')}${tool('settings','声音设置','settings')}</div>`
}
function dialog(title,content,tag='',dismiss=true){
  modal.dataset.tag=tag
  modal.innerHTML=`<header><h2>${title}</h2>${dismiss?tool('close','关闭','close'):''}</header>${content}`
  if(!modal.open)modal.showModal()
  modal.scrollTop=0
}
function close(){modal.close();modal.dataset.tag=''}
function piece(id,hero){
  const t=tile(id)
  if(hero!==undefined)return `<span data-piece="h${id}" data-value="${t.value}" data-color="${t.color}" data-hero="${hero}"></span>`
  return `<button aria-label="${label(id)}" aria-pressed="${selected.includes(id)}" class="piece ${selected.includes(id)?'selected':''} ${game.last?.played.includes(id)?'recent':''} ${highlighted.includes(id)?'suggested':''}" data-piece="${id}" data-value="${t.value}" data-color="${t.color}"></button>`
}
function home(){
  close()
  clearTimeout(botTask);clearTimeout(pollTask);serial++
  game=room=null;mode='';hidden=busy=false;dragging=null
  $('#toast').classList.remove('show')
  el.innerHTML=`<section class="home">
    ${tools()}
    <div class="landing">
      <div class="display" aria-hidden="true">${piece(6,-1)}${piece(45,0)}${piece(19,1)}</div>
      <h1>以色列麻将</h1>
      <div class="english">Tile Rummy</div>
      <nav>${button('local','本地游戏','local','primary')}${button('online','好友房间','users','outline')}</nav>
      <div class="resume">${read('local')?button('resume','继续本地对局','undo','plain'):''}${read('session')?button('reconnect','返回房间 '+escape(read('session').code),'users','plain'):''}</div>
    </div></section>`
  syncTiles('deal')
}
function options(){
  return `<div class="formline"><b>人数</b><div class="choice">${[2,3,4,5,6].map(n=>button('size-'+n,n,'',config.size===n?'chosen':'')).join('')}</div></div>
  <div class="formline"><label for="rounds">轮数</label><select id="rounds">${Array.from({length:20},(_,i)=>`<option value="${i+1}" ${config.rounds===i+1?'selected':''}>${i+1} 轮</option>`).join('')}</select></div>
  <p class="sub" id="summary"></p>`
}
function summary(){
  if($('#summary'))$('#summary').textContent=`${config.size>4?'扩展 · 160 张牌':'经典 · 106 张牌'}　每轮 ${config.size} 局，共 ${config.size*config.rounds} 局`
}
function setup(){
  dialog('本地游戏',`<div class="tabs">${button('solo','人机对战','',!config.shared?'chosen':'')}${button('shared','同机轮流','',config.shared?'chosen':'')}</div>
    <p class="sub" id="modeinfo">${config.shared?'换人时会遮住手牌，请将设备交给下一位玩家。':'你和电脑对战，人数包含你自己。'}</p>${options()}
    ${read('local')?'<p class="notice">开始新对局将替换本地存档。</p>':''}
    ${button('start','开始游戏','','primary wide')}`,'local')
  summary()
}
function online(join=false,code=''){
  if(location.protocol==='file:'){location.href='https://cogniflux.me/rummy/?online=1';return}
  if(read('session'))return dialog('已有房间',`<p>房间 ${escape(read('session').code)} 仍有你的座位。</p>${button('reconnect','返回房间','','primary wide')}${button('forget','退出原房间','','wide')}`)
  const name=$('#name')?.value??read('name','')
  dialog('好友房间',`<div class="tabs">${button('create-tab','创建房间','',!join?'chosen':'')}${button('join-tab','加入房间','',join?'chosen':'')}</div>
    <label class="field">昵称<input id="name" autocomplete="nickname" maxlength="16" placeholder="输入你的昵称" value="${escape(name)}"></label>
    ${join?`<label class="field">房间号<input id="code" inputmode="numeric" autocomplete="off" maxlength="6" placeholder="6 位房间号" value="${escape(code)}"></label>`:options()}
    <div class="err"></div>${button(join?'join':'create',join?'加入房间':'创建房间','','primary wide')}`,'online')
  summary()
}
function lobby(){
  close()
  const host=room.me===room.host, n=room.seats.length, full=n===room.capacity
  $('#toast').classList.remove('show')
  el.innerHTML=`<section class="home"><div class="lobby">
    <header>${tool('exit','离开房间','back')}<h2>好友房间</h2>${tool('invite','复制邀请链接','copy')}</header>
    <p class="sub">房间号</p><button data-act="invite" class="code">${room.code}</button>
    <p>${room.capacity} 人桌 · ${room.rounds} 轮　${button('invite','复制邀请链接','copy','plain')}</p>
    <div class="seats">${Array.from({length:room.capacity},(_,i)=>{
      const seat=room.seats[i]
      return `<div>${seat?escape(seat.name):'<small>等待加入</small>'}<small>${room.me===i?'你　':''}${room.host===i?'房主':''}</small></div>`
    }).join('')}</div>
    ${host?button('begin',full?'开始游戏':'由电脑补齐并开始','','primary wide')+(!full&&n>=2?button('nofill',`按现有 ${n} 人开始`,'','wide'):''):'<p>等待房主开始游戏</p>'}
    </div></section>`
  syncTiles()
}
function rules(){
  dialog('游戏规则',`<article>
    <h3>先出完手牌就赢</h3>
    <p>每人拿 14 张牌，抽到最大数字的先手，随后顺时针轮流。经典版 2–4 人，四色 1–13 各两套，另有两张百搭。5–6 人扩展使用三套和四张百搭。</p>
    <div class="examples"><div><span>顺组</span><i>4</i><i>5</i><i>6</i></div><div><span>群组</span><i>7</i><i>7</i><i>7</i></div></div>
    <p>顺组至少三张，同色连续递增，13 后不能接 1。群组为相同数字、颜色各异的三或四张。</p>
    <h3>先破冰，再拆组</h3>
    <p>首次出牌只能用手牌，一组或多组共计至少 30 点。此后每回合至少出一张手牌，可以拆分、补牌或重组。回合结束时所有桌牌都要组成合法牌组。</p>
    <p>百搭可代替任意一张牌，破冰按所代表的数字计。破冰后可用手牌或桌牌换出百搭，也可通过拆组取出，须当回合重新组牌。</p>
    <h3>如何操作</h3>
    <p>依次点选多张牌，再点桌面空白处新建一组。也可拖动一张或多张牌到目标牌组，松手的位置决定插入顺序。选中桌牌后点「新建组」可以拆组。摆好的手牌可拖回牌架。</p>
    <p>每点一次「提示」只摆一组或加一张。涉及多组的拆换会逐组高亮预览，点到最后一步才一起摆好。提示后仍可手动调整或撤销。</p>
    <p>每回合 60 秒。牌组合法时可点「出牌」，倒计时结束也会自动出牌。好友房以服务器最后收到的桌面为准。没摆牌摸一张，未完成的桌面还原并罚摸三张。主动点「摸牌」会放弃摆牌并结束回合。</p>
    <h3>计分与胜负</h3>
    <p>剩牌按数字扣分，百搭扣 30 分，赢家获得其他人扣分之和。牌库空后继续出牌，所有人连续过牌则剩牌点数最低者获胜，按差额算分。点数并列时按本局先手起的顺序决定。</p>
    <p>每轮局数等于人数。先比胜局，再比累计积分，均相同则并列。抽先手时同点或百搭重抽。</p>
    </article>`,'rules')
}
function audioPanel(){
  dialog('声音设置',[['sound','游戏音效',sound],['music','背景音乐',music]].map(([key,name,on])=>`<div class="formline"><span>${name}</span><button role="switch" aria-checked="${on}" aria-label="${name}" class="switch" data-act="${key}"></button></div>`).join(''),'settings')
}
function standings(end=false){
  const last=game.history.at(-1)
  const title=!end?'计分表':game.finished?'比赛结束':'本局结束'
  const names=end?(game.finished?game.winners:[last.winner]).map(i=>escape(game.players[i].name)).join('、'):''
  dialog(title,`${end?`<div class="winner">${icon('trophy')}${names} 获胜</div><p class="sub">${last.blocked?'牌库已空，全员过牌':'本局由 '+escape(game.players[last.winner].name)+' 出完手牌'}</p>`:''}
    <div class="score"><table><thead><tr><th>玩家</th>${game.players.map(p=>`<th>${escape(p.name)}</th>`).join('')}</tr></thead><tbody>
    ${game.history.map((g,i)=>`<tr><td>第 ${i+1} 局</td>${g.scores.map((n,j)=>`<td class="${j===g.winner?'best':''}">${n>0?'+':''}${n}</td>`).join('')}</tr>`).join('')}
    ${['积分','胜局'].map((word,i)=>`<tr><th>${word}</th>${game.players.map(p=>`<th>${i?p.wins:p.score}</th>`).join('')}</tr>`).join('')}
    </tbody></table></div>
    ${!end?`<p class="sub">抽先手　${game.players.map((p,i)=>escape(p.name)+' '+label(game.firstDraw[i])).join('　')}</p>`:''}
    ${end?(!game.finished?(!room||room.host===room.me?button('next','下一局','','primary wide'):'<p>等待房主开启下一局</p>'):'')+button(!room?'home':game.finished?'leave':'exit','返回首页','',game.finished?'primary wide':'wide'):''}`,end?'end':'score',!end)
}

function startLocal(resume=false){
  const saved=resume&&read('local')
  mode=saved?.mode??(config.shared?'shared':'bot')
  const names=Array.from({length:config.size},(_,i)=>mode==='shared'?'玩家 '+(i+1):['你','小岚','阿洛','青禾','木木','阿北'][i])
  save('config',config)
  startTurn(saved?.game??createGame(names,config.rounds))
}
function startTurn(next){
  clearTimeout(botTask)
  dragging=null;warning=false;preview=null;highlighted=[]
  draftSeq=room?.draftSeq??0;syncState=''
  game=next
  if(!room)save('local',game.finished?null:{game,mode})
  me=room?room.me:mode==='shared'?game.turn:0
  hidden=mode==='shared'&&!game.over
  deadline=hidden?0:room?Date.now()+room.deadline-room.now:Date.now()+60_000
  if(!game.last||game.over||mode==='shared'||['online','end'].includes(modal.dataset.tag))close()
  if(hidden){
    el.innerHTML=`<div class="home"><div class="pass"><div class="english">第 ${game.gameNo} 局</div><h2>请交给${escape(own().name)}</h2>${button('ready','查看手牌','','primary wide')}${button('exit','保存并返回','','wide')}</div></div>`
    syncTiles('snap')
    return
  }
  prepare()
}
function prepare(){
  hidden=false
  if(!room)deadline=Date.now()+60000
  selected=[];history=[];draft=game.table
  hand=own().rack.slice().sort(compare)
  if(isMine()&&room?.draft){
    history.push([draft,hand])
    draft=room.draft
    const placed=new Set(draft.flat())
    hand=hand.filter(id=>!placed.has(id))
  }
  board(game.last?'move':'deal')
  if(game.over){
    play((game.finished?game.winners:[game.history.at(-1).winner]).includes(me)||mode==='shared'?'win':'lose')
    standings(true)
    return
  }
  if(!game.last){
    play('deal')
    notify(`${escapeText(game.starter)} 抽到${label(game.firstDraw[game.starter])}，先出牌`)
  }else{
    const last=game.last
    if(last.automatic)notify(escapeText(last.player)+' 已到时自动出牌，共 '+last.count+' 张')
    if(last.type==='timeout')notify(escapeText(last.player)+' 超时，罚摸 '+last.count+' 张')
    play(last.type==='play'?'meld':'draw')
    if(isMine())setTimeout(()=>{if(isMine())play('turn')},390)
  }
  if(mode==='bot'&&!isMine()){
    botTask=setTimeout(()=>{if(mode==='bot'&&game&&!isMine()&&!game.over)act(chooseMove(game))},game.last?1300:1850)
  }
}
function escapeText(i){return game.players[i].name}
function board(style='move'){
  const mine=isMine()
  const last=game.last
  const log=last?escape(escapeText(last.player))+(last.automatic?' 自动打出 ':last.type==='timeout'?' 超时摸了 ':last.type==='draw'?last.count?' 摸了 ':' 过牌':' 打出 ')+(last.count?last.count+' 张':''):''
  el.innerHTML=`<section class="game">
    <div class="top">
      <div class="left">${tool('exit','返回首页','back')}${button('score',`第 ${game.gameNo} / ${game.rounds*game.players.length} 局`,'trophy','plain')}${room?'<span class="roomno">'+room.code+'</span>':''}</div>
      <div class="pool">${icon('tiles')}牌库 <b>${countPool()}</b></div>${tools()}
    </div>
    <div class="players">${game.players.map((p,i)=>`<div class="player ${game.turn===i?'active':''}" title="${escape(p.name)}　${p.opened?'已破冰':'未破冰'}　积分 ${p.score}">
      <span>${escape(p.name)}${room&&me===i?' (你)':''}</span>
      <small>${p.rackCount??p.rack.length} 张${p.opened?icon('check'):''}</small></div>`).join('')}</div>
    <div class="table" id="table"></div>
    <div class="status"><div class="ticker ${mine?'mine':''}">${icon('time')}<b id="clock"></b> <span>${mine?'你的回合':escape(escapeText(game.turn))+' 的回合'}</span></div>
      <div id="message"></div><div class="log">${log}</div></div>
    <div id="rack"></div>
    <div class="bar"></div>
  </section>`
  redraw(style)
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
  table.innerHTML=draft.length?`<div class="spread">${draft.map((g,i)=>`<div data-group="${i}" class="group ${meld(g)?'':'invalid'} ${g.some(id=>own().rack.includes(id))?'changed':''}">${g.map(id=>piece(id)).join('')}</div>`).join('')}</div>`:
    `<div class="empty">${icon('tiles')}<b>${mine?'首次出牌至少 30 点':'等待出牌'}</b><span>${mine?'点选手牌后轻点此处，或直接拖到桌面':'每人 14 张牌，先出完手牌获胜'}</span></div>`
  rack.innerHTML=hand.map(id=>piece(id)).join('')
  const msg=!mine?game.over?'本局结束':opened?'已破冰':'尚未破冰':selected.length?'已选 '+selected.length+' 张，点桌面新建组':moves?
    checked.ok?`${opened?'可出牌':'破冰成功'} · ${checked.played.length} 张，${checked.points} 点`:checked.error:
    opened?'可加牌或重组桌牌':'破冰需要 30 点'
  const status=$('#message')
  status.textContent=msg
  status.className=mine&&moves&&!checked.ok?'warn':''
  if(mine)showSync(checked)
  $('.bar').innerHTML=`<div class="assist">${button('sort',sortMode==='color'?'按数字':'按颜色','sort','textbtn')}
    ${button('hint',preview?'下一步':highlighted.length?'再提示':'提示','hint','textbtn',!mine||!hand.length)}${button('undo','撤销','undo','textbtn',!mine||(!history.length&&!selected.length&&!preview))}
    ${moves?button('reset','还原','reset','textbtn'):''}</div>
    <div class="actions">${selected.length?button('new','新建组','plus','compact'):''}
    ${canReturn?button('return','收回','','compact'):''}
    ${button('draw',countPool()?'摸牌':'过牌','','outline',!mine)}
    ${button('submit','出牌','','primary',!mine||!checked.ok)}</div>`
  sizeTable()
  table.scrollTop=prior
  syncTiles(style)
}
function tick(){
  const clock=$('#clock')
  if(!clock||!game||game.over||hidden)return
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
  note.textContent=syncState||(checked.ok?'到时自动出牌':changed()?'未完成，超时罚摸三张':'')
  if(note.textContent)$('#message').append(note)
  else note.remove()
}
async function report(){
  if(!room||!isMine())return
  const dirty=changed(),key=serial,seq=++draftSeq
  const request={...auth(),dirty,seq,table:dirty?draft:null}
  const current=()=>key===serial&&room?.version===request.version&&seq===draftSeq&&isMine()
  syncState='同步中…'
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
      syncState='未同步，请手动出牌'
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
  if(!active())return
  if(draft.some(row=>!meld(row)))return notify('请先补齐红框内的牌组，或撤销这一步')
  const plan=preview||nextHint(game,draft,hand)
  if(!plan){
    if(validate(game,draft).ok)return notify('没有更多提示，可以出牌了')
    return notify(changed()?'没有找到下一步，可以调整或还原桌面':'暂时没找到合适的牌组，可以摸牌')
  }
  const index=plan.index??0, group=plan.groups[index]
  const desc=group.map(label).join('、')
  if(index+1<plan.groups.length){
    preview={...plan,index:index+1}
    selected=[];highlighted=group
    redraw()
    play('select')
    return notify(`拆组预览 ${index+1}/${plan.groups.length}　${desc}。点「下一步」继续`,true)
  }
  const used=new Set(plan.table.flat())
  const added=hand.filter(id=>used.has(id))
  change(plan.table,hand.filter(id=>!used.has(id)),group)
  const check=validate(game,draft)
  if(!check.ok)return notify(check.error+'，再点一次提示继续')
  if(plan.kind==='add')return notify('加上'+label(added[0])+'，组成 '+desc)
  if(plan.kind==='split')return notify('重组完成，最后一组为 '+desc)
  notify((meld(group).type==='run'?'顺组　':'群组　')+desc)
}
function select(id){
  if(!active())return
  if(!own().opened&&!own().rack.includes(id))return notify('破冰后的回合才能移动桌上的牌')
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
    return notify('破冰时只能用自己的手牌另组新牌')
  if(to===-2&&ids.some(id=>!own().rack.includes(id)))return notify('原有桌牌不能放回手中')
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
window.addEventListener('resize',()=>{if($('#table')){sizeTable();syncTiles('snap')}})
document.addEventListener('scroll',e=>{if(['rack','table'].includes(e.target.id))syncTiles('snap')},true)

function auth(){return {code:room.code,token:room.token,version:room.version}}
async function api(op,data,timeout=9000){
  const response=await fetch('./api/'+op,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data),signal:AbortSignal.timeout(timeout)})
  const state=await response.json()
  if(!response.ok)throw Object.assign(new Error(state.error),{status:response.status})
  return state
}
function receive(state){
  lastSuccess=Date.now()
  if(room&&state.version<=room.version)return
  const previous=room
  room=state
  save('session',{code:room.code,token:room.token})
  mode='room'
  if(!room.game){
    const exiting=modal.dataset.tag==='exit'
    lobby()
    if(exiting)exitPanel()
  }else if(game&&!game.over&&state.game.gameNo===game.gameNo&&state.game.turn===game.turn&&state.deadline===previous.deadline){
    game=state.game;me=state.me;report()
  }else startTurn(room.game)
}
async function poll(key){
  if(key!==serial||!room)return
  try{
    const state=await api('state',auth())
    if(key===serial&&room)receive(state)
  }catch(err){
    if(key!==serial)return
    if(err.status===404||err.status===403){save('session',null);home();notify(err.message);return}
    if(Date.now()-lastSuccess>4000)notify('正在重新连接房间…')
  }
  if(key===serial&&room)pollTask=setTimeout(()=>poll(key),document.hidden?3500:850)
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
      if(location.search)window.history.replaceState(null,'',location.pathname)
      receive(state)
      pollTask=setTimeout(()=>poll(key),700)
    }else receive(state)
  }catch(err){
    if(key!==serial)return
    if(op==='state'&&[403,404].includes(err.status)){save('session',null);home()}
    const msg=err.status?err.message:'无法连接服务器，请检查网络后重试'
    if(modal.open&&$('.err'))$('.err').textContent=msg
    else notify(msg)
    play('error')
  }finally{if(key===serial)busy=false}
}
function act(action){
  if(busy||!game)return
  if(room)return send('action',{action})
  try{startTurn(advance(game,action))}
  catch(error){notify(error.message);play('error')}
}
function exitPanel(){
  if(!room){home();return}
  if(game?.over){dialog('离开房间','<p>离开后下局将由电脑接手。</p>'+button('leave','确认离开','','primary wide')+button('backscore','取消','','wide'),'end',false);return}
  dialog('离开房间',`<p>${game?'离开后将由电脑接手你的牌。':'离开后会释放你的座位。'}</p>${button('leave','确认离开','','primary wide')}${button('close','取消','','wide')}`,'exit')
}
function leave(){
  const session=read('session')
  if(session)api('leave',session).catch(()=>{})
  save('session',null);home()
}
async function invite(){
  const url=new URL(location.href)
  url.search='?room='+room.code
  try{await navigator.clipboard.writeText(url.href);notify('已复制邀请链接')}
  catch{dialog('邀请好友',`<p>将链接发给好友，或输入房间号 ${room.code}</p><input id="link" readonly value="${escape(url.href)}">`);$('#link').select()}
}
function joinRoom(op){
  const name=$('#name').value.trim(),code=$('#code')?.value.trim()
  if(!name)return $('.err').textContent='请填写昵称'
  if(op==='join'&&!/^\d{6}$/.test(code))return $('.err').textContent='请填写 6 位房间号'
  save('config',config);save('name',name)
  $('.err').textContent='连接中…'
  send(op,op==='join'?{name,code}:{name,rounds:config.rounds,capacity:config.size})
}
const actions={
  close,home,settings:audioPanel,rules,local:setup,online:()=>online(),start:()=>startLocal(),resume:()=>startLocal(true),
  solo:()=>{config.shared=false;setup()},shared:()=>{config.shared=true;setup()},
  'create-tab':()=>online(),'join-tab':()=>online(true),create:()=>joinRoom('create'),join:()=>joinRoom('join'),
  begin:()=>send('start',{fill:true}),nofill:()=>send('start',{fill:false}),
  reconnect:()=>send('state',read('session')),invite,exit:exitPanel,leave,forget:leave,
  sound:()=>{sound=!sound;save('sound',sound);settings(sound,music);audioPanel();play('click')},
  music:()=>{music=!music;save('music',music);settings(sound,music);audioPanel()},
  ready:prepare,backscore:()=>standings(true),score:()=>standings(),next:()=>act({type:'next'}),new:()=>move(selected),return:()=>move(selected,-2),
  sort:()=>{sortMode=sortMode==='color'?'value':'color';hand=hand.slice().sort(compare);redraw();play('place')},
  reset:()=>reset(),undo:()=>reset(true),hint,
  draw:()=>{if(active())act({type:'draw'})},
  submit:()=>{if(active())act({type:'play',table:draft})}
}
document.addEventListener('click',e=>{
  if(performance.now()<suppress)return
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
home()
const code=new URLSearchParams(location.search).get('room')
if(/^\d{6}$/.test(code))online(true,code)
else if(location.search==='?online=1')online()
