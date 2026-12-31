import { AudioLevel, Microphone } from './microphone'

export const sessionPath = '/api/voice/session'
const voiceLabels = {
  off: '', permission: '等待授权', connecting: '正在连接', listen: '正在倾听', think: '正在思考', speak: '正在回答',
}
type Phase = keyof typeof voiceLabels
type RealtimeEvent = {
  type: string
  response_id?: string
  response?: { id: string, status: string }
  error?: { code: string }
}

// This owns a separate capture lifetime from the local-only visualizer.
// Only the SDP handshake goes through our server. Audio stays on the peer.
export class Voice {
  state: Phase = 'off'
  error = ''
  private readonly mic = new Microphone(() => {
    if (this.active && this.mic.error) this.stop(this.mic.error)
  })
  private session?: AbortController
  private peer?: RTCPeerConnection
  private events?: RTCDataChannel
  private input?: MediaStreamTrack
  private output?: AudioLevel
  private player?: HTMLAudioElement
  private timeout = 0
  private responseId?: string
  private generating = false
  private skipReply = false

  constructor(private readonly changed: () => void) {}

  get active() { return this.state !== 'off' }
  get ready() { return this.state === 'listen' || this.state === 'think' || this.state === 'speak' }
  get muted() { return this.ready && !this.input?.enabled }
  get label() { return this.muted && this.state === 'listen' ? '麦克风已关' : voiceLabels[this.state] }

  private change(state: Phase) {
    if (this.state === state) return
    this.state = state
    this.changed()
  }

  async start() {
    if (this.active) return
    this.error = ''
    this.session = new AbortController()
    const { signal } = this.session
    this.change('permission')
    const capture = await this.mic.start()
    if (signal.aborted) return
    if (!capture) return this.stop('无法开启麦克风')
    this.change('connecting')
    this.timeout = window.setTimeout(() => this.stop('语音连接超时，请重试'),25_000)
    try {
      const peer = this.peer = new RTCPeerConnection()
      const player = this.player = new Audio()
      const lost = () => this.stop('语音连接已断开，请重新开始对话')
      peer.addEventListener('connectionstatechange',() => {
        if (['failed','disconnected','closed'].includes(peer.connectionState)) lost()
      },{signal})
      peer.addEventListener('track',event => {
        if (event.track.kind !== 'audio') return
        event.track.addEventListener('ended',lost,{signal})
        const stream = new MediaStream([event.track])
        this.output?.disconnect()
        this.output = new AudioLevel(capture.context,stream)
        player.srcObject = stream
        void player.play().catch(() => {
          if (!signal.aborted) this.stop('无法播放回答，请检查浏览器的声音权限')
        })
      },{signal})
      this.input = capture.track
      this.input.enabled = false
      peer.addTrack(this.input,capture.stream)
      const events = this.events = peer.createDataChannel('oai-events')
      events.addEventListener('open',() => {
        window.clearTimeout(this.timeout)
        capture.track.enabled = true
        this.change('listen')
      },{signal})
      events.addEventListener('close',lost,{signal})
      events.addEventListener('error',lost,{signal})
      events.addEventListener('message',event => {
        try { this.handle(JSON.parse(event.data)) }
        catch { this.stop('无法读取语音服务的消息，请重试') }
      },{signal})

      await peer.setLocalDescription(await peer.createOffer())
      const answer = await fetch(sessionPath,{
        method: 'POST', headers: {'Content-Type':'application/sdp'},
        body: peer.localDescription!.sdp, signal, mode: 'same-origin', redirect: 'error',
      })
      if (!answer.ok) {
        const detail = await answer.json().catch(() => null)
        if (!signal.aborted) this.stop(detail?.error || '无法建立语音会话')
        return
      }
      const sdp = await answer.text()
      if (!signal.aborted) await peer.setRemoteDescription({type:'answer',sdp})
    } catch {
      if (!signal.aborted) this.stop('语音连接失败，请检查网络和本地服务')
    }
  }

  private handle(event: RealtimeEvent) {
    // A previous response may finish after the user has already interrupted.
    const id = event.response_id ?? event.response?.id
    if (id && event.type !== 'response.created' && id !== this.responseId) return
    switch (event.type) {
      case 'input_audio_buffer.speech_started':
        // VAD cancels and truncates the server buffer. Silence any local tail.
        if (this.state === 'speak') this.player!.muted = true
        this.skipReply = false
        this.resumeListening()
        break
      case 'input_audio_buffer.speech_stopped':
        this.change('think')
        break
      case 'response.created':
        this.responseId = id
        this.generating = true
        this.change('think')
        if (this.skipReply) {
          this.skipReply = false
          this.interrupt()
        }
        break
      case 'output_audio_buffer.started':
        this.player!.muted = false
        this.change('speak')
        break
      case 'response.done':
        this.generating = false
        // Generation can finish well before the speaker drains its audio.
        if (event.response?.status === 'failed') this.stop('AI 回答失败，请检查模型权限和额度')
        else if (this.state !== 'speak') this.resumeListening()
        break
      case 'output_audio_buffer.stopped':
      case 'output_audio_buffer.cleared':
        this.resumeListening()
        break
      case 'error':
        if (event.error?.code !== 'response_cancel_not_active') this.stop('语音服务出错，请重新开始对话')
        break
    }
  }

  private resumeListening() {
    this.responseId = undefined
    this.generating = false
    this.change('listen')
  }

  interrupt() {
    if (this.state !== 'speak' && this.state !== 'think') return
    if (this.events?.readyState !== 'open') return
    // A tap can arrive between speech_stopped and response.created.
    this.skipReply = !this.responseId
    this.player!.muted = true
    if (this.generating) this.events.send(JSON.stringify({type:'response.cancel',response_id:this.responseId}))
    if (this.state === 'speak') this.events.send(JSON.stringify({type:'output_audio_buffer.clear'}))
    this.resumeListening()
  }

  toggleMute() {
    if (!this.ready || !this.input) return
    this.input.enabled = !this.input.enabled
    this.changed()
  }

  sample() {
    if (this.state === 'speak') return this.output?.sample() ?? 0
    return this.state === 'listen' && !this.muted ? this.mic.sample() : 0
  }

  stop(message = '') {
    this.error = message
    if (!this.active) return
    this.session?.abort()
    window.clearTimeout(this.timeout)
    this.events?.close()
    this.peer?.close()
    this.output?.disconnect()
    if (this.player) {
      this.player.pause()
      this.player.srcObject = null
    }
    this.mic.stop()
    this.player = this.output = this.events = this.peer = this.input = this.session = undefined
    this.generating = this.skipReply = false
    this.responseId = undefined
    this.change('off')
  }
}
