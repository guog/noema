import track from './cues.mp3?inline'
import type { Motion, State } from './motion'

// One inline track, decoded once. Each pair is [offset, duration] in seconds.
const cues = {
  birth: [0, 4], listen: [4.2, 1.1], think: [5.5, 1.55], speak: [7.2, 1.75],
  interrupt: [9.1, .55], idle: [9.8, 1.25], breath: [11.2, 2.6],
} satisfies Record<State | 'breath', [number, number]>

export class Sound {
  available = typeof AudioContext !== 'undefined'
  enabled = true
  private context?: AudioContext
  private buffer?: AudioBuffer
  private active?: { source: AudioBufferSourceNode, gain: GainNode }
  private entry = -1
  private preview = false
  private breathIn = 0

  constructor() {
    try { this.enabled = localStorage.getItem('noema.muted') !== 'true' } catch { /* Storage may be disabled. */ }
  }

  get blocked() {
    const state = this.context?.state
    return this.available && this.enabled && state !== undefined && state !== 'running' && state !== 'closed'
  }

  async prepare() {
    if (!this.available || !this.enabled || this.context) return
    try {
      this.context = new AudioContext()
      const bytes = Uint8Array.from(atob(track.split(',')[1]!), c => c.charCodeAt(0))
      this.buffer = await this.context.decodeAudioData(bytes.buffer)
    } catch {
      this.available = false
      void this.context?.close().catch(() => {})
    }
  }

  // Resume in the input handler. Never queue old transitions behind autoplay.
  unlock() {
    if (this.blocked) void this.context!.resume().catch(() => {})
  }

  toggle() {
    this.enabled = !this.enabled
    try { localStorage.setItem('noema.muted', String(!this.enabled)) } catch { /* Session only. */ }
    if (this.enabled) {
      void this.prepare()
      this.unlock()
      this.preview = true
    } else this.stop()
  }

  pause(motion: Motion) {
    this.stop()
    // The long opening can be resumed in sync. Never replay short cues.
    if (motion.state === 'birth') this.entry = -1
  }

  private stop() {
    if (!this.active) return
    const { source, gain } = this.active
    const now = source.context.currentTime
    gain.gain.setTargetAtTime(0,now,.009)
    source.stop(now + .05)
    this.active = undefined
  }

  private play(cue: keyof typeof cues, rate = 1, elapsed = 0) {
    this.stop()
    const [offset, duration] = cues[cue]
    if (elapsed >= duration) return
    const context = this.context!
    const source = context.createBufferSource()
    const gain = context.createGain()
    source.buffer = this.buffer!
    source.playbackRate.value = rate
    source.connect(gain).connect(context.destination)
    source.onended = () => {
      source.disconnect()
      gain.disconnect()
      if (this.active?.source === source) this.active = undefined
    }
    if (elapsed > 0) {
      gain.gain.value = 0
      gain.gain.setTargetAtTime(1,context.currentTime,.012)
    }
    source.start(0,offset + elapsed,duration - elapsed)
    this.active = { source, gain }
  }

  step(motion: Motion, seconds: number) {
    if (motion.paused) {
      this.pause(motion)
      return
    }
    if (!this.enabled || !this.buffer || this.context?.state !== 'running') return
    if (this.entry !== motion.entry || this.preview) {
      this.entry = motion.entry
      if (motion.state === 'idle') this.breathIn = 10 + Math.random()*8
      if (motion.state === 'birth') this.play('birth',motion.speed,motion.elapsed)
      else if (this.preview || motion.elapsed <= .5) this.play(motion.state)
      this.preview = false
    } else if (motion.state === 'birth' && this.active) {
      this.active.source.playbackRate.value = motion.speed
    } else if (motion.state === 'idle' && !motion.holding) {
      // Use real, visible time so speeding up the demo never crowds the breaths.
      this.breathIn -= seconds
      if (this.breathIn <= 0) {
        this.play('breath',.9 + Math.random()*.2)
        this.breathIn = 14 + Math.random()*12
      }
    }
  }
}
