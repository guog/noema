import './style.css'
import { Motion, names, type State } from './motion'
import { Renderer } from './render'
import { bindControls } from './controls'
import { Framing } from './framing'
import { Sound } from './sound'
import { Microphone } from './microphone'
import { Voice } from './voice'

const canvas = document.querySelector<HTMLCanvasElement>('#noema')!
const message = document.querySelector<HTMLElement>('#error')!
const status = document.querySelector<HTMLElement>('#state')!
const m = new Motion()
const frame = new Framing()
const sound = new Sound()
const gl = canvas.getContext('webgl2', {
  antialias: false, alpha: false, depth: false, stencil: false, powerPreference: 'high-performance',
})
let renderer: Renderer
let previous = 0
let frameId = 0
let dirty = true
let last = ''
let refresh: ReturnType<typeof bindControls> | undefined
let samples = 0
let span = 0
const mic = new Microphone(syncAudio)
const voice = new Voice(syncAudio)

function syncAudio() {
  sound.pause(m)
  const phase = voice.state
  const pose = phase === 'speak' || phase === 'think' ? phase :
    phase === 'listen' || mic.state === 'live' ? 'listen' : 'idle'
  const automatic = pose === 'idle' && !voice.active
  if (pose !== m.state || m.automatic !== automatic || m.paused) {
    m.go(pose,automatic)
    m.wave.fill(0)
    m.energy = m.echo = 0
  }
  dirty = true
  refresh?.(0)
}

function stopAudio() {
  voice.stop()
  mic.stop()
}

function draw(t: number) {
  if (document.hidden) return
  const seconds = previous ? (t-previous)/1000 : 0
  previous = t
  const level = voice.active ? voice.sample() : mic.state === 'live' ? mic.sample() : undefined
  m.step(Math.min(seconds, .25),level)
  if (!voice.active && mic.state === 'off') sound.step(m,seconds)
  if (frame.step(seconds) || !m.paused || dirty) {
    if (!m.paused && seconds < .75) {
      renderer.measure(seconds)
      samples++
      span += seconds
    }
    renderer.draw(m,frame)
    if (last !== m.state) status.textContent = names[m.state]
    last = m.state
    dirty = false
  }
  refresh?.(span > .6 ? samples/span : 0)
  if (span > .6) span = samples = 0
  frameId = requestAnimationFrame(draw)
}

function init() {
  if (!gl) {
    message.textContent = 'NOEMA 需要 WebGL 2 才能呈现实时三维效果。\n请在浏览器中开启硬件加速后重新打开。'
    message.hidden = false
    return
  }
  try {
    const quality = renderer?.quality
    renderer = new Renderer(canvas,gl)
    if (quality) renderer.setQuality(quality)
    message.hidden = true
    dirty = true
    previous = 0
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) {
      m.go('idle',true)
      m.speed = .65
      m.intensity = .65
    }
    if (import.meta.env.DEV) {
      const url = new URLSearchParams(location.search)
      const pose = url.get('pose')
      if (pose && Object.hasOwn(names,pose)) {
        m.go(pose as State)
        const seconds = Math.min(100, Math.max(0,Number(url.get('t') ?? 2.6)))
        for (let i=0; i < seconds*120; i++) m.step(1/120)
        m.paused = true
        renderer.setQuality(url.get('q') === 'low' ? 'low' : url.get('q') === 'ultra' ? 'ultra' : 'high')
      }
    }
    void sound.prepare()
    refresh ??= bindControls(canvas,m,frame,sound,mic,voice,() => renderer,() => { dirty = true })
    frameId = requestAnimationFrame(draw)
  } catch(error) {
    console.error(error)
    message.textContent = '无法启动实时渲染。请尝试更新浏览器或开启图形加速。'
    message.hidden = false
  }
}
canvas.addEventListener('webglcontextlost',event => {
  event.preventDefault()
  stopAudio()
  cancelAnimationFrame(frameId)
  sound.pause(m)
  message.textContent = '正在恢复三维画面…'
  message.hidden = false
})
canvas.addEventListener('webglcontextrestored',init)
window.addEventListener('pagehide',stopAudio)
document.addEventListener('visibilitychange',() => {
  cancelAnimationFrame(frameId)
  previous = 0
  if (document.hidden) {
    stopAudio()
    sound.pause(m)
  } else if (renderer && !gl?.isContextLost()) {
    dirty = true
    frameId = requestAnimationFrame(draw)
  }
})
window.addEventListener('resize',() => { dirty = true })
init()
