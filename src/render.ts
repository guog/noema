import common from './shaders/common.glsl?raw'
import fullscreen from './shaders/fullscreen.vert?raw'
import shape from './shaders/shape.glsl?raw'
import lookup from './shaders/lookup.glsl?raw'
import lattice from './shaders/lattice.frag?raw'
import skinVertex from './shaders/skin.vert?raw'
import skinFragment from './shaders/skin.frag?raw'
import threadVertex from './shaders/thread.vert?raw'
import threadFragment from './shaders/thread.frag?raw'
import glow from './shaders/glow.frag?raw'
import output from './shaders/output.frag?raw'
import type { Motion, Quality } from './motion'
import type { Framing } from './framing'

type GL = WebGL2RenderingContext
const shaderHeader = '#version 300 es\n' + common + '\n'

class Program {
  private readonly id: WebGLProgram
  private readonly params = new Map<string, WebGLUniformLocation | null>()

  constructor(private gl: GL, vertex: string, fragment: string) {
    this.id = gl.createProgram()!
    for (const [kind, source] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]] as const) {
      const shader = gl.createShader(kind)!
      gl.shaderSource(shader, shaderHeader + source)
      gl.compileShader(shader)
      gl.attachShader(this.id, shader)
      gl.deleteShader(shader)
    }
    gl.linkProgram(this.id)
  }

  check() {
    const gl = this.gl
    if (!gl.getProgramParameter(this.id, gl.LINK_STATUS)) {
      const details = gl.getAttachedShaders(this.id)?.map(s => gl.getShaderInfoLog(s)).join('\n')
      throw new Error((details || gl.getProgramInfoLog(this.id)) ?? 'WebGL shader error')
    }
  }

  use() { this.gl.useProgram(this.id) }

  loc(name: string) {
    if (!this.params.has(name)) this.params.set(name, this.gl.getUniformLocation(this.id, name))
    return this.params.get(name)!
  }
  num(name: string, x: number) { this.gl.uniform1f(this.loc(name), x) }
  int(name: string, i: number) { this.gl.uniform1i(this.loc(name), i) }
  pair(name: string, x: number, y: number) { this.gl.uniform2f(this.loc(name), x, y) }
  tex(name: string, tex: WebGLTexture, unit: number) {
    this.gl.activeTexture(this.gl.TEXTURE0 + unit)
    this.gl.bindTexture(this.gl.TEXTURE_2D, tex)
    this.int(name, unit)
  }

  frame(m: Motion, side: number) {
    const gl = this.gl
    this.use()
    this.num('uTime', m.time)
    this.num('uFlow', m.flow)
    gl.uniform4fv(this.loc('uForm'), m.weights)
    gl.uniform4f(this.loc('uMotion'), m.energy, m.echo, m.split, m.recoil)
    gl.uniform4fv(this.loc('uGaze'), m.gaze)
    gl.uniform2fv(this.loc('uTouch'), m.pointer)
    gl.uniform4fv(this.loc('uRipple[0]'), m.ripples)
    gl.uniform1fv(this.loc('uWave[0]'), m.wave)
    this.num('uBirth', m.birth)
    this.num('uPower', m.intensity)
    this.num('uPixels', side)
    this.num('uRadius', m.radius)
    this.pair('uScreen', gl.drawingBufferWidth, gl.drawingBufferHeight)
  }
}

