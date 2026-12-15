// Orthographic stage in CSS pixels. DOM buttons remain responsible for focus,
// hit testing and wrapping. Each id follows its physical tile across the table.
import * as T from 'three'
import {RoundedBoxGeometry} from 'three/addons/geometries/RoundedBoxGeometry.js'

const palette = ['#c13226','#145a98','#e47a0b','#20252a']
const faces = new Map()
const reduced = matchMedia('(prefers-reduced-motion: reduce)')
const clamp = t => Math.min(1,Math.max(0,t))
const mix = (x,y,f) => x + (y-x)*f

// Align the actual ink of each digit, including both digits on 10–13.
// Font ascent and descent vary between glyphs and across devices.
function numberStamp(ctx,value) {
  ctx.font='bold 320px "Times New Roman", Times, serif'
  const height=224, top=106, gap=18
  const digits=Array.from(String(value),digit=>{
    const box=ctx.measureText(digit)
    const scale=height/(box.actualBoundingBoxAscent+box.actualBoundingBoxDescent)
    const width=(box.actualBoundingBoxLeft+box.actualBoundingBoxRight)*scale
    return {digit,box,scale,width}
  })
  const span=digits.reduce((n,d)=>n+d.width,0)+gap*(digits.length-1)
  const fit=Math.min(1,300/span)
  return fill=>{
    ctx.save()
    ctx.translate(192,top)
    ctx.scale(fit,1)
    ctx.fillStyle=fill
    let x=-span/2
    for(const {digit,box,scale,width} of digits){
      ctx.save()
      ctx.translate(x,0)
      ctx.scale(scale,scale)
      ctx.fillText(digit,box.actualBoundingBoxLeft,box.actualBoundingBoxAscent)
      ctx.restore()
      x+=width+gap
    }
    ctx.restore()
  }
}

function face(value,color) {
  const key = color*20+value
  if (faces.has(key)) return faces.get(key)
  const canvas = document.createElement('canvas')
  canvas.width=384; canvas.height=512
  const ctx = canvas.getContext('2d')
  const shade = ctx.createLinearGradient(50,0,300,512)
  shade.addColorStop(0,'#fffef4');shade.addColorStop(.7,'#fff9e9');shade.addColorStop(1,'#f7eddb')
  ctx.fillStyle=shade;ctx.fillRect(0,0,384,512)
  const ink = palette[color] || '#a22720'
  // Recessed enamel with a lit lower lip, fine speckle and a shallow thumb well.
  const stamp=value?numberStamp(ctx,value):fill=>{
    ctx.save()
    ctx.translate(192,216)
    ctx.fillStyle=fill
    for(let i=0;i<4;i++){
      ctx.beginPath();ctx.moveTo(0,-132);ctx.quadraticCurveTo(17,-37,100,-2)
      ctx.lineTo(44,-2);ctx.quadraticCurveTo(7,-20,0,-70)
      ctx.quadraticCurveTo(-7,-20,-44,-2);ctx.lineTo(-100,-2)
      ctx.quadraticCurveTo(-17,-37,0,-132);ctx.fill()
      ctx.rotate(Math.PI/2)
    }
    ctx.rotate(Math.PI/4);ctx.fillRect(-21,-21,42,42)
    ctx.restore()
  }
  ctx.save();ctx.translate(0,4);stamp('#ffffff');ctx.restore()
  ctx.save();ctx.translate(0,-3);stamp('#593b28');ctx.restore()
  stamp(ink)
  const well=ctx.createLinearGradient(0,371,0,442)
  ;['#ac9270','#e9deca','#fcf5df','#fffefc'].forEach((s,i)=>well.addColorStop([0,.28,.82,1][i],s))
  ctx.fillStyle=well
  ctx.beginPath();ctx.arc(192,408,33,0,Math.PI*2);ctx.fill()
  const pixels=ctx.getImageData(0,0,384,512)
  for(let i=0;i<pixels.data.length;i+=4){
    const d=(Math.random()-.5)*6
    for(let k=0;k<3;k++)pixels.data[i+k]+=d
  }
  ctx.putImageData(pixels,0,0)
  faces.set(key,canvas)
  return canvas
}

