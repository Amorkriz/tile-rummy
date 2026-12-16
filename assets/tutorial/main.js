const $=s=>document.getElementById(s),v=$('film'),step=[0,18,43,79,113,179,221,234,255],t=(a,b)=>en?b:a
let en=new URLSearchParams(location.search).get('lang')==='en',selected=new Set(),state=0,restart=false
function load(){
 const saved=v.currentTime,go=!v.paused
 document.documentElement.lang=en?'en':'zh-Hans'
 $('title').textContent=t('以色列麻将 · 最后一张红六','Tile Rummy · The Last Red Six')
 $('lang').textContent=t('English','中文')
 document.title=$('title').textContent
 const url=new URL(location.href)
 url.searchParams.set('lang',t('zh','en'))
 history.replaceState(null,'',url)
 $('error').hidden=true
 v.poster='../assets/tutorial/'+t('zh','en')+'.jpg'
 v.src=t('https://video.cogniflux.me/films/rummy/zh-7a4193ffb7cb.mp4',
         'https://video.cogniflux.me/films/rummy/en-282a0301ea65.mp4')
 v.onloadedmetadata=()=>{
   if(saved>0 && saved<v.duration)v.currentTime=saved
   v.onloadedmetadata=null
 }
 if(go)v.play().catch(()=>{})
 $('chapters').replaceChildren()
 t('红六之谜|开局|组牌|破冰|百搭与加牌|最后一手|结算|提示与计时|开始游戏','Puzzle|Setup|Sets|Opening|Jokers|Last move|Scoring|Hints & timer|Start').split('|').forEach((s,i)=>{
 const b=document.createElement('button'),a=step[i];b.innerHTML='<small>'+Math.floor(a/60)+':'+String(a%60).padStart(2,'0')+'</small>'+s;b.onclick=()=>{v.onloadedmetadata=null
   v.currentTime=a
   v.play().catch(()=>{})};$('chapters').append(b)})
 $('play').textContent=t('返回游戏','Back to game');$('play').href='../?lang='+(en?'en':'zh')
 $('try').textContent=t('我来试试','Try it')
 $('quiz').textContent=t('练习 · 打出最后一张红 6','Practice · Play the last red six')
}
function progress(){
 Array.from($('chapters').children).forEach((b,i)=>b.classList.toggle('on',v.currentTime>=step[i]&&v.currentTime<(step[i+1]||271)))
 $('try').hidden=v.currentTime<184||v.currentTime>=194
}
v.addEventListener('error',()=>{
 $('error').textContent=t('视频未能加载，请检查网络后刷新页面。','Could not load the video. Check your connection and reload.')
 $('error').hidden=false
})
v.ontimeupdate=progress
$('lang').onclick=()=>{en=!en;load()};load()
function draw(){
 $('board').replaceChildren()
 $('ask').textContent=t('最后一张红 6','The last red six')
 $('prompt').textContent=state===0?t('选出桌上三张连续的牌，给手里的红 6 腾个位置。','Choose a run of three that leaves space for your six.'):state===1?t('点手里的红 6，补齐剩下的两张。','Tap your six to finish the pair.'):t('两组都成立，手牌清空。','Two valid runs. An empty rack.')
 $('rack').textContent=state===2?'':t('你的手牌','Your rack')
 $('tile').hidden=state===2
 let right=selected.has(8),seq=!state?[4,5,6,7,8]:state===2?[4,5,6,0,6,7,8]:right?[4,5,0,6,7,8]:[4,5,6,0,7,8]
 for(const n of seq){
 const c=document.createElement(n?'button':'span')
 if(n){c.textContent=n;c.disabled=state>0;c.classList.toggle('selected',state===0&&selected.has(n));c.onclick=()=>{selected.has(n)?selected.delete(n):selected.add(n);$('feedback').textContent='';draw()}}
 $('board').append(c)}
 $('action').textContent=state===0?t('新建组','New set'):t('出牌','Play')
 $('action').hidden=state>0;$('hint').hidden=state===2
 $('hint').textContent=t('提示','Hint');$('back').textContent=t('返回视频','Return to video');$('reset').textContent=t('重来','Reset')
}
function reset(){state=0;selected.clear();$('feedback').textContent='';draw()}
$('reset').onclick=reset
$('quiz').onclick=$('try').onclick=()=>{restart=!v.paused;v.pause();reset();$('task').showModal()}
$('back').onclick=()=>$('task').close();$('task').onclose=()=>{if(restart)v.play().catch(()=>{})}
$('action').onclick=()=>{
 if(![[4,5,6],[6,7,8]].some(row=>selected.size===3&&row.every(n=>selected.has(n)))){$('feedback').textContent=t('选三张，余下的两张也要能和红 6 连起来。','Leave two tiles that form a run with your six.');return}
 state=1;$('feedback').textContent='';draw()
}
$('hint').onclick=()=>{if(!state){selected=new Set([6,7,8]);draw()}$('feedback').textContent=state?t('现在点手里的红 6。','Now tap the six on your rack.'):t('试试把 6、7、8 单独组成一组。','Try setting the 6, 7 and 8 apart.')}
$('tile').onclick=()=>{if(state===1){state=2;draw();$('feedback').textContent=t('你赢了！','You win!')}else $('feedback').textContent=t('先把桌上五张牌拆开。','Split the five tiles first.')}
