import { test, expect } from '@playwright/test'
import { Motion, type State } from '../src/motion'

function advance(m: Motion, seconds: number) {
  for (let remaining=seconds; remaining>1e-8; remaining-=1/60) {
    m.step(Math.min(remaining,1/60))
  }
}

test('birth holds at idle, a single automatic turn returns to rest', () => {
  const m = new Motion()
  advance(m,3.99)
  expect(m.state).toBe('birth')
  advance(m,.1)
  expect(m.state).toBe('idle')
  m.activate()
  expect(m.state).toBe('listen')
  advance(m,5.41)
  expect(m.state).toBe('think')
  advance(m,2.7)
  expect(m.split).toBeGreaterThan(.95)
  advance(m,1.9)
  expect(m.state).toBe('speak')
  advance(m,7.4)
  expect(m.state).toBe('idle')
  advance(m,20)
  expect(m.state).toBe('idle')
  expect([...m.weights]).toEqual([1,0,0,0])
})

test('manual poses persist and interruptions do not cut to a different surface', () => {
  const m = new Motion()
  for (const state of ['idle','listen','think','speak'] as const) {
    m.go(state)
    advance(m,10)
    expect(m.state).toBe(state)
  }
  const initial = [...m.weights]
  m.activate()
  expect(m.state).toBe('interrupt')
  expect([...m.weights]).toEqual(initial)
  advance(m,.24)
  expect(m.recoil).toBeGreaterThan(.7)
  advance(m,.56)
  expect(m.state).toBe('listen')
  advance(m,1)
  expect([...m.weights]).toEqual([0,1,0,0])
})

test('rapid changes conserve total weight and avoid discontinuities', () => {
  const m = new Motion()
  const list: State[] = ['idle','speak','think','interrupt','listen','speak']
  for (let i=0; i<200; i++) {
    const before = [...m.weights]
    m.go(list[i % list.length]!)
    m.step(1/60)
    expect(Math.max(...m.weights.map((x,j) => Math.abs(x-before[j]!)))).toBeLessThan(.01)
    advance(m,(i*7%41)*.013)
    expect(m.weights.reduce((a,b) => a+b,0)).toBeCloseTo(1,5)
    expect(m.radius).toBeGreaterThan(.35)
    expect(m.radius).toBeLessThan(.81)
    expect(m.wave.every(x => x>=0 && x<=1)).toBe(true)
  }
})

test('long press gathers and releases without starting a turn', () => {
  const m=new Motion()
  m.activate()
  m.move(.1,-.2,true)
  m.press()
  advance(m,1.6)
  expect(m.gaze[3]).toBeGreaterThan(.95)
  m.release(true)
  expect(m.holding).toBe(false)
  expect(m.state).toBe('idle')
  expect(Math.max(...m.ripples)).toBeGreaterThan(2)
  advance(m,1.3)
  expect(m.gaze[3]).toBeLessThan(.01)
  m.press()
  advance(m,.09)
  m.release(true)
  expect(m.state).toBe('listen')
})

test('visual syllables propagate through the delay line, pause freezes the pose', () => {
  const m = new Motion()
  m.go('speak')
  advance(m,.59)
  expect(m.wave[0]).toBeGreaterThan(.65)
  expect(m.wave[15]).toBe(0)
  advance(m,.615)
  expect(m.wave[15]).toBeGreaterThan(.65)
  m.paused=true
  const pose=[m.flow,m.elapsed,m.time,...m.wave,...m.weights]
  advance(m,3)
  expect([m.flow,m.elapsed,m.time,...m.wave,...m.weights]).toEqual(pose)
})

test('live input follows real time through loud and quiet syllables, without advancing the demo', () => {
  for (const speed of [.25,2]) {
    const m = new Motion()
    m.go('listen')
    m.speed = speed
    const feed = (frames: number, level: number) => {
      for (let i = 0; i < frames; i++) m.step(1/60,level)
    }
    feed(420,0)
    expect(m.state).toBe('listen')
    expect(m.energy).toBe(0)
    expect(m.wave.every(x => x === 0)).toBe(true)
    const quiet = m.radius
    feed(12,.8)
    expect(m.energy).toBeGreaterThan(.75)
    expect(m.radius).toBeGreaterThan(quiet + .07)
    expect(m.wave[0]).toBeGreaterThan(.7)
    expect(m.wave[15]).toBe(0)
    feed(30,0)
    expect(m.wave[0]).toBeLessThan(.01)
    expect(m.wave[15]).toBeGreaterThan(.5)
    feed(60,0)
    expect(m.energy).toBeLessThan(.01)
    expect(m.radius).toBeCloseTo(quiet,3)
    expect(m.wave.every(x => x < .01)).toBe(true)
    m.go('listen',true)
    advance(m,.3/speed)
    expect(m.energy).toBeGreaterThan(.2)
  }
})
