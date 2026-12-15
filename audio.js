// All sounds are generated locally. The first user gesture creates the audio
// context and renders reusable samples at the device's native sample rate.
let context, master, bank, musicTimer
let soundOn = true, musicOn = false, paused = false
const effects = new Set()
const harbor = new Set()
const outputs = new Map()
const last = new Map()
const tau = Math.PI * 2
const noise = () => Math.random() * 2 - 1
const jitter = amount => 1 + amount * noise()

function sample(seconds, render) {
  const rate = context.sampleRate
  const buffer = context.createBuffer(1, Math.ceil(rate * seconds), rate)
  const pcm = buffer.getChannelData(0)
  for (let i = 0; i < pcm.length; i++) pcm[i] = render(i / rate)
  return buffer
}

function synthesize() {
  // Ceramic has inharmonic modes. The lower impact also excites the wood
  // under the tile. Edge-to-edge contact has a much brighter, shorter ring.
  function impact(edge) {
    const f = edge ? 1480 : 925
    return sample(.16, t => {
      const x = tau * f * t
      const body = Math.sin(tau * (edge ? 410 : 189) * t) * Math.exp(-49 * t)
      const ring = .34 * Math.sin(x) * Math.exp(-63 * t)
        + .25 * Math.sin(1.83 * x) * Math.exp(-95 * t)
        + .16 * Math.sin(3.26 * x) * Math.exp(-145 * t)
        + .09 * Math.sin(4.49 * x) * Math.exp(-182 * t)
      return Math.min(1, t * 8000) *
        (.29 * noise() * Math.exp(-610 * t) + ring + (edge ? .09 : .31) * body)
    })
  }
  const string = sample(2.1, t => {
    const x = tau * 440 * t
    const harmonics = .59 * Math.sin(x) * Math.exp(-2.6 * t)
      + .23 * Math.sin(2.003 * x) * Math.exp(-4.7 * t)
      + .13 * Math.sin(3.009 * x) * Math.exp(-8.2 * t)
      + .08 * Math.sin(5.017 * x) * Math.exp(-18 * t)
      + .06 * noise() * Math.exp(-140 * t)
    return harmonics * Math.min(1, t * 240, (2.1 - t) * 8)
  })
  return { tile: impact(false), edge: impact(true), string, air: sample(3, noise) }
}

// Track every voice, including future notes, so muting and hiding the page
// also discard unfinished deals, stingers, and ambient phrases.
function voice(group, buffer, level, rate, pan, filter) {
  if (!outputs.has(group)) {
    const output = context.createGain()
    if (group === harbor) {
      output.gain.setValueAtTime(0, context.currentTime)
      output.gain.linearRampToValueAtTime(.8, context.currentTime + .45)
    }
    output.connect(master)
    outputs.set(group, output)
  }
  const output = outputs.get(group)
  const source = context.createBufferSource()
  source.buffer = buffer
  source.playbackRate.value = rate
  const amp = context.createGain()
  amp.gain.value = level
  if (filter) {
    source.connect(filter)
    filter.connect(amp)
  } else source.connect(amp)
  if (pan && context.createStereoPanner) {
    const stereo = context.createStereoPanner()
    stereo.pan.value = pan
    amp.connect(stereo)
    stereo.connect(output)
  } else amp.connect(output)
  group.add(source)
  source.onended = () => group.delete(source)
  return { source, gain: amp.gain }
}

function clip(group, name, time, level, rate = 1, pan = 0) {
  voice(group, bank[name], level, rate, pan).source.start(time)
}

function stop(group, immediate = false) {
  if (group === harbor) clearTimeout(musicTimer)
  const output = outputs.get(group)
  if (output && !immediate) {
    const time = context.currentTime
    output.gain.cancelScheduledValues(time)
    output.gain.setTargetAtTime(0, time, .006)
  }
  outputs.delete(group)
  for (const source of group) {
    try { source.stop(immediate ? 0 : context.currentTime + .035) } catch {}
  }
  group.clear()
}

function slide(time, duration, level, rise = true) {
  const filter = context.createBiquadFilter()
  filter.type = 'bandpass'
  filter.Q.value = .7
  filter.frequency.setValueAtTime(rise ? 420 : 2100, time)
  filter.frequency.exponentialRampToValueAtTime(rise ? 2100 : 420, time + duration)
  const { source, gain } = voice(effects, bank.air, 0, 1, 0, filter)
  gain.setValueAtTime(0, time)
  gain.linearRampToValueAtTime(level, time + duration * .36)
  gain.exponentialRampToValueAtTime(.0001, time + duration)
  source.start(time, Math.random(), duration)
}

function notes(group, time, pitches, step, level) {
  pitches.forEach((midi, i) => {
    const at = time + i * step
    const rate = 2 ** ((midi - 69) / 12)
    const pan = noise() * .33
    clip(group, 'string', at, level * jitter(.09), rate, pan)
    if (group === harbor || pitches.length > 3)
      clip(group, 'string', at + .29, level * .15, rate * .998, -pan)
  })
}

