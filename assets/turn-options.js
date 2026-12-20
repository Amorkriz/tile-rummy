// Shared by the standalone and Table Club setup forms. Zero means untimed.
export const durations = [60, 90, 120, 150, 180, 0]
export const defaultSeconds = 90

export function durationText(t, seconds) {
  if (!seconds) return t('不限时', 'No limit')
  const m = Math.floor(seconds / 60), s = seconds % 60
  return t(m+' 分'+(s?' 30 秒':''), m+' min'+(s?' 30 sec':''))
}

export function turnSummary(t, settings) {
  const seconds = settings.turnSeconds ?? 60
  const time = durationText(t, seconds)
  const hints = settings.hints === false ? t('提示已关','Hints off') : t('提示已开','Hints on')
  return (seconds ? t('每回合 '+time, time+' per turn') : time)+' · '+hints
}

export function turnFields(t, settings={}, light=false) {
  const seconds = durations.includes(settings.turnSeconds) ? settings.turnSeconds : defaultSeconds
  return `<div class="turnOptions ${light?'paper':''}">
    <input name="turnSeconds" type="hidden" value="${seconds}">
    <button type="button" class="timeToggle" aria-expanded="false">
      <span>${t('回合时间','Turn time')}</span><b>${durationText(t, seconds)}</b>
    </button>
    <div class="timePicker" hidden>
      <div class="timeWheel" tabindex="0" role="spinbutton" aria-label="${t('回合时间','Turn time')}"
        aria-valuemin="1" aria-valuemax="${durations.length}">
        ${durations.map((n,i)=>`<div data-index="${i}" aria-hidden="true">${n?
          `<span>${Math.floor(n/60)}</span><small>${t('分','min')}</small><span>${n%60?'30':'00'}</span><small>${t('秒','sec')}</small>`
          : t('不限时','No limit')}</div>`).join('')}
      </div>
    </div>
    <label class="hintToggle">${t('出牌提示','Move hints')}
      <input name="hints" type="checkbox" role="switch" ${settings.hints===false?'':'checked'}>
    </label>
  </div>`
}

export function connectTurns(root, t, onChange=()=>{}) {
  const ui = root.querySelector('.turnOptions')
  if (!ui) return
  if (!document.getElementById('turnStyles')) {
    const rules = document.createElement('style')
    rules.id = 'turnStyles'
    rules.textContent = css
    document.head.append(rules)
  }
  const toggle = ui.querySelector('.timeToggle')
  const picker = ui.querySelector('.timePicker')
  const wheel = ui.querySelector('.timeWheel')
  const input = ui.querySelector('[name=turnSeconds]')
  const hints = ui.querySelector('[name=hints]')
  const notify = ()=>onChange({turnSeconds:Number(input.value), hints:hints.checked})
  hints.onchange = notify
  const row = 44
  const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)')
  const clamp = i=>Math.max(0, Math.min(durations.length-1, i))
  function paint() {
    if (picker.hidden) return
    const offset = wheel.scrollTop/row
    const i = clamp(Math.round(offset))
    const label = durationText(t,durations[i])
    for (const [j,item] of Array.from(wheel.children).entries()) {
      const d = Math.max(-1.5,Math.min(1.5,j-offset))
      item.style.transform = reduceMotion.matches ? 'none' : 'perspective(220px) rotateX('+(-d*27)+'deg)'
      item.style.opacity = Math.max(.15,1-.42*Math.abs(d))
    }
    wheel.setAttribute('aria-valuenow',i+1)
    wheel.setAttribute('aria-valuetext',label)
    if (Number(input.value)===durations[i]) return
    input.value = durations[i]
    toggle.querySelector('b').textContent = label
    notify()
  }
  function select(index) {
    wheel.scrollTop = clamp(index)*row
    paint()
  }
  function expand(open) {
    picker.hidden = !open
    toggle.setAttribute('aria-expanded',String(open))
    if (!open) return toggle.focus({preventScroll:true})
    select(durations.indexOf(Number(input.value)))
    wheel.focus({preventScroll:true})
    picker.scrollIntoView({block:'nearest'})
  }
  toggle.onclick = ()=>expand(picker.hidden)
  wheel.onscroll = paint
  wheel.onkeydown = e=>{
    const i = durations.indexOf(Number(input.value))
    const targets = {ArrowDown:i+1,ArrowUp:i-1,Home:0,End:durations.length-1}
    if (Object.hasOwn(targets,e.key)) select(targets[e.key])
    else if (['Escape','Enter',' '].includes(e.key)) expand(false)
    else return
    e.preventDefault()
    e.stopPropagation()
  }
  // Let touch and trackpads use native momentum. A mouse wheel notch moves one row.
  wheel.onwheel = e=>{
    if (e.ctrlKey || !e.deltaY || (!e.deltaMode && Math.abs(e.deltaY)<80)) return
    e.preventDefault()
    select(durations.indexOf(Number(input.value))+Math.sign(e.deltaY))
  }
  wheel.onclick = e=>{
    const item = e.target.closest('[data-index]')
    if (!item) return
    const i = Number(item.dataset.index)
    if (durations[i]===Number(input.value)) expand(false)
    else select(i)
  }
}