const canvas = document.querySelector('#stage')
const ctx = canvas.getContext('webgl2',{alpha:true,antialias:true,premultipliedAlpha:true})
let renderer, camera, scene, body, back, shadow, geo
const paints = new Map()
if (ctx) {
  renderer = new T.WebGLRenderer({canvas,context:ctx,antialias:true,alpha:true})
  scene = new T.Scene()
  camera = new T.OrthographicCamera(0,1,1,0,1,5000)
  camera.position.z=2600
  const light = new T.DirectionalLight(0xfffaf3,1.86)
  light.position.set(-3.5,5,7.5)
  const rim = new T.DirectionalLight(0xfff7e4,1.35)
  rim.position.set(4,3,-2)
  scene.add(light,rim,new T.HemisphereLight(0xfffefa,0xa2a69a,2.0))
  body = new T.MeshPhongMaterial({color:0xfff5dc,shininess:40,specular:0x504838})
  back = new T.MeshPhongMaterial({color:0x155545,shininess:68,specular:0x657062})
  geo = new RoundedBoxGeometry(1,4/3,.32,4,.083)
  const tex = document.createElement('canvas')
  tex.width=384;tex.height=448
  const pen=tex.getContext('2d')
  pen.fillStyle='black'
  for(const [blur,a] of [[26,.38],[9,.40]]){
    pen.filter='blur('+blur+'px)'
    pen.globalAlpha=a
    pen.beginPath();pen.roundRect(92,89,200,270,20);pen.fill()
  }
  shadow=new T.MeshBasicMaterial({transparent:true, map:new T.CanvasTexture(tex),depthWrite:false})
}
function make(el) {
  const color=+el.dataset.color, value=+el.dataset.value
  const texture = face(value,color)
  if(!ctx)return {image:texture.toDataURL('image/webp',.95)}
  if(!paints.has(texture)){
    const map=new T.CanvasTexture(texture)
    map.colorSpace=T.SRGBColorSpace
    map.anisotropy=Math.min(4,renderer.capabilities.getMaxAnisotropy())
    paints.set(texture,new T.MeshPhongMaterial({
      map,bumpMap:map,bumpScale:.009,shininess:60,specular:0x070707
    }))
  }
  const mesh=new T.Mesh(geo,[body,body,body,body,paints.get(texture),back])
  const base=new T.Mesh(geo,back)
  base.scale.set(.994,.994,.43);base.position.z=-.145
  mesh.add(base)
  const shade=new T.Mesh(plane,shadow)
  scene.add(mesh,shade)
  return {mesh,shade}
}