class Target {
  readonly fbo: WebGLFramebuffer
  readonly texture: WebGLTexture
  readonly rail?: WebGLTexture
  private depth?: WebGLRenderbuffer
  constructor(private gl: GL, readonly width: number, readonly height: number, format: number,
    mode: 'mesh' | 'color' | 'depth') {
    this.fbo = gl.createFramebuffer()!
    this.bind()
    const attach = (slot: number) => {
      const tex = gl.createTexture()!
      const target = gl.TEXTURE_2D
      gl.bindTexture(target, tex)
      gl.texStorage2D(target, 1, format, width, height)
      gl.texParameteri(target, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
      gl.texParameteri(target, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
      const wrap = mode === 'mesh' ? gl.REPEAT : gl.CLAMP_TO_EDGE
      gl.texParameteri(target, gl.TEXTURE_WRAP_S, wrap)
      gl.texParameteri(target, gl.TEXTURE_WRAP_T, wrap)
      gl.framebufferTexture2D(gl.FRAMEBUFFER, slot, target, tex, 0)
      return tex
    }
    this.texture = attach(gl.COLOR_ATTACHMENT0)
    if (mode === 'mesh') {
      this.rail = attach(gl.COLOR_ATTACHMENT1)
      gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1])
    }
    if (mode === 'depth') {
      this.depth = gl.createRenderbuffer()!
      gl.bindRenderbuffer(gl.RENDERBUFFER, this.depth)
      gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, width, height)
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, this.depth)
    }
    if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) {
      throw new Error('Incomplete WebGL render target')
    }
  }

  bind() {
    this.gl.bindFramebuffer(this.gl.FRAMEBUFFER, this.fbo)
    this.gl.viewport(0, 0, this.width, this.height)
  }

  destroy() {
    const gl = this.gl
    gl.deleteFramebuffer(this.fbo)
    gl.deleteTexture(this.texture)
    if (this.rail) gl.deleteTexture(this.rail)
    if (this.depth) gl.deleteRenderbuffer(this.depth)
  }
}

// Only the region containing the sculpture needs high-cost refraction and depth.
// A separate full-viewport pass preserves backdrop detail at every quality level.
const presets = [
  { grid: [128, 72], fibers: 75, steps: 112, scale: .70, cap: 544 },
  { grid: [176, 96], fibers: 120, steps: 144, scale: .90, cap: 784 },
  { grid: [224, 128], fibers: 165, steps: 192, scale: 1.10, cap: 1056 },
  { grid: [288, 160], fibers: 240, steps: 240, scale: 1.33, cap: 1424 },
  { grid: [384, 208], fibers: 345, steps: 304, scale: 1.68, cap: 2032 },
] as const

export class Renderer {
  private readonly gl: GL
  private readonly art: Program
  private readonly blur: Program
  private readonly mapping?: Program
  private readonly skin: Program
  private readonly threads: Program
  private readonly hdr: boolean
  private readonly indices: WebGLBuffer
  private grid?: Target
  private history?: Target
  private lastTime = -1
  private layer!: Target
  private final!: Target
  private pyramid: Target[] = []
  private level = 2
  private activeLevel = -1
  private previousSide = 0
  private elementCount = 0
  private indexType = 0
  quality: Quality = 'auto'
  private sampleTime = 0
  private frames = 0
  private good = 0
  private lastAdapt = 0

  get size() { return this.previousSide }

