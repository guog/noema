import { sessionPath, type Voice } from './voice'

// Ask the server about configuration only when the user opens the dialog.
// A standalone file or static Pages build needs no server for either local mode.
export function bindVoice(voice: Voice, connect: () => void) {
  const dialog = document.querySelector<HTMLDialogElement>('#voice-dialog')!
  const start = document.querySelector<HTMLButtonElement>('#voice-start')!
  const confirm = document.querySelector<HTMLButtonElement>('#voice-connect')!
  const note = document.querySelector<HTMLElement>('#voice-note')!
  const bar = document.querySelector<HTMLElement>('#voice-controls')!
  const mute = document.querySelector<HTMLButtonElement>('#voice-mute')!
  const status = document.querySelector<HTMLElement>('#voice-status')!
  const end = document.querySelector<HTMLElement>('#end-label')!
  let check: AbortController | undefined

  start.onclick = async () => {
    confirm.disabled = true
    dialog.showModal()
    if (location.protocol === 'file:' || location.hostname.endsWith('.github.io')) {
      note.textContent = '当前是静态演示版。语音对话需要本机服务，请在项目目录运行 npm run dev 并打开本机地址。'
      return
    }
    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia ||
        typeof RTCPeerConnection === 'undefined' || typeof AudioContext === 'undefined') {
      note.textContent = '请用支持 WebRTC 的浏览器，通过 HTTPS 或本机地址打开。'
      return
    }
    note.textContent = '正在检查语音服务…'
    check?.abort()
    check = new AbortController()
    const { signal } = check
    try {
      const response = await fetch(sessionPath,{
        cache: 'no-store', mode: 'same-origin', redirect: 'error',
        signal: AbortSignal.any([signal,AbortSignal.timeout(5000)]),
      })
      if (!response.ok) throw new Error()
      const config = await response.json()
      if (signal.aborted) return
      if (config.configured !== true) {
        note.textContent = '尚未配置密钥。请在项目的 .env.local 中填写 OPENAI_API_KEY，再重启本地服务。'
        return
      }
      note.textContent = '只想看光球随声音变化？返回后选择「开启麦克风」，声音只在本机处理。'
      confirm.disabled = false
    } catch {
      if (!signal.aborted) note.textContent = '语音服务不可用，请检查本机服务或返回使用离线演示。'
    }
  }
  dialog.onclose = () => check?.abort()
  document.querySelector<HTMLButtonElement>('#voice-back')!.onclick = () => dialog.close()
  confirm.onclick = () => {
    if (document.hidden) return
    dialog.close()
    connect()
  }
  mute.onclick = () => voice.toggleMute()
  document.querySelector<HTMLButtonElement>('#voice-end')!.onclick = () => voice.stop()

  return {
    dialog,
    update(local: boolean) {
      start.hidden = local || voice.active
      bar.hidden = !voice.active
      status.textContent = voice.label
      mute.hidden = !voice.ready
      mute.setAttribute('aria-pressed',String(voice.muted))
      mute.title = voice.muted ? '恢复收音' : '将麦克风静音'
      mute.setAttribute('aria-label',mute.title)
      end.textContent = voice.ready ? '结束对话' : '取消'
    },
  }
}
