import './panel.css'
import panelHTML from './panel.html?raw'
import { durations, Motion, names, type Form, type Quality, type State } from './motion'
import type { Renderer } from './render'
import type { Framing } from './framing'
import type { Sound } from './sound'

const get = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T

export function bindControls(
  canvas: HTMLCanvasElement, motion: Motion, frame: Framing, sound: Sound,
  render: () => Renderer, repaint: () => void,
) {
  get('settings').innerHTML = panelHTML
  const panel = get('panel')
  panel.tabIndex = -1
  window.addEventListener('resize', () => frame.fit(panel))
  const reveal = get('reveal')
  const pause = get('pause')
  const soundButton = get('sound')
  const replaySound = get('replay-sound')
  const hasOpening = motion.state === 'birth'
  const mode = get('mode')
  const progress = get('progress')
  const current = get('current')
  const interrupt = get<HTMLButtonElement>('interrupt')
  const forms = panel.querySelectorAll<HTMLButtonElement>('[data-form]')
  const quality = get<HTMLSelectElement>('quality')
  let hideTimer = 0, cursorTimer = 0
  let lastLabel = ''

  function showPanel(open: boolean, keyboard = false) {
    panel.hidden = !open
    frame.fit(panel)
    reveal.hidden = open
    reveal.classList.remove('visible')
    reveal.setAttribute('aria-expanded',String(open))
    canvas.removeAttribute('data-quiet')
    lastLabel = ''
    if (open) {
      motion.leave()
      refresh(0)
      if (keyboard) panel.focus({preventScroll:true})
    } else if (keyboard) canvas.blur()
  }

  function wake(showHint: boolean) {
    canvas.removeAttribute('data-quiet')
    window.clearTimeout(cursorTimer)
    if (panel.hidden) cursorTimer = window.setTimeout(() => {
      if (!motion.holding && panel.hidden) canvas.setAttribute('data-quiet','')
    },2350)
    if (showHint && panel.hidden) {
      reveal.classList.add('visible')
      window.clearTimeout(hideTimer)
      hideTimer = window.setTimeout(() => reveal.classList.remove('visible'),2200)
    }
  }

  function play(state: State, automatic = false) {
    motion.go(state,automatic)
    repaint()
  }
  function togglePaused() {
    motion.paused = !motion.paused
    repaint()
  }
  function updateSound() {
    const label = sound.enabled ? '关闭音效' : '开启音效'
    soundButton.hidden = !sound.available
    soundButton.setAttribute('aria-pressed',String(sound.enabled))
    soundButton.setAttribute('aria-label',label)
    soundButton.title = label + ' (M)'
  }
  function toggleSound() {
    if (!sound.available) return
    sound.toggle()
    updateSound()
  }
  function toggleFullscreen() {
    if (document.fullscreenElement) void document.exitFullscreen()
    else void document.documentElement.requestFullscreen()?.catch(() => { get('full').hidden = true })
  }
  if (!document.fullscreenEnabled) get('full').hidden = true

  function updateSliders() {
    for (const name of ['intensity','speed'] as const) {
      const slider = get<HTMLInputElement>(name)
      const value = motion[name]
      slider.value = String(value)
      slider.style.setProperty('--fill', ((value-Number(slider.min))/(Number(slider.max)-Number(slider.min))*100)+'%')
      get(name+'-value').textContent = name === 'speed' ? value.toFixed(2)+'×' : Math.round(value*100)+'%'
    }
  }
  for (const name of ['intensity','speed'] as const) {
    const control = get<HTMLInputElement>(name)
    control.oninput = () => {
      motion[name] = control.valueAsNumber
      updateSliders()
      repaint()
    }
  }
  updateSliders()
  updateSound()
  quality.value = render().quality
  quality.onchange = () => {
    render().setQuality(quality.value as Quality)
    repaint()
  }
  get('reset').onclick = () => {
    motion.intensity = motion.speed = 1
    quality.value = 'auto'
    render().setQuality('auto')
    updateSliders()
    repaint()
  }
  reveal.onclick = (e) => showPanel(true,e.detail === 0)
  get('close').onclick = (e) => showPanel(false,e.detail === 0)
  get('full').onclick = toggleFullscreen
  get('demo').onclick = () => play('listen',true)
  pause.onclick = togglePaused
  soundButton.onclick = toggleSound
  replaySound.onclick = () => play('birth',true)
  window.addEventListener('click',() => sound.unlock())
  get('birth').onclick = () => { play('birth',true); showPanel(false) }
  interrupt.onclick = () => play('interrupt',true)
  for (const button of forms) button.onclick = () => play(button.dataset.form as Form)

  window.addEventListener('keydown',e => {
    if (e.altKey || e.ctrlKey || e.metaKey || e.repeat) return
    const key = e.key.toLowerCase()
    if (key === 'escape' && !panel.hidden) {
      e.preventDefault()
      showPanel(false,true)
      return
    }
    if (key === 'd' || key === '\u0060') {
      sound.unlock()
      e.preventDefault()
      showPanel(!!panel.hidden,true)
      return
    }
    if ((e.target instanceof HTMLButtonElement && [' ','enter'].includes(key)) ||
        e.target instanceof HTMLSelectElement || e.target instanceof HTMLInputElement) return
    switch (key) {
      case '0': play('birth',true); break
      case '1': play('idle'); break
      case '2': play('listen'); break
      case '3': play('think'); break
      case '4': play('speak'); break
      case '5': play('interrupt',true); break
      case 'f': toggleFullscreen(); break
      case 'm': toggleSound(); break
      case ' ': togglePaused(); break
      case 'enter': motion.activate(); break
      default: return
    }
    sound.unlock()
    e.preventDefault()
  })
  canvas.addEventListener('contextmenu',e => {
    e.preventDefault()
    if (e.pointerType !== 'touch') showPanel(!!panel.hidden)
  })
  let pointer = -1
  let startX = 0, startY = 0
  let moved = false, tapSpace = false, skip = false
  let holdTimer = 0
  function locate(e: PointerEvent, down = false) {
    const size = Math.min(innerWidth,innerHeight)
    const x = ((2*e.clientX - innerWidth)/size-frame.x)/frame.scale
    const y = ((innerHeight - 2*e.clientY)/size-frame.y)/frame.scale
    // Include the empty center of the knot as a forgiving touch target.
    const aspect = 1 - .34*motion.weights[3]!
    const distance = Math.hypot(x, y/aspect)
    const over = down ? distance < motion.radius*.78 + 8/size || render().touchesSkin(x,y)
      : distance < motion.radius*1.14 + 8/size
    canvas.toggleAttribute('data-near',over || motion.state === 'birth')
    motion.move(x,y,over)
    return over
  }
  canvas.addEventListener('pointermove',e => {
    if (!e.isPrimary) return
    const over = locate(e)
    const atEdge = e.clientY > innerHeight*.77 || e.clientX > innerWidth*.85
    wake(!over && !motion.holding && atEdge)
    if (pointer === e.pointerId && Math.hypot(startX-e.clientX,startY-e.clientY) > 12) {
      moved = true
      window.clearTimeout(holdTimer)
    }
  })
  canvas.addEventListener('pointerdown',e => {
    if (e.button !== 0 || !e.isPrimary || pointer !== -1) return
    const over = locate(e,true)
    if (!panel.hidden && !over) {
      showPanel(false)
      return
    }
    pointer = e.pointerId
    canvas.setPointerCapture(pointer)
    startX = e.clientX
    startY = e.clientY
    moved = false
    tapSpace = !over
    skip = motion.state === 'birth'
    wake(false)
    if (skip) return
    if (!tapSpace) {
      canvas.setAttribute('data-hold','')
      motion.press()
    } else {
      holdTimer = window.setTimeout(() => showPanel(true),610)
    }
  })
  function cancel() {
    window.clearTimeout(holdTimer)
    pointer = -1
    motion.leave()
    canvas.removeAttribute('data-hold')
  }
  canvas.addEventListener('pointerup',e => {
    if (pointer !== e.pointerId) return
    sound.unlock()
    window.clearTimeout(holdTimer)
    pointer = -1
    canvas.removeAttribute('data-hold')
    if (skip) play('idle',true)
    else if (!tapSpace) motion.release(!moved)
    else if (!moved) wake(true)
    if (e.pointerType !== 'mouse') motion.leave()
    repaint()
  })
  canvas.addEventListener('pointerleave',() => { if (pointer === -1) motion.leave() })
  canvas.addEventListener('pointercancel',cancel)
  canvas.addEventListener('lostpointercapture',e => { if (pointer === e.pointerId) cancel() })
  window.addEventListener('blur',cancel)

  function refresh(fps: number) {
    const offerReplay = hasOpening && sound.blocked && panel.hidden && !motion.paused && motion.automatic &&
      motion.time > .5 && (motion.state === 'birth' || motion.state === 'idle')
    if (replaySound.hidden === offerReplay) replaySound.hidden = !offerReplay
    if (panel.hidden) return
    const state = motion.state
    const key = state + Number(motion.automatic) + Number(motion.paused) + Number(sound.available) + Number(sound.enabled)
    if (lastLabel !== key) {
      lastLabel = key
      updateSound()
      current.textContent = names[state]
      mode.textContent = motion.paused ? '已暂停' : !motion.automatic ? '固定形态' :
        state === 'idle' ? '等待互动' : state === 'birth' ? '光丝汇聚' : '自动演示'
      interrupt.disabled = ['idle','birth','interrupt'].includes(state)
      pause.setAttribute('aria-pressed',String(motion.paused))
      pause.setAttribute('aria-label',motion.paused ? '继续' : '暂停')
      pause.title = (motion.paused ? '继续' : '暂停') + ' (空格)'
      for (const button of forms) button.setAttribute('aria-pressed', String(!motion.automatic && button.dataset.form === state))
    }
    const amount = motion.automatic ? motion.phase / durations[state] : 1
    progress.style.transform = 'scaleX(' + amount + ')'
    if (fps > 0 || motion.paused) get('metrics').textContent = motion.paused ? '' : Math.round(fps)+' FPS'
    quality.title = '主体渲染分辨率 ' + render().size + ' × ' + render().size
  }
  return refresh
}