const plane=new T.PlaneGeometry(1.92,2.24)
const items=new Map()
const drags=new Map()
let pw,ph,running=0, mx=0,my=0
function resize(){
  if(!renderer || (pw===innerWidth && ph===innerHeight))return
  pw=innerWidth;ph=innerHeight
  renderer.setPixelRatio(Math.min(devicePixelRatio,2.5))
  renderer.setSize(pw,ph,false)
  camera.right=pw;camera.top=ph;camera.updateProjectionMatrix()
}
function target(el) {
  const r=el.getBoundingClientRect(),w=r.width,hero=el.dataset.hero!==undefined
  const lift=el.classList.contains('selected')?1:0
  return {x:r.left+w/2,y:r.top+r.height/2-lift*w*.19,w,z:hero?225:lift?140:55,
    rx:hero?-.295:(el.closest('#rack')?-.26:-.18),ry:hero?-.13:-.045,
    rz:0,lift,hero}
}
// Newly public tiles travel from the acting seat. The caller supplies the pool
// for a draw into our own rack. Opponents' private draws never enter this map.
export function syncTiles(style='move',origin=null){
  resize()
  const active=new Set()
  let index=0
  for(const el of document.querySelectorAll('[data-piece]')){
    const id=el.dataset.piece
    if(!el.offsetWidth)continue
    active.add(id)
    const to=target(el)
    let obj=items.get(id)
    let fresh=!obj
    if(!obj){obj=make(el);items.set(id,obj)}
    obj.el=el
    const viewport=el.closest('#rack,#table')
    obj.clip=viewport && (viewport.scrollHeight>viewport.clientHeight+1 || viewport.scrollWidth>viewport.clientWidth+1)
      ?viewport.getBoundingClientRect():null
    const incoming=fresh&&style==='turn'&&!reduced.matches&&origin?.width &&
      (el.classList.contains('recent')||el.closest('#rack'))
    const delay=incoming?Math.min(index++*76,355):0
    const source=incoming?{...to,x:origin.left+origin.width/2,y:origin.top+origin.height/2,
      w:to.w*.56,z:160,ry:Math.PI,rz:-.24,lift:0}:null
    if(!ctx){
      if(style==='snap')obj.flight?.cancel()
      el.style.backgroundImage='url('+obj.image+')'
      el.classList.add('flat')
      el.style.setProperty('--turn',-to.rz+'rad')
      if(source&&el.animate){
        const dx=source.x-to.x,dy=source.y-to.y
        obj.flight=el.animate([
          {transform:`translate(${dx}px,${dy}px) rotate(-10deg) scale(.55)`,opacity:0,pointerEvents:'none'},
          {transform:`translate(${.42*dx}px,${.42*dy-24}px) rotate(4deg) scale(1.05)`,opacity:1,pointerEvents:'none'},
          {transform:'none',opacity:1,pointerEvents:'none'}
        ],{duration:650,delay,easing:'ease-out',fill:'backwards'})
      }
      continue
    }
    if(!fresh && style!=='snap' && Object.keys(to).every(k=>obj.to[k]===to[k]) && !drags.size)continue
    obj.from=source||obj.current||{...to,x:to.hero?to.x:innerWidth*.52,y:to.hero?to.y+to.w*.25:innerHeight*.18,
      ry:to.hero?-1.25:Math.PI,rz:to.rz-.19,w:to.w*.89}
    obj.to=to
    obj.start=performance.now()+delay+(fresh && style==='deal'?Math.min(16,index++)*36:0)
    obj.ms=reduced.matches || style==='snap'?0:to.hero?740:source?650:style==='turn'?520:
      fresh?410:to.lift!==obj.from.lift?170:300
    obj.entering=!!source
  }
  for(const [id,o] of items){
    if(!active.has(id)){
      if(ctx)scene.remove(o.mesh,o.shade)
      items.delete(id)
    }
  }
  drags.clear()
  requestFrame()
}
function requestFrame(){if(ctx&&!running)running=requestAnimationFrame(frame)}
export function dragTile(id,x,y){
  const obj=items.get(String(id))
  if(!obj)return
  if(!ctx){
    const r=obj.el.getBoundingClientRect()
    obj.el.style.position='relative'
    obj.el.style.left=(parseFloat(obj.el.style.left)||0)+x-r.left-r.width/2+'px'
    obj.el.style.top=(parseFloat(obj.el.style.top)||0)+y-r.top-r.height/2+'px'
    obj.el.style.zIndex='8'
    obj.el.style.pointerEvents='none'
    return
  }
  drags.set(String(id),{x,y})
  requestFrame()
}
function frame(now){
  running=0
  let more=false
  for(const [id,obj] of items){
    const {mesh,shade,from,to,start,ms}=obj
    const t=ms?clamp((now-start)/ms):1
    const drag=drags.get(id),held=!!drag
    const f=1-Math.pow(1-t,3), arc=Math.sin(t*Math.PI)
    const dist=Math.hypot(to.x-from.x,to.y-from.y)
    const cur={}
    for(const k of ['x','y','w','rx','ry','rz','z','lift'])cur[k]=mix(from[k],to[k],f)
    if(t<1)more=true
    if(held)Object.assign(cur,{x:drag.x,y:drag.y,z:490,rz:.07,rx:-.3,ry:-.19,lift:1.7})
    obj.current=cur
    const up=held?0:arc*Math.min(1,dist/90)
    const w=cur.w*(1+.065*cur.lift+up*.13), hero=to.hero
    const x=cur.x,y=ph-cur.y+up*26
    mesh.scale.setScalar(w)
    mesh.rotation.set(cur.rx+(hero?my*.06:0),cur.ry+(hero?mx*.09:0),cur.rz+.06*up)
    mesh.position.set(x,y,cur.z+up*220)
    const d=hero?.071:.045+.11*(cur.lift+up)
    shade.scale.setScalar(w*(hero?1.04:1))
    shade.position.set(x+d*w*.81,y-d*w*1.48,-100)
    shade.rotation.z=cur.rz
    const clip=obj.clip
    const check=obj.entering?to:cur
    mesh.visible=shade.visible=t>0 && (held || !clip || (
      check.y>clip.top && check.y<clip.bottom && check.x>clip.left && check.x<clip.right
    ))
  }
  renderer.render(scene,camera)
  if(more)requestFrame()
}
window.addEventListener('pointermove',e=>{
  if(!document.querySelector('[data-hero]')||reduced.matches)return
  mx=e.clientX/innerWidth-.5;my=e.clientY/innerHeight-.5;requestFrame()
},{passive:true})
window.addEventListener('resize',()=>syncTiles('snap'))