const css = `
.turnOptions{-webkit-tap-highlight-color:transparent;--accent:#fae1ad;--band:#ffffff14;--divider:#ffffff20;--off:#627c73;--on:#309871;margin:12px 0;font-size:16px;line-height:1.4}
.turnOptions.paper{--accent:#165946;--band:#16594610;--divider:#154c3e26;--off:#bebfb8;--on:#19634c;color:#32453b;font-size:15px;margin:16px 0 6px}
.turnOptions .timeToggle,.turnOptions .hintToggle{display:flex;align-items:center;justify-content:space-between;margin:0;width:100%;padding:0;min-height:48px;gap:8px;border:0;background:none;color:inherit;font:inherit;font-weight:500;cursor:pointer}
.turnOptions .timeToggle b{display:flex;align-items:center;gap:11px;color:var(--accent);font-size:15px;font-weight:600;font-variant-numeric:tabular-nums}
.turnOptions .timeToggle b:after{content:"";width:7px;height:7px;border-right:1.7px solid;border-bottom:1.7px solid;transform:rotate(45deg);margin:-4px 5px 0 0}
.turnOptions .timeToggle[aria-expanded=true] b:after{transform:rotate(225deg);margin-top:4px}
.turnOptions .timePicker{position:relative;margin:0 0 8px;isolation:isolate}
.turnOptions .timePicker:before{content:"";position:absolute;inset:44px 0;border-radius:12px;background:var(--band);z-index:-1}
.turnOptions .timeWheel{box-sizing:border-box;overflow-y:auto;overscroll-behavior:contain;scroll-snap-type:y mandatory;scrollbar-width:none;touch-action:pan-y;user-select:none;height:132px;padding-block:44px;border-radius:12px;mask-image:linear-gradient(transparent,#000 21%,#000 79%,transparent)}
.turnOptions .timeWheel::-webkit-scrollbar{display:none}
.turnOptions .timePicker:has(:focus-visible){outline:2px solid var(--accent);border-radius:12px}
.turnOptions .timeWheel div{height:44px;scroll-snap-align:center;display:flex;justify-content:center;align-items:baseline;gap:7px;cursor:pointer;line-height:44px;font-size:19px;font-weight:500;font-variant-numeric:tabular-nums}
.turnOptions .timeWheel span{font-size:24px;font-weight:500;width:2ch;text-align:right}
.turnOptions .timeWheel small{font-size:14px;color:inherit;opacity:.85;min-width:2em}
.turnOptions .hintToggle{border-top:1px solid var(--divider)}
.turnOptions .hintToggle input{box-sizing:border-box;-webkit-appearance:none;appearance:none;cursor:pointer;width:48px;min-width:48px;height:28px;min-height:28px;background:var(--off);border-radius:18px;margin:0;padding:3px;border:0}
.turnOptions .hintToggle input:before{content:"";display:block;width:22px;height:22px;border-radius:50%;background:#fff;box-shadow:0 1px 4px #0003}
.turnOptions .hintToggle input:checked{background:var(--on)}
.turnOptions .hintToggle input:checked:before{transform:translateX(20px)}
@media(prefers-reduced-motion:no-preference){.turnOptions .hintToggle input:before{transition:transform .18s}}
`

