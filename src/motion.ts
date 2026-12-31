export const names = {
  birth: '诞生', idle: '待机', listen: '倾听', think: '思考', speak: '回答', interrupt: '打断',
} as const
export type State = keyof typeof names
export type Form = Exclude<State, 'birth' | 'interrupt'>
export const sequence = ['listen', 'think', 'speak'] as const
export const durations = { birth: 4, idle: Infinity, listen: 5.4, think: 4.6, speak: 7.4, interrupt: 0.68 }
const next: Record<State, State> = {
  birth: 'idle', idle: 'listen', listen: 'think', think: 'speak', speak: 'idle', interrupt: 'listen',
}
const forms: Form[] = ['idle', ...sequence]
const clamp = (v: number, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v))
const smooth = (x: number) => (x = clamp(x), x*x*(3 - 2*x))
const ease = (dt: number, rate: number) => 1 - Math.exp(-dt * rate)
const envelope = (x: number) => Math.exp(-x * x)
const waveInterval = .041
export type Quality = 'auto' | 'low' | 'high' | 'ultra'

// Uneven pauses, quick consonants and softer tails drive a purely visual phrase.
const syllables = [
  [0.32, 0.55, 0.12], [0.59, 0.79, 0.15], [0.92, 0.42, 0.13], [1.23, 0.90, 0.2],
  [1.61, 0.51, 0.09], [2.24, 0.62, 0.14], [2.53, 0.95, 0.16], [2.87, 0.73, 0.15],
  [3.18, 0.52, 0.20], [3.58, 0.32, 0.11], [4.33, 0.72, 0.16], [4.66, 0.43, 0.13],
  [5.1, 1, 0.23], [5.6, 0.55, 0.2], [5.9, 0.82, 0.14], [6.15, 0.45, 0.12],
  [6.52, 0.81, 0.2], [6.93, 0.46, 0.16],
] as const
function phrase(t: number) {
  let value = 0
  for (const [start, height, width] of syllables) {
    const d = (t - start) / width
    if (Math.abs(d) < 3) value += height * envelope(d * (d < 0 ? 1.6 : 0.82))
  }
  return Math.min(value, 1)
}

export class Motion {
  state: State = 'birth'
  entry = 0 // Replaying the same state also starts a new transition.
  automatic = true
  paused = false
  speed = 1
  intensity = 1
  time = 0
  elapsed = 0
  private transition = 0
  private blendTime = 0
  private from = new Float32Array(4)
  readonly weights = new Float32Array([1, 0, 0, 0])
  readonly gaze = new Float32Array(4) // direction, hover, pressure
  readonly pointer = new Float32Array([3, 3])
  readonly ripples = new Float32Array(4 * 4)
  readonly wave = new Float32Array(16)
  private readonly inputHistory = new Float32Array(this.wave.length)
  private inputRemainder = 0
  private inputPeak = 0
  private inputSpread = 0
  private rippleSlot = 0
  private lastRipple = -1
  private aimX = 0
  private aimY = 0
  private proximity = 0
  private downAt = -1
  private inputTime = 0
  energy = 0
  echo = 0
  split = 0
  recoil = 0
  flow = 0

  get birth() { return this.state === 'birth' ? clamp(this.elapsed / durations.birth) : 1 }
  get phase() { return this.elapsed % durations[this.state] }
  get holding() { return this.downAt >= 0 }
  get radius() {
    return 0.474 * this.weights[0]! + (0.68 + this.inputSpread) * this.weights[1]! +
           0.505 * this.weights[2]! + 0.77 * this.weights[3]!
  }

  go(state: State, automatic = false) {
    this.entry++
    this.paused = false
    this.automatic = automatic
    this.from.set(this.weights)
    this.transition = 0
    this.blendTime = state === 'interrupt' ? 0.43 : this.state === 'interrupt' ? 0.54 :
      state === 'think' || this.state === 'think' ? 1.18 : 0.95
    this.elapsed = 0
    this.state = state
    this.inputHistory.fill(0)
    this.inputRemainder = this.inputPeak = 0
    if (state === 'birth') {
      this.weights.set([1, 0, 0, 0])
      this.from.set(this.weights)
      this.ripples.fill(0)
      this.recoil = this.split = this.energy = this.echo = 0
    }
  }

  activate() {
    if (this.state === 'birth') this.go('idle', true)
    else if (this.state === 'idle') this.go('listen', true)
    else if (this.state !== 'interrupt') this.go('interrupt', true)
  }

  move(x: number, y: number, over: boolean) {
    const dx = x - this.pointer[0]!
    const dy = y - this.pointer[1]!
    this.pointer[0] = x
    this.pointer[1] = y
    const r = Math.hypot(x, y)
    this.proximity = over ? 1 : 1 - smooth((r - this.radius) / 0.68)
    this.aimX = x / Math.max(this.radius, r) * this.proximity
    this.aimY = y / Math.max(this.radius, r) * this.proximity
    if (over && Math.hypot(dx,dy) > 0.012 && this.inputTime - this.lastRipple > 0.16 && !this.holding) {
      this.ripple(0.38)
      this.lastRipple = this.inputTime
    }
  }

