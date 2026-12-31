import './panel.css'
import panelHTML from './panel.html?raw'
import { durations, Motion, names, type Form, type Quality, type State } from './motion'
import type { Renderer } from './render'
import type { Framing } from './framing'
import type { Sound } from './sound'
import type { Microphone } from './microphone'
import type { Voice } from './voice'
import { bindVoice } from './voiceui'

const get = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T

export function bindControls(
  canvas: HTMLCanvasElement, motion: Motion, frame: Framing, sound: Sound, mic: Microphone, voice: Voice,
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
  const micControls = get('mic-controls')
  const micButton = get<HTMLButtonElement>('microphone')
  const micLevel = get<HTMLMeterElement>('mic-level')
  const demoLabel = canvas.getAttribute('aria-label')!
  const hasOpening = motion.state === 'birth'
  const mode = get('mode')
  const progress = get('progress')
  const current = get('current')
  const interrupt = get<HTMLButtonElement>('interrupt')
  const forms = panel.querySelectorAll<HTMLButtonElement>('[data-form]')
  const quality = get<HTMLSelectElement>('quality')
  let hideTimer = 0, cursorTimer = 0
  let lastLabel = ''
  let lastMic = ''
  const voiceUI = bindVoice(voice,() => {
    if (!panel.hidden) showPanel(false)
    mic.stop()
    void voice.start()
  })

  function showPanel(open: boolean, keyboard = false) {
    panel.hidden = !open
    get(open ? 'mic-slot' : 'dock').append(micControls)
    updateMicrophone()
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
    voice.stop()
    mic.stop()
    motion.go(state,automatic)
    repaint()
  }
  function activate() {
    if (voice.active) {
      if (voice.ready) voice.interrupt()
      else voice.stop()
      return
    }
    voice.stop()
    const inDemo = mic.state === 'off'
    mic.stop()
    if (inDemo) motion.activate()
  }
  function togglePaused() {
    voice.stop()
    mic.stop()
    motion.paused = !motion.paused
    repaint()
  }
  function interruptTurn() {
    if (voice.active) voice.interrupt()
    else play('interrupt',true)
  }
  function updateMicrophone() {
    const live = mic.state === 'live'
    const pending = mic.state === 'pending'
    const show = !panel.hidden || live || pending || !!mic.error || voice.active || !!voice.error ||
      (motion.state === 'idle' && motion.automatic && !motion.paused)
    if (micControls.hidden === show) micControls.hidden = !show
    const level = live ? Math.round(motion.energy * 100) / 100 : 0
    if (micLevel.value !== level) micLevel.value = level
    const key = mic.state + mic.error + voice.state + voice.error + voice.muted
    if (lastMic === key) return
    lastMic = key
    voiceUI.update(live || pending)
    micButton.hidden = voice.active
    get('mic-error').textContent = mic.error || voice.error
    get('mic-label').textContent = live ? '关闭麦克风' : pending ? '等待授权 · 取消' : '开启麦克风'
    micButton.title = live ? '停止收音，返回离线演示' : pending ? '取消请求' : get('mic-info').textContent!
    micButton.setAttribute('aria-pressed',String(live))
    micLevel.hidden = !live
    canvas.setAttribute('aria-label',voice.active ? 'NOEMA，点击打断回答，按 Esc 结束对话。' :
      live || pending ? 'NOEMA，点击结束麦克风模式。' : demoLabel)
    if (!panel.hidden) frame.fit(panel)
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
  micButton.onclick = () => {
    voice.stop()
    if (mic.state === 'off') void mic.start()
    else mic.stop()
  }
  pause.onclick = togglePaused
  soundButton.onclick = toggleSound
  replaySound.onclick = () => play('birth',true)
  window.addEventListener('click',() => sound.unlock())
  get('birth').onclick = () => { play('birth',true); showPanel(false) }
  interrupt.onclick = interruptTurn
  for (const button of forms) button.onclick = () => play(button.dataset.form as Form)

  window.addEventListener('keydown',e => {
    if (voiceUI.dialog.open || e.altKey || e.ctrlKey || e.metaKey || e.repeat) return
    const key = e.key.toLowerCase()
    if (key === 'escape' && !panel.hidden) {
      e.preventDefault()
      showPanel(false,true)
      return
    }
    if (key === 'escape' && (voice.active || voice.error || mic.state !== 'off' || mic.error)) {
      voice.stop()
      mic.stop()
      e.preventDefault()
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
      case '5': interruptTurn(); break
      case 'f': toggleFullscreen(); break
      case 'm': toggleSound(); break
      case ' ': togglePaused(); break
      case 'enter': activate(); break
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
    else if (!tapSpace) motion.release(!moved,activate)
    else if (!moved) wake(true)
    if (e.pointerType !== 'mouse') motion.leave()
    repaint()
  })
  canvas.addEventListener('pointerleave',() => { if (pointer === -1) motion.leave() })
  canvas.addEventListener('pointercancel',cancel)
  canvas.addEventListener('lostpointercapture',e => { if (pointer === e.pointerId) cancel() })
  window.addEventListener('blur',cancel)

  function refresh(fps: number) {
    updateMicrophone()
    const offerReplay = !voice.active && mic.state === 'off' && hasOpening && sound.blocked && panel.hidden && !motion.paused && motion.automatic &&
      motion.time > .5 && (motion.state === 'birth' || motion.state === 'idle')
    if (replaySound.hidden === offerReplay) replaySound.hidden = !offerReplay
    if (panel.hidden) return
    const state = motion.state
    const key = state + mic.state + voice.label + Number(motion.automatic) + Number(motion.paused) + Number(sound.available) + Number(sound.enabled)
    if (lastLabel !== key) {
      lastLabel = key
      updateSound()
      current.textContent = names[state]
      mode.textContent = voice.active ? '语音对话' : mic.state === 'live' ? '麦克风已开启' : mic.state === 'pending' ? '等待授权' :
        motion.paused ? '已暂停' : !motion.automatic ? '固定形态' :
        state === 'idle' ? '等待互动' : state === 'birth' ? '光丝汇聚' : '自动演示'
      interrupt.disabled = voice.active ? state !== 'speak' && state !== 'think' :
        mic.state !== 'off' || ['idle','birth','interrupt'].includes(state)
      pause.setAttribute('aria-pressed',String(motion.paused))
      pause.setAttribute('aria-label',motion.paused ? '继续' : '暂停')
      pause.title = (motion.paused ? '继续' : '暂停') + ' (空格)'
      for (const button of forms) button.setAttribute('aria-pressed', String(!voice.active && mic.state === 'off' && !motion.automatic && button.dataset.form === state))
    }
    const amount = voice.active || mic.state === 'live' ? motion.energy : motion.automatic ? motion.phase / durations[state] : 1
    progress.style.transform = 'scaleX(' + amount + ')'
    if (fps > 0 || motion.paused) get('metrics').textContent = motion.paused ? '' : Math.round(fps)+' FPS'
    quality.title = '主体渲染分辨率 ' + render().size + ' × ' + render().size
  }
  return refresh
}