function ambience() {
  if (!musicOn || paused || context?.state !== 'running' || harbor.size) return
  // Two asynchronous filtered surf layers with slow, out-of-phase swells.
  for (const side of [-1, 1]) {
    const filter = context.createBiquadFilter()
    filter.type = 'lowpass'
    filter.frequency.value = side === -1 ? 580 : 810
    filter.Q.value = -.6
    const { source, gain } = voice(harbor, bank.air, .085, 1 + side * .19, side * .73, filter)
    const swell = context.createOscillator()
    const tide = context.createGain()
    swell.frequency.value = side === -1 ? .112 : .179
    tide.gain.value = .055
    swell.connect(tide)
    tide.connect(gain)
    harbor.add(swell)
    swell.start()
    source.loop = true
    source.start(0, Math.random())
  }
  const phrases = [[50, 57, 64, 66], [59, 62, 69], [54, 62, 64, 69], [57, 66, 64], [62, 71, 69, 66]]
  let index = 0
  function phrase() {
    if (!musicOn || paused || context.state !== 'running') return
    notes(harbor, context.currentTime + .2, phrases[index], .52 * jitter(.29), .1)
    index = (index + 1 + Math.floor(Math.random() * 2)) % phrases.length
    musicTimer = setTimeout(phrase, 6400 * jitter(.22))
  }
  phrase()
}

export function settings(sound, music) {
  soundOn = Boolean(sound)
  musicOn = Boolean(music)
  if (!soundOn) stop(effects)
  if (!musicOn) stop(harbor)
  else ambience()
}

function resume() {
  if (!context || paused || context.state === 'closed') return
  if (context.state === 'running') ambience()
  else {
    // Safari may report "interrupted" until the next pointer/key gesture.
    try { context.resume()?.then(ambience).catch(() => {}) } catch {}
  }
}

export function unlock() {
  if (globalThis.document?.hidden) return
  paused = false
  if (!context || context.state === 'closed') {
    const Audio = globalThis.AudioContext || globalThis.webkitAudioContext
    if (!Audio) return
    try {
      stop(effects, true)
      stop(harbor, true)
      last.clear()
      context = new Audio()
      master = context.createDynamicsCompressor()
      master.threshold.value = -14
      master.knee.value = 9
      master.ratio.value = 5
      master.attack.value = .002
      master.release.value = .13
      const volume = context.createGain()
      volume.gain.value = .78
      master.connect(volume)
      volume.connect(context.destination)
      const silent = context.createBufferSource()
      silent.buffer = context.createBuffer(1, 1, context.sampleRate)
      silent.connect(master)
      silent.start()
      bank = synthesize()
      context.onstatechange = () => {
        if (context?.state === 'running') ambience()
        else {
          stop(effects, true)
          stop(harbor, true)
        }
      }
    } catch {
      try { context?.close?.()?.catch(() => {}) } catch {}
      context = null
      return
    }
  }
  resume()
}

function visibility(hidden) {
  paused = hidden
  if (!context) return
  if (!hidden) return resume()
  stop(effects, true)
  stop(harbor, true)
  last.clear()
  try { context.suspend()?.catch(() => {}) } catch {}
}
globalThis.document?.addEventListener('visibilitychange', () => visibility(document.hidden))
globalThis.addEventListener?.('pagehide', () => visibility(true))
globalThis.addEventListener?.('pageshow', () => visibility(Boolean(globalThis.document?.hidden)))

export function play(name) {
  if (!soundOn || !context || paused || context.state === 'closed') return
  const time = context.currentTime
  const cooldown = ['win', 'lose', 'deal'].includes(name) ? .85 : name === 'warning' ? .45 : .046
  if (time - (last.get(name) ?? -Infinity) < cooldown || effects.size > 36) return
  last.set(name, time)
  const hit = (delay, level, pitch = 1, edge = false, pan = 0) =>
    clip(effects, edge ? 'edge' : 'tile', time + delay, level, pitch * jitter(.03), pan)
  const tune = (pitches, step, volume, delay = 0) =>
    notes(effects, time + delay, pitches, step, volume)
  switch (name) {
    case 'click':
      hit(0, .26, 1.28)
      break
    case 'select':
      hit(0, .38, 1.06, true)
      slide(time, .096, .09)
      break
    case 'place':
      hit(0, .79, .94)
      hit(.014, .36, .92, true)
      hit(.044, .13, .95)
      break
    case 'deal':
      slide(time, .81, .18, false)
      for (let i = 0; i < 14; i++)
        hit(.038 * i + .0015 * i * i, .41 * jitter(.14), jitter(.12), i % 3 === 1, i / 10 - .65)
      break
    case 'draw':
      hit(0, .38, 1.03, true, .35)
      slide(time, .2, .2)
      hit(.18, .61, .88)
      hit(.204, .27, .96, true)
      break
    case 'meld':
      hit(0, .53)
      hit(.038, .37, 1.1, true)
      tune([69, 74, 78], .075, .2, .05)
      break
    case 'turn':
      tune([66, 69], .115, .19)
      break
    case 'undo':
      slide(time, .13, .135, false)
      hit(.106, .36, .72)
      break
    case 'warning':
      hit(0, .41, .67, true)
      hit(.089, .29, .55)
      break
    case 'error':
      hit(0, .32, .53)
      tune([61, 55], .096, .18)
      break
    case 'win':
      slide(time, .62, .18)
      tune([50, 57, 62], .042, .17)
      tune([66, 69, 71, 74, 78, 81, 86], .112, .23, .13)
      tune([62, 69, 74], .027, .14, .96)
      break
    case 'lose':
      tune([69, 66, 64, 57], .21, .19)
      break
  }
}