  // The projections of individual lobes can extend past the hover ellipse.
  // A single synchronous read on press catches tips without stalling on moves.
  touchesSkin(x: number,y: number) {
    const gl = this.gl, size = this.size
    if (!size || Math.max(Math.abs(x),Math.abs(y)) >= 1 || gl.isContextLost()) return false
    const pixel = this.hdr ? new Float32Array(4) : new Uint8Array(4)
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER,this.final.fbo)
    gl.readPixels(Math.floor((x+1)*.5*size),Math.floor((y+1)*.5*size),1,1,
      gl.RGBA, this.hdr ? gl.FLOAT : gl.UNSIGNED_BYTE,pixel)
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER,null)
    return pixel[3]! > 0
  }

  constructor(readonly canvas: HTMLCanvasElement, ctx: GL) {
    const gl = this.gl = ctx
    this.hdr = !!gl.getExtension('EXT_color_buffer_float')
    this.indices = gl.createBuffer()!
    // On hardware without renderable float textures, evaluate the same surface
    // analytically per vertex and use a normalized color buffer.
    const sampling = (this.hdr ? '#define LATTICE\n' : shape) + '\n' + lookup + '\n'
    if (this.hdr) this.mapping = new Program(gl, fullscreen, shape + '\n' + lattice)
    this.skin = new Program(gl, sampling + skinVertex, skinFragment)
    this.threads = new Program(gl, sampling + threadVertex, threadFragment)
    this.blur = new Program(gl, fullscreen, glow)
    this.art = new Program(gl, fullscreen, output)
    for (const shader of [this.mapping, this.skin, this.threads, this.blur, this.art]) shader?.check()
    gl.disable(gl.DITHER)
    gl.clearColor(0, 0, 0, 0)
  }

  setQuality(q: Quality) {
    this.quality = q
    this.level = { low: 1, high: 3, ultra: 4, auto: 2 }[q]
    this.frames = this.sampleTime = this.good = this.lastAdapt = 0
  }

  // Slow upgrades and fast downgrades prevent flicker near the frame budget.
  measure(delta: number) {
    if (this.quality !== 'auto' || delta <= 0) return
    this.frames++
    this.sampleTime += Math.min(.25, delta)
    this.lastAdapt += delta
    if (this.sampleTime < 1.25 || this.frames < 6) return
    const fps = this.frames / this.sampleTime
    this.frames = this.sampleTime = 0
    if (fps < 43 && this.level > 0 && this.lastAdapt > 1.7) {
      this.level--
      this.lastAdapt = this.good = 0
    } else if (fps >= 56 && this.level < 4) {
      if (++this.good >= 5 && this.lastAdapt > 8) {
        this.level++
        this.lastAdapt = this.good = 0
      }
    } else this.good = 0
  }

  private initializeGrid(nx: number, ny: number) {
    const gl = this.gl
    this.grid?.destroy()
    this.history?.destroy()
    this.lastTime = -1
    if (this.hdr) {
      const type = gl.getExtension('OES_texture_float_linear') ? gl.RGBA32F : gl.RGBA16F
      this.grid = new Target(gl,nx,ny+1,type,'mesh')
      this.history = new Target(gl,nx,ny+1,type,'mesh')
    }
    const use32 = (nx+1)*(ny+1) > 65535
    // Separate polar rings close the sphere cleanly. The last strip bridges
    // them only while the knot is opening, then collapses into its seam.
    const data = use32 ? new Uint32Array(6*nx*(ny+1)) : new Uint16Array(6*nx*(ny+1))
    this.indexType = use32 ? gl.UNSIGNED_INT : gl.UNSIGNED_SHORT
    let k = 0
    for (let j = 0; j <= ny; j++) {
      for (let i = 0; i < nx; i++) {
        const a = j*(nx+1)+i
        const b = j === ny ? i : a+nx+1
        data[k++] = a; data[k++] = a+1; data[k++] = b
        data[k++] = b; data[k++] = a+1; data[k++] = b+1
      }
    }
    this.elementCount = k
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.indices)
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, data, gl.STATIC_DRAW)
  }

  private prepare() {
    const gl = this.gl, preset = presets[this.level]!
    const dpr = Math.min(devicePixelRatio, this.level === 0 ? 1 : 2)
    const limit = this.level === 0 ? 1440 : this.level === 1 ? 1920 : this.level <= 3 ? 2880 : 4096
    const ratio = Math.min(dpr, limit / Math.max(1, innerWidth, innerHeight))
    const width = Math.max(1, Math.round(innerWidth*ratio))
    const height = Math.max(1, Math.round(innerHeight*ratio))
    if (this.canvas.width !== width || this.canvas.height !== height) {
      this.canvas.width = width
      this.canvas.height = height
    }
    const side = Math.min(preset.cap, Math.max(256, Math.round(Math.min(width, height) * preset.scale / 16)*16))
    if (this.activeLevel !== this.level) {
      this.initializeGrid(preset.grid[0], preset.grid[1])
      this.activeLevel = this.level
    }
    if (this.previousSide === side) return
    this.previousSide = side
    this.layer?.destroy()
    this.final?.destroy()
    this.pyramid.forEach(t => t.destroy())
    const type = this.hdr ? gl.RGBA16F : gl.RGBA8
    this.layer = new Target(gl, side, side, type, 'depth')
    this.final = new Target(gl, side, side, type, 'depth')
    this.pyramid = [2,4,8,16].map(s => new Target(gl, side/s, side/s, type, 'color'))
  }

  draw(m: Motion, frame: Framing) {
    const gl = this.gl
    this.prepare()
    const side = this.size
    const {grid: [nx,ny], fibers, steps} = presets[this.level]!
    if (this.grid && this.history && this.mapping) {
      const old = this.grid
      this.grid = this.history
      this.history = old
      this.grid.bind()
      this.mapping.frame(m, side)
      this.mapping.pair('uGrid',nx,ny)
      const elapsed = m.time - this.lastTime
      this.mapping.num('uInertia',elapsed < 0 || elapsed > .48 ? 0 : Math.exp(-elapsed*10))
      this.mapping.tex('uPreviousSkin',old.texture,0)
      this.mapping.tex('uPreviousRail',old.rail!,1)
      this.lastTime = m.time
      gl.drawArrays(gl.TRIANGLES,0,3)
    }
    for (const shader of [this.skin, this.threads]) {
      shader.frame(m, side)
      shader.pair('uGrid',nx,ny)
      if (this.grid) {
        shader.tex('uSurface',this.grid.texture,0)
        shader.tex('uRail',this.grid.rail!,1)
      }
    }

    const shell = (inside: boolean) => {
      this.skin.use()
      this.skin.int('uInner', inside ? 1 : 0)
      this.skin.tex('uInterior', inside ? this.final.texture : this.layer.texture,2)
      gl.drawElementsInstanced(gl.TRIANGLES,this.elementCount,this.indexType,0,m.split > .042 ? 3 : 1)
    }
    const strands = (layer: number, count: number, length = steps as number) => {
      this.threads.use()
      this.threads.int('uLayer',layer)
      this.threads.num('uDensity',layer === 3 ? 1 : 209/fibers)
      this.threads.num('uSteps',length)
      gl.depthMask(false)
      gl.enable(gl.BLEND)
      gl.blendFuncSeparate(gl.ONE,gl.ONE,gl.ZERO,gl.ONE)
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP,0,(length+1)*2,count)
      if (layer !== 3) {
        this.threads.int('uLayer',layer+4)
        this.threads.num('uDensity',1)
        gl.drawArrays(gl.POINTS,0,layer === 1 ? 575 : 1680)
      }
      gl.disable(gl.BLEND)
      gl.depthMask(true)
    }
    gl.enable(gl.DEPTH_TEST)
    this.layer.bind()
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT)
    if (m.birth >= .38) {
      gl.enable(gl.CULL_FACE)
      gl.cullFace(gl.FRONT)
      shell(true)
      gl.disable(gl.CULL_FACE)
      strands(0,fibers)
    }

    this.final.bind()
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT)
    if (m.birth >= .38) {
      shell(false)
      strands(1,Math.ceil(fibers*.22))
      if (m.split > .042) strands(3,22,36)
    }
    gl.disable(gl.DEPTH_TEST)
    if (m.birth < .69) strands(2,fibers)

    let previous = this.final
    this.blur.use()
    for (const target of this.pyramid) {
      target.bind()
      this.blur.tex('uSource',previous.texture,0)
      this.blur.pair('uFootprint',1.35/previous.width,1.35/previous.height)
      this.blur.int('uFirst',previous === this.final ? 1 : 0)
      gl.drawArrays(gl.TRIANGLES,0,3)
      previous = target
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER,null)
    gl.viewport(0,0,gl.drawingBufferWidth,gl.drawingBufferHeight)
    this.art.frame(m,side)
    gl.uniform3f(this.art.loc('uFrame'),frame.x,frame.y,frame.scale)
    this.art.tex('uArt',this.final.texture,0)
    this.pyramid.forEach((target,i) => this.art.tex('uGlow'+i,target.texture,i+1))
    gl.drawArrays(gl.TRIANGLES,0,3)
  }
}
