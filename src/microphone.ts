function failure(error: unknown) {
  if (error instanceof DOMException) {
    switch (error.name) {
      case 'NotAllowedError':
      case 'SecurityError': return '请允许访问麦克风后重试'
      case 'NotFoundError': return '未找到麦克风，请检查设备'
      case 'NotReadableError': return '无法读取麦克风，请检查设备是否被占用'
    }
  }
  return '无法开启麦克风，请重试'
}

// Analysis only. The remote peer is played separately, never the local input.
export class AudioLevel {
  private readonly source: MediaStreamAudioSourceNode
  private readonly analyser: AnalyserNode
  private readonly samples = new Float32Array(1024)

  constructor(context: AudioContext, stream: MediaStream) {
    this.source = context.createMediaStreamSource(stream)
    this.analyser = context.createAnalyser()
    this.analyser.fftSize = this.samples.length
    this.source.connect(this.analyser)
  }

  sample() {
    this.analyser.getFloatTimeDomainData(this.samples)
    let sum = 0
    for (const value of this.samples) sum += value * value
    // Map speech levels from -50 to -14 dBFS, ignoring quieter background noise.
    const decibels = 10 * Math.log10(sum / this.samples.length)
    return Math.max(0,Math.min(1,(decibels + 50) / 36))
  }

  disconnect() {
    this.source.disconnect()
    this.samples.fill(0)
  }
}

export class Microphone {
  private context?: AudioContext
  private stream?: MediaStream
  private level?: AudioLevel
  private message = ''

  constructor(private readonly changed: () => void) {}

  get state(): 'off' | 'pending' | 'live' {
    return this.level ? 'live' : this.context ? 'pending' : 'off'
  }

  get error() { return this.message }

  async start() {
    if (this.context) return
    if (!window.isSecureContext) return this.finish('请通过 HTTPS 或 localhost 使用麦克风')
    if (!navigator.mediaDevices?.getUserMedia || typeof AudioContext === 'undefined') {
      return this.finish('当前浏览器不支持麦克风分析')
    }

    let context: AudioContext | undefined
    try {
      context = new AudioContext()
      this.context = context
      this.message = ''
      this.changed()
      if (context.state !== 'running') await context.resume()
      if (this.context !== context) return

      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true },
      })
      // A cancelled permission prompt can still resolve during a later session.
      if (this.context !== context) {
        for (const track of stream.getTracks()) track.stop()
        return
      }
      this.stream = stream
      const track = stream.getAudioTracks()[0]
      if (!track || track.readyState === 'ended') return this.finish('麦克风已断开')
      if (context.state !== 'running') return this.finish('音频已暂停，请重试')
      track.onended = () => this.finish('麦克风已断开')
      context.onstatechange = () => {
        if (this.context?.state !== 'running') this.finish('音频已暂停，请重试')
      }
      this.level = new AudioLevel(context,stream)
      this.changed()
      return { context, stream, track }
    } catch (error) {
      if (this.context === context) this.finish(failure(error))
    }
  }

  stop() { this.finish('') }

  private finish(message: string) {
    if (!this.context && this.message === message) return
    this.level?.disconnect()
    for (const track of this.stream?.getTracks() ?? []) {
      track.onended = null
      track.stop()
    }
    if (this.context) {
      this.context.onstatechange = null
      void this.context.close().catch(() => {})
    }
    this.level = this.stream = this.context = undefined
    this.message = message
    this.changed()
  }

  sample() { return this.level?.sample() ?? 0 }
}