  leave() {
    this.proximity = this.aimX = this.aimY = 0
    this.downAt = -1
  }

  press() {
    this.downAt = this.inputTime
    this.ripple(0.75)
  }

  release(canClick: boolean, onClick = () => this.activate()) {
    if (!this.holding) return
    const held = this.inputTime - this.downAt
    this.downAt = -1
    if (held >= 0.36) this.ripple(1.35 + this.gaze[3]! * 1.6)
    else if (canClick) onClick()
  }

  private ripple(strength: number) {
    this.ripples.set([this.pointer[0]!, this.pointer[1]!, 0, strength], 4 * this.rippleSlot)
    this.rippleSlot = (this.rippleSlot + 1) % 4
  }

  // Sample on a real-time clock so changes to animation speed or frame rate
  // don't stretch syllables. Interpolate between taps as a pulse travels inward.
  private followInput(seconds: number, level: number) {
    this.inputRemainder += seconds
    this.inputPeak = Math.max(this.inputPeak,level)
    const history = this.inputHistory
    while (this.inputRemainder >= waveInterval) {
      history.copyWithin(1,0,-1)
      history[0] = Math.max(this.inputPeak,level)
      this.inputPeak = 0
      this.inputRemainder -= waveInterval
    }
    const f = this.inputRemainder / waveInterval
    const smoothing = ease(seconds,36)
    for (let i = 0; i < this.wave.length; i++) {
      const sample = i === 0 ? level : history[i]! * (1-f) + history[i-1]! * f
      this.wave[i] = this.wave[i]! + (sample - this.wave[i]!) * smoothing
    }
  }

  step(realSeconds: number, inputLevel?: number) {
    this.inputTime += realSeconds
    if (this.paused) return
    const dt = realSeconds * this.speed
    this.time += dt
    this.elapsed += dt
    const autoAdvance = this.automatic || this.state === 'birth' || this.state === 'interrupt'
    if (autoAdvance && this.elapsed >= durations[this.state]) {
      const rest = this.elapsed - durations[this.state]
      this.go(next[this.state], this.automatic)
      this.elapsed = rest
    }
    // A short live answer can finish before a full demo transition would.
    const live = inputLevel !== undefined
    this.transition += live ? realSeconds : dt
    const blend = live ? .36 : this.blendTime
    const f = blend > 0 ? smooth(this.transition / blend) : 1
    const target = this.state === 'birth' || this.state === 'interrupt' ? 'idle' : this.state
    for (let i = 0; i < 4; i++) {
      this.weights[i] = this.from[i]! * (1-f) + (forms[i] === target ? f : 0)
    }
    const t = this.phase
    const input = this.state === 'listen' || this.state === 'speak' ? inputLevel : undefined
    let signal = 0
    // Sample just over half a second of the phrase. Local arrival time
    // varies across the surface, so even a pause travels along the membrane.
    if (input !== undefined) {
      signal = input
      this.followInput(realSeconds,input)
    } else if (this.state === 'speak' || this.state === 'listen') {
      const rate = this.state === 'listen' ? 1.37 : 1
      const period = durations[this.state]
      signal = phrase(t*rate)
      for (let i = 0; i < this.wave.length; i++) {
        const elapsed = this.elapsed-i*waveInterval
        const sample = elapsed < 0 ? 0 : phrase((elapsed % period)*rate)
        this.wave[i] = this.wave[i]! + (sample - this.wave[i]!) * ease(dt,36)
      }
    } else {
      const decay = Math.exp(-dt*9)
      for (let i = 0; i < this.wave.length; i++) this.wave[i] = this.wave[i]! * decay
    }
    const audioDt = input === undefined ? dt : realSeconds
    this.energy += (signal - this.energy) * ease(audioDt, this.energy < signal ? 21 : 7)
    this.echo += (this.energy - this.echo) * ease(audioDt, 5)
    const spread = input === undefined || this.state !== 'listen' ? 0 : (.16*this.energy - .13) * Math.min(this.intensity,1)
    this.inputSpread += (spread - this.inputSpread) * ease(realSeconds,14)
    this.flow += dt * (1 + this.weights[2]! * 1.9 + this.energy * 0.7)
    const separate = this.state === 'think' ? smooth((t - 1.32)/0.95) * smooth((4.45-t)/0.8) : 0
    this.split += (separate - this.split) * ease(dt, 9)
    this.recoil = this.state === 'interrupt' ? Math.sin(Math.PI * t / durations.interrupt) :
      this.recoil * Math.exp(-15 * dt)

    const k = ease(realSeconds, 6.5)
    this.gaze[0] = this.gaze[0]! + (this.aimX - this.gaze[0]!) * k
    this.gaze[1] = this.gaze[1]! + (this.aimY - this.gaze[1]!) * k
    this.gaze[2] = this.gaze[2]! + (this.proximity - this.gaze[2]!) * k
    const charge = this.holding ? smooth((this.inputTime - this.downAt - 0.18) / 1.16) : 0
    this.gaze[3] = this.gaze[3]! + (charge - this.gaze[3]!) * ease(realSeconds, this.holding ? 13 : 5)
    for (let i = 2; i < 16; i += 4) this.ripples[i] = this.ripples[i]! + realSeconds
  }
}
